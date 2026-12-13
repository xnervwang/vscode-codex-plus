// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * src/supervisors.js finds the supervisor a message's first line names, by the key <sourceId>:<sessionId> the page
 * sends, first among the supervisors Agent Plus lists for the conversation and then among every agent's conversations.
 * Its title goes on the badge, and its agent opens it.
 */
const SUP = '7c1e2d3f-2222-7000-8000-0000000000d1';
const THREAD = '01a2f3f3-0000-7000-8000-0000000000d2';
const KEY = `claude-code:${SUP}`;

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
  const links = { openSession: async (id, opts) => { ran.push(['openSession', id, opts && opts.sourceId]); return id === SUP; } };
  const sup = createSupervisors({ core, links, exec: async (...a) => { ran.push(a); } });

  eq([sup.named(THREAD, `CLAUDE-CODE:${SUP.toUpperCase()}`), asked], [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', cwd: '' }, [['codex', THREAD]]],
    'a supervisor Agent Plus lists for the conversation is found in that list first, its key matched in any case, under the title Agent Plus gives it');
  stewards = [];
  eq(sup.named(THREAD, KEY), { sourceId: 'claude-code', sessionId: SUP, title: 'Night desk', cwd: '/w/z' },
    'one it does not list is looked for among every agent\'s conversations');
  all = [];
  eq([sup.named(THREAD, KEY), sup.titles(THREAD, [KEY, 'claude-code:feedf00d-0000-4000-8000-000000000000'])],
    [null, { [KEY]: '', 'claude-code:feedf00d-0000-4000-8000-000000000000': '' }], 'and a supervisor found nowhere gets no title, so the page keeps the title on the line');

  /* Supervisors of other agents. */
  const OC = 'ses_5f2c8a1b9dQ', CX = '019a6a10-0000-7000-8000-0000000000d1';
  stewards = [{ sourceId: 'opencode-plus', sessionId: OC, title: 'Parser lead', open: true, lead: true }];
  all = [{ sourceId: 'codex', sessionId: CX, title: 'Release desk', cwd: '/w/r' }, { sourceId: 'claude-code', sessionId: SUP, title: 'Night desk', cwd: '/w/z' }];
  eq([sup.named(THREAD, `opencode-plus:${OC}`), sup.named(THREAD, `codex:${CX}`)],
    [{ sourceId: 'opencode-plus', sessionId: OC, title: 'Parser lead', cwd: '' }, { sourceId: 'codex', sessionId: CX, title: 'Release desk', cwd: '/w/r' }],
    'a key names a supervisor of OpenCode Agent Plus or of Codex, with its session id as that agent writes it');
  eq([sup.named(THREAD, `opencode:${OC}`), sup.isSupervisor(THREAD, 'opencode', OC), sup.isSupervisor(THREAD, 'opencode-plus', OC)],
    [{ sourceId: 'opencode-plus', sessionId: OC, title: 'Parser lead', cwd: '' }, true, true],
    'OpenCode\'s source ids opencode and opencode-plus name one source: a key with either finds the supervisor, under the id Agent Plus lists it with');
  stewards = [{ sourceId: 'opencode', sessionId: OC, title: 'Parser lead', open: true, lead: true }];
  eq([sup.named(THREAD, `opencode-plus:${OC}`), sup.isSupervisor(THREAD, 'opencode-plus', OC), sup.isSupervisor(THREAD, 'codex', OC)],
    [{ sourceId: 'opencode', sessionId: OC, title: 'Parser lead', cwd: '' }, true, false],
    'and once OpenCode Agent Plus registers as opencode, a key with the earlier id still finds it, while another agent\'s id does not');
  stewards = [{ sourceId: 'opencode-plus', sessionId: OC, title: 'Parser lead', open: true, lead: true }];
  eq([sup.named(THREAD, `codex:${SUP}`), sup.named(THREAD, `claude-code:${CX}`), sup.named(THREAD, SUP), sup.named(THREAD, 'codex:'), sup.named(THREAD, ':x')],
    [null, null, null, null, null],
    'a session id under another agent than its own is not that supervisor, and a bare id or a key missing a part names no one');
  stewards.push({ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', open: true, lead: false });
  eq(sup.titles(THREAD, [`opencode-plus:${OC}`, KEY, `opencode-plus:${OC.toLowerCase()}`]),
    { [`opencode-plus:${OC}`]: 'Parser lead', [KEY]: 'Night desk (lead)', [`opencode-plus:${OC.toLowerCase()}`]: 'Parser lead' },
    'titles come back under each key as the page asked; an OpenCode session id keeps its case, and a Claude Code supervisor is under claude-code:<session id>');

  stewards = [{ sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', open: false, lead: true }];
  all = [];
  eq([await sup.open(THREAD, KEY), ran.pop()], [true, ['agentPlus.openConversation', { sourceId: 'claude-code', sessionId: SUP, title: 'Night desk (lead)', cwd: '' }]],
    'opening it runs Agent Plus\'s Open with the supervisor\'s own agent');
  stewards = [];
  eq([await sup.open(THREAD, KEY), ran.pop()], [true, ['openSession', SUP, 'claude-code']],
    'if Agent Plus does not name it yet, opening it waits for it among that agent\'s conversations');
  eq([await sup.open(THREAD, 'claude-code:feedf00d-0000-4000-8000-000000000000'), await sup.open(THREAD, 'nothing')], [false, false],
    'and a supervisor never found, or a key that is not one, is not opened');

  const ping = [];
  sup.onChange(() => ping.push(1));
  fired.forEach((fn) => fn());
  eq(ping.length, 1, 'a change of Agent Plus\'s supervisors is passed on');

  const old = createSupervisors({ core: { features: [], stewardsOf() { throw new Error('not offered'); } } });
  let threw = null;
  try { eq([old.named(THREAD, KEY), await old.open(THREAD, KEY)], [null, false], 'an older Agent Plus, without these features, names no supervisor'); } catch (e) { threw = e; }
  eq(threw, null, 'and nothing throws');
};
