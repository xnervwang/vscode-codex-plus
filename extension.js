// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex Plus has been folded into Agent Tower (xnervwang.agent-tower), which this release depends on, so VS Code
 * installs Agent Tower with it. This release has no features of its own. At each start it undoes what earlier releases
 * changed outside the extension's own folders (src/cleanup.js) and writes what it did to its output channel; it shows
 * nothing else and asks nothing. Agent Tower carries the extension's data over and asks whether to uninstall it.
 *
 * Its settings stay declared in package.json as the last full release had them, so that Agent Tower can read the values
 * the user set, in a remote window too.
 */
const path = require('path');
const vscode = require('vscode');
const cleanup = require('./src/cleanup');
const plan = require('./src/uninstall-plan');

/* This copy's folder, kept for deactivate, which runs after the editor's API is gone. */
let selfPath = '';
let running = Promise.resolve();

/* The user's own chatgpt.cliExecutable: the program Codex runs, when it is set. A workspace's value is not taken, as
   it would run a program the workspace names. */
function configuredCodex() {
  try {
    const v = vscode.workspace.getConfiguration('chatgpt').inspect('cliExecutable') || {};
    return typeof v.globalValue === 'string' ? v.globalValue : '';
  } catch (_) { return ''; }
}

function activate(context) {
  let channel = null;
  try {
    channel = vscode.window.createOutputChannel('Codex Plus');
    context.subscriptions.push(channel);
  } catch (_) { channel = null; }
  const log = (line) => { try { if (channel) channel.appendLine(`${new Date().toISOString()} ${line}`); } catch (_) { /* closed */ } };
  try {
    selfPath = context.extensionPath;
    log('Codex Plus is now part of Agent Tower; this release only undoes what earlier releases changed outside their folders');
    const extensionsDir = path.dirname(path.resolve(context.extensionPath));
    running = cleanup.runAll({
      extensionsDir,
      memento: context.globalState,
      contextWindowSetting: () => vscode.workspace.getConfiguration('codexPlus').get('contextWindow'),
      log,
      binary: () => {
        const codex = vscode.extensions.getExtension(cleanup.CODEX_ID);
        return cleanup.findBinary({ codexPath: codex && codex.extensionPath, configured: configuredCodex(), extensionsDir });
      },
    }).then(() => log('done'), (e) => log(`stopped: ${(e && e.stack) || e}`));
  } catch (e) {
    log(`the cleanup did not start: ${(e && e.stack) || e}`);
  }
}

/* On an uninstall, Codex is put back here at once and the uninstall hook is started (src/uninstall-plan.js). */
function deactivate() {
  try { plan.finishUninstall(selfPath); } catch (_) { /* the hook runs again when VS Code deletes the folder */ }
}

module.exports = { activate, deactivate, get running() { return running; } };
