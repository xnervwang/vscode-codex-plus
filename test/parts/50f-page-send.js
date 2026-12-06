// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch to the submit in Codex's page code (src/page-send.js), which lets the page draw a sent message as a pending
 * row before the extension host answers. Codex's installed files are only read.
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
  const code = require('../../src/page-send');
  const adapters = require('../../src/adapters');
  const listed = adapters.find((t) => t.name === 'Codex page code (sending)');
  eq([!!listed, listed && listed.standsAlone, typeof (listed && listed.prepare), adapters.indexOf(listed) === adapters.length - 1],
    [true, true, 'function', true], 'adapters ends with the sending target, which stands alone and finds its file with prepare()');

  /* Codex's submit in the shape 26.1201.41126 minifies it to, reduced to what the edit anchors on: the follow-up action,
     then the condition of the pending row, which returns the row or nothing. */
  const STAND_IN = 'export function S({C:C,ew:ew,P:P,ea:ea,ta:ta,to:to,t:t,K:K,eM:eM,ek:ek,eb:eb,eD:eD}){let o;'
    + 'null!=C||"queue"===ew?o="queue":"steer"===ew&&(o="send-now");let e2=en(ew),'
    + 'tl=!P||"local"!==ea.type||null==ta||null==to||"queue"===o||null!=t||null!=K.prepareFileAttachments||null!=eM||null!=ek'
    + '||K.presentationSuggestionDraftOverride?.isAttached===!0||null!=eb||eD.trimStart().startsWith("/")?void 0:{id:to,submissionIntent:"start"};'
    + 'return tl}function en(e){return e}\n';
  const site = (name) => {
    const dir = tmp(name);
    const async = path.join(dir, 'webview', 'assets', 'async');
    fs.mkdirSync(async, { recursive: true });
    fs.writeFileSync(path.join(async, '11.aaaa.js'), 'export const other=1;\n');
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

  /* What the patched condition gives, with the patched file run as a module. `on` stands for the value the page script
     (src/page/codex-extras-page.js) gives globalThis.codexExtrasSentAtOnce, the switch the patched condition reads. */
  const asModule = path.join(tmp('module'), 'patched.mjs');
  fs.writeFileSync(asModule, fs.readFileSync(file, 'utf8'));
  const S = (await import(pathToFileURL(asModule).href)).S;
  const idle = { C: null, ew: 'queue', P: false, ea: { type: 'local' }, ta: 'thread-1', to: 'message-1', t: null, K: {}, eM: null, ek: null, eb: null, eD: 'Run the tests.' };
  const row = (on, over = {}) => {
    if (on === undefined) delete globalThis.codexExtrasSentAtOnce; else globalThis.codexExtrasSentAtOnce = on;
    const got = S({ ...idle, ...over });
    return got ? got.id : null;
  };
  eq([row(true), row(true, { ew: 'steer' })], ['message-1', 'message-1'],
    'with the page script\'s switch on, a message sent from the box of an idle conversation gets its pending row, whatever the follow-up action');
  eq([row(undefined), row(false), row(undefined, { ew: 'steer' })], [null, null, null],
    'with the switch unset or off, Codex\'s own condition holds: no pending row outside its desktop app');
  eq([row(undefined, { P: true, ew: 'steer' }), row(undefined, { P: true })], ['message-1', null],
    'with the switch unset, Codex\'s desktop app keeps its own condition: a row for the steer action, none for the queue action');
  eq([row(true, { C: 2 }), row(true, { to: null }), row(true, { eD: '/rename Tests' }), row(true, { K: { prepareFileAttachments: () => {} } }),
    row(true, { ea: { type: 'cloud' } }), row(true, { ta: null })], [null, null, null, null, null, null],
  'with the switch on there is still no row for an edit of a queued message, a send while a reply runs, a slash command, files still to prepare, '
    + 'a cloud target or a message with no conversation yet');
  delete globalThis.codexExtrasSentAtOnce;

  eq(code.apply(a.dir).changed, false, 'a second apply() leaves the patched file as it is');
  eq(code.restore(a.dir).changed, true, 'restore() puts the original back');
  eq([fs.readFileSync(file, 'utf8') === STAND_IN, fs.existsSync(file + code.BACKUP_SUFFIX)], [true, false], 'the restored file is the original byte for byte, and its backup is gone');

  const b = site('renamed');
  const moved = path.join(b.async, '900001.dddd.js');
  fs.writeFileSync(moved, STAND_IN);
  eq([code.status(b.dir), code.located(b.dir)], ['missing', false], 'a file whose number is missing from KNOWN is found only once the files are read');
  eq(await code.prepare(b.dir), moved, 'prepare() reads every file and finds that one');
  eq(code.apply(b.dir).current, true, 'apply() then patches it');
  eq(code.targetFile(b.dir), moved, 'found from then on by its backup');
  code.restore(b.dir);

  const c = site('twice');
  fs.writeFileSync(path.join(c.async, '900002.eeee.js'), STAND_IN);
  fs.writeFileSync(path.join(c.async, '900003.ffff.js'), STAND_IN);
  eq([await code.prepare(c.dir), code.status(c.dir)], ['', 'missing'], 'with two files holding the submit, neither is patched');

  const d = site('reshaped');
  fs.writeFileSync(path.join(d.async, `${code.KNOWN[0]}.gggg.js`), STAND_IN.replace('"queue"===o||', ''));
  const no = code.apply(d.dir);
  eq([no.current, /not supported yet$/.test(no.message)], [false, true], 'apply() leaves a Codex that writes the condition another way alone and reports it as not supported yet', no);

  const installs = codexInstalls();
  if (!installs.length) note('no Codex extension installed here: the sending edit was not checked against a real build');
  for (const dir of installs) {
    const name = path.basename(dir);
    const found = await code.holders(dir);
    if (found.length !== 1) { bad(`${name}: the message box's submit is in ${found.length} files of Codex's page code, expected one`); continue; }
    const at = path.basename(found[0]);
    const backup = found[0] + code.BACKUP_SUFFIX;
    const p = code.patchSource(fs.readFileSync(fs.existsSync(backup) ? backup : found[0], 'utf8'));
    if (p.error) { bad(`${name}: page code: ${p.error}`); continue; }
    const out = path.join(tmp(`check-${name}`), 'patched.mjs');
    fs.writeFileSync(out, p.out);
    const checked = spawnSync(process.execPath, ['--check', out], { encoding: 'utf8' });
    if (checked.status !== 0) bad(`${name}: the patched page code does not parse: ${String(checked.stderr).slice(0, 300)}`);
    else ok(`${name}: the message box's submit is in ${at}, its edit matches once and the result parses`);
    if (!code.KNOWN.some((k) => at.startsWith(`${k}.`))) note(`${name}: the message box's submit is in ${at}, under a number src/page-send.js KNOWN does not list`);
  }
};
