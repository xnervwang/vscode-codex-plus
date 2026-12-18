// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Puts back the files of Codex's extension (openai.chatgpt) that the releases of this extension before it was folded
 * into Agent Tower patched, and takes out the files those releases added beside them.
 *
 * Four files were patched in each Codex folder, each with a mark in it and a backup of Codex's own file beside it under
 * a suffix of its own. A release under the earlier name, Codex Extras, used other marks and suffixes, which are listed
 * too:
 *
 *   out/extension.js                 the host bundle     .codex-plus-host.bak      (.codex-extras-host.bak)
 *   webview/index.html               the page            .codex-plus-page.bak      (.codex-extras-page.bak)
 *   package.json                     the manifest        .codex-plus-manifest.bak  (.codex-extras-manifest.bak)
 *   webview/assets[/async]/<n>.js    the page code       .codex-plus-fold.bak      (.codex-extras-fold.bak)
 *
 * The page patch also added webview/codex-plus-page.js (codex-extras-page.js under the earlier name). A write was made
 * to a temporary file beside its target and renamed over it, so a write that was stopped can have left one.
 *
 * Every backup is the file as Codex shipped it, taken from the folder it sits in: a backup is only ever put back in its
 * own folder, so the backup in the folder of one Codex version never stands for another version's file. When VS Code
 * has updated Codex, the folder of the earlier version is still put back if it is still there. A backup is moved over
 * the file in one step, and only when it carries no mark and passes the same check the patching release made before
 * restoring it; a backup under the earlier suffix is used when there is none under the current one. A file that still
 * carries a mark with no usable backup beside it is reported and left: nothing on disk holds Codex's own copy of it.
 *
 * Every step is safe to repeat and to run from two processes at once.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { moveBack } = require('./files');

/* Codex's entry scripts, which the page patch anchored on: one index-<hash>.js up to 26.1123, a run of
   <number>.<hash>.js at the end of the body from 26.1201. */
const ENTRY = /(?:<script type="module" (?:crossorigin )?src="\.\/assets\/(?:index-[\w-]+|\d+\.[0-9a-f]+)\.js"><\/script>)+/;
/* The tab bar button's menu entry in Codex's manifest, which the manifest patch changed. */
const OPEN_BUTTON = /\{(\s*)"command"\s*:\s*"chatgpt\.openSidebar"\s*,\s*"group"\s*:\s*"navigation"(\s*)\}/;
/* The description Codex gives the label of a folded user message, which only the patched page code holds, and the props
   the patch rewrote in it. */
const FOLD_KEY = 'Button label for expanding a truncated user message';
const FOLD_PROPS = /(\{[^{}]*\bcollapsedLineCount:([\w$]+)[^{}]*\btextTone:([\w$]+)[^{}]*\}=[\w$]+(?:,[\w$]+=void 0===[\w$]+\?[\w$]+:[\w$]+)*,[\w$]+=void 0===\2\?)(\d+)(:\2)/;

const parses = (text) => { try { new vm.Script(text, { filename: 'extension.js' }); return true; } catch (_) { return false; } };
const isJson = (text) => { try { JSON.parse(text); return true; } catch (_) { return false; } };

const TARGETS = Object.freeze([
  { name: 'Codex host', marks: ['/* CODEX-PLUS-HOST v', '/* CODEX-EXTRAS-HOST v'],
    suffixes: ['.codex-plus-host.bak', '.codex-extras-host.bak'],
    files: (dir) => [path.join(dir, 'out', 'extension.js')],
    usable: (text) => !!text.trim() && parses(text) },
  { name: 'Codex page', marks: ['<!-- CODEX-PLUS-PAGE v', '<!-- CODEX-EXTRAS-PAGE v'],
    suffixes: ['.codex-plus-page.bak', '.codex-extras-page.bak'],
    files: (dir) => [path.join(dir, 'webview', 'index.html')],
    usable: (text) => ENTRY.test(text) },
  { name: 'Codex manifest', marks: ['CODEX-PLUS-MANIFEST v', 'CODEX-EXTRAS-MANIFEST v'],
    suffixes: ['.codex-plus-manifest.bak', '.codex-extras-manifest.bak'],
    files: (dir) => [path.join(dir, 'package.json')],
    usable: (text) => isJson(text) && OPEN_BUTTON.test(text) },
  /* The page code's file is found by its backups: a file of the page code with no backup was not patched. */
  { name: 'Codex page code', marks: ['/*CODEX-PLUS-FOLD v', '/*CODEX-EXTRAS-FOLD v'],
    suffixes: ['.codex-plus-fold.bak', '.codex-extras-fold.bak'],
    files: (dir, suffixes) => foldFolders(dir).flatMap((d) => namesIn(d)
      .filter((n) => suffixes.some((s) => n.endsWith(`.js${s}`))).map((n) => path.join(d, n.slice(0, n.lastIndexOf('.js') + 3))))
      .filter((f, i, all) => all.indexOf(f) === i),
    usable: (text) => text.includes(FOLD_KEY) && FOLD_PROPS.test(text) },
]);
/* What the page patch added beside index.html. */
const PAGE_SCRIPTS = Object.freeze(['codex-plus-page.js', 'codex-extras-page.js']);
const ALL_MARKS = TARGETS.flatMap((t) => t.marks);
/* A temporary file of a write this extension made (src/files.js writeAtomic): <file><tag>.<pid>.<hex>.tmp, every tag
   starting .codex-plus or .codex-extras. One younger than TMP_AGE_MS may still be renamed into place. */
const TMP = /\.codex-(?:plus|extras)[\w.-]*\.\d+\.[0-9a-f]{8}\.tmp$/;
const TMP_AGE_MS = 10 * 60 * 1000;

const foldFolders = (dir) => [path.join(dir, 'webview', 'assets', 'async'), path.join(dir, 'webview', 'assets')];
const namesIn = (d) => { try { return fs.readdirSync(d); } catch (_) { return []; } };
const readOr = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return null; } };
const marked = (text, marks = ALL_MARKS) => typeof text === 'string' && marks.some((m) => text.includes(m));
const exists = (p) => { try { fs.lstatSync(p); return true; } catch (_) { return false; } };

/*
 * The folder's own version, from its manifest's backup when there is one and from the manifest otherwise: a manifest
 * backup of another version is not put back.
 */
function versionOf(dir) {
  for (const f of [path.join(dir, 'package.json'), ...TARGETS[2].suffixes.map((s) => path.join(dir, `package.json${s}`))]) {
    const text = readOr(f);
    if (text === null) continue;
    try { const v = JSON.parse(text).version; if (typeof v === 'string' && v) return v; } catch (_) { /* the next */ }
  }
  const m = /^openai\.chatgpt-(\d+(?:\.\d+)+)/i.exec(path.basename(dir));
  return m ? m[1] : '';
}

/* VS Code reads the manifests again once the extensions folder's extensions.json changes. */
function touchProfile(dir) {
  const file = path.join(path.dirname(path.resolve(dir)), 'extensions.json');
  const now = new Date();
  try { fs.utimesSync(file, now, now); } catch (_) { /* no extensions.json here */ }
}

/*
 * One file of one target: { file, state, why, removed } with state 'restored', 'clean' (no mark), 'missing', 'left' (a
 * mark and no usable backup) or 'failed'; `removed` lists the backups taken away once the file carries no mark.
 */
function restoreFile(t, file, dir) {
  const backups = t.suffixes.map((s) => file + s).filter(exists);
  let state = 'clean', why = '';
  for (const b of backups) {
    const text = readOr(b);
    if (text === null) continue;
    if (marked(text)) { why = `${path.basename(b)} carries a patch itself`; continue; }
    if (!t.usable(text)) { why = `${path.basename(b)} is not ${t.name}'s own file`; continue; }
    if (t.name === 'Codex manifest') {
      let v = '';
      try { v = JSON.parse(text).version; } catch (_) { /* checked above */ }
      const want = versionOf(dir);
      if (want && v !== want) { why = `${path.basename(b)} is of version ${v}, not ${want}`; continue; }
    }
    try {
      const r = moveBack(b, file);
      if (r.changed) { state = 'restored'; why = ''; if (t.name === 'Codex manifest') touchProfile(dir); break; }
    } catch (e) { state = 'failed'; why = `${path.basename(b)} could not be moved back: ${(e && e.code) || e}`; }
  }
  const now = readOr(file);
  if (now === null) return { file, state: state === 'restored' ? state : 'missing', why: why || 'not there' };
  if (marked(now, t.marks)) return { file, state: state === 'failed' ? 'failed' : 'left', why: why || 'no backup beside it' };
  /* The file carries no patch: a backup still beside it is of a patch already taken out, and Codex ships no file of
     that name. */
  const removed = [];
  for (const b of t.suffixes.map((s) => file + s)) {
    if (!exists(b)) continue;
    try { fs.unlinkSync(b); removed.push(b); } catch (_) { /* gone, or left for the next run */ }
  }
  return { file, state, why: '', removed };
}

function sweepTemporary(dir, now = Date.now()) {
  const gone = [];
  const folders = [dir, path.join(dir, 'out'), path.join(dir, 'webview'), ...foldFolders(dir)];
  for (const d of folders) {
    for (const n of namesIn(d)) {
      if (!TMP.test(n)) continue;
      const f = path.join(d, n);
      try {
        const st = fs.lstatSync(f);
        if (!st.isFile() || now - st.mtimeMs < TMP_AGE_MS) continue;
        fs.unlinkSync(f);
        gone.push(f);
      } catch (_) { /* gone, or left for the next run */ }
    }
  }
  return gone;
}

/*
 * Puts back one Codex folder. Returns { dir, version, files: [restoreFile()], removed: [paths], changed }, `changed`
 * when anything on disk changed.
 */
function restoreFolder(dir, { now = Date.now() } = {}) {
  const out = { dir, version: versionOf(dir), files: [], removed: [], changed: false };
  for (const t of [...TARGETS].reverse()) {
    for (const file of t.files(dir, t.suffixes)) {
      let r;
      try { r = restoreFile(t, file, dir); } catch (e) { r = { file, state: 'failed', why: (e && e.message) || String(e) }; }
      r.target = t.name;
      out.files.push(r);
      out.removed.push(...(r.removed || []));
      if (r.state === 'restored') out.changed = true;
    }
  }
  /* The page script goes once index.html no longer loads it. */
  const page = readOr(path.join(dir, 'webview', 'index.html'));
  if (page !== null && !marked(page, TARGETS[1].marks)) {
    for (const n of PAGE_SCRIPTS) {
      const f = path.join(dir, 'webview', n);
      if (!exists(f)) continue;
      try { fs.unlinkSync(f); out.removed.push(f); } catch (_) { /* left for the next run */ }
    }
  }
  out.removed.push(...sweepTemporary(dir, now));
  if (out.removed.length) out.changed = true;
  return out;
}

/** The Codex folders in an extensions folder, every version VS Code has left there, marked for deletion or not. */
function codexFolders(extensionsDir) {
  return namesIn(extensionsDir).filter((n) => /^openai\.chatgpt-/i.test(n)).map((n) => path.join(extensionsDir, n))
    .filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (_) { return false; } });
}

/* One line for the log about one folder's result, '' when nothing was there to put back. */
function describe(r) {
  const did = r.files.filter((f) => f.state === 'restored').map((f) => f.target);
  const left = r.files.filter((f) => f.state === 'left' || f.state === 'failed').map((f) => `${f.target} (${f.why})`);
  const parts = [];
  if (did.length) parts.push(`put back ${did.join(', ')}`);
  if (r.removed.length) parts.push(`removed ${r.removed.map((f) => path.basename(f)).join(', ')}`);
  if (left.length) parts.push(`left patched: ${left.join('; ')}`);
  return parts.length ? `${path.basename(r.dir)}: ${parts.join('; ')}` : '';
}

module.exports = { TARGETS, PAGE_SCRIPTS, ALL_MARKS, TMP, TMP_AGE_MS, versionOf, restoreFile, restoreFolder, sweepTemporary, codexFolders, describe, marked };
