// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The work plan: what each conversation still has to do, read from a file the conversation itself maintains.
 *
 * One file per conversation, in the data directory Codex gives the companion plugin:
 *
 *   $CODEX_HOME/plugins/data/agent-work-plan-codex-extras/<thread id>.json
 *
 * That location is not a choice of ours - it is what a plugin is given. A thread id is unique across every project on a
 * machine, so it is the whole name and no grouping directory is needed.
 *
 * The plugin's hooks write those files and Agent Plus reads and draws them; this file only deletes the ones whose
 * conversation is gone. The shape below is the whole contract between the plugin and Agent Plus:
 *
 *   { "title": "optional name for this conversation",
 *     "nodes": [ { "title": "...", "state": "discussing|todo|doing|waiting|parked|done|dropped",
 *                  "note": "optional, read in the dialog and the hover rather than on the row",
 *                  "detail": "optional, several lines; what the row cannot say in its width",
 *                  "opened": "optional ISO 8601; when this row was added",
 *                  "since": "optional ISO 8601; when it entered the state it is in",
 *                  "closed": "optional ISO 8601; when it reached done or dropped",
 *                  "waitingOn": "optional, on a waiting or discussing row: user|build|someone|session|other",
 *                  "question": "optional, with waitingOn user: the one question the user has to answer",
 *                  "asked": "optional ISO 8601; when that question was put",
 *                  "children": [ ... ] } ] }
 *
 * A child is something that has to be finished before its parent can be, whether that was planned or discovered on the
 * way. Nesting means exactly that and nothing else - not the order topics came up in.
 */
const fs = require('fs');
const path = require('path');
const files = require('./codex-files');
const install = require('./plugin-install');
const { SHARE_DIR } = require('./left-running');

const DATA_ROOT = () => path.join(files.codexHome(), 'plugins', 'data');
const PLAN_DIR = install.DATA_DIR;
const planDir = () => install.planDir(files.codexHome());

/*
 * Every thread id that still has a rollout, or null when that could not be established. Null rather than a partial set:
 * an unreadable state database would make every conversation look gone, and their plans would be deleted.
 *
 * A thread with no rollout path means the list came from session_index.jsonl, which listThreads falls back to when
 * the database cannot be read. That index holds only the conversations that have a name, so it is no list of the
 * living either.
 */
function liveSessions(home = files.codexHome()) {
  const threads = files.listThreads(home);
  if (!threads || !threads.length) return null;
  if (threads.some((t) => !t.rollout)) return null;
  const live = new Set();
  for (const t of threads) if (files.existingRollout(t.rollout)) live.add(t.id);
  return live.size ? live : null;
}

/*
 * Per-conversation files in the plan directory, deleted with their conversation: each is named by session id plus one
 * of these suffixes, and other files there are left alone.
 *
 *   .json        the plan itself
 *   .offered     the Stop hook offered once to start a plan where none existed; otherwise the only trace of a
 *                conversation that declined would accumulate for ever
 *   .nudged      the Stop hook has reminded the conversation to reconcile its plan, so it does not say it again
 *   .settled     which `doing` rows the Stop hook last asked to move on, so it does not ask about them again
 *   .turn        which turn the conversation is in and how far it has got, left by the injection hook
 *   .watermark   which context marks have asked it to bring the plan up to date before a compaction
 *   .tz          what the time-zone hook last told it
 *   .wakeup      the conversation's wake-up, set by the MCP tool set_wakeup (src/wakeup.js)
 *   .woke        when this extension last queued that wake-up, and whether it is paused
 *   .compacted   when the context was last compacted, left by the compaction hook; the brief's summary is asked for
 *                again after it, and the injection gives the whole plan again
 *   .briefed     what the Stop hook last asked about the brief, so it does not ask it again
 *   .injected    what the plan looked like when the injection hook last showed it, so an unchanged plan is one line
 *   .reply.json  the conversation's latest reply, for a supervisor's peek (src/reply-file.js)
 *
 * The row command also moves rows closed for a day to closed/<session id>.json (CLOSED_DIR), deleted with the rest.
 *
 * shared/ (SHARE_DIR in src/left-running.js) belongs to no conversation. It holds the scan for work left running that
 * the windows share and each overwrites in turn. The sweep removes only the temporary files there that are a day old,
 * left by a writer killed before its rename.
 */
const SIDE_SUFFIXES = ['.json', '.offered', '.nudged', '.settled', '.turn', '.watermark', '.tz', '.wakeup', '.woke', '.compacted',
  '.briefed', '.injected', '.images-told', '.title.json', '.titling.json', '.steward.json', '.reply.json', '.skills', '.skills-seen',
  '.skill-search-told', '.model.json', '.model-pending.json'];
const CLOSED_DIR = 'closed';
const SIDE_FILE = new RegExp('^[0-9a-f][0-9a-f-]{7,}(?:' + SIDE_SUFFIXES.map((s) => s.replace(/\./g, '\\.')).join('|') + ')$', 'i');
const PLAN_FILE = /^[0-9a-f][0-9a-f-]{7,}\.json$/i;
/* Plan lock directories (<plan>.lock), made with mkdir around a read-change-write. Writers give up on one older than
   ten seconds (LOCK_STALE in plan_path.py), so the sweep can remove any older than LOCK_STALE_MS, a day. */
const LOCK = /\.lock$/i;
const LOCK_STALE_MS = 24 * 60 * 60 * 1000;
/* A hook writes <plan>.<pid>.tmp and renames it over the plan (plan_path.py). One a day old belongs to a hook that was
   killed in between. */
const TEMP = /\.\d+\.tmp$/i;
/* The same list as STATES in the plugin's plan_path.py, in the same order; test/check.js holds them together. */
const STATES = ['discussing', 'todo', 'doing', 'waiting', 'parked', 'done', 'dropped'];
/* Who a held-up row waits on: the same list as WAITING_ON in plan_path.py, held together by test/check.js. */
const WAITING_ON = ['user', 'build', 'someone', 'session', 'other'];
const MAX_QUESTION_CHARS = 200;
/* The longest description a row may have: the same numbers as MAX_DETAIL_LINES and MAX_DETAIL_CHARS in plan_path.py. */
const MAX_DETAIL_LINES = 12;
const MAX_DETAIL_CHARS = 900;

/* A plan younger than this is left alone whatever the rollouts say. Its real job is not to wait longer - a rollout
   survives months of silence - but to be certain that nothing still being written is ever
   touched, whatever went wrong with the reading of the rollouts. */
const SETTLED_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Delete the plans of conversations that no longer exist. Returns a summary for the log and `live`, the conversations
 * that still have a rollout, which is null when that is unknown and nothing was deleted.
 *
 * A conversation whose rollout is gone can never be resumed, so its plan is a file nothing can reach: not Agent Plus,
 * which reads only the conversation in front of the user, and not Codex. Left alone they only accumulate - at the
 * rate this machine starts conversations, thousands within a year.
 *
 * It deletes rather than moving them aside. An archive was the first shape of this and it was the wrong one: it has no
 * bound, so the files it saves from deletion are the same files somebody has to deal with later.
 */
function sweepOrphans(opts = {}) {
  const now = opts.now || Date.now();
  const dir = opts.dir || planDir();
  let names;
  try { names = fs.readdirSync(dir); } catch (_) { names = null; }
  /* Abandoned locks are removed regardless of the rollouts, since each one delays every writer of that plan until it
     times out. rmdir only removes an empty directory. */
  /* The scan shared between windows is written as <file>.<pid>.<thread>.tmp first, which TEMP matches. */
  let shared = [];
  try { shared = fs.readdirSync(path.join(dir, SHARE_DIR)).filter((n) => TEMP.test(n)).map((n) => path.join(SHARE_DIR, n)); } catch (_) { /* none */ }
  for (const name of (names || []).concat(shared)) {
    const lock = LOCK.test(name), temp = !lock && TEMP.test(name);
    if (!lock && !temp) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.lstatSync(file);
      if (now - st.mtimeMs <= LOCK_STALE_MS) continue;
      if (lock && st.isDirectory()) fs.rmdirSync(file);
      else if (temp && st.isFile()) fs.unlinkSync(file);
    } catch (_) { /* released meanwhile, or not empty */ }
  }
  const live = opts.live !== undefined ? opts.live : liveSessions(opts.home);
  if (!live) return { deleted: 0, kept: 0, live: null, why: 'the rollouts could not all be read, so nothing was treated as abandoned' };
  if (!names) return { deleted: 0, kept: 0, live, why: '' };
  let deleted = 0, kept = 0;
  let closed = [];
  try { closed = fs.readdirSync(path.join(dir, CLOSED_DIR)).filter((n) => PLAN_FILE.test(n)).map((n) => path.join(CLOSED_DIR, n)); } catch (_) { /* none */ }
  for (const name of names.concat(closed)) {
    if (!SIDE_FILE.test(path.basename(name))) continue;
    // The session id is the name up to its first dot: some side files, such as .title.json, have two.
    const id = path.basename(name).replace(/\..*$/, '');
    if (live.has(id)) { kept++; continue; }
    const file = path.join(dir, name);
    let st;
    try { st = fs.statSync(file); } catch (_) { continue; }
    if (now - st.mtimeMs < SETTLED_MS) { kept++; continue; }
    /* The last word before a delete is the folders themselves: a rollout the database has lost track of, or one moved
       by archiving, still means the conversation can be resumed. */
    if (files.rolloutExists(id, opts.home || files.codexHome())) { kept++; continue; }
    // Already gone means another window got here first, which is the ordinary outcome of two of them starting on one
    // day rather than a fault: several extension hosts share this directory and nothing locks it.
    try { fs.unlinkSync(file); deleted++; }
    catch (e) { if (e.code !== 'ENOENT') kept++; }
  }
  return { deleted, kept, live, why: '' };
}

/*
 * Removes the side files and lock folders of conversations Codex has just deleted.
 * sweepOrphans would keep them until they are SETTLED_MS old.
 */
function removeSideFiles(dir, ids) {
  const failed = [];
  for (const id of new Set(Array.isArray(ids) ? ids : [])) {
    if (!files.THREAD_ID.test(String(id))) continue;
    for (const file of SIDE_SUFFIXES.map((suffix) => path.join(dir, id + suffix)).concat([path.join(dir, CLOSED_DIR, id + '.json')])) {
      try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') failed.push(`${file}: ${e.message}`); }
    }
    for (const lock of ['.json.lock', '.wakeup.lock']) {
      const folder = path.join(dir, id + lock);
      try { fs.rmdirSync(folder); } catch (e) { if (e.code !== 'ENOENT') failed.push(`${folder}: ${e.message}`); }
    }
  }
  return failed;
}

/*
 * The skill search of Codex Plus 1.3.0 and earlier kept its index, log and locks in SKILL_SEARCH_DIR here, and a
 * <session id>.routed per conversation. Only those two are deleted, once per plan directory: `doneFile` lists the
 * directories already cleared, and if a deletion fails, the directory is tried again on the next call.
 */
const SKILL_SEARCH_DIR = 'skill-route';
const ROUTED_FILE = /^[0-9a-f][0-9a-f-]{7,}\.routed$/i;
function removeSkillSearchLeftovers({ dir = planDir(), doneFile }) {
  let done = [];
  try { const v = JSON.parse(fs.readFileSync(doneFile, 'utf8')); if (Array.isArray(v)) done = v; } catch (_) { /* none yet */ }
  if (done.includes(dir)) return null;
  const out = { folder: false, files: 0, failed: '' };
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') out.failed = e.message; }
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const st = fs.lstatSync(file);
      if (name === SKILL_SEARCH_DIR && st.isDirectory()) { fs.rmSync(file, { recursive: true, force: true }); out.folder = true; }
      else if (ROUTED_FILE.test(name) && st.isFile()) { fs.unlinkSync(file); out.files++; }
    } catch (e) { if (e.code !== 'ENOENT' && !out.failed) out.failed = `${name}: ${e.message}`; }
  }
  if (!out.failed) {
    fs.mkdirSync(path.dirname(doneFile), { recursive: true });
    fs.writeFileSync(doneFile, JSON.stringify(done.concat(dir)));
  }
  return out;
}

/** The states that mean a row still needs something done to it. */
const OPEN_STATES = ['discussing', 'todo', 'doing', 'waiting', 'parked'];

/* Agent Plus's bounds on a plan it draws (MAX_DEPTH, MAX_NODES, MAX_PLAN_BYTES in its src/workplan.js). */
const QUESTION_DEPTH = 8;
const QUESTION_NODES = 2000;
const QUESTION_BYTES = 8 * 1024 * 1024;
const whenOf = (v) => { const t = typeof v === 'string' ? Date.parse(v.trim()) : NaN; return Number.isFinite(t) ? t : 0; };

/*
 * When the plan in `file` last put a question to the user, in ms since the epoch, 0 for none. Rows are dated as Agent
 * Plus dates them (planQuestions in src/folders.js over its node()): a row waiting on the user by `asked` when it has a
 * question, else by `since`. A row with no title is skipped, and so are its children.
 */
function latestQuestionAt(file) {
  let raw;
  try {
    if (fs.statSync(file).size > QUESTION_BYTES) return 0;
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) { return 0; }
  let latest = 0, left = QUESTION_NODES;
  const walk = (nodes, depth) => {
    for (const n of Array.isArray(nodes) ? nodes : []) {
      if (left <= 0) return;
      if (!n || typeof n !== 'object' || typeof n.title !== 'string' || !n.title.trim()) continue;
      left--;
      if (n.waitingOn === 'user' && (n.state === 'waiting' || n.state === 'discussing')) {
        const asked = typeof n.question === 'string' && n.question.trim() ? whenOf(n.asked) : 0;
        latest = Math.max(latest, asked || whenOf(n.since));
      }
      if (depth < QUESTION_DEPTH) walk(n.children, depth + 1);
    }
  };
  walk(raw && raw.nodes, 0);
  return latest;
}

module.exports = {
  latestQuestionAt,
  planDir, liveSessions, sweepOrphans, removeSideFiles, removeSkillSearchLeftovers, SKILL_SEARCH_DIR,
  DATA_ROOT, PLAN_DIR, PLAN_FILE, SIDE_SUFFIXES, CLOSED_DIR, SETTLED_MS, LOCK_STALE_MS, OPEN_STATES,
  STATES, MAX_DETAIL_LINES, MAX_DETAIL_CHARS, WAITING_ON, MAX_QUESTION_CHARS,
};
