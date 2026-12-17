// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch target in Codex's own extension: its extension-host bundle, out/extension.js.
 *
 * Every edit hands this extension something Codex holds and no API gives out, through a global the two share - both
 * run in one extension host process. Nothing Codex does is changed: each edit only adds a call, wrapped so that a fault
 * on this side can never reach Codex's own code path.
 *
 *   provider instance       Codex's webview provider, which can navigate its sidebar to a conversation
 *                           (navigateToRoute) and post a message to any of its panels (sendMessageToPanel)
 *   conversation panels     each conversation tab's WebviewPanel as Codex opens it, with the thread id its URI names
 *                           (none for a tab opened on /extension/panel/new) and the route it opened on: for the dot on
 *                           the tab's logo and for putting text in that conversation's message box
 *   panel URIs              the full URI of each conversation tab's panel, fragment included, kept in a map Codex writes
 *                           whether or not this extension is running yet, so a New tab restored at a reload can be told
 *                           apart from another New tab
 *   other panels            the panels Codex opens without a conversation URI (its diff, plan and settings panels, and
 *                           up to 26.1212 the one it makes when it has no sidebar), so that every page outside the
 *                           sidebar is known
 *   page requests           a page's request to the app-server, with the webview that sent it, at the moment it is
 *                           sent; a prewarmed thread start is its own message type and is handed over as one
 *   page responses          the app-server's answer, as Codex hands it back to the page that asked. The answer to a
 *                           page's thread start carries the id of the conversation that page goes on to show, and the
 *                           webview it goes back to is what ties that id to one tab (src/patching.js)
 *   window broadcasts       what this window tells Codex's other windows, among it which threads it is streaming
 *   page messages           messages of type "codex-plus" from the script this extension adds to Codex's page
 *                           (src/webview-inject.js), which Codex's own switch would otherwise drop as unknown
 *   app-server traffic      the requests Codex's app-server makes of its client, and the answers going back: this is
 *                           the one place an approval request can be read, since it stops and waits for the user and
 *                           is written to no file (src/approvals.js). Three places, all unconditional - the two
 *                           coordinators Codex hands these to are each behind a feature switch, so hooking those
 *                           would report nothing whenever a switch is off
 *   new conversation tabs   the URI Codex's New Codex Agent opens a new conversation tab on, given a fragment this
 *                           extension hands back, so a second New opens a second tab instead of bringing the first
 *                           one forward
 *
 * The one required edit (provider instance) must match exactly once on a pristine bundle, or nothing is written, and
 * the result must parse; the marker carries a digest of the edits so an older patch is recognised as outdated. Every
 * other edit is `optional` and belongs to a group, named in `optional.group` (an edit of its own when there is none).
 * Without a group Codex keeps those behaviours as shipped and the rest of this extension still works, so each group
 * goes in whole or not at all (src/edits.js applyGroups): an approval request heard without its answer would leave a
 * conversation waiting for the user forever. `optional.sign` is text only that group's edits write, and
 * `optional.lost` says what stops working without them. Backing up, writing and restoring are the steps
 * every patch target shares (src/patch-target.js).
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { applyGroups, shapesOf } = require('./edits');
const { patchTarget } = require('./patch-target');
const { adopting } = require('./earlier-name');

const VERSION = 1;
const ANY_MARK = '/* CODEX-PLUS-HOST v';
const BACKUP_SUFFIX = '.codex-plus-host.bak';
/* The earlier name's mark and backup suffix (src/earlier-name.js). */
const EARLIER_MARK = '/* CODEX-EXTRAS-HOST v';
const EARLIER_BACKUP = '.codex-extras-host.bak';
const carriesMark = (text) => text.includes(ANY_MARK) || text.includes(EARLIER_MARK);
const TMP_SUFFIX = '.codex-plus-host.tmp';
/*
 * Every name the edits below declare inside Codex's code starts with this and an upper-case letter; that includes
 * parameters and catch bindings. The edits sit among Codex's minified names, which are one to three characters and
 * change with every build, so a short name of ours could one day shadow a Codex name the edit uses, and the hook would
 * stop working with no error. test/parts/50c-patch-local-names.js checks the edits against it.
 */
const LOCAL_PREFIX = 'cxp';

/* A call into this extension that can never throw into Codex: `name` is a function this extension puts on globalThis. */
const call = (name, args) => `(()=>{try{globalThis.${name}&&globalThis.${name}(${args})}catch(cxpErr){}})()`;

/* The optional groups. Their `lost` sentences end the line "So ..." of the log and Show Status; the warning that a Codex
   build is only partly supported lists them by `title` (src/patching.js). */
const TABS = {
  group: 'conversation tabs',
  title: 'noticing a new Codex tab at once',
  sign: '__codexPlusPanelUris',
  lost: 'a tab Codex opens is picked up from Codex\'s own list of panels only when this extension next redraws its pages, '
    + 'and a New tab restored at a reload opens a new conversation instead of the one it showed',
};
const NEW_TAB_THREADS = {
  group: 'new tab conversations',
  title: 'tabs opened on a new conversation, and codexPlus.contextWindow',
  sign: '__codexPlusPageRequest',
  lost: 'a tab opened on a new conversation is not tied to the conversation started in it, so it gets no dot, times or '
    + 'figures, and codexPlus.contextWindow is not added to Codex\'s requests',
};
const SIDEBAR = {
  group: 'sidebar conversation',
  title: 'times and figures in Codex\'s sidebar',
  sign: '__codexPlusBroadcast',
  lost: 'this extension does not know which conversation Codex\'s sidebar shows, so the sidebar\'s page gets no times, figures or '
    + 'plan bar, and the session list does not mark it',
};
const APP_SERVER = {
  group: 'app-server traffic',
  title: 'showing a conversation that waits for you, and wake-ups',
  sign: '__codexPlusAppServer',
  lost: 'a conversation that needs your permission or your answer shows no sign of it, turns, commands and account '
    + 'changes show only when Codex\'s files are next read, and wake-ups do not run',
};
const MODEL_PICKS = {
  title: 'a model you pick staying in its conversation',
  sign: '__codexPlusModelDefault',
  lost: 'a model you pick in a conversation is also written to config.toml as the default for new conversations, as Codex does on its own',
};
const PAGE_MESSAGES = {
  group: 'page messages',
  title: 'the buttons and links Codex Plus adds in Codex\'s pages',
  sign: '__codexPlusMessage',
  lost: 'this extension gets nothing Codex\'s pages send and cannot type into their message boxes, and the pages leave out '
    + 'the information and chime buttons, the plan bar, compacting from the context meter, and opening a conversation '
    + 'from a link or the Agent map',
};
const TAB_BAR = {
  group: 'tab bar button',
  title: 'Codex\'s own tab bar button',
  sign: '__codexPlusTabBar',
  lost: 'Codex\'s own button on the editor tab bar, wherever it still shows, opens Codex\'s sidebar whatever codexPlus.tabBarButton says',
};

const EDITS = [
  {
    name: 'provider instance',
    re: /editorPanels=new Map;/g,
    to: () => 'editorPanels=(globalThis.__codexPlusProvider=this,new Map);',
  },
  {
    name: 'conversation panels',
    optional: TABS,
    re: /(let\{conversationId:([\w$]+)\}=([\w$]+)[,;][\s\S]{0,1500}?)(this\.editorPanels\.set\(([\w$]+),\{(?:isChat:[^,{}]{1,24},)?ready:!1,pendingMessages:\[\],initialRoute:)/g,
    to: (m, before, conv, route, set, panel) => `${before}${call('__codexPlusPanel', `${panel},${conv},this,${route}.path`)},${set}`,
  },
  /*
   * A tab restored at a reload is resolved before this extension starts, when no hook is there to call, so its URI is
   * kept on Codex's side for this extension to read later. Two New tabs differ only in their URI's fragment.
   */
  {
    name: 'conversation panel URIs',
    optional: TABS,
    re: /async resolveCustomEditor\(([\w$]+),([\w$]+),[\w$]+\)\{/g,
    to: (m, doc, panel) => `${m}(()=>{try{(globalThis.__codexPlusPanelUris||(globalThis.__codexPlusPanelUris=new WeakMap)).set(${panel},String(${doc}.uri))}catch(cxpErr){}})();`,
  },
  /*
   * Up to 26.1212 the panel's options may be absent (`?.initialRoute`): the panel Codex opens when it has no sidebar is
   * made without any. 26.1215 no longer makes that panel, and reads the options as always given.
   */
  {
    name: 'other panels',
    optional: TABS,
    re: /this\.editorPanels\.set\(([\w$]+),\{(?:isChat:[^,{}]{1,24},)?ready:!1,pendingMessages:\[\],initialRoute:([\w$]+)\??\.initialRoute\}\)/g,
    to: (m, panel, opts) => `${m},${call('__codexPlusPanel', `${panel},null,this,${opts}?.initialRoute`)}`,
  },
  /*
   * The two message types a page sends a request to the app-server with sit next to each other, so one match carries
   * both. The call goes in just ahead of the line that records which page asked, so a request Codex refuses on the
   * spot (it answers the page itself and sends nothing) is never handed over.
   */
  {
    name: 'page requests',
    optional: NEW_TAB_THREADS,
    re: /(case"mcp-request":\{if\([\w$]+\(([\w$]+)\.request\)\)[\s\S]{0,600}?)(this\.pendingMcpRequests\.set\(String\([\w$]+\),([\w$]+)\),this\.codexMcpConnection\.sendRequest\([^;]{0,120}\);break\}case"thread-prewarm-start":\{[\s\S]{0,80}?)(this\.pendingMcpRequests\.set\(String\([\w$]+\),\4\),this\.codexMcpConnection\.prewarmThreadStart\()/g,
    to: (m, before, msg, between, webview, prewarm) => `${before}${call('__codexPlusPageRequest', `${webview},${msg}.request,"request"`)},`
      + `${between}${call('__codexPlusPageRequest', `${webview},${msg}.request,"prewarm"`)},${prewarm}`,
  },
  {
    name: 'page responses',
    optional: NEW_TAB_THREADS,
    re: /deliverMcpResponseToOrigin\(([\w$]+)\)\{let ([\w$]+)=String\(\1\.id\),([\w$]+)=this\.pendingMcpRequests\.get\(\2\);/g,
    to: (m, response, id, webview) => `${m}${call('__codexPlusPageResponse', `${webview},${response}`)};`,
  },
  /*
   * From 26.1117 Codex's host keeps the conversations itself and has no broadcasts between windows. A page that starts
   * showing a conversation retains it in that store instead, at the moment the older builds broadcast that the window
   * started following it. Codex calls the retain's callback with false once the last page showing the conversation has
   * let go of it; that is passed on as the window no longer following the conversation. From 26.1209 a second method of
   * the same name wraps the store's and takes options rather than a callback; the store's is the one that first looks
   * the conversation up in its map.
   */
  {
    name: 'window broadcasts',
    optional: SIDEBAR,
    shapes: [
      {
        re: /retainActiveConversation\(([\w$]+),([\w$]+)\)\{(?=let [\w$]+=this\.[\w$]+\.get\(\1\))/g,
        to: (m, id, cb) => `${m}${call('__codexPlusBroadcast', `"thread-stream-following-changed",{conversationId:${id},following:!0}`)};`
          + `if(typeof ${cb}==="function"){let cxpKeep=${cb};${cb}=(cxpOn)=>{if(cxpOn===!1)`
          + `${call('__codexPlusBroadcast', `"thread-stream-following-changed",{conversationId:${id},following:!1}`)};return cxpKeep(cxpOn)}}`,
        note: 'a page retaining a conversation in the host\'s store (26.1117 on)',
      },
      {
        re: /async sendBroadcast\(([\w$]+),([\w$]+),\{targetClientIds:([\w$]+)\}=\{\}\)\{/g,
        to: (m, method, params, targets) => `async sendBroadcast(${method},${params},{targetClientIds:${targets}}={}){${call('__codexPlusBroadcast', `${method},${params}`)};`,
        note: 'the broadcast between windows (before 26.1117)',
      },
    ],
  },
  /*
   * The page's messages to the host. Up to 26.1204 the switch opens with "ready", which from 26.1106 shares its break
   * with "request-app-server-state". 26.1209 added a test ahead of the switch that drops those and the other messages
   * the host ignores; this extension's type is not among them.
   */
  {
    name: 'page messages',
    optional: PAGE_MESSAGES,
    shapes: [
      {
        re: /async handleMessage\(([\w$]+),([\w$]+)\)\{if\(!([\w$]+)\(\2\)\)switch\(\2\.type\)\{/g,
        to: (m, webview, msg, ignored) => `async handleMessage(${webview},${msg}){if(!${ignored}(${msg}))switch(${msg}.type){case"codex-plus":{${call('__codexPlusMessage', `${webview},${msg},this`)};break}`,
        note: 'the messages the host ignores dropped ahead of the switch (26.1209 on)',
      },
      {
        re: /async handleMessage\(([\w$]+),([\w$]+)\)\{switch\(\2\.type\)\{(case"ready":(?:case"[\w-]+":)*break;)/g,
        to: (m, webview, msg, ready) => `async handleMessage(${webview},${msg}){switch(${msg}.type){case"codex-plus":{${call('__codexPlusMessage', `${webview},${msg},this`)};break}${ready}`,
        note: '"ready" opening the switch (before 26.1209)',
      },
    ],
  },
  /*
   * Incoming app-server messages, where the request branch and the notification branch sit next to each other, so one
   * match carries both: a request that may be waiting for the user, and the notification saying one was answered
   * (serverRequest/resolved). Anchored on the two branch tests rather than on the method that holds them, which is a
   * name the build is free to change.
   */
  {
    name: 'app-server requests',
    optional: APP_SERVER,
    re: /if\(this\.isMcpRequestMessage\(([\w$]+)\)\)\{([\s\S]{0,400}?)(return\{routeKind:"request",method:\1\.method\}\}if\(this\.isMcpNotificationMessage\(\1\)\)\{)/g,
    to: (m, msg, body, between) => `if(this.isMcpRequestMessage(${msg})){${call('__codexPlusAppServer', `"request",${msg}`)};`
      + `${body}${between}${call('__codexPlusAppServer', `"notification",${msg}`)};`,
  },
  /* The answer this window sends, which is also how Codex's own countdown answers one for the user. */
  {
    name: 'app-server answers',
    optional: APP_SERVER,
    re: /sendResponse\(([\w$]+),([\w$]+)\)\{/g,
    to: (m, id, result) => `sendResponse(${id},${result}){${call('__codexPlusAppServer', `"answer",{id:${id}}`)};`,
  },
  /*
   * The config.toml write of a picked model (src/model-picks.js). __codexPlusModelDefault gets its params first and
   * may empty their edits; Codex then sends them.
   */
  {
    name: 'model picks',
    optional: MODEL_PICKS,
    re: /writeModel\(([\w$]+),([\w$]+),([\w$]+)\)\{return ([\w$]+)\.sendRequest\("config\/batchWrite",([\w$]+)\(\1,\2,\3\)\)\}/g,
    to: (m, model, effort, profile, conn, build) => `writeModel(${model},${effort},${profile}){let cxpParams=${build}(${model},${effort},${profile});`
      + `${call('__codexPlusModelDefault', 'cxpParams')};return ${conn}.sendRequest("config/batchWrite",cxpParams)}`,
  },
  /*
   * Codex's button on the editor tab bar runs chatgpt.openSidebar. VS Code passes a tab bar button's command the
   * editor's resource and its group; other callers pass neither. The wrapper offers a call with those arguments to
   * __codexPlusTabBar first, which opens a new conversation in a tab when codexPlus.tabBarButton is tab, and every
   * other call goes to Codex's own function.
   */
  {
    name: 'tab bar button',
    optional: TAB_BAR,
    re: /registerCommand\("chatgpt\.openSidebar",([\w$]+)\)/g,
    to: (m, fn) => 'registerCommand("chatgpt.openSidebar",'
      + `(...cxpArgs)=>{let cxpTaken=!1;try{cxpTaken=!!(globalThis.__codexPlusTabBar&&globalThis.__codexPlusTabBar(cxpArgs))}`
      + `catch(cxpErr){}return cxpTaken?void 0:${fn}(...cxpArgs)})`,
  },
  /*
   * Codex's createNewPanel opens every new conversation tab on the same URI. New Codex Agent runs it, and so does the
   * New chat button of Codex's page in a tab (the page runs chatgpt.newCodexPanel there). Codex allows one editor per
   * resource, so a second New brings the first tab forward, showing the conversation started there. The URI it built is
   * given a fragment __codexPlusNewPanelFragment returns (src/codex-tabs.js newPanelFragment); Codex reads a tab's
   * route from the path and query only.
   */
  {
    name: 'new conversation tabs',
    optional: {
      title: 'a new tab for each New Codex Agent',
      sign: '__codexPlusNewPanelFragment',
      lost: 'Codex\'s own New Codex Agent, and the New chat button of its page in a tab, bring a New tab already open to the front instead of opening another',
    },
    re: /(async createNewPanel\(\)\{let [\w$]+=)([\w$]+\("\/extension\/panel\/new"\))/g,
    to: (m, head, made) => `${head}(()=>{let cxpUri=${made};try{let cxpFragment=globalThis.__codexPlusNewPanelFragment`
      + '&&globalThis.__codexPlusNewPanelFragment();if(typeof cxpFragment==="string"&&cxpFragment)cxpUri=cxpUri.with({fragment:cxpFragment})}'
      + 'catch(cxpErr){}return cxpUri})()',
  },
];

const MARK = `/* CODEX-PLUS-HOST v${VERSION}-` + crypto.createHash('sha256')
  .update(EDITS.map((e) => [e.name, ...shapesOf(e).map((s) => [String(s.re), String(s.to), s.note || ''].join('\0'))].join('\0')).join('\n'))
  .digest('hex').slice(0, 12) + ' */';

function hostFile(codexExtensionPath) { return path.join(codexExtensionPath, 'out', 'extension.js'); }

/* The optional groups in the order their first edit is listed: [[name, { sign, lost }, edits]]. */
function optionalGroups() {
  const groups = new Map();
  for (const e of EDITS.filter((x) => x.optional)) {
    const name = e.optional.group || e.name;
    if (!groups.has(name)) groups.set(name, [name, e.optional, []]);
    groups.get(name)[2].push(e);
  }
  return [...groups.values()];
}

const REQUIRED = 'provider';
const groupOf = (e) => (e.optional ? e.optional.group || e.name : REQUIRED);

/*
 * Pure transform. Returns { out, chosen, skipped } or { error }; `skipped` is [{ name, error }] for each optional group
 * the build did not fit.
 */
function patchSource(src) {
  if (carriesMark(src)) return { error: 'the source to patch already carries a host patch' };
  const groups = [{ name: REQUIRED, required: true }, ...optionalGroups().map(([name]) => ({ name }))];
  const r = applyGroups(src, EDITS.map((e) => ({ ...e, group: groupOf(e) })), groups, 'Codex');
  if (r.error) return { error: r.error };
  const chosen = r.chosen;
  const skipped = r.stopped.map((s) => ({ name: s.name, error: s.error || `it needs ${s.needs.join(', ')}` }));
  const out = MARK + '\n' + r.out;
  try { new vm.Script(out, { filename: 'extension.js' }); }
  catch (err) { return { error: `patched host code does not parse: ${err.message}` }; }
  return { out, chosen, skipped };
}

/*
 * The optional groups missing from the bundle in `dir` when this version's patch was written to it: [{ name, lost }].
 * Empty when the bundle does not carry this version's patch, since its optional edits are then absent along with
 * everything else the patch adds.
 */
function missingOptional(dir) {
  let text = '';
  try { text = fs.readFileSync(hostFile(dir), 'utf8'); } catch (_) { return []; }
  if (!text.startsWith(MARK)) return [];
  return optionalGroups().filter(([, o]) => !text.includes(o.sign)).map(([name, o]) => ({ name, lost: o.lost, title: o.title }));
}

/* A backup can stand for Codex's bundle when it parses. Anything else is not put back over it. */
function usableBackup(text) {
  if (!text.trim()) return false;
  try { new vm.Script(text, { filename: 'extension.js' }); return true; } catch (_) { return false; }
}

const target = patchTarget({
  file: hostFile, mark: MARK, anyMark: [ANY_MARK, EARLIER_MARK], backupSuffix: BACKUP_SUFFIX, tmpTag: TMP_SUFFIX,
  transform: patchSource, usableBackup,
  say: {
    missing: (file) => `Codex host bundle not found at ${file}`,
    noBackup: 'an older patch is present but its backup is missing; reinstall Codex',
    markedBackup: 'an older patch is present and its backup carries one too; reinstall Codex',
    badBackup: 'backup is empty or does not parse; not restored, reinstall Codex',
  },
});

module.exports = {
  id: 'openai.chatgpt', name: 'Codex host', VERSION, MARK, ANY_MARK, BACKUP_SUFFIX, EARLIER_BACKUP, carriesMark, LOCAL_PREFIX, EDITS,
  patchSource, missingOptional, optionalGroups, ...adopting(target, hostFile, BACKUP_SUFFIX, EARLIER_BACKUP), targetFile: hostFile,
};
