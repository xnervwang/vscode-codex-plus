// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The latest reply of a Codex conversation, in <plans>/<thread id>.reply.json beside where its plan is or would be. A
 * supervisor's peek (peeking.py, which Agent Plus shares with every agent's plugin, supervise_peek here) reads this file
 * for a conversation that is not Claude Code's, and OpenCode Agent Plus writes the same file for its own conversations
 * (its src/host/reply-file.js):
 *
 *   { format: 1, at, lastUserAt, said: [{ text, at }], reply }
 *
 * `at` is when the latest turn ended. `said` holds the user's latest messages, oldest first: the ones src/sent-by.js
 * counts as the user's. A supervisor's message sent for the user counts, with its first line, which peek reads to name
 * the supervisor. This extension's notices, wake-ups, Stop hook prompts, supervisors' own notices and messages from
 * other conversations do not count. `lastUserAt` is when the newest of them was sent. `reply` is the text the
 * conversation wrote after that message, each reply trimmed and joined by a blank line, with no reasoning and no tool
 * output. The limits are peek's.
 *
 * The worker's snapshot (src/codex-worker.js) calls update() with the rollout states it has just read, so nothing is
 * polled for this. A conversation's file is rewritten once its latest turn has ended, if the file does not already
 * hold that turn. The rollout is then read from its end, in windows that grow fourfold up to TAIL_MAX, until MAX_SAID
 * of the user's messages are found. A rollout Codex has compressed belongs to a conversation untouched for a week, and
 * is not read. Every VS Code window runs a worker, so the file is written to a temporary file in the same folder and
 * renamed, and is left alone when it already holds the same text. It is deleted with the conversation's other side
 * files (SIDE_SUFFIXES in src/workplan.js).
 */
const fs = require('fs');
const path = require('path');
const files = require('./codex-files');
const { sentBy } = require('./sent-by');
const { textOf } = require('./user-times');

const FORMAT = 1;
const SUFFIX = '.reply.json';
const MAX_SAID = 5;
const MAX_SAID_CHARS = 2000;
const MAX_REPLY_CHARS = 6000;
const TAIL_START = 64 * 1024;
/* As far back as peek reads a Claude Code transcript (TAIL_BYTES in peeking.py). */
const TAIL_MAX = 4 * 1024 * 1024;
/* How many conversations' last handled turn ends update() remembers. */
const KEEP = 1000;

const cutSaid = (t) => (t.length <= MAX_SAID_CHARS ? t : `${t.slice(0, MAX_SAID_CHARS)}...`);
const cutReply = (t) => (t.length <= MAX_REPLY_CHARS ? t : `...${t.slice(-MAX_REPLY_CHARS)}`);

/* Only a line with one of these words can be a reply or a message sent into the conversation; the rest, mostly tool
   calls and their output, is not parsed. */
const WORTH = /"(?:assistant|user_message|UserMessage)"/;

/*
 * `said`, `lastUserAt` and `reply` from `lines`, a rollout's lines newest first. `full` is true when MAX_SAID of the
 * user's messages were found, so lines further back cannot change the answer. Once the replies joined so far are longer
 * than MAX_REPLY_CHARS, older ones are not kept: the cut would drop them.
 */
function replyOf(lines) {
  const said = [], parts = [];
  let length = 0;
  for (const line of lines) {
    if (!WORTH.test(line)) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    const p = row && row.payload && typeof row.payload === 'object' ? row.payload : null;
    if (!p) continue;
    if (row.type === 'response_item' && p.type === 'message' && p.role === 'assistant') {
      if (said.length || length > MAX_REPLY_CHARS) continue;
      const text = textOf(p).trim();
      if (!text) continue;
      length += (parts.length ? 2 : 0) + text.length;
      parts.push(text);
    } else if (row.type === 'event_msg' && (p.type === 'user_message' || (p.type === 'item_completed' && p.item && p.item.type === 'UserMessage'))) {
      const [id, text] = files.sentOf(p);
      if (sentBy(id, text) !== 'user') continue;
      const ms = +p.completed_at_ms;
      said.push({ text: cutSaid(text), at: Number.isFinite(ms) && ms > 0 ? ms : Date.parse(row.timestamp) || 0 });
      if (said.length >= MAX_SAID) break;
    }
  }
  said.reverse();
  return { said, lastUserAt: said.length ? said[said.length - 1].at : 0, reply: cutReply(parts.reverse().join('\n\n')), full: said.length >= MAX_SAID };
}

/* The file's body for the conversation whose rollout is `rollout` and whose latest turn ended at `at`, or null when the
   rollout is gone, compressed or cannot be read. */
function bodyOf(rollout, at) {
  const real = files.existingRollout(rollout);
  if (!real || real.endsWith('.zst')) return null;
  let size;
  try { size = fs.statSync(real).size; } catch (_) { return null; }
  for (let limit = TAIL_START; ; limit *= 4) {
    const r = replyOf(files.tailLines(real, limit));
    if (r.full || limit >= size || limit >= TAIL_MAX) return { format: FORMAT, at, lastUserAt: r.lastUserAt, said: r.said, reply: r.reply };
  }
}

const fileOf = (dir, id) => path.join(dir, `${id}${SUFFIX}`);
function rawOf(file) { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return null; } }
/* When the turn a file holds ended, 0 for a file that is missing or not in this format. */
function endOf(raw) {
  try { const d = JSON.parse(raw); return d && d.format === FORMAT && Number.isFinite(d.at) ? d.at : 0; } catch (_) { return 0; }
}

/* Writes `body` to `file` unless the file already holds the same text; true when it was written. */
function write(file, body) {
  const text = JSON.stringify(body);
  if (rawOf(file) === text) return false;
  const tmp = `${file}.${process.pid}.${require('worker_threads').threadId}.tmp`;
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
    return true;
  } catch (_) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never written */ }
    return false;
  }
}

/*
 * Writes the file, in `dir` if that folder exists, of each of `threads` whose rollout state in `states` (by thread id,
 * src/codex-files.js rolloutState) shows its latest turn ended and whose file does not yet hold that turn or a later
 * one. `handled` maps a thread id to the turn end its file was last found or written with, so a conversation is looked
 * at again only after another turn has ended. Returns how many files were written.
 */
function update(dir, threads, states, handled) {
  if (!dir || !fs.existsSync(dir)) return 0;
  let n = 0;
  for (const t of threads || []) {
    const st = t && states[t.id];
    if (!st || st.working || !(st.endedMs > 0) || !t.rollout || handled.get(t.id) === st.endedMs) continue;
    const file = fileOf(dir, t.id);
    if (endOf(rawOf(file)) < st.endedMs) {
      const body = bodyOf(t.rollout, st.endedMs);
      if (body && write(file, body)) n++;
    }
    handled.delete(t.id);
    handled.set(t.id, st.endedMs);
    while (handled.size > KEEP) handled.delete(handled.keys().next().value);
  }
  return n;
}

module.exports = { FORMAT, SUFFIX, MAX_SAID, MAX_SAID_CHARS, MAX_REPLY_CHARS, TAIL_MAX, replyOf, bodyOf, fileOf, update };
