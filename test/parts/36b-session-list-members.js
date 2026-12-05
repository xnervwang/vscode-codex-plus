// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks, in the running extension, the members the Codex source gives Agent Plus's session list. The source lists its
 * features and the conversations of the window's folders, Codex's archived ones included, and hands over the one-time
 * import of Codex's archive, sections and pins. What the list asks of it (rename, a goal, delete) goes to Codex's
 * app-server. The checks also cover what deleting removes, the read marks and Account & usage.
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
  const other = tmp('elsewhere');
  /* A repository and a linked worktree of it, as git writes them: the worktree's .git file and the repository's
     .git/worktrees/<name>/gitdir naming each other. */
  const fsx = require('fs');
  const repo = tmp('repo'), tree = path.join(tmp('trees'), 'feature-x');
  fsx.mkdirSync(path.join(repo, '.git', 'worktrees', 'feature-x'), { recursive: true });
  fsx.mkdirSync(path.join(repo, 'sub'), { recursive: true });
  fsx.mkdirSync(tree, { recursive: true });
  fsx.writeFileSync(path.join(repo, '.git', 'worktrees', 'feature-x', 'gitdir'), path.join(tree, '.git') + '\n');
  fsx.writeFileSync(path.join(repo, '.git', 'worktrees', 'feature-x', 'commondir'), '../..\n');
  fsx.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'feature-x')}\n`);
  const made = fixture.codexHome(home, [{ title: 'First', cwd: home, section: 'sec-1', turns: [{}] }, { title: 'Second', cwd: home, pinned: true, turns: [{}] },
    { title: 'Put away', cwd: home, archived: true, archivedAt: 1000, turns: [{}] }, { title: 'Not here', cwd: other, turns: [{}] },
    { title: 'Shelved', cwd: home, archived: true, archivedAt: 2000, turns: [{}] },
    { title: 'In the repo', cwd: path.join(repo, 'sub'), turns: [{}] }, { title: 'In its worktree', cwd: tree, turns: [{}] }]);
  /* What VS Code gives as the workspace folder can be a symbolic link to where Codex recorded the conversations. */
  const fs = require('fs');
  const link = path.join(tmp('links'), 'home-link');
  let linked = true;
  try { fs.symlinkSync(home, link, 'dir'); } catch (_) { linked = false; }
  process.env.CODEX_HOME = home;
  control.state.config = { reopenDroppedTabs: false };
  let manages = true;
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], features: ['sessionList'],
    sessionListManages: () => manages,
    registerSource: (s) => { control.state.source = s; return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; } } } });
  const ext = require(path.join(root, 'extension.js'));
  const subs = [];
  const colors = { [made[0].id]: 'green' };
  await ext.activate({ subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true, 'codexPlus.titleColors': colors }),
    globalStorageUri: vscode.Uri.file(tmp('gs')), extensionPath: root });
  await tick(300);
  const requests = [];
  let handler = null;
  let answer = (id) => ({ id, result: {} });
  const conn = {
    registerProvider(name, h) { handler = Object.assign({ name }, h); return { dispose() { handler = null; } }; },
    sendRequest(name, id, method, params) { requests.push({ method, params }); setTimeout(() => handler && handler.onResult(answer(id, method)), 1); },
  };
  globalThis.__codexExtrasMessage({}, { kind: 'none' }, { codexMcpConnection: conn, postMessageToWebview() {}, sendMessageToPanel() {} });
  const src = control.state.source;
  const sent = () => requests.filter((r) => r.method !== 'threadSection/list').map((r) => [r.method, r.params]);
  try {
    eq(['sessions', 'sessionImport', 'sessionSeen', 'accountInfo'].every((f) => src.features.includes(f)), true, 'the source lists the session list\'s features');
    const page = await src.listSessions({ folders: [home], cursor: null, limit: 500 });
    const byTitle = Object.fromEntries(page.sessions.map((s) => [s.title, s]));
    eq([Object.keys(byTitle).sort(), page.cursor, byTitle.First.kind, byTitle.First.createdAt > 0, typeof byTitle.First.detail],
      [['First', 'Put away', 'Second', 'Shelved'], null, 'user', true, 'boolean'],
      'it lists the conversations of the window\'s folders, the ones Codex archived among them, and none of another folder');
    if (linked) {
      const via = await src.listSessions({ folders: [link], cursor: null, limit: 500 });
      eq(via.sessions.map((x) => x.title).sort(), ['First', 'Put away', 'Second', 'Shelved'], 'a folder given through a symbolic link holds the conversations recorded under the real path');
    }
    const holdersOf = src.holdersOf;
    src.holdersOf = (id) => (id === made[0].id ? [{ pid: 7, kind: 'terminal', label: 'terminal pts/3 in ~/w', detail: ['process 7'] }] : []);
    const held = Object.fromEntries((await src.listSessions({ folders: [home], cursor: null, limit: 500 })).sessions.map((x) => [x.title, x.elsewhere]));
    src.holdersOf = holdersOf;
    eq([held.First, held.Second], [[{ kind: 'terminal', label: 'terminal pts/3 in ~/w', detail: ['process 7'], running: false }], undefined],
      'a conversation another Codex process holds open names that place, and the others name none');
    const rowsIn = async (folder) => (await src.listSessions({ folders: [folder], cursor: null, limit: 500 })).sessions.map((x) => [x.title, x.worktree || '']).sort();
    eq([await rowsIn(path.join(repo, 'sub')), await rowsIn(tree)], [[['In its worktree', 'feature-x'], ['In the repo', '']], [['In its worktree', ''], ['In the repo', path.basename(repo)]]],
      'a conversation in a linked git worktree of the folder\'s repository is listed with the worktree\'s name, and from the worktree the main one is');
    const seenTimes = (await src.listSessions({ folders: [home], cursor: null, limit: 500 })).sessions.map((x) => x.viewedAt);
    eq(seenTimes.every((v) => Number.isFinite(v) && v > 0), true, 'each conversation says when the user last saw it, for the list\'s read marks');
    const two = await src.listSessions({ folders: [home], cursor: null, limit: 2 });
    eq([two.sessions.length, two.cursor], [2, '2'], 'a page at a time');
    let built = 0;
    const holders = src.holdersOf;
    src.holdersOf = (id) => { built++; return holders(id); };
    const rest = await src.listSessions({ folders: [home], cursor: two.cursor, limit: 2 });
    src.holdersOf = holders;
    eq([rest.sessions.length, rest.cursor, built], [2, null, 2], 'and only the rows of the page asked for are built');
    /* Codex records its pass over the rollouts in backfill_state; until it is complete the archived marks may be missing. */
    const { DatabaseSync } = require('node:sqlite');
    const state = new DatabaseSync(path.join(home, 'state_5.sqlite'));
    state.exec("update backfill_state set status = 'running'");
    await src._poll({ force: true });
    const early = await src.importSessions({ folders: [home] });
    state.exec("update backfill_state set status = 'complete'");
    state.close();
    await src._poll({ force: true });
    const got = await src.importSessions({ folders: [home] });
    eq([early, !!got], [null, true], 'while Codex is still filling its database from the rollouts there is nothing to import yet, and once it has finished there is');
    got.archived.sort((x, y) => x.at - y.at);
    eq(got, { archived: [{ sessionId: made[2].id, at: 1000000 }, { sessionId: made[4].id, at: 2000000 }], groups: [{ name: 'Pinned', sessionIds: [made[0].id] }],
      pinned: [made[1].id], colors: { [made[0].id]: 'green' } },
    'the import hands over what Codex archived, its sections as groups, what it pinned, and the title colours');

    requests.length = 0;
    eq(await src.runSessionAction('rename', [made[0].id], { title: '  Renamed   one ' }), { results: [{ sessionId: made[0].id, outcome: 'done' }] }, 'a rename is done');
    await tick();
    eq(sent(), [['thread/name/set', { threadId: made[0].id, name: 'Renamed one' }]], 'and sent to Codex, tidied');
    /* Who renamed it, kept beside its plan (src/title-record.js). */
    const titles = require(path.join(root, 'src', 'title-record.js'));
    const plans = require(path.join(root, 'src', 'plugin-install.js')).planDir(home);
    fs.mkdirSync(plans, { recursive: true });
    const recOf = () => { const r = titles.read(plans, made[0].id); return r && [r.title, r.by, r.steward]; };
    await src.runSessionAction('rename', [made[0].id], { title: 'Renamed by the list' });
    eq(recOf(), ['Renamed by the list', 'user', ''], 'a rename from the list is recorded as the user\'s');
    const SUP = '01a1b0b0-0000-7000-8000-0000000000aa';
    eq(await src.runSessionAction('rename', [made[0].id], { title: 'By the supervisor', by: 'supervisor', steward: SUP }),
      { results: [{ sessionId: made[0].id, outcome: 'refused', reason: 'the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead' }] },
      'a supervisor\'s rename of a title the user chose is refused, saying why');
    /* The title the fake Codex still lists, so that the worker's list read in the meantime has nothing to write. */
    titles.write(plans, made[0].id, { title: 'First', by: 'extension', at: Date.now() - 86400e3 });
    eq((await src.runSessionAction('rename', [made[0].id], { title: 'By the supervisor', by: 'supervisor', steward: SUP })).results[0].outcome, 'done',
      'and a supervisor\'s rename of a title Codex gave goes ahead');
    eq(recOf(), ['By the supervisor', 'supervisor', SUP], 'recorded as the supervisor\'s, with its session id');
    const wide = await src.runSessionAction('rename', [made[0].id], { title: '一'.repeat(17), by: 'supervisor', steward: SUP });
    eq([wide.results[0].outcome, /34 wide/.test(wide.results[0].reason)], ['refused', true], 'and a supervisor\'s title wider than 32 is refused');
    eq((await src.runSessionAction('rename', [made[0].id], { title: 'The user asked', by: 'user', steward: SUP })).results[0].outcome, 'done',
      'while one the user asked a supervisor for comes as the user\'s and goes ahead');
    eq(recOf(), ['The user asked', 'user', ''], 'and is recorded as the user\'s');
    requests.length = 0;
    answer = (id, method) => (method === 'thread/name/set' ? { id, error: { code: -32600, message: 'thread not found' } } : { id, result: {} });
    await src.runSessionAction('rename', [made[0].id], { title: 'Refused by Codex' });
    answer = (id) => ({ id, result: {} });
    eq(recOf(), ['The user asked', 'user', ''], 'a rename Codex refuses leaves the record as it was');
    requests.length = 0;
    requests.length = 0;
    await src.runSessionAction('goal.pause', [made[0].id], {});
    await src.runSessionAction('goal.clear', [made[0].id], {});
    await tick();
    eq(sent(), [['thread/goal/set', { threadId: made[0].id, origin: 'user', status: 'paused' }], ['thread/goal/clear', { threadId: made[0].id, origin: 'user' }]],
      'Pause Goal and Clear Goal go to Codex as the user\'s');
    eq((await src.runSessionAction('fly', [made[0].id], {})).results[0].outcome, 'refused', 'an action it does not have is refused');

    requests.length = 0;
    await src.runSessionAction('open', [made[4].id], { where: 'tab' });
    await tick();
    eq(sent().slice(0, 1), [['thread/unarchive', { threadId: made[4].id }]], 'opening a conversation Codex archived unarchives it in Codex first, since Codex shows none');
    requests.length = 0;
    await src.reveal(made[4].id, { title: 'Shelved', cwd: home });
    await tick();
    eq(sent().slice(0, 1), [['thread/unarchive', { threadId: made[4].id }]], 'and so does bringing forward one this window shows, as the list does for a row open here');
    const what = await src.describeDeletion([made[2].id]);
    eq([what.length, /^the rollout \(\d/.test(what[0].what)], [1, true], 'deleting says what goes: the rollout and its size');
    requests.length = 0;
    const del = await src.runSessionAction('delete', [made[2].id], {});
    await tick();
    eq([del.results[0].outcome, sent()], ['done', [['thread/delete', { threadId: made[2].id }]]], 'and a delete goes to Codex');

    src.noteSeen([made[1].id], false);
    const unread = (await src.listConversations()).find((c) => c.sessionId === made[1].id);
    src.noteSeen([made[1].id], true);
    const read = (await src.listConversations()).find((c) => c.sessionId === made[1].id);
    eq([unread.unseen, read.unseen], [true, false], 'the list\'s read marks go to Codex Plus\'s own record');
    eq(src.accountInfo({ sessionId: '' }), { rows: [{ label: 'Sign-in', value: 'Not known yet' }], bars: [] },
      'with no account known yet the Account & usage part says so, rather than being left out as for an agent without one');
    eq(ext._sweepArchived ? typeof ext._sweepArchived : 'function', 'function', 'the extension keeps its own pass over archived conversations');
    manages = true;
    const swept = await ext._sweepArchived();
    eq(swept === null || (swept && swept.ran === false) || (swept && /session list/.test(String(swept.why || ''))), true,
      'which it leaves to the session list while the list archives and deletes here');
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
  }
};
