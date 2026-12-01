// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * When Codex says a conversation is open in another app, the page clicks Retry for a while and then gives up
 * (src/page/codex-extras-page.js conflictNotice, src/patching.js writerConflict). One reason that retry never helps:
 * the window the conversation was open in lost its connection, and its extension host stays up through the grace period
 * holding the conversation's writer lock, so nothing the retry waits for ever happens. The user's own fix is to close
 * the tab and open the conversation again, which resumes it cleanly under this window.
 *
 * This decides, conservatively, whether that is what has happened, and carries out the close-and-reopen. The rule errs
 * toward doing nothing: a lock still held by a window that is live is left alone, so a conversation open in another
 * window in use is never closed.
 *
 *   orphanLock(holders, liveWindows)   whether every VS Code holder of the lock belongs to a window that is gone
 *   reopenConversation(vscode, thread) close the tabs showing the conversation and open it again in a tab
 */
const { codexTabs, openInTab } = require('./codex-tabs');

/*
 * `holders` is src/codex-source.js holdersOf(thread): the processes holding the conversation's writer lock, this
 * window's own app-server left out, each { pid, kind, label, detail, ancestors }. `liveWindows` is
 * src/window-entries.js others(planDir): the other VS Code windows whose entry was written in the last two minutes and
 * whose process is alive, each with a `pid`.
 *
 * Only a holder whose kind is 'vscode' is another VS Code window's app-server; a terminal or a codex exec holding the
 * lock is left to the user, so with none of the vscode kind the lock is not an orphan. A vscode holder belongs to a
 * live window when one of its ancestor pids is that of a window entries() still lists. The lock is an orphan only when
 * none of its vscode holders belongs to a live window: its app-server is still up in a host whose window has gone, which is
 * what a lost connection in its grace period looks like. One vscode holder still attached to a live window means the
 * conversation is in use there, so the answer is no.
 */
function orphanLock(holders, liveWindows) {
  const vscodeHolders = (Array.isArray(holders) ? holders : []).filter((h) => h && h.kind === 'vscode');
  if (!vscodeHolders.length) return false;
  const livePids = new Set((Array.isArray(liveWindows) ? liveWindows : []).map((w) => w && w.pid).filter((p) => Number.isInteger(p)));
  const attached = (h) => (Array.isArray(h.ancestors) ? h.ancestors : []).some((p) => livePids.has(p));
  return vscodeHolders.every((h) => !attached(h));
}

/*
 * Close the tabs of this window that show `thread` and open the conversation again in a tab, which starts a fresh page
 * that resumes it. Only this window's tabs are touched; the holder in the window that is gone is left to its own host.
 * A conversation shown only in Codex's sidebar has no tab here to close, so it is opened in a tab, which is itself a
 * clean resume. Resolves to whether a tab shows the conversation afterwards.
 */
async function reopenConversation(vscode, thread) {
  if (!vscode || !thread) return false;
  let open = [];
  try { open = codexTabs(vscode).filter((t) => t.thread === thread); } catch (_) { open = []; }
  for (const t of open) {
    try { await vscode.window.tabGroups.close(t.tab); } catch (_) { /* already gone */ }
  }
  try { return await openInTab(vscode, thread); } catch (_) { return false; }
}

module.exports = { orphanLock, reopenConversation };
