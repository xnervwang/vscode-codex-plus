// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Takes out of Codex's config.toml the model_context_window that earlier releases wrote there for codexPlus.contextWindow.
 *
 * Those releases wrote the value at the top level of config.toml for the default model, through the app-server, and kept
 * what they wrote in the extension's global state under WRITTEN_KEY as { value, model, key, text } ({ value: 0 } once
 * nothing of theirs was there). Agent Tower carries the setting over as agentTower.chat.codex.contextWindow and sends the
 * window with each request that opens a conversation, without writing config.toml, so the value in config.toml has no
 * one left to keep it up to date.
 *
 * The value is taken out only while config.toml still holds exactly the value recorded: a different one was written by
 * someone else and stays. The record itself is only read: this release writes nothing into the global state. So once
 * the value is gone each later start finds nothing to do, unless the same number is written into config.toml again by
 * hand while this release is installed.
 */
const fs = require('fs');
const path = require('path');
const { withAppServer } = require('./appserver');

const WRITTEN_KEY = 'codexPlus.contextWindowWritten';
const KEY = 'model_context_window';

/* A top-level integer of config.toml: the lines before its first table. 0 when there is none. */
function topLevel(text, key) {
  for (const line of String(text).split(/\r?\n/)) {
    const s = line.trim();
    if (s.startsWith('[')) break;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*([+-]?\d[\d_]*)\s*(?:#.*)?$/.exec(s);
    if (m && m[1] === key) return Number(m[2].replace(/_/g, ''));
  }
  return 0;
}

const inFile = (home) => { try { return topLevel(fs.readFileSync(path.join(home, 'config.toml'), 'utf8'), KEY); } catch (_) { return 0; } };

/*
 * `written` is what the global state holds under WRITTEN_KEY. Resolves to { state, value }: 'none' (nothing recorded,
 * or nothing in config.toml), 'theirs' (config.toml holds another value, left), 'removed', 'no codex' or 'failed'
 * (with `why`). Never rejects.
 */
async function removeContextWindow({ binary, home, written, run = withAppServer }) {
  const ours = Math.floor(+(written && written.value) || 0);
  const now = inFile(home);
  if (!ours || !now) return { state: 'none', value: now };
  if (now !== ours) return { state: 'theirs', value: now };
  if (!binary) return { state: 'no codex', value: now, why: 'the codex program of the Codex extension was not found' };
  try {
    await run(binary, home, (server) => server.request('config/value/write', { keyPath: KEY, value: null, mergeStrategy: 'replace' }));
  } catch (e) {
    return { state: 'failed', value: now, why: (e && e.message) || String(e) };
  }
  const after = inFile(home);
  return after ? { state: 'failed', value: after, why: `config.toml still holds ${KEY} = ${after}` } : { state: 'removed', value: ours };
}

module.exports = { WRITTEN_KEY, KEY, topLevel, inFile, removeContextWindow };
