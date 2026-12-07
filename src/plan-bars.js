// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The plan bar above the message box in Codex's page (codexPlus.planBar): one line saying where the conversation's work
 * plan stands. The page script draws and positions the bar using Agent Plus's shared fragment in src/page/plan-bar.js;
 * this file gets each conversation's summary from Agent Plus and runs one of its two commands when the bar or its
 * questions part is clicked. A click on the bar's supervisor label, which names the conversation's lead supervisor,
 * opens that supervisor's conversation with agentPlus.openConversation. In a hover list, a "waiting for" link to a
 * conversation opens that conversation the same way, and one to a row shows the plan at that row.
 *
 * The summary, the change event and the two commands are Agent Plus's planSummary feature (docs/protocol.md there). An
 * Agent Plus without it gives no summaries, so no page draws a bar. Each request for a summary makes Agent Plus follow
 * the conversation and stat its plan files, so this file requests the summary once per conversation, caches it for page
 * redraws, and requests it again only when Agent Plus reports a change to that summary or a page loads afresh.
 * Requesting the summary on a fresh page makes Agent Plus resume following the conversation if requests from other
 * extensions have pushed it out of the KEPT limit.
 */
const { coreHas } = require('./core-link');

const FEATURE = 'planSummary';
/* The id the Codex source registers with Agent Plus (src/codex-source.js). */
const SOURCE_ID = 'codex';
const COMMANDS = { open: 'agentPlus.showWorkPlanOf', answer: 'agentPlus.answerQuestionOf' };
const OPEN = 'agentPlus.openConversation';
/* As many conversations as Agent Plus follows for changes. */
const KEPT = 200;
const MAX_ID = 200;
/* What a page is sent: whether the bar is on at all, and the summary of the page's conversation, null for no bar. */
const PAGE_TYPE = 'codex-extras-plan-bar';
const NO_BAR = Object.freeze({ type: PAGE_TYPE, on: false, summary: null });

const usableId = (v) => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID;
/* A plan row's number as Agent Plus writes it: one to eight dot-separated positions counted from 1. */
const ROW_NUMBER = /^[1-9]\d{0,5}(\.[1-9]\d{0,5}){0,7}$/;

/*
 * `onChange(sessionId)` is called when a kept summary changed, and `onChange(null)` when the bar was turned on or off,
 * so the caller can send the pages their bars again.
 */
function createPlanBars({ core = null, enabled = () => false, onChange = () => {}, exec = async () => {}, log = () => {} } = {}) {
  let sub = null;
  const kept = new Map();
  const offered = () => coreHas(core, FEATURE) && typeof core.planSummary === 'function' && typeof core.onDidChangePlanSummary === 'function';

  function ask(sessionId) {
    let s = null;
    try { s = core.planSummary(SOURCE_ID, sessionId); } catch (e) { log(`reading the plan summary from Agent Plus: ${(e && e.message) || e}`); }
    const summary = s && typeof s === 'object' ? s : null;
    kept.delete(sessionId);
    kept.set(sessionId, summary);
    while (kept.size > KEPT) kept.delete(kept.keys().next().value);
    return summary;
  }

  function heard(e) {
    if (!sub || !e || e.sourceId !== SOURCE_ID || !usableId(e.sessionId) || !kept.has(e.sessionId)) return;
    ask(e.sessionId);
    onChange(e.sessionId);
  }

  /* Listens while the setting is on and Agent Plus offers the summaries. */
  function sync() {
    const want = !!enabled() && offered();
    if (want && !sub) {
      try { sub = core.onDidChangePlanSummary(heard); } catch (e) {
        log(`listening for Agent Plus's plan summaries: ${(e && e.message) || e}`);
        sub = null;
        return;
      }
      onChange(null);
    } else if (!want && sub) {
      try { sub.dispose(); } catch (_) { /* gone */ }
      sub = null;
      kept.clear();
      onChange(null);
    }
  }

  /* The summary to draw for `sessionId`, or null. */
  function summaryOf(sessionId, { fresh = false } = {}) {
    if (!sub || !usableId(sessionId)) return null;
    return kept.has(sessionId) && !fresh ? kept.get(sessionId) : ask(sessionId);
  }

  /* The message for the page showing `sessionId`, which is '' while the page has no conversation yet. */
  const view = (sessionId, opts) => (sub ? { type: PAGE_TYPE, on: true, summary: summaryOf(sessionId, opts) } : NO_BAR);

  function leadOf(sessionId) {
    const s = kept.get(sessionId);
    const lead = s && s.supervisors && typeof s.supervisors === 'object' ? s.supervisors.lead : null;
    if (!lead || typeof lead !== 'object' || !usableId(lead.sourceId) || !usableId(lead.sessionId)) return null;
    return { sourceId: lead.sourceId, sessionId: lead.sessionId, title: typeof lead.title === 'string' ? lead.title : '' };
  }

  /* Returns `asked` ({ sourceId, sessionId }) with its title when an open row in the kept summary waits for that
     conversation, and null otherwise. */
  function awaitedOf(sessionId, asked) {
    const s = kept.get(sessionId);
    const rows = s && Array.isArray(s.open) ? s.open : [];
    if (!asked) return null;
    for (const r of rows) {
      const a = r && r.awaits;
      if (!a || a.kind !== 'session' || !usableId(a.sourceId) || !usableId(a.sessionId)) continue;
      if (a.sourceId === asked.sourceId && a.sessionId === asked.sessionId) {
        return { sourceId: a.sourceId, sessionId: a.sessionId, title: typeof a.title === 'string' ? a.title : '' };
      }
    }
    return null;
  }

  /*
   * A click on the bar ('open', with `extra.row` for a "waiting for" link to a row), on its questions part
   * ('answer'), on its supervisor label ('supervisor') or on a "waiting for" link to a conversation ('conversation');
   * for the last two `extra` is the { sourceId, sessionId } the page sent. A label or a row drawn from an earlier summary whose
   * lead or awaited conversation has since changed or gone opens nothing: the page has been sent the newer bar.
   */
  async function act(sessionId, action, extra) {
    if (!sub || !usableId(sessionId)) return false;
    if (action === 'supervisor' || action === 'conversation') {
      const want = action === 'supervisor' ? leadOf(sessionId) : awaitedOf(sessionId, extra);
      if (!want || !extra || extra.sourceId !== want.sourceId || extra.sessionId !== want.sessionId) return false;
      await exec(OPEN, want);
      return true;
    }
    const command = Object.prototype.hasOwnProperty.call(COMMANDS, action) ? COMMANDS[action] : '';
    if (!command) return false;
    const row = action === 'open' && extra && typeof extra.row === 'string' && ROW_NUMBER.test(extra.row) ? extra.row : '';
    await exec(command, row ? { sourceId: SOURCE_ID, sessionId, row } : { sourceId: SOURCE_ID, sessionId });
    return true;
  }

  function dispose() {
    if (sub) { try { sub.dispose(); } catch (_) { /* gone */ } }
    sub = null;
    kept.clear();
  }

  return { sync, summaryOf, view, act, on: () => !!sub, dispose };
}

module.exports = { createPlanBars, FEATURE, SOURCE_ID, COMMANDS, OPEN, KEPT, PAGE_TYPE, NO_BAR };
