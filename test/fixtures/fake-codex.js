// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A stand-in for `codex app-server`, enough for src/appserver.js: newline-delimited JSON-RPC on stdin and stdout, with
 * initialize, config/read, config/batchWrite and config/value/write. The configuration is kept as JSON in
 * <CODEX_HOME>/fake-config.json and written out as config.toml after every write, so that what reads config.toml as
 * text sees the same. Every request is appended to <CODEX_HOME>/fake-codex.log. FAKE_CODEX_FAIL names a method that
 * answers with an error.
 */
const fs = require('fs');
const path = require('path');

const home = process.env.CODEX_HOME || '';
const stateFile = () => path.join(home, 'fake-config.json');
const load = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (_) { return {}; } };

const bare = (k) => /^[A-Za-z0-9_-]+$/.test(k);
const keyText = (k) => (bare(k) ? k : JSON.stringify(k));
const scalar = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
function toToml(obj) {
  const lines = [];
  const tables = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) tables.push([[k], v]);
    else lines.push(`${keyText(k)} = ${scalar(v)}`);
  }
  const emit = (names, t) => {
    const own = Object.entries(t).filter(([, v]) => !(v && typeof v === 'object' && !Array.isArray(v)));
    if (own.length) { lines.push('', `[${names.map(keyText).join('.')}]`); for (const [k, v] of own) lines.push(`${keyText(k)} = ${scalar(v)}`); }
    for (const [k, v] of Object.entries(t)) if (v && typeof v === 'object' && !Array.isArray(v)) emit([...names, k], v);
  };
  for (const [names, t] of tables) emit(names, t);
  return `${lines.join('\n')}\n`;
}
/** Writes `state` as the fake's configuration and as config.toml. */
function save(state) {
  fs.writeFileSync(stateFile(), JSON.stringify(state, null, 1));
  fs.writeFileSync(path.join(home, 'config.toml'), toToml(state));
}

const segments = (keyPath) => (String(keyPath).match(/"(?:[^"\\]|\\.)*"|[^.]+/g) || []).map((s) => (s.startsWith('"') ? JSON.parse(s) : s));
function setPath(state, keyPath, value) {
  const segs = segments(keyPath);
  let at = state;
  for (const s of segs.slice(0, -1)) {
    if (value === null && !(at[s] && typeof at[s] === 'object')) return;
    if (!(at[s] && typeof at[s] === 'object')) at[s] = {};
    at = at[s];
  }
  const last = segs[segs.length - 1];
  if (value === null) delete at[last]; else at[last] = value;
}
/* Tables left empty by a removal go, as Codex's own writer drops them. */
function prune(t) {
  for (const [k, v] of Object.entries(t)) if (v && typeof v === 'object' && !Array.isArray(v)) { prune(v); if (!Object.keys(v).length) delete t[k]; }
  return t;
}

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      fs.appendFileSync(path.join(home, 'fake-codex.log'), `${JSON.stringify({ method: msg.method, params: msg.params })}\n`);
      if (msg.id == null) continue;
      const reply = (r) => process.stdout.write(`${JSON.stringify({ id: msg.id, ...r })}\n`);
      if (process.env.FAKE_CODEX_FAIL === msg.method) { reply({ error: { code: -32000, message: `${msg.method} refused by the fake` } }); continue; }
      if (msg.method === 'initialize') reply({ result: { userAgent: 'fake' } });
      else if (msg.method === 'config/read') reply({ result: { config: load() } });
      else if (msg.method === 'config/batchWrite') {
        const s = load();
        for (const e of msg.params.edits || []) setPath(s, e.keyPath, e.value);
        save(prune(s)); reply({ result: { status: 'ok' } });
      } else if (msg.method === 'config/value/write') {
        const s = load(); setPath(s, msg.params.keyPath, msg.params.value); save(prune(s)); reply({ result: { status: 'ok' } });
      } else reply({ error: { code: -32601, message: `unknown method ${msg.method}` } });
    }
  });
}

module.exports = { toToml, save, segments };
