// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The hourglass on the tab of a temporary conversation (src/patching.js expectTemporary). A New tab opened as temporary
 * shows it at once, while its page has no conversation yet; the conversation its page begins is handed to Agent Plus,
 * and from then on Agent Plus's answer decides the hourglass, as it does for any tab. The sidebar's next conversation
 * after a temporary one is asked for there is handed over the same way, but never a conversation begun before the
 * request: one Codex listed at the request, or one whose thread Codex made long before it. A thread Codex made ahead of
 * its first message, shortly before the request, and listed only after it, is a new conversation. The hooks are called
 * by hand, in the shape the patched host calls them (test/parts/37-new-tab.js).
 */
const path = require('path');
const fake = require('../fake-vscode');

const NEW = '01a1abab-0000-7000-8000-00000000000a';
const REFUSED = '01a1abab-0000-7000-8000-00000000000b';
const PLAIN = '01a1abab-0000-7000-8000-00000000000c';
const SIDE = '01a1abab-0000-7000-8000-00000000000d';
const OLD = '01a1abab-0000-7000-8000-00000000000e';
const OLD_IN_TAB = '01a1abab-0000-7000-8000-00000000000f';
const MADE_AHEAD = '01a1abab-0000-7000-8000-000000000010';
const RECENT = '01a1abab-0000-7000-8000-000000000011';
const MADE_AHEAD_SIDE = '01a1abab-0000-7000-8000-000000000012';
const NO_LIST = '01a1abab-0000-7000-8000-000000000013';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ eq, tmp, root }) => {
  const { vscode } = fake.create();
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const patching = require(path.join(root, 'src', 'patching.js'));
  const provider = { sendMessageToPanel() {}, postMessageToWebview() {}, navigateToRoute() {} };
  const changed = new fake.EventEmitter();
  let conversations = [];
  const source = { listConversations: async () => conversations, onDidChangeConversations: changed.event, logo: null, _focus() {} };
  const context = { subscriptions: [], globalState: fake.memento(), globalStorageUri: vscode.Uri.file(tmp('gs')) };
  const temporary = new Set();
  const handed = [];
  /* When Codex made each conversation's thread: OLD and OLD_IN_TAB an hour ago, RECENT two minutes ago, MADE_AHEAD,
     MADE_AHEAD_SIDE and NO_LIST 40 seconds ago; a conversation not in the map is not listed yet when it is handed
     over. */
  const begun = new Map([[OLD, Date.now() - 3600e3], [OLD_IN_TAB, Date.now() - 3600e3], [RECENT, Date.now() - 120e3],
    [MADE_AHEAD, Date.now() - 40e3], [MADE_AHEAD_SIDE, Date.now() - 40e3], [NO_LIST, Date.now() - 40e3]]);
  /* The threads Codex lists, as deps.listedIds gives them: the `conversations` fixture and RECENT. OLD and OLD_IN_TAB
     are left out, so Codex's time for them decides. Null while `lists` is off, as when no snapshot was read. */
  let lists = true;
  const listedIds = () => (lists ? new Set([RECENT, ...conversations.map((c) => c.sessionId)]) : null);
  const said = [];
  patching.installHooks();
  patching.activate(context, { vscode, log: (l) => said.push(l), source, context,
    settings: () => ({ patchCodex: 'off', chime: false, figures: false, enabled: true, timestamps: false }),
    isTemporary: (id) => temporary.has(id), createdAt: (id) => begun.get(id) || 0, listedIds,
    onTemporaryBegun: async (id) => { handed.push(id); if (id === REFUSED) return { ok: false, reason: 'not new' }; temporary.add(id); return { ok: true }; } });
  const panelOf = (id) => ({ webview: { id }, title: 'Codex', visible: true, viewColumn: 1, active: true, iconPath: null,
    reveal() {}, onDidDispose(fn) { this.dispose = fn; } });
  const begin = async (panel, id, title) => {
    globalThis.__codexExtrasPageRequest(panel.webview, { id: `start-${id}`, method: 'thread/start', params: {} }, 'request');
    globalThis.__codexExtrasPageResponse(panel.webview, { id: `start-${id}`, result: { thread: { id } } });
    conversations = conversations.filter((c) => c.sessionId !== id).concat({ sessionId: id, title, state: 'working', working: true });
    await patching.refreshPanels();
    await tick();
    await patching.refreshPanels();
  };

  /* ── a New tab opened as temporary ── */
  patching.expectTemporary('tab');
  const tab = panelOf('temporary new tab');
  globalThis.__codexExtrasPanel(tab, null, provider, '/extension/panel/new');
  eq(tab.title, '⏳ Codex', 'its tab reads "⏳ Codex" at once, before its page has a conversation');
  const plain = panelOf('ordinary new tab');
  globalThis.__codexExtrasPanel(plain, null, provider, '/extension/panel/new');
  eq(plain.title, 'Codex', 'the New tab opened after it is an ordinary one');
  await begin(tab, NEW, 'Draft the notes');
  eq([handed, tab.title], [[NEW], '⏳ Draft the notes'], 'once its page begins a conversation, Agent Plus is handed it, and once Agent Plus takes it the tab keeps the hourglass with its title');
  await begin(plain, PLAIN, 'Plain one');
  eq([handed, plain.title], [[NEW], 'Plain one'], 'the ordinary tab\'s conversation is not handed over and has no hourglass');

  /* ── Keep, and a refusal ── */
  temporary.delete(NEW);
  await patching.refreshPanels();
  eq(tab.title, 'Draft the notes', 'once Agent Plus no longer has it as temporary, as after Keep, the hourglass goes');
  patching.expectTemporary('tab');
  const other = panelOf('refused new tab');
  globalThis.__codexExtrasPanel(other, null, provider, '/extension/panel/new');
  await begin(other, REFUSED, 'Not taken');
  eq([handed.includes(REFUSED), other.title], [true, 'Not taken'], 'a conversation Agent Plus does not take as temporary loses the hourglass');

  /* ── hourglasses in Codex's title, and a New tab long after the request ── */
  temporary.add(NEW);
  conversations = conversations.map((c) => (c.sessionId === NEW ? { ...c, title: '⏳ ⏳ Draft the notes' } : c));
  await patching.refreshPanels();
  eq(tab.title, '⏳ Draft the notes', 'a title Codex has stored with hourglasses in it is shown with a single one');
  patching.expectTemporary('tab');
  const realNow = Date.now;
  Date.now = () => realNow() + 60000;
  const late = panelOf('late new tab');
  try { globalThis.__codexExtrasPanel(late, null, provider, '/extension/panel/new'); } finally { Date.now = realNow; }
  eq(late.title, 'Codex', 'a New tab that opens long after the request is not taken for the temporary one');
  patching.expectTemporary('tab');
  const olden = panelOf('new tab on an existing conversation');
  globalThis.__codexExtrasPanel(olden, null, provider, '/extension/panel/new');
  handed.length = 0;
  await begin(olden, OLD_IN_TAB, 'Begun an hour ago');
  eq([handed, olden.title, said.some((l) => l.includes(`conversation ${OLD_IN_TAB} was begun before`))], [[], 'Begun an hour ago', true],
    'an existing conversation is never handed to Agent Plus, even from a New tab marked temporary, and the log says why');

  /* ── the sidebar ── */
  patching.expectTemporary('sidebar');
  eq(said.filter((l) => /^a temporary conversation is asked for in /.test(l)).slice(-1), ['a temporary conversation is asked for in Codex\'s sidebar'],
    'each request for a temporary conversation has a line in the log naming where');
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: OLD, following: true });
  await tick();
  eq([handed, said.some((l) => l.includes(`conversation ${OLD} was begun before`))], [[], true],
    'an existing conversation the sidebar goes to after a temporary one was asked for there, one picked from Codex\'s history, is not handed over, with a line in the log saying why');
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: SIDE, following: true });
  await tick();
  eq(handed.includes(SIDE), true, 'the sidebar\'s next new conversation after that is handed to Agent Plus');
  handed.length = 0;
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: PLAIN, following: true });
  await tick();
  eq(handed, [], 'and only that one');

  /* ── a thread Codex made before the request ── */
  /* Once text is in the message box of a new conversation page, Codex makes a thread ahead of the first message, and
     gives it to the next new conversation begun in that folder, in whichever page; it lists the thread once that
     message is sent. */
  handed.length = 0;
  patching.expectTemporary('tab');
  const ahead = panelOf('new tab on a thread made before the request');
  globalThis.__codexExtrasPanel(ahead, null, provider, '/extension/panel/new');
  await begin(ahead, MADE_AHEAD, 'Made ahead');
  eq([handed, ahead.title], [[MADE_AHEAD], '⏳ Made ahead'],
    'a New tab marked temporary whose conversation begins on a thread Codex made 40 seconds before the request, and listed only after it, hands that conversation to Agent Plus');
  patching.expectTemporary('tab');
  const recent = panelOf('new tab on a conversation listed at the request');
  globalThis.__codexExtrasPanel(recent, null, provider, '/extension/panel/new');
  handed.length = 0;
  await begin(recent, RECENT, 'Begun two minutes ago');
  eq([handed, recent.title, said.some((l) => l.includes(`conversation ${RECENT} was begun before`))], [[], 'Begun two minutes ago', true],
    'a conversation Codex listed when the request was made is not handed over, though its thread was made only two minutes before');
  /* A conversation a tab shows is never the sidebar's new one, so its tab is closed first. */
  recent.dispose();
  patching.expectTemporary('sidebar');
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: RECENT, following: true });
  await tick();
  eq(handed, [], 'with a temporary conversation asked for in the sidebar, sending the sidebar to a conversation Codex listed at the request does not hand it over');
  conversations = conversations.concat({ sessionId: MADE_AHEAD_SIDE, title: 'Made ahead in the sidebar', state: 'working', working: true });
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: MADE_AHEAD_SIDE, following: true });
  await tick();
  eq(handed, [MADE_AHEAD_SIDE], 'the sidebar\'s next conversation, begun on a thread Codex made 40 seconds before the request and listed after it, is handed over');
  lists = false;
  handed.length = 0;
  patching.expectTemporary('sidebar');
  lists = true;
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: NO_LIST, following: true });
  await tick();
  eq([handed, said.some((l) => l.includes(`conversation ${NO_LIST} was begun before`))], [[], true],
    'with no list of Codex\'s threads at the request, Codex\'s time for the thread decides, so one made 40 seconds before is not handed over');
  for (const p of [tab, plain, other, late, olden, ahead]) { try { p.dispose(); } catch (_) { /* gone */ } }
};
