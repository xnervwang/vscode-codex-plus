// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus's own chat pages show Codex conversations in tabs of their own, beside Codex's panels. With this extension
 * installed they leave the Codex source to it and hand over their part through the core's chatPages() (Agent Plus's
 * docs/protocol.md): the conversations a chat tab of this window shows, a message sent into one as the user's,
 * bringing its tab to the front, and closing it.
 *
 * A conversation open only in such a tab has no Codex tab or sidebar here, yet this window counts it among the ones it
 * shows: in its window entry, for a supervisor's requests and for Agent Plus (src/codex-source.js). No one then opens it
 * in Codex's panel as well, which would run it in a second app-server. A supervisor's message, an answer sent from the
 * Answer view and a close go to its chat tab. A message the tab does not take because the conversation waits for an
 * approval or an answer comes back as not received, with unanswered: true.
 *
 * createChatPages({ core, sourceId }): core() gives Agent Plus's agentPlus interface, or null.
 */
const FEATURE = 'chatPages';
const NOT_SHOWN = 'no chat tab in this window shows the conversation';

function createChatPages({ core = () => null, sourceId = 'codex' } = {}) {
  const part = () => {
    let c = null;
    try { c = core(); } catch (_) { c = null; }
    if (!c || !Array.isArray(c.features) || !c.features.includes(FEATURE) || typeof c.chatPages !== 'function') return null;
    try { return c.chatPages(sourceId) || null; } catch (_) { return null; }
  };
  const sessions = () => {
    const p = part();
    if (!p) return [];
    try { return (p.sessions() || []).filter((x) => typeof x === 'string' && x); } catch (_) { return []; }
  };
  const shows = (id) => {
    const p = part();
    if (!p || typeof id !== 'string' || !id) return false;
    try { return p.shows(id) === true; } catch (_) { return false; }
  };
  const reveal = async (id) => {
    const p = part();
    if (!p || typeof p.reveal !== 'function') return false;
    try { return (await p.reveal(id)) === true; } catch (_) { return false; }
  };
  /* { outcome, reason }, with unanswered: true when the conversation waits and the message may be sent later. */
  const deliver = async (id, text) => {
    const p = part();
    if (!p) return { outcome: 'notReceived', reason: NOT_SHOWN };
    let r;
    try { r = await p.deliver(id, String(text || '')); } catch (e) { return { outcome: 'notReceived', reason: String((e && e.message) || e) }; }
    const out = { outcome: (r && r.outcome) || 'notReceived', reason: (r && r.reason) || '' };
    if (r && r.waiting === true) out.unanswered = true;
    return out;
  };
  /* A supervisor's --close: a busy conversation's tab only when the user confirmed it. */
  const close = async (id, confirmed) => {
    const p = part();
    if (!p) return { outcome: 'notReceived', reason: NOT_SHOWN };
    let r;
    try { r = await p.close(id, { confirmed: confirmed === true }); } catch (e) { return { outcome: 'uncertain', reason: 'closing the tab failed: ' + ((e && e.message) || e) }; }
    if (r && r.outcome === 'refused' && r.busy) {
      return { outcome: 'refused', reason: `busy: it is ${r.busy}; ask the user, and run --close --confirmed if they still want it closed` };
    }
    return { outcome: (r && r.outcome) || 'notReceived', reason: (r && r.reason) || '' };
  };
  return { sessions, shows, reveal, deliver, close };
}

module.exports = { createChatPages, FEATURE, NOT_SHOWN };
