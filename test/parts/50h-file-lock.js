// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The lock around a file that every window on the machine writes (src/file-lock.js) and the process start times it
 * tells a gone holder by (src/proc-start.js). The managed updates of Codex keep their state under it.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

module.exports = async ({ ok, bad, note, eq, tmp, root }) => {
  const lk = require('../../src/file-lock');
  const ps = require('../../src/proc-start');
  const win = process.platform === 'win32';
  const LOCK_SRC = path.join(root, 'src', 'file-lock.js');
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms) => {
    for (const end = Date.now() + ms; !cond();) { if (Date.now() > end) return false; await pause(5); }
    return true;
  };
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
  const ownerOf = (f) => readJson(path.join(f + '.lock', 'owner.json'));
  const tookOver = (r) => (r.logs || []).filter((l) => /^took over /.test(l));
  /* A process that takes the lock of c.file c.times times, and each time adds one to the count in it, or writes c.text,
     or a JSON of about c.big bytes. c.ready is made before it starts and c.go waited for; inside the lock it writes
     c.inside (the time and owner.json), waits for c.hold, makes c.writing, writes the file, writes c.wrote, waits for
     c.after and makes c.leaving as it leaves the lock. It prints what it did: the count it wrote, the lock's log lines,
     and the name of the error it ended with. */
  const WORKER = `
    const L = require(${JSON.stringify(LOCK_SRC)}), fs = require('fs');
    const c = JSON.parse(process.argv[1]);
    const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    const waitFor = (f) => { while (!fs.existsSync(f)) nap(1); };
    const out = { logs: [], n: null };
    const opts = { log: (l) => out.logs.push(l) };
    if (c.waitMs) opts.waitMs = c.waitMs;
    if (c.ready) fs.writeFileSync(c.ready, '');
    if (c.go) waitFor(c.go);
    try {
      for (let i = 0; i < (c.times || 1); i++) {
        L.withLock(c.file, () => {
          if (c.inside) fs.writeFileSync(c.inside, JSON.stringify({ at: Date.now(), owner: JSON.parse(fs.readFileSync(c.file + '.lock/owner.json', 'utf8')) }));
          if (c.hold) waitFor(c.hold);
          if (c.writing) fs.writeFileSync(c.writing, '');
          if (c.text !== undefined) L.writeLocked(c.file, c.text);
          else if (c.big) L.writeLocked(c.file, JSON.stringify({ i, pad: 'x'.repeat(c.big) }));
          else { out.n = JSON.parse(fs.readFileSync(c.file, 'utf8')).n + 1; L.writeLocked(c.file, JSON.stringify({ n: out.n }) + '\\n'); }
          if (c.wrote) fs.writeFileSync(c.wrote, '');
          if (c.after) waitFor(c.after);
          if (c.leaving) fs.writeFileSync(c.leaving, '');
        }, opts);
      }
    } catch (e) { out.error = e.name; out.message = e.message; }
    out.at = Date.now();
    process.stdout.write(JSON.stringify(out));`;
  const start = (script, c) => {
    const child = cp.spawn(process.execPath, ['-e', script, JSON.stringify(c)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    const done = new Promise((res) => child.on('close', (code, signal) => {
      try { res(JSON.parse(out)); } catch (_) { res({ error: 'no result', message: (err || out).slice(0, 400), code, signal, logs: [] }); }
    }));
    return { child, done };
  };
  const worker = (c) => start(WORKER, c);
  const counter = (name, n) => { const d = tmp(name), f = path.join(d, 'count.json'); fs.writeFileSync(f, JSON.stringify({ n }) + '\n'); return { d, f, at: (x) => path.join(d, x) }; };
  const fakeLock = (f, owner) => {
    fs.mkdirSync(f + '.lock');
    fs.writeFileSync(path.join(f + '.lock', 'owner.json'), JSON.stringify(owner) + '\n');
  };
  const endedPid = async () => {
    const p = cp.spawn(process.execPath, ['-e', '']);
    await new Promise((r) => p.on('close', r));
    return p.pid;
  };
  const dead = await endedPid();

  /* The start time, the form Claude Code's procStart has. */
  const mine = ps.startOf(process.pid);
  if (process.platform === 'linux') {
    const st = fs.readFileSync('/proc/self/stat', 'latin1');
    eq(mine, st.slice(st.lastIndexOf(')') + 2).split(' ')[19], 'on Linux a process\'s start is field 22 of /proc/<pid>/stat, the form of Claude Code\'s procStart');
  } else if (win) eq(mine, null, 'on Windows no process start is read');
  else ((typeof mine === 'string' && mine.length > 0) ? ok : bad)(`this process's start is read: ${JSON.stringify(mine)}`);
  eq([ps.alive(process.pid), ps.alive(process.pid, mine), ps.alive(process.pid, mine === null ? 'another' : mine + '0'),
    ps.alive(dead), ps.alive(dead, mine), ps.startOf(dead), [0, -1, 1.5, NaN, String(process.pid)].map((p) => ps.alive(p))],
  [true, true, win, false, false, null, [false, false, false, false, false]],
  'alive() is true for a running pid, also with its own start, false with another start where starts can be read, and false for an ended pid or one that is not a pid');
  /* tryLock takes the lock without waiting and holds it across awaits until it is released. It is refused while
     another holder has it and taken over from a holder that is gone; where no lock can be made, the work goes on
     with nothing to release. */
  {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-plus-trylock-'));
    try {
      const f = path.join(d, 'agents.json');
      const first = lk.tryLock(f), second = lk.tryLock(f);
      const held = [typeof first, second, fs.existsSync(f + '.lock')];
      await pause(20);
      const still = [lk.tryLock(f), fs.existsSync(f + '.lock')];
      first(); first();
      const freed = !fs.existsSync(f + '.lock');
      const again = lk.tryLock(f);
      const retaken = typeof again === 'function';
      again();
      fs.mkdirSync(f + '.lock');
      fs.writeFileSync(path.join(f + '.lock', 'owner.json'), JSON.stringify({ pid: dead, start: null, token: 'gone', at: Date.now() }) + '\n');
      const logs = [], over = lk.tryLock(f, { log: (l) => logs.push(l) });
      const tookIt = [typeof over, (readJson(path.join(f + '.lock', 'owner.json')) || {}).pid === process.pid, logs.some((l) => /^took over /.test(l))];
      over();
      const nowhere = lk.tryLock(path.join(d, 'missing', 'agents.json'));
      eq([held, still, freed, retaken, tookIt, typeof nowhere, fs.existsSync(path.join(d, 'missing'))],
        [['function', null, true], [null, true], true, true, ['function', true, true], 'function', false],
        'tryLock takes a free lock without waiting and keeps it across awaits until it is released, once; refuses it while held; takes it over from a process that is gone; and where none can be made, lets the work go on');
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  }
  if (process.platform === 'linux') {
    /* `sleep` never collects the child the shell started before becoming it, so that child stays a zombie. */
    const sh = cp.spawn('/bin/sh', ['-c', 'sleep 0.3 & echo $!; exec sleep 5'], { stdio: ['ignore', 'pipe', 'ignore'] });
    let said = '';
    sh.stdout.on('data', (d) => { said += d; });
    await until(() => /\d+\n/.test(said), 5000);
    const z = Number(said.trim());
    const zombie = () => { try { const s = fs.readFileSync(`/proc/${z}/stat`, 'latin1'); return s.slice(s.lastIndexOf(')') + 2)[0] === 'Z'; } catch (_) { return false; } };
    if (!(await until(zombie, 4000))) note('could not make a zombie here to check alive() with');
    else {
      let reached = false;
      try { process.kill(z, 0); reached = true; } catch (_) { /* reported below */ }
      eq([reached, ps.alive(z), ps.alive(z, ps.startOf(z))], [true, false, false], 'a zombie, ended but not collected by its parent yet, counts as gone though a signal still reaches its pid');
    }
    sh.kill('SIGKILL');
  }
  if (!win && fs.existsSync('/bin/ps')) {
    const r = JSON.parse(cp.execFileSync(process.execPath, ['-e', `
      Object.defineProperty(process, 'platform', { value: 'darwin' });
      const cp = require('child_process'), real = cp.execFileSync;
      let calls = 0;
      cp.execFileSync = (...a) => { calls++; return real(...a); };
      const ps = require(${JSON.stringify(path.join(root, 'src', 'proc-start.js'))});
      const n = [];
      const s1 = ps.startOf(process.pid), s2 = ps.startOf(process.pid); n.push(calls);
      const same = ps.alive(process.pid, s1); n.push(calls);
      const other = ps.alive(${process.pid}, 'Thu Jan  1 00:00:00 1970'); n.push(calls);
      const right = ps.startOf(${process.pid}); n.push(calls);
      const gone = ps.alive(${dead}, right); n.push(calls);
      process.stdout.write(JSON.stringify({ same1: s1 === s2, same, other, right, gone, calls: n }));`], { encoding: 'utf8' }));
    const lstart = cp.execFileSync('/bin/ps', ['-o', 'lstart=', '-p', String(process.pid)],
      { encoding: 'utf8', env: Object.assign({}, process.env, { LC_ALL: 'C', TZ: 'UTC' }) }).trim();
    eq([r.same1, r.same, r.other, r.right, r.gone, r.calls], [true, true, false, lstart, false, [1, 1, 3, 3, 3]],
      'on macOS a start is what ps -o lstart= prints in the C locale and UTC, read once per pid: this process\'s own is kept, a start that does not match is read again before it counts, and an ended pid costs no ps');
  } else note('no /bin/ps here to check how a start is read on macOS');
  {
    const r = JSON.parse(cp.execFileSync(process.execPath, ['-e', `
      Object.defineProperty(process, 'platform', { value: 'win32' });
      const ps = require(${JSON.stringify(path.join(root, 'src', 'proc-start.js'))});
      process.stdout.write(JSON.stringify([ps.startOf(process.pid), ps.alive(process.pid, 'anything'), ps.alive(${dead}, 'anything')]));`], { encoding: 'utf8' }));
    eq(r, [null, true, false], 'on Windows no start is read, so a running pid counts as alive whatever start it was recorded with');
  }

  /* In this process: what a holder does. */
  {
    const { d, f } = counter('lock-unit', 0);
    let seen = null;
    const got = lk.withLock(f, () => { seen = ownerOf(f); lk.writeLocked(f, '{"x":1}\n'); return 'value'; });
    eq([got, Object.keys(seen || {}).sort(), seen && seen.pid, seen && seen.start, /^[0-9a-f]{16}$/.test(seen && seen.token),
      !!seen && Math.abs(Date.now() - seen.at) < 5000, readJson(f), fs.readdirSync(d)],
    ['value', ['at', 'pid', 'start', 'token'], process.pid, mine, true, true, { x: 1 }, ['count.json']],
    'withLock returns what fn returns; meanwhile <file>.lock/owner.json names this process, its start, a token of 16 hex digits and the time; after it no lock or temporary file is left');
    let thrown = null;
    try { lk.withLock(f, () => { throw new Error('from fn'); }); } catch (e) { thrown = e.message; }
    eq([thrown, fs.existsSync(f + '.lock')], ['from fn', false], 'an error thrown in fn comes out of withLock, and the lock is released');
    eq(lk.withLock(f, () => lk.withLock(f, () => { lk.writeLocked(f, '{"x":2}\n'); return 'inner'; }), { waitMs: 200 }), 'inner',
      'withLock on a file whose lock this process holds already runs fn under that lock rather than waiting for itself');
    let outside = '';
    try { lk.writeLocked(f, '{"x":9}\n'); } catch (e) { outside = e instanceof lk.LockLost ? 'LockLost' : e.message; }
    eq([/outside withLock/.test(outside), readJson(f), fs.readdirSync(d)], [true, { x: 2 }, ['count.json']], 'writeLocked outside withLock on that file throws and writes nothing');
    let lost = null;
    try {
      lk.withLock(f, () => {
        const of = path.join(f + '.lock', 'owner.json'), o = readJson(of);
        fs.unlinkSync(of);
        fs.writeFileSync(of, JSON.stringify(Object.assign({}, o, { token: 'cd'.repeat(8) })));
        lk.writeLocked(f, '{"x":3}\n');
      });
    } catch (e) { lost = e; }
    eq([lost instanceof lk.LockLost, lost && lost.name, readJson(f), (ownerOf(f) || {}).token, fs.readdirSync(d).filter((n) => n.endsWith('.tmp'))],
      [true, 'LockLost', { x: 2 }, 'cd'.repeat(8), []],
      'once owner.json holds another token, writeLocked throws LockLost without renaming, and the release at the end leaves the other token\'s lock where it is');
    let waited = null, ran = false;
    const t0 = Date.now();
    try { lk.withLock(f, () => { ran = true; }, { waitMs: 150 }); } catch (e) { waited = e; }
    eq([waited instanceof lk.LockTimeout, ran, Date.now() - t0 >= 150, (ownerOf(f) || {}).token], [true, false, true, 'cd'.repeat(8)],
      'a lock whose holder runs with the start it recorded is waited for: after waitMs, LockTimeout, with fn not run and the lock left');
    fs.rmSync(f + '.lock', { recursive: true, force: true });
    fs.mkdirSync(f + '.lock');
    let young = null;
    try { lk.withLock(f, () => {}, { waitMs: 150 }); } catch (e) { young = e.name; }
    const old = Date.now() / 1000 - 2;
    fs.utimesSync(f + '.lock', old, old);
    const logs = [];
    const took = lk.withLock(f, () => 'in', { waitMs: 150, log: (l) => logs.push(l) });
    eq([young, took, logs.filter((l) => /^took over .*: it names no holder/.test(l)).length, fs.readdirSync(d)], ['LockTimeout', 'in', 1, ['count.json']],
      'a lock directory with no owner.json is waited for while it is under a second old, as its holder is writing it, and taken over once older');
    eq(lk.STALE_MS, 30000, 'a lock is taken over from a running holder after 30 s');
  }

  /* Two processes, 1000 additions each. */
  {
    const c = counter('lock-count', 0);
    const ws = ['a', 'b'].map((x) => worker({ file: c.f, times: 1000, ready: c.at(x), go: c.at('go') }));
    await until(() => fs.existsSync(c.at('a')) && fs.existsSync(c.at('b')), 10000);
    fs.writeFileSync(c.at('go'), '');
    const rs = await Promise.all(ws.map((w) => w.done));
    eq([readJson(c.f), rs.map((r) => r.error || ''), rs.map((r) => tookOver(r).length), fs.readdirSync(c.d).sort()],
      [{ n: 2000 }, ['', ''], [0, 0], ['a', 'b', 'count.json', 'go']],
      'two processes each adding one to a count under the lock 1000 times end with 2000, nothing taken over and no lock or temporary file left');
  }

  /* A reader that takes no lock, as the hooks do when they read stewards.json, reading all through 10000 writes made
     under the lock. It reads the file as it is, which on Windows can fail for a moment while a write renames the new
     file over the old one, and through readWhole, which waits for the write to finish. It runs beside the stopped
     holder below. */
  const r9 = (() => {
    const d = tmp('lock-readers'), f = path.join(d, 'table.json');
    fs.writeFileSync(f, JSON.stringify({ i: -1 }));
    const reader = start(`
      const fs = require('fs'), c = JSON.parse(process.argv[1]), L = require(c.lock);
      let reads = 0, partial = 0, sample = '', whole = 0, missed = 0;
      const errors = {};
      fs.writeFileSync(c.ready, '');
      while (!fs.existsSync(c.stop)) {
        if (L.readWhole(c.file)) whole++; else missed++;
        let s;
        try { s = fs.readFileSync(c.file, 'utf8'); } catch (e) { errors[e.code] = (errors[e.code] || 0) + 1; continue; }
        reads++;
        try { JSON.parse(s); } catch (_) { partial++; sample = s.slice(0, 60); }
      }
      process.stdout.write(JSON.stringify({ reads, partial, sample, errors, whole, missed }));`, { file: f, lock: LOCK_SRC, ready: path.join(d, 'ready'), stop: path.join(d, 'stop') });
    return (async () => {
      await until(() => fs.existsSync(path.join(d, 'ready')), 10000);
      const w = await worker({ file: f, times: 10000, big: 500 }).done;
      fs.writeFileSync(path.join(d, 'stop'), '');
      const r = await reader.done;
      return { w, r, last: readJson(f), left: fs.readdirSync(d).sort() };
    })();
  })();

  /* A holder stopped for 5 s. */
  if (win) note('no SIGSTOP on Windows, so a holder stopped inside the lock is not tried');
  else {
    const c = counter('lock-stopped', 10);
    const a = worker({ file: c.f, inside: c.at('in-a'), hold: c.at('hold-a') });
    await until(() => fs.existsSync(c.at('in-a')), 10000);
    a.child.kill('SIGSTOP');
    const b = worker({ file: c.f, inside: c.at('in-b'), ready: c.at('ready-b') });
    await until(() => fs.existsSync(c.at('ready-b')), 10000);
    await pause(5000);
    fs.writeFileSync(c.at('hold-a'), '');
    const goneOn = Date.now();
    a.child.kill('SIGCONT');
    const [ra, rb] = await Promise.all([a.done, b.done]);
    const inB = readJson(c.at('in-b'));
    eq([ra.n, rb.n, rb.logs, !!inB && inB.at >= goneOn, readJson(c.f)], [11, 12, [], true, { n: 12 }],
      'a holder stopped for 5 s inside the lock keeps it: the waiter takes nothing over and goes in only after the holder goes on, and both additions count');
  }

  {
    const { w, r, last, left } = await r9;
    const errors = Object.keys(r.errors || {}).filter((code) => !(win && ['EPERM', 'EACCES', 'EBUSY', 'ENOENT'].includes(code)));
    eq([w.error ? `${w.error}: ${w.message || ''}` : '', r.partial, r.sample, errors, r.reads > 100, last && last.i, left], ['', 0, '', [], true, 9999, ['ready', 'stop', 'table.json']],
      `a reader reading the file without the lock all through 10000 writes under it reads whole JSON every time (${r.reads} reads)`
        + (win ? ', or on Windows fails at a rename' : ''));
    eq([r.missed, r.whole > 100], [0, true], `and through readWhole it reads the table every time, never nothing (${r.whole} reads)`);
    const d = tmp('lock-read-whole'), f = path.join(d, 'table.json');
    const timed = (fn) => { const t0 = Date.now(); const got = fn(); return [got, Date.now() - t0]; };
    const none = timed(() => lk.readWhole(f));
    fs.mkdirSync(f + '.lock');
    const held = timed(() => lk.readWhole(f));
    fs.rmdirSync(f + '.lock');
    const own = timed(() => lk.withLock(f, () => lk.readWhole(f)));
    fs.writeFileSync(f, '{"n": 1');
    const broken = timed(() => lk.readWhole(f));
    eq([none[0], none[1] < 50, held[0], held[1] >= lk.READ_WAIT_MS - 5 && held[1] < 2000, own[0], own[1] < 50, broken[0], broken[1] < 50],
      [null, true, null, true, null, true, null, true],
      'readWhole gives nothing at once for a file that is not there and not locked, waits READ_WAIT_MS while another holds the lock, '
        + 'does not wait inside the lock it holds itself, and reads a broken file with no lock as nothing');
  }

  /* A holder killed inside the lock. */
  if (win) note('a holder killed inside the lock is not tried on Windows either');
  else {
    const c = counter('lock-killed', 10);
    const a = worker({ file: c.f, inside: c.at('in-a'), hold: c.at('never') });
    await until(() => fs.existsSync(c.at('in-a')), 10000);
    const b = worker({ file: c.f, inside: c.at('in-b'), ready: c.at('ready-b') });
    await until(() => fs.existsSync(c.at('ready-b')), 10000);
    const killedAt = Date.now();
    a.child.kill('SIGKILL');
    const [, rb] = await Promise.all([a.done, b.done]);
    const inB = readJson(c.at('in-b')) || { at: 0 };
    eq([rb.n, rb.error || '', tookOver(rb).length, /is no longer running/.test(tookOver(rb).join(' ')), inB.at >= killedAt, inB.at - killedAt < 1000, readJson(c.f)],
      [11, '', 1, true, true, true, { n: 11 }],
      `a holder killed inside the lock is found gone and taken over from within a second (${inB.at - killedAt} ms), and the count it never changed is kept`);
  }

  /* The holder's pid runs, but with another start. */
  if (mine === null) note('no process start times here, so a pid reused by a later process cannot be told apart from the process that had it first');
  else {
    const c = counter('lock-reused', 10);
    fakeLock(c.f, { pid: process.pid, start: mine + '0', token: 'ef'.repeat(8), at: Date.now() });
    const r = await worker({ file: c.f }).done;
    eq([r.n, tookOver(r).length, /is no longer running/.test(tookOver(r).join(' ')), fs.existsSync(c.f + '.lock')], [11, 1, true, false],
      'a lock whose pid runs now with another start, given to a later process, is taken over as from a holder that ended');
  }

  /* Two waiters go for one dead lock at once. On Windows both may move it aside and each say it took it over
     (src/file-lock.js), once each; the additions must still both count. */
  if (ps.alive(dead)) note(`process ${dead} ran again before the race for a dead lock could use its pid`);
  else {
    const c = counter('lock-race', 0);
    const ROUNDS = 5;
    let fine = 0;
    const left = [], off = [];
    for (let k = 0; k < ROUNDS; k++) {
      fakeLock(c.f, { pid: dead, start: '1', token: require('crypto').randomBytes(8).toString('hex'), at: Date.now() });
      const ws = [0, 1].map((i) => worker({ file: c.f, ready: c.at(`ready-${k}-${i}`), go: c.at(`go-${k}`) }));
      await until(() => [0, 1].every((i) => fs.existsSync(c.at(`ready-${k}-${i}`))), 10000);
      fs.writeFileSync(c.at(`go-${k}`), '');
      const rs = await Promise.all(ws.map((w) => w.done));
      const took = rs.map((r) => tookOver(r));
      const n = took[0].length + took[1].length;
      if (rs.every((r) => !r.error) && (n === 1 || (win && n === 2))
          && took.every((t) => t.length <= 1)) fine++;
      else off.push({ k, logs: rs.map((r) => (r.logs || []).map((l) => l.replace(c.d, '<d>'))), errors: rs.map((r) => r.error || '') });
      left.push(...fs.readdirSync(c.d).filter((n) => n.includes('.lock')));
    }
    eq([fine, readJson(c.f), left], [ROUNDS, { n: 2 * ROUNDS }, []],
      `two waiters let go at once at a dead lock: in each of ${ROUNDS} rounds exactly one takes it over and the other waits for it`
        + (win ? ' (on Windows both may remove it, once each)' : '')
        + ', both additions count, and nothing moved aside is left'
        + (off.length ? `; the rounds that were not: ${JSON.stringify(off)}` : ''));
  }

  /* A waiter that thinks it can take a lock over moves it aside to check it, and puts it back when it was not the lock it
     saw. A holder that writes or releases in that moment waits for its lock to come back. Here the test moves the
     lock aside, as such a waiter would, lets the holder go on, and puts the lock back once the holder has come to its
     write or its release, so that it finds the lock away. */
  {
    const move = async (from, to) => {
      for (let i = 0; ; i++) {
        try { fs.renameSync(from, to); return; } catch (e) { if (!win || i >= 100) throw e; await pause(20); }
      }
    };
    const aside = async (c, signal, release, going) => {
      const dir = c.f + '.lock', away = dir + '.stale-' + 'ab'.repeat(8);
      await until(() => fs.existsSync(signal), 10000);
      await move(dir, away);
      fs.writeFileSync(release, '');
      await until(() => fs.existsSync(going), 10000);
      await move(away, dir);
    };
    const leftOf = (c) => fs.readdirSync(c.d).filter((n) => n.includes('.lock'));
    const cw = counter('lock-aside-write', 10);
    const w = worker({ file: cw.f, inside: cw.at('in'), hold: cw.at('hold'), writing: cw.at('writing') });
    await aside(cw, cw.at('in'), cw.at('hold'), cw.at('writing'));
    const rw = await w.done;
    eq([rw.error || '', rw.n, readJson(cw.f), leftOf(cw)], ['', 11, { n: 11 }, []],
      'a holder that writes while a waiter has its lock moved aside waits for the lock to come back and writes, and its release then removes the lock');
    const cr = counter('lock-aside-release', 10);
    const r = worker({ file: cr.f, wrote: cr.at('wrote'), after: cr.at('after'), leaving: cr.at('leaving') });
    await aside(cr, cr.at('wrote'), cr.at('after'), cr.at('leaving'));
    const rr = await r.done;
    eq([rr.error || '', readJson(cr.f), leftOf(cr)], ['', { n: 11 }, []],
      'a holder that releases while a waiter has its lock moved aside waits for the lock to come back and removes it, so it is not left to a holder that is done');
  }

  /* A holder taken over for its age wakes up, tries to write, and releases. */
  {
    const c = counter('lock-aged', 10);
    const a = worker({ file: c.f, inside: c.at('in-a'), hold: c.at('hold-a'), text: '{"by":"a"}\n' });
    await until(() => fs.existsSync(c.at('in-a')), 10000);
    const of = path.join(c.f + '.lock', 'owner.json');
    const o = readJson(of);
    /* As a waiter sees it, the holder has had the lock for longer than STALE_MS. */
    fs.writeFileSync(of, JSON.stringify(Object.assign({}, o, { at: Date.now() - lk.STALE_MS - 2000 })));
    const b = worker({ file: c.f, inside: c.at('in-b'), wrote: c.at('wrote-b'), after: c.at('after-b'), text: '{"by":"b"}\n' });
    await until(() => fs.existsSync(c.at('wrote-b')), 10000);
    fs.writeFileSync(c.at('hold-a'), '');
    const ra = await a.done;
    const inB = readJson(c.at('in-b')) || {};
    eq([ra.error, readJson(c.f)], ['LockLost', { by: 'b' }],
      'a holder that held the lock past STALE_MS and was taken over finds out when it writes: LockLost, and the file keeps what the new holder wrote');
    eq((ownerOf(c.f) || {}).token, (inB.owner || {}).token, 'and its release, with a token no longer the one in owner.json, leaves the new holder\'s lock in place');
    fs.writeFileSync(c.at('after-b'), '');
    const rb = await b.done;
    eq([rb.error || '', tookOver(rb).length, /has held it for 3\d s/.test(tookOver(rb).join(' ')), readJson(c.f), fs.existsSync(c.f + '.lock')],
      ['', 1, true, { by: 'b' }, false], 'the new holder took it over for its age, and its own release removes the lock');
  }
};
