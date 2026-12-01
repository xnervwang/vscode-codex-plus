// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The page clicks Retry for the user on Codex's notice that a conversation is open in another app
 * (src/page/codex-extras-page.js conflictNotice), and the host logs what the page reports about it (src/patching.js
 * writerConflictLine).
 *
 * The notice carries the props React would keep on it, in the shape Codex's writer conflict component passes them: its
 * callout gets the title element with the message id and the Retry handler, and the component above it the conversation
 * id. The timers are stepped one at a time, which stands in for the seconds between retries.
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

function pageUnder(root, dom) {
  const posted = [];
  const win = {
    acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }),
    addEventListener: () => {},
    location: { pathname: '/index.html', hash: '' },
  };
  const ctx = vm.createContext(Object.assign({ globalThis: win }, dom.sandbox));
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), ctx);
  return { conflicts: () => posted.filter((m) => m.kind === 'writerConflict').map((m) => [m.event, m.thread, m.tries]) };
}

module.exports = async ({ eq, tmp, root }) => {
  const patching = require(path.join(root, 'src', 'patching.js'));
  const dom = createDom();
  let clicks = 0, disabled = false;
  /* An alert with the fiber chain of Codex's notice: the element's own fiber, the callout, then the component. */
  const notice = (title = 'localConversation.writerConflict.title', thread = '01a2-thread') => {
    const e = dom.el('div', { attrs: { role: 'alert' }, texts: ['This is open in another app'] });
    const component = { memoizedProps: { forkConversationId: thread, isResuming: false, onRetry: () => { clicks++; } }, return: null };
    const callout = { memoizedProps: { layout: 'warningCallout', role: 'alert', title: { props: { id: title, defaultMessage: 'This is open in another app' } },
      get isPrimaryCtaDisabled() { return disabled; }, onPrimaryCtaClick: () => { clicks++; } }, return: component };
    e['__reactFiber$test'] = { stateNode: e, memoizedProps: { role: 'alert' }, return: callout };
    return e;
  };
  const holder = dom.el('div');
  dom.setBody(dom.el('body', { kids: [holder] }));
  const page = pageUnder(root, dom);
  /* The approval watcher starts first and watches the body as well; this one is the last to start. */
  const observer = dom.live().filter((o) => o.targets.some((t) => t.target === dom.document.body && t.options.subtree)).pop();
  const show = (el) => { while (holder.firstChild) holder.removeChild(holder.firstChild); if (el) holder.appendChild(el); observer.fn([]); };
  /* Runs the debounce and then `n` of the waits between retries. */
  const step = (n = 1) => { dom.runTimers(); for (let i = 0; i < n; i++) dom.runTimers(); };

  eq(!!observer, true, 'the page watches its whole body for the notice from the start');

  show(dom.el('div', { attrs: { role: 'alert' }, texts: ['Something else went wrong'] }));
  step(3);
  eq([clicks, page.conflicts()], [0, []], 'an alert that is not the notice is left alone');
  const other = notice('localConversation.resumeFailed.title');
  show(other);
  step(3);
  eq(clicks, 0, 'nor is an alert whose title has another message id');

  show(notice());
  dom.runTimers();
  eq([clicks, dom.waiting()], [0, 1], 'the first retry waits a few seconds after the notice appears');
  dom.runTimers();
  eq([clicks, page.conflicts()], [1, [['retrying', '01a2-thread', 0]]], 'then the page clicks Retry and tells the host the retries started');
  disabled = true;
  dom.runTimers();
  eq(clicks, 1, 'Retry is not clicked while Codex has it disabled, and such a step does not count');
  disabled = false;
  dom.runTimers();
  dom.runTimers();
  eq(clicks, 3, 'then it is clicked again at each step');

  show(null);
  dom.runTimers();
  eq([clicks, page.conflicts().length], [3, 1], 'one step without the notice does not count as gone: the notice goes away for a moment each time Codex retries');
  dom.runTimers();
  eq([clicks, page.conflicts().slice(1), dom.waiting()], [3, [['cleared', '01a2-thread', 3]], 0],
    'two steps without the notice end the retries, and the host is told it went away after three clicks');

  show(notice());
  step(30);
  eq([clicks - 3, page.conflicts().slice(2), dom.waiting()], [24, [['retrying', '01a2-thread', 0], ['stopped', '01a2-thread', 24]], 0],
    'a notice that comes back is clicked from the start again, up to 24 times, then left for the user');
  observer.fn([]);
  step(3);
  eq(clicks - 3, 24, 'more changes to the page do not start it again while that notice stays');

  show(notice(undefined, '01a3-other'));
  step(1);
  eq([clicks - 27, page.conflicts().slice(4)], [1, [['retrying', '01a3-other', 0]]], 'a notice about another conversation starts afresh');
  show(null);
  step(2);
  show(notice());
  step(1);
  eq(page.conflicts().slice(-2), [['cleared', '01a3-other', 1], ['retrying', '01a2-thread', 0]], 'the count also starts again for a notice that appears once the last one has gone');

  /* "Couldn't load messages", which the conflict also leaves behind. */
  {
    const d = createDom();
    let conflictClicks = 0, historyClicks = 0;
    const alertEl = (text, callout) => {
      const e = d.el('div', { attrs: { role: 'alert' }, texts: [text] });
      e['__reactFiber$test'] = { stateNode: e, memoizedProps: { role: 'alert' }, return: callout };
      return e;
    };
    const conflictEl = () => alertEl('This is open in another app', { memoizedProps: { title: { props: { id: 'localConversation.writerConflict.title' } },
      onPrimaryCtaClick: () => { conflictClicks++; } }, return: { memoizedProps: { forkConversationId: '01a2-thread' }, return: null } });
    const historyEl = () => alertEl('Couldn\'t load messages', { memoizedProps: { layout: 'warningCallout',
      content: { props: { className: 'select-none', children: { props: { id: 'localConversation.historyLoadFailed' } } } },
      onPrimaryCtaClick: () => { historyClicks++; } }, return: { memoizedProps: { className: 'mb-3' }, return: null } });
    const box = d.el('div');
    d.setBody(d.el('body', { kids: [box] }));
    pageUnder(root, d);
    const watch = d.live().filter((o) => o.targets.some((t) => t.target === d.document.body && t.options.subtree)).pop();
    const showAll = (...els) => { while (box.firstChild) box.removeChild(box.firstChild); for (const e of els) box.appendChild(e); watch.fn([]); };
    const steps = (n) => { for (let i = 0; i < n; i++) d.runTimers(); };

    showAll(historyEl());
    steps(5);
    eq([conflictClicks, historyClicks], [0, 0], 'on its own, "Couldn\'t load messages" is left for the user');
    showAll(conflictEl(), historyEl());
    steps(3);
    eq([conflictClicks, historyClicks], [2, 0], 'while the conflict notice is up, only its Retry is clicked');
    showAll(historyEl());
    steps(2);
    eq([conflictClicks, historyClicks], [2, 1], 'once the conflict notice has been gone for two steps, "Couldn\'t load messages" gets a click');
    steps(5);
    eq([historyClicks, d.waiting()], [3, 0], 'it is then clicked once a step while it stays, three times at most');
    showAll(conflictEl(), historyEl());
    steps(2);
    showAll(historyEl());
    steps(3);
    const at = historyClicks;
    showAll();
    steps(3);
    eq([historyClicks - at, d.waiting()], [0, 0], 'once it has gone after a click, nothing more is clicked or scheduled');
  }

  /* The host's lines. */
  eq([
    patching.writerConflictLine({ event: 'retrying', thread: '01a2-thread', tries: 0 }),
    patching.writerConflictLine({ event: 'cleared', thread: '01a2-thread', tries: 1 }),
    patching.writerConflictLine({ event: 'stopped', thread: 'x y', tries: 24 }),
    patching.writerConflictLine({ event: 'other', thread: '01a2-thread', tries: 1 }),
  ], [
    'Codex says conversation 01a2-thread is open in another app; clicking its Retry every 5 s for up to 2 minutes',
    'Codex\'s notice that conversation 01a2-thread is open in another app went away after Retry was clicked 1 time',
    'Codex still says a conversation is open in another app after Retry was clicked 24 times; left for the user to retry',
    '',
  ], 'the host logs a line for each report it knows and none for any other');

  /* ── the host's response when the retry gives up ── */
  const fake = require('../fake-vscode');
  const { vscode, control } = fake.create();
  fake.install(vscode);
  delete require.cache[require.resolve(path.join(root, 'src', 'patching.js'))];
  const host = require(path.join(root, 'src', 'patching.js'));
  const THREAD = '019a6a10-0000-7000-8000-0000000000d1', OTHER = '019a6a10-0000-7000-8000-0000000000d2';
  const sent = [];
  const reopened = [];
  let orphanAnswer = null; // true, false, or 'throw'
  let askedOf = [];
  const orphanLock = (t) => { askedOf.push(t); if (orphanAnswer === 'throw') throw new Error('scan not ready'); return !!orphanAnswer; };
  host.installHooks();
  host.activate({ subscriptions: [], globalStorageUri: vscode.Uri.file(tmp('gs')), globalState: fake.memento() }, {
    vscode, log: () => {}, settings: () => ({ patchCodex: 'off', enabled: true, chime: false, figures: false }),
    source: { onDidChangeConversations: () => ({ dispose() {} }), _focus() {}, listConversations: async () => [], logo: null },
    context: { globalStorageUri: vscode.Uri.file(tmp('gs2')) },
    orphanLock, reopenConversation: (t) => { reopened.push(t); return Promise.resolve(true); } });
  const provider = { postMessageToWebview: (w, m) => sent.push(m), sendMessageToPanel() {} };
  const panel = { webview: {}, reveal() {}, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(panel, THREAD, provider);
  control.answer('held open by a window', host.REOPEN_ACTION);
  const tick = () => new Promise((r) => setTimeout(r, 10));
  const orphanPosts = () => sent.filter((m) => m.type === 'codex-extras-orphan-lock');
  const notices = () => control.state.said.filter((s) => s.message === host.REOPEN_MESSAGE);
  const stopped = (thread = THREAD) => globalThis.__codexExtrasMessage(panel.webview, { kind: 'writerConflict', event: 'stopped', thread, tries: 24 }, provider);

  orphanAnswer = false;
  stopped();
  await tick();
  eq([askedOf, orphanPosts().length, notices().length, reopened.length], [[THREAD], 0, 0, 0],
    'a retry that gave up on a lock no gone window holds leaves the page alone and shows nothing: the conversation is in use elsewhere');

  orphanAnswer = 'throw';
  stopped();
  await tick();
  eq([orphanPosts().length, notices().length], [0, 0], 'and a host that cannot tell yet is taken as not an orphan, so nothing is shown');

  orphanAnswer = true;
  globalThis.__codexExtrasMessage(panel.webview, { kind: 'writerConflict', event: 'retrying', thread: THREAD, tries: 0 }, provider);
  await tick();
  eq([orphanPosts().length, notices().length], [0, 0], 'the check is only on the report that the retry has stopped, not while it is still trying');

  stopped();
  await tick();
  eq([orphanPosts(), notices().length, reopened], [[{ type: 'codex-extras-orphan-lock', thread: THREAD, on: true }], 1, [THREAD]],
    'once the retry has stopped and a gone window holds the lock, the page is told and the user is offered a close-and-reopen, which the action carries out');

  const before = notices().length;
  stopped();
  await tick();
  eq([notices().length, reopened.length], [before, 1], 'a run of stopped reports for the same conversation offers it only once');

  const otherPanel = { webview: {}, reveal() {}, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(otherPanel, OTHER, provider);
  globalThis.__codexExtrasMessage(otherPanel.webview, { kind: 'writerConflict', event: 'stopped', thread: OTHER, tries: 24 }, provider);
  await tick();
  eq([notices().length, reopened.includes(OTHER)], [before + 1, true], 'but another conversation gets its own offer');
};
