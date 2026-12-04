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
 * 5, written by a build that knew only Claude Code supervisors, is read as having no Codex supervisors. The file is
 * read again only when its size, modification time or inode changes, or after a read that failed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_NAME = 'agent-work-plan-claude-code-extras';
const FILE = 'stewards.json';
const PREFIX = 'codex:';
const FIRST_VERSION = 5;

/* Where Claude Code Plus keeps the table: stewards.json in the directory steward_table.claude_data_dir gives. */
function tablePath(env = process.env) {
  const base = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(base, 'plugins', 'data', DATA_NAME, FILE);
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

function createSupervisorMarks({ file = tablePath() } = {}) {
  let stamp = null;
  let ids = new Set();
  return {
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
