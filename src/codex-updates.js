// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The Codex side of src/update-hold.js, a file shared with Claude Code Plus: Codex's extension, the files of a newer
 * build to fetch, and the check they have to pass before that build is installed (src/build-check.js). The check
 * leaves out what test/against-latest.js also compares with src/protocol-known.js, the requests Codex's app-server can
 * send and the question tool names in its page: those need the whole page code, about half of the package, and the
 * codex program run. The hourly check in CI makes them.
 */
const fs = require('fs');
const build = require('./build-check');
const pageCode = require('./page-code');

const TARGET = { id: 'openai.chatgpt', name: 'Codex' };
const SETTING = 'codexPlus.manageCodexUpdates';
const COMMAND = 'codexPlus.checkCodexUpdate';

/* How large the installed Codex's fold file was as shipped, to pick the files of a newer build that may hold it. */
function foldSize(codexDir) {
  const file = codexDir ? pageCode.quick(codexDir) : null;
  if (!file) return build.FOLD_SIZE;
  for (const f of [file + pageCode.BACKUP_SUFFIX, file + pageCode.EARLIER_BACKUP, file]) {
    try { return fs.statSync(f).size; } catch (_) { /* the next one */ }
  }
  return build.FOLD_SIZE;
}

/* { ok: true } when every patch target passes on a newer build's files; otherwise { ok: false, problems }, with a line
   for each target that fails. */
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
