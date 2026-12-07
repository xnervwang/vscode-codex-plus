// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The supervisor label at the right end of the plan bar in Codex's page (src/page/codex-extras-page.js makePlanBar), on
 * the stand-in DOM. The page draws it with Agent Plus's shared fragment from the supervisors in the summary the host
 * sends, in the language of the badge on a supervisor's message (codexPlus.supervisorBadgeLanguage, or VS Code's
 * display language while the setting is auto), and a click on a label naming the lead sends the host the lead's ids.
 * The window test (test/vscode/ui.js) checks the label on Codex's own page.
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
  /* `dim` is the grey mark after the label's words, and `next` the class of the part of the bar after it. */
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
    'with a lead in the summary the bar shows Supervisor: and the lead\'s title, then not open while no window shows the lead\'s '
    + 'conversation, just before the arrow, in English while VS Code\'s display language is not Chinese, and as a button of its own '
    + 'since the page gave the bar onSupervisor');

  p.posted.length = 0;
  labelEl().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'supervisor', sourceId: LEAD.sourceId, sessionId: LEAD.sessionId }],
    'a click on it sends the host the lead it names, and not the bar\'s own \'open\' as well');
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
  p.send(view({ displayLanguage: 'zh-cn' }));
  eq(label() && label().text, '主管：Night desk', 'and set to auto it follows a Chinese display language');
  p.send(view({ displayLanguage: 'zh-tw' }));
  eq(label() && [label().text, label().dim, label().lang], ['主管：Night desk', '未打開', 'zh-TW'],
    'the page passes a Traditional Chinese display language to the bar unchanged, and the bar shows its Traditional words');
  p.send(view({ supervisorLanguage: 'chinese', displayLanguage: 'zh-hk' }));
  eq(label() && [label().dim, label().lang], ['未打開', 'zh-TW'], 'and also when the setting is Chinese');
  p.send(view({ displayLanguage: 'en' }));
  eq(label() && label().text, 'Supervisor: Night desk', 'or an English one');

  p.send(bar(withSupervisors({ lead: Object.assign({}, LEAD, { open: true }), observers: [], manages: 0 })));
  eq(label() && [label().text, label().dim], ['Supervisor: Night desk', ''], 'with the lead\'s window open, nothing follows its title');

  p.send(bar(withSupervisors({ lead: null, observers: [WATCH], manages: 0 })));
  eq(label() && [label().text, label().role], ['No lead supervisor', null], 'with only an observer the label says no supervisor leads, '
    + 'and is not a button of its own');
  p.posted.length = 0;
  labelEl().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'open' }], 'so a click on it is a click on the bar, which shows the plan');
  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(label() && label().text, '无人监督', 'in Chinese it says no one supervises it');
  p.send(view({}));

  p.send(bar(withSupervisors({ lead: null, observers: [], manages: 3 })));
  eq(label() && [label().text, label().role], ['Manages 3 conversations', null], 'a supervisor\'s own conversation says how many '
    + 'conversations it manages');
  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(label() && label().text, '管着 3 个对话', 'in Chinese too');
  p.send(view({}));

  const MINE = (id, title) => ({ sourceId: 'codex', sessionId: id, title, open: true });
  p.send(bar(withSupervisors({ lead: null, observers: [], leading: [MINE('l1', 'One'), MINE('l2', 'Two')],
    observing: [MINE('o1', 'Three')], manages: 3, self: { sourceId: 'codex', sessionId: 'me' } })));
  eq(label() && [label().text, label().role], ['Leads 2 · Observes 1', null], 'with a summary that lists what a supervisor leads and '
    + 'observes, the label in the supervisor\'s conversation counts each, and is not a button of its own, since the page gave the '
    + 'bar no onManaged callback');
  p.posted.length = 0;
  labelEl().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'open' }], 'a click on that label shows the plan');
  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(label() && label().text, '监督 2 · 旁观 1', 'in Chinese too');
  p.send(view({ displayLanguage: 'zh-tw' }));
  eq(label() && [label().text, label().lang], ['監督 2 · 旁觀 1', 'zh-TW'], 'and in Traditional Chinese for a zh-tw display language');
  p.send(view({}));
  p.send(bar(withSupervisors({ lead: null, observers: [], leading: [], observing: [MINE('o1', 'Three')], manages: 1 })));
  eq(label() && label().text, 'Observes 1', 'and with no conversation led it counts only the ones observed');

  p.send(bar(Object.assign({}, PLAN, { questions: 2 })));
  const ask = () => { const q = drawn() && drawn().querySelector('.apb-q'); return q ? [q.textContent, q.lang] : null; };
  eq(ask(), ['2 to decide', 'en'], 'with questions waiting, "to decide" is in English, like the label');
  p.send(view({ supervisorLanguage: 'chinese' }));
  eq(ask(), ['2 待你定', 'zh-CN'], 'and in Chinese when the setting is Chinese');
  p.send(view({}));

  p.send(bar(PLAN));
  eq([!!drawn(), label()], [true, null], 'and a summary whose supervisors are gone takes the label away, leaving the bar');

  const p2 = page(root);
  p2.send(view({ supervisorLanguage: 'chinese' }));
  p2.send(bar(withSupervisors({ lead: LEAD, observers: [], manages: 0 })));
  const first = p2.q('[data-codex-extras="plan-bar"] .apb-sup .apb-text')[0];
  eq(first && first.textContent, '主管：Night desk', 'set to Chinese before any summary came, a page draws its first label in that language');
};
