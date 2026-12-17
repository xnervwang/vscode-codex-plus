// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch target in Codex's page code for the line count at which a user message folds behind Show more, 20 in
 * Codex. The patch has the page read the count from globalThis.codexPlusFoldLines, which this extension's page script
 * sets from codexPlus.foldedMessageLines, and keeps Codex's own count while the global is unset or below 2, as without
 * the page script. Only the default for messages Codex draws with textTone "user-message" changes; a count Codex
 * passes is left alone.
 *
 * Codex's page code is several thousand files under webview/assets, named by a number and a hash that change from one
 * build to the next, so the one with the fold is found by its content. Reading every file for it takes a few seconds;
 * it is done once per Codex install, without holding up the extension host (prepare), and skipped when the backup this
 * target keeps of the original or a number in KNOWN leads to the file. A page that is already open keeps the code it
 * loaded.
 */
const fs = require('fs');
const path = require('path');
const { applyEdits } = require('./edits');
const { patchTarget } = require('./patch-target');
const { adopting } = require('./earlier-name');

const VERSION = 1;
const ANY_MARK = '/*CODEX-PLUS-FOLD v';
const MARK = `${ANY_MARK}${VERSION}*/`;
const BACKUP_SUFFIX = '.codex-plus-fold.bak';
/* The earlier name's mark and backup suffix (src/earlier-name.js). */
const EARLIER_MARK = '/*CODEX-EXTRAS-FOLD v';
const EARLIER_BACKUP = '.codex-extras-fold.bak';
const carriesMark = (text) => text.includes(ANY_MARK) || text.includes(EARLIER_MARK);
/* The description Codex gives its Show more label. Codex's translations name the label by its id, so only page code
   that draws the label holds it. Since 26.1204.51411 a second file draws it too, for a message clipped at a fixed height
   with no line count to change; the edit has no anchor in that file. */
const KEY = 'Button label for expanding a truncated user message';
/* The numbers that file has had, newest first: 391223 in 26.1215.22330, 770556 in 26.1212.32238, 979776 in 26.1209,
   354905 in 26.1204.51411, 754838 in 26.1201.41126. */
const KNOWN = ['391223', '770556', '979776', '354905', '754838'];
const GLOBAL = 'globalThis.codexPlusFoldLines';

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

/* What prepare()'s full read found for each Codex install: the file with the fold, or '' for none or more than one. */
const scanned = new Map();

/* The file with the fold, found without reading the other files; '' when a full read found no single one, null when
   unknown. */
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

/* The files with the fold among [{ file, text }]. When more than one draws the label, only those with the edit's
   anchor count. A single file counts even without it, so that a fold Codex has rewritten is reported as not supported
   yet. */
function holdersAmong(list) {
  const out = list.filter((f) => f.text.includes(KEY))
    /* A file this extension patched no longer has the shape the edit anchors on, but it is still the one with the fold. */
    .map((f) => ({ file: f.file, anchored: carriesMark(f.text) || new RegExp(EDITS[0].re.source).test(f.text) }));
  return (out.length > 1 ? out.filter((h) => h.anchored) : out).map((h) => h.file);
}

async function holders(dir) {
  const out = [];
  for (const d of folders(dir)) {
    let names = [];
    try { names = await fs.promises.readdir(d); } catch (_) { continue; }
    for (const n of names) {
      if (!n.endsWith('.js')) continue;
      let text = '';
      try { text = await fs.promises.readFile(path.join(d, n), 'utf8'); } catch (_) { continue; }
      /* Only the files with the label are kept, so that the whole page code is not held in memory at once. */
      if (text.includes(KEY)) out.push({ file: path.join(d, n), text });
    }
  }
  return holdersAmong(out);
}

/** Whether prepare() would answer without reading every file. */
const located = (dir) => quick(dir) !== null;

/* The full read running for each Codex install; a second pass that needs the file waits for it. */
const reading = new Map();
/** Finds the file with the fold, reading every file of the page code if need be. */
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
  /* The file is a module, which vm cannot parse; test/parts/50e-page-code.js checks the result with node --check. */
  return { out: `${r.out}\n${MARK}\n`, chosen: r.chosen };
}

function usableBackup(text) {
  return text.includes(KEY) && !carriesMark(text) && new RegExp(EDITS[0].re.source).test(text);
}

const target = patchTarget({
  file: fileOf, mark: MARK, anyMark: [ANY_MARK, EARLIER_MARK], backupSuffix: BACKUP_SUFFIX, tmpTag: '.codex-plus-fold',
  transform: patchSource, usableBackup,
  say: {
    missing: () => 'the code of Codex\'s page that folds user messages was not found',
    noBackup: 'an older patch of the page code is present but its backup is missing; reinstall Codex',
    markedBackup: 'an older patch of the page code is present and its backup carries one too; reinstall Codex',
    badBackup: 'the backup of the page code is not Codex\'s; not restored, reinstall Codex',
  },
});

module.exports = {
  id: 'openai.chatgpt', name: 'Codex page code', standsAlone: true, VERSION, MARK, ANY_MARK, BACKUP_SUFFIX, EARLIER_BACKUP, KEY, KNOWN, EDITS,
  patchSource, usableBackup, located, prepare, holders, holdersAmong, quick, ...adopting(target, fileOf, BACKUP_SUFFIX, EARLIER_BACKUP), targetFile: fileOf,
};
