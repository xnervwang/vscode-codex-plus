// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor label at the right end of the plan bar in Codex's page (src/page/codex-extras-page.js makePlanBar), on
 * the stand-in DOM. The page draws it with Agent Plus's shared fragment from the supervisors in the summary the host
 * sends, in the language of the badge on a supervisor's message (codexPlus.supervisorBadgeLanguage, or VS Code's
 * display language while that is auto), and a click on a label naming the lead sends the host that lead. The window test
 * (test/vscode/ui.js) checks the label on Codex's own page.
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

const BOX = { top: 602, left: 8, width: 1084, height: 142 };

function page(root) {
  const dom = createDom();
  const { el } = dom;
  const box = el('div', { attrs: { 'data-codex-composer-root': '' }, rect: Object.assign({}, BOX) });
  const body = el('body', { kids: [box] });
  dom.setBody(body);
  const posted = [];
  const listeners = {};
  const win = { acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }), addEventListener: (t, fn) => { listeners[t] = fn; },
    location: { pathname: '/index.html', hash: '' }, innerHeight: 760, innerWidth: 1100 };
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), vm.createContext(Object.assign({ globalThis: win }, dom.sandbox)));
  const q = (sel) => dom.document.root.querySelectorAll(sel);
  return { dom, box, body, posted, q, send(m) { listeners.message({ data: m }); } };
}

const LEAD = { sourceId: 'claude-code', sessionId: 'feedf00d-3333-4444-8555-666666666666', title: 'Night desk', open: false };
const WATCH = { sourceId: 'codex', sessionId: '01a2f3f3-0000-7000-8000-0000000000d2', title: 'Release desk', open: true };
const PLAN = { total: 2, done: 0, counts: { discussing: 0, todo: 1, doing: 1, waiting: 0, parked: 0, done: 0 },
  current: { number: '1', title: 'Change the retry delay', state: 'doing', dim: false }, allDone: false, questions: 0,
  open: [{ number: '1', title: 'Change the retry delay', state: 'doing', depth: 1 }, { number: '2', title: 'Update the docs', state: 'todo', depth: 1 }] };
const withSupervisors = (supervisors) => Object.assign({}, PLAN, { supervisors });
const bar = (summary) => ({ type: 'codex-extras-plan-bar', on: true, summary });
const view = (m) => Object.assign({ type: 'codex-extras-view', timestamps: false, navigation: false, userColor: '', userEdge: false }, m);

module.exports = async ({ eq, root }) => {
  const p = page(root);
  const drawn = () => p.q('[data-codex-extras="plan-bar"]')[0] || null;
  const labelEl = () => (drawn() ? drawn().querySelector('.apb-sup') : null);
  /* The label as drawn: its words, the grey mark after them, whether it is a button of its own, its language, and the
     part that follows it on the bar. */
  const label = () => {
    const s = labelEl();
    if (!s) return null;
    const t = s.querySelector('.apb-text'), d = s.querySelector('.apb-sup-dim');
    return { text: t ? t.textContent : '', dim: d ? d.textContent : '', role: s.getAttribute('role'), lang: s.lang,
      next: s.nextElementSibling ? s.nextElementSibling.className : '' };
  };
  const clicks = () => p.posted.filter((m) => m.kind === 'planBar');

  p.send(view({}));
  p.send(bar(PLAN));
  eq([!!drawn(), label()], [true, null], 'a summary without supervisors draws the bar with no supervisor label');

  p.send(bar(withSupervisors({ lead: LEAD, observers: [WATCH], manages: 0 })));
  eq(label(), { text: 'Supervisor: Night desk', dim: 'not open', role: 'button', lang: 'en', next: 'apb-chev' },
    'with a lead in the summary the bar ends with Supervisor: and its title, not open after it while no window shows it, just before '
    + 'the arrow, in English as VS Code\'s display language is, and as a button of its own since the page gave the bar onSupervisor');

  p.posted.length = 0;
  labelEl().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'supervisor', sourceId: LEAD.sourceId, sessionId: LEAD.sessionId }],
    'a click on it sends the host the lead it names, and not the bar\'s own click as well');
  p.posted.length = 0;
  labelEl().bubble('keydown', { key: 'Enter' });
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'supervisor', sourceId: LEAD.sourceId, sessionId: LEAD.sessionId }],
    'and so does Enter on it');

  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(label() && [label().text, label().dim, label().lang], ['主管：Night desk', '未打开', 'zh-CN'],
    'codexPlus.supervisorBadgeLanguage set to Chinese puts the label in Chinese with the next view message, as it does the badge on a '
    + 'supervisor\'s message, the title as it stands');
  p.send(view({ supervisorLanguage: 'english', displayLanguage: 'zh-cn' }));
  eq(label() && label().text, 'Supervisor: Night desk', 'set to English it is English whatever VS Code\'s display language');
  p.send(view({ displayLanguage: 'zh-tw' }));
  eq(label() && label().text, '主管：Night desk', 'and set to auto it follows a Chinese display language');
  p.send(view({ displayLanguage: 'en' }));
  eq(label() && label().text, 'Supervisor: Night desk', 'or an English one');

  p.send(bar(withSupervisors({ lead: Object.assign({}, LEAD, { open: true }), observers: [], manages: 0 })));
  eq(label() && [label().text, label().dim], ['Supervisor: Night desk', ''], 'a lead whose window is open has no not open after it');

  p.send(bar(withSupervisors({ lead: null, observers: [WATCH], manages: 0 })));
  eq(label() && [label().text, label().role], ['No lead supervisor', null], 'with only an observer the label says no supervisor leads, '
    + 'and is not a button of its own');
  p.posted.length = 0;
  labelEl().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'open' }], 'so a click on it is a click on the bar, which shows the plan');

  p.send(bar(withSupervisors({ lead: null, observers: [], manages: 3 })));
  eq(label() && [label().text, label().role], ['Manages 3 conversations', null], 'a supervisor\'s own conversation says how many '
    + 'conversations it manages');
  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(label() && label().text, '管着 3 个对话', 'in Chinese too');
  p.send(view({}));

  p.send(bar(PLAN));
  eq([!!drawn(), label()], [true, null], 'and a summary whose supervisors are gone takes the label away, leaving the bar');

  /* A page whose first view message is already Chinese, before any summary has come. */
  const p2 = page(root);
  p2.send(view({ supervisorLanguage: 'chinese' }));
  p2.send(bar(withSupervisors({ lead: LEAD, observers: [], manages: 0 })));
  const first = p2.q('[data-codex-extras="plan-bar"] .apb-sup .apb-text')[0];
  eq(first && first.textContent, '主管：Night desk', 'a bar made while the setting is Chinese is drawn in Chinese at once');
};
