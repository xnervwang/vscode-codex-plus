// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A message a wake-up sent, on Codex's page (src/page/codex-extras-page.js markWakeups): the bubble is built as Codex
 * draws a user message, each line a span with a <br> after it inside one paragraph, the first line the one the
 * wake-up's timer puts before its prompt (src/wakeup.js PREFIX).
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

function pageUnder(root, dom) {
  const listeners = {}, posted = [];
  const win = { acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }), addEventListener: (t, fn) => { listeners[t] = fn; },
    location: { pathname: '/index.html', hash: '' } };
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), vm.createContext(Object.assign({ globalThis: win }, dom.sandbox)));
  return {
    view(over = {}) {
      listeners.message({ data: Object.assign({ type: 'codex-extras-view', timestamps: true, navigation: false, userColor: '', userEdge: true }, over) });
    },
  };
}

function message(dom, key, lines) {
  const kids = [];
  lines.forEach((l, i) => { if (i) kids.push(dom.el('br')); kids.push(dom.el('span', { texts: [l] })); });
  const p = dom.el('p', { kids });
  const bubble = dom.el('div', { attrs: { 'data-user-message-bubble': 'true' }, kids: [
    dom.el('div', { kids: [dom.el('div', { attrs: { 'data-markdown-text-tone': 'user-message' }, kids: [p] })] })] });
  const anchor = dom.el('div', { attrs: { 'data-local-conversation-user-anchor': 'true', 'data-content-search-unit-key': `${key}:user` }, kids: [bubble] });
  return { anchor, bubble, p, spans: p.children.filter((c) => c.tagName === 'SPAN'), brs: p.children.filter((c) => c.tagName === 'BR') };
}

module.exports = async ({ eq, root }) => {
  const { PREFIX } = require(path.join(root, 'src', 'wakeup.js'));
  const line = PREFIX.replace(/\n$/, '');
  const dom = createDom();
  const own = message(dom, 't0', ['Run the export again.']);
  const woke = message(dom, 't1', [line, 'Check whether the nightly export has finished.']);
  const quoted = message(dom, 't2', [`Why did this arrive: ${line}`]);
  const turn = dom.el('div', { attrs: { 'data-turn-key': 'history-content:turn:t1' }, kids: [own.anchor, woke.anchor, quoted.anchor] });
  dom.setBody(dom.el('body', { kids: [dom.el('div', { attrs: { 'data-app-action-timeline-scroll': '' }, rect: { top: 0, height: 700 }, kids: [turn] })] }));
  const page = pageUnder(root, dom);
  const badgeOf = (bubble) => bubble.children.find((c) => c.getAttribute('data-codex-extras') === 'wake-badge') || null;
  const hidden = (el) => el.classList.contains('codex-extras-sup-line');
  const sheet = () => dom.document.head.children.find((c) => c.getAttribute('data-codex-extras') === 'wake-style') || null;

  page.view({ displayLanguage: 'en' });
  const badge = badgeOf(woke.bubble);
  eq([badge && badge.textContent, woke.bubble.firstChild === badge, !!badgeOf(own.bubble), !!badgeOf(quoted.bubble)],
    ['Scheduled wake-up', true, false, false],
    'a bubble whose whole first line is the wake-up\'s gets a badge at its top; the user\'s own, and one only quoting the line, do not');
  eq([hidden(woke.spans[0]), hidden(woke.brs[0]), hidden(woke.spans[1]), woke.p.textContent.startsWith(line)], [true, true, false, true],
    'its first line is hidden, the prompt is not, and the line stays in the message the model reads');
  eq([woke.bubble.classList.contains('codex-extras-user-edge'), own.bubble.classList.contains('codex-extras-user-edge')], [true, true],
    'and the bubble keeps the bar of the user\'s own messages');
  const css = sheet() ? sheet().textContent : '';
  eq([/border:1px solid #6b7280;border-radius:9999px;background:#2d2f33;color:#d4d4d8;font-size:\.85em;line-height:1\.6;font-weight:normal/.test(css),
    /body\.vscode-light \[data-codex-extras="wake-badge"\]\{border-color:#9ca3af;background:#eef0f3;color:#374151;\}/.test(css),
    /body\.vscode-high-contrast-light \[data-codex-extras="wake-badge"\]\{border-color:var\(--vscode-contrastBorder\);background:transparent;/.test(css)],
  [true, true, true], 'the badge is a grey pill with a border, the size of the supervisor\'s, with its own colours in a light theme and no fill in high contrast');

  page.view({ displayLanguage: 'zh-cn' });
  eq([badgeOf(woke.bubble) === badge, badge.textContent], [true, '定时唤醒'], 'with a Chinese display language the same badge reads 定时唤醒');
  page.view({ displayLanguage: 'zh-tw' });
  eq(badge.textContent, '定时唤醒', 'in either script');

  page.view({ displayLanguage: 'en', buttons: false });
  eq([!!badgeOf(woke.bubble), hidden(woke.spans[0]), !!sheet()], [false, false, false],
    'with the additions off, the badge and its stylesheet go and the line shows again');
};
