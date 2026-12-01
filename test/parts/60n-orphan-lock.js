// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The reopen guidance for a conversation a gone window still holds (src/orphan-lock.js):
 *
 *   orphanLock(holders, liveWindows)   true only when every VS Code holder of the writer lock belongs to no window
 *                                      still writing its entry: its app-server is up in a host whose window has gone.
 *                                      A terminal or exec holder, or a holder a live window still owns, is not an orphan.
 *   reopenConversation(vscode, thread) closes this window's tabs that show the conversation and opens it again in a tab,
 *                                      which resumes it cleanly; only this window's tabs are touched.
 */
const path = require('path');
const fake = require('../fake-vscode');

const ID = (n) => `019a6a10-0000-7000-8000-00000000000${n}`;
const win = (pid) => ({ pid, name: 'w', folders: [], sessions: [] });
const holder = (kind, ancestors, pid = 500) => ({ pid, kind, label: `${kind} ${pid}`, detail: [`process ${pid}`], ancestors });

module.exports = async ({ eq, root }) => {
  const { orphanLock, reopenConversation } = require(path.join(root, 'src', 'orphan-lock'));

  /* ── the judgement ── */
  eq(orphanLock([], [win(10)]), false, 'with no holder at all the lock is not an orphan');
  eq(orphanLock(null, null), false, 'and neither is one asked about with nothing to go on');
  eq(orphanLock([holder('terminal', [20]), holder('exec', [30])], []), false,
    'a lock held only by a terminal or a codex exec is left to the user, not called an orphan');
  eq(orphanLock([holder('vscode', [20, 10])], [win(10)]), false,
    'a VS Code holder whose ancestor is a window still writing its entry is in use, not an orphan');
  eq(orphanLock([holder('vscode', [99, 98])], [win(10)]), true,
    'a VS Code holder none of whose ancestors is a live window is a gone window still holding the lock');
  eq(orphanLock([holder('vscode', [99])], []), true, 'with no live window at all a VS Code holder is an orphan');
  eq(orphanLock([holder('vscode', [], 501)], [win(10)]), true, 'a VS Code holder with no ancestors known belongs to no live window');
  eq(orphanLock([holder('vscode', [99], 501), holder('vscode', [10], 502)], [win(10)]), false,
    'with several VS Code holders, one still owned by a live window keeps the lock from being an orphan');
  eq(orphanLock([holder('vscode', [99], 501), holder('vscode', [98], 502)], [win(10)]), true,
    'only when every VS Code holder belongs to a gone window is it an orphan');
  eq(orphanLock([holder('terminal', [10]), holder('vscode', [99])], [win(10)]), true,
    'a terminal holder beside a gone VS Code holder does not count: only the VS Code holders decide');
  eq(orphanLock([holder('terminal', [10]), holder('vscode', [10])], [win(10)]), false,
    'and a terminal holder beside a VS Code holder a live window owns leaves the lock in use');

  /* ── the close-and-reopen ── */
  const THREAD = ID(1), OTHER = ID(2);
  const setup = () => {
    const { vscode, control } = fake.create();
    /* vscode.openWith adds the conversation's tab, as VS Code does when Codex's editor opens on its URI. */
    control.state.openWith = (uri, viewType) => { control.groups[0].tabs.push({ label: 'reopened', input: new vscode.TabInputCustom(uri, viewType), isActive: false }); };
    return { vscode, control };
  };
  const threadsOf = (control) => control.groups.flatMap((g) => g.tabs.map((t) => (t.input && t.input.uri && /\/local\/([^/?#]+)/.exec(t.input.uri.path) || [])[1]).filter(Boolean));

  {
    const { vscode, control } = setup();
    control.setTabs([control.codexTab(THREAD), control.codexTab(OTHER), control.fileTab('/x.txt')]);
    const first = control.groups[0].tabs[0];
    const ok = await reopenConversation(vscode, THREAD);
    eq([ok, control.state.closed.includes(first), control.state.closed.length], [true, true, 1],
      'the tab showing the conversation is closed, and no other');
    const left = threadsOf(control);
    eq([left.filter((t) => t === THREAD).length, left.includes(OTHER)], [1, true],
      'and the conversation is open again in a single tab, the other conversation untouched');
  }
  {
    const { vscode, control } = setup();
    control.setTabs([control.codexTab(OTHER)]);
    const ok = await reopenConversation(vscode, THREAD);
    eq([ok, control.state.closed.length, threadsOf(control).includes(THREAD)], [true, 0, true],
      'a conversation with no tab here, shown only in the sidebar, is opened in a tab, closing nothing');
  }
  {
    const { vscode } = setup();
    eq(await reopenConversation(vscode, ''), false, 'with no conversation named it does nothing');
  }
};
