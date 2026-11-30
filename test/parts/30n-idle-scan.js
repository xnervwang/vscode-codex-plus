// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks how often /proc is read for work left running while no window is focused. The windows share one scan
 * (src/left-running.js scan): a focused window takes a shared scan up to SHARE_MS old, a window that is not focused one
 * up to IDLE_SHARE_MS old once a scan has read /proc and no conversation has written for QUIET_MS, and a window that
 * comes back to the front asks again at once (src/codex-source.js pollLeft).
 *
 * The /proc is made up for the test and the times are passed in. A request counts as a scan when it lists the made-up
 * /proc directory, so the test does not wait.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');

const ID = (n) => `01a1f0f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
/* What a window's poll comes to between two requests: LEFT_EVERY_MS rounded up to the 3-second poll. */
const STEP = 12000;

module.exports = async ({ ok, bad, eq, tmp }) => {
  const section = async (what, fn) => {
    try { await fn(); } catch (e) { bad(`${what}: ${(e && e.message) || e}`); }
  };
  const left = require('../../src/left-running');
  const procDir = tmp('proc');
  const put = (pid, { comm, ppid = 1, argv, env = {} }) => {
    const d = path.join(procDir, String(pid));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'stat'), `${pid} (${comm}) S ${ppid} ${Array(17).fill(0).join(' ')} 100 0 0\n`);
    fs.writeFileSync(path.join(d, 'cmdline'), (argv || [comm]).join('\0') + '\0');
    fs.writeFileSync(path.join(d, 'environ'), Object.entries({ HOME: '/h', ...env }).map(([k, v]) => `${k}=${v}`).join('\0') + '\0');
  };
  /* A detached shell of conversation `n`, which every scan lists under that conversation. */
  const detached = (n) => put(1000 + n, { comm: 'bash', argv: ['bash', '-c', `job ${n}`], env: { CODEX_THREAD_ID: ID(n) } });
  put(10, { comm: 'codex', argv: ['/x/codex', 'app-server'] });
  detached(1);
  const sessionsDir = tmp('claude-sessions');
  const T0 = 1e12;
  const newShare = (name) => path.join(tmp(name), left.SHARE_DIR);
  /* One window's request: what it got, and whether it read /proc for it. */
  const ask = (share, now, shareMs) => {
    const saved = fs.readdirSync;
    let read = false;
    fs.readdirSync = function (dir, ...rest) { if (dir === procDir) read = true; return saved.call(this, dir, ...rest); };
    try { return { got: left.scan({ proc: procDir, sessionsDir, share, now, shareMs }), read }; } finally { fs.readdirSync = saved; }
  };
  const scansOf = (share, shareMs, steps) => {
    const out = [];
    for (let k = 0; k < steps; k++) if (ask(share, T0 + k * STEP, shareMs).read) out.push(k * STEP / 1000);
    return out;
  };

  await section('one window', async () => {
    eq(scansOf(newShare('focused'), left.SHARE_MS, 11), [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120],
      'a focused window asking every 12 seconds reads /proc each time, as its own scan from 12 seconds before is too old to use');
    eq(scansOf(newShare('idle'), left.IDLE_SHARE_MS, 11), [0, 60, 120],
      'while it is not focused it uses its own scan until that is a minute old, so /proc is read once a minute');
  });

  await section('a focused window and one that is not', async () => {
    const share = newShare('two');
    const focused = [], idle = [], seen = [];
    for (let k = 0; k < 10; k++) {
      detached(10 + k);
      if (ask(share, T0 + k * STEP, left.SHARE_MS).read) focused.push(k);
      const r = ask(share, T0 + k * STEP + 5000, left.IDLE_SHARE_MS);
      if (r.read) idle.push(k);
      seen.push(!!r.got.threads[ID(10 + k)]);
    }
    eq([focused.length, idle], [10, []], 'while one window is focused it scans at its rate and the other one never does');
    eq(seen.every(Boolean), true, 'and the other one gets each of those scans, made 5 seconds before it asks');
  });

  await section('a focused window that has gone', async () => {
    const share = newShare('gone');
    const at = (s) => T0 + s * 1000;
    const focused = [0, 12, 24].filter((s) => ask(share, at(s), left.SHARE_MS).read);
    /* The focused window is closed or killed here. */
    const idle = [30, 42, 54, 66, 78, 90, 102].filter((s) => ask(share, at(s), left.IDLE_SHARE_MS).read);
    eq([focused, idle], [[0, 12, 24], [90]],
      'once the focused window is gone, the one left reads /proc only when the last shared scan is a minute old');
    eq(fs.readdirSync(share), [left.SHARE_FILE], 'no window writes down whether it is focused, so a window that has gone leaves no such record');
  });

  await section('the worker', async () => {
    const files = require('../../src/codex-files');
    const { ops } = require('../../src/codex-worker');
    const share = newShare('worker');
    fs.mkdirSync(share);
    const old = { format: left.SHARE_FORMAT, at: Date.now() - 30000, proc: procDir, sessions: path.resolve(sessionsDir), codex: path.resolve(files.codexHome()),
      available: true, threads: { [ID(99)]: ['detached'] }, bg: [], detached: [], running: [], holders: [], checked: {}, foreign: [] };
    const run = (extra) => {
      fs.writeFileSync(path.join(share, left.SHARE_FILE), JSON.stringify(old));
      return !!ops.leftRunning({ home: files.codexHome(), proc: procDir, sessionsDir, share, ...extra }).threads[ID(99)];
    };
    eq([run({ shareMs: left.IDLE_SHARE_MS }), run({})], [true, false],
      'the worker passes on how old a shared scan may be: one 30 seconds old is used by a window that is not focused, and not by default');
  });

  /* A source whose window is not focused, with a reader that lists `threads`, records how old a shared scan each request
     accepts and answers with `answer`. */
  const sourceWith = ({ leftEveryMs, answer = { available: true, threads: {} }, threads = [] }) => {
    const { vscode } = fake.create();
    fake.install(vscode);
    const windowState = new vscode.EventEmitter();
    vscode.window.state = { focused: false };
    vscode.window.onDidChangeWindowState = windowState.event;
    const { createCodexSource } = require('../../src/codex-source');
    const t = { asked: [], hold: null, windowState,
      focus: (focused) => { vscode.window.state = { focused }; windowState.fire({ focused }); } };
    const reader = { request: (op, args) => {
      if (op !== 'leftRunning') return Promise.resolve(null);
      t.asked.push(args.shareMs);
      return t.hold ? t.hold.promise : Promise.resolve(answer);
    }, refresh: () => Promise.resolve(false), threads: () => threads, thread: () => null, state: () => null, hasPlan: () => false, busy: null };
    t.source = createCodexSource(vscode, { reader, scanLeft: () => true, leftEveryMs, procDir, claudeSessions: sessionsDir });
    return t;
  };

  await section('the rate the source asks for', async () => {
    const wrote = (ago) => [{ id: ID(1), kind: 'user', parent: '', updatedMs: Date.now() - ago }];
    for (const [answer, threads, want, why] of [
      [{ available: true, threads: {} }, wrote(left.QUIET_MS + 60000), left.IDLE_SHARE_MS,
        'once a scan has read /proc, a window that is not focused asks for one that may be up to IDLE_SHARE_MS old'],
      [{ available: false, threads: {} }, [], left.SHARE_MS, 'where /proc cannot be read, as on macOS and Windows, it keeps asking for one at most SHARE_MS old'],
      [{ available: true, threads: {} }, wrote(0), left.SHARE_MS,
        'while a conversation has written in the last QUIET_MS, it keeps asking for one at most SHARE_MS old, so that a detached command its turn starts is seen running'],
    ]) {
      const t = sourceWith({ leftEveryMs: 0, answer, threads });
      try {
        await t.source._leftDone();
        await t.source._poll();
        await t.source._leftDone();
        eq([t.asked[0], t.asked[t.asked.length - 1]], [left.SHARE_MS, want], `before its first scan a window asks for one at most SHARE_MS old; ${why}`);
      } finally { t.source.dispose(); }
    }
  });

  await section('a window coming back to the front', async () => {
    const t = sourceWith({ leftEveryMs: 3600e3 });
    try {
      await t.source._leftDone();
      await t.source._poll();
      eq(t.asked.length, 1, 'a window asks no sooner than leftEveryMs');
      t.focus(true);
      eq(t.asked, [left.SHARE_MS, left.SHARE_MS], 'coming back to the front, it asks again at once, for one at most SHARE_MS old');
      await t.source._leftDone();
      t.windowState.fire({ focused: true });
      t.focus(false);
      eq(t.asked.length, 2, 'a change of the window state that leaves it focused, and losing the focus, ask nothing');
      let release;
      t.hold = { promise: new Promise((r) => { release = r; }) };
      t.focus(true);
      t.focus(false);
      t.focus(true);
      eq(t.asked.length, 3, 'coming back while a scan is under way does not ask a second time at once');
      t.hold = null;
      release({ available: true, threads: {} });
      await t.source._leftDone();
      await t.source._poll();
      eq(t.asked, [left.SHARE_MS, left.SHARE_MS, left.SHARE_MS, left.SHARE_MS], 'but the next poll asks, without waiting for leftEveryMs');
    } finally { t.source.dispose(); }
  });
  ok('how often /proc is read while no window is focused is checked');
};
