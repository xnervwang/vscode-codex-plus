// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch to Codex's own extension at run time: putting it in place, and using what it hands over.
 *
 * Codex is patched at start-up without asking, as Claude Code Plus patches Claude Code, and the patch takes effect after
 * a reload; a build of this extension that changes what the patch writes refreshes it the same way. "Remove the Patch
 * from Codex" puts Codex's files back and is remembered (PATCH_REMOVED_KEY) until Turn On or Toggle, as Claude Code
 * Plus remembers its Remove; the uninstall hook restores Codex's files too (uninstall.js).
 *
 * What the patched host hands over (src/host.js), and what is done with it:
 *
 *   the provider          open a conversation in Codex's sidebar (navigateToRoute), and post to a panel
 *   each panel + thread   a dot on that tab's logo: green while a turn runs, red when one finished and is not read;
 *                         an answer from the Conversations tab, or a supervisor's message, sent to that conversation
 *                         on the app-server connection, or through its message box where that cannot be (deliver);
 *                         a chime when a turn there finishes; a strip with the last turn's
 *                         figures and the tool call running now; and the settings the page draws its time stamps, its
 *                         list of the user's own messages and their colouring from, with the times its rollout gives
 *                         for those messages (src/page/codex-plus-page.js draws all of it, src/user-times.js reads
 *                         the rollout)
 *   page requests and     which conversation a panel shows when its tab does not say: the one its own page started,
 *   responses             where the page starts it. A page asks the app-server to start a thread (or to prewarm one),
 *                         and the answer that comes back to that page's webview carries the new thread's id. Such a
 *                         thread counts once it is in Codex's list of conversations, which is when its first message
 *                         has been sent: a prewarmed thread nobody typed into never gets there, and neither does a
 *                         side chat, which is ephemeral
 *   window broadcasts     a thread this window starts following in a view that is not one of its tabs, or that this
 *                         extension has just asked the sidebar to show, is taken to be in front in the sidebar
 *                         (onDidFocus). sidebarThread() is the last such thread, and nothing
 *                         is reported after it; whether the user is still looking at the sidebar is worked out by the
 *                         source from the active tab and whether a sidebar view is visible (sidebarShowing,
 *                         src/codex-source.js isFocused)
 *   page messages         the user's time zone, whether an approval card is on a page, the newest turn a page shows,
 *                         which in 26.1117 is how a New tab's conversation is learned (placeShownTurn), and, when
 *                         one was asked for, a self-check of what the page script found and drew
 *   app-server traffic    which conversations are stopped waiting for the user, and how many of those owe an answer
 *                         (src/approvals.js): the tab dot, the state the Conversations view shows and a chime, none of
 *                         which need a tab to be open on the conversation; and when a turn starts and ends, which the
 *                         dot, the chime and the Conversations state follow at once rather than on the next read of
 *                         the rollout, and during which the context meter's click does not compact
 *   the app-server        a compaction asked for from the context meter in the page, and a rename, archive, unarchive or
 *   connection            move to a section asked for from the session list or a conversation tab's menu, sent on
 *                         Codex's own connection to its app-server under a provider name of this extension's own, so
 *                         the answer comes back here and Codex's pages never see it (hostRequest)
 */
const fs = require('fs');
const path = require('path');
const targets = require('./adapters');
const { applyAll } = require('./patch-target');
const { notSupported } = require('./edits');
const noticeTime = require('./notice-time');
const linked = targets.filter((t) => !t.standsAlone);
const { activeThread } = require('./codex-tabs');
const { iconsFor } = require('./logo-dot');
const { createApprovals } = require('./approvals');
const { envelope, onEnvelopeChange } = require('./envelope');
const { withoutEnvelope, withMarks } = require('./title-marks');
const { withTemporary, withoutTemporary } = require('./temporary');
const settingsTable = require('./settings-table');
const { sentBy, byUserOf } = require('./sent-by');
const { safeColor } = settingsTable;

/* By a conversation's activity, in Claude Code Plus's colours and at its size (radius 5.5 in a 24-unit box): green
   working, a green ring with only background work left, red waiting for the user, and none stopped. */
const TAB_DOTS = { working: '#22c55e', background: { ring: '#22c55e' }, waiting: '#ef4444' };
const TAB_DOT_SIZE = { r: 5.5, gap: 1 };
/* As long a tab title as Claude Code Plus gives one; the tab bar cuts what does not fit. */
const TITLE_MAX = 200;
/* Set by "Remove the Patch from Codex" and cleared by Turn On or Toggle: while it is set nothing patches Codex. */
const PATCH_REMOVED_KEY = 'codexPlus.patchRemoved';
let state = { active: false, reason: 'not checked yet', provider: null };
/* When a page of this window last sent anything, 0 before the first. */
let pageHeard = 0;
const pageHeardAt = () => pageHeard;
/*
 * Every panel Codex handed over, whether or not its conversation is known: panel -> {
 *   thread    the conversation it shows now, or ''
 *   opened    the conversation its tab's URI named when Codex opened it, or ''
 *   route     the route Codex opened it on
 *   starts    ids of thread starts its page sent that have had no answer yet
 *   started   threads its page started that are not in Codex's list yet, oldest first
 *   titled    the title this extension gave the panel for its conversation, or ''
 *   turn      the id of the newest turn its page said it shows, or ''
 *   uri       its tab's URI, fragment included, as the host patch kept it, or '' with an older patch
 *   follow    where a page this extension loaded again, or a restored page Codex has not had ready, is to be sent
 *             once Codex's code in it runs (followAfterReload, goFollowed); its `to` is '' while there is nowhere to go yet
 *   temporary the time a temporary conversation was asked for, on the New tab opened for it, until Agent Plus has
 *             answered whether it takes the conversation the page began as temporary (expectTemporary)
 * }
 * A page outside this map is one of the sidebar's: Codex opens every editor panel through one of the two places the
 * patch hands panels over from.
 */
const registry = new Map();
/* How many of either list a page keeps. A prewarmed thread that is never typed into stays in `started` for good. */
const PAGE_KEEP = 8;
let deps = null;
/* src/broken-pages.js, made on the first report of a page that could not load Codex's code. */
let brokenPages = null;
let last = new Map();
/* The thread Codex's sidebar last started following, as the broadcast says, or ''. It is cleared once no page shows that
   thread any more, as when the sidebar starts a new conversation. */
let sidebar = '';
/* What `sidebar` was before each broadcast moved it, by the conversation it moved to. */
const sidebarBefore = new Map();
/* openInSidebar keeps the conversation it asked Codex's sidebar to show, and when it asked. The broadcast that a view
   follows a conversation does not say which view sent it, so while a tab shows the same conversation, a broadcast
   counts as the sidebar's only when it arrives within SIDEBAR_ASKED_MS of that request. */
let sidebarAsked = null;
const SIDEBAR_ASKED_MS = 10000;
/*
 * When a temporary conversation was last asked for in a New tab or in the sidebar (expectTemporary), or 0.
 * The New tab Codex opens within TEMPORARY_WAIT_MS is marked temporary. In the sidebar, the next conversation it moves
 * to within TEMPORARY_SIDEBAR_MS that was begun after the request is the temporary one. A conversation begun before
 * the request is an existing one, never handed to Agent Plus (begunBefore).
 */
let temporaryTab = 0, temporarySidebar = 0;
const TEMPORARY_WAIT_MS = 15000;
const TEMPORARY_SIDEBAR_MS = 30 * 60e3;
const TEMPORARY_SLACK_MS = 1000;
/* The ids of every thread Codex listed when a temporary conversation was asked for (deps.listedIds), one set per
   request, keyed by its time, up to ASKED_KEPT sets. */
const listedWhenAsked = new Map();
const ASKED_KEPT = 8;
/* begunBefore's cutoff: longer than Codex keeps a thread it made ahead of a first message, 4.75 minutes in 26.1201. */
const PREWARM_KEPT_MS = 10 * 60e3;
const approvals = createApprovals();
/* How many answers the user owed at the last redraw, per conversation, so a chime rings on a new one rather than on
   every pass while the same request is still waiting. */
const owed = new Map();
/* Whether each conversation was archived at the last redraw. */
const wasArchived = new Map();
const onApprovals = new Set();

function codexPath(vscode) {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  return ext ? ext.extensionPath : '';
}

function anchorsMissingLine(m) {
  const what = m.messages ? 'its message box, which the buttons below it are placed by'
    : `the messages in ${m.turns === 1 ? 'it' : 'them'}${m.scroller ? '' : ', nor the element the conversation scrolls in'}`
      + `${m.composer === false ? ', nor its message box' : ''}`;
  return `A Codex page showed ${m.turns} turn${m.turns === 1 ? '' : 's'} and the page script recognised none of ${what}: `
    + 'this Codex build has probably changed what the additions in its page are attached to. '
    + 'The page self-check at the end of "Codex Plus: Show Status" says which part was not found.';
}

/* What the host logs when the page reports on Codex's notice that a conversation is open in another app, or '' for a
   report of a kind this does not know. Only an id of letters, digits, underscores and dashes is named. */
function writerConflictLine(m) {
  const thread = typeof m.thread === 'string' && /^[\w-]{1,200}$/.test(m.thread) ? `conversation ${m.thread}` : 'a conversation';
  const tries = Math.max(0, Math.min(1000, Math.floor(+m.tries || 0)));
  const times = `${tries} time${tries === 1 ? '' : 's'}`;
  if (m.event === 'retrying') return `Codex says ${thread} is open in another app; clicking its Retry every 5 s for 2 minutes, then every 15 s up to 8 minutes`;
  if (m.event === 'cleared') return `Codex's notice that ${thread} is open in another app went away after Retry was clicked ${times}`;
  if (m.event === 'slower') return `Codex still says ${thread} is open in another app after Retry was clicked ${times}; now clicking it every 15 s`;
  if (m.event === 'stopped') return `Codex still says ${thread} is open in another app after Retry was clicked ${times}; left for the user to retry`;
  return '';
}

/*
 * When the page gives up retrying, a notification says what still holds the conversation's writer lock, as the last
 * scan read it (src/writer-locks.js). When the scan found no holder, as on a system
 * without /proc/locks, only the log line is written. A conversation gets at most one notification within HELD_NOTICE_MS.
 */
const HELD_NOTICE_MS = 60000;
const heldNoticed = new Map();
function heldMessage(holders) {
  const places = [...new Set((holders || []).map((h) => String((h && h.label) || '')).filter(Boolean))].slice(0, 3);
  return places.length ? `Codex Plus stopped after clicking Retry 48 times over about 8 minutes, but this conversation is still open in ${places.join(', ')}. Close it there, then click Retry.` : '';
}
function tellHeld(thread) {
  if (!thread || !deps || !deps.vscode || typeof deps.lockHolders !== 'function') return false;
  let text = '';
  try { text = heldMessage(deps.lockHolders(thread)); } catch (_) { text = ''; }
  const now = Date.now();
  if (!text || now - (heldNoticed.get(thread) || 0) < HELD_NOTICE_MS) return false;
  heldNoticed.set(thread, now);
  while (heldNoticed.size > PAGE_KEEP) heldNoticed.delete(heldNoticed.keys().next().value);
  Promise.resolve(noticeTime.info(deps.vscode, text)).catch(() => { /* dismissed */ });
  return true;
}

/* The host patch, and the page script tag added after it (src/webview-inject.js). */
const hostTarget = targets.find((t) => typeof t.missingOptional === 'function');
const pageTargets = linked.filter((t) => t !== hostTarget);
/* The optional groups missing from the patched Codex in `dir` (src/host.js missingOptional). */
const leftOut = (dir) => {
  try { return dir && hostTarget ? hostTarget.missingOptional(dir) : []; } catch (_) { return []; }
};
const leftOutLine = (m) => `Left out of the host patch: "${m.name}", whose place in this Codex build has a shape this extension does not know. `
  + `So ${m.lost}.`;
/* True when this window's Codex went without the optional group `name`. The bundle is several
   megabytes, so it is read again only after the file changes. */
let leftOutRead = { key: '', names: [] };
function leftOutGroup(name) {
  if (!deps) return false;
  const dir = codexPath(deps.vscode);
  let key = '';
  try { key = `${dir}:${fs.statSync(hostTarget.targetFile(dir)).mtimeMs}`; } catch (_) { return false; }
  if (key !== leftOutRead.key) leftOutRead = { key, names: leftOut(dir).map((m) => m.name) };
  return leftOutRead.names.includes(name);
}
/* False when the "page messages" group was left out of this window's Codex. Requests from a page then never arrive,
   and neither does the message a page sends when it loads again, so every pass sends each page everything rather than
   only what changed. */
const hearsPages = () => !leftOutGroup('page messages');
/* A new page whose script was not yet listening at the first pass would otherwise get nothing until something
   changes. */
const UNHEARD_PASSES_MS = [2000, 5000, 10000, 20000];
function passAgainSoon() {
  if (hearsPages()) return;
  for (const ms of UNHEARD_PASSES_MS) {
    const t = setTimeout(() => { refreshPanels().catch(() => { /* the next pass tries again */ }); }, ms);
    if (t && typeof t.unref === 'function') t.unref();
  }
}
/* What the log and Show Status say when the host patch is in and Codex's page refused the script tag. */
const PAGE_LEFT_OUT = 'Left out of the patch: the script tag in Codex\'s page, as this Codex build lays out its page in a way this extension '
  + 'does not know. So nothing this extension draws inside Codex\'s pages shows and no chime sounds, but the tab dots and the waits still work.';
function pageLeftOut(dir) {
  try { return !!dir && hostTarget.status(dir) === 'patched' && pageTargets.some((t) => t.status(dir) !== 'patched'); } catch (_) { return false; }
}

function statusLines() {
  const lines = [`Patch to Codex: ${state.active ? 'in place and connected' : 'not in effect'} (${state.reason})`];
  if (deps) {
    const dir = codexPath(deps.vscode);
    for (const t of targets) lines.push(`  ${t.name}: ${dir ? t.status(dir) : 'Codex not found'}`);
    const codex = deps.vscode.extensions.getExtension('openai.chatgpt');
    lines.push(`  Tab bar button: ${require('./manifest').carries(codex && codex.packageJSON)
      ? "this extension's, titled for what it opens" : "Codex's own: the Codex manifest this window loaded does not hide it"}`);
    for (const m of leftOut(dir)) lines.push(`  ${leftOutLine(m)}`);
    if (pageLeftOut(dir)) lines.push(`  ${PAGE_LEFT_OUT}`);
  }
  if (state.anchorsMissing) lines.push(`  At ${new Date(state.anchorsMissing.at).toISOString()}: ${anchorsMissingLine(state.anchorsMissing)}`);
  const waiting = approvals.threads();
  const running = runningCommands();
  lines.push(`Commands running in this window's Codex: ${running.length ? running.map((c) => `${c.command.slice(0, 60)} `
    + `(since ${new Date(c.startedMs).toISOString().slice(11, 19)} UTC, in ${c.thread || 'an unknown conversation'})`).join('; ') : 'none'}`);
  lines.push(`Waiting for you: ${waiting.length ? waiting.map((t) => {
    const n = approvals.of(t);
    return `${t} (${n.decide} to decide${n.soon ? `, ${n.soon} Codex will answer itself` : ''})`;
  }).join(', ') : 'nothing'}`);
  return lines;
}

/*
 * How many answers one conversation needs from the user, and how many requests Codex will answer by itself once its
 * countdown runs out. This covers only the conversations of this window, since each window runs its own app-server,
 * so a conversation running in another window or started by `codex exec` is not here (docs/waiting-and-chimes.md says so).
 */
function approvalsOf(thread) { return approvals.of(thread); }
/** Agent Plus's waitingFor for the conversation, from this window's requests (src/approvals.js); null when they give
    none. */
function waitReasonOf(thread) { return approvals.reasonOf(thread); }
/** Told whenever the outstanding set changed, so the views redraw without waiting for the next poll. */
function onApprovalsChanged(fn) {
  onApprovals.add(fn);
  return { dispose: () => onApprovals.delete(fn) };
}
function approvalsChanged() {
  for (const fn of [...onApprovals]) { try { fn(); } catch (e) { if (deps && deps.log) deps.log(`approvals: ${e.message}`); } }
}

function canType() { return !!(state.active && state.provider) && hearsPages(); }
function sidebarThread() { return sidebar; }

/*
 * The conversation Codex's sidebar shows now: the one it last went to, while one of its sidebar views is visible; ''
 * otherwise. Visibility is Codex's own WebviewView's, whose changes are listened to once per view, so the session list
 * redraws on the event rather than on a poll. Codex keeps its views in a Set (26.1201) or an array.
 *
 * The first time hearSidebar() finds a view, it also watches the view's page for Codex's "Codex could not start"
 * (watchGaveUp). The Codex source (src/codex-source.js) asks sidebarShowing(), which calls hearSidebar(), on every
 * poll, so the watch starts within its POLL_MS of Codex making the view, well inside the 30 seconds Codex gives a page
 * to report itself ready.
 */
const onSidebar = new Set();
const heardViews = new WeakSet();
function sidebarViews() {
  const p = state.provider;
  if (!p) return [];
  const more = p.sidebarViews instanceof Set || Array.isArray(p.sidebarViews) ? [...p.sidebarViews] : [];
  return [...new Set([p.sidebarView, ...more])].filter((v) => v && typeof v === 'object');
}
function sidebarChanged() {
  for (const fn of [...onSidebar]) { try { fn(); } catch (e) { if (deps && deps.log) deps.log(`sidebar: ${e.message}`); } }
}
function hearSidebar() {
  for (const v of sidebarViews()) {
    if (heardViews.has(v)) continue;
    heardViews.add(v);
    watchGaveUp(v);
    if (typeof v.onDidChangeVisibility !== 'function') continue;
    try { v.onDidChangeVisibility(() => sidebarChanged()); } catch (_) { /* a view going away */ }
  }
}
function sidebarShowing() {
  hearSidebar();
  return sidebar && sidebarViews().some((v) => v.visible === true) ? sidebar : '';
}
function onSidebarChanged(fn) {
  onSidebar.add(fn);
  return { dispose: () => onSidebar.delete(fn) };
}
/** The panels showing `thread` now. */
function panelsOf(thread) {
  const out = [];
  if (thread) for (const [panel, rec] of registry) if (rec.thread === thread) out.push(panel);
  return out;
}
/** Conversation -> the panels showing it, for every panel whose conversation is known. */
function byThread() {
  const out = new Map();
  for (const [panel, rec] of registry) {
    if (!rec.thread) continue;
    if (!out.has(rec.thread)) out.set(rec.thread, []);
    out.get(rec.thread).push(panel);
  }
  return out;
}
function canDeliver(thread) { return canType() && (panelsOf(thread).length > 0 || (!!thread && sidebarShowing() === thread)); }

/*
 * The threads shown by Codex's own panels in this window. For a tab Codex opened with its New button this is the only
 * source: that tab's URI stays /extension/panel/new whatever conversation ends up in it (src/codex-tabs.js), and its
 * panel's conversation is the one its page started or shows (installHooks). Empty without the patch, and then the tab
 * URIs are all there is.
 */
function panelThreads() { return [...byThread().keys()]; }

/* The panel record a page belongs to, for a message that came from one; null for the sidebar's views, which are the
   only Codex pages without a panel. */
function recordOfWebview(webview) {
  if (!webview) return null;
  for (const [panel, rec] of registry) { try { if (panel.webview === webview) return rec; } catch (_) { /* disposed */ } }
  return null;
}

/* A panel Codex opened on its route for a conversation not started yet, whose tab's URI never names one. */
const NEW_ROUTE = /^\/extension\/panel\/new(?:[/?#]|$)/;
const isNewPanel = (rec) => !rec.opened && NEW_ROUTE.test(rec.route);

/*
 * The panel shown in front in an editor column: a webview panel is visible only while it is its group's active tab,
 * so exactly one handed-over panel visible in `viewColumn` is that tab's once VS Code has caught up. `fresh` (opened on
 * the new-conversation route) and `title` let the caller check the panel can be the tab's.
 * { thread, fresh, title } with '' for a panel whose conversation is not known, or null when no single handed-over
 * panel is visible there.
 */
function shownIn(viewColumn) {
  let found = null, n = 0;
  for (const [panel, rec] of registry) {
    let here = false;
    try { here = !!panel.visible && panel.viewColumn === viewColumn; } catch (_) { /* disposed */ }
    if (here) { found = [panel, rec]; n++; }
  }
  if (n !== 1) return null;
  let title = '';
  try { title = String(found[0].title || ''); } catch (_) { /* disposed */ }
  return { thread: found[1].thread, fresh: isNewPanel(found[1]), title };
}

/*
 * The conversations of the panels opened on the new-conversation route that this extension titled `title`. A New tab
 * is labelled with its panel's title, so this finds the tab's panel even while VS Code still says another is visible.
 */
function newPanelThreadsTitled(title) {
  const out = new Set();
  /* Compared without envelopes: right after one appears or goes, VS Code can still report the old tab label. */
  const want = withoutTemporary(withoutEnvelope(title));
  if (want) for (const rec of registry.values()) if (isNewPanel(rec) && rec.thread && withoutTemporary(withoutEnvelope(rec.titled)) === want) out.add(rec.thread);
  return [...out];
}

/*
 * The conversation a tab whose URI names `thread` shows now: another one when every panel opened on that URI has since
 * started a conversation of its own in the same tab, which leaves the URI as it was.
 */
function nowShowing(thread) {
  const now = new Set();
  for (const rec of registry.values()) if (rec.opened === thread) now.add(rec.thread);
  return now.size === 1 ? [...now][0] : thread;
}

/*
 * Bring the panel showing `thread` to the front, for a conversation whose tab does not name it in its URI: opening it
 * by URI would leave a second tab on the same conversation. False when no panel here has it.
 */
function revealPanel(thread) {
  const panel = panelsOf(thread)[0];
  if (!panel) return false;
  try { panel.reveal(undefined, false); return true; } catch (_) { return false; }
}

/*
 * Keyed by tab URI, the conversation each Codex tab showed when its URI names another or none: one begun in a New tab,
 * or in a tab opened on another conversation. VS Code restores a tab on its URI, and Codex draws it from the route in that URI,
 * so after a reload such a tab is a new conversation page, or the conversation the URI names. The record, kept in the
 * workspace's memento, sends it back to what it showed (restoreShown) and names that conversation for a restored tab
 * whose panel Codex has not built yet. A tab's entry goes when the tab is closed.
 */
const SHOWN_KEY = 'codexPlus.tabShows';
const SHOWN_KEPT = 50;
const shownRecord = () => {
  const m = deps && deps.context && deps.context.workspaceState;
  const v = m ? m.get(SHOWN_KEY) : null;
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
const writeShown = (next) => {
  const m = deps && deps.context && deps.context.workspaceState;
  if (!m || JSON.stringify(next) === JSON.stringify(shownRecord())) return;
  const keys = Object.keys(next);
  for (const k of keys.slice(0, Math.max(0, keys.length - SHOWN_KEPT))) delete next[k];
  Promise.resolve(m.update(SHOWN_KEY, next)).catch(() => { /* kept on the next change */ });
};
/* The conversation named in a tab's URI; '' for a New tab. */
const namedBy = (uri) => { const m = /^openai-codex:\/\/route\/local\/([^/?#]+)/i.exec(uri || ''); return m ? m[1].toLowerCase() : ''; };
function rememberShown() {
  const next = { ...shownRecord() };
  for (const rec of registry.values()) {
    if (!rec.uri) continue;
    if (rec.thread && rec.thread !== namedBy(rec.uri)) { delete next[rec.uri]; next[rec.uri] = rec.thread; } else delete next[rec.uri];
  }
  writeShown(next);
}
function forgetShown(uris) {
  const next = { ...shownRecord() };
  let gone = false;
  for (const u of uris) if (u in next) { delete next[u]; gone = true; }
  if (gone) writeShown(next);
}
/* The kept URI of a panel Codex resolved (src/host.js "conversation panel URIs"). */
function uriOfPanel(panel) {
  try { const u = globalThis.__codexPlusPanelUris && globalThis.__codexPlusPanelUris.get(panel); return typeof u === 'string' ? u : ''; } catch (_) { return ''; }
}
/*
 * Codex adds the panel to its own map only after handing it over, and holds a message for a page that is not ready
 * yet, so the navigation is sent on the next turn of the event loop.
 */
function restoreShown(panel, rec) {
  const want = rec.uri ? shownRecord()[rec.uri] : '';
  if (!want || want === rec.thread || (rec.thread && rec.thread !== rec.opened)) return;
  if (deps && typeof deps.present === 'function') { try { if (!deps.present(want)) return; } catch (_) { return; } }
  rec.thread = want;
  rec.titled = '';
  setTimeout(() => {
    const p = state.provider;
    if (!p || typeof p.sendMessageToPanel !== 'function' || registry.get(panel) !== rec || rec.thread !== want) return;
    /* Codex holds a message for a page it has not had ready, but the message is lost if the page takes longer to start
       than Codex's renderer_ready_timeout. So such a page is sent there once Codex's code in it asks the host something
       (goFollowed). */
    const entry = p.editorPanels && typeof p.editorPanels.get === 'function' ? p.editorPanels.get(panel) : null;
    if (entry && entry.ready === false) { rec.follow = { starts: new Set(), threads: new Set(), up: false, to: want, restored: true }; return; }
    try { p.sendMessageToPanel(panel, { type: 'navigate-to-route', path: `/local/${want}` }); } catch (_) { /* the panel is gone */ }
  }, 0);
}
/*
 * The conversation the Codex tab on `uri` shows. That is its panel's; for a restored tab Codex has not built a panel
 * for yet, it is the one the record says the tab showed. null when neither is known, as with an older patch, which
 * kept no URIs.
 */
function threadOfTabUri(uri) {
  if (!uri) return null;
  for (const rec of registry.values()) if (rec.uri === uri) return rec.thread;
  const kept = shownRecord()[uri];
  return typeof kept === 'string' && kept ? kept : null;
}
/* threadOfTabUri for every Codex tab of this window, for the record of open tabs. */
function shownByTabs() {
  const out = new Set();
  const vscode = deps && deps.vscode;
  const groups = (vscode && vscode.window.tabGroups && vscode.window.tabGroups.all) || [];
  for (const g of groups) {
    for (const t of g.tabs || []) {
      const input = t && t.input;
      if (!input || !input.uri || input.uri.scheme !== 'openai-codex') continue;
      const id = threadOfTabUri(String(input.uri));
      if (id) out.add(id);
    }
  }
  return [...out];
}

/* What the information box of each page was last sent, so a value is copied from this side's own copy. */
const infoShown = new WeakMap();
function postToWebview(webview, msg) {
  const p = state.provider;
  try {
    if (p && typeof p.postMessageToWebview === 'function') p.postMessageToWebview(webview, msg);
    else webview.postMessage(msg);
  } catch (_) { /* the page is gone */ }
}
function postTo(panel, msg) {
  const p = state.provider;
  try {
    if (p && typeof p.postMessageToWebview === 'function') p.postMessageToWebview(panel.webview, msg);
    else panel.webview.postMessage(msg);
  } catch (_) { /* the panel is gone */ }
}
/* Codex's sidebar runs the same page script as a tab, and Codex posts to it the same way. Nothing is sent while it
   has no view. */
function postToSidebar(msg) {
  const p = state.provider;
  if (!p || typeof p.postMessageToSidebar !== 'function') return;
  try { p.postMessageToSidebar(msg); } catch (_) { /* the view is gone */ }
}
/* What clears a page's figures strip, and its context meter. */
const NO_FIGURES = { type: 'codex-plus-figures', text: '' };
const NO_USAGE = { type: 'codex-plus-usage', usage: null };

/*
 * The settings, figures, usage and times of a page's conversation are worked out on every refresh, and each one sent
 * makes the page redo its marks, though the values change far less often. So each type goes to a page again only when
 * its message differs from the last one of its type sent there, or once the page has loaded afresh, which it reports
 * with its time zone message.
 */
const lastSent = new WeakMap();
let sidebarLastSent = new Map();
function postChanged(panel, msg) {
  let webview = null;
  try { webview = panel.webview; } catch (_) { return; }
  if (!webview) return;
  let sent = lastSent.get(webview);
  if (!sent) { sent = new Map(); lastSent.set(webview, sent); }
  const json = JSON.stringify(msg);
  if (sent.get(msg.type) === json && hearsPages()) return;
  sent.set(msg.type, json);
  postTo(panel, msg);
}
function postChangedToSidebar(msg) {
  const json = JSON.stringify(msg);
  if (sidebarLastSent.get(msg.type) === json && hearsPages()) return;
  sidebarLastSent.set(msg.type, json);
  postToSidebar(msg);
}

/*
 * Each page gets the Agent map of its conversation (src/agent-map.js) only when it differs from the last one sent to
 * that page. A freshly loaded page reports its time zone first, and that message triggers a resend.
 */
const mapSent = new WeakMap();
let sidebarMapSent = '';
function mapFor(thread) {
  const none = require('./agent-map').NO_MAP;
  if (!thread || !deps || typeof deps.agentMap !== 'function' || deps.settings().enabled === false) return none;
  try { return deps.agentMap(thread) || none; } catch (_) { return none; }
}
function postMap(panel, thread) {
  const m = mapFor(thread), json = JSON.stringify(m);
  let webview = null;
  try { webview = panel.webview; } catch (_) { return; }
  if (!webview || (mapSent.get(webview) === json && hearsPages())) return;
  mapSent.set(webview, json);
  postTo(panel, m);
}
function postMapToSidebar(thread) {
  const m = mapFor(thread), json = JSON.stringify(m);
  if (json === sidebarMapSent && hearsPages()) return;
  sidebarMapSent = json;
  postToSidebar(m);
}

/*
 * The conversations whose mentions in replies a page turns into links (src/convo-links.js), and the one the page shows,
 * which it does not link. Sent to a page again only when the list, the setting or the page's own conversation changed,
 * or when the page loaded afresh (its time zone message).
 */
const NO_CONVERSATIONS = { on: false, version: 0, list: [] };
const convosSent = new WeakMap();
let sidebarConvosSent = '';
const titles = new Map();
function convosNow() {
  if (!deps || typeof deps.conversations !== 'function' || deps.settings().enabled === false) return NO_CONVERSATIONS;
  try { return deps.conversations() || NO_CONVERSATIONS; } catch (_) { return NO_CONVERSATIONS; }
}
function convosFor(thread, all) {
  const self = { sessionId: thread || '', title: (thread && titles.get(thread)) || '' };
  const on = !!all.on;
  return { key: `${on}|${all.version}|${self.sessionId}|${self.title}`,
    msg: { type: 'codex-plus-conversations', on, list: on ? all.list : [], self } };
}
function postConvos(panel, thread, all = convosNow()) {
  let webview = null;
  try { webview = panel.webview; } catch (_) { return; }
  const { key, msg } = convosFor(thread, all);
  if (!webview || (convosSent.get(webview) === key && hearsPages())) return;
  convosSent.set(webview, key);
  postTo(panel, msg);
}
function postConvosToSidebar(thread, all = convosNow()) {
  const { key, msg } = convosFor(thread, all);
  if (key === sidebarConvosSent && hearsPages()) return;
  sidebarConvosSent = key;
  postToSidebar(msg);
}
/* Sends the list of conversations again to every conversation page in this window and to the sidebar, with the titles
   the last redraw read; called when the list itself changes. */
/*
 * A page sends the keys of the supervisors its messages name (claude-code:<session id> for a Claude Code supervisor)
 * and gets back, by the same keys, their titles for its badges, as Agent Plus names them for the conversation that page
 * shows (src/supervisors.js). It is answered at once and again whenever the answer changes (refreshSupervisors).
 */
const SUPERVISORS_ASKED = 20, SUPERVISOR_PAGES = 50;
const supervisorsAsked = new Map();
function answerSupervisors(webview) {
  const asked = supervisorsAsked.get(webview);
  if (!asked) return;
  const thread = asked.rec ? asked.rec.thread : sidebar;
  let titles = {};
  if (deps && typeof deps.supervisorTitles === 'function') { try { titles = deps.supervisorTitles(thread || '', asked.keys) || {}; } catch (_) { titles = {}; } }
  const msg = { type: 'codex-plus-supervisors', titles };
  const json = JSON.stringify(msg);
  if (json === asked.sent) return;
  asked.sent = json;
  postToWebview(webview, msg);
}
/*
 * A page sends the keys of the senders of the messages it shows (src/messages.js). For each it gets back the title and
 * title colour from Agent Plus's list, and whether that sender supervises the conversation on the page. The answer goes
 * out at once and again whenever it changes.
 */
const SENDERS_ASKED = 20;
const sendersAsked = new Map();
function answerSenders(webview) {
  const asked = sendersAsked.get(webview);
  if (!asked) return;
  const thread = asked.rec ? asked.rec.thread : sidebar;
  let senders = {};
  if (deps && typeof deps.messageSenders === 'function') { try { senders = deps.messageSenders(thread || '', asked.keys) || {}; } catch (_) { senders = {}; } }
  const msg = { type: 'codex-plus-message-senders', senders };
  const json = JSON.stringify(msg);
  if (json === asked.sent) return;
  asked.sent = json;
  postToWebview(webview, msg);
}
/* Called when Agent Plus's supervisors or its list of every conversation changed. */
function refreshSupervisors() {
  for (const webview of supervisorsAsked.keys()) answerSupervisors(webview);
  for (const webview of sendersAsked.keys()) answerSenders(webview);
}

function refreshConversationLinks() {
  const all = convosNow();
  for (const [panel, rec] of registry) if (isConversationPanel(rec)) postConvos(panel, rec.thread, all);
  const side = sidebarShowing();
  if (side || sidebarConvosSent) postConvosToSidebar(side, all);
}

/*
 * The plan bar above the message box (src/plan-bars.js): each page gets its own conversation's summary, only when it
 * differs from the last one that page got.
 */
const NO_PLAN_BAR = require('./plan-bars').NO_BAR;
const planBarSent = new WeakMap();
let sidebarPlanBarSent = '';
function planBarFor(thread, fresh) {
  if (!deps || typeof deps.planBar !== 'function' || deps.settings().enabled === false) return NO_PLAN_BAR;
  try { return deps.planBar(thread || '', { fresh: !!fresh }) || NO_PLAN_BAR; } catch (_) { return NO_PLAN_BAR; }
}
function postPlanBar(panel, thread, fresh) {
  let webview = null;
  try { webview = panel.webview; } catch (_) { return; }
  const m = planBarFor(thread, fresh), json = JSON.stringify(m);
  if (!webview || (planBarSent.get(webview) === json && hearsPages())) return;
  planBarSent.set(webview, json);
  postTo(panel, m);
}
function postPlanBarToSidebar(thread, fresh) {
  const m = planBarFor(thread, fresh), json = JSON.stringify(m);
  if (json === sidebarPlanBarSent && hearsPages()) return;
  sidebarPlanBarSent = json;
  postToSidebar(m);
}
/* Called when Agent Plus says a summary changed, and when the bar is turned on or off. */
function refreshPlanBars(thread) {
  for (const [panel, rec] of registry) if (isConversationPanel(rec) && (!thread || rec.thread === thread)) postPlanBar(panel, rec.thread);
  const side = sidebarShowing();
  if (!thread ? side || sidebarPlanBarSent : side === thread) postPlanBarToSidebar(side);
}

/*
 * A message for a conversation shown here, in a tab or in the sidebar: an answer from Agent Plus's Answer view, or a
 * supervisor's message passed on for the user. It goes to the app-server on Codex's own connection (hostRequest), as a
 * user message, so the message box and any draft in it are left alone and no view is brought forward, except a tab
 * whose page has not started (below). Every page showing the conversation draws it from the notifications that follow.
 *
 * While a turn runs, the message is steered into it, as Codex's own page does with chatgpt.followUpQueueMode "steer":
 * the model reads it at its next request and the turn goes on. turn/steer names the turn it expects. If the refusal
 * names another turn as the running one, the steer is tried once more with that turn; if it says no turn runs,
 * turn/start is sent instead. A window that missed the turn's start (reloaded mid-turn) knows of no running turn and
 * sends turn/start, which the app-server also takes into the running turn (test/turn-steer-probe.js checks both
 * methods).
 *
 * The app-server has a conversation only once a page has loaded it, and refuses turn/start for any other with "thread
 * not found". Codex loads it for a tab when the tab's page starts, which VS Code does the first time the tab is shown;
 * VS Code then keeps the page running while the tab is hidden. So while a page here may be loading it (pageMayLoad),
 * turn/start is tried again every LOAD_AGAIN_MS for up to LOAD_WAIT_MS. Agent Plus waits 20 s for the outcome of an
 * answer before it counts it as uncertain, so LOAD_WAIT_MS leaves room after it for ANSWER_WAIT_MS, the wait of the
 * message box route below. A tab that VS Code restored behind another and has not shown since has no page, so nothing
 * would load the conversation: the tab is brought to the front of its group without taking the focus (wakeTab), which
 * starts its page, and turn/start is tried again the same way. The message box route would bring it forward as well,
 * and take the focus.
 *
 * When the app-server cannot be asked, or refuses, the message goes through the message box instead (deliverByBox),
 * and the log says why.
 */
const STEER_FOUND = /but found `([^`]{1,100})`/;
const NO_TURN = /no active turn/i;
const NOT_LOADED = /thread not found/i;
const LOAD_AGAIN_MS = 500, LOAD_TRIES = 24, LOAD_WAIT_MS = 12000;
async function deliver(thread, text, { waitMs = ANSWER_WAIT_MS, loadTries = LOAD_TRIES, loadAgainMs = LOAD_AGAIN_MS } = {}) {
  const panel = panelsOf(thread)[0];
  const inSidebar = !panel && !!thread && sidebarShowing() === thread;
  if (!canType() || (!panel && !inSidebar)) {
    return { outcome: 'notReceived', reason: 'neither a Codex tab nor Codex\'s sidebar in this window shows the conversation' };
  }
  const sent = await deliverDirect(thread, text, waitMs, { loadTries, loadAgainMs });
  if (sent.outcome) return sent;
  if (deps && deps.log) deps.log(`a message for conversation ${thread} went through its message box instead: ${sent.why}`);
  return deliverByBox(thread, text, { waitMs, panel });
}
/*
 * Whether a page in this window may still load `thread`. A tab's `spoke` is set by its page script's first message, so
 * its page has started. A tab restored behind another and never shown counts here only for LOAD_WAIT_MS after it was
 * handed over (adoptPanel). VS Code reports a panel visible until the window says otherwise, which is why `visible` is
 * not read at hand-over.
 */
function pageMayLoad(thread) {
  if (sidebarShowing() === thread) return true;
  const now = Date.now();
  for (const [panel, rec] of registry) {
    if (rec.thread !== thread) continue;
    let front = false;
    try { front = panel.visible === true; } catch (_) { /* disposed */ }
    if (front || rec.spoke || now - rec.at < LOAD_WAIT_MS) return true;
  }
  return false;
}
function wakeTab(thread) {
  const panel = panelsOf(thread)[0];
  if (!panel) return false;
  try { panel.reveal(undefined, true); return true; } catch (_) { return false; }
}
/* { outcome } once the app-server has the message or may have it, or { why } when it has to go another way. */
async function deliverDirect(thread, text, waitMs, { loadTries = LOAD_TRIES, loadAgainMs = LOAD_AGAIN_MS } = {}) {
  const input = [{ type: 'text', text }];
  const ask = (method, params) => hostRequest(method, params, { waitMs });
  const heardTurn = turnsRunning.get(thread);
  let turn = heardTurn && heardTurn.heard && Date.now() - heardTurn.at < TURN_HEARD_MS ? heardTurn.turn || '' : '';
  const settled = (r) => (r.outcome === 'done' ? { outcome: 'submitted' }
    : r.outcome === 'sent' ? { outcome: 'uncertain', reason: 'the app-server did not answer in time' } : null);
  if (turn) {
    let r = await ask('turn/steer', { threadId: thread, input, expectedTurnId: turn });
    const found = r.outcome === 'failed' ? STEER_FOUND.exec(r.reason || '') : null;
    if (found) {
      turn = found[1];
      r = await ask('turn/steer', { threadId: thread, input, expectedTurnId: turn });
    }
    const done = settled(r);
    if (done) return done;
    if (!(r.outcome === 'failed' && NO_TURN.test(r.reason || ''))) return { why: `turn/steer: ${r.reason || r.outcome}` };
  }
  const notLoaded = (x) => x.outcome === 'failed' && NOT_LOADED.test(x.reason || '');
  const begun = Date.now();
  let r = await ask('turn/start', { threadId: thread, input });
  let tries = 1;
  const woken = notLoaded(r) && !pageMayLoad(thread) && wakeTab(thread);
  while (tries < loadTries && notLoaded(r) && Date.now() - begun < LOAD_WAIT_MS && (woken || pageMayLoad(thread))) {
    await new Promise((resolve) => setTimeout(resolve, loadAgainMs));
    r = await ask('turn/start', { threadId: thread, input });
    tries++;
  }
  if (tries > 1 && deps && deps.log) {
    deps.log(`turn/start for conversation ${thread} was sent ${tries} times over ${Date.now() - begun} ms waiting for this window's Codex to load the conversation`
      + (woken ? ', after its tab was brought to the front without taking the focus' : '')
      + (notLoaded(r) ? ', and the conversation was still not loaded' : ''));
  }
  return settled(r) || { why: `turn/start: ${r.reason || r.outcome}` };
}

/*
 * Codex's own route state puts the message in the message box as a draft (into an empty box only), and the page
 * script then sends it and reports what it saw (src/page/codex-plus-page.js takeAnswer). A page with no such script,
 * or one that does not answer in time, leaves the outcome uncertain: the draft may still be there.
 */
const ANSWER_WAIT_MS = 6000;
const answering = new Map();
const ANSWER_OUTCOMES = {
  submitted: { outcome: 'submitted' },
  drafted: { outcome: 'drafted' },
  occupied: { outcome: 'notReceived', reason: 'the message box already holds a draft of yours, which Codex does not overwrite' },
  changed: { outcome: 'uncertain' },
};
async function deliverByBox(thread, text, { waitMs = ANSWER_WAIT_MS, panel = panelsOf(thread)[0] } = {}) {
  const path = `/local/${thread}`, route = { prefillPrompt: text, prefillPromptOnlyIfEmpty: true };
  /* The page is told before Codex is asked to put the answer in the box, so that what it finds in the box then is the
     user's own; both go to the page in the order they are posted. A page without this script is not told at all. */
  const watched = !pagePatchState() || pagePatchState() === 'patched';
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let timer = null;
  const seen = !watched ? null : new Promise((resolve) => {
    timer = setTimeout(() => { answering.delete(id); resolve(''); }, waitMs);
    answering.set(id, (word) => { clearTimeout(timer); answering.delete(id); resolve(word); });
    const msg = { type: 'codex-plus-answer', id, text };
    try {
      if (panel) postTo(panel, msg);
      else state.provider.postMessageToSidebar(msg);
    } catch (_) { /* the timer answers */ }
  });
  try {
    if (panel) state.provider.sendMessageToPanel(panel, { type: 'navigate-to-route', path, state: route });
    else state.provider.navigateToRoute(path, route);
  } catch (e) {
    if (timer) clearTimeout(timer);
    answering.delete(id);
    return { outcome: 'notReceived', reason: String((e && e.message) || e).slice(0, 200) };
  }
  if (panel) { try { panel.reveal(undefined, false); } catch (_) { /* typed, just not brought forward */ } }
  if (!seen) return { outcome: 'uncertain' };
  return ANSWER_OUTCOMES[await seen] || { outcome: 'uncertain' };
}

/*
 * Text for the message box of a conversation shown here, in a tab or in the sidebar, not to be sent (Agent Plus's
 * pen on a plan row, or a message from another conversation held for the user): a tab showing it comes forward, without
 * the focus when `quiet`, or else the sidebar is opened unless `quiet`. The page script adds the text at the end of
 * the box (src/page/codex-plus-page.js takePrefill), which it reports on. A page with no such script cannot take it, and
 * one that does not answer in time leaves the outcome uncertain. Until the page answers or the wait runs out, the
 * message is posted again every PREFILL_AGAIN_MS, since a tab opened for it may not be listening yet; the page takes
 * each id once.
 */
const PREFILL_WAIT_MS = 8000;
const PREFILL_AGAIN_MS = 1000;
const prefilling = new Map();
const PREFILL_OUTCOMES = {
  drafted: { outcome: 'drafted' },
  noComposer: { outcome: 'notReceived', reason: 'Codex\'s page shows no message box for it' },
  changed: { outcome: 'uncertain' },
};
async function prefill(thread, text, { waitMs = PREFILL_WAIT_MS, againMs = PREFILL_AGAIN_MS, quiet = false } = {}) {
  const panel = panelsOf(thread)[0];
  const inSidebar = !panel && !!thread && sidebarShowing() === thread;
  if (!canType() || (!panel && !inSidebar)) {
    return { outcome: 'notReceived', reason: 'neither a Codex tab nor Codex\'s sidebar in this window shows the conversation' };
  }
  const page = pagePatchState();
  if (page && page !== 'patched') return { outcome: 'notReceived', reason: 'Codex\'s page here was built without Codex Plus\'s script; reload the window' };
  try {
    if (quiet) { if (panel) panel.reveal(undefined, true); } else if (panel) panel.reveal(undefined, false);
    else await deps.vscode.commands.executeCommand('chatgpt.openSidebar');
  } catch (_) { /* the text still goes to the page, only not brought forward */ }
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const msg = { type: 'codex-plus-prefill', id, text };
  const send = () => {
    try {
      if (panel) postTo(panel, msg);
      else state.provider.postMessageToSidebar(msg);
    } catch (_) { /* the timer answers */ }
  };
  const word = await new Promise((resolve) => {
    const again = setInterval(send, againMs);
    const timer = setTimeout(() => { clearInterval(again); prefilling.delete(id); resolve(''); }, waitMs);
    prefilling.set(id, (w) => { clearTimeout(timer); clearInterval(again); prefilling.delete(id); resolve(w); });
    send();
  });
  return PREFILL_OUTCOMES[word] || { outcome: 'uncertain' };
}

async function openSidebarRoute(route) {
  const p = state.provider;
  if (!state.active || !p || typeof p.navigateToRoute !== 'function') return false;
  try {
    p.navigateToRoute(route);
    await deps.vscode.commands.executeCommand('chatgpt.openSidebar');
    return true;
  } catch (_) { return false; }
}
async function openInSidebar(thread) {
  sidebarAsked = { thread, at: Date.now() };
  const opened = await openSidebarRoute(`/local/${thread}`);
  if (!opened && sidebarAsked && sidebarAsked.thread === thread) sidebarAsked = null;
  return opened;
}

/*
 * The question the page in front can be asked, answered once (src/page/codex-plus-page.js): how much of Codex's tree
 * the page script found and how much of its own it drew, as counts and flags. This is what makes the parts drawn in the
 * page checkable without a person looking at them.
 *
 * One question at a time per kind, identified by a nonce so a late answer to an abandoned question is dropped, and the
 * one timer involved is the timeout, cleared as soon as either side finishes.
 */
const ASK_MS = 5000;
const pending = new Map();

/* A panel on a conversation's route or on the route of one not started yet, as against Codex's diff, plan and settings
   panels. */
const CONVERSATION_ROUTE = /^\/(local\/|extension\/panel\/new(?:[/?#]|$))/;
const isConversationPanel = (rec) => !!rec.thread || CONVERSATION_ROUTE.test(rec.route);

/*
 * The conversation panel the user is looking at: the one reporting itself active, or else the one opened on the
 * conversation the active tab names, which is how a tab whose webview is not focused is still found.
 */
function activePanel() {
  for (const [panel, rec] of registry) {
    if (!isConversationPanel(rec)) continue;
    try { if (panel.active) return panel; } catch (_) { /* disposed */ }
  }
  const thread = deps ? activeThread(deps.vscode) : '';
  if (!thread) return null;
  for (const [panel, rec] of registry) if (rec.opened === thread) return panel;
  return panelsOf(thread)[0] || null;
}

/* A page runs the script as it was when the page was built, so a page carrying an older one answers nothing at all.
   Said here rather than left to the timeout, since this is what a page looks like right after the script changed. */
function pagePatchState() {
  const dir = deps ? codexPath(deps.vscode) : '';
  const page = targets.find((t) => t.name === 'Codex page');
  return dir && page ? page.status(dir) : '';
}

/*
 * Ask the page in front one question. `kind` is both the reply's kind and the request's type (codex-plus-<kind>);
 * `field` is the key the page puts its answer under, and the three sentences are what the user reads.
 *
 * The refusals before anything is sent are what a user meets most often, so each names the command that fixes it: a
 * page that cannot answer looks exactly like a page that is slow to answer.
 */
async function askPage(kind, { field, doing, noun, busy, failed, timeoutMs = ASK_MS }) {
  if (!state.active) {
    return { error: 'the patch to Codex is not in effect, so its page cannot be asked. Run "Codex Plus: Turn On" '
      + 'and reload the window.' };
  }
  const pageState = pagePatchState();
  if (pageState && pageState !== 'patched') {
    return { error: `Codex's page carries ${pageState === 'outdated' ? 'an older version of' : 'none of'} this extension's `
      + `page script, so it does not know how to ${doing}. Run "Codex Plus: Turn On" and reload the window.` };
  }
  const panel = activePanel();
  if (!panel) return { error: `bring a Codex conversation tab to the front first: the ${noun} is of the page in front.` };
  if (pending.has(kind)) return { error: busy };
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const reply = new Promise((resolve) => { pending.set(kind, { id, field, failed, resolve }); });
  const settle = (r) => {
    const p = pending.get(kind);
    if (p && p.id === id) { pending.delete(kind); p.resolve(r); }
  };
  const timer = setTimeout(() => settle({ error: 'Codex\'s page did not answer. It runs the script as it was when the '
    + 'page was built, so reload the window after a patch and try again.' }), timeoutMs);
  postTo(panel, { type: `codex-plus-${kind}`, id });
  const r = await reply;
  clearTimeout(timer);
  return r;
}

/** { report } or { error }: what the page in front makes of the conversation it is showing. The error is a sentence for
    the user, saying what to do about it. */
const selfCheckPage = (opts = {}) => askPage('selfcheck', { field: 'report', doing: 'answer a self-check',
  noun: 'self-check', busy: 'a self-check is already running', failed: 'finish its self-check', ...opts });

/*
 * The self-check as lines for a person to read and to paste back. The same lines go into Show Status and into the
 * command that offers to copy them, so the two can never drift apart.
 *
 * An answer that did not arrive is one line and not a throw: much the commonest reason for one is a window where Codex
 * is not patched at all, which is a state to report rather than a fault. Each count is labelled with what it counts,
 * because a bare number here would have to be looked up in the source to be read at all.
 */
const count = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;
const onOff = (on) => (on ? 'on' : 'off');
const yesNo = (yes) => (yes ? 'yes' : 'no');

function selfCheckLines(answer) {
  if (!answer || answer.error) return [`Page self-check: ${(answer && answer.error) || 'the page sent no answer'}`];
  const r = answer.report || {};
  const s = r.settings || {}, c = r.codex || {}, t = r.times || {}, nav = r.navigation || {};
  const col = r.colour || {}, ap = r.approval || {}, fig = r.figures || {}, pg = r.page || {};
  const sc = c.scroller || {}, w = ap.watching || {};
  const lines = [
    `Page self-check: page script ${(r.script || {}).version || 'of an unknown version'}, report format ${r.format || '?'}`,
    `  Settings it has: times ${onOff(s.timestamps)}, navigation ${onOff(s.navigation)}, `
      + `colour ${s.userColor ? 'set' : 'unset'}, edge ${onOff(s.userEdge)}`,
    `  Codex's own tree: scroller ${sc.found ? 'found' : 'NOT FOUND'} (${sc.selector || '?'}), `
      + `${count(c.turns || 0, 'turn')}, ${count(c.userAnchors || 0, 'message of yours', 'messages of yours')}, `
      + `${count(c.assistantBlocks || 0, 'reply block')}, ${count(c.sentTimeElements || 0, 'sent-time element')}, `
      + `${count(c.bubbles || 0, 'bubble')}, ${count(c.dayDividers || 0, 'day divider')}`,
  ];
  /* entries() returning nothing at all is the one failure that stops every part below it, so it is said in its own
     line rather than as a zero among the counts. */
  lines.push(c.entries
    ? `  Read as a conversation: ${count(c.entries.user || 0, 'message of yours', 'messages of yours')} and `
      + `${count(c.entries.assistant || 0, 'reply', 'replies')}`
    : '  Read as a conversation: NO - the scroller was not found, so nothing below was drawn');
  lines.push(`  Times drawn: ${t.assistant || 0} on replies, ${t.user || 0} on messages of yours`);
  lines.push(`    your side came from: ${t.userSource || 'none'} `
    + `(${t.userFromClock || 0} from the clock Codex rendered, ${t.userFromRollout || 0} from the rollout, `
    + `${t.userUnstamped || 0} left unstamped)`);
  /* With no times at all there is nothing for "lined up" to be about, so that clause is left off rather than reading
     as a disagreement between the page and the rollout. */
  lines.push(t.hostTimes
    ? `    the host sent ${count(t.hostTimes, 'time')}, which `
      + `${t.hostTimesLinedUp ? 'lined up with the page' : 'did not line up with the page and went unused'}`
    : '    the host has sent no times for this conversation');
  lines.push(`    forms of a sent time it could not read: ${t.unreadableForms || 0}`);
  lines.push(`  Navigation: ${count(nav.railButtons || 0, 'rail button')}, ${count(nav.rows || 0, 'row')}, `
    + `${count(nav.compactions || 0, 'compaction point')} drawn of ${nav.compactionsFromHost || 0} in the rollout, `
    + `list ${nav.listOpen ? 'open' : 'shut'}, scrolls ${(nav.scrolls || {}).selector || '?'}`);
  lines.push(`  Your messages marked: ${col.inked || 0} coloured, ${col.edged || 0} given a bar; `
    + `colour accepted: ${yesNo(col.colourAccepted)}; stylesheet in place: ${yesNo(col.styleSheet)}`);
  lines.push(`  Approval card: ${ap.onScreen ? 'ON SCREEN' : 'not on screen'} `
    + `(what the host was last told: ${ap.told === null || ap.told === undefined ? 'nothing yet' : String(ap.told)})`);
  lines.push(`    watcher on ${w.selector || '(nothing)'}, activity root found: ${yesNo(w.activityRootFound)}, `
    + `observing: ${yesNo(w.observing)}`);
  lines.push(`    card selector: ${ap.cardSelector || '?'}`);
  const rf = r.replyFigures || {};
  lines.push(`  Line under each reply: ${rf.setting === false ? 'turned off' : `drawn on ${count(rf.drawn || 0, 'reply', 'replies')}`}; `
    + `${rf.matched || 0} of the ${count(rf.turnsKeyed || 0, 'turn')} with an id on the page matched the host's, which sent ${rf.fromHost || 0}`);
  const bt = r.buttons || {};
  lines.push(`  Message box controls: ${bt.setting === false ? 'turned off'
    : !bt.composerFound ? (bt.withheld ? 'none, as Codex shows this conversation read-only, with no message box' : 'no message box found') : !bt.drawn ? 'none drawn'
    : `${bt.inToolbar ? 'in Codex\'s toolbar row' : bt.inBoxLine ? 'in a line of their own inside the message box' : 'in the row below the message box'}; information button ${yesNo(bt.info)}, chime button ${yesNo(bt.chime)}`}`);
  const cx = r.context || {};
  lines.push(`  Codex's context meter: ${cx.meterFound ? `found, ${cx.percentUsed}% used${cx.codexMeterHidden ? ', hidden while this extension\'s is drawn' : ''}`
    : 'not found (Codex shows it only with its own setting on)'}; this extension's: ${cx.ours ? `drawn, ${cx.oursPercent}% used` : 'not drawn'}`
    + `; outlined at ${cx.outlineAt || 80}% or more: ${cx.outlineSetting === false ? 'turned off' : yesNo(cx.outlined)}`);
  lines.push(`  Figures strip: ${fig.present ? 'in the page' : 'not in the page'}, `
    + `${fig.showing ? 'showing' : 'hidden'}, ${fig.hasText ? 'with text' : 'with no text'}, `
    + `${fig.toolRunning ? 'a tool call running' : 'no tool call running'}`);
  lines.push(`  Its own elements in the page: ${(r.marks || {}).total || 0}`);
  /* Said last because it changes how the two watchers above are to be read: on a hidden page the marks watcher is
     meant to be gone and the card's is meant to have stayed. */
  lines.push(`  Page hidden when asked: ${yesNo(pg.hidden)}; marks watcher observing: ${yesNo(pg.marksObserving)}`);
  return lines;
}

/* The view message Codex's pages are sent, made from the settings `s`. The page script has the same defaults built
   in, for the time before this message reaches it. */
function viewOf(s = {}) {
  const view = { type: 'codex-plus-view' };
  for (const row of settingsTable.VIEW) view[row.page] = settingsTable.toPage(row, s[row.name]);
  view.displayLanguage = typeof s.displayLanguage === 'string' ? s.displayLanguage.slice(0, 20) : '';
  view.hostHears = hearsPages();
  if (!view.hostHears) Object.assign(view, { infoButton: false, chimeButton: false });
  return view;
}

/*
 * The context meter's share is the newest token count in the conversation's rollout (the last model call's input
 * against the window Codex reports), the same figure the session information and the line beside each reply use. The
 * message also carries the tokens the conversation has used in total, the model and effort, where the window came from,
 * and the compaction line, as the work plan plugin computes it
 * (codex-plugin/agent-work-plan/hooks/refresh-work-plan.py compaction_line): Codex compacts once a call would pass 90%
 * of the model's full window, and the window it reports is 95% of that, so the line is at 0.9 / 0.95 of the reported
 * window, or at model_auto_compact_token_limit if that is lower.
 */
const COMPACT_SHARE = 0.9 / 0.95;
function usageOf(c, limit = 0, from = null) {
  const ctx = c && c.context;
  if (!ctx || !(+ctx.window > 0) || !(+ctx.used >= 0)) return NO_USAGE;
  const own = Math.floor(ctx.window * COMPACT_SHARE);
  const set = Number.isInteger(limit) && limit > 0 && limit < own;
  const t = c.tokens;
  return { type: 'codex-plus-usage', usage: { used: +ctx.used, window: +ctx.window, line: set ? limit : own, lineFrom: set ? 'config' : 'default',
    model: String(c.model || ''), effort: String(c.effort || ''), windowFrom: from && typeof from === 'object' ? from : null,
    total: t ? { input: +t.input || 0, cached: +t.cached || 0, output: +t.output || 0, reasoning: +t.reasoning || 0, total: +t.total || 0 } : null } };
}
function windowFromOf(c) {
  if (!c || !c.context || !deps || typeof deps.contextWindowFrom !== 'function') return null;
  try { return deps.contextWindowFrom(c) || null; } catch (_) { return null; }
}

/*
 * The turns running in this window according to the app-server's turn/started and turn/completed notifications, with
 * the time each notification arrived. A compaction requested from the meter is entered as running before its turn
 * starts (`heard` false), so a second click is refused, but it does not show as working until turn/started arrives. A
 * window reloaded mid-turn missed the start, so turnRunning also asks the rollout. A start with no matching
 * turn/completed, as when the app-server restarted mid-turn, stops counting after TURN_HEARD_MS.
 */
const TURNS_KEPT = 200;
const TURN_HEARD_MS = 10 * 60 * 1000;
const turnsRunning = new Map();
const turnsEnded = new Map();
const keepNewest = (map) => { while (map.size > TURNS_KEPT) map.delete(map.keys().next().value); };
/* Turn id -> the conversation it is a turn of, from this window's turn/started notifications. */
const turnThreads = new Map();
/* Conversation -> when this window first heard a turn of it start. */
const firstTurns = new Map();
/*
 * Who sent each message that went into a conversation's running turn, from the app-server's userMessage items
 * (src/sent-by.js), and whether the turn that ended last was the user's. The rollout says the same only once Codex has
 * written the turn's end and the source has read it, which can be later than Agent Plus's stable period for a reply.
 * `byUser` is null for a turn whose start this window did not hear.
 */
const turnSent = new Map();
const turnsEndedBy = new Map();

/*
 * A page shows the conversation its newest turn belongs to, which is what a panel opened on the new-conversation route
 * shows once one starts there. In 26.1117 the thread start that names that conversation is made by Codex's host for
 * the page rather than by the page, so no page request names it; the turn id the page shows does, and the
 * app-server named that turn's conversation when the turn started. The conversation is taken as a thread the page
 * started, so, like those, it waits until Codex lists it.
 */
function placeShownTurn(rec) {
  const thread = rec.turn ? turnThreads.get(rec.turn) : '';
  if (!thread || rec.started[rec.started.length - 1] === thread || (thread === rec.thread && !rec.started.length)) return false;
  rec.started = rec.started.filter((id) => id !== thread).concat(thread).slice(-PAGE_KEEP);
  return true;
}
/* The conversation a turn notification is about, or '' for any other message. */
function noteTurn(msg) {
  const method = msg && msg.method, thread = String(((msg && msg.params) || {}).threadId || '');
  if (!thread || (method !== 'turn/started' && method !== 'turn/completed')) return '';
  if (method === 'turn/completed') {
    const ended = String((msg.params.turn && msg.params.turn.id) || ''), sent = turnSent.get(thread);
    turnsRunning.delete(thread);
    turnsEnded.delete(thread);
    turnsEnded.set(thread, Date.now());
    keepNewest(turnsEnded);
    turnSent.delete(thread);
    turnsEndedBy.delete(thread);
    turnsEndedBy.set(thread, { turn: ended, byUser: ended && sent && sent.turn === ended ? byUserOf(sent.kinds) : null });
    keepNewest(turnsEndedBy);
  } else {
    if (!turnsRunning.has(thread) && !turnsEnded.has(thread)) {
      firstTurns.set(thread, Date.now());
      keepNewest(firstTurns);
    }
    const turn = msg.params.turn && msg.params.turn.id;
    turnsRunning.set(thread, { at: Date.now(), heard: true, turn: typeof turn === 'string' ? turn : '' });
    keepNewest(turnsRunning);
    if (typeof turn === 'string' && turn && !(turnSent.get(thread) && turnSent.get(thread).turn === turn)) {
      turnSent.delete(thread);
      turnSent.set(thread, { turn, items: new Set(), kinds: [] });
      keepNewest(turnSent);
    }
    for (const rec of registry.values()) followed(rec, thread);
    if (typeof turn === 'string' && turn) {
      turnThreads.set(turn, thread);
      keepNewest(turnThreads);
      let placed = false;
      for (const rec of registry.values()) if (rec.turn === turn && placeShownTurn(rec)) placed = true;
      if (placed) refreshPanels().catch(() => { /* the next poll settles it */ });
    }
  }
  return thread;
}
/* Records who sent a message of a running turn, from its userMessage item. Codex sends the item when it starts and
   again when it completes. The item names its turn, so whether it arrives before or after that turn's turn/started
   does not matter. */
function noteMessage(msg) {
  const method = msg && msg.method, p = (msg && msg.params) || {}, item = p.item || {};
  if ((method !== 'item/started' && method !== 'item/completed') || item.type !== 'userMessage') return false;
  const thread = String(p.threadId || ''), turn = String(p.turnId || '');
  if (!thread || !turn) return true;
  let rec = turnSent.get(thread);
  if (!rec || rec.turn !== turn) {
    turnSent.delete(thread);
    rec = { turn, items: new Set(), kinds: [] };
    turnSent.set(thread, rec);
    keepNewest(turnSent);
  }
  const id = String(item.id || '');
  if (id && rec.items.has(id)) return true;
  if (id) rec.items.add(id);
  const text = (Array.isArray(item.content) ? item.content : []).map((c) => (c && c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('');
  const kind = sentBy(item.clientId, text);
  if (kind) rec.kinds.push(kind);
  return true;
}
/*
 * A page this extension loaded again (src/broken-pages.js) starts on the route its tab's URI names: a new conversation
 * page for a New tab, or the conversation the URI names. When the page that broke showed, or had just begun, another
 * conversation, the new page is sent there once Codex's code in it is running: the page script reports that when Codex
 * has drawn its message box ('boxShown'), and a first request of Codex's own to the host shows it too. A navigation
 * sent earlier, with the page script's own first message, is lost. A conversation the page began counts only once one
 * of its turns has started, so a thread Codex made ahead of any message (prewarm) is not followed; one with no answer
 * to its start yet, or no turn yet, is followed once it has both. A conversation the new page starts itself ends this.
 */
const turnBegun = (thread) => turnsRunning.has(thread) || turnsEnded.has(thread);
function followAfterReload(rec) {
  const to = [...rec.started].reverse().find(turnBegun) || rec.thread || '';
  const own = to && to === namedBy(rec.uri) ? to : '';
  rec.follow = { starts: new Set(rec.starts), threads: new Set(rec.started), up: false, to: own ? '' : to, own };
  if (!to && isNewPanel(rec)) Object.assign(rec.follow, { broke: Date.now(), turn: rec.turn });
  if (deps && deps.log) {
    const where = rec.follow.to ? `is to go to conversation ${rec.follow.to} once it is up`
      : own ? `opens conversation ${own} by itself, which the tab's URI names` : 'has no conversation to go to yet';
    deps.log(`the page loaded again in a tab ${where}; `
      + `${rec.follow.starts.size} start(s) the broken page sent had no answer yet, and ${rec.follow.threads.size} conversation(s) it began are known`);
  }
}
function followed(rec, thread) {
  if (!rec.follow || !thread || !rec.follow.threads.has(thread) || !turnBegun(thread)) return;
  rec.follow.to = thread !== namedBy(rec.uri) ? thread : '';
  goFollowed(rec);
}
/*
 * A New tab's page that broke as its first message went out, before it showed that message's turn, began a conversation
 * this extension cannot tie to it: Codex's host started that conversation for the page, and the page never said which
 * turn it shows. The page loaded again goes to the one conversation that Codex lists, that no page shows, and whose
 * first turn this window heard start between BEGUN_MS before the reload and BEGUN_AFTER_MS after it. On a slow machine
 * Codex's host starts that first turn only after the page is loaded again. Codex generates a new conversation's name in
 * a separate thread, which is not listed. The sidebar's conversation counts as shown unless the sidebar only just moved
 * to it, which is also what a New tab's page retaining its new conversation looks like. With none or several, once the
 * page shows a turn or a conversation of its own, or after BEGUN_WAIT_MS, the page stays where it is.
 */
const BEGUN_MS = 15000;
const BEGUN_AFTER_MS = 10000;
const BEGUN_WAIT_MS = 60000;
function begunBeforeBreak(rec, now) {
  const f = rec.follow, at = f.broke;
  if (f.to || f.own || rec.thread || rec.turn !== f.turn || Date.now() - at > BEGUN_WAIT_MS) { delete f.broke; return; }
  const shown = new Set();
  for (const r of registry.values()) { if (r.thread) shown.add(r.thread); for (const id of r.started) shown.add(id); }
  const ids = [...firstTurns].filter(([id, t]) => t - at <= BEGUN_AFTER_MS && at - t <= BEGUN_MS && now.has(id) && !shown.has(id) && (sidebar !== id || sidebarBefore.has(id)))
    .map(([id]) => id);
  if (!ids.length) return;
  delete f.broke;
  if (ids.length > 1) return;
  f.to = ids[0];
  if (deps && deps.log) deps.log(`the page loaded again in a tab is to go to conversation ${f.to}, which began in this window just before the page broke and no page shows`);
  goFollowed(rec);
}
function goFollowed(rec) {
  const f = rec.follow;
  if (!f || !f.up || !f.to) return;
  rec.follow = null;
  /* A restored tab the user has since sent to another conversation stays there. */
  if (f.restored && rec.thread !== f.to) return;
  const p = state.provider;
  const panel = [...registry].find(([, r]) => r === rec);
  if (!panel || !p || typeof p.sendMessageToPanel !== 'function') return;
  try { p.sendMessageToPanel(panel[0], { type: 'navigate-to-route', path: `/local/${f.to}` }); } catch (_) { return; }
  if (deps && deps.log) {
    deps.log(f.restored ? `Codex's code in the restored page of a tab has started, so the page was sent to conversation ${f.to}, which the tab showed before the reload`
      : `sent the page loaded again in a tab to conversation ${f.to}, which the page before it showed`);
  }
}
/** What this window's app-server last said of a conversation's turns, for the source to set against its rollout. */
function turnHeard(thread) {
  const r = turnsRunning.get(thread);
  const started = r && r.heard ? r.at : 0;
  const by = turnsEndedBy.get(thread);
  return { running: !!started && Date.now() - started < TURN_HEARD_MS, startedMs: started, endedMs: turnsEnded.get(thread) || 0,
    endedTurn: (by && by.turn) || '', byUser: by && typeof by.byUser === 'boolean' ? by.byUser : null };
}
async function turnRunning(thread) {
  if (approvals.of(thread).decide > 0) return true;
  const heard = turnsRunning.get(thread);
  if (heard && Date.now() - heard.at < TURN_HEARD_MS) return true;
  if (!deps || !deps.source || typeof deps.source.listConversations !== 'function') return false;
  let list = [];
  try { list = await deps.source.listConversations(); } catch (_) { return false; }
  const c = list.find((x) => x.sessionId === thread);
  return !!(c && c.working);
}

/*
 * Sends a request to this window's app-server over Codex's own connection. It goes under a provider name registered
 * for this extension (registerProvider), so the answer comes back here. Codex's pages learn what changed from the
 * notifications that follow, as for a change made by any client. Resolves to { outcome }: 'done' with the result,
 * 'failed' with the reason, 'sent' if no answer came within `waitMs`, or 'unavailable' if the connection has not been
 * handed over yet (the patch is not in effect).
 */
const HOST_PROVIDER = 'CodexPlus';
const HOST_WAIT_MS = 6000;
let hostLink = null, hostSeq = 0;
const hostAsking = new Map();
function hostChannel(conn) {
  if (hostLink && hostLink.conn === conn) return hostLink;
  for (let i = 0; i < 4; i++) {
    const name = i ? `${HOST_PROVIDER}${i}` : HOST_PROVIDER;
    try {
      const sub = conn.registerProvider(name, { onResult: (r) => { const done = hostAsking.get(String(r && r.id)); if (done) done(r); } });
      hostLink = { conn, name, sub };
      return hostLink;
    } catch (_) { /* the name is taken, by an earlier copy of this extension in the same host */ }
  }
  return null;
}
function hostRequest(method, params, { waitMs = HOST_WAIT_MS } = {}) {
  const conn = state.provider && state.provider.codexMcpConnection;
  if (!conn || typeof conn.registerProvider !== 'function' || typeof conn.sendRequest !== 'function') {
    return Promise.resolve({ outcome: 'unavailable', reason: 'this Codex does not hand over its app-server connection' });
  }
  const link = hostChannel(conn);
  if (!link) return Promise.resolve({ outcome: 'unavailable', reason: 'no channel on Codex\'s app-server connection was free' });
  const id = `c${++hostSeq}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => { hostAsking.delete(id); resolve({ outcome: 'sent' }); }, waitMs);
    hostAsking.set(id, (r) => {
      clearTimeout(timer);
      hostAsking.delete(id);
      resolve(r && r.error ? { outcome: 'failed', reason: String(r.error.message || 'the app-server refused').slice(0, 200) }
        : { outcome: 'done', result: r && r.result });
    });
    try { conn.sendRequest(link.name, id, method, params); } catch (e) {
      clearTimeout(timer);
      hostAsking.delete(id);
      resolve({ outcome: 'failed', reason: String((e && e.message) || e).slice(0, 200) });
    }
  });
}

/*
 * Compacts one conversation with the same request Codex's own /compact sends, thread/compact/start. The app-server
 * answers at once and then runs the compaction as a turn, which every page showing the conversation draws. This leaves
 * the message box alone, unlike typing /compact, which Codex offers only when the box is empty.
 */
function compactThread(thread, opts) {
  return hostRequest('thread/compact/start', { threadId: thread }, opts).then((r) => (r.outcome === 'done' ? { outcome: 'started' } : r));
}

/*
 * Commands still running in this window's Codex, by item id: a command the model started through Codex's unified exec
 * (item source unifiedExecStartup) is started with item/started and ended with item/completed, and Codex sends the end
 * from a watcher of its own when the process exits or is stopped, whether or not the model asks after it again
 * (core/src/unified_exec/async_watcher.rs, spawn_exit_watcher). A window reloaded while one runs learns of it only from
 * its end.
 */
const COMMANDS_KEPT = 100;
const commands = new Map();
/* The ids of the commands this window's app-server has reported ending, or starting as one kept in `commands`, the most
   recent HEARD_KEPT. A command it started under another source is not kept there, so only its end counts. */
const HEARD_KEPT = 1000;
const heard = new Set();
const hear = (id) => { heard.delete(id); heard.add(id); while (heard.size > HEARD_KEPT) heard.delete(heard.values().next().value); };
function noteCommand(msg) {
  const method = msg && msg.method, p = (msg && msg.params) || {}, item = p.item || {};
  if ((method !== 'item/started' && method !== 'item/completed') || item.type !== 'commandExecution' || !item.id) return false;
  if (method === 'item/completed') {
    /* The end of one started under another source counts too: until now the rollout's open call kept it working. */
    const fresh = !heard.has(String(item.id));
    hear(item.id);
    return commands.delete(item.id) || fresh;
  }
  if (item.source !== 'unifiedExecStartup') return false;
  hear(item.id);
  commands.set(item.id, { thread: String(p.threadId || ''), command: String(item.command || ''), cwd: String(item.cwd || ''),
    startedMs: Number.isFinite(+p.startedAtMs) && +p.startedAtMs > 0 ? +p.startedAtMs : Date.now() });
  while (commands.size > COMMANDS_KEPT) commands.delete(commands.keys().next().value);
  return true;
}
/** The commands still running, oldest first, for one conversation or for all of this window's. */
function runningCommands(thread) {
  return [...commands.values()].filter((c) => !thread || c.thread === thread).sort((a, b) => a.startedMs - b.startedMs);
}
/** Whether this window's app-server has reported on the command whose item id (the rollout's call_id) is `id`. */
const heardCommand = (id) => heard.has(String(id || ''));

/*
 * The strip's figures: only what is said nowhere else. A turn's duration is Codex's own "Worked for", and the context,
 * model and effort are on the line beside each reply's time, so the strip has the tool call running now, with when it
 * began, and the commands still running. The call's id goes with it: a page that shows that call's own row leaves it
 * to Codex (src/page/codex-plus-page.js codexShowsCall). The id is the rollout's call_id, which is taken to be the id
 * Codex's page puts on the call's row.
 */
function figuresOf(c, commandsRunning = 0) {
  if (!c) return null;
  const parts = [];
  if (commandsRunning) parts.push(`${commandsRunning} command${commandsRunning === 1 ? '' : 's'} running`);
  const running = c.state === 'working' && c.lastTool && !c.lastTool.endedMs;
  return { type: 'codex-plus-figures', text: parts.join(' · '), tool: running ? c.lastTool.name : '', toolSince: running ? c.lastTool.startedMs : 0,
    toolCall: running ? String(c.lastTool.callId || '') : '' };
}

/*
 * A panel stops showing a conversation: the page that said whether that conversation's card was up no longer shows it,
 * so what it said is dropped once no other panel here shows it. The requests of this window are left alone: they do
 * not depend on a tab being open.
 */
function leave(thread) {
  if (!thread || panelsOf(thread).length) return;
  approvals.forgetPage(thread);
  approvalsChanged();
}

/*
 * Each page's newest started thread that has reached Codex's list (`now`, by id) becomes what its panel shows, and the
 * older ones it supersedes are dropped. One not in the list yet waits, and so does every thread of a page that started
 * none: a page is matched to a conversation only by its own thread start or the turn it shows, except a New tab's page
 * that broke before it showed its first turn (begunBeforeBreak).
 */
function settle(now) {
  for (const [panel, rec] of registry) {
    for (let i = rec.started.length - 1; i >= 0; i--) {
      const id = rec.started[i];
      if (!now.has(id)) continue;
      rec.started = rec.started.slice(i + 1);
      if (id !== rec.thread) {
        const was = rec.thread;
        rec.thread = id;
        rec.titled = '';
        if (rec.temporary) temporaryBegun(rec, id);
        /* In 26.1117 the page of a New tab retains the conversation it started, which reads as the sidebar going to it
           (window broadcasts in src/host.js). */
        if (sidebar === id) sidebar = sidebarBefore.get(id) || '';
        leave(was);
        /* The page still holds the previous conversation's work plan line. */
        postTo(panel, { type: 'codex-plus-plan', text: '', cleared: true });
      }
      break;
    }
  }
  for (const rec of registry.values()) if (rec.follow && rec.follow.broke) begunBeforeBreak(rec, now);
  rememberShown();
}

/*
 * Redraw what the panels show after the conversations changed: tab dots, figures, a chime on a finished turn, and the
 * settings and message times that the page uses for its stamps, its list and its colours.
 *
 * This is also the one place those settings reach a page, so a change to one of them calls this rather than adding a
 * watcher of its own. It runs on a conversation change and when a panel appears, and reads nothing that drawing the
 * figures did not already read.
 */
/* A turn opened by a wake-up or a notice ends without the 'done' chime, as Agent Plus does not announce its reply
   either (lastTurnByUser, src/codex-source.js). */
function turnEndChime(c) { return c && c.asking ? 'question' : c && c.lastTurnByUser === false ? '' : 'done'; }

/* What a page's report of a chime says, by the state of its audio context. */
const CHIME_STATES = {
  running: 'the audio context is running',
  suspended: 'the audio context is suspended, so nothing was heard',
  interrupted: 'the audio context was interrupted, so nothing was heard',
  closed: 'the audio context is closed, so nothing was heard',
  unavailable: 'this page has no audio, so nothing was heard',
};

/*
 * From 26.1117 Codex's host stops showing a conversation once it is archived, and a tab or the sidebar on it goes to
 * Codex's home. Such a page is sent to Codex's read-only view of an archived conversation, the one its Archive page
 * opens. A tab restored at a reload needs nothing: it still shows the conversation with its message box.
 */
function showArchived(now, panels) {
  const p = state.provider;
  const to = (thread) => ({ path: `/local/${thread}`, state: { archivedConversationPreview: true } });
  const turned = (thread) => { const c = now.get(thread); return !!(c && c.archived) && wasArchived.get(thread) === false; };
  if (p) {
    for (const [thread, set] of panels) {
      if (!turned(thread)) continue;
      const { path, state: route } = to(thread);
      for (const panel of set) { try { p.sendMessageToPanel(panel, { type: 'navigate-to-route', path, state: route }); } catch (_) { /* the panel is gone */ } }
    }
    const side = sidebarShowing();
    if (side && !panels.has(side) && turned(side) && typeof p.navigateToRoute === 'function') {
      const { path, state: route } = to(side);
      try { p.navigateToRoute(path, route); } catch (_) { /* no sidebar */ }
    }
  }
  wasArchived.clear();
  for (const [id, c] of now) wasArchived.set(id, !!c.archived);
}

async function refreshPanels() {
  if (!deps || !state.active) return;
  /* Where the "conversation tabs" group is left out (src/host.js), a tab Codex has opened since is picked up here,
     from Codex's own map of its panels. When the group is in, its hook has already put every panel there in the
     registry. */
  if (state.provider) adoptEarlierPanels(state.provider);
  const { vscode, source, context } = deps;
  let list = [];
  try { list = await source.listConversations(); } catch (_) { return; }
  const now = new Map(list.map((c) => [c.sessionId, c]));
  titles.clear();
  for (const [id, c] of now) if (c && typeof c.title === 'string') titles.set(id, c.title);
  settle(now);
  titleTemporaryTabs();
  const panels = byThread();
  showArchived(now, panels);
  /* The net under the two signals that end a request. It is weighed against the rollout's own answer rather than
     against `state`, which `prompt` has already won by the time it gets here. */
  if (approvals.prune((t) => { const c = now.get(t); return !!(c && c.working); }).length) approvalsChanged();
  const side = sidebarShowing();
  /* A chime plays in this window's pages that show the conversation: its tabs, or, if there are none, Codex's sidebar
     while it shows the conversation. Only a page can make the sound. */
  const ring = (thread, kind) => {
    const msg = { type: 'codex-plus-chime', kind };
    const set = panels.get(thread) || [];
    for (const panel of set) postTo(panel, msg);
    if (!set.length && side && side === thread) postToSidebar(msg);
  };
  /* A chime for a conversation that now owes the user an answer, whether a tab here shows it or not. */
  if (deps.settings().chime) {
    for (const thread of approvals.threads()) {
      const n = approvals.of(thread).decide;
      const was = owed.get(thread) || { decide: 0, asking: 0 };
      if (n <= was.decide) continue;
      /* The question chime only when every new answer owed is the model asking something; a permission among them
         rings the permission chime. */
      ring(thread, approvals.asking(thread) - was.asking >= n - was.decide ? 'question' : 'approval');
    }
  }
  owed.clear();
  for (const thread of approvals.threads()) owed.set(thread, { decide: approvals.of(thread).decide, asking: approvals.asking(thread) });
  const view = viewOf(deps.settings());
  const figuresOn = !!deps.settings().figures;
  const meterOn = deps.settings().enabled !== false && deps.settings().contextMeter !== false;
  let limit = 0;
  if (meterOn && typeof deps.compactLimit === 'function') { try { limit = deps.compactLimit() || 0; } catch (_) { limit = 0; } }
  /* The sidebar's page draws from the same settings; the times and figures of its conversation are worth reading only
     while it is showing. */
  postChangedToSidebar(view);
  const convos = convosNow();
  if (side) postConvosToSidebar(side, convos);
  if (side || sidebarPlanBarSent) postPlanBarToSidebar(side);
  if (!registry.size && !side) return;
  /* The settings reach a page whose conversation is not known yet as well: it draws from them as soon as one starts. */
  for (const [panel, rec] of registry) {
    if (!isConversationPanel(rec)) continue;
    if (!rec.thread) postChanged(panel, view);
    postConvos(panel, rec.thread, convos);
    postPlanBar(panel, rec.thread);
  }
  /* Only while the stamps, the list, the line under each reply or the links to other conversations are on, and only for
     the conversations a panel here shows: the stamps use the times, the list places the compaction points by them, the
     line is each turn's model, effort and context, keyed by turn id, and a link waits for the rollout to hold its reply. */
  const whens = new Map();
  if ((view.timestamps || view.navigation || view.replyFigures || convos.on) && typeof deps.userTimes === 'function') {
    for (const thread of new Set([...panels.keys(), ...(side ? [side] : [])])) {
      try {
        const r = await deps.userTimes(thread);
        if (r) whens.set(thread, { times: Array.isArray(r.times) ? r.times : null, compactions: Array.isArray(r.compactions) ? r.compactions : [],
          turns: r.turns && typeof r.turns === 'object' ? r.turns : {}, turnTimes: r.turnTimes && typeof r.turnTimes === 'object' ? r.turnTimes : {} });
      } catch (_) { /* the page falls back to what Codex itself rendered */ }
    }
  }
  const logo = source.logo;
  /* The dot on a tab's logo is one of the things the main switch covers, so with it off a tab gets Codex's own logo
     back rather than keeping whichever dot it had when the switch was thrown. */
  const dots = deps.settings().enabled !== false;
  const icons = logo && dots ? iconsFor({ light: logo.light.fsPath, dark: logo.dark.fsPath }, path.join(context.globalStorageUri.fsPath, 'tab-icons'),
    undefined, TAB_DOTS, TAB_DOT_SIZE) : null;
  const mark = envelope(vscode);
  for (const [thread, set] of panels) {
    const c = now.get(thread);
    const was = last.get(thread);
    const pair = c && icons && icons[c.activity];
    for (const panel of set) {
      try {
        panel.iconPath = pair ? { light: vscode.Uri.file(pair.light), dark: vscode.Uri.file(pair.dark) } : (logo || panel.iconPath);
      } catch (_) { /* disposed */ }
      /* The tab is titled by its conversation, kept in step as Codex names or renames it: Codex itself titles only a
         tab opened on an existing conversation, once, so one started in a tab stays "Codex". The crown goes after a
         supervisor's title, and the envelope for an unread reply after that. Cutting the title to TITLE_MAX first keeps
         the marks from being cut. */
      const bare = c && c.title && c.title !== '(untitled)' ? withoutTemporary(withoutEnvelope(c.title)).slice(0, TITLE_MAX) : '';
      const enveloped = bare ? withMarks(bare, { steward: dots && !!(c && c.steward), unseen: dots && !!(c && c.unseen), envelope: mark }) : '';
      const rec0 = registry.get(panel);
      const title = enveloped && (temporaryNow(thread) || (rec0 && rec0.temporary)) ? withTemporary(enveloped) : enveloped;
      if (title) {
        try { if (panel.title !== title) panel.title = title; } catch (_) { /* disposed */ }
        const rec = registry.get(panel);
        if (rec) rec.titled = title;
      }
      /* Against the rollout's own answer, not against `state`: a turn that stopped on an approval has not finished, and
         `state` reads `prompt` for it, which would otherwise ring the finished-turn chime. */
      if (deps.settings().chime && was && was.working && c && !c.working && turnEndChime(c)) postTo(panel, { type: 'codex-plus-chime', kind: turnEndChime(c) });
      postChanged(panel, (figuresOn && figuresOf(c, runningCommands(thread).length)) || NO_FIGURES);
      postChanged(panel, meterOn ? usageOf(c, limit, windowFromOf(c)) : NO_USAGE);
      postChanged(panel, view);
      if (whens.has(thread)) postChanged(panel, { type: 'codex-plus-user-times', ...whens.get(thread) });
      postMap(panel, thread);
    }
    if (c) last.set(thread, { state: c.state, working: !!c.working });
  }
  if (side) {
    const c = now.get(side), was = last.get(side);
    if (!panels.has(side)) {
      if (deps.settings().chime && was && was.working && c && !c.working && turnEndChime(c)) ring(side, turnEndChime(c));
      if (c) last.set(side, { state: c.state, working: !!c.working });
    }
    postChangedToSidebar((figuresOn && figuresOf(c, runningCommands(side).length)) || NO_FIGURES);
    postChangedToSidebar(meterOn ? usageOf(now.get(side), limit, windowFromOf(now.get(side))) : NO_USAGE);
    if (whens.has(side)) postChangedToSidebar({ type: 'codex-plus-user-times', ...whens.get(side) });
    postMapToSidebar(side);
  }
}

/*
 * Listeners called when a handed-over panel is disposed, with the conversation it showed and the one its tab's URI
 * named ('' when not known). A tab opened with a New button names nothing in its URI, so this is the only way to learn
 * what it held.
 */
const onClosed = new Set();
function onPanelClosed(fn) {
  onClosed.add(fn);
  return { dispose: () => onClosed.delete(fn) };
}
/* Told of every notification this window's app-server sends Codex: (method, params). */
const onNotify = new Set();
function onAppServerNotification(fn) {
  onNotify.add(fn);
  return { dispose: () => onNotify.delete(fn) };
}
/* Told of the app-server's account notifications (account/rateLimits/updated, account/updated): (method, params). */
const onAccount = new Set();
function onAccountNotification(fn) {
  onAccount.add(fn);
  return { dispose: () => onAccount.delete(fn) };
}

/*
 * Temporary conversations (src/temporary.js). expectTemporary(where) marks the next New tab Codex opens, or the
 * sidebar's next conversation, as temporary. A tab so marked shows the hourglass at once. When its page begins a
 * conversation, Agent Plus is asked to take it (deps.onTemporaryBegun), and from then on Agent Plus's answer
 * (deps.isTemporary) decides the hourglass.
 */
function expectTemporary(where) {
  const at = Date.now();
  if (where === 'sidebar') temporarySidebar = at;
  else temporaryTab = at;
  let listed = null;
  try { listed = deps && typeof deps.listedIds === 'function' ? deps.listedIds() : null; } catch (_) { listed = null; }
  if (listed instanceof Set) {
    listedWhenAsked.set(at, listed);
    while (listedWhenAsked.size > ASKED_KEPT) listedWhenAsked.delete(listedWhenAsked.keys().next().value);
  }
  if (deps && deps.log) deps.log(`a temporary conversation is asked for in ${where === 'sidebar' ? 'Codex\'s sidebar' : 'a New tab'}`);
}
const temporaryNow = (thread) => { try { return !!(thread && deps && deps.isTemporary && deps.isTemporary(thread)); } catch (_) { return false; } };
/*
 * Whether conversation `id` was begun before the request for a temporary conversation made at `asked`. Codex lists a
 * thread only once its first message has been sent, so the list taken at the request tells which threads had been
 * begun by then, to within one poll of the thread snapshot deps.listedIds reads. When Codex made the thread
 * (deps.createdAt, 0 for one it does not list yet) does not say so by itself: once text is in the message box of a new
 * conversation page, Codex makes a thread ahead of its first message, and gives it to the next new conversation begun
 * in the same folder, in whichever page, up to minutes later. The time Codex made it decides only in two cases: for a
 * thread made more than PREWARM_KEPT_MS before the request, and when no list from the request is kept, allowing
 * TEMPORARY_SLACK_MS for the times Codex keeps to the second.
 */
function begunBefore(id, asked) {
  let at = 0;
  try { at = deps && deps.createdAt ? Number(deps.createdAt(id)) || 0 : 0; } catch (_) { at = 0; }
  if (at > 0 && at < asked - PREWARM_KEPT_MS) return true;
  const listed = listedWhenAsked.get(asked);
  return listed ? listed.has(id) : at > 0 && at < asked - TEMPORARY_SLACK_MS;
}
const notHanded = (id) => { if (deps && deps.log) deps.log(`conversation ${id} was begun before the temporary conversation was asked for, so it is not handed to Agent Plus`); };
function handTemporary(id, asked) {
  if (!deps || !deps.onTemporaryBegun) return Promise.resolve(null);
  if (begunBefore(id, asked)) { notHanded(id); return Promise.resolve(null); }
  return Promise.resolve(deps.onTemporaryBegun(id)).catch(() => null);
}
function temporaryBegun(rec, id) {
  handTemporary(id, rec.temporary).then(() => { rec.temporary = 0; refreshPanels().catch(() => { /* the next poll draws it */ }); });
}
/* The hourglass on each New tab marked temporary whose conversation is not known yet. */
function titleTemporaryTabs() {
  for (const [panel, rec] of registry) {
    if (!rec.temporary || rec.thread) continue;
    try { const t = withTemporary(panel.title || 'Codex'); if (panel.title !== t) panel.title = t; } catch (_) { /* disposed */ }
  }
}
/* A new page for `webview`, built from the html it has, or from `opts.html` (src/broken-pages.js); `opts.file` is the
   module the page could not load. */
function loadAgain(webview, opts) {
  const rec = recordOfWebview(webview);
  if (!brokenPages) {
    brokenPages = require('./broken-pages').createBrokenPages({ log: (l) => { if (deps && deps.log) deps.log(l); },
      waitMs: deps && Number.isFinite(deps.reloadWaitMs) ? deps.reloadWaitMs : undefined });
  }
  const where = !rec ? 'in Codex\'s sidebar' : rec.thread ? `in the tab of conversation ${rec.thread}` : 'in a tab of a conversation not started yet';
  brokenPages.report({ webview, key: rec ? rec.uri || where : 'sidebar', where, ...opts })
    .then((r) => { if (r === 'loaded' && rec && [...registry.values()].includes(rec)) followAfterReload(rec); })
    .catch(() => {});
}

/*
 * Codex up to 26.1212 puts its "Codex could not start" in a page that has not reported itself ready within 30 seconds
 * of getting its html, and times a page only once. VS Code builds a tab's page only when the tab is shown, so a tab
 * restored behind another and not shown in time gets it, and so can a tab codexPlus.loadRestoredTabs showed late on a
 * slow machine. Such a page is given back the html Codex replaced, and starts whenever its tab is shown. A page of
 * Codex's sidebar has the same 30 seconds, and hearSidebar watches it the same way. From 26.1215 Codex only logs such a
 * page and says it is taking longer than expected, leaving the page as it is, so the watch has nothing to give back
 * there. VS Code's webview takes its html through an accessor on its class, so an accessor of the same name on the
 * webview itself sees Codex set that page, and the html before it, and passes every value on.
 */
const GAVE_UP = /<title>Codex could not start<\/title>/;
function watchGaveUp(panel) {
  let webview = null;
  try { webview = panel.webview; } catch (_) { return; }
  if (!webview || typeof webview !== 'object' || Object.prototype.hasOwnProperty.call(webview, 'html')) return;
  let d = null;
  for (let o = Object.getPrototypeOf(webview); o && !d; o = Object.getPrototypeOf(o)) d = Object.getOwnPropertyDescriptor(o, 'html') || null;
  if (!d || typeof d.get !== 'function' || typeof d.set !== 'function') return;
  try {
    Object.defineProperty(webview, 'html', {
      configurable: true,
      enumerable: d.enumerable,
      get() { return d.get.call(this); },
      set(value) {
        let before = '';
        try { before = String(d.get.call(this) || ''); } catch (_) { /* disposed, which the setter reports */ }
        d.set.call(this, value);
        if (GAVE_UP.test(String(value)) && before && !GAVE_UP.test(before)) loadAgain(webview, { html: before });
      },
    });
  } catch (_) { /* the webview stays as VS Code made it */ }
}

/* `thread` is the one the tab's URI names, null for any other panel; `route` is the route Codex opened it on. */
function adoptPanel(panel, thread, provider, route) {
  if (provider) state.provider = provider;
  if (!panel || registry.has(panel)) return;
  const id = thread ? String(thread) : '';
  const rec = { thread: id, opened: id, route: typeof route === 'string' ? route : '', starts: new Set(), started: [], titled: '', turn: '', uri: uriOfPanel(panel),
    at: Date.now(), spoke: false };
  if (temporaryTab && !id && isNewPanel(rec) && Date.now() - temporaryTab < TEMPORARY_WAIT_MS) { rec.temporary = temporaryTab; temporaryTab = 0; }
  registry.set(panel, rec);
  watchGaveUp(panel);
  restoreShown(panel, rec);
  state.active = true;
  state.reason = 'Codex handed over its panels';
  /* A page that is gone cannot say its card went with it (leave). */
  try {
    panel.onDidDispose(() => {
      const rec = registry.get(panel);
      if (!rec) return;
      registry.delete(panel);
      leave(rec.thread);
      for (const fn of [...onClosed]) { try { fn(rec.thread, rec.opened); } catch (_) { /* the others still hear it */ } }
    });
  } catch (_) { registry.delete(panel); return; }
  if (rec.temporary) titleTemporaryTabs();
  setTimeout(refreshPanels, 500);
  passAgainSoon();
}

/*
 * The panels Codex built before the hooks existed. A Codex tab restored at a reload activates Codex on its custom editor,
 * ahead of this extension's start-up event, so its call into adoptPanel found nothing to call. Codex's own map holds
 * them with the route each opened on; a conversation tab's names its conversation as its URI did, and a panel of the
 * other kind is handed over with none, as the live hook hands it over.
 */
function adoptEarlierPanels(provider) {
  let held = [];
  try { held = provider.editorPanels instanceof Map ? [...provider.editorPanels] : []; } catch (_) { return; }
  const plain = provider.constructor && provider.constructor.panelViewType;
  for (const [panel, entry] of held) {
    const route = entry && typeof entry.initialRoute === 'string' ? entry.initialRoute : '';
    let editor = false;
    try { editor = !!panel && (!plain || panel.viewType !== plain); } catch (_) { continue; }
    const m = editor ? /^\/(?:local|remote)\/([^/?#]+)/.exec(route) : null;
    adoptPanel(panel, m ? m[1] : null, provider, route);
  }
}

function installHooks() {
  globalThis.__codexPlusPanel = adoptPanel;
  /*
   * A page starting a thread, and the answer that names it. Only a panel's own page is followed: the sidebar's pages
   * are not in the registry, and a page's request is tied to its answer by the request id Codex itself routes the
   * answer back by. A thread the answer marks ephemeral is a side chat drawn beside the conversation, never the
   * conversation the tab shows.
   *
   * Every page's request, including the sidebar's, first goes to deps.adjustRequest, which may add to its params
   * (src/context-window.js). Codex then sends that same params object.
   */
  globalThis.__codexPlusPageRequest = (webview, request, kind) => {
    if (deps && typeof deps.adjustRequest === 'function') { try { deps.adjustRequest(request, kind); } catch (_) { /* sent as it was */ } }
    const rec = recordOfWebview(webview);
    if (!rec || !request || request.id === undefined || request.id === null) return;
    if (rec.follow) {
      if (kind !== 'prewarm' && request.method === 'thread/start') rec.follow = null;
      else { rec.follow.up = true; goFollowed(rec); }
    }
    if (kind !== 'prewarm' && request.method !== 'thread/start') return;
    rec.starts.add(String(request.id));
    while (rec.starts.size > PAGE_KEEP) rec.starts.delete(rec.starts.values().next().value);
  };
  /* deps.keepModelPick may empty these params before Codex's host sends them to config.toml (src/model-picks.js). */
  globalThis.__codexPlusModelDefault = (params) => {
    if (deps && typeof deps.keepModelPick === 'function') { try { deps.keepModelPick(params); } catch (_) { /* sent as it was */ } }
  };
  globalThis.__codexPlusPageResponse = (webview, response) => {
    const rec = recordOfWebview(webview);
    if (!rec || !response || !rec.starts.delete(String(response.id))) return;
    const t = response.result && response.result.thread;
    if (!t || typeof t.id !== 'string' || !t.id || t.ephemeral === true) return;
    rec.started = rec.started.filter((id) => id !== t.id).concat(t.id).slice(-PAGE_KEEP);
    if (rec.follow && rec.follow.starts.delete(String(response.id))) { rec.follow.threads.add(t.id); followed(rec, t.id); }
    refreshPanels().catch(() => { /* the next poll settles it */ });
  };
  globalThis.__codexPlusMessage = (webview, msg, provider) => {
    pageHeard = Date.now();
    if (provider) state.provider = provider;
    state.active = true;
    if (msg && msg.kind === 'tz' && typeof msg.timeZone === 'string' && deps && deps.onTimeZone) deps.onTimeZone(msg.timeZone);
    if (msg && msg.kind === 'tz') {
      const rec = recordOfWebview(webview);
      if (rec) {
        rec.spoke = true;
        mapSent.delete(webview);
        if (rec.thread) postMap({ webview }, rec.thread);
        convosSent.delete(webview);
        if (isConversationPanel(rec)) postConvos({ webview }, rec.thread);
        planBarSent.delete(webview);
        if (isConversationPanel(rec)) postPlanBar({ webview }, rec.thread, true);
        lastSent.delete(webview);
        /* At once rather than at the next pass that posts the settings: Codex's fold reads its line count when it draws
           a message (src/page-code.js), and the page may draw the conversation's messages before then. */
        if (isConversationPanel(rec) && deps && typeof deps.settings === 'function') postChanged({ webview }, viewOf(deps.settings()));
      } else {
        sidebarLastSent = new Map();
        if (deps && typeof deps.settings === 'function') postChangedToSidebar(viewOf(deps.settings()));
        sidebarMapSent = '';
        if (sidebar) postMapToSidebar(sidebar);
        sidebarConvosSent = '';
        if (sidebar) postConvosToSidebar(sidebar);
        sidebarPlanBarSent = '';
        if (sidebar) postPlanBarToSidebar(sidebar, true);
      }
    }
    if (msg && msg.kind === 'planBar' && ['open', 'answer', 'supervisor', 'conversation'].includes(msg.action)
      && deps && typeof deps.planBarAct === 'function') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      const extra = msg.action === 'supervisor' || msg.action === 'conversation'
        ? { sourceId: typeof msg.sourceId === 'string' ? msg.sourceId.slice(0, 64) : '',
          sessionId: typeof msg.sessionId === 'string' ? msg.sessionId.slice(0, 200) : '' }
        : msg.action === 'open' && typeof msg.row === 'string' ? { row: msg.row.slice(0, 60) } : undefined;
      if (thread) Promise.resolve().then(() => deps.planBarAct(thread, msg.action, extra))
        .catch((e) => { if (deps.log) deps.log(`plan bar ${msg.action}: ${(e && e.message) || e}`); });
    }
    /* The badge on a supervisor's message: the page sends the supervisor read from the message's first line, to get
       that supervisor's title or to open its conversation (src/supervisors.js), looked up among the supervisors of
       the conversation the page shows. */
    if (msg && msg.kind === 'supervisorAsk' && Array.isArray(msg.keys)) {
      const rec = recordOfWebview(webview);
      const keys = [...new Set(msg.keys.filter((x) => typeof x === 'string' && x.includes(':') && x.length <= 300))].slice(0, SUPERVISORS_ASKED);
      supervisorsAsked.delete(webview);
      supervisorsAsked.set(webview, { keys, rec, sent: '' });
      while (supervisorsAsked.size > SUPERVISOR_PAGES) supervisorsAsked.delete(supervisorsAsked.keys().next().value);
      answerSupervisors(webview);
    }
    if (msg && msg.kind === 'messageAsk' && Array.isArray(msg.keys)) {
      const rec = recordOfWebview(webview);
      const keys = [...new Set(msg.keys.filter((x) => typeof x === 'string' && x.includes(':') && x.length <= 300))].slice(0, SENDERS_ASKED);
      sendersAsked.delete(webview);
      sendersAsked.set(webview, { keys, rec, sent: '' });
      while (sendersAsked.size > SUPERVISOR_PAGES) sendersAsked.delete(sendersAsked.keys().next().value);
      answerSenders(webview);
    }
    if (msg && msg.kind === 'openSupervisor' && typeof msg.sourceId === 'string' && typeof msg.sessionId === 'string'
      && deps && typeof deps.openSupervisor === 'function') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      Promise.resolve().then(() => deps.openSupervisor(`${msg.sourceId.slice(0, 64)}:${msg.sessionId.slice(0, 200)}`, thread || ''))
        .catch((e) => { if (deps.log) deps.log(`opening a supervisor's conversation: ${(e && e.message) || e}`); });
    }
    /* A link in a reply to another conversation (src/convo-links.js): only the agent and the id come from the page. */
    if (msg && msg.kind === 'openConversation' && typeof msg.sourceId === 'string' && typeof msg.sessionId === 'string'
      && deps && typeof deps.openConversation === 'function') {
      Promise.resolve().then(() => deps.openConversation(msg.sourceId.slice(0, 200), msg.sessionId.slice(0, 200)))
        .catch((e) => { if (deps.log) deps.log(`opening a conversation a reply names: ${(e && e.message) || e}`); });
    }
    /* A button in the Agent map, for the conversation the page shows: the action is one of ACTIONS in
       src/agent-map.js. Open also carries the sub-agent's id; Stop carries a pid and, for a claude --bg session, a job id. */
    if (msg && msg.kind === 'agentMap' && require('./agent-map').ACTIONS.includes(msg.action) && deps && typeof deps.agentMapAct === 'function') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      const ask = msg.action === 'stop'
        ? { pid: Number.isSafeInteger(msg.pid) ? msg.pid : 0, job: typeof msg.job === 'string' ? msg.job.slice(0, 64) : '' } : undefined;
      if (thread) Promise.resolve().then(() => deps.agentMapAct(thread, msg.action, typeof msg.id === 'string' ? msg.id : '', ask))
        .catch((e) => { if (deps.log) deps.log(`agent map ${msg.action}: ${(e && e.message) || e}`); });
    }
    /* A sent time in a form the page's parser does not know. The page sends its shape and never its value, so this is
       the whole of what can be said about it - and it is what writing the next parser needs. */
    if (msg && msg.kind === 'stampShape' && deps && deps.log) {
      deps.log(`Codex's sent time is in a form this extension cannot read: ${+msg.len || 0} characters, the first a `
        + `${msg.first === 'digit' || msg.first === 'letter' ? msg.first : 'character that is neither'}`
        + `, ${msg.digits ? 'all digits' : 'not all digits'}. No time is shown on replies.`);
    }
    /* The newest turn a tab's page shows, as the id Codex puts on it (placeShownTurn). */
    if (msg && msg.kind === 'turnShown' && typeof msg.turn === 'string') {
      const rec = recordOfWebview(webview);
      if (rec) {
        rec.turn = msg.turn.slice(0, 100);
        if (placeShownTurn(rec)) refreshPanels().catch(() => { /* the next poll settles it */ });
      }
    }
    /* What a page saw of an answer it was asked to send: one word of its own vocabulary. */
    if (msg && msg.kind === 'answer' && answering.has(msg.id)) answering.get(msg.id)(String(msg.outcome || ''));
    /* And of text it was asked to put in the message box without sending it. */
    if (msg && msg.kind === 'prefill' && prefilling.has(msg.id)) prefilling.get(msg.id)(String(msg.outcome || ''));
    /* The buttons below the message box: the conversation's information, a value of it copied by its position in
       the list this side sent, and the chime switched. */
    if (msg && msg.kind === 'infoAsk' && deps && typeof deps.sessionInfo === 'function') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      Promise.resolve(thread ? deps.sessionInfo(thread) : [{ label: 'Thread', value: 'no conversation started in this page yet' }])
        .then((rows) => {
          const list = (Array.isArray(rows) ? rows : []).map((r) => ({ label: String(r.label || ''), value: String(r.value == null ? '' : r.value) }));
          infoShown.set(webview, { id: msg.id, rows: list });
          postToWebview(webview, { type: 'codex-plus-info', id: msg.id, rows: list });
        }).catch(() => { /* the box stays shut */ });
    }
    /* Sent when the pointer reaches the context meter: the work plan line for this page's conversation. */
    if (msg && msg.kind === 'planAsk' && deps && typeof deps.planLine === 'function') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      Promise.resolve(thread ? deps.planLine(thread) : '')
        .then((text) => postToWebview(webview, { type: 'codex-plus-plan', text: typeof text === 'string' ? text : '' }))
        .catch(() => { /* the hover shows no line */ });
    }
    if (msg && msg.kind === 'infoCopy' && deps && typeof deps.copy === 'function') {
      const shown = infoShown.get(webview);
      const row = shown && shown.id === msg.id ? shown.rows[Math.floor(+msg.index)] : null;
      if (row) deps.copy(row.value, row.label);
    }
    if (msg && msg.kind === 'toggleChime' && deps && typeof deps.toggleChime === 'function') deps.toggleChime();
    /* A click on the context meter compacts the conversation this page shows, unless a turn is running there. */
    if (msg && msg.kind === 'compact' && typeof msg.id === 'string') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      const reply = (r) => postToWebview(webview, { type: 'codex-plus-compacted', id: msg.id, outcome: r.outcome, reason: r.reason || '' });
      if (!thread) reply({ outcome: 'none' });
      else {
        turnRunning(thread).then((busy) => {
          if (busy) return reply({ outcome: 'busy' });
          turnsRunning.set(thread, { at: Date.now(), heard: false });
          return compactThread(thread).then((r) => {
            if (r.outcome !== 'started' && r.outcome !== 'sent') turnsRunning.delete(thread);
            reply(r);
          });
        }).catch(() => reply({ outcome: 'failed', reason: 'this extension could not ask' }));
      }
    }
    /* A page's first chime, and each one that could not be heard. Only words of this table reach the log. */
    if (msg && msg.kind === 'chime' && deps && deps.log) {
      const sound = ['done', 'approval', 'question'].includes(msg.sound) ? msg.sound : 'other';
      const said = CHIME_STATES[msg.state] || 'the audio context is in a state this extension does not know, so nothing may have been heard';
      deps.log(`chime ${sound}: ${said}`);
    }
    if (msg && msg.kind === 'boxShown') {
      const rec = recordOfWebview(webview);
      if (rec && rec.follow) {
        if (!rec.follow.up && !rec.follow.to && !rec.follow.own && deps && deps.log) deps.log('the page loaded again in a tab is up, with no conversation to go to yet');
        rec.follow.up = true;
        goFollowed(rec);
      }
    }
    if (msg && msg.kind === 'brokenPage' && msg.reason === 'module' && webview) {
      loadAgain(webview, { file: typeof msg.file === 'string' && /^[\w.-]{1,120}$/.test(msg.file) ? msg.file : '' });
    }
    if (msg && msg.kind === 'writerConflict') {
      if (deps && deps.log) { const line = writerConflictLine(msg); if (line) deps.log(line); }
      if (msg.event === 'stopped') { const rec = recordOfWebview(webview); tellHeld(rec ? rec.thread : sidebar); }
    }
    /* A page that has turns and recognised none of the messages in them, or no message box. Only numbers and flags
       come with it. */
    if (msg && msg.kind === 'anchorsMissing') {
      const turns = Math.max(0, Math.floor(+msg.turns || 0));
      state.anchorsMissing = { at: Date.now(), turns, scroller: msg.scroller === true,
        messages: Math.max(0, Math.floor(+msg.messages || 0)), composer: msg.composer !== false };
      if (deps && deps.log) deps.log(anchorsMissingLine(state.anchorsMissing));
    }
    /* Whether an approval card is on this page's screen. A tab's page says it for the conversation that tab holds, and
       says nothing while that is not known; the sidebar's page says it for the conversation the sidebar last went to,
       which is the only one it can be showing. */
    if (msg && msg.kind === 'approval') {
      const rec = recordOfWebview(webview);
      const thread = rec ? rec.thread : sidebar;
      if (thread) {
        approvals.pageSays(thread, msg.on === true);
        approvalsChanged();
        refreshPanels().catch(() => { /* the next poll draws it */ });
      }
    }
    /* An answer to a question this window asked, matched by the nonce it was asked with: an answer carrying another
       nonce belongs to a question already abandoned, and is dropped so that question times out rather than being
       settled by the wrong page. */
    const asked = msg && msg.kind && pending.get(msg.kind);
    if (asked && msg.id === asked.id) {
      pending.delete(msg.kind);
      asked.resolve(msg.error ? { error: `Codex's page could not ${asked.failed}: ${msg.error}` }
        : { [asked.field]: msg[asked.field] });
    }
  };
  /*
   * Codex's app-server traffic: a request that may be waiting for the user, the notification that one was answered
   * somewhere, and the answer this window sent. The last covers Codex answering one itself when its countdown runs
   * out, which it does by sending a response like any other.
   */
  globalThis.__codexPlusAppServer = (kind, msg) => {
    state.active = true;
    if (kind === 'notification' && msg && typeof msg.method === 'string') {
      for (const fn of [...onNotify]) { try { fn(msg.method, msg.params); } catch (_) { /* the others still hear it */ } }
    }
    if (kind === 'notification' && msg && typeof msg.method === 'string' && msg.method.startsWith('account/')) {
      for (const fn of [...onAccount]) { try { fn(msg.method, msg.params); } catch (_) { /* the others still hear it */ } }
      return;
    }
    let moved = false, turn = '';
    if (kind === 'request') moved = !!approvals.request(msg);
    else if (kind === 'answer') moved = !!approvals.resolve(msg && msg.id);
    else if (kind === 'notification' && msg && msg.method === 'serverRequest/resolved') {
      moved = !!approvals.resolve(msg.params && msg.params.requestId);
    } else if (kind === 'notification' && noteMessage(msg)) {
      return;
    } else if (kind === 'notification' && (turn = noteTurn(msg))) {
      if (deps && deps.source && typeof deps.source._heard === 'function') deps.source._heard(turn);
      return;
    } else if (kind === 'notification' && noteCommand(msg)) {
      /* The session list redraws too: a command still running after its turn keeps its conversation working. */
      if (deps && deps.source && typeof deps.source._heard === 'function') deps.source._heard(String((msg.params || {}).threadId || ''));
      refreshPanels().catch(() => { /* the next poll draws it */ });
      return;
    }
    if (!moved) return;
    approvalsChanged();
    refreshPanels().catch(() => { /* the next poll draws it */ });
  };
  globalThis.__codexPlusBroadcast = (method, params) => {
    if (!deps || method !== 'thread-stream-following-changed' || !params) return;
    const thread = String(params.conversationId || '');
    if (params.following === false) {
      if (thread && sidebar === thread) { sidebar = ''; sidebarChanged(); }
      return;
    }
    if (!params.following) return;
    /* A move to an existing conversation, one picked from Codex's own history, leaves the request for a temporary
       conversation waiting for a new one. */
    if (thread && temporarySidebar && !panelsOf(thread).length) {
      const asked = temporarySidebar;
      if (Date.now() - asked >= TEMPORARY_SIDEBAR_MS) temporarySidebar = 0;
      else if (begunBefore(thread, asked)) notHanded(thread);
      else { temporarySidebar = 0; handTemporary(thread, asked); }
    }
    const asked = !!sidebarAsked && sidebarAsked.thread === thread && Date.now() - sidebarAsked.at < SIDEBAR_ASKED_MS;
    if (asked) sidebarAsked = null;
    /* sidebarChanged redraws the pages too (activate), which sends the sidebar's page its conversation's times. */
    if (thread && (asked || !panelsOf(thread).length)) {
      sidebarBefore.delete(thread);
      sidebarBefore.set(thread, sidebar);
      while (sidebarBefore.size > PAGE_KEEP) sidebarBefore.delete(sidebarBefore.keys().next().value);
      sidebar = thread; deps.source._focus(thread); sidebarChanged();
    }
  };
  if (globalThis.__codexPlusProvider) {
    state.provider = globalThis.__codexPlusProvider;
    state.active = true;
    state.reason = 'connected';
    adoptEarlierPanels(state.provider);
  }
}

/* The warning when the patch does not fit the installed Codex. Both are vscode.l10n.t keys, translated in src/l10n/. */
const NOT_SUPPORTED_MESSAGE = 'Codex Plus does not support Codex {0} yet. What it adds inside Codex is paused until Codex Plus is updated.';
const SHOW_DETAILS = 'Show Details';
/* The warning when the patch went in without some of its parts, which it lists by their titles (src/host.js), joined
   with LIST_SEPARATOR. These are vscode.l10n.t keys too. */
const PARTIAL_MESSAGE = 'Codex Plus does not fully support Codex {0} yet. Until Codex Plus is updated, these are paused: {1}. Everything else works.';
const LIST_SEPARATOR = '; ';
const PAGE_SCRIPT_TITLE = 'everything Codex Plus draws in Codex\'s pages';
const L10N_KEYS = [NOT_SUPPORTED_MESSAGE, SHOW_DETAILS, PARTIAL_MESSAGE, LIST_SEPARATOR, PAGE_SCRIPT_TITLE,
  ...((hostTarget && hostTarget.optionalGroups ? hostTarget.optionalGroups() : []).map(([, o]) => o.title).filter(Boolean))];
/* The Codex version and the parts left out when the warning was last shown, so it is not shown twice for the same pair. */
const PARTIAL_TOLD_KEY = 'codexPlus.partialSupportTold';

/* Not awaited, as sayNotSupported. */
function sayPartial(vscode, context, dir) {
  const titles = leftOut(dir).map((m) => m.title || m.name);
  if (pageLeftOut(dir)) titles.push(PAGE_SCRIPT_TITLE);
  if (!titles.length || !context || !context.globalState) return;
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  const version = String(((ext && ext.packageJSON) || {}).version || '') || path.basename(dir);
  const told = `${version}|${titles.join('|')}`;
  if (context.globalState.get(PARTIAL_TOLD_KEY) === told) return;
  Promise.resolve(context.globalState.update(PARTIAL_TOLD_KEY, told)).catch(() => { /* asked again next time */ });
  const details = vscode.l10n.t(SHOW_DETAILS);
  const list = titles.map((t) => vscode.l10n.t(t)).join(vscode.l10n.t(LIST_SEPARATOR));
  Promise.resolve(noticeTime.warning(vscode, vscode.l10n.t(PARTIAL_MESSAGE, version, list), details))
    .then((pick) => (pick === details ? vscode.commands.executeCommand('codexPlus.status') : undefined))
    .catch(() => { /* dismissed, or the window is closing */ });
}

/* Not awaited: a message with a button stays open until it is answered. Show Details runs Show Status. */
function sayNotSupported(vscode, dir) {
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  const version = String(((ext && ext.packageJSON) || {}).version || '') || path.basename(dir);
  const details = vscode.l10n.t(SHOW_DETAILS);
  Promise.resolve(noticeTime.warning(vscode, vscode.l10n.t(NOT_SUPPORTED_MESSAGE, version), details))
    .then((pick) => (pick === details ? vscode.commands.executeCommand('codexPlus.status') : undefined))
    .catch(() => { /* dismissed, or the window is closing */ });
}

/*
 * `mode` is 'on' or 'off' (extension.js settings): off while the main switch is off or after "Remove the Patch from
 * Codex", on otherwise. A Codex that carries an older copy of the patch gets this build's (`refresh`), and a clean one
 * gets the patch, both without asking.
 */
async function ensurePatched(vscode, context, log, mode) {
  const dir = codexPath(vscode);
  if (!dir) { state.reason = 'the Codex extension is not installed'; return; }
  /* A target that must read all of Codex's page files to find its own (src/page-code.js) waits for that read in the
     background, so the other targets are not held up. */
  const finding = targets.filter((t) => typeof t.prepare === 'function' && !t.located(dir));
  for (const t of finding) {
    t.prepare(dir).then((file) => (file && mode !== 'off' ? ensurePatched(vscode, context, log, mode) : undefined))
      .catch((e) => log(`patch ${t.name}: ${e.message}`));
  }
  const states = linked.map((t) => t.status(dir));
  const due = targets.filter((t) => t.standsAlone && !finding.includes(t) && t.status(dir) !== 'patched');
  const linkedDone = states.every((s) => s === 'patched');
  const sayLeftOut = () => {
    for (const m of leftOut(dir)) log(leftOutLine(m));
    if (pageLeftOut(dir)) log(PAGE_LEFT_OUT);
    sayPartial(vscode, context, dir);
  };
  if (linkedDone && !due.length) { state.reason = state.active ? 'connected' : 'patched; reload to connect'; sayLeftOut(); return; }
  if (mode === 'off') {
    state.reason = context.globalState.get(PATCH_REMOVED_KEY) === true
      ? 'removed by "Remove the Patch from Codex"; "Codex Plus: Turn On" puts it back' : 'the additions are off (codexPlus.enabled)';
    return;
  }
  const alone = applyAll(due, dir);
  for (const [name, r] of alone) log(`patch ${name}: ${r.message}`);
  const tabBar = alone.some(([name, r]) => name === 'Codex manifest' && r.changed);
  /* Codex reads these files when its extension starts and when it builds a page, and VS Code reads its manifest when a
     window loads. */
  const offer = async (message) => {
    reloadOffered = true;
    const reload = 'Reload Window';
    const pick = await noticeTime.info(vscode, message, reload);
    if (pick === reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  };
  const TAB_BAR = 'Codex Plus put its own tab bar button in place of Codex\'s, with a title that says what it opens. Reload the window for it to take effect.';
  if (linkedDone) {
    state.reason = state.active ? 'connected' : 'patched; reload to connect';
    sayLeftOut();
    if (tabBar) await offer(TAB_BAR);
    return;
  }
  const refresh = states.every((s) => s === 'patched' || s === 'outdated');
  /* The page script posts to the host patch's hooks, so it is added only after the host patch is in; without it, it would
     post to nobody. */
  const results = applyAll([hostTarget], dir);
  const hostIn = results[0][1].current;
  if (hostIn) results.push(...applyAll(pageTargets, dir));
  else for (const t of pageTargets) { try { t.restore(dir); } catch (_) { /* nothing to restore */ } }
  for (const [name, r] of results) log(`patch ${name}: ${r.message}`);
  const failed = results.filter(([, r]) => !r.current);
  if (!hostIn) {
    state.reason = `not patched: ${failed.map(([n, r]) => `${n}: ${r.message}`).join('; ')}`;
    if (failed.some(([, r]) => notSupported(r.message))) sayNotSupported(vscode, dir);
    if (tabBar) await offer(TAB_BAR);
    return;
  }
  const without = failed.length ? ` without ${failed.map(([n, r]) => `${n} (${r.message})`).join(', ')}` : '';
  state.reason = state.active ? `connected${without}` : `patched${without}; reload the window to connect`;
  sayLeftOut();
  if (!results.some(([, r]) => r.changed)) { if (tabBar) await offer(TAB_BAR); return; }
  await offer(refresh ? 'Codex Plus brought its patch of Codex up to this version. Reload the window for it to take effect.'
    : 'Codex is patched. Reload the window for it to take effect.');
}

function removePatch(vscode) {
  const dir = codexPath(vscode);
  if (!dir) return [];
  /* Restoring the files leaves the pages already built still running this extension's script, until the window is
     reloaded. Told that everything is off, each of them takes its own stamps, list and classes back off Codex's tree,
     so a reader who does not reload at once is not left with marks nothing maintains. */
  const off = viewOf({ enabled: false, timestamps: false, conversationNavigation: false, userMessageColor: '', userMessageEdge: false,
    foldedMessageLines: 0, lowContextOutline: false, figures: false, chime: false });
  const noMap = require('./agent-map').NO_MAP;
  const noLinks = convosFor('', NO_CONVERSATIONS).msg;
  for (const panel of registry.keys()) {
    postTo(panel, off); postTo(panel, NO_FIGURES); postTo(panel, noMap); postTo(panel, noLinks); postTo(panel, NO_PLAN_BAR);
    try { mapSent.delete(panel.webview); convosSent.delete(panel.webview); planBarSent.delete(panel.webview); lastSent.delete(panel.webview); } catch (_) { /* disposed */ }
  }
  postToSidebar(off);
  postToSidebar(NO_FIGURES);
  postToSidebar(noMap);
  postToSidebar(noLinks);
  postToSidebar(NO_PLAN_BAR);
  sidebarMapSent = '';
  sidebarConvosSent = '';
  sidebarPlanBarSent = '';
  sidebarLastSent = new Map();
  return [...targets].reverse().map((t) => { try { return `${t.name}: ${t.restore(dir).message}`; } catch (e) { return `${t.name}: ${e.message}`; } });
}

/*
 * A window whose Codex started before the patch was written runs Codex's own code until it is reloaded, so it hands
 * nothing over: no dots, no answers delivered, no chimes. Patching is done once on disk for every window, and only the
 * window that wrote it offers the reload, so the others are told here, when they get the focus. One stat per focus; the
 * file is read only when its modification time moved, and the offer is made once per window.
 */
let reloadOffered = false;
let seenMtime = null;
async function offerReloadIfStale() {
  if (!deps || state.active || reloadOffered) return false;
  const { vscode } = deps;
  const ext = vscode.extensions.getExtension('openai.chatgpt');
  if (!ext || !ext.isActive || deps.settings().patchCodex === 'off') return false;
  const dir = ext.extensionPath;
  let mtime;
  try { mtime = (await fs.promises.stat(path.join(dir, 'out', 'extension.js'))).mtimeMs; } catch (_) { return false; }
  if (mtime === seenMtime) return false;
  seenMtime = mtime;
  if (!linked.every((t) => t.status(dir) === 'patched')) return false;
  reloadOffered = true;
  state.reason = 'patched after this window\'s Codex started; reload to connect';
  const reload = 'Reload Window';
  const pick = await noticeTime.info(vscode, 'Codex was patched after this window\'s Codex started, so here it '
    + 'still runs its own code: no tab dots, no answers delivered, no chimes. Reload this window to connect it.', reload);
  if (pick === reload) await vscode.commands.executeCommand('workbench.action.reloadWindow');
  return true;
}

function activate(context, opts) {
  deps = opts;
  installHooks();
  context.subscriptions.push(opts.source.onDidChangeConversations(() => refreshPanels()));
  /* Light themes use the envelope's text form, so the tab titles are redrawn when the theme changes. */
  context.subscriptions.push(onEnvelopeChange(opts.vscode, () => { refreshPanels().catch(() => { /* the next poll draws it */ }); }));
  /* Redrawn when the sidebar is shown or hidden, since its page is sent updates only while it is visible. */
  context.subscriptions.push(onSidebarChanged(() => { refreshPanels().catch(() => { /* the next poll draws it */ }); passAgainSoon(); }));
  const tabGroups = opts.vscode.window.tabGroups;
  if (tabGroups && typeof tabGroups.onDidChangeTabs === 'function') {
    context.subscriptions.push(tabGroups.onDidChangeTabs((e) => {
      forgetShown(((e && e.closed) || []).map((t) => (t && t.input && t.input.uri ? String(t.input.uri) : '')).filter(Boolean));
      /* Codex adds a new tab's panel to its map only once it has resolved the editor. */
      if (e && (e.opened || []).length && state.provider && leftOutGroup('conversation tabs')) {
        setTimeout(() => { if (state.provider) adoptEarlierPanels(state.provider); }, 500);
      }
    }));
  }
  if (typeof opts.vscode.window.onDidChangeWindowState === 'function') {
    context.subscriptions.push(opts.vscode.window.onDidChangeWindowState((w) => {
      if (w && w.focused) offerReloadIfStale().catch((e) => opts.log(`patch: ${e.message}`));
    }));
  }
  context.subscriptions.push({ dispose: () => {
    for (const k of ['__codexPlusPanel', '__codexPlusPageRequest', '__codexPlusModelDefault', '__codexPlusPageResponse', '__codexPlusMessage', '__codexPlusBroadcast',
      '__codexPlusAppServer']) delete globalThis[k];
    approvals.clear();
    onApprovals.clear();
    commands.clear();
    turnsRunning.clear();
    turnsEnded.clear();
    turnThreads.clear();
    if (hostLink && hostLink.sub && typeof hostLink.sub.dispose === 'function') { try { hostLink.sub.dispose(); } catch (_) { /* gone */ } }
    hostLink = null;
  } });
  /* Straight after activation rather than after a pause: Codex starts on the same event as this extension, in no set
     order, and every moment waited is one more in which it reads the copy of its files that is about to be replaced. */
  setImmediate(() => ensurePatched(opts.vscode, context, opts.log, opts.settings().patchCodex).catch((e) => opts.log(`patch: ${e.message}`)));
  return state;
}

module.exports = { activate, ensurePatched, statusLines, leftOutGroup, PAGE_LEFT_OUT, PARTIAL_MESSAGE, L10N_KEYS, openInSidebar, openSidebarRoute, canType, canDeliver, deliver, prefill, sidebarThread, panelThreads, shownIn, newPanelThreadsTitled,
  nowShowing, revealPanel, threadOfTabUri, shownByTabs, SHOWN_KEY, removePatch, NOT_SUPPORTED_MESSAGE, SHOW_DETAILS,
  figuresOf, usageOf, compactThread, expectTemporary, hostRequest, safeColor, viewOf, selfCheckPage, selfCheckLines, installHooks, refreshPanels, refreshConversationLinks, refreshPlanBars, refreshSupervisors, approvalsOf,
  waitReasonOf, onApprovalsChanged, offerReloadIfStale, sidebarShowing, onSidebarChanged, onPanelClosed, onAccountNotification, onAppServerNotification, runningCommands, heardCommand, turnEndChime, turnHeard, _state: () => state, _deps: () => deps, _registry: registry, _approvals: approvals,
  _steerWords: { found: STEER_FOUND, noTurn: NO_TURN }, writerConflictLine, heldMessage, tellHeld, TAB_DOTS, ASK_MS, PATCH_REMOVED_KEY, pageHeardAt };
