// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Temporary conversations (src/temporary.js): the hourglass drawn before a title and stripped from one, the work plan
 * plugin's scratch folders of a conversation, what is asked of Agent Plus, and the two actions Agent Plus's session list
 * runs for them: create with temporary: true, and delete with temporary: true, which deletes only a conversation
 * Agent Plus still has as temporary and nothing has open, with its scratch folders.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const ID = (n) => `01a1eeee-0000-7000-8000-${String(n).padStart(12, '0')}`;

module.exports = async ({ eq, tmp, root }) => {
  const { vscode, control } = fake.create();
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const temporary = require(path.join(root, 'src', 'temporary.js'));

  /* ── withTemporary and withoutTemporary ── */
  eq([temporary.withTemporary('Fix the build'), temporary.withTemporary('⏳ Fix the build'), temporary.withTemporary('  Fix  ⏳ the build ⏳️ '), temporary.withTemporary('')],
    ['⏳ Fix the build', '⏳ Fix the build', '⏳ Fix the build', '⏳'], 'withTemporary leaves exactly one hourglass, and a space, at the start of the title, wherever the title had hourglasses before');
  eq([temporary.withoutTemporary('⏳ Fix the build'), temporary.withoutTemporary('Fix ⏳︎ the build'), temporary.withoutTemporary(null)], ['Fix the build', 'Fix the build', ''],
    'withoutTemporary takes every hourglass out, in either form');

  /* ── scratchDirsOf and removeScratch ── */
  const home = tmp('home');
  const scratch = (cwd, id) => path.join(home, 'scratch', cwd, id);
  for (const d of [scratch('-local-w', ID(1)), scratch('-other', ID(1)), scratch('-local-w', ID(2))]) {
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'notes.md'), 'x');
  }
  fs.writeFileSync(path.join(home, 'scratch', 'stray-file'), 'x');
  eq(temporary.scratchDirsOf(home, ID(1)).sort(), [scratch('-local-w', ID(1)), scratch('-other', ID(1))].sort(),
    'scratchDirsOf finds every folder named after the conversation, under whichever working folder it was kept');
  eq([temporary.removeScratch(home, ID(1)), temporary.scratchDirsOf(home, ID(1)), fs.existsSync(scratch('-local-w', ID(2)))], [[], [], true],
    'removeScratch removes them and leaves another conversation\'s');
  eq([temporary.scratchDirsOf(tmp('empty'), ID(1)), temporary.removeScratch(tmp('empty'), ID(1))], [[], []], 'with no scratch folder at all there is nothing to remove');

  /* ── createTemporary ── */
  const none = temporary.createTemporary({ core: null });
  eq([none.has(), none.isTemporary(ID(1)), none.ids(), (await none.add(ID(1))).ok], [false, false, [], false],
    'with no Agent Plus, or one without temporary conversations, nothing is temporary and adding one is refused');
  const older = temporary.createTemporary({ core: { features: ['sessionList'] } });
  eq(older.has(), false, 'has() is false for an Agent Plus whose features lack temporary');
  const kept = new Set([ID(5)]);
  const added = [];
  const changed = new fake.EventEmitter();
  const core = {
    features: ['sessionList', 'temporary'],
    isTemporary: (sourceId, id) => sourceId === 'codex' && kept.has(id),
    temporaryIds: (sourceId) => Object.freeze(sourceId === 'codex' ? [...kept] : []),
    onDidChangeTemporary: changed.event,
    addTemporary: async (sourceId, id, opts) => { added.push([sourceId, id, opts]); if (id === ID(9)) return { ok: false, reason: 'not new' }; kept.add(id); changed.fire({ sourceId }); return { ok: true }; },
  };
  const said = [];
  const link = temporary.createTemporary({ core, log: (l) => said.push(l) });
  let heard = 0;
  const sub = link.onDidChange(() => { heard += 1; });
  eq([link.has(), link.isTemporary(ID(5)), link.isTemporary(ID(6)), link.ids()], [true, true, false, [ID(5)]], 'with an Agent Plus that keeps them, isTemporary and ids say which conversations are temporary');
  eq([await link.add(ID(6)), await link.add(ID(9)), added.map((a) => a[2].by)], [{ ok: true, reason: '' }, { ok: false, reason: 'not new' }, ['source', 'source']],
    'a conversation this extension began as temporary is handed to Agent Plus as the source\'s, and a refusal is passed on');
  changed.fire({ sourceId: 'claude' });
  eq([heard, said.length], [1, 2], 'a change to another source\'s list is not heard, and each answer has a line in the log');
  sub.dispose();

  /* ── the session list's two actions ── */
  fixture.codexHome(home, [
    { id: ID(1), title: 'Temporary', cwd: home, turns: [{}] },
    { id: ID(2), title: 'Ordinary', cwd: home, turns: [{}] },
    { id: ID(3), title: 'Temporary and open', cwd: home, turns: [{}] },
    { id: ID(4), title: 'Temporary, open in a terminal', cwd: home, turns: [{}] },
  ]);
  for (const n of [1, 2, 3, 4]) fs.mkdirSync(scratch('-local-w', ID(n)), { recursive: true });
  kept.clear();
  kept.add(ID(1)); kept.add(ID(3)); kept.add(ID(4));
  process.env.CODEX_HOME = home;
  control.state.config = { reopenDroppedTabs: false };
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], ...core,
    sessionListManages: () => true,
    registerSource: (s) => { control.state.source = s; return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; } } } });
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(home), name: 'home', index: 0 }];
  const ext = require(path.join(root, 'extension.js'));
  const subs = [];
  await ext.activate({ subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true }),
    globalStorageUri: vscode.Uri.file(tmp('gs')), extensionPath: root });
  await tick(300);
  const requests = [];
  let handler = null;
  const conn = {
    registerProvider(name, h) { handler = Object.assign({ name }, h); return { dispose() { handler = null; } }; },
    /* Codex refuses to delete a conversation another Codex process holds open, as thread-writer-locks shows it. */
    sendRequest(name, id, method, params) {
      requests.push({ method, params });
      const held = method === 'thread/delete' && params && params.threadId === ID(4);
      setTimeout(() => handler && handler.onResult(held ? { id, error: { code: -32600, message: `thread ${ID(4)} already has an active writer` } } : { id, result: {} }), 1);
    },
  };
  globalThis.__codexExtrasMessage({}, { kind: 'none' }, { codexMcpConnection: conn, postMessageToWebview() {}, sendMessageToPanel() {} });
  const src = control.state.source;
  try {
    eq(src.features.includes('temporary'), true, 'with an Agent Plus that keeps temporary conversations, the source lists temporary among its features');
    control.state.commands.length = 0;
    eq(await src.runSessionAction('create', [], { where: 'tab', temporary: true }), { results: [{ sessionId: '', outcome: 'done' }] },
      'create with temporary: true answers with no conversation, as a New page has none until its first message');
    eq(control.state.commands.map((c) => c[0]).includes('codexPlus.newInTab'), true, 'and opens a New tab, as create does');

    const del = async (...ns) => {
      requests.length = 0;
      const r = await src.runSessionAction('delete', ns.map(ID), { temporary: true });
      await tick();
      return [requests.filter((x) => x.method === 'thread/delete').map((x) => x.params.threadId), r.results.map((x) => (x.outcome === 'done' ? 'done' : `${x.outcome}: ${x.reason}`))];
    };
    eq(await del(2), [[], ['refused: Agent Plus does not have it as a temporary conversation']],
      'an ordinary conversation is not deleted as a temporary one');
    control.setTabs([control.codexTab(ID(3))], 0);
    control.fireTabs();
    await tick(100);
    eq(await del(3), [[], ['refused: it is open or running']], 'nor is a temporary one open in this window');
    eq(await del(4), [[ID(4)], ['refused: it is open in another Codex process']],
      'nor one Codex refuses because another Codex process has it open; that comes back as refused, so Agent Plus tries again later, not as failed');
    eq([fs.existsSync(scratch('-local-w', ID(2))), fs.existsSync(scratch('-local-w', ID(3))), fs.existsSync(scratch('-local-w', ID(4)))], [true, true, true],
      'and their scratch folders stay');
    eq(await del(1), [[ID(1)], ['done']], 'a temporary conversation nothing has open is deleted in Codex');
    eq([fs.existsSync(scratch('-local-w', ID(1))), fs.existsSync(scratch('-local-w', ID(2)))], [false, true], 'and its scratch folder goes with it, and no other');
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
  }
};
