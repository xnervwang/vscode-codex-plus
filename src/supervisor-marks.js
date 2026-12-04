// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which Codex conversations are supervisors, for the crown after their titles in Agent Plus's list (a conversation's
 * `steward`) and on their tabs. The supervisors' table is Claude Code Plus's stewards.json (Agent Plus's
 * docs/protocol.md, "Conversation keys and the supervisors' table"). A Codex conversation is a supervisor when the table
 * has an entry under its key, codex:<thread>, that looks after a conversation or has "All, including new ones" or "New
 * conversations" on, as steward_table.is_steward decides in the work plan plugin. Tables older than version 5 cannot
 * name a Codex conversation as a supervisor. The file is read again only when its size or modification time changes.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_NAME = 'agent-work-plan-claude-code-extras';
const FILE = 'stewards.json';
const PREFIX = 'codex:';
const FIRST_VERSION = 5;

/* Where Claude Code Plus keeps the table, found as steward_table.claude_data_dir finds it. */
function tablePath(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'plugins', 'data', DATA_NAME, FILE);
}

/* The thread ids of the Codex supervisors in a parsed table. */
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

function createSupervisorMarks({ file = tablePath() } = {}) {
  let stamp = null;
  let ids = new Set();
  return {
    /* Reads the table again if the file changed; true when the set of supervisors changed. */
    refresh() {
      let now = '';
      try {
        const st = fs.statSync(file);
        now = `${st.size}:${st.mtimeMs}:${st.ino}`;
      } catch (_) { now = ''; }
      if (now === stamp) return false;
      let next = new Set();
      if (now) {
        try {
          next = supervisorsIn(JSON.parse(fs.readFileSync(file, 'utf8')));
        } catch (_) {
          /* Read again on the next call. */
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

module.exports = { createSupervisorMarks, supervisorsIn, tablePath };
