// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Usage: node test/vscode/unpin.js <Codex Plus .vsix> <Agent Plus .vsix> [--out <dir>] [--vscode <executable>] [--local]
 *
 * Checks, with the network on and the real Marketplace, that uninstalling Codex Plus gives Codex back to VS Code's
 * automatic updates (src/update-hold-pin.js and uninstall.js). Codex goes in at an older version without a pin, like
 * any Codex that VS Code updates, and managed updates are on; Codex Plus's own checks are pointed at an
 * address that does not answer, so the only thing it does to Codex is pin it. VS Code's checks for updates are off
 * until the last start of each profile.
 *
 * Profile A uninstalls Codex Plus in a running window: the pin must be off once that window has closed (the hook that
 * deactivate starts), still off after the next start, at which VS Code deletes the extension's folder, and the start
 * after that must update Codex. Profile B checks for updates while the pin is on, and Codex must stay; then Codex Plus is
 * uninstalled from the command line with VS Code closed, so that only VS Code's own run of the hook, at the next start,
 * can take the pin off; it must stay off through one more start, and the last start must update Codex.
 *
 * Needs @vscode/test-electron, and on Linux a display (xvfb-run). UNPIN_NO_VERIFY=1 turns off VS Code's check of the
 * Marketplace's signatures, for a machine whose VS Code cannot verify them.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const run = require('./run');
/* Secrets kept in memory, as the window test keeps them: HOME is a temporary folder with no keychain, and on macOS
   VS Code would otherwise wait on one. */
const { SECRETS } = require('./lib/window');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return ''; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const OUT = flag('--out');
const VSCODE = flag('--vscode');
const LOCAL = (() => { const i = args.indexOf('--local'); if (i < 0) return false; args.splice(i, 1); return true; })();
const PLUS = 'xnervwang.codex-plus', CODEX = 'openai.chatgpt';
const DRIVER = path.join(__dirname, 'unpin-driver');
const UPDATE_WAIT_MS = 8 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (cond, msg, detail) => {
  if (!cond) failed++;
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${msg}${cond || detail === undefined ? '' : ': ' + JSON.stringify(detail)}`);
  return cond;
};

/* The newest Codex released for every platform, and the version to install before it. */
async function versions() {
  const res = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 8, value: 'Microsoft.VisualStudio.Code' }, { filterType: 7, value: CODEX }], pageNumber: 1, pageSize: 1 }],
      flags: 0x1 | 0x10 }) });
  const all = (await res.json()).results[0].extensions[0].versions
    .filter((v) => !(v.properties || []).some((p) => p.key === 'Microsoft.VisualStudio.Code.PreRelease' && p.value === 'true'))
    .map((v) => v.version);
  const uh = require('../../src/update-hold');
  const released = [...new Set(all)].sort(uh.cmp);
  const newest = released[released.length - 1];
  const supported = require('../../src/supported').versions().filter((v) => uh.cmp(v, newest) < 0 && released.includes(v));
  return { newest, old: supported.length ? supported[supported.length - 1] : released[released.length - 2] };
}

(async () => {
  const vsix = path.resolve(args[0] || ''), core = path.resolve(args[1] || '');
  if (!args[0] || !fs.existsSync(vsix) || !args[1] || !fs.existsSync(core)) throw new Error('usage: node test/vscode/unpin.js <Codex Plus .vsix> <Agent Plus .vsix> [--out <dir>] [--vscode <exe>]');
  /* Every home is a temporary one; still, outside CI it runs only with --local. */
  if (process.env.CI !== 'true' && !LOCAL) throw new Error('runs only where CI=true, or with --local: it starts VS Code and installs extensions');
  const te = require('@vscode/test-electron');
  const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'cxu-'));
  const out = path.resolve(OUT || path.join(root, 'out'));
  fs.mkdirSync(out, { recursive: true });
  console.log(`temporary root ${root}; results in ${out}`);
  for (const k of Object.keys(process.env)) if (/^(VSCODE_|ELECTRON_)/.test(k)) delete process.env[k];
  const exe = VSCODE ? path.resolve(VSCODE) : await te.downloadAndUnzipVSCode({ version: 'stable', cachePath: path.join(root, 'vscode') });
  const code = run.cli(te, exe);
  const { newest, old } = await versions();
  console.log(`Codex: ${old} installed, ${newest} the newest released`);

  const profile = (name) => {
    const r = path.join(root, name);
    const p = { name, root: r, ...run.profileOf(r) };
    for (const d of [p.exts, path.join(p.user, 'User'), p.folder, p.home, p.codexHome]) fs.mkdirSync(d, { recursive: true });
    for (const k of ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME']) {
      const d = run.cleanEnv(r)[k];
      if (d) fs.mkdirSync(d, { recursive: true });
    }
    p.env = run.cleanEnv(r, { CODEX_PLUS_UPDATE_FIRST_MS: '1000', CODEX_PLUS_GALLERY_URL: 'http://127.0.0.1:9/' });
    p.args = [`--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`];
    p.settings = (more) => fs.writeFileSync(path.join(p.user, 'User', 'settings.json'), JSON.stringify({
      'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'workbench.startupEditor': 'none', 'security.workspace.trust.enabled': false,
      'window.restoreWindows': 'none', 'chat.disableAIFeatures': true, 'git.enabled': false, 'codexPlus.manageCodexUpdates': true,
      'agentPlus.webviewRequestLimit': 'leave', 'extensions.autoCheckUpdates': false,
      ...(process.env.UNPIN_NO_VERIFY === '1' ? { 'extensions.verifySignature': false } : {}), ...more }, null, 2));
    p.list = () => { try { return JSON.parse(fs.readFileSync(path.join(p.exts, 'extensions.json'), 'utf8')); } catch (_) { return []; } };
    p.codex = () => p.list().filter((e) => e.identifier && e.identifier.id === CODEX).map((e) => ({ version: e.version, pinned: !!(e.metadata && e.metadata.pinned) }));
    p.record = () => { try { return JSON.parse(fs.readFileSync(path.join(p.exts, `.update-hold-${PLUS}.json`), 'utf8')); } catch (_) { return null; } };
    p.plusFolders = () => fs.readdirSync(p.exts).filter((n) => n.startsWith(`${PLUS}-`));
    return p;
  };
  const install = (p) => {
    p.settings({});
    for (const what of [core, `${CODEX}@${old}`, vsix]) {
      const r = code(['--install-extension', what, '--force', ...p.args], p.env);
      console.log(`${p.name}: ${r.out.split('\n').filter((l) => /successfully|rror|ailed/.test(l)).join(' | ')}`);
      if (r.status !== 0) throw new Error(`${p.name}: installing ${what} failed (${r.status})`);
    }
    /* Installed with a version, Codex is pinned; a Codex that VS Code updates is not. */
    const list = p.list();
    for (const e of list) if (e.identifier.id === CODEX && e.metadata) delete e.metadata.pinned;
    fs.writeFileSync(path.join(p.exts, 'extensions.json'), JSON.stringify(list));
  };
  let starts = 0;
  const start = async (p, what, { settings = {}, waitMs = 20000 } = {}) => {
    const n = ++starts;
    p.settings(settings);
    const result = path.join(root, `${p.name}-${n}.json`);
    console.log(`\n${p.name}, start ${n}: ${what}`);
    let code1 = 0, timer;
    /* The driver's own steps are bounded; a start that outlasts them by minutes is stuck, and is reported as such. */
    const limit = waitMs + 8 * 60 * 1000;
    try {
      code1 = await Promise.race([
        te.runTests({ vscodeExecutablePath: exe, extensionDevelopmentPath: DRIVER, extensionTestsPath: path.join(DRIVER, 'index.js'),
          launchArgs: [p.folder, ...p.args, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', ...SECRETS],
          extensionTestsEnv: { ...p.env, UNPIN_DO: what, UNPIN_OUT: result, UNPIN_EXTS: p.exts, UNPIN_OLD: old, UNPIN_WAIT_MS: String(waitMs) } }),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error(`did not finish in ${Math.round(limit / 60000)} minutes`)), limit); }),
      ]);
    } catch (e) { code1 = e && e.message ? e.message : String(e); } finally { clearTimeout(timer); }
    let r = {};
    try { r = JSON.parse(fs.readFileSync(result, 'utf8')); } catch (_) { /* none */ }
    try { fs.cpSync(path.join(p.user, 'logs'), path.join(out, `${p.name}-${n}-logs`), { recursive: true }); } catch (_) { /* none */ }
    console.log(`  VS Code closed (${code1}); ${JSON.stringify(r.steps || [])}`);
    if (/did not finish/.test(String(code1))) {
      check(false, `${p.name}, start ${n} (${what}) finished`, code1);
      process.exit(1);
    }
    return r;
  };
  /* The hook that deactivate starts runs on in a process of its own after VS Code has closed. */
  const settled = async (cond, ms = 30000) => { for (const end = Date.now() + ms; !cond() && Date.now() < end;) await sleep(500); return cond(); };
  const UPDATES = { 'extensions.autoCheckUpdates': true, 'extensions.autoUpdate': true, 'extensions.autoUpdateDelay': 0 };

  const A = profile('A'), B = profile('B');
  install(A);
  install(B);
  check(A.codex().length === 1 && !A.codex()[0].pinned && B.codex().every((e) => !e.pinned), `Codex ${old} is installed without a pin`, [A.codex(), B.codex()]);

  /* A: uninstalled in a running window. */
  const a1 = await start(A, 'wait-pin,uninstall');
  const pinStep = (r) => (r.steps || []).find((s) => s.what === 'wait-pin') || {};
  check(pinStep(a1).record && pinStep(a1).record.version === old && pinStep(a1).codex.some((e) => e.version === old && e.pinned),
    'with managed updates on, Codex Plus pins Codex and records the pin', pinStep(a1));
  const offA = await settled(() => A.codex().every((e) => !e.pinned) && !A.record());
  check(offA, 'uninstalled in a window, the pin is off once that window has closed, and the record is gone', { codex: A.codex(), record: A.record() });
  await start(A, 'idle');
  check(A.plusFolders().length === 0, 'at the next start VS Code deletes Codex Plus\'s folder', A.plusFolders());
  check(A.codex().length === 1 && A.codex()[0].version === old && !A.codex()[0].pinned, 'and the pin is still off', A.codex());
  await start(A, 'check-updates', { settings: UPDATES, waitMs: UPDATE_WAIT_MS });
  check(A.codex().some((e) => uh().cmp(e.version, old) > 0), `with its checks for updates on, VS Code updates Codex from ${old}`, A.codex());

  /* B: a control while pinned, then uninstalled from the command line with VS Code closed. */
  const b1 = await start(B, 'wait-pin');
  check(pinStep(b1).record && pinStep(b1).codex.some((e) => e.version === old && e.pinned), 'in profile B, Codex Plus pins Codex too', pinStep(b1));
  await start(B, 'check-updates', { settings: UPDATES, waitMs: 4 * 60 * 1000 });
  check(B.codex().length === 1 && B.codex()[0].version === old && B.codex()[0].pinned, 'while it is pinned, VS Code\'s checks for updates leave Codex at its version', B.codex());
  const un = code(['--uninstall-extension', PLUS, ...B.args], B.env);
  console.log(`\nB: ${un.out.split('\n').filter((l) => /uninstall|rror/i.test(l)).join(' | ')}`);
  check(un.status === 0, 'Codex Plus is uninstalled from the command line', un.out);
  console.log(`  right after: codex ${JSON.stringify(B.codex())}, record ${JSON.stringify(B.record())}, folders ${JSON.stringify(B.plusFolders())}`);
  await start(B, 'idle');
  check(B.plusFolders().length === 0 && !B.record() && B.codex().every((e) => !e.pinned),
    'at the next start, VS Code runs the hook as it deletes the folder, and the pin is off', { codex: B.codex(), record: B.record(), folders: B.plusFolders() });
  await start(B, 'idle');
  check(B.codex().every((e) => !e.pinned), 'a further start leaves it off', B.codex());
  await start(B, 'check-updates', { settings: UPDATES, waitMs: UPDATE_WAIT_MS });
  check(B.codex().some((e) => uh().cmp(e.version, old) > 0), `with its checks for updates on, VS Code updates Codex from ${old}`, B.codex());

  console.log(`\n${failed ? `${failed} failed` : 'all passed'}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });

function uh() { return require('../../src/update-hold'); }
