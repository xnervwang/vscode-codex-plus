// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * src/supervisors.js finds the supervisor a message's first line names, first among the supervisors Agent Plus lists
 * for the conversation and then among every agent's conversations. Its title goes on the badge, and its agent opens it.
 */
const SUP = '7c1e2d3f-2222-7000-8000-0000000000d1';
const THREAD = '01a2f3f3-0000-7000-8000-0000000000d2';

module.exports = async ({ eq }) => {
  const { createSupervisors } = require('../../src/supervisors');
  const asked = [], ran = [];
  let stewards = [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', open: true, lead: true }];
  let all = [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk', cwd: '/w/z' }];
  const fired = [];
  const core = { features: ['stewardList', 'allConversations'],
    stewardsOf(sourceId, sessionId) { asked.push([sourceId, sessionId]); return stewards; },
    allConversations() { return all; },
    onDidChangeStewards(fn) { fired.push(fn); return { dispose() {} }; } };
  const links = { openSession: async (id) => { ran.push(['openSession', id]); return id === SUP; } };
  const sup = createSupervisors({ core, links, exec: async (...a) => { ran.push(a); } });

  eq([sup.named(THREAD, SUP.toUpperCase()), asked], [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', cwd: '' }, [['codex', THREAD]]],
    'a supervisor Agent Plus lists for the conversation is found in that list first, its session id matched in any case, under the title Agent Plus gives it');
  stewards = [];
  eq(sup.named(THREAD, SUP), { sourceId: 'claude-code', sessionId: SUP, title: 'Night desk', cwd: '/w/z' },
    'one it does not list is looked for among every agent\'s conversations');
  all = [];
  eq([sup.named(THREAD, SUP), sup.titles(THREAD, [SUP.toUpperCase(), 'feedf00d-0000-4000-8000-000000000000'])],
    [null, { [SUP]: '', 'feedf00d-0000-4000-8000-000000000000': '' }], 'and a supervisor found nowhere gets no title, so the page keeps the title on the line');

  stewards = [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', open: false, lead: true }];
  eq([await sup.open(THREAD, SUP), ran.pop()], [true, ['agentPlus.openConversation', { sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', cwd: '' }]],
    'opening it runs Agent Plus\'s Open with the supervisor\'s own agent');
  stewards = [];
  eq([await sup.open(THREAD, SUP), ran.pop()], [true, ['openSession', SUP]],
    'if Agent Plus does not name it yet, opening it waits for it among every agent\'s conversations');
  eq(await sup.open(THREAD, 'feedf00d-0000-4000-8000-000000000000'), false, 'and a supervisor never found is not opened');

  const ping = [];
  sup.onChange(() => ping.push(1));
  fired.forEach((fn) => fn());
  eq(ping.length, 1, 'a change of Agent Plus\'s supervisors is passed on');

  const old = createSupervisors({ core: { features: [], stewardsOf() { throw new Error('not offered'); } } });
  let threw = null;
  try { eq([old.named(THREAD, SUP), await old.open(THREAD, SUP)], [null, false], 'an older Agent Plus, without these features, names no supervisor'); } catch (e) { threw = e; }
  eq(threw, null, 'and nothing throws');
};
