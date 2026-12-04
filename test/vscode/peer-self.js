// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Usage: node test/vscode/peer-self.js <Codex Plus .vsix> <Agent Plus .vsix> [--out <dir>] [--vscode <executable>]
 *
 * Checks peer-harness.js without the other extensions of the joint window test: Codex, Agent Plus and the .vsix go into a
 * profile of their own in the newest stable VS Code (unless --vscode names one), as run.js installs them, and the test
 * stage runs as a child, offline the way run.js's is. The window starts as the joint runner starts it: no CODEX_HOME,
 * Codex patched by the module's start(), and no reload. Two Codex conversations are opened; the first messages the
 * second, whose page must draw the message from another conversation; the second is given Codex's Full access, and a
 * second message must be held, whole, in its message box while the first keeps the default permissions; given the
 * default permissions again, it takes a third message as input; and with the first given Full access, a fourth still
 * goes in as input of the second. Each conversation's rollout must record the permissions its turns ran with.
 * Screenshots and VS Code's logs go to --out, the module's own log to <out>/peers/codex.
 *
 * Needs @vscode/test-electron and playwright-core, and on Linux a display (xvfb-run).
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const run = require('./run');
const { rolloutState } = require('../../src/codex-files');
const line = require('../../src/message-line');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return ''; const v = args[i + 1] || ''; args.splice(i, 2); return v; };
const STAGE = flag('--stage');
const OUT = flag('--out');
const VSCODE = flag('--vscode');
const USAGE = 'usage: node test/vscode/peer-self.js <Codex Plus .vsix> <Agent Plus .vsix> [--out <dir>] [--vscode <exe>]';

async function fetchStage() {
  const vsix = path.resolve(args[0] || ''), core = path.resolve(args[1] || '');
  if (!args[0] || !fs.existsSync(vsix) || !args[1] || !fs.existsSync(core)) throw new Error(USAGE);
  const te = require('@vscode/test-electron');
  const harness = require('./peer-harness');
  /* Short, since Codex listens on a Unix socket under the Codex home. */
  const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'cxp-'));
  const out = path.resolve(OUT || path.join(root, 'out'));
  const p = run.profileOf(root);
  for (const d of [p.exts, p.user, p.folder, p.control, p.home, out]) fs.mkdirSync(d, { recursive: true });
  for (const k of ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME']) {
    const d = run.cleanEnv(root)[k];
    if (d && d.startsWith(p.home)) fs.mkdirSync(d, { recursive: true });
  }
  console.log(`temporary root ${root}; results in ${out}`);
  const exe = VSCODE ? path.resolve(VSCODE) : await te.downloadAndUnzipVSCode({ version: 'stable', cachePath: path.join(root, 'vscode') });
  const code = run.cli(te, exe);
  const env = run.cleanEnv(root);
  const profile = [`--extensions-dir=${p.exts}`, `--user-data-dir=${p.user}`];
  /* Agent Plus first, as the joint runner installs it before the modules' extensions. */
  for (const ext of [core, ...harness.extensions({ codexPlusVsix: vsix })]) {
    const r = code(['--install-extension', ext, ...profile], env);
    console.log(r.out.split('\n').filter((l) => !/DeprecationWarning|trace-deprecation/.test(l)).join('\n'));
    if (r.status !== 0) throw new Error(`installing ${ext} failed (${r.status})`);
  }
  console.log('installed:\n' + code(['--list-extensions', '--show-versions', ...profile], env).out);

  const argv = [process.execPath, __filename, '--stage', 'test', '--root', root, '--exe', exe, '--out', out];
  const off = run.offlineWrapper(argv);
  let prog = process.execPath, rest = argv.slice(1);
  if (off.prog) { prog = off.prog; rest = off.args; } else console.log(`note  the test stage runs with the network on, behind a proxy that does not exist only: ${off.why}`);
  /* Without CODEX_HOME, as the joint runner is run, so that the window's Codex takes <HOME>/.codex. */
  const childEnv = { ...process.env };
  delete childEnv.CODEX_HOME;
  const child = cp.spawnSync(prog, rest, { stdio: 'inherit', env: childEnv });
  process.exitCode = child.status === 0 ? 0 : 1;
}

async function testStage() {
  const root = flag('--root'), exe = flag('--exe'), out = OUT;
  const p = run.profileOf(root);
  const playwright = require('playwright-core');
  const win = require('./lib/window');
  const harness = require('./peer-harness');
  const { until } = win;
  let failed = 0, passed = 0;
  const check = (cond, what, detail) => {
    if (cond) { passed++; console.log(`  ok    ${what}`); return true; }
    failed++;
    console.log(`  FAIL  ${what}${detail === undefined ? '' : `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
    return false;
  };
  const shots = path.join(out, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  let shotNo = 0, w = null;
  const shot = (name) => (w ? w.page.screenshot({ path: path.join(shots, `${String(++shotNo).padStart(2, '0')}-${name}.png`) }).catch(() => {}) : null);

  /* As the joint runner does: a folder of the module's own under --out, and VS Code started with no CODEX_HOME, so
     Codex takes <HOME>/.codex; the window is not reloaded. */
  const handle = await harness.start({ home: p.home, folder: p.folder, out: path.join(out, 'peers', 'codex') });
  const env = run.cleanEnv(root, run.PROXY_ENV);
  delete env.CODEX_HOME;
  fs.mkdirSync(path.join(p.user, 'User'), { recursive: true });
  fs.writeFileSync(path.join(p.user, 'User', 'settings.json'), JSON.stringify({ ...run.WINDOW_SETTINGS, ...harness.settings(handle) }, null, 2));
  try {
    check(handle.patched.done, 'start: Codex Plus\'s patch is applied to the installed Codex before the window opens', handle.patched.said);
    w = await win.open({ exe, profile: p, env, playwright, log: path.join(out, 'vscode-window.log') });
    const { page } = w;
    check(!!await until(() => w.call("return vscode.extensions.getExtension('xnervwang.codex-plus').isActive;").catch(() => false), 60000, 1000),
      'Codex Plus is active');

    const step = async (name, fn) => {
      console.log(`\n── ${name}`);
      try { await fn(); } catch (e) { check(false, `${name}: ran to its end`, String((e && e.stack) || e).split('\n').slice(0, 12).join(' | ')); }
      await shot(name.replace(/[^\w.-]+/g, '-').slice(0, 60));
    };
    let a = '', b = '';
    const A = 'Peer one: collect the nightly export figures', B = 'Peer two: wait for the export figures';
    await step('open', async () => {
      a = await harness.open(page, handle, A);
      check(/^codex:[0-9a-f-]{36}$/.test(a), 'open: the first conversation resolves to codex:<thread id>', a);
      b = await harness.open(page, handle, B);
      check(/^codex:[0-9a-f-]{36}$/.test(b) && b !== a, 'open: the second conversation resolves to a key of its own', b);
    });
    const first = 'The nightly export finished; the figures are in.';
    await step('send in the default mode', async () => {
      const r = await harness.send(page, handle, a, b, first);
      check(r.outcome === 'submitted' && r.via === 'generic', 'send: Agent Plus answers on its own channel that the second conversation has the message', r);
      const got = await harness.lastReceived(page, handle, b);
      check(!!got && got.kind === 'peer' && got.text === first && got.label.startsWith('Message from ') && /^rgba?\(/.test(got.barColor),
        'lastReceived: the second conversation\'s page draws it as a message from another conversation, with its label and bar', got);
    });
    const second = 'One more thing: the archive job can start now.';
    await step('send with Full access', async () => {
      await harness.setInbound(handle, b, { mode: 'bypass' });
      check(true, 'setInbound: the second conversation\'s newest turn ran with Full access');
      const r = await harness.send(page, handle, a, b, second);
      check(r.outcome === 'drafted', 'send: Agent Plus answers that the message waits in the second conversation\'s message box', r);
      const box = await harness.draft(page, handle, b);
      const whole = line.compose({ title: A, sourceId: 'codex', sessionId: a.slice('codex:'.length), text: second });
      check(box === whole, 'draft: the second conversation\'s message box holds the whole message, the line naming the sender and the text', { box, whole });
      const st = rolloutState(handle.convs.get(a).file);
      check(st.fullAccess === false, 'setInbound: the first conversation\'s turn that sent it ran without Full access', st);
    });
    const third = 'The archive job is done as well.';
    await step('send in the default mode again', async () => {
      await harness.setInbound(handle, b, { mode: 'default' });
      check(true, 'setInbound: the second conversation\'s newest turn ran without Full access');
      const rollout = fs.readFileSync(handle.convs.get(b).file, 'utf8');
      check(!rollout.includes(JSON.stringify(second).slice(1, -1)) && !(await harness.draft(page, handle, b)),
        'setInbound: the turn it ran did not send the message held in the box, and the box is empty');
      const r = await harness.send(page, handle, a, b, third);
      check(r.outcome === 'submitted', 'send: Agent Plus answers that the second conversation has the message', r);
      const got = await harness.lastReceived(page, handle, b);
      check(!!got && got.text === third, 'lastReceived: the second conversation\'s page draws that message', got);
    });
    const fourth = 'Both jobs are done; nothing is left to wait for.';
    await step('send from a conversation with Full access', async () => {
      await harness.setInbound(handle, a, { mode: 'bypass' });
      check(true, 'setInbound: the first conversation\'s newest turn ran with Full access');
      const r = await harness.send(page, handle, a, b, fourth);
      check(r.outcome === 'submitted', 'send: Agent Plus answers that the second conversation, with the default permissions, has the message', r);
      const fileB = handle.convs.get(b).file;
      const st = await until(() => { const s = rolloutState(fileB); return !s.working && fs.readFileSync(fileB, 'utf8').includes(JSON.stringify(fourth).slice(1, -1)) && s; }, 60000, 500);
      check(!!st && st.fullAccess === false, 'setInbound: the turn the message started in the second conversation ran without Full access', st);
      const sa = rolloutState(handle.convs.get(a).file);
      check(sa.fullAccess === true, 'setInbound: and the first conversation\'s turn that sent it ran with Full access', sa);
      const got = await harness.lastReceived(page, handle, b);
      check(!!got && got.text === fourth, 'lastReceived: the second conversation\'s page draws that message', got);
    });
  } catch (e) {
    check(false, 'the window stage ran to its end', String((e && e.stack) || e));
  } finally {
    if (w) await w.close();
    await harness.stop(handle);
  }
  run.keepLogs(p.user, path.join(out, 'logs'));
  console.log(`\npeer harness: ${passed} passed, ${failed} failed; screenshots in ${shots}`);
  process.exitCode = failed ? 1 : 0;
}

(async () => (STAGE === 'test' ? testStage() : fetchStage()))().catch((e) => { console.error((e && e.stack) || e); process.exitCode = 1; });
