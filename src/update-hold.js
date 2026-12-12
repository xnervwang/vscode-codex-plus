// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The target is the extension this one patches. With the user's consent, this file keeps the target at its installed
 * version and updates it only to a version the patches fit.
 *
 * VS Code pins an extension installed through workbench.extensions.installExtension with "<id>@<version>": its
 * automatic updates pass that extension over, and the user can still update it by hand. For the version already
 * installed VS Code only writes the pin into the install's metadata, without downloading anything. The user removes
 * the pin by checking "Auto Update" in the extension's context menu. No command does that for another extension, so
 * when the user turns this feature off, this extension can only tell them where to do it. A pin this extension put on a
 * target that had none is recorded, and this extension's uninstall hook takes it off (src/update-hold-pin.js).
 *
 * A check asks the Marketplace for the newest version of the target. When it is newer than the one installed, the
 * check reads the files the patches change out of its package, with byte ranges where the server allows them and from
 * a temporary copy of the whole package where it does not, and passes them to the caller's trial. A version that
 * passes is installed the same way and stays pinned. One that does not is reported once and tried again after this
 * extension changes version. All windows on the machine share one state file in this extension's global storage and
 * the lock beside it; one of them checks in each interval.
 *
 * Everything the user reads is built from the target's name and this extension's name, through vscode.l10n.t, so a
 * second extension using this file shows the same words with its own names and can share the translations.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const lock = require('./file-lock');
const pins = require('./update-hold-pin');

const GALLERY = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const EVERY_MS = 4 * 60 * 60 * 1000;
const FIRST_MS = 20 * 1000;
// IncludeVersions, IncludeFiles, IncludeVersionProperties, IncludeAssetUri.
const ALL_FLAGS = 0x1 | 0x2 | 0x10 | 0x80;
// IncludeFiles, IncludeVersionProperties, IncludeAssetUri, IncludeLatestPrereleaseAndStableVersionOnly: each platform's
// newest release and newest pre-release.
const LATEST_FLAGS = 0x2 | 0x10 | 0x80 | 0x10000;
const QUERY_MAX = 32 * 1024 * 1024;
const FILE_MAX = 64 * 1024 * 1024;
const PACKAGE_MAX = 1024 * 1024 * 1024;
const TAIL = 22 + 0xffff + 20;
const TIMEOUT_MS = 60 * 1000;
const INSTALL_WAIT_MS = 10 * 60 * 1000;
const INSTALL_POLL_MS = 5000;

/* The words. {0} is this extension's name, {1} the target's; versions and the error follow. */
const T = {
  ask: 'Let {0} manage updates for {1}? VS Code will stop updating {1} automatically, and {0} will check each new '
    + 'version against its patches and install it if they fit. You can still update manually. If you uninstall {0}, '
    + 'VS Code resumes automatic updates for {1}.',
  yes: 'Manage Updates',
  no: 'Keep Automatic Updates',
  updated: '{1} was updated from {2} to {3}, which {0} supports. Reload the window to use the new version.',
  reload: 'Reload Window',
  waiting: '{1} {3} is available, but {0} does not support it yet. {1} stays at {2} and will be updated once you '
    + 'install a {0} release that does. You can still update manually.',
  off: '{0} no longer manages updates for {1}, which stays at {2}. To have VS Code update it again, right-click {1} in '
    + 'the Extensions view and check "Auto Update".',
  open: 'Show in Extensions',
  unpinned: '{0} detected that you checked "Auto Update" for {1}. It stopped managing updates for {1} and turned the '
    + 'setting off.',
  failed: '{0} could not install {1} {3}: {4}. {1} stays at {2}, and {0} will try again at its next check.',
  statusOff: 'Managed {1} updates: Off',
  statusLatest: 'Managed {1} updates: On, {2} is the latest version',
  statusChecking: 'Managed {1} updates: On, checking {3}',
  statusWaiting: 'Managed {1} updates: On, staying at {2} until {0} supports {3}',
  statusReload: 'Managed {1} updates: On, {3} installed; reload the window',
  statusKept: 'Managed {1} updates: On, staying at {2}, which you installed yourself',
};

function cmp(a, b) {
  const [ma, pa = ''] = String(a).split('-');
  const [mb, pb = ''] = String(b).split('-');
  const xa = ma.split('.').map(Number), xb = mb.split('.').map(Number);
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    const d = (xa[i] || 0) - (xb[i] || 0);
    if (d) return d;
  }
  if (pa === pb) return 0;
  if (!pa) return 1;
  if (!pb) return -1;
  return pa < pb ? -1 : 1;
}

/*
 * The Marketplace's ranges are "^x.y.z", ">=x.y.z", "x.y.z" or "*". Any other form is let through: VS Code refuses the
 * install itself if the range does not admit it.
 */
function engineAdmits(range, version) {
  const r = String(range || '*').trim();
  if (r === '*' || r === '') return true;
  const m = /^(\^|>=)?\s*(\d+)\.(\d+|x)(?:\.(\d+|x))?/.exec(r);
  if (!m) return true;
  const want = [m[2], m[3], m[4] || '0'].map((x) => (x === 'x' ? 0 : Number(x)));
  const have = String(version).split('-')[0].split('.').map(Number);
  const atLeast = cmp(have.join('.'), want.join('.')) >= 0;
  if (m[1] === '^') return atLeast && have[0] === want[0];
  if (m[1] === '>=') return atLeast;
  return cmp(have.join('.'), want.join('.')) === 0;
}

/** VS Code's name for the platform this extension host runs on. */
function hostPlatform(platform = process.platform, arch = process.arch) {
  const a = arch === 'arm' ? 'armhf' : arch;
  if (platform === 'win32') return `win32-${a}`;
  if (platform === 'darwin') return `darwin-${a}`;
  if (platform === 'linux') {
    let musl = false;
    try { musl = !process.report || !process.report.getReport().header.glibcVersionRuntime; } catch (_) { /* glibc */ }
    return `${musl ? 'alpine' : 'linux'}-${a}`;
  }
  return 'universal';
}

function choose(versions, { platform, preRelease, vscode }) {
  let best = null;
  for (const v of versions || []) {
    if (!v || typeof v.version !== 'string') continue;
    if (v.targetPlatform && v.targetPlatform !== platform && v.targetPlatform !== 'universal') continue;
    const props = {};
    for (const p of v.properties || []) props[p.key] = p.value;
    const pre = props['Microsoft.VisualStudio.Code.PreRelease'] === 'true';
    if (pre && !preRelease) continue;
    if (!engineAdmits(props['Microsoft.VisualStudio.Code.Engine'], vscode)) continue;
    const file = (v.files || []).find((f) => f.assetType === 'Microsoft.VisualStudio.Services.VSIXPackage');
    const vsix = file ? file.source : (v.assetUri ? `${v.assetUri}/Microsoft.VisualStudio.Services.VSIXPackage` : '');
    if (!vsix) continue;
    if (!best || cmp(v.version, best.version) > 0 || (cmp(v.version, best.version) === 0 && v.targetPlatform === platform)) {
      best = { version: v.version, vsix, preRelease: pre };
    }
  }
  return best;
}

function request(url, { method = 'GET', headers = {}, body, range, toFile, max = QUERY_MAX } = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? require('http') : require('https');
    const h = Object.assign({}, headers);
    if (range) h.Range = range;
    if (body) h['Content-Length'] = Buffer.byteLength(body);
    const req = mod.request(u, { method, headers: h, timeout: TIMEOUT_MS }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 3) {
        res.resume();
        resolve(request(new URL(res.headers.location, u).toString(), { method, headers, body, range, toFile, max }, hops + 1));
        return;
      }
      const out = { status: res.statusCode, headers: res.headers };
      // A server that ignores the range sends the whole package.
      if (range && res.statusCode === 200) { res.destroy(); resolve(Object.assign(out, { body: null })); return; }
      if (toFile && res.statusCode === 200) {
        const w = fs.createWriteStream(toFile, { mode: 0o600 });
        let n = 0;
        res.on('data', (c) => { n += c.length; if (n > max) { res.destroy(new Error('the package is too large')); } });
        res.on('error', (e) => { w.destroy(); reject(e); });
        w.on('error', reject);
        w.on('finish', () => resolve(Object.assign(out, { size: n })));
        res.pipe(w);
        return;
      }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => {
        n += c.length;
        if (n > max) { res.destroy(new Error('the answer is too large')); return; }
        chunks.push(c);
      });
      res.on('error', reject);
      res.on('end', () => resolve(Object.assign(out, { body: Buffer.concat(chunks) })));
    });
    req.on('timeout', () => req.destroy(new Error(`no answer from ${u.host} in ${TIMEOUT_MS / 1000} s`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function query(http, gallery, id, flags) {
  const body = JSON.stringify({
    filters: [{ criteria: [{ filterType: 8, value: 'Microsoft.VisualStudio.Code' }, { filterType: 7, value: id }], pageNumber: 1, pageSize: 1 }],
    flags,
  });
  const r = await http(gallery, { method: 'POST', body, headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1' } });
  if (r.status !== 200) throw new Error(`the Marketplace answered ${r.status}`);
  const d = JSON.parse(r.body.toString('utf8'));
  const ext = d && d.results && d.results[0] && d.results[0].extensions && d.results[0].extensions[0];
  if (!ext) throw new Error(`the Marketplace does not list ${id}`);
  return ext.versions || [];
}

/*
 * The first query asks only for each platform's newest release and newest pre-release, which keeps the answer small;
 * only when the newest of those the user takes does not suit (one that needs a newer VS Code) are all versions asked for,
 * as VS Code does. Codex publishes a pre-release more often than a release, and every version with its files is a
 * reply of several megabytes.
 */
async function newest(http, gallery, id, want) {
  const latest = await query(http, gallery, id, LATEST_FLAGS);
  const pick = choose(latest, want);
  const takes = (v) => !!v && typeof v.version === 'string'
    && (!v.targetPlatform || v.targetPlatform === want.platform || v.targetPlatform === 'universal')
    && (want.preRelease || !(v.properties || []).some((p) => p.key === 'Microsoft.VisualStudio.Code.PreRelease' && p.value === 'true'));
  const top = latest.filter(takes).reduce((m, v) => (!m || cmp(v.version, m) > 0 ? v.version : m), '');
  if (pick && cmp(pick.version, top) === 0) return pick;
  return choose(await query(http, gallery, id, ALL_FLAGS), want) || pick;
}

/* Only the records at the end of the package and the zip directory itself are read. */
async function zipEntries(read, size) {
  const tailStart = Math.max(0, size - TAIL);
  const tail = await read(tailStart, size - tailStart);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { at = i; break; }
  if (at < 0) throw new Error('the package has no zip directory');
  let count = tail.readUInt16LE(at + 10), cdSize = tail.readUInt32LE(at + 12), cdOffset = tail.readUInt32LE(at + 16);
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff || count === 0xffff) {
    const loc = at - 20;
    if (loc < 0 || tail.readUInt32LE(loc) !== 0x07064b50) throw new Error('the package has a zip64 directory that cannot be found');
    const rec = Number(tail.readBigUInt64LE(loc + 8));
    const z = await read(rec, 56);
    if (z.readUInt32LE(0) !== 0x06064b50) throw new Error('the package has a zip64 directory that cannot be read');
    count = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOffset = Number(z.readBigUInt64LE(48));
  }
  if (cdOffset + cdSize > size) throw new Error('the zip directory runs past the end of the package');
  const cd = await read(cdOffset, cdSize);
  const entries = [];
  for (let p = 0, i = 0; i < count && p + 46 <= cd.length; i++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('the zip directory is damaged');
    const method = cd.readUInt16LE(p + 10);
    let comp = cd.readUInt32LE(p + 20), full = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
    let offset = cd.readUInt32LE(p + 42);
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    const extra = cd.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen);
    for (let e = 0; e + 4 <= extra.length;) {
      const tag = extra.readUInt16LE(e), len = extra.readUInt16LE(e + 2);
      if (tag === 1) {
        let q = e + 4;
        if (full === 0xffffffff) { full = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (comp === 0xffffffff) { comp = Number(extra.readBigUInt64LE(q)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(extra.readBigUInt64LE(q)); q += 8; }
      }
      e += 4 + len;
    }
    entries.push({ name, method, comp, full, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/* The bytes of one entry, inflated. */
async function zipFile(read, entry) {
  if (entry.full > FILE_MAX) throw new Error(`${entry.name} is larger than ${FILE_MAX} bytes`);
  const head = await read(entry.offset, 30);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`${entry.name} has no local header`);
  const start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const data = entry.comp ? await read(start, entry.comp) : Buffer.alloc(0);
  let out;
  if (entry.method === 0) out = data;
  else if (entry.method === 8) out = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, entry.full) });
  else throw new Error(`${entry.name} is compressed with method ${entry.method}`);
  if (out.length !== entry.full) throw new Error(`${entry.name} came out ${out.length} bytes long, not ${entry.full}`);
  return out;
}

/*
 * Reads files out of the package at `url`. `pick` is a list of paths inside the extension folder, or a function given
 * [{ path, size }] for every file in the package that returns the paths to read.
 */
async function readPackage(http, url, pick, tmpDir) {
  const first = await http(url, { range: `bytes=-${TAIL}`, max: TAIL + 1024 });
  let read, size, cleanup = () => {};
  if (first.status === 206) {
    const m = /\/(\d+)\s*$/.exec(String(first.headers['content-range'] || ''));
    if (!m) throw new Error('the package server sent a range without the package size');
    size = Number(m[1]);
    const tail = first.body, tailStart = size - tail.length;
    read = async (start, length) => {
      if (start >= tailStart && start + length <= size) return tail.subarray(start - tailStart, start - tailStart + length);
      const r = await http(url, { range: `bytes=${start}-${start + length - 1}`, max: length + 1024 });
      if (r.status !== 206 || !r.body || r.body.length !== length) throw new Error(`the package server sent ${r.body ? r.body.length : 0} bytes for a range of ${length}`);
      return r.body;
    };
  } else if (first.status === 200) {
    fs.mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
    const file = path.join(tmpDir, `package-${process.pid}-${Date.now()}.vsix`);
    cleanup = () => { try { fs.unlinkSync(file); } catch (_) { /* gone */ } };
    try {
      const r = await http(url, { toFile: file, max: PACKAGE_MAX });
      if (r.status !== 200) throw new Error(`the package server answered ${r.status}`);
    } catch (e) { cleanup(); throw e; }
    const fd = fs.openSync(file, 'r');
    size = fs.fstatSync(fd).size;
    const close = cleanup;
    cleanup = () => { try { fs.closeSync(fd); } catch (_) { /* closed */ } close(); };
    read = async (start, length) => {
      const b = Buffer.alloc(length);
      const n = fs.readSync(fd, b, 0, length, start);
      if (n !== length) throw new Error('the package is shorter than its directory says');
      return b;
    };
  } else {
    throw new Error(`the package server answered ${first.status}`);
  }
  try {
    const entries = (await zipEntries(read, size)).filter((e) => e.name.startsWith('extension/') && !e.name.endsWith('/'));
    const listed = entries.map((e) => ({ path: e.name.slice('extension/'.length), size: e.full }));
    const want = typeof pick === 'function' ? pick(listed) : pick;
    const files = new Map();
    for (const p of want || []) {
      const e = entries.find((x) => x.name === `extension/${p}`);
      if (e) files.set(p, (await zipFile(read, e)).toString('utf8'));
    }
    return files;
  } finally {
    cleanup();
  }
}

/* The metadata VS Code keeps for the install in `dir` (extensions.json beside it). */
function installMeta(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(path.dirname(dir), 'extensions.json'), 'utf8'));
    const base = path.basename(dir);
    const e = (Array.isArray(list) ? list : []).find((x) => x && (x.relativeLocation === base
      || (x.location && typeof x.location.path === 'string' && path.basename(x.location.path) === base)));
    return e ? (e.metadata || {}) : null;
  } catch (_) {
    return null;
  }
}

/* VS Code puts a new version in a folder of its own. */
function versionMeta(dir, id, version) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(path.dirname(dir), 'extensions.json'), 'utf8'));
    const e = (Array.isArray(list) ? list : []).find((x) => x && x.identifier && String(x.identifier.id).toLowerCase() === id.toLowerCase()
      && x.version === version);
    return e ? (e.metadata || {}) : null;
  } catch (_) {
    return null;
  }
}

/*
 * The options:
 *   vscode, context    the API and the extension's context; the state lives in context.globalStorageUri
 *   target             { id, name } of the extension to manage
 *   plusName           this extension's name
 *   setting            the full key of the boolean setting that turns this on
 *   files              the paths to read for the trial, or a function of [{ path, size }] returning them
 *   trial              (files: Map of path to text) => { ok, problems }
 *   envPrefix          tests set <envPrefix>_GALLERY_URL, _UPDATE_EVERY_MS, _UPDATE_FIRST_MS and _UPDATE_POLL_MS
 *   info               shows a notice: (text, ...buttons) => Promise of the button picked
 *   log                (line) => void; optional
 *   listen             false when the caller calls settingChanged() from its own configuration listener
 */
function create(opts) {
  const { vscode, context, target, plusName, setting, files, trial } = opts;
  const log = typeof opts.log === 'function' ? opts.log : () => {};
  const info = opts.info;
  if (typeof info !== 'function') throw new Error('update hold: no info function to show notices with');
  const env = (name) => (opts.envPrefix ? process.env[`${opts.envPrefix}_${name}`] : undefined);
  const gallery = env('GALLERY_URL') || GALLERY;
  const every = Number(env('UPDATE_EVERY_MS')) > 0 ? Number(env('UPDATE_EVERY_MS')) : EVERY_MS;
  const firstMs = Number(env('UPDATE_FIRST_MS')) >= 0 && env('UPDATE_FIRST_MS') !== undefined ? Number(env('UPDATE_FIRST_MS')) : FIRST_MS;
  const http = opts.http || request;
  const pollMs = Number(env('UPDATE_POLL_MS')) > 0 ? Number(env('UPDATE_POLL_MS')) : INSTALL_POLL_MS;
  const plusVersion = String((context.extension && context.extension.packageJSON && context.extension.packageJSON.version) || '');
  const home = context.globalStorageUri.fsPath;
  const plusId = String((context.extension && context.extension.id) || '');
  /* The record of the pin (src/update-hold-pin.js), in the extensions folder the target is installed in. */
  const record = (inst, fn) => {
    if (!plusId) return;
    try { fn(path.dirname(inst.dir)); } catch (e) { log(`update hold: the record of the pin was not written: ${e.message}`); }
  };
  const stateFile = path.join(home, 'update-hold.json');
  const askedFile = path.join(home, 'update-hold.asked');
  const [section, ...rest] = setting.split('.');
  const key = rest.join('.');
  const t = (text, ...args) => vscode.l10n.t(text, plusName, target.name, ...args);
  let timer = null, first = null, checking = '', offByUs = false, disposed = false, subs = [];
  let wasOn = false;
  // A check runs in this window: a second one waits for the next turn.
  let busy = false;

  const on = () => vscode.workspace.getConfiguration(section).get(key) === true;
  const decided = () => {
    const i = vscode.workspace.getConfiguration(section).inspect(key);
    return !!i && [i.globalValue, i.workspaceValue, i.workspaceFolderValue].some((v) => typeof v === 'boolean');
  };
  const installed = () => {
    const e = vscode.extensions.getExtension(target.id);
    return e ? { version: String(e.packageJSON.version), dir: e.extensionPath } : null;
  };
  const read = () => {
    try { const s = JSON.parse(fs.readFileSync(stateFile, 'utf8')); return s && typeof s === 'object' ? s : {}; } catch (_) { return {}; }
  };
  const change = (fn) => {
    try {
      fs.mkdirSync(home, { recursive: true });
      return lock.withLock(stateFile, () => {
        const s = lock.readWhole(stateFile) || {};
        const r = fn(s);
        lock.writeLocked(stateFile, JSON.stringify(s, null, 1));
        return r;
      }, { waitMs: 5000, log });
    } catch (e) {
      log(`update hold: state not written: ${e.message}`);
      return undefined;
    }
  };
  /*
   * Installs the target at `version` through VS Code, which pins it. The command can throw after the install itself is
   * done, when in a remote window VS Code goes on to install the extension's UI members on the local machine and that
   * fails. It can also not come back at all.
   */
  const install = async (inst, version) => {
    let said = '', done = false;
    change((x) => { x.installing = { version, at: Date.now() }; });
    const pinnedNow = () => { const m = versionMeta(inst.dir, target.id, version); return !!m && m.pinned === true; };
    // In a remote window the command can wait until the extension host restarts, long after the new version is in
    // place; the metadata is read every few seconds meanwhile.
    const watch = new Promise((r) => {
      const started = Date.now();
      const tick = () => {
        if (done) return r();
        if (version !== inst.version && pinnedNow()) return r();
        if (Date.now() - started >= INSTALL_WAIT_MS) {
          said = said || `VS Code did not finish within ${Math.round(INSTALL_WAIT_MS / 60000)} minutes`;
          return r();
        }
        setTimeout(tick, pollMs);
      };
      tick();
    });
    await Promise.race([
      Promise.resolve(vscode.commands.executeCommand('workbench.extensions.installExtension', `${target.id}@${version}`))
        .catch((e) => { said = e && e.message ? e.message : String(e); }).finally(() => { done = true; }),
      watch,
    ]);
    done = true;
    change((x) => { delete x.installing; });
    const meta = versionMeta(inst.dir, target.id, version);
    if (meta && meta.pinned === true) {
      if (said) log(`update hold: the install of ${target.id} ${version} said "${said}", and it is installed and pinned`);
      return null;
    }
    return said || (meta ? `${target.id} ${version} is installed but not pinned` : `${target.id} ${version} is not installed`);
  };
  const focused = () => !vscode.window.state || vscode.window.state.focused !== false;
  const newerInstalled = (inst) => {
    try {
      const list = JSON.parse(fs.readFileSync(path.join(path.dirname(inst.dir), 'extensions.json'), 'utf8'));
      return (Array.isArray(list) ? list : []).some((x) => x && x.identifier && String(x.identifier.id).toLowerCase() === target.id.toLowerCase()
        && typeof x.version === 'string' && cmp(x.version, inst.version) > 0);
    } catch (_) {
      return false;
    }
  };

  async function question() {
    const yes = t(T.yes), no = t(T.no);
    const pick = await info(t(T.ask), yes, no);
    if (pick === yes) await vscode.workspace.getConfiguration(section).update(key, true, vscode.ConfigurationTarget.Global);
    else if (pick === no) await vscode.workspace.getConfiguration(section).update(key, false, vscode.ConfigurationTarget.Global);
  }

  async function ask() {
    if (decided()) return;
    try {
      fs.mkdirSync(home, { recursive: true });
      fs.closeSync(fs.openSync(askedFile, 'wx', 0o600));
    } catch (_) { return; }
    await question();
  }

  async function pin(inst, meta) {
    if (meta && meta.pinned === true) return true;
    log(`update hold: pinning ${target.id} at ${inst.version}`);
    const failed = await install(inst, inst.version);
    if (failed) log(`update hold: pinning ${target.id} ${inst.version}: ${failed}`);
    const after = installMeta(inst.dir);
    const pinned = !after || after.pinned === true;
    if (meta && after && after.pinned === true) record(inst, (dir) => pins.remember(dir, plusId, target.id, inst.version));
    change((s) => { s.pinned = { version: inst.version, at: Date.now(), confirmed: !!after && after.pinned === true }; });
    if (!pinned) log(`update hold: ${target.id} ${inst.version} is still not pinned after the install`);
    return pinned;
  }

  async function cycle({ force = false } = {}) {
    if (disposed || !on() || busy) return statusLine();
    // The lock keeps other windows out for the start of a check; an install can outlast its STALE_MS, and the record
    // of the install in the state file keeps them out after that.
    const release = lock.tryLock(stateFile + '.check', { log });
    if (!release) return statusLine();
    busy = true;
    try {
      const inst = installed();
      if (!inst) return statusLine();
      const meta = installMeta(inst.dir);
      let s = read();
      if (s.installing && Date.now() - s.installing.at < INSTALL_WAIT_MS + 60 * 1000) return statusLine();
      // A newer version installed and waiting for a reload: until then this window runs the older one, whose entry the
      // install took out of the metadata, and pinning it would install it again over the newer one.
      if (newerInstalled(inst)) return statusLine();
      // The version this extension installed last is gone and no newer one is installed: the user went back to an older
      // version by hand. It stays, as VS Code keeps a version picked by hand, and only a release newer than the one the
      // user left is installed.
      if (s.installed && cmp(s.installed.version, inst.version) > 0) {
        change((x) => { if (x.installed) { x.left = x.installed.version; delete x.installed; } });
        s = read();
      }
      if (s.left && cmp(inst.version, s.left) >= 0) {
        change((x) => { delete x.left; });
        s = read();
      }
      // The user checked Auto Update after this extension pinned the version. VS Code takes the pin off by removing the
      // key, so a pin that is not there any more counts. The other windows see the setting go off too, and the time
      // written here keeps them from showing a second notice.
      if (s.pinned && s.pinned.confirmed && meta && meta.pinned !== true && cmp(inst.version, s.pinned.version) >= 0) {
        offByUs = true;
        change((x) => { delete x.pinned; x.offByUsAt = Date.now(); });
        record(inst, (dir) => pins.forget(dir, plusId));
        await vscode.workspace.getConfiguration(section).update(key, false, vscode.ConfigurationTarget.Global);
        info(t(T.unpinned));
        return statusLine();
      }
      if (!meta || meta.pinned !== true) {
        try { await pin(inst, meta); } catch (e) { log(`update hold: pinning failed: ${e.message}`); }
      }
      s = read();
      const due = force || !s.checkedAt || Date.now() - s.checkedAt >= every || s.checkedWith !== plusVersion;
      if (!due) return statusLine();
      const pre = (meta && meta.preRelease === true) || (meta && meta.isPreReleaseVersion === true);
      const want = { platform: (meta && meta.targetPlatform && meta.targetPlatform !== 'undefined' && meta.targetPlatform) || hostPlatform(),
        preRelease: pre, vscode: vscode.version };
      let next;
      try { next = await newest(http, gallery, target.id, want); } catch (e) {
        log(`update hold: the Marketplace could not be read: ${e.message}`);
        return statusLine();
      }
      const have = s.left && cmp(s.left, inst.version) > 0 ? s.left : inst.version;
      if (!next || cmp(next.version, have) <= 0) {
        change((x) => { x.checkedAt = Date.now(); x.checkedWith = plusVersion; x.newest = null; });
        return statusLine();
      }
      let verdict = s.newest && s.newest.version === next.version && s.newest.with === plusVersion ? s.newest : null;
      if (!verdict) {
        checking = next.version;
        try {
          const got = await readPackage(http, next.vsix, files, path.join(os.tmpdir(), 'update-hold'));
          const r = trial(got) || {};
          verdict = { version: next.version, with: plusVersion, ok: r.ok === true, problems: (r.problems || []).slice(0, 20), at: Date.now() };
        } catch (e) {
          log(`update hold: ${target.id} ${next.version} could not be read: ${e.message}`);
          return statusLine();
        } finally { checking = ''; }
        log(`update hold: ${target.id} ${next.version} ${verdict.ok ? 'fits' : 'does not fit: ' + verdict.problems.join(' | ')}`);
      }
      change((x) => { x.checkedAt = Date.now(); x.checkedWith = plusVersion; x.newest = verdict; });
      if (verdict.ok) {
        const failed = await install(inst, next.version);
        if (failed) {
          info(t(T.failed, inst.version, next.version, failed));
          return statusLine();
        }
        change((x) => { x.installed = { version: next.version, at: Date.now() }; x.pinned = { version: next.version, at: Date.now(), confirmed: true }; delete x.left; });
        record(inst, (dir) => pins.moved(dir, plusId, next.version));
        const reload = t(T.reload);
        Promise.resolve(info(t(T.updated, inst.version, next.version), reload)).then((p) => {
          if (p === reload) vscode.commands.executeCommand('workbench.action.reloadWindow');
        }, () => {});
      } else {
        const fresh = change((x) => { x.noticed = x.noticed || {}; if (x.noticed[next.version]) return false; x.noticed[next.version] = Date.now(); return true; });
        if (fresh) info(t(T.waiting, inst.version, next.version));
      }
      return statusLine();
    } finally {
      busy = false;
      release();
    }
  }

  function statusLine() {
    if (!on()) return t(T.statusOff);
    const inst = installed();
    const current = inst ? inst.version : '';
    const s = read();
    if (checking) return t(T.statusChecking, current, checking);
    if (s.installed && inst && cmp(s.installed.version, current) > 0) return t(T.statusReload, current, s.installed.version);
    if (s.newest && !s.newest.ok && inst && cmp(s.newest.version, current) > 0) return t(T.statusWaiting, current, s.newest.version);
    if (s.left && inst && cmp(s.left, current) > 0) return t(T.statusKept, current);
    return t(T.statusLatest, current);
  }

  function schedule() {
    if (timer || disposed) return;
    first = setTimeout(() => { first = null; cycle().catch((e) => log(`update hold: ${e.stack || e.message}`)); }, firstMs);
    timer = setInterval(() => { cycle().catch((e) => log(`update hold: ${e.stack || e.message}`)); }, Math.min(every, 60 * 60 * 1000));
  }
  function unschedule() {
    if (first) clearTimeout(first);
    if (timer) clearInterval(timer);
    first = timer = null;
  }

  /* Answering no to the question writes false where nothing was set. */
  function settingChanged() {
    if (disposed) return;
    const before = wasOn;
    wasOn = on();
    if (wasOn === before) return;
    if (wasOn) {
      // A pin removed while the setting was off is the user's: the first check pins the target again, rather than reading
      // the missing pin as Auto Update checked just now.
      const s0 = read();
      if (s0.offByUsAt || s0.pinned) change((x) => { delete x.offByUsAt; delete x.pinned; });
      schedule();
      if (focused()) cycle().catch((err) => log(`update hold: ${err.stack || err.message}`));
      return;
    }
    unschedule();
    if (offByUs) { offByUs = false; return; }
    const s = read();
    if (s.offByUsAt && Date.now() - s.offByUsAt < 60 * 1000) return;
    if (!focused()) return;
    const inst = installed();
    const open = t(T.open);
    Promise.resolve(info(t(T.off, inst ? inst.version : ''), open)).then((p) => {
      // The Extensions view listing the target, where its context menu has Auto Update. The target's page would need
      // the Marketplace.
      if (p === open) vscode.commands.executeCommand('workbench.extensions.search', `@id:${target.id}`);
    }, () => {});
  }

  function start() {
    wasOn = on();
    if (opts.listen !== false) {
      subs.push(vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration(setting)) settingChanged(); }));
    }
    if (on()) schedule();
    else ask().catch((e) => log(`update hold: ${e.stack || e.message}`));
  }

  async function checkNow() {
    if (!on()) {
      await question();
      return statusLine();
    }
    const line = await cycle({ force: true });
    info(line);
    return line;
  }

  function dispose() {
    disposed = true;
    unschedule();
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    subs = [];
  }

  return { start, checkNow, statusLine, settingChanged, dispose, cycle };
}

module.exports = { create, choose, engineAdmits, hostPlatform, cmp, zipEntries, zipFile, readPackage, installMeta, versionMeta, request, newest, T, EVERY_MS };
