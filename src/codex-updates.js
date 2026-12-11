// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What the managed updates of Codex (src/update-hold.js, the same file in Claude Code Plus) need to know about Codex:
 * its extension, the files of a newer build to fetch and the check those files have to pass before that build is
 * installed (src/build-check.js). The check leaves out what test/against-latest.js also compares with
 * src/protocol-known.js, the requests Codex's app-server can send and the question tool names in its page: those need
 * the whole page code and the codex program run, about half of the package, and the hourly check in CI covers them.
 */
const fs = require('fs');
const build = require('./build-check');
const pageCode = require('./page-code');

const TARGET = { id: 'openai.chatgpt', name: 'Codex' };
const SETTING = 'codexPlus.manageCodexUpdates';
const COMMAND = 'codexPlus.checkCodexUpdate';

/* The size of the file with the fold in the installed Codex, as Codex shipped it, for picking its likely successors
   in a newer build. */
function foldSize(codexDir) {
  const file = codexDir ? pageCode.quick(codexDir) : null;
  if (!file) return build.FOLD_SIZE;
  for (const f of [file + pageCode.BACKUP_SUFFIX, file]) {
    try { return fs.statSync(f).size; } catch (_) { /* the next one */ }
  }
  return build.FOLD_SIZE;
}

/* The check of a newer build's files: { ok: true }, or { ok: false, problems } with a line for each target that would
   not go in whole. */
function trial(files) {
  const problems = build.check(files).filter((l) => !l.ok).map((l) => l.text);
  return problems.length ? { ok: false, problems } : { ok: true };
}

/*
 * The options of src/update-hold.js create(). `codexDir` returns the folder of the installed Codex, or '' when there is
 * none; `info` shows a notice. The caller's own settings listener calls settingChanged() for SETTING.
 */
function options({ vscode, context, codexDir, info, log }) {
  return {
    vscode, context, target: TARGET, plusName: 'Codex Plus', setting: SETTING,
    files: (entries) => build.filesToFetch(entries, foldSize(codexDir())),
    trial, envPrefix: 'CODEX_PLUS', info, log, listen: false,
  };
}

module.exports = { TARGET, SETTING, COMMAND, foldSize, trial, options };
