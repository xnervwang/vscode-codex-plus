// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Everything this release undoes of what earlier releases changed outside the extension's own folders, as steps that
 * the extension's activation (extension.js) and its uninstall hook (uninstall.js) both run:
 *
 *   codex files     Codex's own files back in each Codex folder, every version VS Code has left in the extensions
 *                   folders of src/uninstall-plan.js restoreDirs (src/codex-restore.js)
 *   pin             the pin on Codex that managing its updates put in VS Code's extensions.json, and its record beside
 *                   it, taken off so that VS Code updates Codex automatically again (src/update-hold-pin.js)
 *   plugin          the work plan plugin's registration in Codex's config.toml, and the link at its data folder's
 *                   earlier name (src/plugin-removal.js)
 *   context window  the model_context_window written into config.toml (src/context-window-removal.js), only where
 *                   what was written can be told, from the global state or the setting, so at activation
 *
 * Each step is tried on its own: one that fails or throws is reported and the others still run, and none of them
 * rejects. Every step is safe to repeat; one with nothing left to undo says nothing. The extension's own data is not
 * touched: its global storage and global state, its settings, the plugin's data folder with the plans, the copies of
 * the plans earlier uninstalls left in CODEX_HOME, and ~/.agent-plus. Agent Tower carries those over.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const plan = require('./uninstall-plan');
const restore = require('./codex-restore');
const pins = require('./update-hold-pin');
const plugin = require('./plugin-removal');
const contextWindow = require('./context-window-removal');
const { codexBinary } = require('./appserver');

const CODEX_ID = 'openai.chatgpt';
const STEPS = Object.freeze(['codex files', 'pin', 'plugin', 'context window']);

/** CODEX_HOME as Codex resolves it: the environment variable when set, ~/.codex otherwise. */
const codexHome = (env = process.env) => env.CODEX_HOME || path.join(os.homedir(), '.codex');

/*
 * The codex program to write config.toml with: `configured` (the user's chatgpt.cliExecutable) when it exists, else
 * the one shipped by `codexPath` (the Codex extension this host runs), else that of a Codex install in one of the
 * extensions folders this copy looks in.
 */
function findBinary({ codexPath = '', configured = '', extensionsDir = '' } = {}) {
  const found = codexBinary(codexPath, configured);
  if (found) return found;
  const own = extensionsDir ? path.resolve(extensionsDir) : '';
  const dirs = own ? [own, ...plan.roots(own).filter((d) => d !== own)] : [];
  for (const d of dirs) {
    for (const inst of plan.codexInstalls(d)) { const b = codexBinary(inst); if (b) return b; }
  }
  return '';
}

function codexFiles({ extensionsDir, ids = plan.IDS, home }) {
  const lines = [];
  for (const root of plan.restoreDirs(extensionsDir, { id: ids, home })) {
    for (const dir of restore.codexFolders(root)) {
      const r = restore.restoreFolder(dir);
      const line = restore.describe(r);
      if (line) lines.push(root === path.resolve(extensionsDir) ? line : `${line} (in ${root})`);
    }
  }
  return lines;
}

/* The record is named after the extension's id, so one a release under the earlier id left is looked for too. */
function pin({ extensionsDir, ids = plan.IDS }) {
  return ids.map((plusId) => pins.restore({ extensionsDir, plusId, targetId: CODEX_ID })).filter(Boolean);
}

async function pluginStep({ binary, home, run }) {
  const r = await plugin.removePlugin({ binary, home, run });
  const lines = [];
  if (r.state === 'removed') lines.push(`took the work plan plugin out of ${path.join(home, 'config.toml')}: ${r.removed.join(', ')}`);
  else if (r.state !== 'none') {
    lines.push(`the work plan plugin's registration in ${path.join(home, 'config.toml')} was not all taken out (${r.state}): `
      + `${[...r.left, r.why].filter(Boolean).join('; ')}`);
  }
  const link = plugin.dropEarlierLink(home);
  if (link) lines.push(`removed the link at the plans' earlier name, ${link}`);
  return lines;
}

async function windowStep({ binary, home, memento, setting, run }) {
  if (!memento || typeof memento.get !== 'function') return [];
  const r = await contextWindow.removeContextWindow({ binary, home, written: memento.get(contextWindow.WRITTEN_KEY), setting: setting && setting(), run });
  if (r.state === 'none') return [];
  if (r.state === 'theirs') return [`left model_context_window = ${r.value} in config.toml, which earlier releases did not write`];
  if (r.state === 'removed') return [`took model_context_window = ${r.value}, which codexPlus.contextWindow wrote, out of config.toml`];
  return [`model_context_window = ${r.value} was not taken out of config.toml (${r.state}): ${r.why || ''}`];
}

/*
 * Runs the steps in order. `o`: extensionsDir (the folder this copy is installed in), binary (a codex program, or a
 * function giving one, asked only when a step needs it), home (CODEX_HOME), memento (the global state, read only),
 * contextWindowSetting (a function giving codexPlus.contextWindow), log(line), and for the tests `run` (in place of src/appserver.js withAppServer), `homeDir` (the home folder the
 * other editors' extensions folders are looked for in) and `only` (the names of the steps to run). Resolves to
 * { [step]: { ok, lines } }.
 */
async function runAll(o) {
  const log = typeof o.log === 'function' ? o.log : () => {};
  const home = o.home || codexHome();
  let bin;
  const binary = () => { if (bin === undefined) bin = (typeof o.binary === 'function' ? o.binary() : o.binary) || ''; return bin; };
  const steps = {
    'codex files': () => codexFiles({ extensionsDir: o.extensionsDir, home: o.homeDir }),
    pin: () => pin({ extensionsDir: o.extensionsDir }),
    plugin: () => pluginStep({ binary: binary(), home, run: o.run }),
    'context window': () => windowStep({ binary: binary(), home, memento: o.memento, setting: o.contextWindowSetting, run: o.run }),
  };
  const out = {};
  for (const name of STEPS) {
    if (o.only && !o.only.includes(name)) continue;
    try {
      const lines = await steps[name]();
      out[name] = { ok: true, lines };
      for (const l of lines) log(`${name}: ${l}`);
    } catch (e) {
      out[name] = { ok: false, lines: [String((e && e.message) || e)] };
      log(`${name}: failed: ${(e && e.stack) || e}`);
    }
  }
  return out;
}

module.exports = { CODEX_ID, STEPS, codexHome, findBinary, runAll };
