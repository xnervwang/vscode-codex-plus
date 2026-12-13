// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Links in Codex's page to the other conversations a reply names (codexPlus.conversationLinks). The page script finds
 * the names and draws the links (src/page/codex-plus-page.js); this side gives it the conversations to look for and
 * opens the conversation behind a clicked link.
 *
 * The list holds every agent's conversations; Agent Plus provides it as allConversations, described in its
 * docs/protocol.md. Agent Plus builds the list only for a subscriber. A page gets only the agent, id, title and last
 * active time of each conversation, which is what it matches and labels links by. A click comes back as an agent and an
 * id; this side looks up the rest, the folder included, in its own copy of the list and hands it to Agent Plus.
 */
const { coreHas } = require('./core-link');
const sourceIds = require('./source-ids');

const FEATURE = 'allConversations';
const OPEN = 'agentPlus.openConversation';
/* As many as Agent Plus lists for one source, for a few sources. */
const MAX_LIST = 8000;
const MAX_TITLE = 300;
const MAX_ID = 200;
/* How long openSession waits for a conversation to appear in Agent Plus's list. */
const OPEN_WAIT_MS = 5000;

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
/* The colour names a conversation's title can have in Agent Plus. */
const COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan'];

function createConversationLinks({ core = null, enabled = () => false, onChange = () => {}, exec = async () => {}, log = () => {} } = {}) {
  let sub = null, full = [], list = [], version = 0;
  const offered = () => coreHas(core, FEATURE) && typeof core.allConversations === 'function'
    && typeof core.onDidChangeAllConversations === 'function';

  function read() {
    let got = [];
    try { got = core.allConversations(); } catch (e) { log(`reading Agent Plus's conversations: ${(e && e.message) || e}`); }
    full = (Array.isArray(got) ? got : []).filter((c) => c && typeof c.sessionId === 'string' && c.sessionId && c.sessionId.length <= MAX_ID)
      .slice(0, MAX_LIST).map((c) => ({ sourceId: text(c.sourceId, MAX_ID), label: text(c.label, MAX_ID), sessionId: c.sessionId,
        title: text(c.title, MAX_TITLE), cwd: text(c.cwd, 4096), lastActiveAt: Number.isFinite(+c.lastActiveAt) ? +c.lastActiveAt : 0,
        color: COLORS.includes(c.color) ? c.color : '' }));
    list = full.map((c) => ({ sourceId: c.sourceId, label: c.label, sessionId: c.sessionId, title: c.title, lastActiveAt: c.lastActiveAt }));
    version++;
  }

  /* Subscribes while the setting is on and Agent Plus offers the list, and unsubscribes otherwise. */
  function sync() {
    const want = !!enabled() && offered();
    if (want && !sub) {
      try {
        sub = core.onDidChangeAllConversations(() => { read(); onChange(); });
      } catch (e) {
        log(`listening for Agent Plus's conversations: ${(e && e.message) || e}`);
        sub = null;
        return;
      }
      read();
      onChange();
    } else if (!want && sub) {
      try { sub.dispose(); } catch (_) { /* gone */ }
      sub = null;
      full = [];
      list = [];
      version++;
      onChange();
    }
  }

  /* `version` changes whenever `list` or `on` does, so a page is sent the list again only then. */
  const view = () => ({ on: !!sub, version, list });
  /* { title, color } of a conversation in the list, for the label on a message it sent (src/messages.js); null when
     this extension has not subscribed to the list or the list lacks that conversation. */
  const find = (sourceId, sessionId) => {
    const c = full.find((x) => sourceIds.same(x.sourceId, sourceId) && x.sessionId === sessionId);
    return c ? { title: c.title, color: c.color } : null;
  };

  /*
   * Opens a conversation given its id, and with `sourceId` only one of that agent, such as the supervisor a message's
   * first line names (src/supervisors.js). Agent Plus builds its list only while something listens, so the list is
   * listened to until it holds that conversation, for up to `waitMs`, whether or not the links are on. Resolves to
   * whether it was opened.
   */
  async function openSession(sessionId, { waitMs = OPEN_WAIT_MS, sourceId = '' } = {}) {
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > MAX_ID || !offered()) return false;
    const want = sessionId.toLowerCase();
    const find = () => {
      let got = [];
      try { got = core.allConversations(); } catch (_) { got = []; }
      return (Array.isArray(got) ? got : []).find((c) => c && typeof c.sessionId === 'string' && c.sessionId.toLowerCase() === want
        && (!sourceId || sourceIds.same(c.sourceId, sourceId))) || null;
    };
    const c = find() || await new Promise((resolve) => {
      let listening = null, timer = null;
      const done = (x) => {
        clearTimeout(timer);
        if (listening) { try { listening.dispose(); } catch (_) { /* gone */ } }
        resolve(x || null);
      };
      timer = setTimeout(() => done(find()), waitMs);
      try { listening = core.onDidChangeAllConversations(() => { const x = find(); if (x) done(x); }); } catch (e) {
        log(`listening for Agent Plus's conversations: ${(e && e.message) || e}`);
        done(null);
      }
    });
    if (!c) return false;
    await exec(OPEN, { sourceId: text(c.sourceId, MAX_ID), sessionId: c.sessionId, title: text(c.title, MAX_TITLE), cwd: text(c.cwd, 4096) });
    return true;
  }

  async function open(sourceId, sessionId) {
    if (!sub || typeof sourceId !== 'string' || typeof sessionId !== 'string') return false;
    const c = full.find((x) => sourceIds.same(x.sourceId, sourceId) && x.sessionId === sessionId);
    if (!c) return false;
    await exec(OPEN, { sourceId: c.sourceId, sessionId: c.sessionId, title: c.title, cwd: c.cwd });
    return true;
  }

  function dispose() {
    if (sub) { try { sub.dispose(); } catch (_) { /* gone */ } }
    sub = null;
    full = [];
    list = [];
  }

  return { sync, view, find, open, openSession, dispose };
}

module.exports = { createConversationLinks, FEATURE, OPEN };
