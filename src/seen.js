// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * When the user last had each Codex conversation in front of them, which is what "replied and unread" is measured
 * against: a turn that ended after that moment has a reply they have not looked at.
 *
 * Codex's own read receipts (thread_read_receipts in its state database) cannot answer this inside VS Code. The server
 * opens a receipt as unread whenever a turn ends and clears it only on thread/readState/update, and nothing in the VS
 * Code extension or its pages sends that request, so there every receipt stays unread for good. Codex's page keeps its
 * own read state instead, which it does not hand out.
 *
 * Kept in the extension's global state, which every window of the same profile shares, so a conversation read in one
 * window stops counting as unread in the others. Before the first time it is used there is no record of anything, so
 * every turn that ended before then counts as read rather than every old conversation turning up unread at once.
 */
/* The moment before which every reply counts as read: when the record was started, raised whenever entries are dropped
   to keep it bounded. */
const SINCE_KEY = 'codexPlus.seenSince';
const SEEN_KEY = 'codexPlus.seen';
const UNREAD_KEY = 'codexPlus.markedUnread';
/* Enough for every conversation anyone keeps open or comes back to. The entries dropped are the ones looked at
   longest ago, and the start time is raised to the newest of them, so dropping one can only make a reply count as read,
   never bring back as unread one the user had already looked at. */
const KEEP = 400;
const WRITE_MS = 5000;
/* At most this many writes of one unread mark, the first included, before setFlag leaves it to VS Code's stored
   global state. */
const FLAG_TRIES = 3;

function memoryState() {
  const m = new Map();
  return { get: (k, d) => (m.has(k) ? m.get(k) : d), update: async (k, v) => { m.set(k, v); } };
}

function createSeen(state = memoryState(), { now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const first = now();
  if (!Number(state.get(SINCE_KEY, 0))) state.update(SINCE_KEY, first);
  /* Read on every question rather than kept: another window may have raised it, or written a later mark. Marks made
     here and not written yet are merged with what is stored, neither replacing the other. */
  const since = () => Number(state.get(SINCE_KEY, 0)) || first;
  const pending = new Map();
  let timer = null;

  const stored = () => {
    const v = state.get(SEEN_KEY, null);
    return v && typeof v === 'object' ? v : {};
  };
  const at = (id) => Math.max(since(), Number(stored()[id]) || 0, pending.get(id) || 0);

  function write() {
    timer = null;
    if (!pending.size) return;
    const all = { ...stored() };
    for (const [id, ms] of pending) if (!(Number(all[id]) >= ms)) all[id] = ms;
    pending.clear();
    const sorted = Object.entries(all).sort((a, b) => b[1] - a[1]);
    const dropped = sorted.slice(KEEP);
    if (dropped.length && dropped[0][1] > since()) state.update(SINCE_KEY, dropped[0][1]);
    state.update(SEEN_KEY, Object.fromEntries(sorted.slice(0, KEEP)));
  }

  /*
   * Conversations the user marked as unread. The marks are stored with the rest, so every window sees them. A
   * conversation marked while it is in front in this window would count as looked at on the very next pass, so it is
   * held until the user has switched away from it once (left()).
   *
   * VS Code keeps all of an extension's global state as one record, and after each write sends the stored record back
   * to the extension host, where it replaces the host's copy. The record sent back for an earlier write can arrive
   * after a mark is made here but before it is written, and replacing the copy then drops the mark from it and from
   * what is written next. So a mark made here overrides the stored record until its own write has completed, and is
   * written again if the record then lacks it.
   */
  const storedFlags = () => { const v = state.get(UNREAD_KEY, null); return v && typeof v === 'object' ? v : {}; };
  const flagsHere = new Map();
  const flagged = () => {
    const all = { ...storedFlags() };
    for (const [id, f] of flagsHere) { if (f.on) all[id] = true; else delete all[id]; }
    return all;
  };
  const held = new Set();
  const setFlag = (id, on, tries = FLAG_TRIES) => {
    const mine = { on };
    flagsHere.set(id, mine);
    const done = () => {
      if (flagsHere.get(id) !== mine) return;
      if (!!storedFlags()[id] !== on && tries > 1) { setFlag(id, on, tries - 1); return; }
      flagsHere.delete(id);
    };
    Promise.resolve(state.update(UNREAD_KEY, flagged())).then(done, done);
  };

  return {
    /* The user has `id` in front of them now. */
    mark(id) {
      if (!id) return;
      if (flagged()[id] && !held.has(id)) setFlag(id, false);
      pending.set(id, now());
      if (!timer) timer = setTimer(write, WRITE_MS);
    },
    /* The last time `id` was in front of the user, or the start of the record if it never was here. */
    seenAt(id) { return id ? at(id) : 0; },
    /* Whether a turn that ended at `endedMs` ended after the user last looked at `id`, or the user marked it unread. */
    unread(id, endedMs) {
      if (id && flagged()[id]) return true;
      return !!(id && endedMs && endedMs > at(id));
    },
    /* Mark `id` as unread; `inFront` when the user has it in front now. */
    markUnread(id, inFront) {
      if (!id) return;
      if (inFront) held.add(id); else held.delete(id);
      setFlag(id, true);
    },
    /* Claude Code's Mark as Read: `id` counts as looked at now. */
    markRead(id) {
      if (!id) return;
      held.delete(id);
      if (flagged()[id]) setFlag(id, false);
      pending.set(id, now());
      if (!timer) timer = setTimer(write, WRITE_MS);
    },
    /* `id` is no longer in front. */
    left(id) { held.delete(id); },
    flush() {
      if (timer) { clearTimer(timer); timer = null; }
      write();
    },
    _at: at,
  };
}

module.exports = { createSeen, SINCE_KEY, SEEN_KEY, UNREAD_KEY, KEEP, FLAG_TRIES };
