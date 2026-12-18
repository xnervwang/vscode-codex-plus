// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Run by VS Code once this extension has been uninstalled (the vscode:uninstall script), and started by deactivate as
 * soon as the extension host restarts after an uninstall (src/uninstall-plan.js finishUninstall), since VS Code itself
 * runs it only when it deletes the folder, which in remote development is the next start of the remote server. So it
 * usually runs twice, and every step is safe to repeat. No VS Code API is available here: Codex is found by folder name,
 * and the global state, where the record of the context window that was written is kept, cannot be read, so that step
 * is left to the activation, which has run before any uninstall.
 *
 * It runs the same steps as the activation (src/cleanup.js): Codex's own files back in this copy's extensions folder
 * and in any other editor's that no longer holds a copy of this extension, the pin off Codex, and the work plan
 * plugin's registration out of Codex's config.toml.
 */
const path = require('path');
const cleanup = require('./src/cleanup');

const extensionsDir = path.dirname(__dirname);

cleanup.runAll({
  extensionsDir,
  binary: () => cleanup.findBinary({ extensionsDir }),
  log: (line) => console.log(line),
  only: ['codex files', 'pin', 'plugin'],
}).catch((e) => console.log(`stopped: ${(e && e.message) || e}`));
