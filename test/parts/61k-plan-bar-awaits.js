// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What a row waits for, in the plan bar's hover list in Codex's page (src/page/codex-extras-page.js makePlanBar), on the
 * stand-in DOM. Agent Plus's shared fragment draws the link; a click on it sends the host the row's number for a row,
 * or the conversation's ids for a conversation, which src/plan-bars.js turns into Agent Plus's commands. The window
 * test (test/vscode/ui.js) follows both links in Codex's own page.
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
  return { dom, posted, q, send(m) { listeners.message({ data: m }); } };
}

const OTHER = { kind: 'session', sourceId: 'claude-code', sessionId: 'feedf00d-4444-4444-8555-777777777777', title: 'Release desk', doing: 'Tag it' };
const PLAN = { total: 3, done: 0, counts: { discussing: 0, todo: 0, doing: 1, waiting: 2, parked: 0, done: 0 },
  current: { number: '1', title: 'Build the export', state: 'doing', dim: false }, allDone: false, questions: 0,
  open: [{ number: '1', title: 'Build the export', state: 'doing', depth: 1 },
    { number: '2', title: 'Wait for the release desk', state: 'waiting', depth: 1, awaits: OTHER },
    { number: '3', title: 'Ship it', state: 'waiting', depth: 1, awaits: { kind: 'row', number: '1', title: 'Build the export', state: '' } }] };
const view = (m) => Object.assign({ type: 'codex-extras-view', timestamps: false, navigation: false, userColor: '', userEdge: false }, m);

module.exports = async ({ eq, root }) => {
  const p = page(root);
  p.send(view({}));
  p.send({ type: 'codex-extras-plan-bar', on: true, summary: PLAN });
  const bar = () => p.q('[data-codex-extras="plan-bar"]')[0] || null;
  /* Rests the pointer on the bar and lets its hover delay pass, which draws the list of open rows. */
  const hover = () => {
    bar().bubble('mouseover', { target: bar() });
    p.dom.runTimers();
    return [...p.q('.apb-wait[role=link]')];
  };
  const clicks = () => p.posted.filter((m) => m.kind === 'planBar');

  const links = hover();
  eq(links.map((l) => [l.getAttribute('data-session'), l.getAttribute('data-row')]), [[OTHER.sessionId, null], [null, '1']],
    'the hover list has a link under each waiting row, to the conversation and to the row it waits for');

  p.posted.length = 0;
  links.find((l) => l.getAttribute('data-row') === '1').bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'open', row: '1' }],
    'a click on the row a row waits for sends the host only that row\'s number, with the action that shows the plan');

  p.posted.length = 0;
  hover().find((l) => l.getAttribute('data-session')).bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'conversation', sourceId: OTHER.sourceId, sessionId: OTHER.sessionId }],
    'a click on the conversation a row waits for sends the host its ids, and not the lead supervisor\'s action');

  p.posted.length = 0;
  bar().bubble('click');
  eq(clicks(), [{ type: 'codex-extras', kind: 'planBar', action: 'open' }], 'a click elsewhere on the bar still sends no row');
};
