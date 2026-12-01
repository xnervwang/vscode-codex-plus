// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Whether a detached program is the work of the conversation whose id it carries.
 *
 * A tool that a command runs can start a helper program of its own. The helper makes itself the leader of a session
 * and carries the conversation's id, though no command asked for it; the usage-data uploader Builder Toolbox starts on
 * each run of brazil or ada is one. Counted as the conversation's work, such a helper keeps the conversation's dot
 * green and sits in its Agent map while it runs, and one that serves the whole machine never ends: the OpenTelemetry
 * servers the Toolbox builds of codex and claude start (`codex amzn __otel-server`) are of that kind. Those servers run
 * as codex and claude processes, which src/left-running.js leaves out anyway, but other tools' helper modes take the
 * same form (a word starting with `__` after the program's name).
 *
 * So the scan in src/left-running.js asks owns() about each such leader that is not a shell or `timeout` (those are
 * what a command runs to leave work behind, and always count). It asks when a scan first lists the program, and again
 * on later scans while the conversation has no rollout on disk. The program is the conversation's when one of the
 * conversation's commands, from the half hour before the program started up to 5 seconds after, names the program;
 * never when a word after the program's name starts with `__`, the form the helper modes of such tools take.
 */
const fs = require('fs');
const path = require('path');

/* Launchers and interpreters: the program they run is the word after them. */
const LAUNCHERS = new Set(['bash', 'sh', 'dash', 'zsh', 'ksh', 'timeout', 'nohup', 'setsid', 'env', 'nice', 'stdbuf',
  'python', 'python3', 'node', 'perl', 'ruby']);
/* The longest gap between a command and the detached program it starts, and how long after the start a command still
   counts (the rollout's stamp and /proc's start time come from different clocks). */
const RAN_BEFORE_MS = 30 * 60e3;
const RAN_SLACK_MS = 5000;
/* How much of a rollout is read back, at most, for one program. When the half hour before a program started lies
   further back than that, the program counts as the conversation's. */
const READ_MAX = 128 << 20;
const CHUNK = 1 << 20;
/* A rollout line's own stamp is its first key. */
const STAMP = /^\{"timestamp":"([^"]+)"/;

/* The command line in a function_call's arguments, from exec_command's `cmd` or the shell tool's `command`, or ''. */
function commandOf(argsText) {
  let a;
  try { a = JSON.parse(argsText); } catch (_) { return ''; }
  if (!a || typeof a !== 'object') return '';
  if (typeof a.cmd === 'string') return a.cmd;
  if (Array.isArray(a.command)) return a.command.join(' ');
  return typeof a.command === 'string' ? a.command : '';
}

/* The names of the program a command line runs, past its launchers and their flags; [] for a bare launcher. */
function namesOf(cmd) {
  const words = String(cmd).split(/\s+/).filter((w) => w && !w.startsWith('-') && !/^\d+[smhd]?$/.test(w));
  const names = [];
  for (const w of words.slice(0, 4)) {
    const base = path.basename(w);
    if (base.length > 1) names.push(base);
    if (!LAUNCHERS.has(base)) break;
  }
  return names.filter((n) => !LAUNCHERS.has(n));
}

/*
 * Whether one of `lines`, a rollout's lines newest first, is a command from the half hour before `startMs` up to
 * RAN_SLACK_MS after it (any time when `startMs` is 0) that names the program `cmd` runs. A bare launcher counts as
 * named.
 */
function ranBy(lines, cmd, startMs = 0) {
  const own = namesOf(cmd);
  if (!own.length) return true;
  for (const line of lines) {
    if (line.indexOf('"function_call"') === -1) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    const at = Date.parse(row && row.timestamp);
    if (startMs > 0 && isFinite(at) && (at > startMs + RAN_SLACK_MS || at < startMs - RAN_BEFORE_MS)) continue;
    const p = row && row.payload;
    const c = p && p.type === 'function_call' ? commandOf(p.arguments) : '';
    if (c && own.some((n) => c.includes(n))) return true;
  }
  return false;
}

/*
 * Returns { lines, whole }: the function_call lines of `file`, newest first, read back from its end until any line
 * stamped before `since` (ms) or `max` bytes, and whether the read reached such a line or the start of the file. null
 * when the file cannot be opened.
 */
function linesBack(file, since, max = READ_MAX) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (_) { return null; }
  const lines = [];
  try {
    let pos = fs.fstatSync(fd).size, read = 0, rest = Buffer.alloc(0);
    while (pos > 0) {
      if (read >= max) return { lines, whole: false };
      const n = Math.min(CHUNK, pos, max - read);
      const buf = Buffer.alloc(n);
      pos -= n;
      read += n;
      fs.readSync(fd, buf, 0, n, pos);
      const data = rest.length ? Buffer.concat([buf, rest]) : buf;
      /* Everything after the first newline is whole lines; before it, the end of a line that started further back,
         unless this is the start of the file. */
      const cut = pos > 0 ? data.indexOf(0x0a) + 1 : 0;
      if (pos > 0 && cut === 0) { rest = data; continue; }
      rest = data.subarray(0, cut);
      const text = data.toString('utf8', cut).split('\n');
      for (let i = text.length - 1; i >= 0; i--) {
        const line = text[i];
        if (!line) continue;
        const m = STAMP.exec(line);
        const at = m ? Date.parse(m[1]) : NaN;
        if (since > 0 && isFinite(at) && at < since) return { lines, whole: true };
        if (line.indexOf('"function_call"') !== -1) lines.push(line);
      }
    }
    return { lines, whole: true };
  } catch (_) {
    return { lines, whole: false };
  } finally {
    try { fs.closeSync(fd); } catch (_) { /* closed */ }
  }
}

/*
 * True when the detached program `entry` ({ cmd, startMs }) is the work of the conversation whose rollout is
 * `rollout`, false when it is not, and null when that cannot be told yet: the conversation has no rollout on disk, or
 * the file cannot be opened (the program counts until a later scan can tell). `rollout` is '' for one that cannot be
 * read line by line, a compressed one, and the program then counts.
 */
function owns(entry, rollout, { max = READ_MAX } = {}) {
  const cmd = String((entry && entry.cmd) || '');
  if (cmd.split(/\s+/).filter(Boolean).slice(1).some((w) => w.startsWith('__'))) return false;
  if (rollout === null || rollout === undefined) return null;
  if (!rollout) return true;
  const startMs = +(entry && entry.startMs) || 0;
  const back = linesBack(rollout, startMs > 0 ? startMs - RAN_BEFORE_MS : 0, max);
  if (!back) return null;
  return ranBy(back.lines, cmd, startMs) || !back.whole;
}

module.exports = { owns, ranBy, linesBack, namesOf, commandOf, RAN_BEFORE_MS, RAN_SLACK_MS, READ_MAX };
