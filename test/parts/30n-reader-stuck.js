// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The reader giving up on a worker thread stuck in a read and starting another (src/codex-reader.js), against
 * test/fixtures/stuck-reader.js: a thread blocked opening a FIFO, which worker.terminate() cannot end, stands in for one
 * blocked reading /proc/<pid>/environ of a process stuck in the kernel.
 *
 * The reader's timeouts never fire by themselves here. While this part runs, setTimeout keeps the timers of the length
 * the reader is given and the part fires them when it chooses; every other timer is a real one. A thread counts as
 * blocked only once /proc shows it inside openat. Waits on a real event are bounded and fail the check when they run
 * out, so nothing here depends on how fast a thread starts or a message arrives.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

/* openat's number, which /proc/<pid>/task/<tid>/syscall starts with while a thread is inside it. */
const OPENAT = { x64: 257, arm64: 56 }[process.arch];
/* The reader's timeout in this part. No other timer here is set to this length, which is how setTimeout below picks
   out the reader's. */
const T = 4321000;
const WAIT_MS = 10000;

module.exports = async ({ eq, note, tmp, root }) => {
  if (process.platform !== 'linux' || !OPENAT || !fs.existsSync('/proc/self/task')) {
    note('a stuck reader thread is replaced: needs Linux FIFOs and /proc/<pid>/task/<tid>/syscall');
    return;
  }
  const { CodexReader, STRIKES, REPLACE_MAX } = require('../../src/codex-reader');
  const fixture = path.join(root, 'test', 'fixtures', 'stuck-reader.js');
  const dir = tmp('reader-stuck');
  const fifos = [], readers = [];
  const pause = new Int32Array(new SharedArrayBuffer(4));

  const realSet = global.setTimeout, realClear = global.clearTimeout;
  const timers = [];
  global.setTimeout = (fn, ms, ...rest) => {
    if (ms !== T) return realSet(fn, ms, ...rest);
    const t = { fn, cleared: false, unref() { return t; }, ref() { return t; } };
    timers.push(t);
    return t;
  };
  global.clearTimeout = (t) => { if (t && timers.includes(t)) t.cleared = true; else realClear(t); };

  /* Sends a request and returns a handle: its outcome can be read without awaiting it, and expire() fires its
     timeout. */
  const ask = (reader, op, args) => {
    const n = timers.length;
    const r = { done: false, value: undefined, error: '' };
    r.promise = reader.request(op, args).then((v) => { r.done = true; r.value = v; return r; },
      (e) => { r.done = true; r.error = (e && e.message) || String(e); return r; });
    r.timer = timers[n] || null;
    r.expire = () => { if (r.timer && !r.timer.cleared) r.timer.fn(); };
    return r;
  };
  const within = (r) => new Promise((resolve) => {
    const t = realSet(() => resolve({ done: false, value: undefined, error: `no answer within ${WAIT_MS / 1000} s` }), WAIT_MS);
    r.promise.then((x) => { realClear(t); resolve(x); });
  });
  const make = () => {
    const logs = [];
    const reader = new CodexReader({ workerFile: fixture, timeoutMs: T, log: (m) => logs.push(m) });
    readers.push(reader);
    return { reader, logs };
  };
  const newFifo = () => { const f = path.join(dir, `f${fifos.length}`); cp.execFileSync('mkfifo', [f]); fifos.push(f); return f; };
  const flags = () => new Int32Array(new SharedArrayBuffer(8));
  /* Whether the thread that took a `stuck` request reached its open and /proc shows it inside openat. */
  const blocked = (sab) => {
    const until = Date.now() + WAIT_MS;
    while (Atomics.load(sab, 0) === 0 && Date.now() < until) Atomics.wait(sab, 0, 0, 50);
    const tid = Atomics.load(sab, 0);
    if (tid <= 0) return false;
    while (Date.now() < until) {
      let nr = '';
      try { nr = fs.readFileSync(`/proc/self/task/${tid}/syscall`, 'utf8').split(' ')[0]; } catch (_) { return false; }
      if (Number(nr) === OPENAT) return true;
      Atomics.wait(pause, 0, 0, 5);
    }
    return false;
  };
  /* Lets a thread blocked opening `fifo` go on; false when nothing has it open. */
  const release = (fifo) => {
    try { fs.closeSync(fs.openSync(fifo, fs.constants.O_WRONLY | fs.constants.O_NONBLOCK)); return true; } catch (_) { return false; }
  };
  /* True once the threads given `sab` have posted `n` answers between them; false if WAIT_MS runs out first. */
  const posted = (sab, n) => {
    const until = Date.now() + WAIT_MS;
    while (Atomics.load(sab, 1) < n && Date.now() < until) Atomics.wait(sab, 1, Atomics.load(sab, 1), 50);
    return Atomics.load(sab, 1) >= n;
  };
  const timedOut = (op) => `${op} took over ${T / 1000} seconds`;

  try {
    {
      const { reader, logs } = make();
      const first = await within(ask(reader, 'who'));
      const fifo = newFifo(), sab = flags();
      const stuck = ask(reader, 'stuckA', { fifo, sab });
      const behind = ask(reader, 'who');
      const inKernel = blocked(sab);
      const old = reader.worker;
      stuck.expire();
      const keptAfterOne = reader.worker === old;
      behind.expire();
      const next = await within(ask(reader, 'who'));
      eq([inKernel, keptAfterOne, stuck.error, behind.error, typeof next.value === 'number' && next.value !== first.value,
        logs.some((l) => l.includes('taken to be stuck in stuckA'))],
      [true, true, timedOut('stuckA'), timedOut('who'), true, true],
      `one timeout keeps the thread; ${STRIKES} in a row replace it, and the new thread answers the next request`);
    }
    {
      const { reader } = make();
      const old = reader.worker;
      const first = await within(ask(reader, 'who'));
      const early = ask(reader, 'who');
      early.expire();
      /* The thread answers in order, so `early`'s late answer has been read by the time this one comes. */
      const between = await within(ask(reader, 'who'));
      const late = ask(reader, 'who');
      late.expire();
      const after = await within(ask(reader, 'who'));
      eq([early.error, late.error, [between.value, after.value].every((v) => v === first.value), reader.worker === old],
        [timedOut('who'), timedOut('who'), true, true],
        'an answer between two timeouts, even a late one, shows the thread is not stuck, and it is kept');
    }
    {
      const { reader } = make();
      const first = await within(ask(reader, 'who'));
      const fifo = newFifo(), sab = flags();
      const a = ask(reader, 'stuckL', { fifo, sab }), b = ask(reader, 'who', { sab }), c = ask(reader, 'who', { sab });
      const inKernel = blocked(sab);
      const freed = release(fifo);
      /* All three answers are on their way and none has been read: this thread has not yielded since. */
      const allPosted = posted(sab, 3);
      a.expire();
      b.expire();
      const got = await within(c);
      eq([inKernel, freed, allPosted, a.error, b.error, typeof got.value === 'number' && got.value !== first.value],
        [true, true, true, timedOut('stuckL'), timedOut('who'), true],
        'answers from a thread given up on are dropped: a request still waiting on it is sent again and answered by the new thread');
    }
    {
      const { reader, logs } = make();
      const first = await within(ask(reader, 'who'));
      const fifo = newFifo(), sab = flags();
      const a = ask(reader, 'stuckH', { fifo, sab }), b = ask(reader, 'who');
      const inKernel = blocked(sab);
      a.expire();
      b.expire();
      /* No FIFO: whichever thread takes these answers at once. */
      const held = ask(reader, 'stuckH');
      const expired = ask(reader, 'stuckH');
      expired.expire();
      const x = ask(reader, 'who');
      x.expire();
      /* Had `held` been sent, the new thread would have answered it before this. */
      const y = await within(ask(reader, 'who'));
      const heldWhileStuck = !held.done;
      const freed = release(fifo);
      const got = await within(held);
      eq([inKernel, heldWhileStuck, expired.error, typeof y.value === 'number' && y.value !== first.value, freed, got.value === y.value,
        logs.some((l) => l.includes('stuck in stuckH has ended'))],
      [true, true, 'stuckH was not sent: an earlier reader thread is still stuck in the same operation', true, true, true, true],
      'requests for the operation the old thread is stuck in are held back until it ends, without counting against the new thread, and then go to the new one');
    }
    {
      const { reader, logs } = make();
      const ids = [(await within(ask(reader, 'who'))).value];
      let allBlocked = true, kept = false, waiting = null;
      for (let k = 1; k <= REPLACE_MAX + 1; k++) {
        const fifo = newFifo(), sab = flags();
        const a = ask(reader, `stuck${k}`, { fifo, sab }), b = ask(reader, 'who');
        allBlocked = blocked(sab) && allBlocked;
        const before = reader.worker;
        a.expire();
        b.expire();
        if (k <= REPLACE_MAX) { ids.push((await within(ask(reader, 'who'))).value); continue; }
        kept = reader.worker === before;
        waiting = ask(reader, 'who');
        ask(reader, 'who').expire();
      }
      const said = logs.filter((l) => l.includes('have been started already')).length;
      for (const f of fifos) release(f);
      const late = waiting ? await within(waiting) : { value: undefined };
      eq([allBlocked, new Set(ids).size, kept, said, late.value === ids[ids.length - 1]], [true, REPLACE_MAX + 1, true, 1, true],
        `at most ${REPLACE_MAX} new threads; after that the reader keeps the stuck thread, says so once, and the thread answers once its read returns`);
    }
  } finally {
    global.setTimeout = realSet;
    global.clearTimeout = realClear;
    /* Ended first, so that no thread reaches a blocking open after the FIFOs are let go. */
    for (const r of readers) r.dispose();
    for (const f of fifos) release(f);
  }
};
