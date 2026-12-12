// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex's updates managed by Codex Plus (src/update-hold.js, the same file as in Claude Code Plus, with what is Codex's
 * in src/codex-updates.js): versions and engine ranges, the choice of a version from the Marketplace's answer, reading
 * a few files out of a package by byte range or from a temporary copy, and the feature from the first question to
 * turning it off, in a stand-in editor against a stand-in Marketplace.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

module.exports = async ({ eq, tmp, root }) => {
  const uh = require('../../src/update-hold');
  const codexUpdates = require('../../src/codex-updates');
  const build = require('../../src/build-check');
  const ID = 'openai.chatgpt';

  eq([uh.cmp('26.1209.22210', '26.1209.21055') > 0, uh.cmp('26.1210.1', '26.1209.99999') > 0, uh.cmp('1.2.0-pre', '1.2.0') < 0, uh.cmp('3.0.0', '3.0.0')],
    [true, true, true, 0], 'versions compare part by part, and a pre-release comes before its release');
  eq(['^1.94.0', '^1.151.0', '^2.0.0', '>=1.90.0', '1.150.0', '1.149.0', '*', 'odd'].map((r) => uh.engineAdmits(r, '1.150.0')),
    [true, false, false, true, true, false, true, true], 'an engine range admits VS Code 1.150 as the Marketplace writes ranges; one it cannot read is left to VS Code');
  eq([uh.hostPlatform('win32', 'x64'), uh.hostPlatform('darwin', 'arm64'), uh.hostPlatform('freebsd', 'x64')], ['win32-x64', 'darwin-arm64', 'universal'],
    'without the install\'s own platform, VS Code\'s name for this platform is used');
  const ver = (version, targetPlatform, props = {}) => ({ version, targetPlatform, assetUri: `https://cdn.example/${version}/${targetPlatform || 'all'}`,
    properties: Object.entries(Object.assign({ 'Microsoft.VisualStudio.Code.Engine': '^1.94.0' }, props)).map(([key, value]) => ({ key, value })),
    files: [{ assetType: 'Microsoft.VisualStudio.Services.VSIXPackage', source: `https://cdn.example/${version}/${targetPlatform || 'all'}.vsix` }] });
  /* Codex publishes its pre-releases as 26.5xxx, above every release. */
  const list = [ver('26.5211.10000', 'linux-x64', { 'Microsoft.VisualStudio.Code.PreRelease': 'true' }), ver('26.1209.22210', 'darwin-arm64'),
    ver('26.1209.22210', 'linux-x64'), ver('26.1209.21055', 'linux-x64', { 'Microsoft.VisualStudio.Code.Engine': '^1.160.0' }), ver('26.1201.41126')];
  const want = { platform: 'linux-x64', preRelease: false, vscode: '1.150.0' };
  eq([uh.choose(list, want), (uh.choose(list, Object.assign({}, want, { preRelease: true })) || {}).version,
    (uh.choose(list, Object.assign({}, want, { platform: 'win32-x64' })) || {}).version,
    uh.choose([ver('26.1209.1', 'linux-x64', { 'Microsoft.VisualStudio.Code.Engine': '^1.160.0' })], want)],
  [{ version: '26.1209.22210', vsix: 'https://cdn.example/26.1209.22210/linux-x64.vsix', preRelease: false }, '26.5211.10000', '26.1201.41126', null],
  'the newest version for this platform is picked, a release unless the install takes pre-releases, one built for every platform when there is none '
    + 'for this one, and none that needs a newer VS Code');

  /* A package as a zip: deflated and stored entries, with a folder entry, read by byte range. Of its page code, a file
     about the size of Codex's fold is read and a much smaller one is not. */
  const crc = (b) => (typeof zlib.crc32 === 'function' ? zlib.crc32(b) : 0);
  const zipOf = (entries) => {
    const locals = [], centrals = [];
    let at = 0;
    for (const [name, text, store] of entries) {
      const raw = Buffer.from(text), data = store ? raw : zlib.deflateRawSync(raw), n = Buffer.from(name);
      const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(store ? 0 : 8, 8); lh.writeUInt32LE(crc(raw) >>> 0, 14);
      lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(n.length, 26); lh.writeUInt16LE(4, 28);
      const extra = Buffer.from([0xfe, 0xca, 0, 0]);
      locals.push(lh, n, extra, data);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(store ? 0 : 8, 10); ch.writeUInt32LE(crc(raw) >>> 0, 16);
      ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(at, 42);
      centrals.push(ch, n);
      at += 30 + n.length + extra.length + data.length;
    }
    const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(at, 16);
    return Buffer.concat([...locals, cd, eocd]);
  };
  const fold = 'fold();' + 'x'.repeat(build.FOLD_SIZE);
  const pkg = zipOf([['extension/', '', true], ['extension/package.json', '{"version":"26.1209.22210"}', true], ['extension/webview/index.html', '<html></html>'],
    ['extension/out/extension.js', 'host();'], ['extension/webview/assets/async/123456.abcdef.js', fold], ['extension/webview/assets/async/7.aa.js', 'small();'],
    ['extension/bin/linux-x86_64/codex', crypto.randomBytes(400000), true], ['[Content_Types].xml', '<Types/>']]);
  const fromBuf = (b) => async (start, length) => b.subarray(start, start + length);
  const entries = await uh.zipEntries(fromBuf(pkg), pkg.length);
  const one = entries.find((e) => e.name === 'extension/webview/assets/async/123456.abcdef.js');
  eq([entries.length, (await uh.zipFile(fromBuf(pkg), one)).toString().slice(0, 7), (await uh.zipFile(fromBuf(pkg), entries[1])).toString()],
    [8, 'fold();', '{"version":"26.1209.22210"}'], 'the zip directory is read from the end of a package, and an entry is inflated or copied out of it');
  const short = Object.assign({}, one, { full: one.full + 1 });
  eq(await uh.zipFile(fromBuf(pkg), short).then(() => 'read', (e) => /came out/.test(e.message)), true, 'an entry that does not inflate to the size its directory gives is refused');

  /* Two servers for the package: one honours byte ranges, the other sends the whole file. */
  const served = (ranges) => {
    const seen = [];
    const http = async (url, o = {}) => {
      seen.push({ url, range: o.range || '' });
      if (o.range && ranges) {
        let m = /^bytes=-(\d+)$/.exec(o.range), s, e;
        if (m) { s = Math.max(0, pkg.length - Number(m[1])); e = pkg.length - 1; } else { m = /^bytes=(\d+)-(\d+)$/.exec(o.range); s = Number(m[1]); e = Math.min(Number(m[2]), pkg.length - 1); }
        return { status: 206, headers: { 'content-range': `bytes ${s}-${e}/${pkg.length}` }, body: pkg.subarray(s, e + 1) };
      }
      if (o.range) return { status: 200, headers: {}, body: null };
      if (o.toFile) { fs.writeFileSync(o.toFile, pkg); return { status: 200, headers: {}, size: pkg.length }; }
      return { status: 200, headers: {}, body: pkg };
    };
    return { http, seen };
  };
  const ranged = served(true), whole = served(false);
  const dl = tmp('update-download');
  const pick = codexUpdates.options({ codexDir: () => '' }).files;
  const byRange = await uh.readPackage(ranged.http, 'https://cdn.example/p.vsix', pick, dl);
  const byFile = await uh.readPackage(whole.http, 'https://cdn.example/p.vsix', pick, dl);
  const fetched = ranged.seen.map((x) => /^bytes=(\d+)-(\d+)$/.exec(x.range)).filter(Boolean).reduce((n, m) => n + Number(m[2]) - Number(m[1]) + 1, 0);
  eq([[...byRange.keys()], byRange.get('out/extension.js'), JSON.stringify([...byFile]) === JSON.stringify([...byRange]), fs.readdirSync(dl).length,
    fetched < 100000, whole.seen.some((x) => !x.range)],
  [['out/extension.js', 'webview/index.html', 'package.json', 'webview/assets/async/123456.abcdef.js'], 'host();', true, 0, true, true],
  'the host bundle, the page, the manifest and the page code about the size of the fold are read by byte range, or from a temporary copy of a package '
    + 'whose server ignores ranges, which is removed after; the codex program and the smaller page code are not read');

  /* The Marketplace: each platform's newest release and pre-release first, every version only when the newest the user
     takes does not suit. */
  const answer = (versions) => ({ status: 200, headers: {}, body: Buffer.from(JSON.stringify({ results: [{ extensions: [{ versions }] }] })) });
  const asked = [];
  const market = (latest, all) => async (url, o) => { const b = JSON.parse(o.body); asked.push(b.flags); return answer(b.flags & 0x10000 ? latest : all); };
  const n1 = await uh.newest(market([ver('26.1209.22210', 'linux-x64')], list), 'https://gallery.example', ID, want);
  const flags1 = asked.splice(0);
  const preNewest = ver('26.5211.10000', 'linux-x64', { 'Microsoft.VisualStudio.Code.PreRelease': 'true' });
  const n2 = await uh.newest(market([preNewest, ver('26.1209.22210', 'linux-x64')], list), 'https://gallery.example', ID, want);
  const flags2 = asked.splice(0);
  const n3 = await uh.newest(market([preNewest, ver('26.1209.30000', 'linux-x64', { 'Microsoft.VisualStudio.Code.Engine': '^1.160.0' })], list), 'https://gallery.example', ID, want);
  eq([n1.version, flags1.length, n2.version, flags2.length, n3.version, asked.length, (asked[1] & 0x10000) === 0],
    ['26.1209.22210', 1, '26.1209.22210', 1, '26.1209.22210', 2, true],
    'one small query, for each platform\'s newest release and pre-release, finds the version when the newest the user takes suits, a newer pre-release '
    + 'beside it or not; a newest release that needs a newer VS Code has every version asked for');

  /* The feature in a stand-in editor. */
  const exts = tmp('update-exts');
  const plusStore = tmp('update-store');
  let codex = '26.1209.21055', pinned = false, setting, focusedNow = true, installFails = '';
  const codexDir = () => path.join(exts, `${ID}-${codex}-linux-x64`);
  /* VS Code writes an unpinned install without the pinned key: it turns pinned: false into no key when it saves. */
  const writeMeta = () => {
    fs.mkdirSync(codexDir(), { recursive: true });
    fs.writeFileSync(path.join(exts, 'extensions.json'), JSON.stringify([{ identifier: { id: ID }, version: codex,
      relativeLocation: path.basename(codexDir()), metadata: { ...(pinned ? { pinned: true } : {}), targetPlatform: 'linux-x64', isPreReleaseVersion: false } }]));
  };
  writeMeta();
  const listeners = [], notices = [], commands = [];
  let answerWith = () => undefined;
  const vs = {
    version: '1.150.0',
    l10n: { t: (s, ...a) => s.replace(/\{(\d+)\}/g, (m, i) => (a[i] === undefined ? m : String(a[i]))) },
    window: { state: { get focused() { return focusedNow; } }, showInformationMessage: async () => undefined },
    ConfigurationTarget: { Global: 1 },
    workspace: {
      getConfiguration: () => ({ get: () => setting, inspect: () => ({ globalValue: setting }),
        update: async (k, v) => { setting = v; for (const l of listeners) l({ affectsConfiguration: (s) => s === codexUpdates.SETTING }); } }),
      onDidChangeConfiguration: (fn) => { listeners.push(fn); return { dispose() {} }; },
    },
    extensions: { getExtension: (id) => (id === ID ? { packageJSON: { version: codex }, extensionPath: codexDir() } : undefined) },
    commands: { executeCommand: async (c, arg) => {
      commands.push([c, arg]);
      if (c === 'workbench.extensions.installExtension') {
        if (installFails === 'hang') {
          const v = String(arg).split('@')[1], keep = codex;
          setTimeout(() => { codex = v; pinned = true; writeMeta(); codex = keep; }, 20);
          return new Promise(() => {});
        }
        if (installFails && !installFails.startsWith('after: ')) throw new Error(installFails);
        const v = String(arg).split('@')[1];
        if (v === codex) { pinned = true; writeMeta(); } else { const keep = codex; codex = v; pinned = true; writeMeta(); codex = keep; }
        if (installFails) throw new Error(installFails.slice('after: '.length));
      }
    } },
  };
  const gallerySeen = [];
  let marketList = [ver('26.1209.22210', 'linux-x64')];
  let fits = true;
  const PLUS = 'xnervwang.codex-plus';
  const pins = require('../../src/update-hold-pin');
  const ctx = (version) => ({ globalStorageUri: { fsPath: plusStore }, extension: { id: PLUS, packageJSON: { version } } });
  const recorded = () => { const r = pins.read(exts, PLUS); return r && [r.target, r.version]; };
  const make = (version = '1.23.0') => {
    const o = codexUpdates.options({ vscode: vs, context: ctx(version), codexDir, log: () => {},
      info: async (text, ...buttons) => { notices.push([text, buttons]); return answerWith(text, buttons); } });
    return uh.create(Object.assign(o, {
      trial: (files) => (fits && files.has('out/extension.js') ? { ok: true } : { ok: false, problems: ['host: the optional group "page messages" would be left out'] }),
      http: async (url, opts = {}) => { gallerySeen.push(url); return url === 'https://gallery.example' ? answer(marketList) : ranged.http(url, opts); },
      envPrefix: 'CODEX_PLUS_TEST_NOPE', listen: true,
    }));
  };
  process.env.CODEX_PLUS_TEST_NOPE_GALLERY_URL = 'https://gallery.example';
  process.env.CODEX_PLUS_TEST_NOPE_UPDATE_FIRST_MS = '600000';
  process.env.CODEX_PLUS_TEST_NOPE_UPDATE_POLL_MS = '10';
  try {
    const a = make(), b = make();
    answerWith = (text, buttons) => (/^Let Codex Plus manage updates/.test(text) ? buttons[0] : undefined);
    a.start(); b.start();
    await new Promise((r) => setTimeout(r, 30));
    const question = notices.filter(([text]) => /^Let Codex Plus manage updates for Codex\? VS Code will stop updating Codex automatically/.test(text));
    eq([question.length, question[0] && question[0][1], setting], [1, ['Manage Updates', 'Keep Automatic Updates'], true],
      'of two windows started with the setting undecided, only one asks, and Manage Updates turns the setting on');
    await new Promise((r) => setTimeout(r, 300));
    eq([commands.filter(([c]) => c === 'workbench.extensions.installExtension').map(([, x]) => x)[0], pinned],
      [`${ID}@26.1209.21055`, true], 'turning it on pins the installed Codex by installing its own version again');
    const updated = notices.find(([text]) => /^Codex was updated from 26\.1209\.21055 to 26\.1209\.22210, which Codex Plus supports/.test(text));
    eq([commands.map(([, x]) => x).includes(`${ID}@26.1209.22210`), !!updated, updated && updated[1], a.statusLine()],
      [true, true, ['Reload Window'], 'Managed Codex updates: On, 26.1209.22210 installed; reload the window'],
      'a newer version the patches fit is installed pinned, and a notice and the status line ask for a reload');
    eq(gallerySeen.every((u) => u === 'https://gallery.example' || u.startsWith('https://cdn.example/')), true, 'nothing is fetched but the Marketplace\'s answer and the package');
    eq(recorded(), [ID, '26.1209.22210'], 'the pin is recorded beside extensions.json, with the newer version installed after it');
    // Reloaded onto 26.1209.22210; then 26.1210.10000 comes out, which does not fit.
    codex = '26.1209.22210'; pinned = true; writeMeta(); notices.length = 0; commands.length = 0; gallerySeen.length = 0;
    marketList = [ver('26.1210.10000', 'linux-x64')]; fits = false;
    const c = make();
    await c.cycle();
    const queried = gallerySeen.length;
    await c.cycle({ force: true });
    const waiting = notices.filter(([text]) => /^Codex 26\.1210\.10000 is available, but Codex Plus does not support it yet\. Codex stays at 26\.1209\.22210/.test(text));
    eq([queried, waiting.length, commands.length, c.statusLine()], [0, 1, 0,
      'Managed Codex updates: On, staying at 26.1209.22210 until Codex Plus supports 26.1210.10000'],
    'within the interval another window\'s check is not repeated; a newer version that does not fit is not installed, is told of once, and the status says it waits');
    fits = true; notices.length = 0;
    const d = make('1.23.1');
    await d.cycle();
    eq([commands.map(([, x]) => x), notices.some(([text]) => /updated from 26\.1209\.22210 to 26\.1210\.10000/.test(text))], [[`${ID}@26.1210.10000`], true],
      'once Codex Plus itself changes version, the waiting version is tried again at once, and installed when it fits');
    eq(recorded(), [ID, '26.1210.10000'], 'the record follows each version installed');
    // The user checks Auto Update on 26.1210.10000, with two windows open.
    a.dispose(); b.dispose();
    codex = '26.1210.10000'; pinned = false; writeMeta(); notices.length = 0; commands.length = 0;
    const other = make('1.23.1');
    other.start();
    const e = make('1.23.1');
    e.start();
    await e.cycle();
    eq([setting, notices.map(([text]) => text.slice(0, 50)), commands.length],
      [false, ['Codex Plus detected that you checked "Auto Update"'], 0],
      'checking Auto Update after the pin turns the setting off, with one notice in one window, and Codex is not pinned again');
    eq(recorded(), null, 'and the record of the pin is deleted, since the user took the pin off');
    // Turned on again by the user, then off, in the one window left.
    other.dispose();
    notices.length = 0; commands.length = 0;
    answerWith = (text, buttons) => (/no longer manages/.test(text) ? buttons[0] : undefined);
    await vs.workspace.getConfiguration('codexPlus').update('manageCodexUpdates', true);
    await new Promise((r) => setTimeout(r, 30));
    await vs.workspace.getConfiguration('codexPlus').update('manageCodexUpdates', false);
    await new Promise((r) => setTimeout(r, 30));
    const off = notices.find(([text]) => /^Codex Plus no longer manages updates for Codex, which stays at 26\.1210\.10000\. To have VS Code update it again, right-click Codex/.test(text));
    eq([!!off, off && off[1], commands.filter(([cmd]) => cmd === 'workbench.extensions.search').map(([, x]) => x), e.statusLine()],
      [true, ['Show in Extensions'], [`@id:${ID}`], 'Managed Codex updates: Off'],
      'turning it off says where to check Auto Update, and its button lists Codex in the Extensions view');
    // While it is off the user checks Auto Update, then turns the setting on again: the pin missing then is the user's
    // doing from before, not Auto Update checked just now, so the check that turning it on starts pins Codex again.
    // That check ends with the record written again, or deleted when the missing pin is read as Auto Update checked.
    pinned = false; writeMeta(); notices.length = 0; commands.length = 0;
    const since = Date.now();
    await vs.workspace.getConfiguration('codexPlus').update('manageCodexUpdates', true);
    const settled = () => { const r = pins.read(exts, PLUS); return !r || r.at >= since; };
    for (const until = Date.now() + 5000; !settled() && Date.now() < until;) await new Promise((r) => setTimeout(r, 10));
    eq([setting, commands.filter(([cmd]) => cmd === 'workbench.extensions.installExtension').map(([, x]) => x), notices.map(([text]) => text.slice(0, 40)), recorded()],
      [true, [`${ID}@26.1210.10000`], [], [ID, '26.1210.10000']],
      'turning it back on after Auto Update was checked while it was off pins Codex again, and the setting stays on');
    await vs.workspace.getConfiguration('codexPlus').update('manageCodexUpdates', false);
    // An install that fails.
    setting = true; codex = '26.1210.10000'; pinned = true; writeMeta(); marketList = [ver('26.1211.10000', 'linux-x64')]; notices.length = 0; installFails = 'network is down';
    const f = make('1.23.2');
    await f.cycle();
    eq(notices.map(([text]) => text), ['Codex Plus could not install Codex 26.1211.10000: network is down. Codex stays at 26.1210.10000, and Codex Plus will try again at its next check.'],
      'a failed install is reported with its error, and Codex stays at its version');
    // VS Code says the install failed after it was done, as when it goes on to install the extension's UI members on the
    // local machine of a remote window and that fails.
    codex = '26.1210.10000'; pinned = true; writeMeta(); marketList = [ver('26.1212.10000', 'linux-x64')]; notices.length = 0;
    installFails = 'after: Signature verification failed for openai.codex-audio';
    const f2 = make('1.23.3');
    await f2.cycle();
    eq(notices.map(([text]) => text.slice(0, 55)), ['Codex was updated from 26.1210.10000 to 26.1212.10000, '],
      'an install VS Code reports as failed counts as done when the version it asked for is installed and pinned');
    f2.dispose();
    // In a remote window the command can wait for the extension host to restart: the new version counts as installed
    // once its metadata says so, and meanwhile a second check in the same window does nothing.
    codex = '26.1212.10000'; pinned = true; writeMeta(); marketList = [ver('26.1213.10000', 'linux-x64')]; notices.length = 0; commands.length = 0;
    installFails = 'hang';
    const hung = make('1.23.4');
    const first = hung.cycle();
    await new Promise((r) => setTimeout(r, 5));
    await hung.cycle({ force: true });
    await first;
    eq([notices.map(([text]) => text.slice(0, 54)), commands.filter(([c]) => c === 'workbench.extensions.installExtension').map(([, x]) => x)],
      [['Codex was updated from 26.1212.10000 to 26.1213.10000,'], [`${ID}@26.1213.10000`]],
      'a hung install counts as done once the metadata has the new version pinned, and a second check meanwhile installs nothing');
    hung.dispose();
    // Before the reload the window still runs 26.1212.10000, whose entry the update took out of the metadata; nothing is
    // pinned again, nor checked, until the reload.
    codex = '26.1212.10000';
    fs.writeFileSync(path.join(exts, 'extensions.json'), JSON.stringify([{ identifier: { id: ID }, version: '26.1213.10000',
      relativeLocation: `${ID}-26.1213.10000-linux-x64`, metadata: { pinned: true, targetPlatform: 'linux-x64' } }]));
    commands.length = 0; gallerySeen.length = 0;
    const waitingReload = make('1.23.5');
    await waitingReload.cycle({ force: true });
    waitingReload.dispose();
    eq([commands.length, gallerySeen.length], [0, 0], 'while a newer version waits for the reload, the older one running is not installed again and the Marketplace is not asked');
    installFails = '';
    // Back on 26.1212.10000 by hand instead, with no newer version installed: it stays, and only a release newer than the
    // 26.1213.10000 the user left is installed.
    codex = '26.1212.10000'; pinned = true; writeMeta(); commands.length = 0; marketList = [ver('26.1213.10000', 'linux-x64')]; fits = true;
    const back = make('1.23.5');
    await back.cycle({ force: true });
    const installs = () => commands.filter(([cmd]) => cmd === 'workbench.extensions.installExtension').map(([, x]) => x);
    eq([installs(), back.statusLine()], [[], 'Managed Codex updates: On, staying at 26.1212.10000, which you installed yourself'],
      'a version the user went back to by hand is kept, and the status line says so');
    marketList = [ver('26.1214.10000', 'linux-x64')];
    await back.cycle({ force: true });
    eq(installs(), [`${ID}@26.1214.10000`], 'a release newer than the one the user left is installed');
    back.dispose();
    // A Codex pinned already when management starts has no record.
    const pinStore = tmp('update-store-pins');
    const pinsCtx = { globalStorageUri: { fsPath: pinStore }, extension: { id: PLUS, packageJSON: { version: '1.23.6' } } };
    const makeIn = () => uh.create(Object.assign(codexUpdates.options({ vscode: vs, context: pinsCtx, codexDir, log: () => {}, info: async () => undefined }),
      { trial: () => ({ ok: false, problems: [] }), http: async () => answer([]), envPrefix: 'CODEX_PLUS_TEST_NOPE', listen: true }));
    eq(recorded(), [ID, '26.1214.10000'], 'switched back on after the user took the pin off, Codex Plus pins Codex again and records that pin');
    pins.forget(exts, PLUS);
    codex = '26.1213.10000'; pinned = true; writeMeta(); commands.length = 0;
    const p1 = makeIn();
    await p1.cycle({ force: true });
    eq([recorded(), commands.length], [null, 0], 'a Codex pinned before management starts is not installed again and gets no record');
    p1.dispose();
    // Asked at a first start and answered no: only the question, and the setting is off.
    const asked2 = tmp('update-store-no');
    setting = undefined; notices.length = 0;
    answerWith = (text, buttons) => (/^Let Codex Plus manage updates/.test(text) ? buttons[1] : undefined);
    const h = uh.create({ vscode: vs, context: { globalStorageUri: { fsPath: asked2 }, extension: { packageJSON: { version: '1.23.0' } } }, target: codexUpdates.TARGET,
      plusName: 'Codex Plus', setting: codexUpdates.SETTING, files: [], trial: () => ({ ok: true }), listen: true,
      info: async (text, ...buttons) => { notices.push([text, buttons]); return answerWith(text, buttons); } });
    h.start();
    await new Promise((r) => setTimeout(r, 50));
    h.dispose();
    eq([notices.map(([text]) => text.slice(0, 45)), setting], [['Let Codex Plus manage updates for Codex? VS C'], false],
      'Keep Automatic Updates leaves the setting off and shows nothing more');
    // Decided already: no question.
    const fresh = tmp('update-store-2');
    setting = false; notices.length = 0;
    const g = uh.create({ vscode: vs, context: { globalStorageUri: { fsPath: fresh }, extension: { packageJSON: { version: '1.23.0' } } }, target: codexUpdates.TARGET,
      plusName: 'Codex Plus', setting: codexUpdates.SETTING, files: [], trial: () => ({ ok: true }), info: async (text) => { notices.push([text]); } });
    g.start();
    await new Promise((r) => setTimeout(r, 30));
    eq(notices.length, 0, 'once the user has chosen, nothing is asked');
    const asking = g.checkNow();
    await new Promise((r) => setTimeout(r, 10));
    eq(notices.map(([text]) => text.slice(0, 50)), ['Let Codex Plus manage updates for Codex? VS Code w'], 'while it is off, the command asks the same question');
    await asking;
    for (const x of [c, d, e, f, g]) x.dispose();
  } finally {
    delete process.env.CODEX_PLUS_TEST_NOPE_GALLERY_URL;
    delete process.env.CODEX_PLUS_TEST_NOPE_UPDATE_FIRST_MS;
    delete process.env.CODEX_PLUS_TEST_NOPE_UPDATE_POLL_MS;
  }

  /* What Codex Plus passes: Codex, its own setting, and the checks of src/build-check.js as the trial. */
  const o = codexUpdates.options({ vscode: {}, context: {}, codexDir: () => '', info: () => {}, log: () => {} });
  eq([o.target, o.plusName, o.setting, o.envPrefix, o.listen, typeof o.files, codexUpdates.trial(new Map()).ok,
    codexUpdates.trial(new Map()).problems.map((p) => p.slice(0, p.indexOf(':')))],
  [{ id: ID, name: 'Codex' }, 'Codex Plus', 'codexPlus.manageCodexUpdates', 'CODEX_PLUS', false, 'function', false, ['host', 'page', 'manifest', 'page code']],
  'Codex Plus manages openai.chatgpt under codexPlus.manageCodexUpdates, its own settings listener tells the feature of a change, and a build fits when '
    + 'every patch target of src/build-check.js passes on it');

  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const prop = [].concat(manifest.contributes.configuration).map((x) => x.properties[codexUpdates.SETTING]).find(Boolean);
  const extSrc = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
  eq([prop && prop.type, prop && prop.default, manifest.contributes.commands.some((x) => x.command === codexUpdates.COMMAND),
    /reg\('checkCodexUpdate', \(\) => \{ if \(hold\) hold\.checkNow\(\)/.test(extSrc), /hold\.statusLine\(\)/.test(extSrc), /hold\.start\(\)/.test(extSrc),
    /e\.affectsConfiguration\(codexUpdates\.SETTING\)\) hold\.settingChanged\(\)/.test(extSrc)],
  ['boolean', false, true, true, true, true, true],
  'the setting is a checkbox, off until the user agrees; the command checks now, Show Status has the line, and the settings listener passes a change on');
};
