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

/* A user message as Codex draws it, one span per line; `flat` puts the whole text in one text node instead. */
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
/* Whether `el` starts with the drawn compass: an svg of a ring and a filled needle, in the colour of the text. */
const compassFirst = (el) => {
  const svg = el && el.firstChild;
  return !!svg && svg.tagName === 'SVG' && svg.getAttribute('data-codex-extras') === 'sup-compass' && svg.getAttribute('stroke') === 'currentColor'
    && svg.children.map((c) => c.tagName).join(',') === 'CIRCLE,PATH' && svg.children[1].getAttribute('fill') === 'currentColor';
};
const partEl = (bubble, name) => badgeOf(bubble).children.find((c) => c.getAttribute('data-codex-extras-sup') === name);

module.exports = async ({ eq, root }) => {
  /* ── a supervisor's message among the user's own ── */
  {
    const dom = createDom();
    const own = message(dom, 't0', ['帮我看一下 test/check.js 为什么慢']);
    const own2 = message(dom, 't0b', ['继续']);
    const sup = message(dom, 't1', [LINE('夜班主管'), '导出任务又失败了。先看日志里第一条报错，再改重试次数。（主管的安排）改完告诉我。']);
    conversation(dom, [own, own2, sup]);
    const page = pageUnder(root, dom);
    page.view({ displayLanguage: 'zh-cn' });
    eq([sup.bubble.classList.contains('codex-extras-sup'), sup.bubble.classList.contains('codex-extras-user-edge'),
      own.bubble.classList.contains('codex-extras-sup'), own.bubble.classList.contains('codex-extras-user-edge')], [true, false, false, true],
    'a message whose first line is a supervisor\'s gets the supervisor\'s mark and not the bar of the user\'s own messages, which keep theirs');
    eq([hidden(sup.spans[0]), hidden(sup.brs[0]), hidden(sup.spans[1])], [true, true, false],
      'its first line, the span and the <br> after it, is hidden, and the rest of the message is not');
    eq([sup.bubble.firstChild === badgeOf(sup.bubble), parts(sup.bubble)],
      [true, { full: '主管「夜班主管」的指示', short: '夜班主管', open: '打开主管 ↗' }],
      'a badge goes at the top of the bubble, in Chinese as VS Code\'s display language is Chinese, and shows the supervisor\'s title as it stands');
    eq([compassFirst(partEl(sup.bubble, 'full')), compassFirst(partEl(sup.bubble, 'short')), compassFirst(partEl(sup.bubble, 'open')),
      badgeOf(sup.bubble).textContent.includes('\u{1F9ED}')], [true, true, false, false],
    'the badge\'s full and narrow forms each start with a drawn compass, the link beside them does not, and the badge holds no 🧭 character');
    eq(sup.p.textContent.startsWith(LINE('夜班主管')), true, 'the line itself stays in the message');
    const open = badgeOf(sup.bubble).children.find((c) => c.getAttribute('data-codex-extras-sup') === 'open');
    open.dispatch('click', { preventDefault() {}, stopPropagation() {} });
    const short = badgeOf(sup.bubble).children.find((c) => c.getAttribute('data-codex-extras-sup') === 'short');
    short.dispatch('click', { preventDefault() {}, stopPropagation() {} });
    eq(page.posted.filter((m) => m.kind === 'openSupervisor'), [{ type: 'codex-extras', kind: 'openSupervisor', sourceId: 'claude-code', sessionId: SUP },
      { type: 'codex-extras', kind: 'openSupervisor', sourceId: 'claude-code', sessionId: SUP }],
    'its link, and the narrow badge, each ask the host to open the supervisor\'s conversation, a Claude Code one by the session id on the first line');
    const notes = page.win.CSS.highlights.get('codex-extras-sup-note');
    const text = sup.spans[1].firstChild.nodeValue;
    eq(notes && notes.ranges.map((r) => [r.node === sup.spans[1].firstChild, text.slice(r.start, r.end)]), [[true, '先看日志里第一条报错，再改重试次数。（主管的安排）']],
      'only the marked sentence is tinted: one range, from the end of the sentence before to the end of the mark');
    const sheet = dom.document.head.querySelector('style[data-codex-extras="sup-style"]');
    eq(!!sheet && ['@media (max-width:560px)', 'body.vscode-light', '::highlight(codex-extras-sup-note)', '#c084fc'].every((x) => sheet.textContent.includes(x)), true,
      'one stylesheet of its own holds the purple, the light themes\' colours, the narrow-page badge and the tint of the marked sentences');
    page.view({ displayLanguage: 'zh-cn' });
    eq([dom.document.querySelectorAll('[data-codex-extras="sup-badge"]').length, sup.bubble.firstChild === badgeOf(sup.bubble)], [1, true],
      'the next pass leaves the one badge where it is');
    eq(page.posted.filter((m) => m.kind === 'supervisorAsk'), [{ type: 'codex-extras', kind: 'supervisorAsk', keys: [`claude-code:${SUP}`] }],
      'the page asks the host once for the supervisor\'s title, sending only its key');
    page.send({ type: 'codex-extras-supervisors', titles: { [`claude-code:${SUP}`]: '夜班主管（值班）' } });
    eq(parts(sup.bubble).full, '主管「夜班主管（值班）」的指示', 'the badge takes the title the host answers with, the one Agent Plus gives the supervisor');
    page.send({ type: 'codex-extras-supervisors', titles: { [`claude-code:${SUP}`]: '' } });
    eq(parts(sup.bubble).short, '夜班主管', 'with no title from the host, the badge keeps the one on the line');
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
  eq(languageWith({ own: ['Can you find where the retry delay is set?', 'Run the tests.'], view: { displayLanguage: 'en' } }),
    { full: 'Instruction from supervisor Lead desk', short: 'Lead desk', open: 'Open the supervisor ↗' },
    'with VS Code in English, so is the badge');
  eq([languageWith({ own: [], view: { displayLanguage: 'zh-cn' } }).open, languageWith({ own: [], view: { displayLanguage: 'zh-tw' } }).open,
    languageWith({ own: [], view: { displayLanguage: 'en-us' } }).open, languageWith({ own: [], view: {} }).open],
  ['打开主管 ↗', '打开主管 ↗', 'Open the supervisor ↗', 'Open the supervisor ↗'],
  'set to auto, it follows VS Code\'s display language: Chinese for any zh, and English for any other language or when the page was given none');
  eq([languageWith({ own: ['把 src/patching.js 里的超时改成 8 秒', '好的，继续'], view: { displayLanguage: 'en' } }).open,
    languageWith({ own: ['Can you find where the retry delay is set?'], view: { displayLanguage: 'zh-cn' } }).open],
  ['Open the supervisor ↗', '打开主管 ↗'], 'the language of the user\'s own messages in the conversation does not change it');
  eq([languageWith({ own: [], view: { supervisorLanguage: 'english', displayLanguage: 'zh-cn' } }).open,
    languageWith({ own: [], view: { supervisorLanguage: 'chinese', displayLanguage: 'en' } }).open],
  ['Open the supervisor ↗', '打开主管 ↗'], 'codexPlus.supervisorBadgeLanguage set to English or Chinese decides it whatever VS Code\'s language');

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
      'when Codex did not draw the first line on its own, the badge still goes on, and the line is left showing, since hiding it would hide the whole message');
    eq([!!badgeOf(quoted.bubble), quoted.bubble.classList.contains('codex-extras-sup')], [false, false],
      'a message that quotes such a line further down is the user\'s own');
    eq([parts(untitled.bubble), hidden(untitled.spans[0])],
      [{ full: 'Instruction from a supervisor', short: 'Supervisor', open: 'Open the supervisor ↗' }, true],
      'a line without a title, in the older wording, is recognised too, and the badge names no one');
    eq(untitled.spans[1].classList.contains('codex-extras-sup-note-line'), true,
      'on a page without the Custom Highlight API, the line holding a marked sentence is tinted instead');
  }

  /* ── the list of the user's messages ── */
  {
    const dom = createDom();
    const own = message(dom, 'o', ['Can you find where the retry delay is set?']);
    const sup = message(dom, 's', [LINE('Lead desk'), 'Run the tests again.']);
    conversation(dom, [own, sup]);
    const page = pageUnder(root, dom);
    page.view({ displayLanguage: 'en', navigation: true });
    const rows = dom.document.root.querySelectorAll('[data-codex-extras="nav-row"]');
    const svgIn = (r) => r.children.filter((c) => c.tagName === 'SVG');
    eq(rows.map((r) => [svgIn(r).length, svgIn(r).length === 1 && svgIn(r)[0].getAttribute('data-codex-extras') === 'sup-compass',
      r.textContent.includes('\u{1F9ED}'), r.textContent.replace(/\s+/g, ' ').trim()]),
    [[0, false, false, 'Can you find where the retry delay is set?'], [1, true, false, 'Run the tests again.']],
    'in the list of the user\'s messages, the row for the supervisor\'s message shows the badge\'s drawn compass and then the message\'s own words, '
      + 'without the badge text or the hidden first line, while the row for the user\'s own message has no compass');
  }

  /* ── supervisors of other agents, named by their key ── */
  {
    const dom = createDom();
    const OC = 'opencode-plus:ses_5f2C8a1b9d', CX = 'codex:019a6a10-0000-7000-8000-0000000000e1';
    /* Codex splits the line at the key's colon when a letter follows it, as in this OpenCode key:
       <span>Sent by the supervisor "Parser lead" (opencode-plus</span>:ses_…<span>) for the user:</span><br>… */
    const p = dom.el('p', { computed: { fontSize: '13px' } });
    p.appendChild(dom.el('span', { texts: ['Sent by the supervisor "Parser lead" (opencode-plus'] }));
    p.appendChild(dom.document.createTextNode(OC.slice(OC.indexOf(':'))));
    p.appendChild(dom.el('span', { texts: [') for the user:'] }));
    p.appendChild(dom.el('br'));
    p.appendChild(dom.el('span', { texts: ['Rebase on main. (the supervisor\'s arrangement)'] }));
    const bubble = dom.el('div', { attrs: { 'data-user-message-bubble': 'true' }, kids: [
      dom.el('div', { kids: [dom.el('div', { attrs: { 'data-markdown-text-tone': 'user-message' }, kids: [p] })] })] });
    const fromOc = { anchor: dom.el('div', { attrs: { 'data-local-conversation-user-anchor': 'true', 'data-content-search-unit-key': 'oc:user' }, kids: [bubble] }), bubble, p };
    const fromCx = message(dom, 'cx', [`Sent by the supervisor "Release desk" (${CX}) for the user:`, 'Tag the release.']);
    const wrongCase = message(dom, 'wc', ['Sent by the supervisor "Release desk" (CODEX:019a6a10-0000-7000-8000-0000000000e1) for the user:', 'Tag it.']);
    conversation(dom, [fromOc, fromCx, wrongCase]);
    const page = pageUnder(root, dom);
    page.view({ displayLanguage: 'en' });
    eq([parts(fromOc.bubble) && parts(fromOc.bubble).full, parts(fromCx.bubble) && parts(fromCx.bubble).full, !!badgeOf(wrongCase.bubble)],
      ['Instruction from supervisor Parser lead', 'Instruction from supervisor Release desk', false],
      'a supervisor of OpenCode Agent Plus or of Codex is named by its key <source id>:<session id>, also when Codex split the line at the colon; a source id in capitals is no key');
    const kids = fromOc.p.childNodes;
    eq([hidden(kids[0]), hidden(kids[2]), hidden(kids[3]), hidden(kids[4]), fromOc.p.classList.contains('codex-extras-msg-bare')], [true, true, true, false, true],
      'that split line is hidden, the bare part of the key staying in a paragraph with no font size');
    eq(page.posted.filter((m) => m.kind === 'supervisorAsk').pop(), { type: 'codex-extras', kind: 'supervisorAsk', keys: [CX, OC] },
      'the page asks for their titles by their keys, keeping the capitals of the OpenCode session id');
    page.send({ type: 'codex-extras-supervisors', titles: { [OC]: 'Parser lead (lead)', [CX.toUpperCase()]: 'Wrong key' } });
    eq([parts(fromOc.bubble).full, parts(fromCx.bubble).full], ['Instruction from supervisor Parser lead (lead)', 'Instruction from supervisor Release desk'],
      'the page takes a title only under the exact key it asked with, not under the same key in other capitals');
    for (const b of [fromOc.bubble, fromCx.bubble]) badgeOf(b).children.find((c) => c.getAttribute('data-codex-extras-sup') === 'open').dispatch('click', { preventDefault() {}, stopPropagation() {} });
    eq(page.posted.filter((m) => m.kind === 'openSupervisor'), [
      { type: 'codex-extras', kind: 'openSupervisor', sourceId: 'opencode-plus', sessionId: 'ses_5f2C8a1b9d' },
      { type: 'codex-extras', kind: 'openSupervisor', sourceId: 'codex', sessionId: '019a6a10-0000-7000-8000-0000000000e1' }],
    'the link opens each supervisor by its agent and session id');
  }

  /* Codex splits a line into spans and bare text at a colon followed by a letter, here in the title:
     <span>Sent by the supervisor "Docs</span>:review<span>" (…) for the user:</span><br><span>…</span> */
  {
    const dom = createDom();
    const split = (key, rest) => {
      const p = dom.el('p', { computed: { fontSize: '13px' } });
      p.appendChild(dom.el('span', { texts: ['Sent by the supervisor "Docs'] }));
      p.appendChild(dom.document.createTextNode(':review'));
      p.appendChild(dom.el('span', { texts: [`" (${SUP}) for the user:`] }));
      p.appendChild(dom.el('br'));
      for (const r of rest) p.appendChild(typeof r === 'string' ? dom.el('span', { texts: [r] }) : dom.document.createTextNode(r.bare));
      const bubble = dom.el('div', { attrs: { 'data-user-message-bubble': 'true' }, kids: [
        dom.el('div', { kids: [dom.el('div', { attrs: { 'data-markdown-text-tone': 'user-message' }, kids: [p] })] })] });
      const anchor = dom.el('div', { attrs: { 'data-local-conversation-user-anchor': 'true', 'data-content-search-unit-key': `${key}:user` }, kids: [bubble] });
      return { anchor, bubble, p };
    };
    const one = split('k1', ['Run the tests again. (the supervisor\'s arrangement)']);
    const both = split('k2', ['Open ', { bare: 'docs:review' }, ' first.']);
    conversation(dom, [one, both]);
    const page = pageUnder(root, dom);
    page.view({ displayLanguage: 'en' });
    eq([one, both].map((m) => [m.bubble.classList.contains('codex-extras-sup'), parts(m.bubble) && parts(m.bubble).full]),
      [[true, 'Instruction from supervisor Docs:review'], [true, 'Instruction from supervisor Docs:review']],
      'a supervisor\'s first line Codex split into spans and bare text is still read, title and all, and the bubble gets the badge');
    const kids = one.p.childNodes;
    eq([hidden(kids[0]), kids[1].parentNode === one.p, hidden(kids[2]), hidden(kids[3]), hidden(kids[4]), one.p.classList.contains('codex-extras-msg-bare'),
      one.p.style.getPropertyValue('--codex-extras-msg-size')], [true, true, true, true, false, true, '13px'],
    'its spans and the <br> are hidden the way a message\'s from another conversation are; the bare text stays where Codex put it, '
      + 'and its paragraph gets no font size while the paragraph\'s other children keep the size it had');
    const notes = page.win.CSS.highlights.get('codex-extras-sup-note');
    eq(notes && notes.ranges.map((r) => r.node.nodeValue.slice(r.start, r.end)), ['Run the tests again. (the supervisor\'s arrangement)'],
      'the bare text of the hidden line is not read for marked sentences, and the marked sentence after it is tinted');
    eq([both.p.classList.contains('codex-extras-msg-bare'), both.p.childNodes.some((n) => n.nodeType === 1 && hidden(n))], [false, false],
      'when the rest of the message also has bare text, the first line is left showing rather than hiding the message\'s own words');
    const sheet = dom.document.head.querySelector('style[data-codex-extras="sup-style"]').textContent;
    eq(sheet.includes('.codex-extras-msg-bare{font-size:0 !important;}.codex-extras-msg-bare>:not(.codex-extras-sup-line){font-size:var(--codex-extras-msg-size) !important;}'),
      true, 'the supervisor\'s style sheet carries the rule for a paragraph with no font size, with no message from another conversation on the page');
    page.view({ displayLanguage: 'en' });
    eq(one.p.classList.contains('codex-extras-msg-bare'), true, 'the pass that marks messages from other conversations, which runs after the supervisor pass, leaves that paragraph as it is');
    page.view({ buttons: false });
    eq([one.p.classList.contains('codex-extras-msg-bare'), hidden(kids[0])], [false, false], 'with the page additions off, that paragraph gets its font size back');
  }
};
