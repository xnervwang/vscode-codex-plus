// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The part of test/vscode/shell.js that runs inside VS Code. SHELL_DO lists what to do, in order; what it found is
 * written as JSON to SHELL_OUT, and shell.js judges it after VS Code has closed. SHELL_EXTS is the extensions folder,
 * SHELL_CODEX_HOME the Codex home.
 *
 *   wait-old         wait until Codex Plus 1.28.1 has patched the Codex in use, registered its plugin in config.toml
 *                    and, with SHELL_PIN=1, pinned Codex and recorded the pin
 *   wait-shell       wait until this release runs and nothing of the earlier releases' is left: no patched Codex file,
 *                    no entry of its plugin in config.toml, no pin record; then until Agent Tower has carried the plans
 *   wait-active      wait until this release has started
 *   uninstall        uninstall Codex Plus and Agent Plus through VS Code's own command, as Agent Tower's notice and the
 *                    Extensions view do, unless they are gone already (step.left names those extensions.json still lists)
 *   use              activate Codex and open its sidebar; open a new Codex conversation in Agent Tower
 *   check-updates    have VS Code check for extension updates, then wait SHELL_WAIT_MS for Codex to change version
 *   idle             wait SHELL_WAIT_MS
 */
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

const PLUS = 'xnervwang.codex-plus', CODEX = 'openai.chatgpt', TOWER = 'xnervwang.agent-tower', CORE = 'xnervwang.agent-plus';
const MARKS = ['/* CODEX-PLUS-HOST v', '<!-- CODEX-PLUS-PAGE v', 'CODEX-PLUS-MANIFEST v', '/*CODEX-PLUS-FOLD v',
  '/* CODEX-EXTRAS-HOST v', '<!-- CODEX-EXTRAS-PAGE v', 'CODEX-EXTRAS-MANIFEST v', '/*CODEX-EXTRAS-FOLD v'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exts = process.env.SHELL_EXTS;
const home = process.env.SHELL_CODEX_HOME;
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (_) { return null; } };
const names = (d) => { try { return fs.readdirSync(d); } catch (_) { return []; } };

const codexEntries = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8'))
      .filter((e) => e.identifier && e.identifier.id === CODEX).map((e) => ({ version: e.version, pinned: !!(e.metadata && e.metadata.pinned) }));
  } catch (_) { return []; }
};
const installed = () => {
  try { return JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8')).map((e) => e.identifier && e.identifier.id).filter(Boolean); } catch (_) { return []; }
};
const record = () => { try { return JSON.parse(fs.readFileSync(path.join(exts, `.update-hold-${PLUS}.json`), 'utf8')); } catch (_) { return null; } };
const codexFolders = () => names(exts).filter((n) => /^openai\.chatgpt-/.test(n) && !/\.vsctmp$/.test(n));
/* The files of a Codex folder that carry a mark or are a backup or page script of the patch. */
function patchedIn(folder) {
  const dir = path.join(exts, folder);
  const out = [];
  for (const rel of ['out/extension.js', 'webview/index.html', 'package.json']) if (MARKS.some((m) => (read(path.join(dir, rel)) || '').includes(m))) out.push(rel);
  for (const d of ['', 'out', 'webview', 'webview/assets', 'webview/assets/async']) {
    for (const n of names(path.join(dir, d))) if (/\.codex-(plus|extras)-[a-z]+\.bak$|^codex-(plus|extras)-page\.js$/.test(n)) out.push(d ? `${d}/${n}` : n);
  }
  return out;
}
const config = () => read(path.join(home, 'config.toml')) || '';
const ours = (text) => /agent-work-plan@codex-(plus|extras)|\[marketplaces\.codex-(plus|extras)\]/.test(text);
const towerPlans = () => names(path.join(home, 'plugins', 'data', 'agent-work-plan-agent-tower')).filter((n) => /^[0-9a-f-]{36}\.json$/.test(n)).sort();
const listed = () => vscode.extensions.all.filter((e) => /^(xnervwang|openai)\./.test(e.id))
  .map((e) => ({ id: e.id, version: e.packageJSON.version, active: e.isActive }));
const state = () => ({ codex: codexEntries(), record: record(), folders: Object.fromEntries(codexFolders().map((f) => [f, patchedIn(f)])),
  config: config(), towerPlans: towerPlans(), extensions: listed() });

async function until(test, ms, every = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    let v;
    try { v = await test(); } catch (_) { v = false; }
    if (v || Date.now() >= end) return !!v;
    await sleep(every);
  }
}

async function run() {
  const out = { started: Date.now(), steps: [] };
  const save = () => fs.writeFileSync(process.env.SHELL_OUT, JSON.stringify(out, null, 1));
  const wait = Number(process.env.SHELL_WAIT_MS) || 20000;
  const plans = String(process.env.SHELL_PLANS || '').split(',').filter(Boolean);
  for (const what of String(process.env.SHELL_DO || '').split(',').filter(Boolean)) {
    const step = { what, at: Date.now() };
    out.steps.push(step);
    save();
    try {
      if (what === 'wait-old') {
        const want = process.env.SHELL_PATCH_VERSION || '';
        step.reached = await until(() => {
          const f = codexFolders().find((n) => !want || n.startsWith(`${CODEX}-${want}`));
          return f && patchedIn(f).length >= 6 && /agent-work-plan@codex-plus/.test(config()) && /model_context_window/.test(config())
            && (process.env.SHELL_PIN !== '1' || (record() && codexEntries().some((e) => e.pinned)));
        }, 6 * 60 * 1000);
        /* The release writes what it wrote into its global state after config.toml; VS Code saves that state some time
           after, and a window closed at once can lose it. */
        await sleep(Number(process.env.SHELL_LINGER_MS) || 15000);
      } else if (what === 'wait-shell') {
        step.shellActive = await until(() => { const e = vscode.extensions.getExtension(PLUS); return e && e.isActive && e.packageJSON.version === process.env.SHELL_VERSION; }, 3 * 60 * 1000);
        step.clean = await until(() => !record() && !ours(config()) && codexFolders().every((f) => !patchedIn(f).length), 3 * 60 * 1000);
        step.cleanAfterMs = Date.now() - step.at;
        step.towerActive = await until(() => { const e = vscode.extensions.getExtension(TOWER); return e && e.isActive; }, 3 * 60 * 1000);
        step.plansCarried = await until(() => plans.every((p) => towerPlans().includes(`${p}.json`)), 6 * 60 * 1000);
        await sleep(wait);
      } else if (what === 'wait-active') {
        step.shellActive = await until(() => { const e = vscode.extensions.getExtension(PLUS); return e && e.isActive; }, 3 * 60 * 1000);
      } else if (what === 'uninstall') {
        step.uninstalled = [];
        /* The extensions folder's list says what is still installed: the extension host goes on listing an uninstalled
           extension until the window is reloaded. */
        step.left = [PLUS, CORE].filter((id) => installed().includes(id));
        for (const id of step.left) {
          try { await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', id); step.uninstalled.push(id); } catch (e) { step[`error ${id}`] = e.message; }
        }
        await sleep(5000);
      } else if (what === 'use') {
        const codex = vscode.extensions.getExtension(CODEX);
        try { await codex.activate(); step.codexActive = codex.isActive; } catch (e) { step.codexError = e.message; }
        try { await vscode.commands.executeCommand('chatgpt.openSidebar'); step.sidebar = 'opened'; } catch (e) { step.sidebar = e.message; }
        await sleep(8000);
        const commands = await vscode.commands.getCommands(true);
        step.towerCommand = commands.includes('agentTower.chat.newCodexConversation');
        if (step.towerCommand) {
          try { await vscode.commands.executeCommand('agentTower.chat.newCodexConversation'); step.towerPage = 'opened'; } catch (e) { step.towerPage = e.message; }
        }
        await sleep(8000);
        step.tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => ({ label: t.label, viewType: t.input && t.input.viewType })));
      } else if (what === 'check-updates') {
        const before = codexEntries().map((e) => e.version);
        await vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates').catch((e) => { step.checkError = e.message; });
        step.updated = await until(() => codexEntries().some((e) => !before.includes(e.version)), wait, 2000);
        await sleep(3000);
      } else if (what === 'idle') {
        await sleep(wait);
      }
    } catch (e) {
      step.error = e && e.stack ? e.stack : String(e);
    }
    step.state = state();
    step.ms = Date.now() - step.at;
    save();
  }
  save();
}

module.exports = { run };
