// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A Codex conversation open only in one of Agent Plus's chat tabs in this window (src/chat-pages.js): the Codex source
 * shows it, a supervisor's message and an answer go to that tab, its prefill is refused, the session list's open brings
 * that tab to the front and its close closes it, and the window's entry names it.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ eq, tmp, root }) => {
  const { vscode, control } = fake.create();
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const home = tmp('home');
  const made = fixture.codexHome(home, [{ title: 'In a chat tab', cwd: home, turns: [{}] }, { title: 'Waiting in a chat tab', cwd: home, turns: [{}] },
    { title: 'Nowhere here', cwd: home, turns: [{}] }]);
  process.env.CODEX_HOME = home;
  control.state.config = { reopenDroppedTabs: false };
  /* Agent Plus's chat pages show the first two conversations; the second waits for an approval. */
  const chat = { shown: new Set([made[0].id, made[1].id]), sent: [], revealed: [], closed: [] };
  const part = Object.freeze({
    sessions: () => [...chat.shown],
    shows: (id) => chat.shown.has(id),
    reveal: async (id) => { chat.revealed.push(id); return chat.shown.has(id); },
    deliver: async (id, text) => {
      chat.sent.push([id, text]);
      return id === made[1].id ? { outcome: 'notReceived', reason: 'it is waiting for an approval', waiting: true } : { outcome: 'submitted', reason: '' };
    },
    close: async (id, opts) => { chat.closed.push([id, opts]); chat.shown.delete(id); return { outcome: 'submitted', reason: '' }; },
    onDidChange: () => ({ dispose() {} }),
  });
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], features: ['sessionList', 'chatPages'],
    sessionListManages: () => true,
    chatPages: (sourceId) => (sourceId === 'codex' ? part : null),
    registerSource: (s) => { control.state.source = s; return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; } } } });
  const ext = require(path.join(root, 'extension.js'));
  const subs = [];
  await ext.activate({ subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true }),
    globalStorageUri: vscode.Uri.file(tmp('gs')), extensionPath: root });
  await tick(300);
  const src = control.state.source;
  const [inChat, waiting, nowhere] = made.map((m) => m.id);
  try {
    eq([src.shows(inChat), src.shownIn(inChat), src.canDeliver(inChat), src.shows(nowhere), src.canDeliver(nowhere)], [true, 'tab', true, false, false],
      'a conversation a chat tab of Agent Plus shows here is shown in this window, in a tab, and takes answers; one nowhere here does not');

    eq(await src.deliverAnswer(inChat, 'Keep going.', { deliveryId: 'd-1' }), { outcome: 'submitted', reason: '' }, 'a supervisor\'s message to it is sent');
    eq(chat.sent, [[inChat, 'Keep going.']], 'and it went into the chat tab, not to Codex\'s panel');
    eq(await src.deliverAnswer(inChat, 'Keep going.', { deliveryId: 'd-1' }), { outcome: 'submitted', reason: '' }, 'handed over again under the same delivery id it gets the same answer');
    eq(chat.sent.length, 1, 'and is not sent a second time');
    eq(await src.deliverAnswer(waiting, 'Yes, go on.', { deliveryId: 'd-2' }), { outcome: 'notReceived', reason: 'it is waiting for an approval', unanswered: true },
      'a conversation that waits for an approval does not take it, and the answer says it may be sent later');

    eq(await src.reveal(inChat), true, 'bringing it to the front works');
    eq(chat.revealed, [inChat], 'through its chat tab');
    const pre = await src.prefill(inChat, 'draft');
    eq([pre.outcome, /chat tab of Agent Plus/.test(pre.reason)], ['notReceived', true], 'a prefill is refused, since it would open the conversation in Codex\'s panel as well');

    control.state.commands.length = 0;
    eq(await src.runSessionAction('open', [inChat], { where: 'tab' }), { results: [{ sessionId: inChat, outcome: 'done' }] }, 'the session list opens it');
    eq([chat.revealed.length, control.state.commands.some(([c]) => /codexPlus\.openThread/.test(c))], [2, false], 'by bringing its chat tab to the front, not by opening it in Codex\'s panel');

    const plan = require(path.join(root, 'src', 'plugin-install.js')).planDir(home);
    src._poll();
    await tick(100);
    const entry = JSON.parse(fs.readFileSync(path.join(plan, 'windows', `${process.pid}.json`), 'utf8'));
    eq([entry.sessions.includes(inChat), entry.sessions.includes(waiting), entry.sessions.includes(nowhere)], [true, true, false],
      'this window\'s entry names the conversations its chat tabs show, so a supervisor\'s message comes to this window');

    const del = await src.runSessionAction('delete', [waiting], {});
    eq(del.results.map((r) => [r.outcome, r.reason]), [['refused', 'it is open or running']], 'a conversation a chat tab shows is not deleted from under it');

    eq(await src.runSessionAction('close', [inChat], {}), { results: [{ sessionId: inChat, outcome: 'done' }] }, 'a close from Agent Plus closes it');
    eq(chat.closed, [[inChat, { confirmed: true }]], 'in its chat tab, as confirmed: Agent Plus checked first that it was not busy');
    eq(src.shows(inChat), false, 'once its tab is gone the window no longer shows it');
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
  }
};
