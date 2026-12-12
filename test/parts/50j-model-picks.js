// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A model picked in a conversation kept to that conversation (src/model-picks.js): which config/batchWrite requests are
 * Codex's write of the picked model as config.toml's default, that only those lose their edits, and that the write
 * each Codex installed here builds has that shape. Codex's installed files are only read.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function codexInstalls() {
  const out = [];
  for (const root of [path.join(os.homedir(), '.vscode-server', 'extensions'), path.join(os.homedir(), '.vscode', 'extensions')]) {
    let names = [];
    try { names = fs.readdirSync(root); } catch (_) { continue; }
    for (const n of names) if (/^openai\.chatgpt-/.test(n) && fs.existsSync(path.join(root, n, 'webview', 'assets'))) out.push(path.join(root, n));
  }
  return out;
}

/* The function that builds the write of a default model, (model, effort, profile) => params: Codex's host has one, which
   it sends, and its page code another. */
const WRITER = /function(?:\s+[\w$]+)?\(([\w$]+),([\w$]+),([\w$]+)\)\{let ([\w$]+)=\3\?`profiles\.\$\{\3\}\.`:"";return\{edits:\[\{keyPath:`\$\{\4\}model`,value:\1,mergeStrategy:"upsert"\},\{keyPath:`\$\{\4\}model_reasoning_effort`,value:\2,mergeStrategy:"upsert"\}\],filePath:null,expectedVersion:null,reloadUserConfig:!0\}\}/;

function writerOf(text) {
  const m = WRITER.exec(text);
  return m ? new Function(`return (${m[0].replace(/^function\s+[\w$]+/, 'function')})`)() : null;
}
function hostWriterIn(dir) {
  const file = path.join(dir, 'out', 'extension.js');
  for (const f of [`${file}.codex-extras-host.bak`, file]) {
    try { return writerOf(fs.readFileSync(f, 'utf8')); } catch (_) { /* the next one */ }
  }
  return null;
}
function pageWriterIn(dir) {
  for (const d of [path.join(dir, 'webview', 'assets', 'async'), path.join(dir, 'webview', 'assets')]) {
    let names = [];
    try { names = fs.readdirSync(d); } catch (_) { continue; }
    for (const n of names) {
      if (!n.endsWith('.js')) continue;
      let text = '';
      try { text = fs.readFileSync(path.join(d, n), 'utf8'); } catch (_) { continue; }
      if (!text.includes('model_reasoning_effort`')) continue;
      const w = writerOf(text);
      if (w) return w;
    }
  }
  return null;
}

module.exports = async ({ eq, note }) => {
  const picks = require('../../src/model-picks');
  const write = (edits, extra = {}) => ({ id: 7, method: 'config/batchWrite',
    params: { edits, filePath: null, expectedVersion: null, reloadUserConfig: true, ...extra } });
  const edit = (keyPath, value, mergeStrategy = 'upsert') => ({ keyPath, value, mergeStrategy });

  const plain = write([edit('model', 'gpt-6.1-terra'), edit('model_reasoning_effort', 'medium')]);
  eq(picks.keepInConversation(plain), { model: 'gpt-6.1-terra', effort: 'medium', profile: null },
    'Codex\'s write of a picked model and effort as config.toml\'s default is recognised, with what it held');
  eq(plain.params, { edits: [], filePath: null, expectedVersion: null, reloadUserConfig: true },
    'and its edits are emptied, the rest of the request left as Codex sent it');
  eq([plain.id, plain.method], [7, 'config/batchWrite'], 'and the request keeps its id and method, so Codex still gets its answer');

  const profiled = write([edit('profiles.work.model_reasoning_effort', 'low'), edit('profiles.work.model', 'gpt-6.2-sol')]);
  eq(picks.keepInConversation(profiled), { model: 'gpt-6.2-sol', effort: 'low', profile: 'work' },
    'the same write under the active profile is recognised too, in either order');
  eq(profiled.params.edits, [], 'and emptied');

  const others = {
    'a write of the service tier': write([edit('service_tier', 'fast')]),
    'a write of the model alone': write([edit('model', 'gpt-6.1-sol')]),
    'the two keys under different profiles': write([edit('profiles.a.model', 'gpt-6.1-sol'), edit('profiles.b.model_reasoning_effort', 'low')]),
    'one key under a profile and one without': write([edit('model', 'gpt-6.1-sol'), edit('profiles.a.model_reasoning_effort', 'low')]),
    'the same key twice': write([edit('model', 'gpt-6.1-sol'), edit('model', 'gpt-6.2-sol')]),
    'a write that replaces rather than upserts': write([edit('model', 'gpt-6.1-sol', 'replace'), edit('model_reasoning_effort', 'low', 'replace')]),
    'a write to a named file': write([edit('model', 'gpt-6.1-sol'), edit('model_reasoning_effort', 'low')], { filePath: '/x/config.toml' }),
    'a third key beside the two': write([edit('model', 'gpt-6.1-sol'), edit('model_reasoning_effort', 'low'), edit('model_verbosity', 'low')]),
    'a nested key that ends in model': write([edit('agents.model', 'gpt-6.1-sol'), edit('agents.model_reasoning_effort', 'low')]),
    'another method with the same edits': { id: 8, method: 'config/value/write', params: { edits: [edit('model', 'gpt-6.1-sol'), edit('model_reasoning_effort', 'low')] } },
  };
  for (const [what, req] of Object.entries(others)) {
    const before = JSON.stringify(req);
    eq([picks.keepInConversation(req), JSON.stringify(req) === before], [null, true], `${what}: left as it was`);
  }
  eq([picks.keepInConversation(null), picks.keepInConversation({ method: 'config/batchWrite' }), picks.keepInConversation({ method: 'config/batchWrite', params: { edits: 'x' } })],
    [null, null, null], 'a request with no params or edits of the right kind is left alone');

  const installs = codexInstalls();
  if (!installs.length) note('no Codex is installed here, so the shape of the write Codex builds was not read from its code');
  for (const dir of installs) {
    const name = path.basename(dir);
    for (const [where, build] of [['host', hostWriterIn(dir)], ['page code', pageWriterIn(dir)]]) {
      eq(typeof build, 'function', `${name}: its ${where} has the function that builds the write of a picked model as the default`);
      if (typeof build !== 'function') continue;
      const req = { id: 1, method: 'config/batchWrite', params: build('gpt-6.1-terra', 'high', null) };
      eq(picks.keepInConversation(req), { model: 'gpt-6.1-terra', effort: 'high', profile: null }, `${name}: the write its ${where} builds is recognised and emptied`);
      const withProfile = { id: 2, method: 'config/batchWrite', params: build('gpt-6.1-terra', 'high', 'work') };
      eq(picks.writesDefault(withProfile), true, `${name}: and so is the one it builds under a profile`);
    }
  }
};
