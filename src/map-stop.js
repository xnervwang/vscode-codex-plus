// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The Agent map's Stop button: ends one entry of the dialog's WORK LEFT RUNNING section. The page sends the entry's pid
 * and, for a claude --bg session, its job id. Both are looked up again in the lists the map is drawn from
 * (src/left-running.js), and the process now holding the pid has to have the start time the scan recorded, before
 * anything is signalled: the page may be showing a scan taken before that process ended and its pid went to another.
 *
 * A claude --bg session is ended with `claude stop <job>`, run with the executable of the session's own process.
 * Claude Code's daemon starts a session again when its process is killed, and the `claude` on PATH can be a launcher
 * that takes `stop` for a prompt, so the stop counts as done only once its answer passes stopConfirmed.
 *
 * Any other entry is sent SIGTERM by its pid: to its whole process group when it is the group's leader, as a command
 * started with setsid is, so that what it started ends with it, and otherwise to the process alone. Nothing is picked
 * by its command line. This extension's own process, its ancestors and its own process group are never signalled.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const JOB_ID = /^[0-9a-f]{8}$/;
/* `claude stop` waits up to 10 seconds for the daemon to confirm. */
const STOP_MS = 30000;
const ANSWER_MAX = 4096;
const MAX_DEPTH = 64;

/* A process's parent, process group and start time (in clock ticks since boot) from its stat file, or null. */
function statOf(pid, proc = '/proc') {
  let s;
  try { s = fs.readFileSync(path.join(proc, String(pid), 'stat'), 'latin1'); } catch (_) { return null; }
  const close = s.lastIndexOf(')');
  if (close < 0) return null;
  const f = s.slice(close + 2).split(' ');
  if (f.length < 20 || !/^\d+$/.test(f[19])) return null;
  return { ppid: Number(f[1]), pgrp: Number(f[2]), start: f[19] };
}

/* True for a path that names Claude Code's program: `claude`, or a version under the native installer's
   claude/versions folder. */
const isClaude = (file) => !!file && (/^claude(\.exe)?$/i.test(path.basename(file))
  || (path.basename(path.dirname(file)) === 'versions' && path.basename(path.dirname(path.dirname(file))) === 'claude'));

/* Runs a program without a shell and with no input, resolving to { code, stdout, stderr }; code is null when it could
   not start or was stopped at the time limit. */
function runFile(file, args, { timeoutMs = STOP_MS } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false, child;
    const finish = (code, why) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err || why || '' });
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch (_) { /* gone */ }
      finish(null, `no answer within ${timeoutMs / 1000} s`);
    }, timeoutMs);
    try {
      child = cp.spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], cwd: os.homedir(), windowsHide: true });
    } catch (e) { finish(null, (e && e.message) || String(e)); return; }
    child.stdout.on('data', (b) => { if (out.length < ANSWER_MAX) out += b; });
    child.stderr.on('data', (b) => { if (err.length < ANSWER_MAX) err += b; });
    child.on('error', (e) => finish(null, (e && e.message) || String(e)));
    child.on('close', (code) => finish(code));
  });
}

/* True for a zero exit whose output is the one line `stopped <job>` or `removed <job>`. */
function stopConfirmed(r, job) {
  if (!r || r.code !== 0) return false;
  const m = /^(?:stopped|removed) ([0-9a-f]{8})$/.exec(String(r.stdout || '').trim());
  return !!m && m[1] === job;
}

const oneLine = (r) => String((r && (r.stderr || r.stdout)) || '').trim().split('\n')[0].slice(0, 200);

/*
 * `entries(thread)` lists what the map shows as running for a conversation: the detached commands and the rest, each
 * with its pid, its start as the scan read it, and `job` for a claude --bg session. `refresh` is called once a stop is
 * done, whatever its outcome, so the map is drawn again. `proc`, `run`, `kill` and `self` default to /proc, runFile
 * (for `claude stop`, and lsof where there is no /proc), process.kill and this process's pid; a test passes its own.
 * stop() resolves to stopped, gone (no longer listed, or its pid is now another process), refused or failed.
 */
function createMapStop({ entries, refresh = () => {}, log = () => {}, proc = '/proc', run = runFile,
  kill = (pid, signal) => process.kill(pid, signal), self = process.pid } = {}) {
  const hasProc = () => !!statOf(self, proc);
  const exeOf = async (pid) => {
    if (hasProc()) {
      try { return fs.readlinkSync(path.join(proc, String(pid), 'exe')); } catch (_) { return ''; }
    }
    /* Without /proc, as on macOS: the program lsof lists as the process's text. */
    const r = await run('lsof', ['-a', '-p', String(pid), '-d', 'txt', '-Fn']);
    const line = String((r && r.stdout) || '').split('\n').find((l) => l.startsWith('n'));
    return line ? line.slice(1) : '';
  };
  const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch (_) { return false; } };
  /* This process and its ancestors, by pid. */
  const lineage = () => {
    const out = new Set([self]);
    for (let p = (statOf(self, proc) || {}).ppid, hops = 0; p > 1 && hops < MAX_DEPTH && !out.has(p); hops++) {
      out.add(p);
      p = (statOf(p, proc) || {}).ppid;
    }
    return out;
  };

  async function stopSession(e) {
    if (!JOB_ID.test(e.job)) { log(`agent map: "${e.job.slice(0, 20)}" is not a claude --bg job id; nothing stopped`); return 'refused'; }
    if (hasProc()) {
      const st = statOf(e.pid, proc);
      if (!st || !e.start || st.start !== String(e.start)) {
        log(`agent map: pid ${e.pid} of claude --bg session ${e.job} is gone or now belongs to another process; nothing stopped`);
        return 'gone';
      }
    }
    const file = await exeOf(e.pid);
    if (!isClaude(file) || !isFile(file)) {
      log(`agent map: ${file ? `claude --bg session ${e.job} runs "${file}", which is not a Claude Code program on disk`
        : `could not read which program claude --bg session ${e.job} runs`}; it is still running; run claude stop ${e.job} to end it`);
      return 'failed';
    }
    const r = await run(file, ['stop', e.job]);
    if (stopConfirmed(r, e.job)) { log(`agent map: stopped claude --bg session ${e.job}`); return 'stopped'; }
    log(`agent map: claude stop ${e.job} did not confirm the stop (exit ${r ? r.code : 'none'}): ${oneLine(r) || 'no output'}`);
    return 'failed';
  }

  function stopProcess(e) {
    const st = statOf(e.pid, proc);
    if (!st || !e.start || st.start !== String(e.start)) {
      log(`agent map: pid ${e.pid} is gone or now belongs to another process; nothing stopped`);
      return 'gone';
    }
    if (lineage().has(e.pid)) { log(`agent map: pid ${e.pid} is this window's own process or one of its parents; nothing stopped`); return 'refused'; }
    const own = statOf(self, proc);
    if (st.pgrp === e.pid && !(own && own.pgrp === e.pid)) {
      try {
        kill(-e.pid, 'SIGTERM');
        log(`agent map: sent SIGTERM to process group ${e.pid}`);
        return 'stopped';
      } catch (err) { log(`agent map: process group ${e.pid}: ${(err && err.code) || err}; signalling the process alone`); }
    }
    try {
      kill(e.pid, 'SIGTERM');
      log(`agent map: sent SIGTERM to pid ${e.pid}`);
      return 'stopped';
    } catch (err) {
      log(`agent map: could not stop pid ${e.pid}: ${(err && err.code) || err}`);
      return 'failed';
    }
  }

  async function stopOne(thread, ask) {
    const pid = ask && Number.isSafeInteger(ask.pid) ? ask.pid : 0;
    const job = ask && typeof ask.job === 'string' ? ask.job : '';
    if (pid <= 1) { log(`agent map: no process to stop (pid ${pid})`); return 'refused'; }
    let list = [];
    try { list = (thread && entries(thread)) || []; } catch (err) { log(`agent map: reading the work left running: ${(err && err.message) || err}`); }
    const e = list.find((x) => x && Number(x.pid) === pid && String(x.job || '') === job);
    if (!e) { log(`agent map: pid ${pid}${job ? ` (job ${job})` : ''} is no longer listed as running for this conversation; nothing stopped`); return 'gone'; }
    const entry = { pid, start: String(e.start || ''), job, kind: String(e.kind || '') };
    if (job) return stopSession(entry);
    if (entry.kind === 'claudeBg') { log(`agent map: claude --bg session at pid ${pid} has no job id; nothing stopped`); return 'refused'; }
    return stopProcess(entry);
  }

  return {
    async stop(thread, ask) {
      try { return await stopOne(thread, ask); } catch (err) {
        log(`agent map: stop: ${(err && err.message) || err}`);
        return 'failed';
      } finally {
        try { refresh(); } catch (_) { /* drawn on the next poll */ }
      }
    },
  };
}

module.exports = { createMapStop, statOf, isClaude, stopConfirmed, runFile };
