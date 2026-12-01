// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * <id>.steward.json beside a Codex conversation's plan while a supervisor leads it, in the form OpenCode Agent Plus
 * keeps one in:
 *
 *   { format: 1, sourceId: 'codex', sessionId, stewards: [lead], lead: { sourceId, sessionId } }
 *
 * Agent Plus's injection hook reads it (managed() in inject-work-plan.py) and does not remind a conversation a
 * supervisor leads to rename itself. Agent Plus knows who leads which conversation (stewardsOf, which
 * src/supervisors.js leadOf asks). The hook runs in Codex's process, where that is not known, so this extension writes
 * the file for each top-level conversation a supervisor leads and removes it once none does. Whenever the list of
 * conversations or the supervisors change the extension looks again, and touches a file only when the conversation's
 * lead differs from the lead recorded in the file. It reads each file once and keeps only the recorded lead in memory.
 */
const fs = require('fs');
const path = require('path');

const SUFFIX = '.steward.json';
const FORMAT = 1;
const SOURCE_ID = 'codex';

const sameLead = (a, b) => (!a && !b) || (!!a && !!b && a.sourceId === b.sourceId && a.sessionId === b.sessionId);

function leadIn(file) {
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const l = d && d.lead;
    return l && typeof l.sourceId === 'string' && l.sourceId && typeof l.sessionId === 'string' && l.sessionId ? { sourceId: l.sourceId, sessionId: l.sessionId } : null;
  } catch (_) { return null; }
}

/* `dir()` is the plan directory, `leadOf(id)` the lead of conversation `id` as { sourceId, sessionId } or null. */
function createStewardFiles({ dir, leadOf, log = () => {} }) {
  const written = new Map();
  function sync(ids) {
    const d = dir();
    if (!d || !fs.existsSync(d)) return 0;
    let n = 0;
    for (const id of ids) {
      const file = path.join(d, `${id}${SUFFIX}`);
      if (!written.has(id)) written.set(id, leadIn(file));
      let lead = null;
      try { lead = leadOf(id) || null; } catch (_) { lead = null; }
      if (sameLead(written.get(id), lead)) continue;
      try {
        if (lead) {
          const tmp = `${file}.${process.pid}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify({ format: FORMAT, sourceId: SOURCE_ID, sessionId: id, stewards: [lead], lead }) + '\n');
          fs.renameSync(tmp, file);
        } else {
          fs.rmSync(file, { force: true });
        }
        written.set(id, lead);
        n++;
      } catch (e) { log(`the supervisor file of ${id}: ${(e && e.message) || e}`); }
    }
    return n;
  }
  return { sync, _written: written };
}

module.exports = { createStewardFiles, SUFFIX };
