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
 * The value is taken out only while config.toml still holds exactly the value earlier releases wrote: the one recorded,
 * or, with no record, the one codexPlus.contextWindow gives for config.toml's model, which those releases also took as
 * theirs (their handWritten). A different value was written by someone else and stays. The record and the setting are
 * only read: this release writes nothing into the global state. So once the value is gone each later start finds
 * nothing to do, unless the same number is written into config.toml again by hand while this release is installed.
 */
const fs = require('fs');
const path = require('path');
const { withAppServer } = require('./appserver');

const WRITTEN_KEY = 'codexPlus.contextWindowWritten';
const KEY = 'model_context_window';

/*
 * What earlier releases wrote for a model from the setting's text (their src/context-window.js valueFor): for the
 * models with a window OpenAI publishes, which counts output as well, the published window less the model's output and
 * at most the input Amazon Bedrock accepted; for any other model the number as given.
 */
const PUBLISHED = [{ models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna',
  'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5'], window: 1050000, output: 128000, input: 921000 }];
const SMALLEST = 16000;
const baseName = (model) => String(model || '').trim().toLowerCase().replace(/^.*\//, '').replace(/^(?:[a-z]{2,7}\.)?openai\./, '');
function parseWindow(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*([kKmM])?\s*$/.exec(String(raw == null ? '' : raw).replace(/[,_]/g, ''));
  if (!m) return null;
  const n = Math.floor(Number(m[1]) * (m[2] ? (/m/i.test(m[2]) ? 1e6 : 1e3) : 1));
  return n >= 1000 ? n : null;
}
/** The value earlier releases wrote for `model` from the setting `map`, or 0. */
function settingValue(map, model) {
  if (!map || typeof map !== 'object' || Array.isArray(map) || !model) return 0;
  const keys = Object.keys(map);
  const key = keys.find((k) => k === model) || keys.find((k) => baseName(k) === baseName(model));
  const n = key === undefined ? null : parseWindow(map[key]);
  if (!n) return 0;
  const p = PUBLISHED.find((x) => x.models.includes(baseName(model)));
  if (!p) return n;
  const value = Math.min(Math.min(n, p.window) - p.output, p.input);
  return value >= SMALLEST ? value : 0;
}

/* A plain value of one table of config.toml ('' for the top level, the lines before the first table): a number, a
   string, or undefined. */
function valueIn(text, key, table = '') {
  let at = '';
  for (const line of String(text).split(/\r?\n/)) {
    const s = line.trim();
    if (s.startsWith('[')) { const m = /^\[\s*([^\[\]]+?)\s*\]\s*(?:#.*)?$/.exec(s); at = m ? m[1].replace(/\s*\.\s*/g, '.') : '\0'; continue; }
    if (at !== table) continue;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*(.*?)\s*(?:#[^"']*)?$/.exec(s);
    if (!m || m[1] !== key) continue;
    if (/^[+-]?\d[\d_]*$/.test(m[2])) return Number(m[2].replace(/_/g, ''));
    const q = /^"((?:[^"\\]|\\.)*)"$|^'([^']*)'$/.exec(m[2]);
    if (q) return q[1] !== undefined ? q[1] : q[2];
    return undefined;
  }
  return undefined;
}
/* A top-level integer of config.toml, 0 when there is none. */
const topLevel = (text, key) => { const v = valueIn(text, key); return Number.isInteger(v) ? v : 0; };
/* The default model, as Codex reads it: the selected profile's, else the top-level one. */
function modelOf(text) {
  const profile = valueIn(text, 'profile');
  if (typeof profile === 'string' && profile) {
    for (const t of [`profiles.${profile}`, `profiles.${JSON.stringify(profile)}`]) { const m = valueIn(text, 'model', t); if (typeof m === 'string' && m) return m; }
  }
  const m = valueIn(text, 'model');
  return typeof m === 'string' ? m : '';
}

const configText = (home) => { try { return fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch (_) { return ''; } };
const inFile = (home) => topLevel(configText(home), KEY);

/*
 * `written` is what the global state holds under WRITTEN_KEY, `setting` the value of codexPlus.contextWindow. Resolves
 * to { state, value }: 'none' (nothing of ours, or nothing in config.toml), 'theirs' (config.toml holds another value,
 * left), 'removed', 'no codex' or 'failed' (with `why`). Never rejects.
 */
async function removeContextWindow({ binary, home, written, setting, run = withAppServer }) {
  const text = configText(home);
  const now = topLevel(text, KEY);
  const recorded = Math.floor(+(written && written.value) || 0);
  const ours = recorded || settingValue(setting, modelOf(text));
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

module.exports = { WRITTEN_KEY, KEY, topLevel, valueIn, modelOf, settingValue, inFile, removeContextWindow };
