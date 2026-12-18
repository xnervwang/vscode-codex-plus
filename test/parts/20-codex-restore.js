// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex's own files put back (src/codex-restore.js) in folders patched the way earlier releases left them
 * (test/codex-folder.js): the folder ends byte for byte as it was before the patch, a second run changes nothing, each
 * version's folder is put back from its own backups only, and a file whose backup cannot stand for it is left and
 * reported.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp }) => {
  const r = require('../../src/codex-restore');
  const c = require('../codex-folder');
  const states = (x) => x.files.map((f) => [f.target, f.state]);

  /* A patched folder: every target, the page script, and a temporary file of a write that was stopped. */
  const exts = tmp('exts');
  const dir = path.join(exts, 'openai.chatgpt-26.1215.22330-linux-x64');
  c.make(dir, '26.1215.22330');
  const clean = c.snapshot(dir);
  c.patch(dir);
  const stale = path.join(dir, 'out', 'extension.js.codex-plus-host.tmp.4242.0badc0de.tmp');
  fs.writeFileSync(stale, 'half');
  const old = new Date(Date.now() - 60 * 60 * 1000);
  fs.utimesSync(stale, old, old);
  const fresh = path.join(dir, 'webview', 'index.html.codex-plus.4243.0badc0df.tmp');
  fs.writeFileSync(fresh, 'being written');
  fs.writeFileSync(path.join(exts, 'extensions.json'), '[]');
  const touched = new Date(Date.now() - 24 * 3600 * 1000);
  fs.utimesSync(path.join(exts, 'extensions.json'), touched, touched);
  const first = r.restoreFolder(dir);
  eq(states(first), [['Codex page code', 'restored'], ['Codex manifest', 'restored'], ['Codex page', 'restored'], ['Codex host', 'restored']],
    'each of the four patched files is put back from its backup');
  fs.unlinkSync(fresh);
  eq(c.snapshot(dir), clean, 'the folder is as it was before the patch: no backup, no page script, no stopped write left');
  eq(fs.statSync(path.join(exts, 'extensions.json')).mtimeMs > touched.getTime() + 1000, true,
    'putting the manifest back touches extensions.json, which has VS Code read the manifests again');
  eq(first.removed.map((f) => path.basename(f)).sort(), ['codex-plus-page.js', 'extension.js.codex-plus-host.tmp.4242.0badc0de.tmp'],
    'the page script and the temporary file are reported as removed');
  const again = r.restoreFolder(dir);
  eq([again.changed, again.files.every((f) => f.state === 'clean'), r.describe(again), c.snapshot(dir)], [false, true, '', clean],
    'a second run finds nothing to do and says nothing');

  /* A temporary file still young may be about to be renamed into place, and stays. */
  const d0 = path.join(tmp('young-tmp'), 'openai.chatgpt-26.1215.22330-linux-x64');
  c.make(d0, '26.1215.22330');
  const young = path.join(d0, 'webview', 'index.html.codex-plus.4244.0badc0e0.tmp');
  fs.writeFileSync(young, 'x');
  r.restoreFolder(d0);
  eq(fs.existsSync(young), true, 'a temporary file younger than ten minutes is left');

  /* Under the earlier name, Codex Extras. */
  const d1 = path.join(tmp('earlier'), 'openai.chatgpt-26.1201.41126-linux-x64');
  c.make(d1, '26.1201.41126');
  const clean1 = c.snapshot(d1);
  c.patch(d1, { earlier: true });
  r.restoreFolder(d1);
  eq(c.snapshot(d1), clean1, 'a patch written under the earlier name is taken out with its backups and its page script');

  /* Both names' backups beside one file: the current one is used and the earlier one goes. */
  const d2 = path.join(tmp('both'), 'openai.chatgpt-26.1209.32027-linux-x64');
  const files2 = c.make(d2, '26.1209.32027');
  const host = path.join(d2, c.TARGET.host);
  fs.writeFileSync(host + c.MARKS.earlier.suffix.host, '/* an earlier copy */ var stale = 1;\n');
  c.patch(d2, { kinds: ['host'] });
  const x2 = r.restoreFolder(d2);
  eq([fs.readFileSync(host, 'utf8') === files2[c.TARGET.host], fs.existsSync(host + c.MARKS.earlier.suffix.host), x2.files.find((f) => f.target === 'Codex host').state],
    [true, false, 'restored'], 'with backups under both names the current one is put back and the earlier one removed');

  /* A backup that cannot stand for the file leaves the file patched, and says so. */
  const d3 = path.join(tmp('bad-backups'), 'openai.chatgpt-26.1209.32027-linux-x64');
  c.make(d3, '26.1209.32027');
  c.patch(d3);
  fs.writeFileSync(path.join(d3, c.TARGET.host) + c.MARKS.now.suffix.host, 'this is not ( javascript');
  fs.writeFileSync(path.join(d3, c.TARGET.page) + c.MARKS.now.suffix.page, `${c.MARKS.now.page}<html></html>`);
  const manifestBackup = path.join(d3, c.TARGET.manifest) + c.MARKS.now.suffix.manifest;
  fs.writeFileSync(manifestBackup, fs.readFileSync(manifestBackup, 'utf8').replace('"version": "26.1209.32027"', '"version": "26.1123.92249"'));
  const x3 = r.restoreFolder(d3);
  eq(states(x3), [['Codex page code', 'restored'], ['Codex manifest', 'left'], ['Codex page', 'left'], ['Codex host', 'left']],
    'a backup that does not parse, one that carries a patch itself and one of another Codex version are not put back');
  eq(x3.files.filter((f) => f.state === 'left').map((f) => f.why), [
    'package.json.codex-plus-manifest.bak is of version 26.1123.92249, not 26.1209.32027',
    'index.html.codex-plus-page.bak carries a patch itself',
    'extension.js.codex-plus-host.bak is not Codex host\'s own file'], 'and each says why');
  eq([fs.existsSync(path.join(d3, 'webview', c.MARKS.now.script)), fs.existsSync(manifestBackup)], [true, true],
    'while index.html still loads the page script, the script stays, and so do the backups of files still patched');
  eq(/left patched: Codex manifest/.test(r.describe(x3)), true, 'the log line names what was left patched');

  /* A patched file with no backup at all. */
  const d4 = path.join(tmp('no-backup'), 'openai.chatgpt-26.1209.32027-linux-x64');
  c.make(d4, '26.1209.32027');
  c.patch(d4, { kinds: ['host'] });
  fs.unlinkSync(path.join(d4, c.TARGET.host) + c.MARKS.now.suffix.host);
  eq(r.restoreFolder(d4).files.find((f) => f.target === 'Codex host'), { file: path.join(d4, c.TARGET.host), state: 'left', why: 'no backup beside it', target: 'Codex host' },
    'a patched file with no backup is left and reported');

  /* A file gone with its backup still there comes back. */
  const d5 = path.join(tmp('file-gone'), 'openai.chatgpt-26.1209.32027-linux-x64');
  const files5 = c.make(d5, '26.1209.32027');
  c.patch(d5, { kinds: ['host'] });
  fs.unlinkSync(path.join(d5, c.TARGET.host));
  r.restoreFolder(d5);
  eq(fs.readFileSync(path.join(d5, c.TARGET.host), 'utf8'), files5[c.TARGET.host], 'a file removed with its backup left is put back from the backup');

  /* Codex updated by VS Code: the folder of the earlier version, marked for deletion, patched; the current one patched
     from its own Codex; a third one never patched. Each gets its own file back. */
  const ex = tmp('updated');
  const X = path.join(ex, 'openai.chatgpt-26.1209.32027-linux-x64'), Y = path.join(ex, 'openai.chatgpt-26.1215.22330-linux-x64');
  const Z = path.join(ex, 'openai.chatgpt-26.1212.42035-linux-x64');
  c.make(X, '26.1209.32027', 'x'); const cx = c.snapshot(X); c.patch(X);
  c.make(Y, '26.1215.22330', 'y'); const cy = c.snapshot(Y); c.patch(Y);
  c.make(Z, '26.1212.42035', 'z'); const cz = c.snapshot(Z);
  fs.writeFileSync(path.join(ex, '.obsolete'), JSON.stringify({ 'openai.chatgpt-26.1209.32027-linux-x64': true }));
  fs.mkdirSync(path.join(ex, 'xnervwang.agent-tower-1.1.0'));
  eq(r.codexFolders(ex).map((d) => path.basename(d)).sort(), [path.basename(X), path.basename(Z), path.basename(Y)].sort(),
    'every Codex folder is put back, the one VS Code marked for deletion too');
  for (const d of r.codexFolders(ex)) r.restoreFolder(d);
  eq([c.snapshot(X), c.snapshot(Y), c.snapshot(Z)], [cx, cy, cz], 'each version gets back its own files, from the backups in its own folder');

  /* Only the files of the patch are touched. */
  const d6 = path.join(tmp('others'), 'openai.chatgpt-26.1215.22330-linux-x64');
  c.make(d6, '26.1215.22330');
  fs.writeFileSync(path.join(d6, 'out', 'notes.bak'), 'mine');
  fs.writeFileSync(path.join(d6, 'webview', 'mine.js.tmp'), 'mine');
  const before6 = c.snapshot(d6);
  const x6 = r.restoreFolder(d6);
  eq([c.snapshot(d6), x6.changed], [before6, false], 'a clean folder with files of other names is left exactly as it is');
};

/* A rename Windows refuses while the file is open is tried again; elsewhere, and past its tries, it fails. */
const prior = module.exports;
module.exports = async (h) => {
  await prior(h);
  const { moveBack } = require('../../src/files');
  const busy = (n) => { let left = n; return () => { if (left-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); }; };
  h.eq(moveBack('a', 'b', { platform: 'win32', rename: busy(2) }), { changed: true, message: 'restored' }, 'on Windows a rename refused twice goes through on the third try');
  let threw = '';
  try { moveBack('a', 'b', { platform: 'linux', rename: busy(1) }); } catch (e) { threw = e.code; }
  h.eq(threw, 'EBUSY', 'elsewhere a refused rename fails at once');
  threw = '';
  try { moveBack('a', 'b', { platform: 'win32', rename: busy(99) }); } catch (e) { threw = e.code; }
  h.eq(threw, 'EBUSY', 'and on Windows it fails once its tries are used up');
};
