// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The part of test/vscode/unpin.js that runs inside VS Code. UNPIN_DO lists what to do, in order, and what happened is
 * written as JSON to UNPIN_OUT; unpin.js judges it after VS Code has closed:
 *   wait-pin       wait until Codex Plus has pinned Codex and written the record of the pin beside extensions.json
 *   uninstall      uninstall Codex Plus through VS Code's own command, as the Extensions view does
 *   check-updates  have VS Code check for extension updates, then wait UNPIN_WAIT_MS for Codex to change version
 *   idle           wait UNPIN_WAIT_MS
 */
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

const PLUS = 'xnervwang.codex-plus', CODEX = 'openai.chatgpt';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exts = process.env.UNPIN_EXTS;
const codexEntries = () => {
  try {
    return JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8'))
      .filter((e) => e.identifier && e.identifier.id === CODEX).map((e) => ({ version: e.version, pinned: !!(e.metadata && e.metadata.pinned) }));
  } catch (_) { return []; }
};
const record = () => { try { return JSON.parse(fs.readFileSync(path.join(exts, `.update-hold-${PLUS}.json`), 'utf8')); } catch (_) { return null; } };

async function run() {
  const out = { started: Date.now(), steps: [] };
  const save = () => fs.writeFileSync(process.env.UNPIN_OUT, JSON.stringify(out, null, 1));
  const wait = Number(process.env.UNPIN_WAIT_MS) || 60000;
  const old = process.env.UNPIN_OLD;
  for (const what of String(process.env.UNPIN_DO || '').split(',').filter(Boolean)) {
    const step = { what, at: Date.now() };
    out.steps.push(step);
    try {
      if (what === 'wait-pin') {
        const end = Date.now() + 240000;
        while (Date.now() < end && !(record() && codexEntries().some((e) => e.pinned))) await sleep(1000);
        Object.assign(step, { record: record(), codex: codexEntries(), plusRunning: !!vscode.extensions.getExtension(PLUS) });
      } else if (what === 'uninstall') {
        await vscode.commands.executeCommand('workbench.extensions.uninstallExtension', PLUS);
        await sleep(5000);
        step.codex = codexEntries();
      } else if (what === 'check-updates') {
        await vscode.commands.executeCommand('workbench.extensions.action.checkForUpdates').catch((e) => { step.checkError = e.message; });
        const end = Date.now() + wait;
        while (Date.now() < end && !codexEntries().some((e) => e.version !== old)) await sleep(2000);
        await sleep(3000);
        step.codex = codexEntries();
      } else if (what === 'idle') {
        await sleep(wait);
        step.codex = codexEntries();
      }
    } catch (e) {
      step.error = e && e.message ? e.message : String(e);
    }
    step.ms = Date.now() - step.at;
    save();
  }
  save();
}

module.exports = { run };
