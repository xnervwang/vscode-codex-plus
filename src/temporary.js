// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Temporary conversations, which Agent Plus keeps out of its session list and deletes some minutes after they are
 * closed (its docs/protocol.md). Agent Plus keeps the list of which conversations are temporary; this extension draws
 * the hourglass before their tab titles and deletes a temporary conversation's own files when Agent Plus asks.
 *
 * Like the envelope, the hourglass is drawn by src/title-marks.js and never stored: a title typed in a rename box, or
 * one written while the conversation was temporary, is stripped of it wherever it stands. Only the hourglass: the
 * shared withoutMarks() would also take out a crown or a bell typed into a Codex title.
 */
const fs = require('fs');
const path = require('path');
const { HOURGLASS, withTemporary } = require('./title-marks');

const HOURGLASSES = new RegExp(`${HOURGLASS}[\\uFE0E\\uFE0F]?`, 'gu');

/** `title` without any hourglass, each run of spaces joined into one, the ends trimmed. */
function withoutTemporary(title) {
  return String(title == null ? '' : title).replace(HOURGLASSES, ' ').replace(/\s{2,}/g, ' ').trim();
}

/*
 * The folders the work plan plugin keeps for conversation `id` under $CODEX_HOME/scratch: one per working folder the
 * conversation was in, named as codex-plugin/agent-work-plan/hooks/plan_agent.py scratch_dir names it, with the id as
 * the last part. Every folder of that name is found, whatever its parent, so it does not matter how Codex's state
 * database records the conversation's working folder.
 */
function scratchDirsOf(codexHome, id) {
  const top = path.join(codexHome, 'scratch');
  let parents = [];
  try { parents = fs.readdirSync(top, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (_) { return []; }
  return parents.map((p) => path.join(top, p, id)).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (_) { return false; } });
}

/** Removes the folders scratchDirsOf finds, and returns each one it could not remove with the error. */
function removeScratch(codexHome, id) {
  const stuck = [];
  for (const d of scratchDirsOf(codexHome, id)) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { stuck.push(`${d}: ${(e && e.message) || e}`); }
  }
  return stuck;
}

/*
 * What this extension asks Agent Plus about temporary conversations, through the members `core` gives when its
 * features include 'temporary'. With an Agent Plus that lacks them, isTemporary is false for every id and add refuses.
 */
function createTemporary({ core = null, sourceId = 'codex', log = () => {} } = {}) {
  const has = () => !!(core && Array.isArray(core.features) && core.features.includes('temporary')
    && typeof core.isTemporary === 'function' && typeof core.addTemporary === 'function');
  return {
    has,
    isTemporary(id) { try { return has() && !!id && core.isTemporary(sourceId, String(id)) === true; } catch (_) { return false; } },
    ids() { try { return has() && typeof core.temporaryIds === 'function' ? [...(core.temporaryIds(sourceId) || [])].map(String) : []; } catch (_) { return []; } },
    /* Calls `fn` when an id joins or leaves the list for this source. Returns a disposable. */
    onDidChange(fn) {
      if (!has() || typeof core.onDidChangeTemporary !== 'function') return { dispose() {} };
      return core.onDidChangeTemporary((e) => { if (!e || e.sourceId === sourceId) fn(); });
    },
    /* Asks Agent Plus to take `id`, a conversation this extension has just begun as temporary. Resolves to { ok, reason }. */
    async add(id) {
      if (!has()) return { ok: false, reason: 'Agent Plus keeps no temporary conversations' };
      let r;
      try { r = await core.addTemporary(sourceId, String(id), { by: 'source' }); } catch (e) { r = { ok: false, reason: (e && e.message) || String(e) }; }
      const ok = !!(r && r.ok);
      log(ok ? `Agent Plus took ${id} as a temporary conversation` : `Agent Plus did not take ${id} as a temporary conversation: ${(r && r.reason) || 'no reason given'}`);
      return { ok, reason: ok ? '' : String((r && r.reason) || '') };
    },
  };
}

module.exports = { HOURGLASS, withTemporary, withoutTemporary, scratchDirsOf, removeScratch, createTemporary };
