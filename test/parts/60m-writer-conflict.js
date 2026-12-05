// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The page clicks Retry for the user on Codex's notice that a conversation is open in another app
 * (src/page/codex-extras-page.js conflictNotice), and the host logs what the page reports about it (src/patching.js
 * writerConflictLine). Once the retry has stopped, the host names what still holds the conversation's writer lock in a
 * notification (src/patching.js tellHeld).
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

module.exports = async ({ eq, root, tmp }) => {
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
  dom.runTimers();
  const waits = [];
  while (dom.waiting() && waits.length < 100) { waits.push(...dom.waitingMs()); dom.runTimers(); }
  eq([clicks - 3, page.conflicts().slice(2), dom.waiting()], [48, [['retrying', '01a2-thread', 0], ['slower', '01a2-thread', 24], ['stopped', '01a2-thread', 48]], 0],
    'a notice that comes back is clicked from the start again, the host is told when the clicks slow down after 24, and after 48 it is left for the user');
  eq([waits.length, waits[0], waits.slice(1, 24).every((ms) => ms === 5000), waits.slice(24).every((ms) => ms === 15000), waits.reduce((a, b) => a + b, 0)],
    [48, 3000, true, true, 478000],
    'the first click comes 3 s after the notice, the next 23 every 5 s and the last 24 every 15 s, about 8 minutes in all');
  observer.fn([]);
  step(3);
  eq(clicks - 3, 48, 'more changes to the page do not start it again while that notice stays');

  show(notice(undefined, '01a3-other'));
  step(1);
  eq([clicks - 51, page.conflicts().slice(5)], [1, [['retrying', '01a3-other', 0]]], 'a notice about another conversation starts afresh');
  show(null);
  step(2);
  show(notice());
  step(1);
  eq(page.conflicts().slice(-2), [['cleared', '01a3-other', 1], ['retrying', '01a2-thread', 0]], 'the count also starts again for a notice that appears once the last one has gone');
  const from = clicks;
  disabled = true;
  dom.runTimers();
  dom.runTimers();
  const held = clicks - from;
  dom.runTimers();
  eq([held, clicks - from], [0, 1], 'a Retry still disabled at the third step in a row is clicked anyway, as Codex 26.1201 leaves it disabled after a resume that failed');
  dom.runTimers();
  eq(clicks - from, 2, 'and from then on at every step while that notice stays, disabled or not');
  disabled = false;
  show(null);
  step(2);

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
    patching.writerConflictLine({ event: 'slower', thread: '01a2-thread', tries: 24 }),
    patching.writerConflictLine({ event: 'stopped', thread: 'x y', tries: 48 }),
    patching.writerConflictLine({ event: 'other', thread: '01a2-thread', tries: 1 }),
  ], [
    'Codex says conversation 01a2-thread is open in another app; clicking its Retry every 5 s for 2 minutes, then every 15 s up to 8 minutes',
    'Codex\'s notice that conversation 01a2-thread is open in another app went away after Retry was clicked 1 time',
    'Codex still says conversation 01a2-thread is open in another app after Retry was clicked 24 times; now clicking it every 15 s',
    'Codex still says a conversation is open in another app after Retry was clicked 48 times; left for the user to retry',
    '',
  ], 'the host logs a line for each report it knows and none for any other');

  /* ── the notification ── */
  const fake = require('../fake-vscode');
  const { vscode, control } = fake.create();
  fake.install(vscode);
  delete require.cache[require.resolve(path.join(root, 'src', 'patching.js'))];
  const host = require(path.join(root, 'src', 'patching.js'));
  const THREAD = '019a6a10-0000-7000-8000-0000000000d1', OTHER = '019a6a10-0000-7000-8000-0000000000d2';
  let holders = [];
  const askedOf = [];
  const lockHolders = (t) => { askedOf.push(t); if (holders === 'throw') throw new Error('scan not ready'); return holders; };
  host.installHooks();
  host.activate({ subscriptions: [], globalStorageUri: vscode.Uri.file(tmp('gs')), globalState: fake.memento() }, {
    vscode, log: () => {}, settings: () => ({ patchCodex: 'off', enabled: true, chime: false, figures: false }),
    source: { onDidChangeConversations: () => ({ dispose() {} }), _focus() {}, listConversations: async () => [], logo: null },
    context: { globalStorageUri: vscode.Uri.file(tmp('gs2')) }, lockHolders });
  const provider = { postMessageToWebview() {}, sendMessageToPanel() {} };
  const panel = { webview: {}, reveal() {}, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(panel, THREAD, provider);
  const tick = () => new Promise((r) => setTimeout(r, 10));
  const said = () => control.state.said.map((s) => s.message).filter((m) => /clicking Retry 48 times/.test(m));
  const report = (event, p = panel, thread = THREAD) => globalThis.__codexExtrasMessage(p.webview, { kind: 'writerConflict', event, thread, tries: 48 }, provider);
  const terminal = { pid: 7001, kind: 'terminal', label: 'terminal pts/3 in ~/work', detail: ['process 7001'] };
  const window2 = { pid: 7002, kind: 'vscode', label: 'another VS Code window in ~/work', detail: ['process 7002'] };

  holders = [terminal];
  report('retrying');
  await tick();
  eq([askedOf, said()], [[], []], 'nothing is said while the retry is still clicking');
  holders = [];
  report('stopped');
  await tick();
  eq([askedOf, said()], [[THREAD], []], 'once it has stopped the holders are looked up, and when none are found nothing is shown');
  holders = 'throw';
  report('stopped');
  await tick();
  eq(said(), [], 'nor when they cannot be read yet');
  holders = [terminal, window2, terminal];
  report('stopped');
  await tick();
  eq(said(), ['Codex Plus stopped after clicking Retry 48 times over about 8 minutes, but this conversation is still open in terminal pts/3 in ~/work, another VS Code window in ~/work. '
    + 'Close it there, then click Retry.'], 'with holders read, the notification names each place once');
  report('stopped');
  await tick();
  eq(said().length, 1, 'and is not shown again for the same conversation straight away');
  const otherPanel = { webview: {}, reveal() {}, onDidDispose() {}, iconPath: null };
  globalThis.__codexExtrasPanel(otherPanel, OTHER, provider);
  report('stopped', otherPanel, OTHER);
  await tick();
  eq([askedOf.slice(-1), said().length], [[OTHER], 2], 'another conversation gets a notification of its own');
};
