// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex's own files, read without ever writing them.
 *
 * Every part of the extension that needs a fact about Codex conversations goes through here: where CODEX_HOME is,
 * which threads exist and where their rollouts are, which of them the user has not read, and what the end of a rollout
 * says about the turn now running. Kept in one place so that one reader honouring CODEX_HOME and another not, or one
 * treating a guardian review as a conversation and another not, cannot drift apart unnoticed.
 *
 * The thread list lives in a SQLite file Codex keeps open. It is opened read-only, through node:sqlite when the Node
 * running the extension has it, through the sqlite3 command when it does not, and as a last resort the list is rebuilt
 * from session_index.jsonl, which has ids and titles but no rollout paths or sources.
 *
 * Every function here blocks. In the extension they run in a worker thread (src/codex-worker.js) and the extension host
 * reads what src/codex-reader.js keeps of their results; only tests and the worker call them directly.
 */
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** A thread id as Codex writes it: hex with hyphens, UUID-shaped. */
const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let override = '';
/** Point every lookup at another CODEX_HOME (the worker thread, and the tests). Empty restores the default. */
function setCodexHome(dir) { override = dir ? String(dir) : ''; closeAll(); }

/** CODEX_HOME as Codex resolves it: the environment variable when set, ~/.codex otherwise. */
function codexHome() {
  if (override) return override;
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/*
 * The state database. Codex numbers it by schema generation (state_5.sqlite today), so the highest number present is
 * the one in use; an older one left behind by a migration is never newer than the live one.
 */
function stateDbPath(home = codexHome()) { return newestDb(home, 'state'); }
/* The database of thread goals, numbered the same way (goals_1.sqlite today). */
function goalsDbPath(home = codexHome()) { return newestDb(home, 'goals'); }
/*
 * newestDb() answers are kept by home and stem until the home folder's change time moves. Adding, removing or renaming
 * a file there moves it; writing inside a file does not.
 */
const newest = new Map();
function newestDb(home, stem) {
  let s;
  try { s = fs.statSync(home); } catch (_) { s = null; }
  const key = s ? [s.ino, s.mtimeMs, s.ctimeMs].join(':') : '';
  const which = `${home}\0${stem}`;
  const kept = newest.get(which);
  if (s && kept && kept.key === key) return kept.file;
  newest.delete(which);
  let names;
  try { names = fs.readdirSync(home); } catch (_) { return ''; }
  let best = '', bestN = -1;
  const re = new RegExp(`^${stem}_(\\d+)\\.sqlite$`);
  for (const n of names) {
    const m = re.exec(n);
    if (m && +m[1] > bestN) { bestN = +m[1]; best = n; }
  }
  const file = best ? path.join(home, best) : '';
  if (s && Date.now() - Math.max(s.mtimeMs, s.ctimeMs) >= SETTLED_MS) newest.set(which, { key, file });
  return file;
}

let sqlite = undefined;
function nodeSqlite() {
  if (sqlite !== undefined) return sqlite;
  try {
    // node:sqlite prints an ExperimentalWarning on first load in some Node versions; it is not ours to surface.
    const emit = process.emitWarning;
    process.emitWarning = () => {};
    try { sqlite = require('node:sqlite'); } finally { process.emitWarning = emit; }
  } catch (_) { sqlite = null; }
  return sqlite;
}

const open = new Map();
function closeAll() {
  for (const db of open.values()) { try { db.close(); } catch (_) { /* already closed */ } }
  open.clear();
  listed = null;
  backfill = null;
}

/*
 * Rows for one query, or null when the database cannot be read at all. `sql` takes no parameters: every value the
 * extension filters on is applied afterwards, so nothing from outside is ever spliced into the text.
 */
function query(sql, home = codexHome()) { return queryFile(stateDbPath(home), sql); }

function queryFile(file, sql) {
  if (!file) return null;
  const lib = nodeSqlite();
  if (lib && lib.DatabaseSync) {
    try {
      let db = open.get(file);
      if (!db) { db = new lib.DatabaseSync(file, { readOnly: true }); open.set(file, db); }
      return db.prepare(sql).all().map((r) => ({ ...r }));
    } catch (_) {
      const db = open.get(file);
      open.delete(file);
      try { if (db) db.close(); } catch (_) { /* nothing to close */ }
    }
  }
  try {
    const out = cp.execFileSync('sqlite3', ['-readonly', '-json', file, sql],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 });
    return out.trim() ? JSON.parse(out) : [];
  } catch (_) { return null; }
}

/*
 * Where a thread came from. Codex writes `source` either as a plain word (vscode, cli, exec, ...) for a thread a person
 * started, or as JSON for one Codex started itself: a sub-agent ({"subagent":{"thread_spawn":{...}}}) or a review of
 * an approval request ({"subagent":{"other":"guardian"}}).
 */
function sourceKind(source, threadSource) {
  if (threadSource === 'guardian_review') return { kind: 'guardian' };
  if (threadSource === 'subagent') {
    let spawn = null;
    try { spawn = JSON.parse(source).subagent.thread_spawn || null; } catch (_) { /* not JSON */ }
    return { kind: 'subagent', parent: spawn && spawn.parent_thread_id || '', nickname: spawn && spawn.agent_nickname || '' };
  }
  const s = String(source || '');
  if (s.startsWith('{')) {
    try {
      const j = JSON.parse(s);
      if (j && j.subagent) {
        if (j.subagent.other === 'guardian') return { kind: 'guardian' };
        const spawn = j.subagent.thread_spawn || {};
        return { kind: 'subagent', parent: spawn.parent_thread_id || '', nickname: spawn.agent_nickname || '' };
      }
    } catch (_) { /* fall through */ }
    return { kind: 'other' };
  }
  // `exec` is `codex exec`: a run nobody watches, the counterpart of `claude -p`.
  if (s === 'exec') return { kind: 'background', origin: s };
  return { kind: 'user', origin: s };
}

const THREAD_COLUMNS = ['id', 'rollout_path', 'created_at', 'updated_at', 'created_at_ms', 'updated_at_ms', 'source',
  'thread_source', 'cwd', 'title', 'name', 'preview', 'first_user_message', 'tokens_used', 'model', 'reasoning_effort',
  'archived', 'archived_at', 'is_pinned', 'thread_section_id', 'git_branch', 'cli_version', 'originator'];

/*
 * The open connection to `file` and its current data_version, or null when node:sqlite is missing. SQLite reports a new
 * data_version on a connection once another connection, in any process, has committed to the database since the last
 * time it asked.
 */
function dataVersion(file) {
  const lib = nodeSqlite();
  if (!file || !lib || !lib.DatabaseSync) return null;
  try {
    let db = open.get(file);
    if (!db) { db = new lib.DatabaseSync(file, { readOnly: true }); open.set(file, db); }
    const r = db.prepare('pragma data_version').get();
    return r && Number.isFinite(+r.data_version) ? { db, value: +r.data_version } : null;
  } catch (_) { return null; }
}

/* The last list listThreads read from the database: the file, the connection and its data_version just before, and
   the index's stamp (indexNames). */
let listed = null;

/*
 * The name session_index.jsonl gives each thread: id -> thread_name; where an id has several lines, the last wins.
 * Codex writes the title it generates for a conversation, and a name the user gives it, both here and in the database's
 * `name` column; a thread whose row lost its `name` still has it here.
 */
let indexRead = null;
function indexNames(home) {
  const file = path.join(home, 'session_index.jsonl');
  let key = '';
  try { const s = fs.statSync(file); key = `${file}:${s.size}:${s.mtimeMs}`; } catch (_) { return { key: '', names: new Map(), times: new Map() }; }
  if (indexRead && indexRead.key === key) return indexRead;
  const names = new Map(), times = new Map();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (_) { return { key: '', names, times }; }
  for (const line of text.split('\n')) {
    let r;
    try { r = JSON.parse(line); } catch (_) { continue; }
    if (!r || !THREAD_ID.test(String(r.id || '')) || typeof r.thread_name !== 'string') continue;
    names.set(r.id, r.thread_name);
    times.set(r.id, Date.parse(r.updated_at) || 0);
  }
  indexRead = { key, names, times };
  return indexRead;
}

/*
 * Every thread, newest first, each with `kind` added (see sourceKind) and times in milliseconds. Null when neither the
 * database nor the index could be read. Columns a given Codex build lacks are left out of the query rather than failing
 * it. While the database's data_version on that connection and the index are unchanged, the list read last is returned
 * again. Each thread in it is a fresh copy, because callers add fields to the threads.
 */
/* The list read last while the database and the index are unchanged, else null; with what it was checked against. */
function keptList(home) {
  const file = stateDbPath(home);
  const version = dataVersion(file);
  const index = indexNames(home);
  const fresh = version && listed && listed.file === file && listed.db === version.db && listed.value === version.value && listed.index === index.key;
  return { kept: fresh ? listed : null, file, version, index };
}

function listThreads(home = codexHome()) {
  const { kept, file, version, index } = keptList(home);
  if (kept) return kept.threads.map((t) => ({ ...t }));
  listed = null;
  const info = query("select name from pragma_table_info('threads')", home);
  if (info && info.length) {
    const have = new Set(info.map((r) => r.name));
    const cols = THREAD_COLUMNS.filter((c) => have.has(c));
    const rows = query(`select ${cols.join(', ')} from threads`, home);
    if (rows) {
      const named = (r) => (String(r.name || '').trim() || !index.names.get(String(r.id || '')) ? r : { ...r, name: index.names.get(String(r.id)) });
      const threads = rows.map((r) => ({ ...normalizeThread(named(r)), namedMs: index.times.get(String(r.id || '')) || 0 }))
        .sort((a, b) => b.updatedMs - a.updatedMs);
      if (version && open.get(file) === version.db) {
        listed = { file, db: version.db, value: version.value, index: index.key, threads: threads.map((t) => ({ ...t })),
          rollouts: new Map(threads.map((t) => [t.id, t.rollout])) };
      }
      return threads;
    }
  }
  return threadsFromIndex(home);
}

function normalizeThread(r) {
  const ms = (msv, sec) => (Number.isFinite(+msv) && +msv > 0 ? +msv : Number.isFinite(+sec) ? +sec * 1000 : 0);
  const k = sourceKind(r.source, r.thread_source);
  return {
    id: String(r.id || ''),
    rollout: r.rollout_path ? String(r.rollout_path) : '',
    createdMs: ms(r.created_at_ms, r.created_at),
    updatedMs: ms(r.updated_at_ms, r.updated_at),
    source: String(r.source || ''),
    kind: k.kind,
    parent: k.parent || '',
    nickname: k.nickname || '',
    cwd: String(r.cwd || ''),
    title: titleOf(r),
    /* Whether Codex has a name for it, made up from the first message or given since; the title is otherwise the
       start of that message. When it was set, from session_index.jsonl, is namedMs (listThreads). */
    named: !!String(r.name || '').trim(),
    tokens: +r.tokens_used || 0,
    model: r.model || '',
    effort: r.reasoning_effort || '',
    archived: !!+r.archived,
    /* archived_at is in seconds, as Codex writes it when it archives a thread; 0 when it is not set. */
    archivedMs: Number.isFinite(+r.archived_at) && +r.archived_at > 0 ? +r.archived_at * 1000 : 0,
    pinned: !!+r.is_pinned,
    section: r.thread_section_id || '',
    branch: r.git_branch || '',
    originator: r.originator || '',
  };
}

/* The title Codex shows: a name the user gave, else the generated title, else the start of the first message. */
function titleOf(r) {
  for (const k of ['name', 'title', 'preview', 'first_user_message']) {
    const v = String(r[k] || '').replace(/\s+/g, ' ').trim();
    if (v) return v.length > 120 ? v.slice(0, 119) + '…' : v;
  }
  return '';
}

function threadsFromIndex(home) {
  let text;
  try { text = fs.readFileSync(path.join(home, 'session_index.jsonl'), 'utf8'); } catch (_) { return null; }
  const byId = new Map();
  for (const line of text.split('\n')) {
    let r;
    try { r = JSON.parse(line); } catch (_) { continue; }
    if (!r || !THREAD_ID.test(String(r.id || ''))) continue;
    const t = Date.parse(r.updated_at) || 0;
    byId.set(r.id, { id: r.id, rollout: '', createdMs: t, updatedMs: t, source: '', kind: 'user', parent: '',
      nickname: '', cwd: '', title: String(r.thread_name || ''), named: !!String(r.thread_name || '').trim(), namedMs: t, tokens: 0, model: '', effort: '', archived: false,
      archivedMs: 0, pinned: false, section: '', branch: '', originator: '' });
  }
  return [...byId.values()].sort((a, b) => b.updatedMs - a.updatedMs);
}

/** Sections the user sorted threads into: id -> name. */
function sections(home = codexHome()) {
  const rows = query('select id, name from thread_sections', home) || [];
  return new Map(rows.map((r) => [String(r.id), String(r.name || '')]));
}

/*
 * Each thread's goal: id -> { status, objective, tokenBudget, tokensUsed }. The database spells a status in snake case
 * (budget_limited); it is given here as the app-server names it (budgetLimited), which is what the commands send back.
 */
function goals(home = codexHome()) {
  const rows = queryFile(goalsDbPath(home), 'select thread_id, objective, status, token_budget, tokens_used from thread_goals') || [];
  const camel = (s) => String(s || '').replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  return new Map(rows.map((r) => [String(r.thread_id), { status: camel(r.status), objective: String(r.objective || ''),
    tokenBudget: Number.isFinite(+r.token_budget) && r.token_budget !== null ? +r.token_budget : null, tokensUsed: +r.tokens_used || 0 }]));
}

/*
 * Whether Codex has filled its state database from the rollouts on disk. Codex builds the database when its app-server
 * first starts in a home and records the pass in backfill_state; until its row says complete, a conversation it has
 * not reached is missing from the threads table or not yet marked archived. Every Codex this extension supports
 * creates that table first and writes its row later, so a database without the table or without a row is one Codex is
 * still building, and does not count as filled. The table is looked up first because a failed query closes the
 * connection that the cached thread list depends on. backfillDone is called on every poll, so while the database's
 * data_version on that connection is unchanged, it returns the last answer again, as listThreads does.
 */
let backfill = null;
function backfillDone(home = codexHome()) {
  const file = stateDbPath(home);
  if (!file) return false;
  const version = dataVersion(file);
  if (version && backfill && backfill.file === file && backfill.db === version.db && backfill.value === version.value) return backfill.done;
  backfill = null;
  const table = queryFile(file, "select name from sqlite_master where type = 'table' and name = 'backfill_state'");
  let done = false;
  if (table && table.length) {
    const rows = queryFile(file, 'select status from backfill_state');
    done = !rows || (rows.length > 0 && rows.every((r) => String(r.status) === 'complete'));
  }
  if (version && open.get(file) === version.db) backfill = { file, db: version.db, value: version.value, done };
  return done;
}

/** Threads with something the user has not read: thread id -> first unread turn id ('' for the whole thread). */
function unreadThreads(home = codexHome()) {
  const rows = query('select thread_id, first_unread_turn from thread_read_receipts where first_unread_turn is not null', home);
  return new Map((rows || []).map((r) => [String(r.thread_id), String(r.first_unread_turn || '')]));
}

/*
 * Reading the end of a rollout. Rollouts are append-only and can reach hundreds of megabytes, and what the extension
 * needs is near the end, so a read goes backwards in windows that grow fourfold, up to TAIL_MAX.
 */
const TAIL_START = 64 * 1024;
const TAIL_MAX = 4 * 1024 * 1024;

/*
 * Codex compresses a rollout untouched for a week into <name>.jsonl.zst and removes the plain file, while the state
 * database keeps naming the plain one. So a rollout exists if either does, and a compressed one is read whole through
 * zstd when this Node has it (Node 22.15 and later; VS Code's is newer), up to COMPRESSED_MAX.
 */
const COMPRESSED_MAX = 64 << 20;
/* What one compressed rollout may grow to when read. zstd compresses these files tenfold or more, so the input limit
   alone does not bound the memory a read takes. */
const DECOMPRESSED_MAX = 256 << 20;
function existingRollout(file) {
  if (!file) return '';
  if (fs.existsSync(file)) return file;
  if (fs.existsSync(file + '.zst')) return file + '.zst';
  return '';
}
/* The whole text of a compressed rollout, or null when it cannot be read. */
function compressedText(file) {
  const zlib = require('zlib');
  if (typeof zlib.zstdDecompressSync !== 'function') return null;
  try {
    if (fs.statSync(file).size > COMPRESSED_MAX) return null;
    return zlib.zstdDecompressSync(fs.readFileSync(file), { maxOutputLength: DECOMPRESSED_MAX }).toString('utf8');
  } catch (_) { return null; }
}
/* The complete lines in the last `limit` characters of a rollout's text, newest first. */
function textTail(text, limit) {
  if (text === null) return [];
  const cut = Math.max(0, text.length - limit);
  const tail = cut ? text.slice(text.indexOf('\n', cut) + 1) : text;
  return tail.split('\n').filter((l) => l.trim()).reverse();
}
function compressedLines(file, limit) { return textTail(compressedText(file), limit); }

/** The complete lines in the last `limit` bytes of `file`, newest first. A line that starts before that point is left out. */
function tailLines(file, limit = TAIL_START) {
  const real = existingRollout(file);
  if (real && real.endsWith('.zst')) return compressedLines(real, limit);
  if (real) file = real;
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (_) { return []; }
  try {
    const size = fs.fstatSync(fd).size;
    const want = Math.min(size, limit);
    const start = size - want;
    const buf = Buffer.alloc(want);
    fs.readSync(fd, buf, 0, want, start);
    let text = buf.toString('utf8');
    if (start > 0) {
      const nl = text.indexOf('\n');
      text = nl < 0 ? '' : text.slice(nl + 1);
    }
    return text.split('\n').filter((l) => l.trim()).reverse();
  } catch (_) { return []; } finally { try { fs.closeSync(fd); } catch (_) { /* closed */ } }
}

function fileSize(file) { try { return fs.statSync(existingRollout(file) || file).size; } catch (_) { return 0; } }

/** The first line of a rollout: session_meta, with the thread's source, cwd and originator. */
function sessionMeta(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch (_) { return null; }
  try {
    const buf = Buffer.alloc(256 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const text = buf.slice(0, n).toString('utf8');
    const nl = text.indexOf('\n');
    const row = JSON.parse(nl >= 0 ? text.slice(0, nl) : text);
    return row && row.type === 'session_meta' ? row.payload || null : null;
  } catch (_) { return null; } finally { try { fs.closeSync(fd); } catch (_) { /* closed */ } }
}

/*
 * What the end of a rollout says about its thread: whether a turn is running, and the figures of the turn that ran
 * last. Read newest first; each fact is taken from the newest line that carries it, and the walk stops once the start
 * of the latest turn has been seen, because nothing before it changes the answer. The one exception is `context` (and
 * `tokens` with it): a turn has none of its own before its first model call, so it is looked for further back.
 *
 *   working        a task_started with no task_complete or turn_aborted after it
 *   turnId, startedMs, endedMs, durationMs
 *   context        { used, window } from the newest token_count
 *   tokens         what the whole thread has spent, from the same record
 *   model, effort  from the newest turn_context
 *   fullAccess     from the same record: true when it neither asks for approval (approval_policy never) nor runs
 *                  commands in a sandbox (sandbox_policy danger-full-access), Codex's Full access; false otherwise;
 *                  null when no turn_context was read
 *   autoReview     from the same record: true when Codex's auto-review, not the user, decides its approval requests
 *                  (approvals_reviewer auto_review)
 *   lastTool       { name, startedMs, endedMs } of the newest tool call, for the working line
 *   error          the newest task_complete's error, if it failed
 *   askedMs        when the conversation last asked the user something with request_user_input_async, if no message
 *                  of the user's came after it; 0 otherwise. That question has no app-server request. Its answer is a
 *                  user message, sent into the turn while it runs or opening a later one; only a message of the
 *                  user's answers it
 *   lastEndedMs    when the latest finished turn ended, kept while a later turn runs; 0 if no turn ended in these lines
 *   lastUserMs     when the user's last message was sent (src/user-times.js typedByUser, and src/sent-by.js sentBy
 *                  'user'), 0 if none is in these lines
 *   lastTurnByUser false when the latest turn has ended and does not count as the user's (src/sent-by.js byUserOf);
 *                  true otherwise. A Stop hook's prompt does not count as a message. When the turn's start is further
 *                  back than the lines read, the messages that were read decide it, as in Claude Code Plus
 *                  (lastTurnByUser in its src/relay.js).
 *
 * lastEndedMs and lastUserMs can be older than the latest turn's start, so the walk keeps going back for them.
 */
const { sentBy, byUserOf } = require('./sent-by');
/* Codex's question that does not wait: the tool returns at once and the card stays on the page. */
const ASYNC_QUESTION = 'request_user_input_async';
/* What the page sends when the user answers that card while the turn still runs: a user message of this block alone. */
const QUESTION_REPLY = /^\s*<send_user_message_question_reply>/;

/* The client id and text of a message sent into a turn: a user_message event, or, in a rollout written with item
   events, a UserMessage item. */
const sentOf = (p) => (p.type === 'user_message' ? [String(p.client_id || ''), String(p.message || '')]
  : [String(p.item.client_id || ''), (Array.isArray(p.item.content) ? p.item.content : []).map((c) => (c && typeof c.text === 'string' ? c.text : '')).join('')]);

function rolloutState(file, lines = null) {
  if (!lines) {
    const size = fileSize(file);
    /* A compressed rollout is decompressed once, and each window is cut from that text. */
    const real = existingRollout(file);
    const text = real && real.endsWith('.zst') ? compressedText(real) : undefined;
    /* A compaction writes the new history as one long line, which a tail cuts and drops, and the context and the user's
       last message can be older than that line. */
    for (let limit = TAIL_START; ; limit *= 4) {
      const st = rolloutState(file, text === undefined ? tailLines(file, limit) : textTail(text, limit));
      if ((st.startedMs && st.model && st.context && st.lastUserMs) || limit >= size || limit >= TAIL_MAX) return st;
    }
  }
  return walk(lines).st;
}

/* rolloutState() of `lines`, with what the walk saw on the way: an end of a turn, and a message of the user's. */
function walk(lines) {
  const st = { working: false, turnId: '', startedMs: 0, endedMs: 0, durationMs: 0, context: null, tokens: null, model: '', effort: '', fullAccess: null, autoReview: false,
    lastTool: null, error: '', lastActivityMs: 0, aborted: false, askedMs: 0, lastEndedMs: 0, lastUserMs: 0, lastTurnByUser: true };
  let sawEnd = false, pastStart = false, replied = false;
  const sentIn = [];
  /* Not required at the top: src/user-times.js requires this module while it loads. */
  const { typedByUser, textOf } = require('./user-times');
  const usersOwn = (text) => typedByUser(text) && sentBy('', text) === 'user';
  const before = () => !st.context || !st.lastEndedMs || !st.lastUserMs;
  const usage = (info) => {
    const last = info.last_token_usage || {};
    const used = +last.input_tokens || 0;
    if (used) st.context = { used, window: +info.model_context_window || 0 };
    // The same record carries what the whole thread has spent, so it costs nothing more to keep.
    const total = info.total_token_usage || {};
    if (!st.tokens && +total.total_tokens) {
      st.tokens = { total: +total.total_tokens || 0, input: +total.input_tokens || 0, output: +total.output_tokens || 0,
        cached: +total.cached_input_tokens || 0, reasoning: +total.reasoning_output_tokens || 0 };
    }
  };
  for (const line of lines) {
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    if (!row || typeof row !== 'object') continue;
    const at = Date.parse(row.timestamp) || 0;
    if (!st.lastActivityMs && at) st.lastActivityMs = at;
    const p = row.payload && typeof row.payload === 'object' ? row.payload : {};
    const ends = row.type === 'event_msg' && (p.type === 'task_complete' || p.type === 'turn_aborted');
    if (ends && !st.lastEndedMs) st.lastEndedMs = p.completed_at ? p.completed_at * 1000 : at;
    if (!st.lastUserMs && row.type === 'response_item' && p.type === 'message' && p.role === 'user' && usersOwn(textOf(p))) st.lastUserMs = at;
    /* A message of the user's found here is later than the question, so the question was answered. The question can be
       in an earlier turn than the latest. */
    if (row.type === 'response_item' && p.type === 'message' && p.role === 'user') {
      const text = textOf(p);
      if (QUESTION_REPLY.test(text) || usersOwn(text)) replied = true;
    } else if (row.type === 'event_msg' && (p.type === 'user_message' || (p.type === 'item_completed' && p.item && p.item.type === 'UserMessage'))) {
      if (sentBy(...sentOf(p)) === 'user') replied = true;
    }
    if (row.type === 'response_item' && p.type === 'function_call' && p.name === ASYNC_QUESTION && !st.askedMs && !replied) {
      st.askedMs = at;
    }
    if (pastStart) {
      if (row.type === 'event_msg' && p.type === 'token_count' && p.info && !st.context) usage(p.info);
      if (!before()) break;
      continue;
    }
    if (row.type === 'turn_context' && !st.model) {
      st.model = String(p.model || '');
      st.effort = String(p.effort || p.reasoning_effort || '');
      if (st.fullAccess === null) {
        st.fullAccess = p.approval_policy === 'never' && !!p.sandbox_policy && p.sandbox_policy.type === 'danger-full-access';
        st.autoReview = p.approvals_reviewer === 'auto_review';
      }
    } else if (row.type === 'event_msg') {
      if (p.type === 'token_count' && !st.context && p.info) {
        usage(p.info);
      } else if (sawEnd && !st.startedMs && (p.type === 'user_message' || (p.type === 'item_completed' && p.item && p.item.type === 'UserMessage'))) {
        /* A message sent into the turn is a user_message event, or, in a rollout written with item events, a
           UserMessage item. */
        const kind = sentBy(...sentOf(p));
        if (kind) sentIn.push(kind);
      } else if ((p.type === 'task_complete' || p.type === 'turn_aborted') && !sawEnd) {
        sawEnd = true;
        st.turnId = String(p.turn_id || '');
        st.endedMs = p.completed_at ? p.completed_at * 1000 : at;
        st.durationMs = +p.duration_ms || 0;
        st.aborted = p.type === 'turn_aborted';
        if (p.error) st.error = typeof p.error === 'string' ? p.error : JSON.stringify(p.error);
      } else if (p.type === 'task_started') {
        st.startedMs = p.started_at ? p.started_at * 1000 : at;
        if (!sawEnd) { st.working = true; st.turnId = String(p.turn_id || ''); }
        if (st.model && !before()) break;
        if (st.model) pastStart = true;
      }
    }
    if (row.type === 'response_item' && !st.lastTool) {
      if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'web_search_call') {
        st.lastTool = { name: String(p.name || p.type), startedMs: at, endedMs: 0, callId: String(p.call_id || '') };
      }
    }
  }
  if (st.lastTool && st.lastTool.callId) {
    for (const line of lines) {
      if (!line.includes(st.lastTool.callId) || !line.includes('_output')) continue;
      try {
        const row = JSON.parse(line);
        if (row.payload && /_output$/.test(row.payload.type || '')) { st.lastTool.endedMs = Date.parse(row.timestamp) || 0; break; }
      } catch (_) { /* skip */ }
    }
  }
  st.openCommandIds = openCommands(lines);
  st.openCommands = st.openCommandIds.length;
  st.lastTurnByUser = !(sawEnd && !st.working) || byUserOf(sentIn);
  return { st, sawEnd, replied };
}

/*
 * The state of a rollout that has grown by less than GROWN_MAX since `base.state` was read from it at `base.size`
 * bytes, which ended with a complete line: the last TAIL_START bytes walked again, with what they do not say carried
 * over from `base.state`. A rollout is only appended to, so a value in those lines is newer than the one carried over.
 * Null when the end alone cannot tell, which is when it holds the end of a turn and not its start.
 */
function grownState(file, base) {
  const lines = tailLines(file, TAIL_START);
  const { st: t, sawEnd, replied } = walk(lines);
  const b = base.state;
  const sawStart = !!t.startedMs;
  if (sawEnd && !sawStart) return null;
  const out = { ...t };
  if (!sawStart) {
    /* No turn started or ended in these lines: the latest turn is the one the base state knows. */
    for (const k of ['working', 'turnId', 'startedMs', 'endedMs', 'durationMs', 'aborted', 'error', 'lastTurnByUser']) out[k] = b[k];
    if (!t.lastTool && b.lastTool) {
      out.lastTool = { ...b.lastTool };
      if (!out.lastTool.endedMs && out.lastTool.callId) out.lastTool.endedMs = outputAt(lines, out.lastTool.callId);
    }
  }
  if (!t.model) Object.assign(out, { model: b.model, effort: b.effort, fullAccess: b.fullAccess, autoReview: b.autoReview });
  if (!t.context) out.context = b.context;
  if (!t.tokens) out.tokens = b.tokens;
  if (!t.lastUserMs) out.lastUserMs = b.lastUserMs;
  if (!t.lastEndedMs) out.lastEndedMs = b.lastEndedMs;
  if (!t.lastActivityMs) out.lastActivityMs = b.lastActivityMs;
  /* A question is answered by any message of the user's after it, so one in these lines clears an older question. */
  if (!t.askedMs && !replied) out.askedMs = b.askedMs;
  const { ended } = commandsIn(lines);
  out.openCommandIds = [...new Set([...t.openCommandIds, ...(b.openCommandIds || []).filter((id) => !ended.has(id))])];
  out.openCommands = out.openCommandIds.length;
  return out;
}

/* When the output of tool call `callId` was written, from `lines`; 0 if it is not in them. */
function outputAt(lines, callId) {
  for (const line of lines) {
    if (!line.includes(callId) || !line.includes('_output')) continue;
    try {
      const row = JSON.parse(line);
      if (row.payload && row.payload.call_id === callId && /_output$/.test(row.payload.type || '')) return Date.parse(row.timestamp) || 0;
    } catch (_) { /* skip */ }
  }
  return 0;
}

/* Whether the first `size` bytes of `file` end with a complete line. */
function endsLine(file, size) {
  if (!size) return true;
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(1);
    return fs.readSync(fd, b, 0, 1, size - 1) === 1 && b[0] === 0x0a;
  } catch (_) { return false; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (_) { /* closed */ } }
}

/*
 * rolloutState() of a rollout, taken from `cache` while the file has not changed since that state was read: the same
 * file, inode, size, modification time and change time. A rollout is only ever appended to, and Codex compresses one
 * into a new file, so an unchanged file gives the same state. A state is kept only once the file's change time is
 * SETTLED_MS old. File systems stamp times in ticks, so two changes within one tick can leave the same times; a change
 * made after that tick always gets a later change time, and unlike the modification time the change time cannot be set
 * back. The coarsest tick in use is FAT's, two seconds. `cache` keeps at most STATES_KEPT rollouts and drops the least
 * recently used first.
 */
const SETTLED_MS = 2000;
const STATES_KEPT = 500;
/* How much a rollout may have grown since its last state for that state to be carried over (grownState). Half the
   window read, so the line the growth starts with is whole in it. */
const GROWN_MAX = TAIL_START / 2;
function cachedRolloutState(file, cache, now = Date.now()) {
  const real = existingRollout(file);
  let s;
  try { s = fs.statSync(real || file); } catch (_) { cache.delete(file); return rolloutState(file); }
  const key = [real, s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':');
  const kept = cache.get(file);
  if (kept && kept.key === key) {
    cache.delete(file);
    cache.set(file, kept);
    return structuredClone(kept.state);
  }
  /* A rollout being written changes on every look; the last state of the same file is carried over while it grows. */
  const b = kept && kept.base;
  let state = null;
  if (b && real && !real.endsWith('.zst') && b.real === real && b.ino === s.ino && s.size >= b.size && s.size - b.size < GROWN_MAX
    && endsLine(real, b.size)) {
    try { state = grownState(real, b); } catch (_) { state = null; }
  }
  if (!state) state = rolloutState(file);
  cache.delete(file);
  const settled = now - Math.max(s.mtimeMs, s.ctimeMs) >= SETTLED_MS;
  cache.set(file, { key: settled ? key : '', state: settled ? structuredClone(state) : null,
    base: real && !real.endsWith('.zst') ? { real, ino: s.ino, size: s.size, state: structuredClone(state) } : null });
  while (cache.size > STATES_KEPT) cache.delete(cache.keys().next().value);
  return state;
}

/*
 * The call ids of the commands in `lines` (newest first) that were still running when Codex last reported on them and
 * have no end recorded since. Codex reports such a command with "Process running with session ID <n>". On Linux it
 * writes an item_completed for it when the process exits, even after the turn has ended; Codex on macOS and Windows
 * writes nothing then (seen in the window test, test/vscode/ui.js). An app-server that exits kills its commands without
 * writing anything either. So a command listed here may have ended: src/codex-source.js uses the list only when /proc is
 * not available, and leaves out the commands this window's app-server has reported on.
 */
const STILL_RUNNING = 'Process running with session ID';
function openCommands(lines) { return commandsIn(lines).open; }
/* openCommands() of `lines`, and the ids of the commands whose end they record. */
function commandsIn(lines) {
  const ended = new Set();
  const open = [];
  for (const line of lines) {
    const start = line.includes(STILL_RUNNING);
    if (!start && !line.includes('"item_completed"')) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    const p = (row && row.payload) || {};
    if (row.type === 'event_msg' && p.type === 'item_completed' && p.item && p.item.type === 'CommandExecution') {
      if (!/progress/i.test(String(p.item.status || ''))) ended.add(String(p.item.id || ''));
    } else if (start && row.type === 'response_item' && p.type === 'function_call_output' && !ended.has(String(p.call_id || ''))) {
      const text = typeof p.output === 'string' ? p.output : JSON.stringify(p.output || '');
      if (text.includes(STILL_RUNNING)) open.push(String(p.call_id || ''));
    }
  }
  return { open, ended };
}

/** The rollout of one thread: from the database when it knows, else by searching sessions/ for the id. */
function rolloutOf(id, home = codexHome(), threads = null) {
  if (!THREAD_ID.test(String(id || ''))) return '';
  let known = '';
  /* The kept list is looked up by id rather than copied whole, as listThreads() would. */
  const kept = threads ? null : keptList(home).kept;
  if (kept) known = kept.rollouts.get(id) || '';
  else {
    const t = (threads || listThreads(home) || []).find((x) => x.id === id);
    known = (t && t.rollout) || '';
  }
  if (known && existingRollout(known)) return known;
  return findRollout(id, home);
}

function findRollout(id, home) {
  const root = path.join(home, 'sessions');
  const walk = (dir, depth) => {
    let names;
    try { names = fs.readdirSync(dir).sort().reverse(); } catch (_) { return ''; }
    for (const n of names) {
      const p = path.join(dir, n);
      if (depth === 3) { if (n.endsWith(id + '.jsonl')) return p; if (n.endsWith(id + '.jsonl.zst')) return p.slice(0, -4); continue; }
      const hit = walk(p, depth + 1);
      if (hit) return hit;
    }
    return '';
  };
  return walk(root, 0);
}

/*
 * Whether any file under the folders Codex keeps rollouts in still carries this thread's id in its name: sessions/,
 * and archived_sessions/, where archiving moves one. Asked before anything of a conversation's is deleted, and so it
 * looks by name rather than at the path the state database holds, which can lag a move, and it counts every form a
 * rollout takes (plain, compressed, or paginated) as the conversation still being there. A folder that is there and
 * cannot be read counts the same way, since it may hold the rollout; only a folder that is not there holds none.
 */
function rolloutExists(id, home = codexHome()) {
  if (!THREAD_ID.test(String(id || ''))) return false;
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return !!e && e.code !== 'ENOENT' && e.code !== 'ENOTDIR'; }
    for (const e of entries) {
      if (e.name.includes(id)) return true;
      if (e.isDirectory() && depth < 5 && walk(path.join(dir, e.name), depth + 1)) return true;
    }
    return false;
  };
  return walk(path.join(home, 'sessions'), 0) || walk(path.join(home, 'archived_sessions'), 0);
}

module.exports = {
  existingRollout, THREAD_ID, THREAD_COLUMNS, COMPRESSED_MAX, DECOMPRESSED_MAX, codexHome, setCodexHome, stateDbPath, goalsDbPath, query, listThreads, sourceKind, sections, goals, backfillDone, unreadThreads, tailLines,
  sessionMeta, rolloutState, cachedRolloutState, rolloutOf, rolloutExists, closeAll, ASYNC_QUESTION, SETTLED_MS, STATES_KEPT, sentOf,
  GROWN_MAX, openCommandsOf: openCommands };
