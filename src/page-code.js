// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch target in the code of Codex's page: the number of lines at which Codex folds a message of the user's behind
 * Show more, which is 20 in Codex. The patch has the page read it from globalThis.codexExtrasFoldLines, which the page
 * script sets from codexPlus.foldedMessageLines, and keeps Codex's own number while that is not set, as without the page
 * script. Only messages drawn in the user's tone change; Codex passes its own counts everywhere else.
 *
 * Codex's page code is several thousand files under webview/assets, named by a number and a hash that change from one
 * build to the next. The one with the fold is found by its content: once a backup exists, by the backup's name; else
 * among the files named with a number this target has seen hold it (KNOWN); else by reading every file, which takes a
 * few seconds and is done once per Codex install, without holding up the extension host (prepare). A page built after
 * the patch runs the patched file.
 *
 * It stands alone: Codex's page works the same without it, only folding at its own 20 lines.
 */
const fs = require('fs');
const path = require('path');
const { applyEdits } = require('./edits');
const { patchTarget } = require('./patch-target');

const VERSION = 1;
const ANY_MARK = '/*CODEX-EXTRAS-FOLD v';
const MARK = `${ANY_MARK}${VERSION}*/`;
const BACKUP_SUFFIX = '.codex-extras-fold.bak';
/* The description Codex gives its Show more label, which only the file with the fold holds; Codex's translations name
   the label by its id. */
const KEY = 'Button label for expanding a truncated user message';
/* The numbers the file with the fold had, newest first: 26.1201.41126 */
const KNOWN = ['754838'];
const GLOBAL = 'globalThis.codexExtrasFoldLines';

const EDITS = [{
  name: 'user messages fold at the page\'s line count',
  /* The props of Codex's collapsible text, `collapsedLineCount` defaulting to 20 a few declarations after them; the
     tone is in the same props. */
  re: /(\{[^{}]*\bcollapsedLineCount:([\w$]+)[^{}]*\btextTone:([\w$]+)[^{}]*\}=[\w$]+(?:,[\w$]+=void 0===[\w$]+\?[\w$]+:[\w$]+)*,[\w$]+=void 0===\2\?)(\d+)(:\2)/g,
  to: (m, head, count, tone, lines, tail) => `${head}("user-message"===${tone}&&${GLOBAL}>=2?${GLOBAL}:${lines})${tail}`,
}];

const folders = (dir) => [path.join(dir, 'webview', 'assets', 'async'), path.join(dir, 'webview', 'assets')];
const namesIn = (d) => { try { return fs.readdirSync(d); } catch (_) { return []; } };
const holds = (file) => { try { return fs.readFileSync(file, 'utf8').includes(KEY); } catch (_) { return false; } };

/* The file with the fold for each Codex install read in full by prepare(), '' where none was found. */
const scanned = new Map();

/* The file with the fold, found without reading the other files; '' when a full read found none, null when unknown. */
function quick(dir) {
  for (const d of folders(dir)) {
    const backup = namesIn(d).find((n) => n.endsWith(`.js${BACKUP_SUFFIX}`));
    if (backup) return path.join(d, backup.slice(0, -BACKUP_SUFFIX.length));
  }
  if (scanned.has(dir)) return scanned.get(dir);
  for (const d of folders(dir)) {
    for (const n of namesIn(d)) {
      if (n.endsWith('.js') && KNOWN.some((k) => n.startsWith(`${k}.`)) && holds(path.join(d, n))) return path.join(d, n);
    }
  }
  return null;
}

/* Every file of Codex's page code that holds the fold. */
async function holders(dir) {
  const out = [];
  for (const d of folders(dir)) {
    let names = [];
    try { names = await fs.promises.readdir(d); } catch (_) { continue; }
    for (const n of names) {
      if (!n.endsWith('.js')) continue;
      let text = '';
      try { text = await fs.promises.readFile(path.join(d, n), 'utf8'); } catch (_) { continue; }
      if (text.includes(KEY)) out.push(path.join(d, n));
    }
  }
  return out;
}

/** Whether the file with the fold is known, or known to be missing, without reading every file. */
const located = (dir) => quick(dir) !== null;

/* The read of every file under way for each Codex install, so that a second pass waits for the same one. */
const reading = new Map();
/** Finds the file with the fold, reading every file of the page code if need be. Resolves to its path or ''. */
function prepare(dir) {
  const q = quick(dir);
  if (q !== null) return Promise.resolve(q);
  if (!reading.has(dir)) {
    reading.set(dir, holders(dir).then((all) => {
      /* Two files with it would leave one of them folding at Codex's count. */
      const file = all.length === 1 ? all[0] : '';
      scanned.set(dir, file);
      return file;
    }).finally(() => reading.delete(dir)));
  }
  return reading.get(dir);
}

const fileOf = (dir) => quick(dir) || path.join(folders(dir)[0], 'the file that folds user messages');

/** Pure transform of the file. Returns { out, chosen } or { error }. */
function patchSource(text) {
  if (!text.includes(KEY)) return { error: 'this file does not fold user messages' };
  const r = applyEdits(text, EDITS, 'Codex');
  if (r.error) return { error: r.error };
  /* The file is a module, which vm cannot parse; test/parts/50-patch.js checks the result with node --check. */
  return { out: `${r.out}\n${MARK}\n`, chosen: r.chosen };
}

function usableBackup(text) {
  return text.includes(KEY) && !text.includes(ANY_MARK) && new RegExp(EDITS[0].re.source).test(text);
}

const target = patchTarget({
  file: fileOf, mark: MARK, anyMark: ANY_MARK, backupSuffix: BACKUP_SUFFIX, tmpTag: '.codex-extras-fold',
  transform: patchSource, usableBackup,
  say: {
    missing: () => 'the code of Codex\'s page that folds user messages was not found',
    noBackup: 'an older patch of the page code is present but its backup is missing; reinstall Codex',
    markedBackup: 'an older patch of the page code is present and its backup carries one too; reinstall Codex',
    badBackup: 'the backup of the page code is not Codex\'s; not restored, reinstall Codex',
  },
});

module.exports = {
  id: 'openai.chatgpt', name: 'Codex page code', standsAlone: true, VERSION, MARK, ANY_MARK, BACKUP_SUFFIX, KEY, KNOWN, EDITS,
  patchSource, usableBackup, located, prepare, holders, status: target.status, apply: target.apply, restore: target.restore, targetFile: fileOf,
};
