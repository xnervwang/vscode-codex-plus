// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The hourglass on the tab of a temporary conversation (src/patching.js expectTemporary). A New tab opened as temporary
 * shows it at once, while its page has no conversation yet; the conversation its page begins is handed to Agent Plus,
 * and from then on Agent Plus's answer decides the hourglass, as it does for any tab. The sidebar's next conversation
 * after a temporary one is asked for there is handed over the same way. The hooks are called by hand, in the shape the
 * patched host calls them (test/parts/37-new-tab.js).
 */
const path = require('path');
const fake = require('../fake-vscode');

const NEW = '01a1abab-0000-7000-8000-00000000000a';
const REFUSED = '01a1abab-0000-7000-8000-00000000000b';
const PLAIN = '01a1abab-0000-7000-8000-00000000000c';
const SIDE = '01a1abab-0000-7000-8000-00000000000d';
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
  patching.installHooks();
  patching.activate(context, { vscode, log: () => {}, source, context,
    settings: () => ({ patchCodex: 'off', chime: false, figures: false, enabled: true, timestamps: false }),
    isTemporary: (id) => temporary.has(id),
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
  eq(tab.title, '⏳ Codex', 'a New tab opened as temporary shows the hourglass before its page has any conversation');
  const plain = panelOf('ordinary new tab');
  globalThis.__codexExtrasPanel(plain, null, provider, '/extension/panel/new');
  eq(plain.title, 'Codex', 'the New tab opened after it is an ordinary one');
  await begin(tab, NEW, 'Draft the notes');
  eq([handed, tab.title], [[NEW], '⏳ Draft the notes'], 'the conversation its page begins is handed to Agent Plus, and once taken the tab keeps the hourglass with its title');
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

  /* ── a title that carries an hourglass of its own, and an older request ── */
  temporary.add(NEW);
  conversations = conversations.map((c) => (c.sessionId === NEW ? { ...c, title: '⏳ ⏳ Draft the notes' } : c));
  await patching.refreshPanels();
  eq(tab.title, '⏳ Draft the notes', 'a title Codex keeps with an hourglass in it is shown with one');
  patching.expectTemporary('tab');
  const realNow = Date.now;
  Date.now = () => realNow() + 60000;
  const late = panelOf('late new tab');
  try { globalThis.__codexExtrasPanel(late, null, provider, '/extension/panel/new'); } finally { Date.now = realNow; }
  eq(late.title, 'Codex', 'a New tab that opens long after the request is not taken for the temporary one');

  /* ── the sidebar ── */
  patching.expectTemporary('sidebar');
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: SIDE, following: true });
  await tick();
  eq(handed.includes(SIDE), true, 'the sidebar\'s next conversation after a temporary one was asked for there is handed to Agent Plus');
  handed.length = 0;
  globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: PLAIN, following: true });
  await tick();
  eq(handed, [], 'and only that one');
  for (const p of [tab, plain, other, late]) { try { p.dispose(); } catch (_) { /* gone */ } }
};
