// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What the extension host knows of Codex's files: the latest snapshot src/codex-worker.js read in its worker thread.
 * Everything that needs a thread list, an unread mark or a rollout's state reads it from here, synchronously and from
 * memory; refresh() asks the worker for a new one.
 *
 * One request of a kind is in flight at a time, so a slow read is never piled on. When the worker cannot be started, or
 * dies, the same operations run in this thread instead, and the log says so once.
 *
 * Every read in the worker is synchronous, so one that never returns (/proc/<pid>/environ of a process stuck in the
 * kernel, a file on a dead network mount) stops everything queued behind it. After STRIKES requests in a row time out
 * with no answer from the thread in between, the reader gives up on it, up to REPLACE_MAX times: it calls
 * worker.terminate(), which takes effect only once that read returns, and starts a new thread. What was still waiting
 * on the old thread is sent to the new one, and whatever the old one sends from then on is ignored. The kind of request
 * the old thread was stuck in is not sent again while that thread is alive, since a new thread would most likely block
 * on the same file, and goes out once it has ended.
 */
const path = require('path');

const TIMEOUT_MS = 60000;
/* Timeouts in a row after which the thread is taken to be stuck. A snapshot is asked for every 3 s and a scan every
   10 s, so the second timeout comes within seconds of the first and a stuck thread is given up on about a minute after
   it stopped answering. */
const STRIKES = 2;
/* How many new threads one reader starts. A thread stuck in the kernel cannot be ended and keeps its memory (about
   25 MB), and a read that is slow rather than stuck would otherwise start over from cold caches every minute or two. */
const REPLACE_MAX = 3;
/* How many states read on request to keep. One is a turn's figures, so this is kilobytes, and a list nobody could
   scroll through in one sitting. */
const HELD_MAX = 200;

class CodexReader {
  /* `replies()` says whether each snapshot also writes the latest reply files (src/reply-file.js). */
  constructor({ log = () => {}, inline = false, workerFile = path.join(__dirname, 'codex-worker.js'), timeoutMs = TIMEOUT_MS, replies = () => false } = {}) {
    this.log = log;
    this.replies = replies;
    this.workerFile = workerFile;
    this.timeoutMs = timeoutMs;
    this.inline = inline;
    this.worker = null;
    /* id -> { op, args, resolve, reject, timer, on }: `on` is the thread it was posted to, null while it is held back. */
    this.pending = new Map();
    this.seq = 0;
    this.snap = null;
    this.busy = null;
    this.closed = false;
    this.listeners = new Set();
    /* Timeouts in a row on the current thread, and the operation of the first of them: the one it is stuck in, since a
       thread answers in the order it was asked. */
    this.strikes = 0;
    this.suspect = '';
    this.replaced = 0;
    this.saidMax = false;
    /* Given-up threads that have not exited yet -> the operation each was stuck in. */
    this.stuck = new Map();
    /*
     * Rollout states read on request, for threads too old for a snapshot to cover (the history group's rows). Each is
     * stored with the thread's last-updated time and used only while that time is unchanged,
     * and the caller need not ask again on every pass.
     */
    this.held = new Map();
    if (!inline) this.start();
  }

  start() {
    let Worker;
    try { ({ Worker } = require('worker_threads')); } catch (e) { this.fallBack(`worker threads are not available (${e.message})`); return; }
    try {
      const w = new Worker(this.workerFile);
      this.worker = w;
      /* Once the reader has given up on a thread, only that thread's exit is acted on. */
      w.on('message', (m) => { if (w === this.worker) this.reply(m); });
      w.on('error', (e) => { if (w === this.worker) this.fallBack(`the reader thread failed: ${(e && e.message) || e}`); });
      w.on('exit', (code) => {
        if (w !== this.worker) this.ended(w);
        else if (!this.closed) this.fallBack(`the reader thread exited (${code})`);
      });
      this.idle();
    } catch (e) { this.fallBack(`the reader thread could not start (${e.message})`); }
  }

  fallBack(why) {
    if (this.inline) return;
    this.inline = true;
    this.log(`codex reader: ${why}; reading Codex's files in the extension host's own thread from now on`);
    const w = this.worker;
    this.worker = null;
    if (w) { try { w.terminate(); } catch (_) { /* gone */ } }
    for (const [id, p] of [...this.pending]) if (p.on) this.send(id, p);
  }

  runInline(op, args) {
    return new Promise((resolve, reject) => setImmediate(() => {
      try { resolve(require('./codex-worker').ops[op](args)); } catch (e) { reject(e); }
    }));
  }

  /* The worker keeps the process alive only while a request is in flight, so an idle one never holds up an exit. */
  idle() {
    const w = this.worker;
    if (!w) return;
    let asked = false;
    for (const p of this.pending.values()) if (p.on === w) { asked = true; break; }
    try { if (asked) w.ref(); else w.unref(); } catch (_) { /* gone */ }
  }

  reply(m) {
    /* Any answer, even to a request that has timed out, shows the thread is not stuck. */
    this.strikes = 0;
    this.suspect = '';
    const p = m && this.pending.get(m.id);
    if (!p || p.on !== this.worker) return;
    this.pending.delete(m.id);
    this.idle();
    clearTimeout(p.timer);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  }

  heldBack(op) {
    for (const stuckIn of this.stuck.values()) if (stuckIn === op) return true;
    return false;
  }

  /* A held-back request is never run in this thread either: the read it would make is the one that has not
     returned. */
  send(id, p) {
    if (this.heldBack(p.op)) { p.on = null; return; }
    if (this.inline || !this.worker) {
      this.pending.delete(id);
      clearTimeout(p.timer);
      this.runInline(p.op, p.args).then(p.resolve, p.reject);
      return;
    }
    p.on = this.worker;
    try { this.worker.postMessage({ id, op: p.op, args: p.args }); } catch (e) { this.pending.delete(id); clearTimeout(p.timer); p.reject(e); }
  }

  expire(id) {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.reject(new Error(p.on ? `${p.op} took over ${this.timeoutMs / 1000} seconds`
      : `${p.op} was not sent: an earlier reader thread is still stuck in the same operation`));
    if (p.on && p.on === this.worker) {
      if (!this.strikes) this.suspect = p.op;
      if (++this.strikes >= STRIKES) this.giveUp();
    }
    this.idle();
  }

  /* The current thread is stuck: start another, unless REPLACE_MAX have been started already. */
  giveUp() {
    const old = this.worker, stuckIn = this.suspect;
    if (this.replaced >= REPLACE_MAX) {
      if (!this.saidMax) {
        this.saidMax = true;
        this.log(`codex reader: the reader thread is stuck in ${stuckIn} and ${REPLACE_MAX} new ones have been started already; waiting for it`);
      }
      return;
    }
    this.replaced++;
    this.strikes = 0;
    this.suspect = '';
    this.worker = null;
    this.stuck.set(old, stuckIn);
    try { old.unref(); } catch (_) { /* gone */ }
    try { old.terminate(); } catch (_) { /* gone */ }
    this.log(`codex reader: the reader thread answered none of ${STRIKES} requests in ${this.timeoutMs / 1000} seconds and is taken `
      + `to be stuck in ${stuckIn}; starting a new one (${this.replaced} of ${REPLACE_MAX}), ${stuckIn} waits until the old one ends`);
    this.start();
    for (const [id, p] of [...this.pending]) if (p.on === old) this.send(id, p);
    this.idle();
  }

  /* A thread given up on has exited: send what was held back for it. */
  ended(w) {
    const stuckIn = this.stuck.get(w);
    if (!this.stuck.delete(w) || this.closed) return;
    this.log(`codex reader: the reader thread stuck in ${stuckIn} has ended`);
    for (const [id, p] of [...this.pending]) if (!p.on) this.send(id, p);
    this.idle();
  }

  /** Runs an operation of src/codex-worker.js and resolves to its result. */
  request(op, args) {
    if (this.closed) return Promise.reject(new Error('closed'));
    if ((this.inline || !this.worker) && !this.heldBack(op)) return this.runInline(op, args);
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      const p = { op, args, resolve, reject, on: null };
      p.timer = setTimeout(() => this.expire(id), this.timeoutMs);
      if (typeof p.timer.unref === 'function') p.timer.unref();
      this.pending.set(id, p);
      this.send(id, p);
      this.idle();
    });
  }

  /*
   * Asks for a new snapshot of `home`, with the rollout states of `extra` threads too. Resolves to whether anything
   * changed. While one is in flight a second call shares it.
   */
  refresh({ home, extra = [], force = false } = {}) {
    if (this.busy) return this.busy;
    /* `force` is for a request for states the last stamp cannot have moved for: a snapshot asked to compare stamps
       would answer "nothing changed" and read no rollout, and the rows that asked would stay blank. */
    const previous = !force && this.snap && this.snap.home === home ? this.snap.stamp : '';
    let replies = false;
    try { replies = this.replies() === true; } catch (_) { replies = false; }
    this.busy = this.request('snapshot', { home, previous, extra, replies }).then((r) => {
      if (!r || r.same) return false;
      this.snap = {
        home, stamp: r.stamp, readable: r.readable, backfilled: r.backfilled !== false, threads: r.threads, byId: new Map(r.threads.map((t) => [t.id, t])),
        unread: new Map(r.unread), sections: new Map(r.sections), goals: new Map(r.goals || []), states: r.states || {},
        plans: new Set(r.plans || []), wakeups: new Map((r.wakeups || []).map((w) => [w.thread, w])), asks: new Map(r.asks || []), at: Date.now(),
      };
      this.hold(extra);
      for (const fn of [...this.listeners]) { try { fn(); } catch (_) { /* the others still hear it */ } }
      return true;
    }).catch((e) => { this.log(`codex reader: ${(e && e.message) || e}`); return false; })
      .finally(() => { this.busy = null; });
    return this.busy;
  }

  /** The first snapshot, waiting for it if none is in yet. */
  async ready(home) {
    if (!this.snap || this.snap.home !== home) await this.refresh({ home });
    return this.snap;
  }

  onDidChange(fn) { this.listeners.add(fn); return { dispose: () => this.listeners.delete(fn) }; }

  /* Keep the states just read for the threads that were asked for, so the next pass need not read them again. */
  hold(extra) {
    for (const id of extra || []) {
      const st = this.snap.states[id];
      const t = this.snap.byId.get(id);
      if (st && t) this.held.set(id, { at: t.updatedMs, state: st });
    }
    while (this.held.size > HELD_MAX) this.held.delete(this.held.keys().next().value);
  }

  threads() { return this.snap ? this.snap.threads : null; }
  /* codex-files backfillDone() as it was when the snapshot was read. */
  backfilled() { return !!(this.snap && this.snap.backfilled); }
  thread(id) { return (this.snap && this.snap.byId.get(id)) || null; }
  unread() { return this.snap ? this.snap.unread : new Map(); }
  sections() { return this.snap ? this.snap.sections : new Map(); }
  /* A thread's goal ({ status, objective, tokenBudget, tokensUsed }), or null. */
  goal(id) { return (this.snap && this.snap.goals && this.snap.goals.get(id)) || null; }
  /* A thread's wake-up ({ everyMinutes, prompt, setMs, expiresMs, firedMs, paused }, src/wakeup.js planned), or null. */
  wakeup(id) { return (this.snap && this.snap.wakeups && this.snap.wakeups.get(id)) || null; }
  /* The snapshot's state, else one read on request while that thread's last-updated time is unchanged. */
  state(id) {
    const direct = this.snap && this.snap.states[id];
    if (direct) return direct;
    const h = this.held.get(id);
    if (!h) return null;
    const t = this.thread(id);
    return t && t.updatedMs === h.at ? h.state : null;
  }
  hasPlan(id) { return !!(this.snap && this.snap.plans.has(id)); }
  /* When the thread's plan last asked the user something (src/workplan.js latestQuestionAt), 0 for none. */
  planAsked(id) { return (this.snap && this.snap.asks && this.snap.asks.get(id)) || 0; }
  /* Whether the thread's rollout exists, as of the last snapshot; a thread the database does not know is not. */
  present(id) { const t = this.thread(id); return !!(t && t.present); }

  dispose() {
    this.closed = true;
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error('closed')); }
    this.pending.clear();
    if (this.worker) { try { this.worker.terminate(); } catch (_) { /* gone */ } this.worker = null; }
    this.stuck.clear();
    this.listeners.clear();
    this.held.clear();
  }
}

module.exports = { CodexReader, TIMEOUT_MS, STRIKES, REPLACE_MAX, HELD_MAX };
