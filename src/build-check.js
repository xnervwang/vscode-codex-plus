// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks this extension's patches against a Codex build that is not installed: each patch target is run through its
 * own patchSource on the build's files, as it would be on that build once installed. test/against-latest.js runs these
 * on the build the marketplace ships now, and the managed updates of Codex (src/update-hold.js) run them on a newer
 * build before installing it, with only the files named here fetched from its package.
 *
 * Files are given as a Map from a path relative to the extension's folder, with forward slashes, to its text. The
 * page code that folds a user message is in a file named by a number and a hash that change from one build to the
 * next; foldCandidates() picks the files of a package that may hold it, and check() finds it among those given.
 */
const host = require('./host');
const page = require('./webview-inject');
const manifest = require('./manifest');
const pageCode = require('./page-code');

const HOST = 'out/extension.js';
const PAGE = 'webview/index.html';
const MANIFEST = 'package.json';
const ASSETS = /^webview\/assets\/(?:async\/)?([^/]+)\.js$/;
/* The size of the file with the fold when none is known, close to its size in 26.1201 to 26.1209. */
const FOLD_SIZE = 1000000;
/* How far a candidate's size may be from the fold's size in the installed build, and how many are fetched at most. */
const FOLD_SPREAD = 0.25;
const FOLD_MAX = 16;

const base = (p) => p.slice(p.lastIndexOf('/') + 1);

/*
 * The paths of the page code files in [{ path, size }] that may hold the fold: those whose number is in
 * src/page-code.js KNOWN, then, nearest first, those whose size is within FOLD_SPREAD of `reference`, the size of the
 * file with the fold in the installed build. Each build gives that file a new number but has kept its size.
 */
function foldCandidates(entries, reference = FOLD_SIZE) {
  const scripts = entries.filter((e) => ASSETS.test(e.path));
  const known = scripts.filter((e) => pageCode.KNOWN.some((k) => base(e.path).startsWith(`${k}.`)));
  const near = scripts.filter((e) => !known.includes(e) && Math.abs(e.size - reference) <= reference * FOLD_SPREAD)
    .sort((a, b) => Math.abs(a.size - reference) - Math.abs(b.size - reference));
  return [...known, ...near].slice(0, FOLD_MAX).map((e) => e.path);
}

/* Every file a check of a package fetches. */
function filesToFetch(entries, reference) {
  return [HOST, PAGE, MANIFEST, ...foldCandidates(entries, reference)];
}

/*
 * Runs every patch target on `files`. Returns [{ ok, text }]: one line for each target, `ok` false when the target
 * would not go in whole, and `text` saying which target and why. A missing file fails its target.
 */
function check(files) {
  const lines = [];
  const say = (ok, text) => lines.push({ ok, text });
  const hostText = files.get(HOST);
  if (typeof hostText !== 'string') say(false, `host: ${HOST} is not in the package`);
  else {
    const h = host.patchSource(hostText);
    if (h.error) say(false, `host: ${h.error}`);
    else if (!h.skipped.length) say(true, `host: every edit matches once (${h.chosen.map((c) => c.name).join(', ')}) and parses`);
    /* Users would get the patch without an optional group that does not fit, with only a line in the log to say so. */
    for (const s of (h.skipped || [])) say(false, `host: the optional group "${s.name}" would be left out: ${s.error}`);
    const taken = [...new Set([...hostText.matchAll(new RegExp(`(?:^|[^\\w$])(${host.LOCAL_PREFIX}[A-Z][\\w$]*)`, 'g'))].map((x) => x[1]))];
    if (taken.length) say(false, `names: this build has its own ${taken.join(', ')}, which the host edits' prefix ${host.LOCAL_PREFIX} was to keep clear of`);
    else say(true, `names: no name in this build starts with ${host.LOCAL_PREFIX}, the prefix of the names the host edits declare`);
  }
  const pageText = files.get(PAGE);
  if (typeof pageText !== 'string') say(false, `page: ${PAGE} is not in the package`);
  else {
    const p = page.patchSource(pageText);
    say(!p.error, p.error ? `page: ${p.error}` : 'page: the script tag goes in ahead of the entry script');
  }
  const manifestText = files.get(MANIFEST);
  if (typeof manifestText !== 'string') say(false, `manifest: ${MANIFEST} is not in the package`);
  else {
    const m = manifest.patchSource(manifestText);
    say(!m.error, m.error ? `manifest: ${m.error}` : 'manifest: the tab bar button gets its "when", and the result is JSON');
  }
  const scripts = [...files].filter(([p, t]) => ASSETS.test(p) && typeof t === 'string').map(([file, text]) => ({ file, text }));
  const folds = pageCode.holdersAmong(scripts);
  if (folds.length !== 1) say(false, `page code: the fold of a user message is in ${folds.length} of the ${scripts.length} files read, expected one`);
  else {
    const pc = pageCode.patchSource(files.get(folds[0]));
    const at = base(folds[0]);
    const listed = pageCode.KNOWN.some((k) => at.startsWith(`${k}.`));
    say(!pc.error, pc.error ? `page code: ${pc.error}`
      : `page code: the fold of a user message is in ${at}${listed ? '' : ', a number KNOWN in src/page-code.js does not list yet'}`);
  }
  return lines;
}

module.exports = { HOST, PAGE, MANIFEST, FOLD_SIZE, FOLD_MAX, foldCandidates, filesToFetch, check };
