// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex Plus's module for the joint window test Agent Plus runs (its test/vscode/peers.js, described in its
 * test/vscode/peers/README.md): one VS Code with Agent Plus and a module for each of Claude Code, Codex and OpenCode,
 * one HOME and one workspace folder for all of them, and every pair of agents sending messages between their
 * conversations. This module installs Codex and Codex Plus, starts the made-up model Codex talks to (lib/fake-model.js)
 * with a Codex home that sends every turn there, and drives Codex conversations in the window.
 *
 * It works through the window's page (Playwright) and the files under HOME only: the runner's window does not load this
 * repository's helper extension, and the runner starts VS Code with its own environment, so Codex finds its home at
 * <HOME>/.codex. Codex Plus patches Codex on its first start, and the patch takes effect at the window's next load; the
 * runner does not reload the window, so start() applies Codex Plus's patch to the installed Codex before the window
 * opens.
 * A conversation is keyed "codex:<thread id>", as Agent Plus keys it. What each call did, the made-up model's requests,
 * and a screenshot of each call that failed go to opts.out.
 *
 *   extensions(opts)   Codex, and Codex Plus as a .vsix or as this repository's folder; Agent Plus is the runner's
 *   start(opts)        the made-up model, the Codex home and the patch; resolves to the handle the other calls take
 *   settings(handle)   user settings Codex and Codex Plus need
 *   stop(handle)       closes the made-up model
 *   open(page, handle, title)    a new conversation in a tab, its first message `title`; resolves to its key
 *   send(page, handle, from, to, text)   `from` sends `text` to `to` with the work plan's message_conversation
 *   draft(page, handle, key)     the text in the conversation's message box
 *   setInbound(handle, key, { mode })   'bypass' (Codex's Full access) or 'default' for the conversation's turns
 *   lastReceived(page, handle, key)     the newest message on its page that another conversation sent or a supervisor
 *                                       passed on, or null
 *   say(page, handle, key, text)        types `text` into the conversation's message box and sends it, as its user
 *                                       would; resolves once that turn has ended
 *
 * For a Codex conversation `supKey` acting as a supervisor (Agent Plus's docs/protocol.md, "Supervisors in any agent"),
 * the first three of these have the made-up model call one of the work plan's supervise_* tools:
 *
 *   manage(page, handle, supKey, key, op)    supervise_manage: op 'take' or 'drop' with the conversation `key`, or
 *                                            'all' or 'new' with `key` 'on' or 'off'
 *   relay(page, handle, supKey, key, text)   supervise_relay: passes `text` on to `key`
 *   peek(page, handle, supKey, key)          supervise_peek: the state, plan and latest reply of `key`
 *   lastNotice(page, handle, supKey)         the newest notice or hand-over to the supervisor drawn on its page, as
 *                                            text, or null
 *
 * And for the permission prompt step, in a cell where the supervisor is another agent's conversation:
 *
 *   waitOnPermission(page, handle, key)   leaves `key` waiting on Codex's approval card, until Agent Plus lists it so
 *   endPermission(page, handle, key)      denies that card and waits for the turn to end
 */
const fs = require('fs');
const path = require('path');
const { until, sleep } = require('./lib/window');
const fakeModel = require('./lib/fake-model');
const fakeHome = require('./lib/fake-home');
const { codexToInstall } = require('./run');
const { rolloutState } = require('../../src/codex-files');
const { withoutMarks } = require('../../src/title-marks');

const COMPOSER = '[data-codex-composer-root] [contenteditable="true"]';
/* Codex's permissions button in the message box's toolbar, as src/page/codex-extras-page.js finds it. */
const PERMISSIONS = '[data-composer-navigation-target="permissions"]';
const NAMESPACE = 'mcp__work_plan';
const TOOL = 'message_conversation';
const NEW_TAB = 'Codex Plus: New Codex Conversation in a Tab';
/* The items of Codex's permissions menu for each mode setInbound() takes. */
const MODES = { bypass: 'Full access', default: 'Ask for approval' };
/* A Unix socket's path holds at most 104 bytes on macOS, and Codex listens on <CODEX_HOME>/ipc/ipc.sock. */
const SOCKET_MAX = 103;
/* Codex Plus draws marks with a tab's title: the hourglass of a temporary conversation, the crown of a supervisor and
   the envelope of an unread reply. */
const bare = (text) => withoutMarks(String(text || '')).replace(/\s+/g, ' ').trim();

/*
 * Reads the outcome and reason from a message_conversation answer, by how messaging.describe() starts it (Agent
 * Plus's shared/plugin/hooks/messaging.py). "Not sent:" means either that Agent Plus or this plugin turned the request
 * down, for one of the reasons in REFUSED (Agent Plus's src/messages.js and the plugin give them), or that the message
 * did not get there, for any other reason.
 */
const REFUSED = [/say which conversation to send to/, /cannot send a message to itself/, /the message is empty/, /characters long; at most/,
  /cannot confirm that this conversation asked/, /found no record that this conversation asked/, /does not send messages to other conversations/,
  /has not given its model the command/, /does not take messages from other conversations/, /cannot be named in a message/,
  /messages? in a row since the user last wrote/, /not through Agent Plus/, /is not a kind of request/, /is not a \S+ conversation id/,
  /^to is the other conversation's key/, /^text is the message/, /^thread is this conversation's thread id/];
function outcomeOf(answer) {
  const m = /Not sent yet:|Not sent:|Sent:|Unclear/.exec(answer);
  if (!m) return { outcome: '', reason: answer.trim() };
  if (m[0] === 'Not sent yet:') return { outcome: 'drafted' };
  if (m[0] === 'Sent:') return { outcome: 'submitted' };
  const reason = answer.slice(m.index + (m[0] === 'Unclear' ? 0 : m[0].length)).trim().replace(/\.$/, '');
  if (m[0] === 'Unclear') return { outcome: 'uncertain', reason };
  return { outcome: REFUSED.some((re) => re.test(reason)) ? 'refused' : 'notReceived', reason };
}

/* The Codex Plus to run: the .vsix opts.codexPlusVsix or CODEX_PLUS_PEER_VSIX names, or else this repository's own
   folder, loaded as a development extension. */
const REPO = path.join(__dirname, '..', '..');
const vsixOf = (opts) => opts.codexPlusVsix || process.env.CODEX_PLUS_PEER_VSIX || '';
function extensions(opts = {}) {
  const vsix = vsixOf(opts);
  if (vsix && !fs.existsSync(vsix)) throw new Error(`extensions: no Codex Plus .vsix at ${vsix}`);
  return [codexToInstall(), vsix ? path.resolve(vsix) : REPO];
}

/* What a call did, one line each, in <out>/codex-harness.log. */
function note(handle, line) {
  if (!handle || !handle.out) return;
  try { fs.appendFileSync(path.join(handle.out, 'codex-harness.log'), `${new Date().toISOString()} ${line}\n`); } catch (_) { /* not kept */ }
}

/*
 * Patches the installed Codex in `exts` the way Codex Plus does on its first start, using the Codex Plus code the window
 * runs (the folder `plus`, or the one installed in `exts`), so that the window starts with it in effect.
 */
function patchCodex(exts, plus) {
  const newest = (re) => { try { return fs.readdirSync(exts).filter((n) => re.test(n)).sort().pop() || ''; } catch (_) { return ''; } };
  const codex = newest(/^openai\.chatgpt-\d/), installed = newest(/^xnervwang\.codex-plus-\d/);
  const from = plus || (installed && path.join(exts, installed));
  if (!codex || !from) return { done: false, said: [`no ${codex ? 'Codex Plus' : 'Codex'} in ${exts}`] };
  const own = (m) => require(path.join(from, 'src', m));
  const results = own('patch-target').applyAll(own('adapters'), path.join(exts, codex), { allOrNothing: true });
  return { done: results.every(([, r]) => r.current), said: results.map(([n, r]) => `${n}: ${r.message}`) };
}

/*
 * Writes only Codex's config.toml, not the window test's conversations, so that the joint run's lists hold only the
 * conversations its cells open. The extensions are where the runner installs them, <HOME>/../exts, unless
 * opts.extensionsDir says otherwise.
 */
async function start(opts = {}) {
  if (!opts.home || !opts.folder) throw new Error('start: opts.home and opts.folder are needed');
  const home = path.resolve(opts.home);
  const codexHome = path.join(home, '.codex');
  const socket = path.join(codexHome, 'ipc', 'ipc.sock');
  if (Buffer.byteLength(socket) > SOCKET_MAX) throw new Error(`start: ${socket} is longer than a Unix socket's path may be; give a shorter HOME`);
  /* The runner leaves CODEX_ variables out of the window's environment, so the window's Codex uses <HOME>/.codex. */
  const out = opts.out ? path.resolve(opts.out) : '';
  if (out) fs.mkdirSync(out, { recursive: true });
  const model = await fakeModel.start();
  fakeHome.config(codexHome, { modelUrl: model.url });
  const patched = patchCodex(opts.extensionsDir ? path.resolve(opts.extensionsDir) : path.join(path.dirname(home), 'exts'), vsixOf(opts) ? '' : REPO);
  const handle = { env: { CODEX_HOME: codexHome }, codexHome, folder: path.resolve(opts.folder), out, model, patched, convs: new Map(), page: null, shots: 0 };
  note(handle, `start: made-up model at ${model.url}; Codex home ${codexHome}; patch ${patched.done ? 'applied' : 'not applied'}: ${patched.said.join('; ')}`);
  return handle;
}

/* Enter sends a message, as every call here types it. The label on a message from another conversation is in English. */
function settings() {
  return { 'chatgpt.composerEnterBehavior': 'enter', 'codexPlus.supervisorBadgeLanguage': 'english' };
}

async function stop(handle) {
  if (!handle) return;
  if (handle.trustWatch) { handle.trustWatch.on = false; await handle.trustWatch.done; }
  if (handle.out && handle.model) {
    try { fs.writeFileSync(path.join(handle.out, 'fake-model.json'), JSON.stringify(handle.model.seen, null, 1)); } catch (_) { /* not kept */ }
  }
  if (handle.model) await handle.model.close();
}

/* ── the window ── */

/* Runs a command from the command palette by its title. */
async function command(page, title) {
  await page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && a.blur) a.blur(); }).catch(() => {});
  const box = page.locator('.quick-input-widget input').first();
  for (const key of ['F1', process.platform === 'darwin' ? 'Meta+Shift+P' : 'Control+Shift+P']) {
    await page.keyboard.press(key);
    if (await box.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) break;
  }
  await box.fill(`>${title}`);
  const row = page.locator('.quick-input-widget .quick-input-list .monaco-list-row').filter({ hasText: title }).first();
  if (!await row.waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false)) {
    await page.keyboard.press('Escape');
    throw new Error(`the command palette has no "${title}"`);
  }
  await row.click();
}

/* VS Code's notifications can sit over the message box and take a click aimed at it. */
async function hideToasts(page) {
  if (await page.locator('.notification-toast').count().catch(() => 0)) await command(page, 'Notifications: Clear All Notifications').catch(() => {});
}

/* Codex Plus asks on its first start, in a modal dialog, whether Codex may run the work plan plugin's hooks. The dialog
   takes every click in the window until answered, and nothing here needs the hooks, so it is cancelled whenever it
   shows, from the first open() until stop(). */
const TRUST = 'Trust the work plan hooks in Codex?';
async function cancelTrust(page) {
  const box = page.locator('.monaco-dialog-box').filter({ hasText: TRUST }).first();
  if (!await box.isVisible().catch(() => false)) return false;
  await box.locator('.dialog-buttons .monaco-button').filter({ hasText: 'Cancel' }).first().dispatchEvent('click').catch(() => {});
  return true;
}
function watchTrust(handle, page) {
  if (handle.trustWatch) return;
  const w = handle.trustWatch = { on: true };
  w.done = (async () => {
    while (w.on) {
      if (await cancelTrust(page).catch(() => false)) {
        w.cancelled = true;
        note(handle, 'cancelled Codex Plus\'s question whether to trust the work plan hooks');
      }
      await sleep(500);
    }
  })();
}

/* The frame of the Codex page in the editor area, the one with a visible message box. */
async function frontFrame(page) {
  for (const f of page.frames()) {
    if (await visiblePage(f)) return f;
  }
  return null;
}
async function visiblePage(f) {
  if (!f || f.isDetached()) return false;
  try {
    if (!await f.evaluate(() => !!document.querySelector('[data-codex-composer-root]'))) return false;
    const host = await hostOf(f);
    return !!host && await host.isVisible() && await inEditorArea(host);
  } catch (_) { return false; }
}
/* The iframe in the workbench that holds frame `f`'s webview. */
async function hostOf(f) {
  let top = f;
  while (top.parentFrame() && top.parentFrame().parentFrame()) top = top.parentFrame();
  return top.parentFrame() ? top.frameElement() : null;
}
/* Whether a webview's iframe lies over the editor area, not a side bar. VS Code lays webviews over the workbench, so the
   iframe's place in the DOM says nothing; its centre is compared with the editor part's box. Sizes in CSS pixels
   depend on the window's scale and on how the editor groups and side bars split the window. */
function inEditorArea(host) {
  return host.evaluate((el) => {
    const part = document.getElementById('workbench.parts.editor');
    if (!part) return false;
    const r = el.getBoundingClientRect(), p = part.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 0 && x > p.left && x < p.right && y > p.top && y < p.bottom;
  }).catch(() => false);
}

const tabLabel = (tab) => tab.evaluate((t) => { const l = t.querySelector('.label-name'); return (l || t).textContent || ''; }).catch(() => '');
async function tabTitled(page, label) {
  const tabs = page.locator('.tabs-container .tab');
  for (let i = 0, n = await tabs.count(); i < n; i++) if (bare(await tabLabel(tabs.nth(i))) === label) return tabs.nth(i);
  return null;
}
const activeTabLabel = (page) => page.evaluate(() => {
  const t = document.querySelector('.editor-group-container.active .tabs-container .tab.active');
  const l = t && t.querySelector('.label-name');
  return t ? (l || t).textContent || '' : '';
}).then(bare, () => '');

/* Brings the conversation's tab to the front and resolves to its page. The page found when the conversation was
   opened is kept; if Codex Plus has rebuilt the page since, the one in front is used. */
async function pageOf(page, conv) {
  await cancelTrust(page);
  const tab = await until(() => tabTitled(page, conv.label), 10000, 500);
  if (!tab) throw new Error(`no tab is titled "${conv.label}"`);
  await tab.click();
  await until(() => tab.evaluate((t) => t.classList.contains('active')).catch(() => false), 5000, 100);
  let f = await until(async () => (await visiblePage(conv.frame)) && conv.frame, 3000, 200);
  if (!f) {
    await sleep(800);
    f = await until(() => frontFrame(page), 15000, 300);
    if (f) conv.frame = f;
  }
  if (!f) throw new Error(`the tab "${conv.label}" shows no Codex page`);
  return f;
}

/* Types `text` into the page's message box and sends it. The pointer first goes to a corner of the page, so the
   context meter's card is not open over the box. Whatever the box held is cleared first, so that the turn sends only
   `text`: a message held there for the user, or the draft Codex keeps for every new conversation page until a message
   typed into one has gone out. */
async function sendFrom(page, f, text) {
  await hideToasts(page);
  await f.locator('body').hover({ position: { x: 4, y: 4 }, force: true }).catch(() => page.mouse.move(5, 5));
  const box = f.locator(COMPOSER).first();
  await box.click({ position: { x: 24, y: 10 } });
  await until(() => f.evaluate((sel) => document.hasFocus() && !!document.activeElement && !!document.activeElement.closest(sel), COMPOSER)
    .catch(() => false), 5000, 100);
  const held = () => box.evaluate((e) => e.textContent.trim()).catch(() => '');
  if (await held()) {
    await box.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await box.press('Backspace');
    if (!await until(async () => !await held(), 3000, 200)) throw new Error(`the message box still holds "${(await held()).slice(0, 80)}" after it was cleared`);
  }
  await box.pressSequentially(text);
  await box.press('Enter');
}

/* ── the Codex home ── */

function rollouts(handle) {
  const dir = path.join(handle.codexHome, 'sessions');
  let names = [];
  try { names = fs.readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith('.jsonl')); } catch (_) { return []; }
  return names.map((n) => ({ file: path.join(dir, n), id: (n.match(/([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/) || [])[1] || '' })).filter((r) => r.id);
}
/* The rollout, among those not in `known`, whose user message is `text`: Codex keeps the message as typed in its
   user_message event. */
function rolloutWith(handle, text, known) {
  const want = `"message":${JSON.stringify(text).slice(0, -1)}`;
  return rollouts(handle).find((r) => !known.has(r.id) && (() => { try { return fs.readFileSync(r.file, 'utf8').includes(want); } catch (_) { return false; } })()) || null;
}
/* How many lines of the rollout match `re`: its ended turns, or the turn_context each turn starts with. */
function count(file, re) {
  try { return (fs.readFileSync(file, 'utf8').match(re) || []).length; } catch (_) { return 0; }
}
const ENDS = /"type":"(task_complete|turn_aborted)"/g, STARTS = /"type":"turn_context"/g;
const ended = (file) => count(file, ENDS);
/* Waits until the conversation has finished `n` turns in all and none is running. */
const turnsDone = (file, n, ms) => until(() => ended(file) >= n && !rolloutState(file).working, ms, 500);
/* Waits until no turn is running (one a message started, say), so that what is typed next starts a turn
   of its own. */
const idle = (file, ms) => until(() => !rolloutState(file).working, ms, 500);

function known(handle, key) {
  const conv = handle.convs.get(key);
  if (!conv) throw new Error(`${key} is not a conversation this module opened`);
  return conv;
}

/* ── the calls ── */

async function open(page, handle, title) {
  if (!title || !String(title).trim()) throw new Error('open: the title is the conversation\'s first message, and it is empty');
  handle.page = page;
  watchTrust(handle, page);
  await cancelTrust(page);
  const before = new Set(page.frames());
  const ids = new Set(rollouts(handle).map((r) => r.id));
  await hideToasts(page);
  await command(page, NEW_TAB);
  /* The new page is the one with a message box and no turns, other than Codex's sidebar page, which was already open. */
  const f = await until(async () => {
    for (const x of page.frames()) {
      if (before.has(x)) continue;
      if (!await x.evaluate(() => !!document.querySelector('[data-codex-composer-root]') && !document.querySelector('[data-turn-key]'))
        .catch(() => false)) continue;
      const host = await hostOf(x).catch(() => null);
      if (host && await inEditorArea(host)) return x;
    }
    return null;
  }, 60000, 500);
  if (!f) throw new Error(`open: "${NEW_TAB}" opened no new Codex page`);
  /* The page script puts its buttons in the message box's toolbar only where the patch is in effect. */
  if (!await until(() => f.evaluate(() => !!document.querySelector('[data-codex-extras]')).catch(() => false), 15000, 500)) {
    throw new Error(`open: the new Codex page has none of Codex Plus's additions, so its patch is not in effect in this window (start(): ${handle.patched.said.join('; ')})`);
  }
  await sendFrom(page, f, title);
  const r = await until(() => rolloutWith(handle, title, ids), 30000, 500);
  if (!r) throw new Error(`open: no rollout in ${handle.codexHome} began with "${title}"`);
  if (!await turnsDone(r.file, 1, 30000)) throw new Error(`open: the first turn of "${title}" did not end in 30 s`);
  /* Codex names the conversation after its first message, and Codex Plus titles the tab with that name. */
  const label = await until(async () => { const l = await activeTabLabel(page); return l && l.startsWith(title.slice(0, 20)) && l; }, 30000, 500);
  if (!label) throw new Error(`open: the tab of "${title}" was not titled by it; the tab in front reads "${await activeTabLabel(page)}"`);
  const key = `codex:${r.id}`;
  handle.convs.set(key, { id: r.id, file: r.file, title, label, frame: f, mode: 'default' });
  return key;
}

/* Tool answers in a request body's input for calls of `tool` (TOOL when left out), oldest first, each as { args, text }. */
function toolAnswers(body, tool = TOOL) {
  let input;
  try { input = JSON.parse(body).input; } catch (_) { return []; }
  if (!Array.isArray(input)) return [];
  const calls = new Map();
  for (const it of input) {
    if (it && it.type === 'function_call' && (it.name === tool || it.name === `${NAMESPACE}__${tool}`)) calls.set(it.call_id, it.arguments);
  }
  return input.filter((it) => it && /_output$/.test(String(it.type)) && calls.has(it.call_id))
    .map((it) => ({ args: calls.get(it.call_id), text: textIn(it.output) }));
}
/* A tool's output as text: Codex gives it as text, as content items, or as a tool result in JSON. */
function textIn(v) {
  if (typeof v === 'string') {
    try { const j = JSON.parse(v); if (j && typeof j === 'object') return textIn(j); } catch (_) { /* plain text */ }
    return v;
  }
  if (Array.isArray(v)) return v.map(textIn).filter(Boolean).join('\n');
  if (v && typeof v === 'object') return typeof v.text === 'string' ? v.text : Object.values(v).map(textIn).filter(Boolean).join('\n');
  return '';
}
const newestBody = (model, thread) => model.lastBodies(1000).reverse().find((b) => fakeModel.threadOf(b) === thread) || '';

/* Codex has no channel of its own, so its messages go on Agent Plus's. */
async function send(page, handle, fromKey, toKey, text) {
  const from = known(handle, fromKey);
  await idle(from.file, 30000);
  const f = await pageOf(page, from);
  const { model } = handle;
  const before = toolAnswers(newestBody(model, from.id)).length;
  const turns = ended(from.file);
  model.script(from.id, [
    { call: 'list_conversations', namespace: NAMESPACE, args: { thread: from.id } },
    { call: TOOL, namespace: NAMESPACE, args: { thread: from.id, to: toKey, text } },
    { reply: 'Done.' },
  ]);
  let answer = null;
  try {
    await turnIn(page, handle, from, f, `Send the message to ${toKey}.`);
    answer = await until(async () => {
      const got = toolAnswers(newestBody(model, from.id));
      if (got.length > before) return got[got.length - 1];
      /* Codex can ask before it runs the tool; the user would say yes. */
      const yes = f.locator('[data-codex-approval-surface] button').filter({ hasText: /^(Yes|Allow once|Allow this time|Approve|Run)\b/ }).first();
      if (await yes.count().catch(() => 0)) await yes.click().catch(() => {});
      return null;
    }, 90000, 500);
  } finally {
    model.script(null);
  }
  if (!answer) throw new Error(`send: ${fromKey}'s ${TOOL} call got no answer in 90 s; the made-up model was asked ${model.turns()} times`);
  note(handle, `send ${fromKey} -> ${toKey}: the tool answered ${JSON.stringify(answer.text)}`);
  await turnsDone(from.file, turns + 1, 10000);
  const { outcome, reason } = outcomeOf(answer.text);
  return reason ? { outcome, via: 'generic', reason } : { outcome, via: 'generic' };
}

async function say(page, handle, key, text) {
  const conv = known(handle, key);
  await idle(conv.file, 30000);
  const f = await pageOf(page, conv);
  const turns = ended(conv.file);
  await turnIn(page, handle, conv, f, text);
  if (!await turnsDone(conv.file, turns + 1, 60000)) throw new Error(`say: the turn typed into ${key} did not end in 60 s`);
}

/* ── a supervisor's tools ── */

/* The two lines Codex puts before an MCP tool's answer in what it sends the model. */
const WALL_TIME = /^Wall time: [^\n]*\nOutput:\n/;
/* The call behind manage, relay and peek, made in a turn of its own. */
async function supervise(page, handle, supKey, tool, args) {
  const sup = known(handle, supKey);
  await idle(sup.file, 30000);
  const f = await pageOf(page, sup);
  const { model } = handle;
  const before = toolAnswers(newestBody(model, sup.id), tool).length;
  const turns = ended(sup.file);
  model.script(sup.id, [{ call: tool, namespace: NAMESPACE, args: { thread: sup.id, ...args } }, { reply: '-' }]);
  let answer = null;
  try {
    await turnIn(page, handle, sup, f, `Call ${tool}.`);
    answer = await until(async () => {
      const got = toolAnswers(newestBody(model, sup.id), tool);
      if (got.length > before) return got[got.length - 1];
      const yes = f.locator('[data-codex-approval-surface] button').filter({ hasText: /^(Yes|Allow once|Allow this time|Approve|Run)\b/ }).first();
      if (await yes.count().catch(() => 0)) await yes.click().catch(() => {});
      return null;
    }, 120000, 500);
  } finally {
    model.script(null);
  }
  if (!answer) throw new Error(`${tool}: ${supKey}'s call got no answer in 120 s; the made-up model was asked ${model.turns()} times`);
  await turnsDone(sup.file, turns + 1, 10000);
  return answer.text.replace(WALL_TIME, '');
}

const SWITCHES = ['all', 'new'];
function manage(page, handle, supKey, key, op) {
  if (op === 'take' || op === 'drop') return supervise(page, handle, supKey, 'supervise_manage', { op, key });
  if (SWITCHES.includes(op)) return supervise(page, handle, supKey, 'supervise_manage', { op, value: key });
  throw new Error(`manage: op is take, drop, all or new, not ${JSON.stringify(op)}`);
}
const relay = (page, handle, supKey, key, text) => supervise(page, handle, supKey, 'supervise_relay', { to: key, text });
const peek = (page, handle, supKey, key) => supervise(page, handle, supKey, 'supervise_peek', { key });

/* How a notice to a supervisor, or a hand-over to one, begins (Agent Plus's docs/protocol.md, "Notices and
   hand-offs"). */
const NOTICE = /^(?:Supervisor notice from |Steward notice from |Handoff from )/;
async function lastNotice(page, handle, supKey) {
  const f = await pageOf(page, known(handle, supKey));
  /* Read from the nodes, not innerText: a folded notice shows only a line Codex Plus draws from its own copy of the
     text, with Codex's nodes hidden, so innerText of a folded notice is empty. */
  const read = () => f.evaluate((source) => {
    const re = new RegExp(source);
    const BLOCK = /^(?:P|LI|UL|OL|DIV|PRE|BLOCKQUOTE|H[1-6])$/;
    const textOf = (n) => [...n.childNodes].map((c) => (c.nodeType === 3 ? c.nodeValue : c.nodeName === 'BR' ? '\n'
      : c.nodeType === 1 ? (BLOCK.test(c.nodeName) ? `\n${textOf(c)}\n` : textOf(c)) : '')).join('');
    const lines = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
    const texts = [...document.querySelectorAll('[data-user-message-bubble]')]
      .map((b) => lines(textOf(b.querySelector('[data-markdown-text-tone]') || b))).filter((t) => re.test(t));
    return texts.length ? texts[texts.length - 1] : null;
  }, NOTICE.source).catch(() => null);
  return (await until(read, 8000, 500)) || null;
}

/* The box's text as Codex sends it: each paragraph, and each line break within one, starts a new line. */
async function draft(page, handle, key) {
  const f = await pageOf(page, known(handle, key));
  return f.locator(COMPOSER).first().evaluate((box) => {
    const textOf = (n) => [...n.childNodes].map((c) => (c.nodeType === 3 ? c.nodeValue : c.nodeName === 'BR'
      ? (c.classList.contains('ProseMirror-trailingBreak') ? '' : '\n') : c.nodeType === 1 ? textOf(c) : '')).join('');
    const blocks = [...box.children].filter((c) => /^(P|PRE|H[1-6]|BLOCKQUOTE|DIV)$/.test(c.tagName));
    return blocks.length ? blocks.map(textOf).join('\n') : textOf(box);
  });
}

/*
 * Codex's permissions menu applies to every conversation of the window at once (Codex keeps one choice per host), and a
 * turn runs with the permissions picked when it starts, which its turn_context in the rollout records. Codex Plus goes
 * by the newest turn_context (src/codex-files.js rolloutState fullAccess), and holds a message in the box of a
 * conversation whose newest turn ran with Full access. So the mode of each conversation is kept here: a turn this
 * module starts in a conversation set to 'bypass' runs with Full access: the module picks it in that conversation's
 * page menu, and puts back Ask for approval once the turn has started, while the made-up model holds back its reply.
 * Every other turn, including one a delivered message starts, runs with Ask for approval. Codex's config.toml holds one
 * default for every conversation as well.
 */
async function pick(page, f, mode) {
  const item = MODES[mode];
  await hideToasts(page);
  const button = f.locator(PERMISSIONS).first();
  /* In a narrow page Codex shows the button as an icon alone, labelled "Change permissions", which names no mode. The
     mode picked is then known only from the turns that run with it (setInbound checks the rollout). */
  const says = () => button.innerText().catch(() => '');
  const named = (s) => Object.values(MODES).some((m) => s.includes(m));
  if ((await says()).includes(item)) return;
  await button.click();
  const entry = f.locator('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="option"]').filter({ hasText: item }).first();
  if (!await entry.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
    const shown = await f.evaluate(() => document.body.innerText.slice(-1500)).catch(() => '');
    await page.keyboard.press('Escape');
    throw new Error(`Codex's permissions menu offered no "${item}"; the page reads: ${shown}`);
  }
  await entry.click();
  /* Codex asks to confirm Full access in a dialog of its own page. */
  if (mode === 'bypass') {
    const ask = f.locator('[role="dialog"], [role="alertdialog"]').filter({ hasText: 'Turn on Full Access?' }).first();
    if (await ask.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false)) {
      await ask.getByRole('button', { name: /Confirm/ }).first().click();
      await ask.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
    }
  }
  if (!await until(async () => { const s = await says(); return s.includes(item) || (!named(s) && !await entry.isVisible().catch(() => false)); }, 5000, 300)) {
    throw new Error(`Codex's permissions button reads "${await says()}" after "${item}" was picked`);
  }
}

/* Starts a turn in `conv` by sending `text`, under the permissions of its mode. */
async function turnIn(page, handle, conv, f, text) {
  if (conv.mode !== 'bypass') { await sendFrom(page, f, text); return; }
  const started = count(conv.file, STARTS);
  await pick(page, f, 'bypass');
  handle.model.hold();
  try {
    await sendFrom(page, f, text);
    if (!await until(() => count(conv.file, STARTS) > started, 10000, 200)) throw new Error(`the turn typed into "${conv.title}" did not start in 10 s`);
    if (rolloutState(conv.file).fullAccess !== true) throw new Error(`the turn typed into "${conv.title}" started without Full access`);
  } finally {
    try { await pick(page, f, 'default'); } finally { handle.model.release(); }
  }
}

/* `page` is the window page passed to open(). */
async function setInbound(handle, key, { mode } = {}) {
  if (!MODES[mode]) throw new Error(`setInbound: mode is 'bypass' or 'default', not ${JSON.stringify(mode)}`);
  const conv = known(handle, key);
  const page = handle.page;
  await idle(conv.file, 10000);
  const f = await pageOf(page, conv);
  conv.mode = mode;
  const turns = ended(conv.file);
  await turnIn(page, handle, conv, f, 'Reply with one word.');
  if (!await turnsDone(conv.file, turns + 1, 15000)) throw new Error(`setInbound: the turn run in ${key} did not end in 15 s`);
  const full = rolloutState(conv.file).fullAccess;
  if (full !== (mode === 'bypass')) throw new Error(`setInbound: ${key}'s newest turn ran with${full ? '' : 'out'} Full access, not as '${mode}' asks`);
}

/* `text` is the message without the line naming its sender, which the page hides behind the label. */
async function lastReceived(page, handle, key) {
  const f = await pageOf(page, known(handle, key));
  /* A message from another conversation carries a label naming the sender. A message passed on by a supervisor for the
     user carries a badge instead, whose part marked data-codex-extras-sup="full" has the supervisor's title. */
  const read = () => f.evaluate(() => {
    const LABELS = '[data-codex-extras="msg-label"], [data-codex-extras="sup-badge"]';
    const all = [...document.querySelectorAll('.codex-extras-msg, .codex-extras-sup')].filter((b) => b.querySelector(LABELS));
    const b = all[all.length - 1];
    if (!b) return null;
    const label = b.querySelector(LABELS), badge = label.getAttribute('data-codex-extras') === 'sup-badge';
    const said = badge ? (label.querySelector('[data-codex-extras-sup="full"]') || label).textContent : label.innerText;
    /* The words the page shows under the label. innerText would also count the bare text of a first line Codex split,
       which the page hides by giving its paragraph no font size (codex-extras-msg-bare) rather than by moving it. */
    const shown = (el) => {
      let out = '', skip = el.classList && el.classList.contains('codex-extras-msg-bare');
      for (const n of el.childNodes) {
        if (skip && n.nodeName === 'BR') { skip = false; continue; }
        if (skip) continue;
        if (n.nodeType === 3) out += n.nodeValue;
        else if (n.nodeName === 'BR') out += '\n';
        else if (n.nodeType === 1 && n !== label && getComputedStyle(n).display !== 'none') out += shown(n) + (/^(P|DIV|LI)$/.test(n.nodeName) ? '\n' : '');
      }
      return out;
    };
    const css = getComputedStyle(b);
    return { text: shown(b).trim(), kind: badge ? 'supervisor' : label.getAttribute('data-codex-extras-kind') || '',
      label: said.trim(), barColor: css.borderInlineStartColor || css.borderLeftColor, n: all.length };
  }).catch(() => null);
  /* A message delivered a moment ago may still be on its way into the page; the label's name can change once the host
     says who sent it. */
  let last = await until(read, 8000, 500);
  /* For the log: the newest message bubble, when the page did not draw it as one from another conversation. */
  const newest = await f.evaluate(() => {
    const all = document.querySelectorAll('[data-user-message-bubble]'), b = all[all.length - 1];
    return b && !b.classList.contains('codex-extras-msg') && !b.classList.contains('codex-extras-sup') ? b.outerHTML.slice(0, 3000) : '';
  }).catch(() => '');
  if (newest) note(handle, `lastReceived: the newest message bubble of ${key} is not drawn as one from another conversation: ${newest}`);
  if (!last) return null;
  for (let i = 0; i < 6; i++) {
    await sleep(500);
    const now = await read();
    if (now && JSON.stringify(now) === JSON.stringify(last)) break;
    last = now || last;
  }
  const { n, ...shown } = last;
  return shown;
}

/* ── a permission prompt ── */

/* A command run outside Codex's sandbox, which a turn under Ask for approval stops on until the user answers. */
const OUTSIDE = { cmd: process.platform === 'win32' ? 'Write-Output approved' : 'echo approved', yield_time_ms: 1000,
  sandbox_permissions: 'require_escalated', justification: 'Run it outside the sandbox.' };
const CARD = '[data-codex-approval-surface]';
/* Whether a window's Agent Plus has written conversation `id` as waiting on a permission into the files its windows
   share under the HOME (Agent Plus's src/attention.js): this module reaches no extension host, so it reads Agent Plus's
   list there. */
function listedWaiting(handle, id) {
  const dir = path.join(path.dirname(handle.codexHome), '.agent-work-plan', 'attention');
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch (_) { return null; }
  for (const n of names) {
    let f = null;
    try { f = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch (_) { continue; }
    const hit = (f && Array.isArray(f.items) ? f.items : []).find((it) => it && it.sourceId === 'codex' && it.sessionId === id
      && it.waitingFor && it.waitingFor.kind === 'permission');
    if (hit) return hit;
  }
  return null;
}

/* Starts a turn whose made-up model asks to run a command outside the sandbox, and resolves once Codex's approval card
   is on the conversation's page and Agent Plus lists the conversation as waiting on a permission. */
async function waitOnPermission(page, handle, key) {
  const conv = known(handle, key);
  if (conv.mode === 'bypass') throw new Error(`waitOnPermission: ${key} runs its turns with Full access, which asks for no approval`);
  await idle(conv.file, 30000);
  const f = await pageOf(page, conv);
  conv.waitFrom = ended(conv.file);
  handle.model.script(conv.id, [{ call: 'exec_command', args: OUTSIDE }, { reply: 'Done.' }]);
  await sendFrom(page, f, 'Run the command.');
  if (!await until(() => f.evaluate((sel) => !!document.querySelector(sel), CARD).catch(() => false), 60000, 500)) {
    handle.model.script(null);
    throw new Error(`waitOnPermission: no approval card on ${key}'s page within 60 s; the made-up model was asked ${handle.model.turns()} times`);
  }
  const listed = await until(() => listedWaiting(handle, conv.id), 60000, 500);
  if (!listed) throw new Error(`waitOnPermission: the approval card is up, but no Agent Plus window wrote ${key} as waiting on a permission within 60 s`);
  return listed.waitingFor;
}

/* Denies the card waitOnPermission() left, and waits until the turn is over. */
async function endPermission(page, handle, key) {
  const conv = known(handle, key);
  const f = await pageOf(page, conv);
  try {
    /* The button's text runs on into its shortcut ("DenyEsc"), so it is matched by how it begins. */
    const deny = f.locator(`${CARD} button`).filter({ hasText: /^(Deny|Decline)/ }).first();
    if (await deny.count()) await deny.click();
    else if (await f.locator(CARD).count()) throw new Error(`endPermission: ${key}'s approval card has no button to deny it`);
    else throw new Error(`endPermission: ${key}'s page has no approval card to deny`);
    if (!await turnsDone(conv.file, (conv.waitFrom || 0) + 1, 60000)) throw new Error(`endPermission: ${key}'s turn did not end within 60 s of the denial`);
  } finally {
    handle.model.script(null);
  }
}

/* Each call logs its arguments and its result, and leaves a screenshot of the window when it fails. */
function logged(name, fn, { pageAt = 0, handleAt = 1 } = {}) {
  return async (...args) => {
    const handle = args[handleAt], page = pageAt < 0 ? handle && handle.page : args[pageAt];
    const given = args.filter((_, i) => i !== pageAt && i !== handleAt).map((a) => JSON.stringify(a)).join(', ');
    try {
      const v = await fn(...args);
      note(handle, `${name}(${given}) -> ${JSON.stringify(v)}`);
      return v;
    } catch (e) {
      note(handle, `${name}(${given}) failed: ${(e && e.message) || e}`);
      if (handle && handle.out && page) {
        await page.screenshot({ path: path.join(handle.out, `${String(++handle.shots).padStart(2, '0')}-${name}-failed.png`) }).catch(() => {});
      }
      throw e;
    }
  };
}

/* Called once after the window opens and before any module opens a conversation: Codex Plus asks on its first start
   whether to trust the work plan hooks, and that dialog would take the clicks of another agent's module too. Waits
   until the dialog has been cancelled, or READY_MS without it showing. */
const READY_MS = 15000;
async function ready(page, handle) {
  watchTrust(handle, page);
  await until(() => handle.trustWatch.cancelled === true, READY_MS, 250);
}

module.exports = { extensions, start, settings, stop, outcomeOf, listedWaiting, ready: logged('ready', ready, { pageAt: 0, handleAt: 1 }),
  open: logged('open', open), send: logged('send', send), draft: logged('draft', draft),
  setInbound: logged('setInbound', setInbound, { pageAt: -1, handleAt: 0 }), lastReceived: logged('lastReceived', lastReceived), say: logged('say', say),
  manage: logged('manage', manage), relay: logged('relay', relay), peek: logged('peek', peek), lastNotice: logged('lastNotice', lastNotice),
  waitOnPermission: logged('waitOnPermission', waitOnPermission), endPermission: logged('endPermission', endPermission) };
