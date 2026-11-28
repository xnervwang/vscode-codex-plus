// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Temporary conversations, which Agent Plus keeps out of its session list and deletes some minutes after they are
 * closed (its docs/protocol.md). Agent Plus keeps the list of which conversations are temporary; this extension draws
 * the hourglass before their tab titles and deletes a temporary conversation's own files when Agent Plus asks.
 *
 * The hourglass is drawn, never stored, like the envelope (src/title-marks.js, which draws it): a title typed in a
 * rename box, or one written while the conversation was temporary, is stripped of it wherever it stands. Only the
 * hourglass: the shared withoutMarks() would also take out a crown or a bell typed into a Codex title.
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
 * the last part. Every folder of that name is found, whatever its parent, so a conversation whose working folder is
 * recorded differently in Codex's state database still has its folder found.
 */
function scratchDirsOf(codexHome, id) {
  const top = path.join(codexHome, 'scratch');
  let parents = [];
  try { parents = fs.readdirSync(top, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (_) { return []; }
  return parents.map((p) => path.join(top, p, id)).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (_) { return false; } });
}

/** Removes the folders scratchDirsOf finds. Resolves to the folders that could not be removed, with why. */
function removeScratch(codexHome, id) {
  const stuck = [];
  for (const d of scratchDirsOf(codexHome, id)) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { stuck.push(`${d}: ${(e && e.message) || e}`); }
  }
  return stuck;
}

/*
 * What this extension asks Agent Plus about temporary conversations, through the members `core` gives when its
 * features include 'temporary'. With an Agent Plus that has none of them, nothing is temporary and adding one is refused.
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
