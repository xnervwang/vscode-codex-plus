// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The checks of the patches against a Codex build that is not installed (src/build-check.js): which files of a package
 * are fetched for the fold of a user message, the line each target gives when its file is missing or does not fit, and
 * every target passing on the pristine files of each Codex installed here. Codex's installed files are only read.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function codexInstalls() {
  const out = [];
  for (const root of [path.join(os.homedir(), '.vscode-server', 'extensions'), path.join(os.homedir(), '.vscode', 'extensions')]) {
    let names = [];
    try { names = fs.readdirSync(root); } catch (_) { continue; }
    for (const n of names) if (/^openai\.chatgpt-/.test(n) && fs.existsSync(path.join(root, n, 'out', 'extension.js'))) out.push(path.join(root, n));
  }
  return out;
}

module.exports = async ({ eq, note }) => {
  const build = require('../../src/build-check');
  const code = require('../../src/page-code');
  const K = code.KNOWN[0];
  const at = (p, size) => ({ path: p, size });
  const entries = [
    at(build.HOST, 3000000), at(build.PAGE, 4000), at(build.MANIFEST, 2000),
    at('webview/assets/async/111.aaaa.js', 1300000),
    at('webview/assets/async/222.bbbb.js', 900000),
    at('webview/assets/async/333.cccc.js', 1050000),
    at(`webview/assets/async/${K}.dddd.js`, 50000),
    at('webview/assets/444.eeee.js', 1000000),
    at('webview/assets/async/555.ffff.css', 1000000),
    at('webview/assets/async/sub/666.gggg.js', 1000000),
    at('out/777.hhhh.js', 1000000),
  ];
  eq(build.foldCandidates(entries, 1000000),
    [`webview/assets/async/${K}.dddd.js`, 'webview/assets/444.eeee.js', 'webview/assets/async/333.cccc.js', 'webview/assets/async/222.bbbb.js'],
    'the page code fetched for the fold is the file under a number in KNOWN whatever its size, then the scripts of webview/assets and '
    + 'its async folder within a quarter of the installed fold\'s size, nearest first; other folders, other types and sizes further off are left');
  const many = Array.from({ length: build.FOLD_MAX + 5 }, (_, i) => at(`webview/assets/async/${i}.x.js`, 1000000 + i));
  eq([build.foldCandidates(many, 1000000).length, build.filesToFetch(entries, 1000000).slice(0, 3)], [build.FOLD_MAX, [build.HOST, build.PAGE, build.MANIFEST]],
    'at most FOLD_MAX page code files are fetched, after the host bundle, the page and the manifest');

  const failing = (lines) => lines.filter((l) => !l.ok).map((l) => l.text.slice(0, l.text.indexOf(':')));
  eq(failing(build.check(new Map())), ['host', 'page', 'manifest', 'page code'],
    'a package without the files fails every target, the page code saying none of the files read has the fold');

  /* Codex's collapsible text, reduced to what the edit anchors on (as in 50e-page-code.js), and a file that only draws
     the label, as 26.1204.51411 has one. */
  const FOLD = 'export function S(e){let x,V=f(61),{children:$,promptId:K,previewFormat:Q,collapsedLineCount:H,collapseIndicator:Y,'
    + 'streamingPreview:Z,textTone:J,text:X}=e,ee=void 0===$?j:$,et=void 0===H?20:H,en=void 0===Y?"ellipsis":Y;return et}'
    + `function f(){return[]}function j(){}const label={description:"${code.KEY}"};\n`;
  const LABEL_ONLY = `export const label={description:"${code.KEY}"};\n`;
  const pageLine = (files) => build.check(new Map(files)).find((l) => l.text.startsWith('page code:'));
  const two = pageLine([['webview/assets/async/1.a.js', LABEL_ONLY], ['webview/assets/async/2.b.js', FOLD], ['webview/assets/async/3.c.js', 'x']]);
  eq([two.ok, two.text.includes('2.b.js'), two.text.includes('does not list yet')], [true, true, true],
    'of two files with the label the one with the edit\'s anchor is the fold, and the line says when its number is not in KNOWN');
  const rewritten = pageLine([['webview/assets/async/1.a.js', LABEL_ONLY]]);
  eq(rewritten.ok, false, 'a single file with the label but without the anchor fails: Codex has rewritten the fold');

  const installs = codexInstalls();
  if (!installs.length) { note('no Codex installed here, so the checks were not run on a real build'); return; }
  const targets = [require('../../src/host'), require('../../src/webview-inject'), require('../../src/manifest')];
  for (const dir of installs) {
    const pristine = (file, suffix) => fs.readFileSync(fs.existsSync(file + suffix) ? file + suffix : file, 'utf8');
    const files = new Map([build.HOST, build.PAGE, build.MANIFEST].map((p, i) => [p, pristine(targets[i].targetFile(dir), targets[i].BACKUP_SUFFIX)]));
    const fold = await code.prepare(dir);
    if (fold) files.set(path.relative(dir, fold).split(path.sep).join('/'), pristine(fold, code.BACKUP_SUFFIX));
    const lines = build.check(files);
    eq(lines.filter((l) => !l.ok).map((l) => l.text), [], `every target passes on the pristine files of ${path.basename(dir)}`);
  }
};
