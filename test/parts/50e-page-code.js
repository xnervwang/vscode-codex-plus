// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch to the code of Codex's page (src/page-code.js), which makes Codex fold a user message at the line count
 * the page script sets instead of at Codex's 20: the edit on a stand-in of Codex's collapsible text and on each Codex
 * installed here, and applying and restoring it on a copy. Codex's installed files are only read.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { pathToFileURL } = require('url');

function codexInstalls() {
  const out = [];
  for (const root of [path.join(os.homedir(), '.vscode-server', 'extensions'), path.join(os.homedir(), '.vscode', 'extensions')]) {
    let names = [];
    try { names = fs.readdirSync(root); } catch (_) { continue; }
    for (const n of names) if (/^openai\.chatgpt-/.test(n) && fs.existsSync(path.join(root, n, 'webview', 'assets'))) out.push(path.join(root, n));
  }
  return out;
}

module.exports = async ({ ok, bad, note, eq, tmp }) => {
  const code = require('../../src/page-code');
  const adapters = require('../../src/adapters');
  const listed = adapters.find((t) => t.name === 'Codex page code');
  eq([!!listed, listed && listed.standsAlone, typeof (listed && listed.prepare)], [true, true, 'function'],
    'adapters lists the page code target, which stands alone and has a prepare() that finds the Codex file the target patches');

  /* Codex's collapsible text in the shape 26.1201.41126 minifies it to, reduced to what the edit anchors on. */
  const STAND_IN = 'export function S(e){let x,V=f(61),{children:$,promptId:K,previewFormat:Q,collapsedLineCount:H,collapseIndicator:Y,'
    + 'streamingPreview:Z,textTone:J,text:X}=e,ee=void 0===$?j:$,et=void 0===H?20:H,en=void 0===Y?"ellipsis":Y;return et}'
    + `function f(){return[]}function j(){}const label={id:"codex.userMessage.showMore",defaultMessage:"Show more",description:"${code.KEY}"};\n`;
  const site = (name) => {
    const dir = tmp(name);
    const async = path.join(dir, 'webview', 'assets', 'async');
    fs.mkdirSync(async, { recursive: true });
    fs.writeFileSync(path.join(async, '11.aaaa.js'), 'export const other=1;\n');
    /* A translation names the label by its id only, so it is not the file with the fold. */
    fs.writeFileSync(path.join(async, '12.bbbb.js'), 'export default{"codex.userMessage.showMore":"Mehr anzeigen"};\n');
    return { dir, async };
  };

  const a = site('known');
  const file = path.join(a.async, `${code.KNOWN[0]}.cccc.js`);
  fs.writeFileSync(file, STAND_IN);
  eq(await code.prepare(a.dir), file, 'prepare() finds the file under a number in KNOWN');
  eq(code.status(a.dir), 'clean', 'status() says clean before the patch');
  const r = code.apply(a.dir);
  eq([r.current, r.changed], [true, true], 'apply() patches it', r);
  eq(code.status(a.dir), 'patched', 'status() says patched afterwards');
  eq(fs.readFileSync(file + code.BACKUP_SUFFIX, 'utf8'), STAND_IN, 'the backup holds the original');

  /* What the patched default gives, run as the module it is. */
  const patched = fs.readFileSync(file, 'utf8');
  const asModule = path.join(tmp('module'), 'patched.mjs');
  fs.writeFileSync(asModule, patched);
  const S = (await import(pathToFileURL(asModule).href)).S;
  const run = (lines, props) => { if (lines === undefined) delete globalThis.codexExtrasFoldLines; else globalThis.codexExtrasFoldLines = lines; return S(props); };
  eq([run(8, { textTone: 'user-message' }), run(12, { textTone: 'user-message' }), run(8, {}), run(8, { textTone: 'user-message', collapsedLineCount: 3 }),
    run(undefined, { textTone: 'user-message' }), run(0, { textTone: 'user-message' }), run(1, { textTone: 'user-message' })],
  [8, 12, 20, 3, 20, 20, 20], 'the patched fold takes the page\'s count for a user message, keeps Codex\'s 20 for any other tone and for a count '
    + 'below 2 or none, and leaves a count Codex passes alone');
  delete globalThis.codexExtrasFoldLines;

  eq(code.apply(a.dir).changed, false, 'a second apply() leaves the patched file as it is');
  eq(code.restore(a.dir).changed, true, 'restore() puts the original back');
  eq([fs.readFileSync(file, 'utf8') === STAND_IN, fs.existsSync(file + code.BACKUP_SUFFIX)], [true, false], 'the restored file is the original byte for byte, and its backup is gone');

  /* A restore in one window and a patch in another at the same moment, as for the other targets (50-patch.js): the
     patch is run from inside the restore's rename, right after the original lands. */
  code.apply(a.dir);
  const realRename = fs.renameSync;
  let other = '';
  fs.renameSync = (from, to) => {
    realRename.call(fs, from, to);
    if (to !== file || other) return;
    other = 'clean';
    if (!fs.readFileSync(file, 'utf8').includes(code.ANY_MARK)) other = code.apply(a.dir).current ? 'patched' : 'not patched';
  };
  try { code.restore(a.dir); } finally { fs.renameSync = realRename; }
  const keptBackup = fs.existsSync(file + code.BACKUP_SUFFIX) && !fs.readFileSync(file + code.BACKUP_SUFFIX, 'utf8').includes(code.ANY_MARK);
  eq([other, fs.readFileSync(file, 'utf8').includes(code.ANY_MARK), keptBackup, code.status(a.dir)], ['patched', true, true, 'patched'],
    'a patch landing just after a restore keeps its backup, and the target reads as patched');
  code.restore(a.dir);

  const b = site('renamed');
  const moved = path.join(b.async, '900001.dddd.js');
  fs.writeFileSync(moved, STAND_IN);
  eq([code.status(b.dir), code.located(b.dir)], ['missing', false], 'a file under a number KNOWN does not list is not found without reading the files');
  const both = [code.prepare(b.dir), code.prepare(b.dir)];
  eq(await both[0], moved, 'prepare() reads them and finds it');
  eq([await both[1], code.located(b.dir)], [moved, true], 'a second prepare() during the read gets the same file; located() is then true');
  eq(code.apply(b.dir).current, true, 'apply() then patches it');
  eq(code.targetFile(b.dir), moved, 'found from then on by its backup');
  code.restore(b.dir);

  const c = site('twice');
  fs.writeFileSync(path.join(c.async, '900002.eeee.js'), STAND_IN);
  fs.writeFileSync(path.join(c.async, '900003.ffff.js'), STAND_IN);
  eq([await code.prepare(c.dir), code.status(c.dir)], ['', 'missing'], 'with two files holding the fold, neither is patched: patching one would leave the other folding at Codex\'s count');

  /* Codex 26.1204.51411 also draws the label for a message it clips at a fixed height, with no line count. */
  const clipped = 'export function C(e){let{text:t,expanded:T}=e;return{style:{maxHeight:"8lh"},label:T?"Show less":'
    + `{id:"codex.userMessage.showMore",defaultMessage:"Show more",description:"${code.KEY}"}}}\n`;
  const e2 = site('clipped');
  const real = path.join(e2.async, '900004.hhhh.js');
  fs.writeFileSync(real, STAND_IN);
  fs.writeFileSync(path.join(e2.async, '900005.iiii.js'), clipped);
  eq([await code.holders(e2.dir), await code.prepare(e2.dir)], [[real], real],
    'with the fold in one file and only the label in another, prepare() picks the file with the fold');
  const e3 = site('clipped-patched');
  const marked = path.join(e3.async, '900006.jjjj.js');
  fs.writeFileSync(marked, code.patchSource(STAND_IN).out);
  fs.writeFileSync(path.join(e3.async, '900007.kkkk.js'), clipped);
  eq(await code.holders(e3.dir), [marked], 'the same file is picked once it carries the patch, though its fold no longer has the shape the edit anchors on');

  const d = site('reshaped');
  fs.writeFileSync(path.join(d.async, `${code.KNOWN[0]}.gggg.js`), STAND_IN.replace('et=void 0===H?20:H', 'et=H??20'));
  const no = code.apply(d.dir);
  eq([no.current, /not supported yet$/.test(no.message)], [false, true], 'a Codex whose fold is written another way is left alone and reported as not supported yet', no);

  const installs = codexInstalls();
  if (!installs.length) note('no Codex extension installed here: the page code edit was not checked against a real build');
  for (const dir of installs) {
    const name = path.basename(dir);
    const found = await code.holders(dir);
    if (found.length !== 1) { bad(`${name}: the fold is in ${found.length} files of Codex's page code, expected one`); continue; }
    const at = path.basename(found[0]);
    const backup = found[0] + code.BACKUP_SUFFIX;
    const p = code.patchSource(fs.readFileSync(fs.existsSync(backup) ? backup : found[0], 'utf8'));
    if (p.error) { bad(`${name}: page code: ${p.error}`); continue; }
    const out = path.join(tmp(`check-${name}`), 'patched.mjs');
    fs.writeFileSync(out, p.out);
    const checked = spawnSync(process.execPath, ['--check', out], { encoding: 'utf8' });
    if (checked.status !== 0) bad(`${name}: the patched page code does not parse: ${String(checked.stderr).slice(0, 300)}`);
    else ok(`${name}: the fold is in ${at}, its edit matches once and the result parses`);
    if (!code.KNOWN.some((k) => at.startsWith(`${k}.`))) note(`${name}: the fold is in ${at}, under a number src/page-code.js KNOWN does not list`);
  }
};
