// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The activation (extension.js) on a machine as earlier releases left it (test/shell-layout.js), against a stand-in of
 * the VS Code API: every step is undone, the extension's own data does not change by a byte, nothing is shown and the
 * global state is not written; a second start changes nothing; a step that fails leaves the others to run, and the
 * activation never throws.
 */
const fs = require('fs');
const Module = require('module');
const path = require('path');

/* A stand-in for the parts of the API the activation touches; every other call on vscode.window is recorded. */
function fakeVscode({ codexPath, throws = {}, settings = {} }) {
  const shown = [], channels = [];
  const window = new Proxy({
    createOutputChannel(name) {
      if (throws.channel) throw new Error('no channel');
      const ch = { name, lines: [], appendLine(l) { this.lines.push(l); }, dispose() {} };
      channels.push(ch);
      return ch;
    },
  }, { get: (t, k) => (k in t ? t[k] : (...args) => { shown.push([k, ...args]); return Promise.resolve(undefined); }) });
  return {
    shown, channels,
    api: {
      window,
      extensions: { getExtension: (id) => { if (throws.extension) throw new Error('no extensions'); return id === 'openai.chatgpt' ? { extensionPath: codexPath } : undefined; } },
      workspace: { getConfiguration: (section) => ({ inspect: () => ({}), get: (k) => settings[`${section}.${k}`] }), isTrusted: true },
    },
  };
}

function memento(values) {
  const writes = [];
  return { writes, get: (k, d) => (k in values ? values[k] : d), update: (k, v) => { writes.push([k, v]); return Promise.resolve(); }, keys: () => Object.keys(values) };
}

async function activateWith(root, layout, vs, state) {
  const loadVscode = Module._load;
  Module._load = function (request, ...rest) { return request === 'vscode' ? vs.api : loadVscode.call(this, request, ...rest); };
  const env = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME, VSCODE_EXTENSIONS: process.env.VSCODE_EXTENSIONS };
  process.env.HOME = layout.home;
  process.env.CODEX_HOME = layout.codexHome;
  delete process.env.VSCODE_EXTENSIONS;
  const main = path.join(layout.self, 'extension.js');
  for (const k of Object.keys(require.cache)) if (k.startsWith(layout.self)) delete require.cache[k];
  try {
    const ext = require(main);
    let threw = null;
    try { ext.activate({ extensionPath: layout.self, subscriptions: [], globalState: state, globalStorageUri: { fsPath: layout.storage } }); } catch (e) { threw = e; }
    await ext.running;
    return { ext, threw };
  } finally {
    Module._load = loadVscode;
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

module.exports = async ({ eq, note, tmp, root }) => {
  const L = require('../shell-layout');
  const c = require('../codex-folder');
  const fake = require('../fake-codex-install');
  if (!fake.supported) { note('the stand-in codex program is a shell script: the activation checks run on Linux and macOS only'); return; }

  const layout = L.build(tmp('machine'), root);
  const vs = fakeVscode({ codexPath: layout.now });
  const state = memento({ 'codexPlus.contextWindowWritten': L.WRITTEN, 'codexPlus.titleColors': { 'thread-1': 'red' } });
  const { threw } = await activateWith(root, layout, vs, state);
  eq(threw, null, 'activate returns without throwing');
  eq([c.snapshot(layout.now), c.snapshot(layout.before)], [layout.clean.now, layout.clean.before],
    'Codex\'s own files are back, in the version in use and in the earlier one VS Code has not deleted yet');
  eq([layout.codexEntry().metadata, layout.record()], [{ source: 'gallery', targetPlatform: 'linux-x64' }, null],
    'the pin is off Codex and its record is gone');
  const cfg = layout.config();
  eq([Object.keys(cfg.plugins), Object.keys(cfg.marketplaces), Object.keys(cfg.hooks.state)],
    [['agent-work-plan@agent-tower', 'linter@my-market'], ['agent-tower', 'my-market'], ['agent-work-plan@agent-tower:hooks/hooks.json:stop:0:0']],
    'config.toml registers Agent Tower\'s plugin and the user\'s, not Codex Plus\'s');
  eq(['model_context_window' in cfg, cfg.skills], [false, { max_context_tokens: 5000 }],
    'the context window written for codexPlus.contextWindow is gone; the skills budget, which Agent Tower carries over and keeps, stays');
  eq(layout.dataNow(), layout.data, 'the plans, the plan copies, the plugin\'s cached copy, the global storage and ~/.agent-plus are unchanged to the byte');
  eq([state.writes, vs.shown], [[], []], 'the global state is not written and nothing is shown');
  const lines = vs.channels.flatMap((ch) => ch.lines).join('\n');
  eq(['codex files: ', 'pin: unpinned', 'plugin: took the work plan plugin out', 'context window: took model_context_window', ' done']
    .map((s) => lines.includes(s)), [true, true, true, true, true], 'the output channel says what was done', lines);

  const requests = fake.requests(layout.codexHome).length;
  const vs2 = fakeVscode({ codexPath: layout.now });
  await activateWith(root, layout, vs2, state);
  const lines2 = vs2.channels.flatMap((ch) => ch.lines);
  eq([c.snapshot(layout.now), layout.dataNow(), fake.requests(layout.codexHome).length, lines2.length, state.writes, vs2.shown],
    [layout.clean.now, layout.data, requests, 2, [], []], 'a second start finds nothing to do, starts no app-server and logs only that it ran', lines2.join('\n'));

  /* Failing parts. */
  const l3 = L.build(tmp('machine-broken'), root);
  fs.writeFileSync(path.join(l3.exts, 'extensions.json'), '[{');
  const vs3 = fakeVscode({ codexPath: l3.now, throws: { extension: true } });
  const r3 = await activateWith(root, l3, vs3, memento({ 'codexPlus.contextWindowWritten': L.WRITTEN }));
  const lines3 = vs3.channels.flatMap((ch) => ch.lines).join('\n');
  eq([r3.threw, c.snapshot(l3.now), /pin: openai\.chatgpt could not be unpinned/.test(lines3), /plugin: failed: Error: no extensions/.test(lines3),
    vs3.shown], [null, l3.clean.now, true, true, []],
  'an unreadable extensions.json and an API that throws are logged, and Codex\'s files are put back all the same', lines3);
  /* No record in the global state: the setting tells the value earlier releases wrote. */
  const l5 = L.build(tmp('machine-norecord'), root);
  fake.seed(l5.codexHome, { ...fake.SAMPLE(), model_context_window: 921000 });
  await activateWith(root, l5, fakeVscode({ codexPath: l5.now, settings: { 'codexPlus.contextWindow': { 'gpt-6.2-sol': '1.05M' } } }), memento({}));
  eq('model_context_window' in l5.config(), false, 'with no record of the context window, the one codexPlus.contextWindow gives is taken out');

  const l4 = L.build(tmp('machine-nochannel'), root);
  const vs4 = fakeVscode({ codexPath: l4.now, throws: { channel: true } });
  const r4 = await activateWith(root, l4, vs4, memento({}));
  eq([r4.threw, vs4.shown, c.snapshot(l4.now)], [null, [], l4.clean.now], 'with no output channel to be had, activate does not throw, shows nothing and still puts Codex back');
};
