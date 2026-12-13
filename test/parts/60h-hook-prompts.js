// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * foldHooks (src/page/codex-plus-page.js) reads hookFeedback from React's props, so each bubble here carries a fiber
 * chain ending in the message item Codex renders.
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

function pageUnder(root, dom) {
  const listeners = {};
  const win = {
    acquireVsCodeApi: () => ({ postMessage: () => {} }),
    addEventListener: (t, fn) => { listeners[t] = fn; },
    location: { pathname: '/index.html', hash: '' },
  };
  const ctx = vm.createContext(Object.assign({ globalThis: win }, dom.sandbox));
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), ctx);
  return {
    view(over = {}) {
      listeners.message({ data: Object.assign({ type: 'codex-plus-view', timestamps: true, navigation: true, userColor: '', userEdge: true }, over) });
    },
  };
}

function message(dom, key, text, item) {
  const bubble = dom.el('div', { attrs: { 'data-user-message-bubble': 'true' }, kids: [
    dom.el('div', { attrs: { 'data-markdown-text-tone': 'user-message' }, kids: [dom.el('p', { texts: [text] })] })] });
  const component = { memoizedProps: { item: Object.assign({ type: 'user-message', message: text }, item) }, return: null };
  bubble['__reactFiber$test'] = { stateNode: bubble, memoizedProps: { className: '' }, return: { memoizedProps: { text }, return: component } };
  const anchor = dom.el('div', { attrs: { 'data-local-conversation-user-anchor': 'true', 'data-content-search-unit-key': `${key}:user` }, kids: [bubble] });
  return { anchor, bubble };
}

module.exports = async ({ eq, root }) => {
  const dom = createDom();
  const page = pageUnder(root, dom);
  const asked = message(dom, 't1', 'Draw the chart.', {});
  const hook = message(dom, 't1b', 'The summary of this conversation has not been written, and the plan has rows.', { hookFeedback: true });
  const notice = message(dom, 't1c', 'Codex Plus notice, not a message from the user: a command this conversation left running detached is no longer running.', {});
  const supNotice = message(dom, 't1d', 'Supervisor notice from Claude Code Plus, not a message from the user: "Release checks" finished its turn.', {});
  const listNotice = message(dom, 't1e', 'Supervisor notice from OpenCode Agent Plus, not a message from the user. Conversations you manage changed:\n'
    + '- "Port the parser" (codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d07) finished its turn.\n  Now: idle\n'
    + '- "Docs pass" (opencode-plus:ses_4f1a2b3c4d5e6f) is waiting for the user.\n'
    + '- "Index rebuild" (opencode:ses_7a8b9c0d1e2f3a) finished its turn.\nReply with exactly [[quiet]] or a single dash.', {});
  const longHook = message(dom, 't1f', 'This turn did work, and the status was last written before the turn began.\nWrite the status with plan-row.py.', { hookFeedback: true });
  const turn = dom.el('div', { attrs: { 'data-turn-key': 'history-content:turn:t1' },
    kids: [asked.anchor, hook.anchor, notice.anchor, supNotice.anchor, listNotice.anchor, longHook.anchor] });
  const scroller = dom.el('div', { attrs: { 'data-app-action-timeline-scroll': '' }, rect: { top: 0, height: 700 }, kids: [turn] });
  dom.setBody(dom.el('body', { kids: [scroller] }));

  const state = () => [asked.bubble, hook.bubble].map((b) => [b.getAttribute('data-codex-plus-hook'), b.classList.contains('codex-plus-user-edge')]);
  const sheets = () => dom.document.head.querySelectorAll('style[data-codex-plus="hook-fold"]').length;

  page.view();
  eq(state(), [[null, true], ['fold', false]],
    "the hook's prompt is folded and has no user edge, and the user's own message is left as it is with its edge");
  eq(notice.bubble.getAttribute('data-codex-plus-hook'), 'fold', 'Codex Plus\'s own notice is folded too, though no hook sent it');
  eq(supNotice.bubble.getAttribute('data-codex-plus-hook'), 'fold', 'and so is a supervisor notice another extension sent this conversation');
  const line = (b) => b.querySelector('[data-markdown-text-tone]').getAttribute('data-codex-plus-hook-line');
  eq(line(listNotice.bubble), 'Supervisor notice from OpenCode Agent Plus: "Port the parser" finished its turn. · Now: idle · '
    + '"Docs pass" is waiting for the user. · "Index rebuild" finished its turn. · Reply with exactly [[quiet]] or a single dash.',
  'the folded line of a supervisor notice has its sender and then the news after the notice\'s opening, without the conversation keys, including OpenCode keys that start opencode: or opencode-plus:');
  eq([line(notice.bubble), line(supNotice.bubble)], ['Codex Plus notice: a command this conversation left running detached is no longer running.',
    'Supervisor notice from Claude Code Plus: "Release checks" finished its turn.'], 'a one-line notice keeps its news after a shortened opening');
  eq(line(longHook.bubble), 'This turn did work, and the status was last written before the turn began. · Write the status with plan-row.py.',
    "a hook's prompt is joined onto one line as it is");
  eq(line(asked.bubble), null, "the user's own message gets no folded line");
  eq(sheets(), 1, 'one stylesheet does the folding');
  const sheet = dom.document.head.querySelector('style[data-codex-plus="hook-fold"]').textContent;
  const colourRules = sheet.split('}').map((r) => r.split('{')).filter(([sel, body]) => sel && !sel.includes('::') && /(^|;)color:/.test(body || '')).map(([sel]) => sel);
  const coloured = (bubble) => { const text = bubble.querySelector('[data-markdown-text-tone]'); return colourRules.some((sel) => text.matches(sel)); };
  eq([coloured(hook.bubble), coloured(asked.bubble)], [true, false],
    "the dim colour is given to the prompt's text itself, inside Codex's markdown, and not to the user's own message");

  hook.bubble.dispatch('click', {});
  eq(hook.bubble.getAttribute('data-codex-plus-hook'), 'open', 'a click shows the whole prompt');
  /* Codex's own fold of a long user message, as 26.1201.41126 draws it inside the bubble: the text clipped to a height,
     an ellipsis line and Show more. */
  const clip = dom.el('div', { attrs: { style: 'max-height: 7lh;' } });
  const dots = dom.el('span', { attrs: { 'aria-hidden': 'true', class: 'block' }, texts: ['\u2026'] });
  const more = dom.el('button', { attrs: { 'aria-expanded': 'false', 'data-thread-find-skip': 'true' }, texts: ['Show more'] });
  for (const e of [clip, dots, more]) hook.bubble.appendChild(e);
  const rules = sheet.split('}').map((r) => r.split('{')).filter(([sel, body]) => sel && body);
  /* The stand-in DOM reads no child combinator, which some of the sheet's other rules use. */
  const matches = (e, sel) => { try { return e.matches(sel); } catch (_) { return false; } };
  const ruled = (e, prop) => rules.some(([sel, body]) => body.includes(prop) && matches(e, sel));
  /* From 26.1204.51411 Codex folds with a line clamp instead. */
  const clamp = dom.el('div', { attrs: { style: 'display: -webkit-box; -webkit-line-clamp: 8; -webkit-box-orient: vertical; overflow: hidden;' } });
  hook.bubble.appendChild(clamp);
  eq([ruled(clip, 'max-height:none'), ruled(dots, 'display:none'), ruled(more, 'display:none')], [true, true, true],
    'an open prompt shows whole: Codex\'s own fold of a long message is undone in it, and its ellipsis and Show more are hidden');
  eq([ruled(clamp, '-webkit-line-clamp:none'), ruled(clamp, 'display:block')], [true, true], 'and so is a line clamp');
  hook.bubble.dispatch('click', {});
  eq([ruled(clip, 'max-height:none'), ruled(clamp, '-webkit-line-clamp:none'), ruled(more, 'display:none')], [false, false, true],
    'folded again, only Codex\'s Show more stays hidden');
  hook.bubble.dispatch('click', {});
  page.view();
  eq(hook.bubble.getAttribute('data-codex-plus-hook'), 'open', 'and it stays open through the next pass');
  hook.bubble.dispatch('click', {});
  eq(hook.bubble.getAttribute('data-codex-plus-hook'), 'fold', 'another click folds it again');
  asked.bubble.dispatch('click', {});
  eq(asked.bubble.getAttribute('data-codex-plus-hook'), null, "a click on the user's own message changes nothing");

  page.view({ buttons: false });
  eq([state(), sheets(), line(listNotice.bubble)], [[[null, true], [null, true]], 0, null], 'with the additions off, nothing of this is left in the page');
  hook.bubble.dispatch('click', {});
  eq(hook.bubble.getAttribute('data-codex-plus-hook'), null, 'and a click on it then does nothing');
};
