// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which extensions folders get their Codex put back, read from the folders themselves (src/installed-copies.js, shared
 * with Claude Code Plus) for this extension's ids.
 *
 * The folder this copy was installed in, always: earlier releases patched the Codex there. Each other editor on the
 * machine keeps its extensions in a folder of its own. One that still holds a copy of this extension leaves its Codex to
 * that copy. One that holds none has nothing left that could take the patch out, so it is put back from here.
 */
const path = require('path');
const copies = require('./installed-copies');
const restore = require('./codex-restore');

const ID = 'xnervwang.codex-plus';
/* The id this extension had before it was renamed: a copy under it patched its editor's Codex too. */
const FORMER_IDS = ['xnervwang.codex-extras'];
const IDS = [ID, ...FORMER_IDS];

/** The extensions folders whose Codex the copy in `extensionsDir` puts back. */
const restoreDirs = (extensionsDir, { id = IDS, home } = {}) => copies.plan(extensionsDir, id, { home }).restore;
const beingUninstalled = (extensionPath, id = IDS) => copies.beingUninstalled(extensionPath, id);
/* The Codex installs in one extensions folder that its editor has not marked for deletion. */
const codexInstalls = (extensionsDir) => copies.unmarkedInstalls(extensionsDir, 'openai.chatgpt-');

/*
 * deactivate on an uninstall: Codex in this editor's folder is put back first, synchronously, since a host that exits
 * takes nothing further; then the uninstall hook is started in a process of its own (copies.detachHook), which does
 * the rest. Returns whether this copy is being uninstalled.
 */
function finishUninstall(extensionPath, id = IDS, spawn = require('child_process').spawn) {
  if (!beingUninstalled(extensionPath, id)) return false;
  for (const dir of restore.codexFolders(path.dirname(path.resolve(extensionPath)))) {
    try { restore.restoreFolder(dir); } catch (_) { /* the hook tries again */ }
  }
  try { copies.detachHook(extensionPath, spawn); } catch (_) { /* VS Code runs the hook itself when it deletes the folder */ }
  return true;
}

module.exports = { ID, FORMER_IDS, IDS, EDITORS: copies.EDITORS, roots: copies.roots, restoreDirs, beingUninstalled, codexInstalls,
  finishUninstall };
