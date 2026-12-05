// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who gave each Codex conversation the title it has now, kept beside its plan as <id>.title.json:
 *
 *   { format: 1, title, by: 'user' | 'self' | 'supervisor' | 'extension', at, steward }
 *
 * Agent Plus's scripts read it before a conversation or its supervisor renames the conversation. Unless the user asks
 * for the rename, a title the user chose is not changed, and a conversation is renamed by itself or its supervisor at
 * most once a day. Only this extension writes
 * it, through write(), which replaces the whole file by renaming a temporary file into place. The `title` is the one
 * Codex shows, without the marks this extension draws after it.
 *
 *   self        the conversation renamed itself (src/retitle.js)
 *   supervisor  its supervisor renamed it, through Agent Plus (`steward` is the supervisor's session id)
 *   user        the user renamed it here or in Codex's own page, or asked for the rename, or anything this extension
 *               cannot tell the source of
 *   extension   Codex named it: Codex makes up a name from the first message within a few minutes of it, before which
 *               the title shown is the start of that message
 *
 * Whenever the worker (src/codex-worker.js) lists the conversations, it calls observe() to compare each top-level
 * conversation's title with its record. The <id>.titling.json beside <id>.title.json belongs to Agent Plus's scripts;
 * nothing here writes it.
 */
const fs = require('fs');
const path = require('path');
const { withoutMarks } = require('./title-marks');
const { width } = require('./text-width');

const FORMAT = 1;
const SUFFIX = '.title.json';
const BY = new Set(['user', 'self', 'supervisor', 'extension']);
/* The widest title a conversation or a supervisor may set, counted as Agent Plus's scripts count it. */
const WIDTH_MAX = 32;
const DAY_MS = 24 * 3600e3;
/* Codex names a conversation within this long of its start; a name that appears later was given by a rename. */
const NAMED_WITHIN_MS = 10 * 60e3;
/* A title set this recently is not overwritten from a list read before it was set, or before the rename reached Codex. */
const SETTLE_MS = 30e3;

/* The title as the record keeps it: without this extension's marks, spaces made single. */
const plain = (title) => withoutMarks(String(title == null ? '' : title)).replace(/\s+/g, ' ').trim();

const fileOf = (dir, id) => path.join(dir, `${id}${SUFFIX}`);

/* The text of the record file of conversation `id` in `dir`, or null when there is none. */
function rawOf(dir, id) {
  try { return fs.readFileSync(fileOf(dir, id), 'utf8'); } catch (_) { return null; }
}

function parse(text) {
  let d;
  try { d = JSON.parse(text); } catch (_) { return null; }
  if (!d || d.format !== FORMAT || typeof d.title !== 'string' || !BY.has(d.by) || !Number.isFinite(d.at)) return null;
  return { format: FORMAT, title: d.title, by: d.by, at: d.at, steward: typeof d.steward === 'string' ? d.steward : '' };
}

const read = (dir, id) => parse(rawOf(dir, id));

/*
 * Writes the record and returns it, or null when `dir` is not there. With `unless`, the file is replaced only if, just
 * before the rename, it still holds `unless.was`, the text read before the record was worked out (null for no file),
 * and null is returned otherwise: the worker's list read and a rename in the extension host write the same file from
 * two threads.
 */
function write(dir, id, { title, by, at = Date.now(), steward = '' }, unless = null) {
  const rec = { format: FORMAT, title: plain(title), by: BY.has(by) ? by : 'user', at, steward: by === 'supervisor' ? String(steward || '') : '' };
  const file = fileOf(dir, id);
  const tmp = `${file}.${process.pid}.${require('worker_threads').threadId}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(rec) + '\n');
    if (unless && rawOf(dir, id) !== unless.was) { fs.unlinkSync(tmp); return null; }
    fs.renameSync(tmp, file);
    return rec;
  } catch (_) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    return null;
  }
}

/* Puts back `rec`, the record read before a rename that failed: removes the file when there was none. */
function restore(dir, id, rec) {
  if (rec) return write(dir, id, rec);
  try { fs.unlinkSync(fileOf(dir, id)); } catch (_) { /* none */ }
  return null;
}

const utc = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/*
 * Why the conversation whose record is `rec` may not be renamed to `title` by itself or its supervisor; '' when it
 * may. `asked` is whether the user asked for this rename in so many words, which Agent Plus's scripts check before they
 * say so; such a rename is checked only against the width. The reasons are word for word those of Agent Plus's
 * plan_common.check_title, which also refuses dates, percentages and progress words in a title.
 */
function refusal(rec, { title, asked = false, now = Date.now() } = {}) {
  const w = width(plain(title));
  if (!plain(title)) return 'the title is empty';
  if (w > WIDTH_MAX) {
    return `the title is ${w} wide, over the limit of ${WIDTH_MAX}; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1`;
  }
  if (asked) return '';
  if (rec && rec.by === 'user') {
    return 'the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead';
  }
  if (rec && (rec.by === 'self' || rec.by === 'supervisor') && now - rec.at < DAY_MS) {
    return `${rec.by === 'self' ? 'it renamed itself' : 'a supervisor renamed it'} at ${utc(rec.at)}; `
      + `unless the user asks for a new title, it can be renamed again after ${utc(rec.at + DAY_MS)}`;
  }
  return '';
}

/*
 * The record to write for `thread` ({ id, title, named, namedMs, createdMs }), as a list read at `seenAt` shows it,
 * against `rec`, its record read after that list; null when there is nothing to write. A conversation seen for the
 * first time is put down as Codex's when Codex has not named it yet, or named it within NAMED_WITHIN_MS of its start;
 * otherwise as the user's. A title that differs from the record is the user's doing, unless it is the name Codex has
 * just given a conversation whose record is still Codex's.
 */
function observed(rec, thread, { seenAt = Date.now() } = {}) {
  const title = plain(thread.title);
  if (!title) return null;
  if (rec && rec.title === title) return null;
  const early = !!thread.named && thread.namedMs > 0 && thread.createdMs > 0 && thread.namedMs - thread.createdMs <= NAMED_WITHIN_MS;
  if (!rec) {
    if (!thread.named) return { title, by: 'extension', at: thread.createdMs || seenAt };
    return early ? { title, by: 'extension', at: thread.namedMs } : { title, by: 'user', at: thread.namedMs || seenAt };
  }
  if (rec.at > seenAt - SETTLE_MS) return null;
  if (rec.by === 'extension' && early) return { title, by: 'extension', at: thread.namedMs };
  return { title, by: 'user', at: seenAt };
}

/*
 * Brings the records in `dir` up to date with `threads`, from a list read at `seenAt`, and returns how many were
 * written. Only top-level conversations are kept: sub-agents and reviews are not renamed. For each conversation whose
 * record matched its title, `memo` (a Map the caller keeps for `dir`) holds that title with the conversation's naming
 * and creation times; while the title and those times stay the same the record is not read again. A change the record
 * has to wait for (SETTLE_MS) gets no entry in `memo`, so its record is read again on the next list.
 */
function observe(dir, threads, { seenAt = Date.now(), memo = null } = {}) {
  if (!dir || !fs.existsSync(dir)) return 0;
  let n = 0;
  for (const t of threads || []) {
    if (!t || t.kind !== 'user' || !t.id) continue;
    const key = memo ? [plain(t.title), !!t.named, +t.namedMs || 0, +t.createdMs || 0].join('\n') : '';
    if (memo && memo.get(t.id) === key) continue;
    const was = rawOf(dir, t.id);
    const rec = parse(was);
    const next = observed(rec, t, { seenAt });
    const wrote = !!next && write(dir, t.id, next, { was });
    if (wrote) n++;
    const now = wrote ? next : rec;
    if (memo && now && now.title && now.title === plain(t.title)) memo.set(t.id, key);
  }
  return n;
}

module.exports = { width, plain, fileOf, read, write, restore, refusal, observed, observe, SUFFIX, WIDTH_MAX, DAY_MS, NAMED_WITHIN_MS, SETTLE_MS };
