// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A message from another conversation on Codex's page (src/page/codex-extras-page.js markMessages): the bubble is built
 * as Codex draws a user message, each line a span with a <br> after it inside one paragraph, the first line the one
 * Agent Plus puts before a message (src/message-line.js).
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

const CLAUDE = 'claude-code:8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f';
const OPENCODE = 'opencode-plus:ses_5f2c8a1b9d';
const CODEX = 'codex:019a6a10-0000-7000-8000-0000000000d1';

function pageUnder(root, dom) {
  const listeners = {}, posted = [];
  const win = { acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }), addEventListener: (t, fn) => { listeners[t] = fn; },
    location: { pathname: '/index.html', hash: '' } };
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), vm.createContext(Object.assign({ globalThis: win }, dom.sandbox)));
  return {
    posted,
    view(over = {}) {
      listeners.message({ data: Object.assign({ type: 'codex-extras-view', timestamps: true, navigation: false, userColor: '#90EE90', userEdge: true }, over) });
    },
    send(m) { listeners.message({ data: m }); },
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

function conversation(dom, messages) {
  const turn = dom.el('div', { attrs: { 'data-turn-key': 'history-content:turn:t1' }, kids: messages.map((m) => m.anchor) });
  dom.setBody(dom.el('body', { kids: [dom.el('div', { attrs: { 'data-app-action-timeline-scroll': '' }, rect: { top: 0, height: 700 }, kids: [turn] })] }));
}

const labelOf = (bubble) => bubble.children.find((c) => c.getAttribute('data-codex-extras') === 'msg-label') || null;
const hidden = (el) => el.classList.contains('codex-extras-sup-line');
const lineFor = (title, key) => `Message from "${title}" (${key}), not from the user:`;

module.exports = async ({ eq, root }) => {
  const dom = createDom();
  const own = message(dom, 't0', ['Run the export again.']);
  const fromClaude = message(dom, 't1', [lineFor('Release notes', CLAUDE), 'The notes are ready.']);
  const fromOpen = message(dom, 't2', [lineFor('Migrate the parser', OPENCODE), 'The parser is migrated.']);
  const fromCodex = message(dom, 't3', [lineFor('Nightly export', CODEX), 'The export finished.']);
  const fromSup = message(dom, 't4', [lineFor('Night desk', CLAUDE.replace('8c2b', '9d3c')), 'Check the logs first.']);
  const almost = message(dom, 't5', ['Message from me: the export finished.']);
  conversation(dom, [own, fromClaude, fromOpen, fromCodex, fromSup, almost]);
  const page = pageUnder(root, dom);
  page.view({ displayLanguage: 'en' });
  const mine = [fromClaude, fromOpen, fromCodex, fromSup];
  eq([mine.every((m) => m.bubble.classList.contains('codex-extras-msg')), own.bubble.classList.contains('codex-extras-msg'), almost.bubble.classList.contains('codex-extras-msg')],
    [true, false, false], 'a bubble whose whole first line names another conversation is marked as a message from it; the user\'s own, and one only starting "Message from", are not');
  eq([mine.every((m) => !m.anchor.classList.contains('codex-extras-user-ink') && !m.bubble.classList.contains('codex-extras-user-edge')),
    own.anchor.classList.contains('codex-extras-user-ink'), own.bubble.classList.contains('codex-extras-user-edge')], [true, true, true],
  'such a message does not get the colour and bar that the user\'s own message still has');
  eq([hidden(fromClaude.spans[0]), hidden(fromClaude.brs[0]), hidden(fromClaude.spans[1]), fromClaude.p.textContent.startsWith(lineFor('Release notes', CLAUDE))],
    [true, true, false, true], 'its first line is hidden, the rest is not, and the line stays in the message');
  eq(mine.map((m) => labelOf(m.bubble) && [labelOf(m.bubble).textContent, labelOf(m.bubble).getAttribute('data-codex-extras-kind'), m.bubble.firstChild === labelOf(m.bubble)]),
    [['Message from Release notes', 'peer', true], ['Message from Migrate the parser', 'peer', true], ['Message from Nightly export', 'peer', true],
      ['Message from Night desk', 'peer', true]],
    'a label goes at the top of each, naming the sender by the line\'s title until the host answers');
  const ask = page.posted.filter((m) => m.kind === 'messageAsk').pop();
  eq(ask && ask.keys, [CLAUDE, CLAUDE.replace('8c2b', '9d3c'), CODEX, OPENCODE].sort(), 'the page asks the host about each sender once, by key');
  page.send({ type: 'codex-extras-message-senders', senders: {
    [CLAUDE]: { title: 'Release notes v2', color: 'pink', supervisor: false },
    [OPENCODE]: { title: '', color: '', supervisor: false },
    [CODEX]: { title: 'Nightly export', color: 'nonsense', supervisor: false },
    [CLAUDE.replace('8c2b', '9d3c')]: { title: 'Night desk', color: 'red', supervisor: true },
  } });
  const bar = (m) => m.bubble.style.getPropertyValue('--codex-extras-msg-bar');
  eq([labelOf(fromClaude.bubble).textContent, bar(fromClaude), bar(fromOpen), bar(fromCodex)],
    ['Message from Release notes v2', 'var(--vscode-terminal-ansiBrightMagenta)', '', ''],
    'the host\'s title replaces the line\'s, and the bar takes the sender\'s title colour as the session list draws it; a sender with no colour, or one the page does not know, keeps the grey bar');
  eq([labelOf(fromSup.bubble).textContent, labelOf(fromSup.bubble).getAttribute('data-codex-extras-kind'), fromSup.bubble.classList.contains('codex-extras-msg-sup'), bar(fromSup)],
    ['Message from supervisor Night desk · not from you', 'supervisor', true, ''],
    'a message from a supervisor of this conversation has a label saying it comes from the supervisor and is not the user\'s, with the supervisor\'s purple bar rather than its title colour');
  const sheet = dom.document.root.querySelectorAll('style').find((s) => s.getAttribute('data-codex-extras') === 'msg-style');
  const css = sheet ? sheet.textContent : '';
  eq([/\.codex-extras-msg\{background-color:rgba\(128,128,128,\.12\) !important/.test(css), /body\.vscode-light \.codex-extras-msg\{background-color:rgba\(0,0,0,\.05\) !important/.test(css),
    /body\.vscode-high-contrast \.codex-extras-msg,body\.vscode-high-contrast-light \.codex-extras-msg\{background-color:transparent !important/.test(css),
    /border-inline-start:3px solid var\(--codex-extras-msg-bar,var\(--vscode-descriptionForeground\)\)/.test(css),
    /\.codex-extras-msg-sup\{--codex-extras-msg-bar:#c084fc;\}/.test(css), /body\.vscode-light \.codex-extras-msg-sup,body\.vscode-high-contrast-light \.codex-extras-msg-sup\{--codex-extras-msg-bar:#7c3aed;\}/.test(css)],
  [true, true, true, true, true, true],
  'the ground is grey, a lighter grey in a light theme, and absent in high contrast; the bar is 3 px, grey without a colour, and the supervisor\'s purple in each theme');
  const name = labelOf(fromOpen.bubble).children.find((c) => c.getAttribute && c.getAttribute('data-codex-extras-msg') === 'name');
  name.dispatch('click', { preventDefault() {}, stopPropagation() {} });
  eq(page.posted.filter((m) => m.kind === 'openConversation').pop(), { type: 'codex-extras', kind: 'openConversation', sourceId: 'opencode-plus', sessionId: 'ses_5f2c8a1b9d' },
    'the sender\'s name opens that conversation, by its agent and id');
  page.view({ displayLanguage: 'zh-cn', supervisorLanguage: 'auto' });
  eq([labelOf(fromClaude.bubble).textContent, labelOf(fromSup.bubble).textContent], ['来自 Release notes v2 的消息', '主管 Night desk 发来的消息 · 不是你的话'],
    'in Chinese, as the supervisor badge follows VS Code\'s display language');
  page.view({ buttons: false });
  eq([mine.some((m) => m.bubble.classList.contains('codex-extras-msg') || labelOf(m.bubble)), hidden(fromClaude.spans[0])], [false, false],
    'with this extension\'s page additions off, every mark and label goes and the first line shows again');
};
