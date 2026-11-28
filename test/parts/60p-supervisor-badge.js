// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A message a supervisor sent for the user, on Codex's page (src/page/codex-extras-page.js markSupervisors): the bubble
 * is built as Codex 26.1120 draws a user message, each line a span with a <br> after it inside one paragraph.
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

const SUP = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c09';
const LINE = (title) => `Sent by the supervisor "${title}" (${SUP.toUpperCase()}) for the user:`;

function pageUnder(root, dom, { highlights = true } = {}) {
  const listeners = {}, posted = [];
  const win = { acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }), addEventListener: (t, fn) => { listeners[t] = fn; },
    location: { pathname: '/index.html', hash: '' } };
  if (highlights) {
    win.CSS = { highlights: new Map() };
    win.Highlight = class { constructor() { this.ranges = []; } add(r) { this.ranges.push(r); } };
  }
  dom.document.createRange = () => ({ setStart(n, o) { this.node = n; this.start = o; }, setEnd(n, o) { this.end = o; } });
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), vm.createContext(Object.assign({ globalThis: win }, dom.sandbox)));
  return {
    win, posted,
    view(over = {}) {
      listeners.message({ data: Object.assign({ type: 'codex-extras-view', timestamps: true, navigation: false, userColor: '', userEdge: true }, over) });
    },
    send(m) { listeners.message({ data: m }); },
  };
}

/* A user message whose lines are `lines`, as Codex draws it; `flat` puts the whole text in one text node instead. */
function message(dom, key, lines, { flat = false } = {}) {
  const kids = [];
  if (flat) kids.push(dom.text(lines.join('\n')));
  else lines.forEach((l, i) => { if (i) kids.push(dom.el('br')); kids.push(dom.el('span', { texts: [l] })); });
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

const badgeOf = (bubble) => bubble.children.find((c) => c.getAttribute('data-codex-extras') === 'sup-badge') || null;
const parts = (bubble) => { const b = badgeOf(bubble); return b ? Object.fromEntries(b.children.map((c) => [c.getAttribute('data-codex-extras-sup'), c.textContent])) : null; };
const hidden = (el) => el.classList.contains('codex-extras-sup-line');

module.exports = async ({ eq, root }) => {
  /* ── a supervisor's message among the user's own ── */
  {
    const dom = createDom();
    const own = message(dom, 't0', ['帮我看一下 test/check.js 为什么慢']);
    const own2 = message(dom, 't0b', ['继续']);
    const sup = message(dom, 't1', [LINE('夜班主管'), '导出任务又失败了。先看日志里第一条报错，再改重试次数。（主管的安排）改完告诉我。']);
    conversation(dom, [own, own2, sup]);
    const page = pageUnder(root, dom);
    page.view();
    eq([sup.bubble.classList.contains('codex-extras-sup'), sup.bubble.classList.contains('codex-extras-user-edge'),
      own.bubble.classList.contains('codex-extras-sup'), own.bubble.classList.contains('codex-extras-user-edge')], [true, false, false, true],
    'a message whose first line is a supervisor\'s gets the supervisor\'s mark and not the bar of the user\'s own messages, which keep theirs');
    eq([hidden(sup.spans[0]), hidden(sup.brs[0]), hidden(sup.spans[1])], [true, true, false],
      'its first line, the span and the <br> after it, is hidden, and the rest of the message is not');
    eq([sup.bubble.firstChild === badgeOf(sup.bubble), parts(sup.bubble)],
      [true, { full: '🧭 主管「夜班主管」代你发送', short: '🧭 夜班主管', open: '打开主管对话 ↗' }],
      'a badge goes at the top of the bubble, in Chinese since the user\'s own messages here are, with the supervisor\'s title as it stands');
    eq(sup.p.textContent.startsWith(LINE('夜班主管')), true, 'the line itself stays in the message');
    const open = badgeOf(sup.bubble).children.find((c) => c.getAttribute('data-codex-extras-sup') === 'open');
    open.dispatch('click', { preventDefault() {}, stopPropagation() {} });
    const short = badgeOf(sup.bubble).children.find((c) => c.getAttribute('data-codex-extras-sup') === 'short');
    short.dispatch('click', { preventDefault() {}, stopPropagation() {} });
    eq(page.posted.filter((m) => m.kind === 'openSupervisor'), [{ type: 'codex-extras', kind: 'openSupervisor', sessionId: SUP },
      { type: 'codex-extras', kind: 'openSupervisor', sessionId: SUP }],
    'its link, and the narrow badge, each ask the host to open the supervisor\'s conversation, by the session id on the first line');
    const notes = page.win.CSS.highlights.get('codex-extras-sup-note');
    const text = sup.spans[1].firstChild.nodeValue;
    eq(notes && notes.ranges.map((r) => [r.node === sup.spans[1].firstChild, text.slice(r.start, r.end)]), [[true, '先看日志里第一条报错，再改重试次数。（主管的安排）']],
      'the sentence the supervisor marked as its arrangement is the one range tinted, from the sentence before it to its mark');
    const sheet = dom.document.head.querySelector('style[data-codex-extras="sup-style"]');
    eq(!!sheet && ['@media (max-width:560px)', 'body.vscode-light', '::highlight(codex-extras-sup-note)', '#c084fc'].every((x) => sheet.textContent.includes(x)), true,
      'one stylesheet draws it: purple, its own colours in the light themes, the badge cut down on a narrow page, and the tinted sentences');
    page.view();
    eq([dom.document.querySelectorAll('[data-codex-extras="sup-badge"]').length, sup.bubble.firstChild === badgeOf(sup.bubble)], [1, true],
      'the next pass leaves the one badge where it is');
    eq(page.posted.filter((m) => m.kind === 'supervisorAsk'), [{ type: 'codex-extras', kind: 'supervisorAsk', ids: [SUP] }],
      'the page asks the host once for the title of the supervisor its messages name, by session id alone');
    page.send({ type: 'codex-extras-supervisors', titles: { [SUP.toUpperCase()]: '夜班主管（值班）' } });
    eq(parts(sup.bubble).full, '🧭 主管「夜班主管（值班）」代你发送', 'the title the host answers with, as Agent Plus names the supervisor, goes on the badge');
    page.send({ type: 'codex-extras-supervisors', titles: { [SUP]: '' } });
    eq(parts(sup.bubble).short, '🧭 夜班主管', 'and with no title from the host, the one on the line');
    page.view({ buttons: false });
    eq([dom.document.querySelectorAll('[data-codex-extras="sup-badge"]').length, sup.bubble.classList.contains('codex-extras-sup'), hidden(sup.spans[0]),
      hidden(sup.brs[0]), !!dom.document.head.querySelector('style[data-codex-extras="sup-style"]'), page.win.CSS.highlights.has('codex-extras-sup-note')],
    [0, false, false, false, false, false], 'with the additions off, none of it is left on the page');
  }

  /* ── the badge's language ── */
  const languageWith = ({ own, view = {} }) => {
    const dom = createDom();
    const msgs = own.map((t, i) => message(dom, `o${i}`, [t]));
    const sup = message(dom, 's', [LINE('Lead desk'), 'Run the tests again. (the supervisor\'s arrangement)']);
    conversation(dom, [...msgs, sup]);
    const page = pageUnder(root, dom);
    page.view(view);
    return parts(sup.bubble);
  };
  eq(languageWith({ own: ['Can you find where the retry delay is set?', 'Run the tests.'] }),
    { full: '🧭 Sent for you by the supervisor “Lead desk”', short: '🧭 Lead desk', open: 'Open the supervisor ↗' },
    'when the user\'s own messages are mostly English, so is the badge');
  eq(languageWith({ own: ['Run npm test', '把 src/patching.js 里的超时改成 8 秒', '好的，继续'] }).open, '打开主管对话 ↗',
    'when most of them are Chinese, it is Chinese; file names and code in a Chinese message do not count as English words');
  eq([languageWith({ own: [], view: { displayLanguage: 'zh-cn' } }).open, languageWith({ own: [], view: { displayLanguage: 'en' } }).open,
    languageWith({ own: ['好的', 'ok'], view: { displayLanguage: 'zh-tw' } }).open, languageWith({ own: ['42', '/tmp/x.log'], view: { displayLanguage: 'en-us' } }).open],
  ['打开主管对话 ↗', 'Open the supervisor ↗', '打开主管对话 ↗', 'Open the supervisor ↗'],
  'with none of the user\'s own messages to go by, or as many each way, or none that says, it follows VS Code\'s display language');
  eq([languageWith({ own: ['帮我看看', '继续'], view: { supervisorLanguage: 'english' } }).open,
    languageWith({ own: ['Run the tests.'], view: { supervisorLanguage: 'chinese', displayLanguage: 'en' } }).open],
  ['Open the supervisor ↗', '打开主管对话 ↗'], 'codexPlus.supervisorBadgeLanguage set to English or Chinese decides it whatever the messages say');
  {
    const dom = createDom();
    const others = ['Fix it', 'Ship it', 'Check it', 'Test it', 'Run it'].map((t, i) => message(dom, `e${i}`, [t]));
    const old = ['一', '二', '三', '四', '五', '六'].map((t, i) => message(dom, `c${i}`, [`第${t}条消息，都是中文。`]));
    const sup = message(dom, 's', [LINE('Lead desk'), 'Go on.']);
    conversation(dom, [...old, ...others, sup]);
    pageUnder(root, dom).view();
    eq(parts(sup.bubble).open, 'Open the supervisor ↗', 'only the user\'s last five messages count, so older ones in another language do not');
  }
  {
    const dom = createDom();
    const sups = [0, 1, 2].map((i) => message(dom, `s${i}`, [LINE('Lead desk'), '主管写的中文。']));
    const own = message(dom, 'o', ['Thanks, go on.']);
    conversation(dom, [own, ...sups]);
    pageUnder(root, dom).view();
    eq(parts(sups[2].bubble).open, 'Open the supervisor ↗', 'a supervisor\'s own messages do not count as the user\'s');
  }

  /* ── other shapes ── */
  {
    const dom = createDom();
    const flat = message(dom, 'f', [LINE('Lead desk'), 'Run the tests again.'], { flat: true });
    const quoted = message(dom, 'q', ['Look at this:', LINE('Lead desk')]);
    const untitled = message(dom, 'u', [`Sent by the steward (${SUP}) for the user:`, 'Run the tests. (the supervisor’s arrangement)']);
    conversation(dom, [flat, quoted, untitled]);
    const page = pageUnder(root, dom, { highlights: false });
    page.view({ displayLanguage: 'en' });
    eq([!!badgeOf(flat.bubble), flat.p.classList.contains('codex-extras-sup-line')], [true, false],
      'a first line Codex did not draw as a line of its own still gets the badge, and is left showing rather than hiding the message with it');
    eq([!!badgeOf(quoted.bubble), quoted.bubble.classList.contains('codex-extras-sup')], [false, false],
      'a message that quotes such a line further down is the user\'s own');
    eq([parts(untitled.bubble), hidden(untitled.spans[0])],
      [{ full: '🧭 Sent for you by a supervisor', short: '🧭 Supervisor', open: 'Open the supervisor ↗' }, true],
      'a line without a title, in the older wording, is recognised too, and the badge names no one');
    eq(untitled.spans[1].classList.contains('codex-extras-sup-note-line'), true,
      'on a page without the Custom Highlight API, the line holding a marked sentence is tinted instead');
  }
};
