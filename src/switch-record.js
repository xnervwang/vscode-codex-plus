// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus's switch record, ~/.agent-plus/switch.json: for each part of the machine's agent set-up, whether its Plus
 * extension still runs it or Agent Plus has taken it over. Only Agent Plus writes the record. This extension reads the
 * `codex` part, and once Agent Plus has that part this extension leaves Codex's work plan plugin, and the message and
 * supervisor requests of Codex conversations, to Agent Plus (extension.js, src/codex-source.js, uninstall.js).
 *
 *   { "format": 1, "parts": { "codex": { "state": "legacy" | "migrating" | "agent-plus", "since": <ms>, "by": "..." } } }
 *
 * The part is `legacy` if the file is missing, cannot be read or is not JSON, has no such part, or gives it that state.
 * Any other state means Agent Plus has it, an unknown one or a format above 1 included: a newer Agent Plus wrote those.
 *
 * watch() reports a change within a minute: fs.watch on the record's folder, and a read every minute in case the
 * watch misses one or cannot be set up.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const PART = 'codex';
const EVERY_MS = 60000;
const recordFile = (home = os.homedir()) => path.join(home, '.agent-plus', 'switch.json');

/** The state of `part`, or 'legacy' when the record does not say otherwise. */
function stateOf(part = PART, { file = recordFile(), readFile = fs.readFileSync } = {}) {
  let rec;
  try { rec = JSON.parse(readFile(file, 'utf8')); } catch (_) { return 'legacy'; }
  const parts = rec && typeof rec === 'object' && rec.parts && typeof rec.parts === 'object' ? rec.parts : null;
  const entry = parts && Object.prototype.hasOwnProperty.call(parts, part) ? parts[part] : null;
  if (!entry || typeof entry !== 'object') return 'legacy';
  return entry.state === 'legacy' ? 'legacy' : String(entry.state || '');
}

/** Whether Agent Plus has taken `part` over from this extension. */
const takenOver = (part = PART, opts) => stateOf(part, opts) !== 'legacy';

/*
 * Calls onChange(takenOver) each time the answer for `part` changes, and not at the start. Returns { dispose, now }:
 * now() is the answer as last read.
 */
function watch(onChange, { part = PART, file = recordFile(), everyMs = EVERY_MS, readFile } = {}) {
  let last = takenOver(part, { file, readFile });
  const check = () => {
    const next = takenOver(part, { file, readFile });
    if (next === last) return;
    last = next;
    try { onChange(next); } catch (_) { /* the caller logs its own failures */ }
  };
  let watcher = null;
  try {
    watcher = fs.watch(path.dirname(file), { persistent: false }, (_, name) => { if (!name || name === path.basename(file)) check(); });
    watcher.on('error', () => { try { watcher.close(); } catch (_) { /* closed */ } watcher = null; });
  } catch (_) { watcher = null; }
  const timer = setInterval(check, everyMs);
  if (typeof timer.unref === 'function') timer.unref();
  return {
    now: () => last,
    dispose() {
      clearInterval(timer);
      if (watcher) { try { watcher.close(); } catch (_) { /* closed */ } watcher = null; }
    },
  };
}

module.exports = { stateOf, takenOver, watch, recordFile, PART, EVERY_MS };
