// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tells which Codex conversations are supervisors. Their titles get a crown in Agent Plus's list, which reads a
 * conversation's `steward`, and on their tabs. The supervisors' table is Claude Code Plus's stewards.json (Agent Plus's
 * docs/protocol.md, "Conversation keys and the supervisors' table"). A Codex conversation is a supervisor when the
 * table's entry for its key, codex:<thread>, looks after a conversation or has "All, including new ones" or "New
 * conversations" on. The work plan plugin's steward_table.is_steward decides the same way. A table older than version
 * 5, written by a build that knew only Claude Code supervisors, is read as having no Codex supervisors.
 *
 * The table is in Claude Code Plus's plugin data folder, which has two names; the one in use is found by the rule of
 * the work plan plugin's claude_data.py, whose names are read from that file rather than written here a second time.
 * Claude Code Plus can move the folder while this window is open, so the path is worked out again on every refresh,
 * and a new path counts as a changed file. The file is read again only when its path, size, modification time or
 * inode changes, or after a read that failed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const RULE = path.join(__dirname, '..', 'codex-plugin', 'agent-work-plan', 'hooks', 'claude_data.py');
const FILE = 'stewards.json';
const PREFIX = 'codex:';
const FIRST_VERSION = 5;

let names = null;

/* NAME, EARLIER_NAME and MARK as claude_data.py sets them, read once. Throws when the file or one of them is missing. */
function dataNames() {
  if (names) return names;
  const text = fs.readFileSync(RULE, 'utf8');
  const out = {};
  for (const key of ['NAME', 'EARLIER_NAME', 'MARK']) {
    const m = new RegExp(`^${key} = "([^"]+)"\\r?$`, 'm').exec(text);
    if (!m) throw new Error(`${RULE} sets no ${key}`);
    out[key] = m[1];
  }
  names = out;
  return names;
}

/* The data folder in use in `parent`, a <config>/plugins/data folder: the one of the new name when it holds MARK,
   otherwise the earlier one, as claude_data.folder_in decides. */
function folderIn(parent) {
  const { NAME, EARLIER_NAME, MARK } = dataNames();
  const next = path.join(parent, NAME);
  let marked = false;
  try { marked = fs.statSync(path.join(next, MARK)).isFile(); } catch (_) { marked = false; }
  return marked ? next : path.join(parent, EARLIER_NAME);
}

/* Where Claude Code Plus keeps the table now: stewards.json in the folder steward_table.claude_data_dir gives. */
function tablePath(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(folderIn(path.join(base, 'plugins', 'data')), FILE);
}

function supervisorsIn(data) {
  const out = new Set();
  if (!data || typeof data !== 'object' || !Number.isInteger(data.version) || data.version < FIRST_VERSION) return out;
  const entries = data.stewards && typeof data.stewards === 'object' ? data.stewards : {};
  for (const [key, e] of Object.entries(entries)) {
    if (!key.startsWith(PREFIX) || key.length === PREFIX.length || !e || typeof e !== 'object') continue;
    const manages = Array.isArray(e.manages) && e.manages.length > 0;
    if (manages || e.all === true || (typeof e.newSince === 'number' && e.newSince > 0)) out.add(key.slice(PREFIX.length));
  }
  return out;
}

/* `file` fixes the table's path; without it the path is tablePath(env), worked out on each refresh. */
function createSupervisorMarks({ file = null, env = process.env } = {}) {
  let stamp = null;
  let ids = new Set();
  return {
    refresh() {
      let where = '', now = '';
      try {
        where = file || tablePath(env);
        const st = fs.statSync(where);
        now = `${where}\n${st.size}:${st.mtimeMs}:${st.ino}`;
      } catch (_) { now = ''; }
      if (now === stamp) return false;
      let next = new Set();
      if (now) {
        try {
          next = supervisorsIn(JSON.parse(fs.readFileSync(where, 'utf8')));
        } catch (_) {
          stamp = null;
          return false;
        }
      }
      stamp = now;
      const same = next.size === ids.size && [...next].every((id) => ids.has(id));
      ids = next;
      return !same;
    },
    has(thread) { return ids.has(thread); },
  };
}

module.exports = { createSupervisorMarks, supervisorsIn, tablePath, dataNames };
