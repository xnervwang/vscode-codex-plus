// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * An answer or a supervisor's message sent to a Codex conversation on the app-server connection (src/patching.js
 * deliver): turn/start while no turn runs, turn/steer into the running one, and the message box only when the
 * app-server cannot take it. Nothing of it goes near the page's message box, so a draft there stays as it is.
 */
const fake = require('../fake-vscode');

const TEXT = 'Sent by the supervisor "Lead desk" (0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c09) for the user:\nRun the tests again.';

module.exports = async ({ eq, tmp }) => {
  const { vscode } = fake.create();
  fake.install(vscode);
  delete require.cache[require.resolve('../../src/patching')];
  const patching = require('../../src/patching');
  patching.installHooks();
  const logged = [];
  patching.activate({ subscriptions: [], globalStorageUri: vscode.Uri.file(tmp('gs')), globalState: fake.memento() }, {
    vscode, log: (m) => logged.push(m), settings: () => ({ patchCodex: 'off', chime: false, figures: false }),
    source: { onDidChangeConversations: () => ({ dispose() {} }), _focus() {}, listConversations: async () => [], logo: null },
    context: { globalStorageUri: vscode.Uri.file(tmp('gs2')) } });

  const THREAD = '019a6a10-0000-7000-8000-0000000000b1';
  const requests = [], page = [];
  let handler = null, answer = (r) => ({ id: r.id, result: {} });
  const conn = {
    registerProvider(name, h) { handler = Object.assign({ name }, h); return { dispose() { handler = null; } }; },
    sendRequest(name, id, method, params) {
      requests.push({ name, method, params });
      const a = answer({ id, method, params });
      if (a) setImmediate(() => handler && handler.onResult(a));
    },
  };
  let revealed = 0;
  /* For each reveal, whether it kept the focus where it was (WebviewPanel.reveal's preserveFocus). */
  const reveals = [];
  const provider = {
    codexMcpConnection: conn,
    sendMessageToPanel: (panel, msg) => page.push(msg.type),
    navigateToRoute: () => page.push('sidebar route'),
    postMessageToWebview: (webview, msg) => {
      if (msg.type !== 'codex-extras-answer') return;
      page.push(msg.type);
      setImmediate(() => globalThis.__codexExtrasMessage(webview, { kind: 'answer', id: msg.id, outcome: 'submitted' }, provider));
    },
    postMessageToSidebar: () => {},
  };
  const panel = { webview: {}, reveal(column, preserveFocus) { revealed++; reveals.push(preserveFocus === true); }, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(panel, THREAD, provider);
  const send = async (opts) => {
    requests.length = 0;
    page.length = 0;
    logged.length = 0;
    revealed = 0;
    reveals.length = 0;
    const r = await patching.deliver(THREAD, TEXT, opts);
    return { outcome: r.outcome, sent: requests.map((q) => [q.method, q.params.expectedTurnId || '']), page: page.slice(), revealed };
  };
  const notify = (method, turn) => globalThis.__codexExtrasAppServer('notification', { method, params: { threadId: THREAD, turn: { id: turn } } });

  /* No turn running. */
  const idle = await send();
  eq(idle, { outcome: 'submitted', sent: [['turn/start', '']], page: [], revealed: 0 },
    'with no turn running, the message starts one with turn/start, nothing goes to the page, and its tab is not brought forward');
  eq([requests[0].name.startsWith('CodexPlus'), requests[0].params], [true, { threadId: THREAD, input: [{ type: 'text', text: TEXT }] }],
    'under this extension\'s own provider name, as one text input holding the whole message, the supervisor\'s line included');

  /* A turn this window heard start. */
  notify('turn/started', 'turn-1');
  eq(await send(), { outcome: 'submitted', sent: [['turn/steer', 'turn-1']], page: [], revealed: 0 },
    'while a turn runs, turn/steer puts the message into that turn, naming it, and no new turn starts');

  /* The window heard turn-1 start, but turn-2 is the one running now. */
  answer = (r) => (r.method === 'turn/steer' && r.params.expectedTurnId === 'turn-1'
    ? { id: r.id, error: { code: -32600, message: 'expected active turn id `turn-1` but found `turn-2`' } } : { id: r.id, result: { turnId: 'turn-2' } });
  eq(await send(), { outcome: 'submitted', sent: [['turn/steer', 'turn-1'], ['turn/steer', 'turn-2']], page: [], revealed: 0 },
    'a turn/steer naming a stale turn is refused with the running turn\'s id, and the message is steered into that turn');

  /* The turn ended without this window hearing it. */
  answer = (r) => (r.method === 'turn/steer' ? { id: r.id, error: { code: -32600, message: 'no active turn to steer' } } : { id: r.id, result: {} });
  eq(await send(), { outcome: 'submitted', sent: [['turn/steer', 'turn-1'], ['turn/start', '']], page: [], revealed: 0 },
    'when no turn runs any more, the message starts one');

  answer = (r) => ({ id: r.id, result: {} });
  notify('turn/completed', 'turn-1');
  eq((await send()).sent, [['turn/start', '']], 'after turn/completed, a message starts a turn again');

  /* No answer in time: the message may have arrived, so it is not sent another way as well. */
  answer = () => null;
  const late = await send({ waitMs: 30 });
  eq([late.outcome, late.page], ['uncertain', []], 'with no answer in time the outcome is uncertain, and the message box is left alone');

  /* The app-server has not loaded the conversation yet: the tab was handed over a moment ago, so its page may still be
     loading it. `refusals` turn/start answers are "thread not found", the rest are accepted. */
  const notLoadedFor = (refusals) => {
    let left = refusals;
    return (r) => (r.method === 'turn/start' && left-- > 0 ? { id: r.id, error: { code: -32600, message: `thread not found: ${THREAD}` } } : { id: r.id, result: {} });
  };
  answer = notLoadedFor(2);
  const loadedLater = await send({ loadAgainMs: 0 });
  eq(loadedLater, { outcome: 'submitted', sent: [['turn/start', ''], ['turn/start', ''], ['turn/start', '']], page: [], revealed: 0 },
    'while the tab\'s page is still loading the conversation, turn/start is sent again until the app-server takes it; nothing goes to the message box');
  eq([logged.some((l) => l.includes(THREAD) && /sent 3 times/.test(l)), logged.some((l) => /message box instead/.test(l))], [true, false],
    'and the log says how many times it was sent', logged);

  answer = notLoadedFor(Infinity);
  const neverLoaded = await send({ loadTries: 4, loadAgainMs: 0 });
  eq([neverLoaded.outcome, neverLoaded.sent.length, neverLoaded.page], ['submitted', 4, ['codex-extras-answer', 'navigate-to-route']],
    'refused on every try up to the limit, the message goes through the message box instead');
  eq([logged.some((l) => l.includes(THREAD) && /message box instead: turn\/start: thread not found/.test(l)), logged.some((l) => /still had not/.test(l))], [true, true],
    'and the log says that it did, and why', logged);

  /* A tab handed over long ago that has not been in front since and whose page never started, as a tab restored behind
     another: no page here is loading the conversation until the tab is shown. */
  const rec = patching._registry.get(panel);
  rec.at = 0;
  answer = notLoadedFor(2);
  const woken = await send({ loadAgainMs: 0 });
  eq([woken.outcome, woken.sent.length, woken.page, reveals], ['submitted', 3, [], [true]],
    'for a tab whose page has not started, a refusal brings the tab to the front without the focus, so its page starts, '
      + 'and turn/start is sent again until the app-server takes it; nothing goes to the message box');
  eq(logged.some((l) => l.includes(THREAD) && /sent 3 times .*brought to the front without the focus/.test(l)), true,
    'and the log says the tab was brought to the front', logged);
  answer = notLoadedFor(Infinity);
  const stillNot = await send({ loadTries: 3, loadAgainMs: 0 });
  eq([stillNot.sent.length, stillNot.page, reveals], [3, ['codex-extras-answer', 'navigate-to-route'], [true, false]],
    'if the conversation is still not loaded after the last try, the message goes through the message box, which brings the tab forward with the focus');
  panel.visible = true;
  answer = notLoadedFor(1);
  const front = await send({ loadAgainMs: 0 });
  eq([front.sent.length, reveals], [2, []], 'that tab in front has a page loading the conversation, so turn/start is sent again and the tab is not revealed');
  delete panel.visible;
  globalThis.__codexExtrasMessage(panel.webview, { kind: 'tz', timeZone: 'UTC' }, provider);
  answer = notLoadedFor(1);
  const spoke = await send({ loadAgainMs: 0 });
  eq([spoke.sent.length, spoke.page, reveals], [2, [], []],
    'and so has a tab behind another once its page has started, which keeps running while hidden; it stays behind');

  /* A steer refused for another reason does not start a second turn. */
  notify('turn/started', 'turn-3');
  answer = (r) => (r.method === 'turn/steer' ? { id: r.id, error: { code: -32600, message: 'input rejected' } } : { id: r.id, result: {} });
  const steerRefused = await send();
  eq([steerRefused.sent, steerRefused.page], [[['turn/steer', 'turn-3']], ['codex-extras-answer', 'navigate-to-route']],
    'a steer refused for any other reason goes through the message box, without a turn/start');
  notify('turn/completed', 'turn-3');

  /* A Codex that does not hand over its connection. */
  answer = (r) => ({ id: r.id, result: {} });
  delete provider.codexMcpConnection;
  const none = await send();
  eq([none.outcome, none.sent, none.page], ['submitted', [], ['codex-extras-answer', 'navigate-to-route']],
    'without the app-server connection, it goes through the message box');
  eq(logged.some((l) => /message box instead: turn\/start: this Codex does not hand over its app-server connection/.test(l)), true,
    'and the log says why', logged);
  provider.codexMcpConnection = conn;
  patching._approvals.clear();

  const ownWebview = { id: 'tab' }, toPage = [];
  const watcher = Object.assign({}, provider, { postMessageToWebview: (w, m) => { if (m.type === 'codex-extras-supervisors') toPage.push([w.id, m.titles]); } });
  const panel2 = { webview: ownWebview, reveal() {}, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(panel2, THREAD, watcher);
  let names = { 'claude-code:sup-a': 'Night desk' };
  const askedFor = [], opened = [];
  patching._state().active = true;
  const depsNow = patching._deps();
  depsNow.supervisorTitles = (thread, keys) => { askedFor.push([thread, keys]); return Object.fromEntries(keys.map((i) => [i, names[i] || ''])); };
  depsNow.openSupervisor = async (key, thread) => { opened.push([key, thread]); };
  globalThis.__codexExtrasMessage(ownWebview, { kind: 'supervisorAsk', keys: ['claude-code:sup-a', 'opencode-plus:ses_B', 'sup-c', 7] }, watcher);
  eq([askedFor, toPage], [[[THREAD, ['claude-code:sup-a', 'opencode-plus:ses_B']]], [['tab', { 'claude-code:sup-a': 'Night desk', 'opencode-plus:ses_B': '' }]]],
    'a page that asks about the supervisors on its messages by their keys gets their titles back under the same keys, looked up for the conversation '
      + 'it shows; anything that is not a key is left out');
  patching.refreshSupervisors();
  eq(toPage.length, 1, 'asked again with nothing changed, the page is sent nothing');
  names = { 'claude-code:sup-a': 'Night desk', 'opencode-plus:ses_B': 'Day desk' };
  patching.refreshSupervisors();
  eq(toPage.pop(), ['tab', { 'claude-code:sup-a': 'Night desk', 'opencode-plus:ses_B': 'Day desk' }], 'and once a title changes, it is sent the new ones');
  globalThis.__codexExtrasMessage(ownWebview, { kind: 'openSupervisor', sourceId: 'opencode-plus', sessionId: 'ses_B' }, watcher);
  globalThis.__codexExtrasMessage(ownWebview, { kind: 'openSupervisor', sessionId: 'sup-a' }, watcher);
  await new Promise((r) => setImmediate(r));
  eq(opened, [['opencode-plus:ses_B', THREAD]],
    'a click on a badge opens that supervisor by its agent and session id, looked up among the supervisors of the conversation the page shows, '
      + 'and a click without an agent opens nothing');

  /* The badge's language, for the page (src/page/codex-extras-page.js markSupervisors). */
  const lang = (s) => { const v = patching.viewOf(s); return [v.supervisorLanguage, v.displayLanguage]; };
  eq([lang({}), lang({ supervisorBadgeLanguage: 'chinese', displayLanguage: 'en' }), lang({ supervisorBadgeLanguage: 'english', displayLanguage: 'zh-cn' }),
    lang({ supervisorBadgeLanguage: 'klingon', displayLanguage: 'zh-tw' })],
  [['auto', ''], ['chinese', 'en'], ['english', 'zh-cn'], ['auto', 'zh-tw']],
  'the page is told codexPlus.supervisorBadgeLanguage, auto for anything else, and VS Code\'s display language');
};
