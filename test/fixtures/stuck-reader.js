// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A stand-in for src/codex-worker.js, for test/parts/30n-reader-stuck.js. Every request is answered with this thread's
 * threadId. A request whose operation starts with `stuck` and whose args name a FIFO (`args.fifo`) first opens that
 * FIFO for reading, which blocks in the kernel until someone opens it for writing; worker.terminate() cannot end the
 * thread meanwhile.
 *
 * `args.sab`, an Int32Array over a SharedArrayBuffer, tells the test what happened: [0] is set to this thread's kernel
 * thread id just before the blocking open, and [1] counts the answers posted by the threads given it.
 */
const fs = require('fs');
const { parentPort, threadId } = require('worker_threads');

const kernelTid = () => {
  try { return Number(fs.readlinkSync('/proc/thread-self').split('/').pop()) || -1; } catch (_) { return -1; }
};

parentPort.on('message', (m) => {
  const a = (m && m.args) || {};
  if (/^stuck/.test(m.op) && a.fifo) {
    if (a.sab) { Atomics.store(a.sab, 0, kernelTid()); Atomics.notify(a.sab, 0); }
    fs.closeSync(fs.openSync(a.fifo, 'r'));
  }
  parentPort.postMessage({ id: m.id, result: threadId });
  if (a.sab) { Atomics.add(a.sab, 1, 1); Atomics.notify(a.sab, 1); }
});
