// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The session list's close action, which Agent Plus asks of the Codex source so that a supervisor can close a
 * conversation it leads: this window's editor tabs on the conversation are closed and the conversation stays. A
 * conversation shown only in Codex's sidebar, or not shown here at all, is refused with the reason.
 */
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ eq, tmp, root }) => {
  const { vscode, control } = fake.create();
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const home = tmp('home');
  const made = fixture.codexHome(home, [{ title: 'In a tab', cwd: home, turns: [{}] }, { title: 'In the sidebar', cwd: home, turns: [{}] },
    { title: 'Nowhere here', cwd: home, turns: [{}] }]);
  process.env.CODEX_HOME = home;
  control.state.config = { reopenDroppedTabs: false };
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], features: ['sessionList'],
    sessionListManages: () => true,
    registerSource: (s) => { control.state.source = s; return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; } } } });
  /* VS Code closes the tabs it is given and the window then lists them no more. */
  const asked = [];
  vscode.window.tabGroups.close = async (list) => {
    asked.push(list.length);
    for (const g of control.groups) g.tabs = g.tabs.filter((t) => !list.includes(t));
    return true;
  };
  const ext = require(path.join(root, 'extension.js'));
  const subs = [];
  await ext.activate({ subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true }),
    globalStorageUri: vscode.Uri.file(tmp('gs')), extensionPath: root });
  await tick(300);
  const src = control.state.source;
  const patching = require(path.join(root, 'src', 'patching.js'));
  try {
    eq(!!src && src.sessionActions.close, true, 'the source lists close among its session actions');
    control.setTabs([control.codexTab(made[0].id), { label: 'notes.txt', input: new vscode.TabInputText(vscode.Uri.file(path.join(home, 'notes.txt'))) },
      control.codexTab(made[0].id)]);
    eq(await src.runSessionAction('close', [made[0].id], {}), { results: [{ sessionId: made[0].id, outcome: 'done' }] },
      'a conversation open in tabs here is closed');
    eq([asked, control.groups[0].tabs.map((t) => t.label)], [[2], ['notes.txt']], 'both of its tabs go, in one call, and the other editor stays');
    eq(await src.runSessionAction('close', [made[2].id], {}),
      { results: [{ sessionId: made[2].id, outcome: 'refused', reason: 'this window does not show it' }] }, 'one this window does not show is refused');
    /* Codex's sidebar, visible, as the patch's hooks hand it over, following the second conversation. */
    const provider = { sidebarView: { visible: true, onDidChangeVisibility() { return { dispose() {} }; } }, postMessageToSidebar() {}, navigateToRoute() {} };
    globalThis.__codexExtrasMessage({ id: 'sidebar page' }, { type: 'codex-extras', kind: 'none' }, provider);
    globalThis.__codexExtrasBroadcast('thread-stream-following-changed', { conversationId: made[1].id, following: true });
    eq(patching.sidebarShowing(), made[1].id, 'the sidebar shows the second conversation');
    eq(await src.runSessionAction('close', [made[1].id], {}), { results: [{ sessionId: made[1].id, outcome: 'refused',
      reason: 'it is shown in the sidebar here, and only an editor tab can be closed' }] }, 'one shown only in the sidebar is refused, as only a tab can be closed');
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
  }
};
