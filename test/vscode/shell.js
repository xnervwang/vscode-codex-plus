// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Usage: node test/vscode/shell.js <this release's .vsix> [--tower <Agent Tower .vsix>] [--out <dir>] [--vscode <exe>]
 *        [--only <scenario>[,...]] [--local]
 *
 * Moving to this release as a user does, with the network on and the real Marketplace: Codex Plus 1.28.1, the last
 * full release, is installed from the Marketplace with what it depends on, runs on a Codex home that holds plans, and
 * patches Codex, registers its plugin, writes the context window and, with managed updates on, pins Codex. Then this
 * release's .vsix is installed over it, and VS Code installs Agent Tower from the Marketplace as its dependency (or
 * --tower's, installed first). Each VS Code start runs the steps of test/vscode/shell-driver inside the window, and
 * a watcher reads the window's notifications through its DevTools port. What is checked:
 *
 *   replace         Codex X with managed updates on. After this release's start: Codex's files are as VS Code installed
 *                   them from the official package, byte for byte, and as the package has them; config.toml registers
 *                   no plugin of Codex Plus's and keeps the rest; the pin and its record are gone; the plans, the plan
 *                   copies and the extension's global storage are unchanged; Agent Tower is installed and active and
 *                   has the plans and the settings; this release showed nothing, and one notice, Agent Tower's, asks
 *                   whether to uninstall it. A second start finds nothing to undo. Then that notice is answered with
 *                   Uninstall (what it leaves is uninstalled as from the Extensions view), and after that Codex and
 *                   Agent Tower's Codex page open, and VS Code updates Codex automatically again. In no start does
 *                   VS Code report that this release failed to activate.
 *   upgraded        Codex X patched by 1.28.1, then Codex Y installed over it as VS Code's update does, and 1.28.1
 *                   patched Y too: after this release's start Y, and X while it is there, are the official files.
 *   upgraded-clean  the same without the start that patched Y: X, patched and marked for deletion, and Y, never patched.
 *
 * The results, each start's driver output, VS Code's logs and the notifications seen are written under --out.
 * Needs @vscode/test-electron and playwright-core, and on Linux a display (xvfb-run).
 */
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zip = require('./zip');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return ''; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const OUT = flag('--out');
const VSCODE = flag('--vscode');
const TOWER_VSIX = flag('--tower');
const ONLY = flag('--only').split(',').filter(Boolean);
const LOCAL = (() => { const i = args.indexOf('--local'); if (i < 0) return false; args.splice(i, 1); return true; })();
const PLUS = 'xnervwang.codex-plus', CODEX = 'openai.chatgpt', TOWER = 'xnervwang.agent-tower';
const OLD = '1.28.1';
/* Two Codex releases 1.28.1 supports, the earlier first. */
const X = '26.1209.32027', Y = '26.1215.22330';
const DRIVER = path.join(__dirname, 'shell-driver');
const SECRETS = ['--use-inmemory-secretstorage', ...(process.platform === 'linux' ? ['--password-store=basic'] : [])];
const GALLERY = 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';
const PLANS = ['019b1a2c-3d4e-7f50-8a61-b2c3d4e5f601', '019b1a2c-3d4e-7f50-8a61-b2c3d4e5f602', '019b1a2c-3d4e-7f50-8a61-b2c3d4e5f603'];
const COPIED = '019b1a2c-3d4e-7f50-8a61-b2c3d4e5f604';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const results = [];
const check = (scenario, cond, msg, detail) => {
  if (!cond) failed++;
  results.push({ scenario, ok: !!cond, msg, ...(cond ? {} : { detail }) });
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${scenario}: ${msg}${cond || detail === undefined ? '' : ': ' + JSON.stringify(detail).slice(0, 3000)}`);
  return cond;
};

/* VS Code's name for this machine's platform. */
const platform = () => `${{ win32: 'win32', darwin: 'darwin', linux: 'linux' }[process.platform]}-${process.arch}`;

/* The official package of Codex `version` for this platform, downloaded once. */
async function officialPackage(root, version) {
  const file = path.join(root, `codex-${version}.vsix`);
  if (fs.existsSync(file)) return file;
  const res = await fetch(GALLERY, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1' },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 8, value: 'Microsoft.VisualStudio.Code' }, { filterType: 7, value: CODEX }], pageNumber: 1, pageSize: 1 }],
      flags: 0x1 | 0x2 | 0x10 | 0x80 }) });
  const v = (await res.json()).results[0].extensions[0].versions.find((x) => x.version === version && x.targetPlatform === platform());
  if (!v) throw new Error(`the Marketplace has no ${CODEX} ${version} for ${platform()}`);
  const url = v.files.find((f) => f.assetType === 'Microsoft.VisualStudio.Services.VSIXPackage').source;
  const body = Buffer.from(await (await fetch(url)).arrayBuffer());
  fs.writeFileSync(file, body);
  return file;
}

/* Every file under `dir` as relative path -> sha256. */
function hashes(dir) {
  const out = {};
  const walk = (d, rel) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else out[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex');
    }
  };
  walk(dir, '');
  return out;
}
const tree = (dir) => crypto.createHash('sha256').update(JSON.stringify(Object.entries(hashes(dir)).sort())).digest('hex');
/* How two hash maps differ: { changed, missing, extra }, each a list of paths, at most 20. */
function differ(want, got) {
  const changed = [], missing = [], extra = [];
  for (const [k, v] of Object.entries(want)) { if (!(k in got)) missing.push(k); else if (got[k] !== v) changed.push(k); }
  for (const k of Object.keys(got)) if (!(k in want)) extra.push(k);
  return { changed: changed.slice(0, 20), missing: missing.slice(0, 20), extra: extra.slice(0, 20), same: !changed.length && !missing.length && !extra.length };
}
/*
 * A Codex folder against the official package: every file of the package byte for byte, and no other file but those
 * VS Code adds when it installs. VS Code writes its own metadata into package.json (__metadata), so that one is
 * compared without it.
 */
function againstPackage(dir, vsix) {
  const z = zip.entries(vsix);
  try {
    const want = {};
    let manifest = null;
    for (const [name, get] of z.entries) {
      if (!name.startsWith('extension/')) continue;
      const rel = name.slice('extension/'.length);
      const body = get();
      if (rel === 'package.json') manifest = JSON.parse(body.toString('utf8'));
      else want[rel] = crypto.createHash('sha256').update(body).digest('hex');
    }
    const got = hashes(dir);
    delete got['package.json'];
    for (const k of Object.keys(got)) if (/^\.(vsixmanifest|signature\.p7s)$/.test(k) || /^LICENSE\.txt$/.test(k) && !(k in want)) delete got[k];
    const d = differ(want, got);
    let pkg = 'missing';
    try {
      const now = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
      delete now.__metadata;
      pkg = JSON.stringify(now) === JSON.stringify(manifest) ? 'same' : 'differs';
    } catch (_) { /* missing */ }
    return { ...d, packageJson: pkg, same: d.same && pkg === 'same', files: Object.keys(want).length + 1 };
  } finally { z.close(); }
}

function cleanEnv(root, extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(VSCODE_|ELECTRON_)/.test(k) || /^CLAUDE_CODE_|^CLAUDECODE$/.test(k) || k === 'LD_LIBRARY_PATH') delete env[k];
  const home = path.join(root, 'home');
  Object.assign(env, { HOME: home, CODEX_HOME: path.join(home, '.codex') }, extra);
  if (process.platform === 'win32') Object.assign(env, { USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') });
  if (process.platform === 'linux') Object.assign(env, { XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local', 'share') });
  return env;
}

function cli(te, exe) {
  const tool = te.resolveCliArgsFromVSCodeExecutablePath(exe, { reuseMachineInstall: true })[0];
  return (argv, env) => {
    const shell = process.platform === 'win32';
    const r = cp.spawnSync(shell ? `"${tool}"` : tool, shell ? argv.map((a) => `"${a}"`) : argv, { env, encoding: 'utf8', shell, maxBuffer: 64 << 20 });
    return { status: r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
  };
}

/*
 * Reads the notifications of the window VS Code is showing, every second, through its DevTools port. With `click`
 * ({ message, button }, two regular expressions), it clicks, once, the first button matching `button` on a notification
 * whose message matches `message`, as a user answering it does; the click is recorded in `seen`.
 */
function watchNotes(userDir, seen, click = null) {
  let stop = false, browser = null;
  const done = (async () => {
    let pw;
    try { pw = require('playwright-core'); } catch (e) { seen.push({ error: `playwright-core: ${e.message}` }); return; }
    const portFile = path.join(userDir, 'DevToolsActivePort');
    let port = 0;
    for (const end = Date.now() + 120000; !stop && !port && Date.now() < end;) {
      try { port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]) || 0; } catch (_) { /* not yet */ }
      if (!port) await sleep(500);
    }
    if (!port) { if (!stop) seen.push({ error: 'no DevTools port' }); return; }
    try { browser = await pw.chromium.connectOverCDP(`http://127.0.0.1:${port}`); } catch (e) { seen.push({ error: `connect: ${e.message}` }); return; }
    const known = new Set();
    let clicked = false;
    while (!stop) {
      for (const page of browser.contexts().flatMap((c) => c.pages()).filter((p) => /workbench\.html/.test(p.url()))) {
        let list = [];
        try {
          list = await page.evaluate(() => [...document.querySelectorAll('.notification-list-item')].map((n) => ({
            message: (n.querySelector('.notification-list-item-message') || {}).textContent || '',
            source: (n.querySelector('.notification-list-item-source') || {}).textContent || '',
            buttons: [...n.querySelectorAll('.monaco-button')].map((b) => b.textContent || '') })));
        } catch (_) { /* the page is closing */ }
        for (const n of list) {
          const key = `${n.source}\u0000${n.message}`;
          if (known.has(key)) continue;
          known.add(key);
          seen.push({ at: Date.now(), ...n });
        }
        if (click && !clicked) {
          let hit = null;
          try {
            hit = await page.evaluate(([m, b]) => {
              for (const n of document.querySelectorAll('.notification-list-item')) {
                const message = (n.querySelector('.notification-list-item-message') || {}).textContent || '';
                if (!new RegExp(m).test(message)) continue;
                const btn = [...n.querySelectorAll('.monaco-button')].find((x) => new RegExp(b).test(x.textContent || ''));
                if (btn) { btn.click(); return { message, button: btn.textContent }; }
              }
              return null;
            }, [click.message, click.button]);
          } catch (_) { /* the page is closing */ }
          if (hit) { clicked = true; seen.push({ at: Date.now(), clicked: hit }); }
        }
      }
      await sleep(1000);
    }
  })().catch((e) => seen.push({ error: e.message }));
  return { stop: async () => { stop = true; await done; try { if (browser) await browser.close(); } catch (_) { /* gone */ } } };
}

(async () => {
  const vsix = path.resolve(args[0] || '');
  if (!args[0] || !fs.existsSync(vsix)) throw new Error('usage: node test/vscode/shell.js <.vsix> [--tower <.vsix>] [--out <dir>] [--vscode <exe>] [--only <scenario>]');
  if (process.env.CI !== 'true' && !LOCAL) throw new Error('runs only where CI=true, or with --local: it starts VS Code and installs extensions');
  const version = JSON.parse(zip.entries(vsix).entries.get('extension/package.json')().toString('utf8')).version;
  const te = require('@vscode/test-electron');
  const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'cxs-'));
  const out = path.resolve(OUT || path.join(root, 'out'));
  fs.mkdirSync(out, { recursive: true });
  console.log(`temporary root ${root}; results in ${out}; this release ${version}; Codex ${X} and ${Y}; ${platform()}`);
  for (const k of Object.keys(process.env)) if (/^(VSCODE_|ELECTRON_)/.test(k)) delete process.env[k];
  const exe = VSCODE ? path.resolve(VSCODE) : await te.downloadAndUnzipVSCode({ version: 'stable', cachePath: path.join(root, 'vscode') });
  const code = cli(te, exe);

  const profile = (name) => {
    const r = path.join(root, name);
    const p = { name, root: r, exts: path.join(r, 'exts'), user: path.join(r, 'user'), folder: path.join(r, 'ws'), home: path.join(r, 'home') };
    p.codexHome = path.join(p.home, '.codex');
    for (const d of [p.exts, path.join(p.user, 'User'), p.folder, p.codexHome]) fs.mkdirSync(d, { recursive: true });
    p.env = cleanEnv(r, { CODEX_PLUS_UPDATE_FIRST_MS: '1000', CODEX_PLUS_GALLERY_URL: 'http://127.0.0.1:9/' });
    for (const k of ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME']) if (p.env[k]) fs.mkdirSync(p.env[k], { recursive: true });
    p.args = [`--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`];
    const settingsFile = path.join(p.user, 'User', 'settings.json');
    p.settings = (more) => {
      let now = {};
      try { now = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch (_) { /* first */ }
      fs.writeFileSync(settingsFile, JSON.stringify({ ...now, ...more }, null, 2));
    };
    p.readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch (_) { return {}; } };
    p.list = () => { try { return JSON.parse(fs.readFileSync(path.join(p.exts, 'extensions.json'), 'utf8')); } catch (_) { return []; } };
    p.codex = () => p.list().filter((e) => e.identifier && e.identifier.id === CODEX).map((e) => ({ version: e.version, pinned: !!(e.metadata && e.metadata.pinned) }));
    p.unpin = () => { const list = p.list(); for (const e of list) if (e.identifier.id === CODEX && e.metadata) delete e.metadata.pinned; fs.writeFileSync(path.join(p.exts, 'extensions.json'), JSON.stringify(list)); };
    p.folderOf = (v) => fs.readdirSync(p.exts).find((n) => n.startsWith(`${CODEX}-${v}`) && !/\.vsctmp$/.test(n));
    p.installed = () => p.list().map((e) => `${e.identifier.id}@${e.version}`);
    p.config = () => { try { return fs.readFileSync(path.join(p.codexHome, 'config.toml'), 'utf8'); } catch (_) { return ''; } };
    p.record = () => { try { return JSON.parse(fs.readFileSync(path.join(p.exts, `.update-hold-${PLUS}.json`), 'utf8')); } catch (_) { return null; } };
    p.plansDir = path.join(p.codexHome, 'plugins', 'data', 'agent-work-plan-codex-plus');
    p.copiesDir = path.join(p.codexHome, 'agent-work-plan-plans-2026-12-01T00-00-00-000Z');
    p.storage = path.join(p.user, 'User', 'globalStorage', PLUS);
    p.data = () => ({ plans: tree(p.plansDir), copies: tree(p.copiesDir), storage: tree(p.storage), sessions: tree(path.join(p.codexHome, 'sessions')) });
    return p;
  };
  const install = (p, what) => {
    const r = code(['--install-extension', what, '--force', ...p.args], p.env);
    console.log(`${p.name}: install ${path.basename(what)}: ${r.out.split('\n').filter((l) => /successfully|rror|ailed|nstalling/.test(l)).join(' | ')}`);
    if (r.status !== 0) throw new Error(`${p.name}: installing ${what} failed (${r.status}): ${r.out.slice(-2000)}`);
  };
  /* Three Codex conversations, each a rollout of a few turns in the window's folder, in the shape Codex writes them. */
  const conversations = (p) => {
    for (const [i, id] of PLANS.entries()) {
      const at = new Date(Date.now() - (i + 1) * 3600 * 1000);
      const dir = path.join(p.codexHome, 'sessions', ...at.toISOString().slice(0, 10).split('-'));
      fs.mkdirSync(dir, { recursive: true });
      const t = at.toISOString();
      const lines = [{ timestamp: t, type: 'session_meta', payload: { id, timestamp: t, cwd: p.folder, originator: 'codex_vscode', cli_version: '0.98.0', source: 'vscode', model_provider: 'openai' } }];
      for (let n = 0; n < 2 + i; n++) {
        const q = `Change step ${n + 1} of task ${i + 1}.`;
        lines.push({ timestamp: t, type: 'event_msg', payload: { type: 'user_message', message: q, images: [] } });
        lines.push({ timestamp: t, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: q }] } });
        lines.push({ timestamp: t, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `Step ${n + 1} is changed.` }] } });
        lines.push({ timestamp: t, type: 'event_msg', payload: { type: 'agent_message', message: `Step ${n + 1} is changed.` } });
      }
      const file = path.join(dir, `rollout-${t.slice(0, 19).replace(/:/g, '-')}-${id}.jsonl`);
      fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join('\n') + '\n');
      fs.utimesSync(file, at, at);
    }
  };
  /* The Codex home earlier releases worked on: a default model, so that they write its context window, three
     conversations with their work plans, and a copy of plans an uninstall left. */
  const seed = (p) => {
    conversations(p);
    fs.writeFileSync(path.join(p.codexHome, 'config.toml'), 'model = "gpt-6.2-sol"\nmodel_reasoning_effort = "high"\n\n[projects."/tmp/my-project"]\ntrust_level = "trusted"\n');
    fs.mkdirSync(p.plansDir, { recursive: true });
    for (const [i, id] of PLANS.entries()) {
      fs.writeFileSync(path.join(p.plansDir, `${id}.json`), JSON.stringify({ nodes: [{ title: `Task ${i + 1}`, state: 'doing' }, { title: 'Ship it', state: 'todo' }] }, null, 1));
      fs.writeFileSync(path.join(p.plansDir, `${id}.title.json`), JSON.stringify({ title: `Conversation ${i + 1}`, by: 'user', at: Date.now() }));
    }
    fs.mkdirSync(p.copiesDir, { recursive: true });
    fs.writeFileSync(path.join(p.copiesDir, `${COPIED}.json`), JSON.stringify({ nodes: [{ title: 'Left by an uninstall', state: 'todo' }] }));
    p.settings({ 'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'workbench.startupEditor': 'none', 'security.workspace.trust.enabled': false,
      'window.restoreWindows': 'none', 'chat.disableAIFeatures': true, 'git.enabled': false, 'extensions.autoCheckUpdates': false, 'extensions.autoUpdate': false,
      'window.dialogStyle': 'custom', 'agentPlus.webviewRequestLimit': 'leave',
      'codexPlus.contextWindow': { 'gpt-6.2-sol': '1.05M' }, 'codexPlus.skillsListBudget': 5000, 'codexPlus.timestamps': false });
  };
  let starts = 0;
  const allNotes = [];
  const start = async (p, what, { env = {}, waitMs = 20000, click = null } = {}) => {
    const n = ++starts;
    const result = path.join(out, `${p.name}-${n}.json`);
    console.log(`\n${p.name}, start ${n}: ${what}`);
    const notes = [];
    try { fs.rmSync(path.join(p.user, 'DevToolsActivePort'), { force: true }); } catch (_) { /* none */ }
    const watcher = watchNotes(p.user, notes, click);
    let code1 = 0, timer;
    const limit = 25 * 60 * 1000;
    try {
      code1 = await Promise.race([
        te.runTests({ vscodeExecutablePath: exe, extensionDevelopmentPath: DRIVER, extensionTestsPath: path.join(DRIVER, 'index.js'),
          launchArgs: [p.folder, ...p.args, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--remote-debugging-port=0', ...SECRETS],
          extensionTestsEnv: { ...p.env, SHELL_DO: what, SHELL_OUT: result, SHELL_EXTS: p.exts, SHELL_CODEX_HOME: p.codexHome, SHELL_WAIT_MS: String(waitMs),
            SHELL_VERSION: version, SHELL_PLANS: PLANS.join(','), ...env } }),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error(`did not finish in ${Math.round(limit / 60000)} minutes`)), limit); }),
      ]);
    } catch (e) { code1 = e && e.message ? e.message : String(e); } finally { clearTimeout(timer); }
    await watcher.stop();
    let r = {};
    try { r = JSON.parse(fs.readFileSync(result, 'utf8')); } catch (_) { /* none */ }
    try { fs.cpSync(path.join(p.user, 'logs'), path.join(out, `${p.name}-${n}-logs`), { recursive: true }); } catch (_) { /* none */ }
    fs.writeFileSync(path.join(out, `${p.name}-${n}-notifications.json`), JSON.stringify(notes, null, 1));
    console.log(`  VS Code closed (${code1}); steps ${JSON.stringify((r.steps || []).map((s) => ({ what: s.what, ms: s.ms, error: s.error, reached: s.reached, clean: s.clean })))}`);
    console.log(`  notifications: ${JSON.stringify(notes.map((x) => x.error || `${x.source}: ${x.message} [${(x.buttons || []).join('|')}]`))}`);
    r.notes = notes;
    r.exit = code1;
    let exthost = '';
    try {
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name === 'exthost.log') exthost += fs.readFileSync(f, 'utf8'); } };
      walk(path.join(out, `${p.name}-${n}-logs`));
    } catch (_) { /* no logs */ }
    r.activationFailed = (exthost.match(/Activating extension xnervwang\.codex-plus failed[^\n]*\n[^\n]*/g) || []);
    allNotes.push({ name: p.name, n, what, notes, activationFailed: r.activationFailed });
    return r;
  };
  const step = (r, what) => (r.steps || []).find((s) => s.what === what) || {};
  const fromShell = (notes) => notes.filter((x) => /^(Source: )?Codex Plus/i.test(x.source || ''));
  const want = (name) => !ONLY.length || ONLY.includes(name);
  const ours = (text) => /agent-work-plan@codex-(plus|extras)|marketplaces\.codex-(plus|extras)|marketplaces\."codex-(plus|extras)"/.test(text);
  const shellInstall = (p) => { if (TOWER_VSIX) install(p, path.resolve(TOWER_VSIX)); install(p, vsix); };
  const toOfficial = async (S, p, v, snap) => {
    const dir = path.join(p.exts, p.folderOf(v) || `${CODEX}-${v}-missing`);
    if (!fs.existsSync(dir)) return check(S, true, `the folder of Codex ${v} is gone (VS Code deleted it)`);
    const vsAsInstalled = differ(snap, hashes(dir));
    check(S, vsAsInstalled.same, `Codex ${v}: every file is as VS Code installed it from the Marketplace, byte for byte, with no file added or missing`, vsAsInstalled);
    try {
      const pkg = againstPackage(dir, await officialPackage(root, v));
      check(S, pkg.same, `Codex ${v}: every file is the official package's, byte for byte (${pkg.files} files; package.json without VS Code's __metadata)`, pkg);
    } catch (e) { check(S, false, `Codex ${v}: the official package could be read`, e.message); }
    return true;
  };

  /* ------------------------------------------------------------------ replace */
  if (want('replace')) {
    const S = 'replace';
    const p = profile(S);
    seed(p);
    p.settings({ 'codexPlus.manageCodexUpdates': true });
    install(p, `${CODEX}@${X}`);
    p.unpin();
    const snapX = hashes(path.join(p.exts, p.folderOf(X)));
    install(p, `${PLUS}@${OLD}`);
    console.log(`${S}: installed ${JSON.stringify(p.installed())}`);
    const o = await start(p, 'wait-old', { env: { SHELL_PIN: '1', SHELL_PATCH_VERSION: X }, waitMs: 5000 });
    check(S, step(o, 'wait-old').reached, `Codex Plus ${OLD} patched Codex ${X}, registered its plugin, wrote the context window and pinned Codex`, step(o, 'wait-old').state);
    const data = p.data();
    const before = p.config();
    shellInstall(p);
    const installed = p.installed();
    check(S, installed.includes(`${PLUS}@${version}`) && installed.some((x) => x.startsWith(`${TOWER}@`)),
      `installing this release's .vsix installs Agent Tower ${TOWER_VSIX ? 'from --tower' : 'from the Marketplace'} as its dependency`, installed);
    const s1 = await start(p, 'wait-shell', { waitMs: 15000 });
    const w = step(s1, 'wait-shell');
    check(S, w.shellActive, `this release (${version}) runs`, w.state && w.state.extensions);
    check(S, w.clean, `within ${Math.round((w.cleanAfterMs || 0) / 1000)} s nothing of the earlier releases is left: no patched Codex file, no plugin entry, no pin record`, w.state);
    await toOfficial(S, p, X, snapX);
    const cfg = p.config();
    check(S, !ours(cfg) && !/model_context_window/.test(cfg), 'config.toml registers no plugin or marketplace of Codex Plus and holds no context window', cfg);
    check(S, /model = "gpt-6.2-sol"/.test(cfg) && /model_reasoning_effort = "high"/.test(cfg) && /my-project/.test(cfg), 'and keeps the user\'s own settings', cfg);
    check(S, p.codex().every((e) => !e.pinned) && !p.record(), 'the pin is off Codex and its record is gone', { codex: p.codex(), record: p.record() });
    check(S, JSON.stringify(p.data()) === JSON.stringify(data), 'the plans, the copy of plans, the conversations and the extension\'s global storage are unchanged to the byte', { before: data, after: p.data() });
    check(S, w.towerActive, 'Agent Tower is installed and active', w.state && w.state.extensions);
    check(S, w.plansCarried, 'Agent Tower has the plans of the three conversations in its own plan folder', w.state && w.state.towerPlans);
    check(S, !fromShell(s1.notes).length, 'this release showed no notification', fromShell(s1.notes));
    const asking = s1.notes.filter((x) => (x.buttons || []).some((b) => /uninstall/i.test(b)));
    check(S, asking.length === 1 && /Codex Plus/.test(asking[0].message), 'one notice, Agent Tower\'s, asks whether to uninstall, and it names Codex Plus', asking);
    const carried = p.readSettings();
    check(S, carried['agentTower.chat.timestamps'] === false && carried['agentTower.chat.codex.skillsListBudget'] === 5000,
      'Agent Tower carried the settings over', Object.fromEntries(Object.entries(carried).filter(([k]) => /^agentTower\./.test(k))));
    fs.writeFileSync(path.join(out, `${S}-config-before.toml`), before);
    fs.writeFileSync(path.join(out, `${S}-config-after.toml`), cfg);

    const s2 = await start(p, 'idle', { waitMs: 20000 });
    const cfg2 = p.config();
    check(S, differ(snapX, hashes(path.join(p.exts, p.folderOf(X)))).same && JSON.stringify(p.data()) === JSON.stringify(data) && !ours(cfg2)
      && !/model_context_window/.test(cfg2) && p.codex().every((e) => !e.pinned) && !p.record(),
    'a second start finds nothing to undo again, and VS Code has not put the pin back', step(s2, 'idle').state);
    check(S, !fromShell(s2.notes).length, 'and shows nothing', fromShell(s2.notes));

    /* Answering Agent Tower's notice, as the user does. */
    const u = await start(p, 'wait-active,idle,uninstall,idle', { waitMs: 15000, click: { message: 'Codex Plus|Agent Plus', button: '^Uninstall' } });
    const clicked = u.notes.find((x) => x.clicked);
    const left = step(u, 'uninstall').left || [];
    check(S, !!clicked && !left.includes(PLUS), 'Uninstall on Agent Tower\'s notice uninstalls Codex Plus', { clicked, left, notes: u.notes });
    check(S, step(u, 'wait-active').shellActive, 'this release had started before it was uninstalled', step(u, 'wait-active'));
    const a = await start(p, 'use', { waitMs: 5000 });
    const use = step(a, 'use');
    check(S, !p.installed().some((x) => x.startsWith(`${PLUS}@`)) && !fs.readdirSync(p.exts).some((n) => n.startsWith(`${PLUS}-`) && !/\.vsctmp$/.test(n)),
      'after the next start Codex Plus is gone', p.installed());
    check(S, differ(snapX, hashes(path.join(p.exts, p.folderOf(X)))).same && !ours(p.config()) && p.codex().every((e) => !e.pinned),
      'Codex\'s files, config.toml and the pin stay as the cleanup left them', use.state);
    check(S, use.codexActive === true && use.sidebar === 'opened', 'Codex activates and opens its sidebar', use);
    check(S, use.towerCommand && use.towerPage === 'opened' && (use.tabs || []).some((t) => /agent|tower/i.test(String(t.viewType || ''))),
      'Agent Tower opens a new Codex conversation in its own page', use);
    p.settings({ 'extensions.autoCheckUpdates': true, 'extensions.autoUpdate': true, 'extensions.autoUpdateDelay': 0 });
    const upd = await start(p, 'check-updates', { waitMs: 8 * 60 * 1000 });
    check(S, p.codex().some((e) => e.version !== X), `with its checks for updates on, VS Code updates Codex from ${X} again`, { codex: p.codex(), step: step(upd, 'check-updates') });
  }

  /* ------------------------------------------------------------------ upgraded */
  for (const S of ['upgraded', 'upgraded-clean']) {
    if (!want(S)) continue;
    const p = profile(S);
    seed(p);
    p.settings({ 'codexPlus.manageCodexUpdates': false });
    install(p, `${CODEX}@${X}`);
    p.unpin();
    const snapX = hashes(path.join(p.exts, p.folderOf(X)));
    install(p, `${PLUS}@${OLD}`);
    const o = await start(p, 'wait-old', { env: { SHELL_PATCH_VERSION: X }, waitMs: 5000 });
    check(S, step(o, 'wait-old').reached, `Codex Plus ${OLD} patched Codex ${X} and registered its plugin`, step(o, 'wait-old').state);
    install(p, `${CODEX}@${Y}`);
    p.unpin();
    const snapY = hashes(path.join(p.exts, p.folderOf(Y)));
    if (S === 'upgraded') {
      const o2 = await start(p, 'wait-old', { env: { SHELL_PATCH_VERSION: Y }, waitMs: 5000 });
      check(S, step(o2, 'wait-old').reached, `after Codex was updated to ${Y}, Codex Plus ${OLD} patched ${Y} too`, step(o2, 'wait-old').state);
    }
    console.log(`${S}: Codex folders now ${JSON.stringify(fs.readdirSync(p.exts).filter((n) => n.startsWith(CODEX)))}`);
    const data = p.data();
    shellInstall(p);
    const s1 = await start(p, 'wait-shell', { waitMs: 10000 });
    const w = step(s1, 'wait-shell');
    check(S, w.shellActive && w.clean, 'this release runs and leaves nothing of the earlier releases', w.state);
    await toOfficial(S, p, Y, snapY);
    await toOfficial(S, p, X, snapX);
    check(S, !ours(p.config()) && JSON.stringify(p.data()) === JSON.stringify(data), 'config.toml holds no plugin of Codex Plus, and the plans are unchanged', p.config());
    check(S, !fromShell(s1.notes).length, 'this release showed no notification', fromShell(s1.notes));
  }

  const failures = allNotes.flatMap((x) => [...x.notes.filter((n) => /Activating extension .*codex-plus.* failed/i.test(n.message || '')).map((n) => `${x.name} ${x.n}: ${n.message}`),
    ...x.activationFailed.map((l) => `${x.name} ${x.n}: ${l}`)]);
  check('all', !failures.length, 'VS Code reported no activation failure of Codex Plus in any start', failures);
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1));
  console.log(`\n${failed ? `${failed} failed` : 'all passed'}`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
