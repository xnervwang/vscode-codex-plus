// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Looks up the supervisor whose session id a message's first line gives, for the badge Codex's page draws on that
 * message (src/page/codex-extras-page.js markSupervisors): its title, and the agent whose conversation the badge's
 * link opens. The supervisor is looked for among the ones Agent Plus lists for the
 * conversation the message is in (stewardsOf, feature 'stewardList'), and then among every agent's conversations
 * (allConversations), which Agent Plus fills only while something listens to it, as Codex Plus does while
 * codexPlus.conversationLinks is on (src/convo-links.js).
 */
const { coreHas } = require('./core-link');

const SOURCE_ID = 'codex';
const OPEN = 'agentPlus.openConversation';
const MAX_ID = 200;
const MAX_TITLE = 200;
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function createSupervisors({ core = null, links = null, exec = async () => {}, log = () => {} } = {}) {
  /* Supervisor `id` of conversation `thread` as { sourceId, sessionId, title, cwd }, or null. */
  function named(thread, id) {
    const want = String(id || '').toLowerCase();
    if (!core || !want || want.length > MAX_ID) return null;
    const same = (c) => c && typeof c.sessionId === 'string' && c.sessionId.toLowerCase() === want && typeof c.sourceId === 'string' && c.sourceId;
    if (thread && coreHas(core, 'stewardList') && typeof core.stewardsOf === 'function') {
      let list = [];
      try { list = core.stewardsOf(SOURCE_ID, String(thread)); } catch (e) { log(`asking Agent Plus for the supervisors of ${thread}: ${(e && e.message) || e}`); }
      const s = (Array.isArray(list) ? list : []).find(same);
      if (s) return { sourceId: text(s.sourceId, MAX_ID), sessionId: s.sessionId, title: text(s.title, MAX_TITLE), cwd: '' };
    }
    if (coreHas(core, 'allConversations') && typeof core.allConversations === 'function') {
      let all = [];
      try { all = core.allConversations(); } catch (_) { all = []; }
      const c = (Array.isArray(all) ? all : []).find(same);
      if (c) return { sourceId: text(c.sourceId, MAX_ID), sessionId: c.sessionId, title: text(c.title, MAX_TITLE), cwd: text(c.cwd, 4096) };
    }
    return null;
  }

  /* Whether `sourceId`:`sessionId` is among the supervisors Agent Plus lists for conversation `thread`. */
  function isSupervisor(thread, sourceId, sessionId) {
    if (!core || !thread || !coreHas(core, 'stewardList') || typeof core.stewardsOf !== 'function') return false;
    let list = [];
    try { list = core.stewardsOf(SOURCE_ID, String(thread)); } catch (_) { list = []; }
    return (Array.isArray(list) ? list : []).some((s) => s && s.sourceId === sourceId && s.sessionId === sessionId);
  }

  /* The titles for the page: session id -> title, '' where none is known, so the page keeps the line's own. */
  const titles = (thread, ids) => {
    const out = {};
    for (const id of ids) { const s = named(thread, id); out[String(id).toLowerCase()] = s ? s.title : ''; }
    return out;
  };

  /* Opens supervisor `id` in its own agent. If Agent Plus does not name it yet, openSession waits for it among every
     agent's conversations (src/convo-links.js). Resolves to whether it was opened. */
  async function open(thread, id) {
    const s = named(thread, id);
    if (s) {
      await exec(OPEN, { sourceId: s.sourceId, sessionId: s.sessionId, title: s.title, cwd: s.cwd });
      return true;
    }
    return !!(links && typeof links.openSession === 'function' && await links.openSession(String(id || '')));
  }

  /* Calls `fn` when Agent Plus's supervisors change. */
  function onChange(fn) {
    if (!core || typeof core.onDidChangeStewards !== 'function') return { dispose() {} };
    try { return core.onDidChangeStewards(fn) || { dispose() {} }; } catch (e) {
      log(`listening for Agent Plus's supervisors: ${(e && e.message) || e}`);
      return { dispose() {} };
    }
  }

  /* The supervisor that leads conversation `thread`, or null (src/steward-files.js). */
  function leadOf(thread) {
    if (!core || !thread) return null;
    const ok = (s) => (s && typeof s.sourceId === 'string' && s.sourceId && typeof s.sessionId === 'string' && s.sessionId
      ? { sourceId: s.sourceId, sessionId: s.sessionId } : null);
    try {
      if (coreHas(core, 'stewardList') && typeof core.stewardsOf === 'function') {
        const list = core.stewardsOf(SOURCE_ID, String(thread));
        return ok((Array.isArray(list) ? list : []).find((s) => s && s.lead === true));
      }
      if (coreHas(core, 'stewards') && typeof core.stewardOf === 'function') return ok(core.stewardOf(SOURCE_ID, String(thread)));
    } catch (e) { log(`asking Agent Plus who leads ${thread}: ${(e && e.message) || e}`); }
    return null;
  }

  return { named, titles, open, onChange, leadOf, isSupervisor };
}

module.exports = { createSupervisors };
