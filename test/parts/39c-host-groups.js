// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The optional groups of the host patch (src/host.js): a Codex build that has every required place but not the places
 * of one group is patched with every other group, a group is applied whole or not at all, and the page script tag is added
 * only after the host patch while a page that does not take it leaves the host patch in place (src/patching.js
 * ensurePatched). Where the "conversation tabs" group is left out, the tabs are found in Codex's own map of its panels.
 *
 * BUNDLE is no Codex build: it is one place for each edit, written as Codex writes it, so that these checks run where
 * no Codex is installed. test/parts/50-patch.js checks the edits against the builds installed here.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fake = require('../fake-vscode');

const BUNDLE = [
  'class Y{constructor(){this.editorPanels=new Map;this.pendingMcpRequests=new Map}',
  'async resolveCustomEditor(d,p,c){let{conversationId:i}=d;this.editorPanels.set(p,{ready:!1,pendingMessages:[],initialRoute:d.path})}',
  'openOther(o){let p={};this.editorPanels.set(p,{ready:!1,pendingMessages:[],initialRoute:o?.initialRoute})}',
  'async handleMessage(e,r){switch(r.type){case"ready":break;case"mcp-request":{if(v(r.request))return;let q=r.request.id;'
    + 'this.pendingMcpRequests.set(String(q),e),this.codexMcpConnection.sendRequest(r.request);break}'
    + 'case"thread-prewarm-start":{let q=r.request.id;this.pendingMcpRequests.set(String(q),e),this.codexMcpConnection.prewarmThreadStart(r.request);break}}}',
  'deliverMcpResponseToOrigin(s){let k=String(s.id),w=this.pendingMcpRequests.get(k);return w}',
  'retainActiveConversation(t,c){let n=this.interests.get(t);return c}',
  'route(m){if(this.isMcpRequestMessage(m)){return{routeKind:"request",method:m.method}}if(this.isMcpNotificationMessage(m)){return{routeKind:"notification"}}return null}',
  'sendResponse(i,x){return i}',
  'writer(e){return{writeModel(i,s,a){return e.sendRequest("config/batchWrite",pd(i,s,a))}}}',
  'async createNewPanel(){let t=Y0("/extension/panel/new");return t}}',
  'function reg(vs,o){vs.commands.registerCommand("chatgpt.openSidebar",o)}',
].join('\n');

/* For each edit, a change to BUNDLE that its pattern no longer matches. */
const BREAK = {
  'provider instance': ['this.editorPanels=new Map;', 'this.editorPanels=new WeakMap;'],
  'conversation panels': ['let{conversationId:i}=d;', 'let i=d.conversationId;'],
  'conversation panel URIs': ['async resolveCustomEditor(d,p,c){', 'async resolveCustomEditor(d,p){'],
  'other panels': ['initialRoute:o?.initialRoute})', 'initialRoute:o&&o.initialRoute})'],
  'page requests': ['case"mcp-request":{if(v(r.request))', 'case"mcp-request":{if(!r.request)'],
  'page responses': ['deliverMcpResponseToOrigin(s){', 'deliverMcpResponseToOrigin(s,u){'],
  'window broadcasts': ['retainActiveConversation(t,c){', 'retainActiveConversation(t){'],
  'page messages': ['switch(r.type){case"ready":break;', 'switch(r.kind){case"ready":break;'],
  'app-server requests': ['return{routeKind:"request",method:m.method}}', 'return{routeKind:"request",name:m.method}}'],
  'app-server answers': ['sendResponse(i,x){', 'sendResponse(i){'],
  'model picks': ['writeModel(i,s,a){return e.sendRequest(', 'writeModel(i,s,a){return void e.sendRequest('],
  'tab bar button': ['registerCommand("chatgpt.openSidebar",o)', 'registerCommand("chatgpt.openSidebar",(...a)=>o(...a))'],
  'new conversation tabs': ['async createNewPanel(){let ', 'async createNewPanel(){var '],
};
const broken = (...names) => names.reduce((src, n) => {
  const [from, to] = BREAK[n];
  if (!src.includes(from)) throw new Error(`BREAK for "${n}" does not find its place`);
  return src.replace(from, to);
}, BUNDLE);
const parses = (text) => { try { new vm.Script(text); return true; } catch (_) { return false; } };

const PAGE_FITS = '<!doctype html><html><head></head><body><div id="root"></div>'
  + '<script type="module" crossorigin src="./assets/index-a1b2c3.js"></script></body></html>\n';
const PAGE_UNFIT = '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="./main.js"></script></body></html>\n';

module.exports = async ({ eq, tmp }) => {
  const { vscode, control } = fake.create();
  fake.install(vscode);
  const host = require('../../src/host');
  const page = require('../../src/webview-inject');
  const patching = require('../../src/patching');

  const all = host.patchSource(BUNDLE);
  eq([all.error || '', (all.chosen || []).map((c) => c.name).sort(), all.skipped, parses(all.out || '')],
    ['', host.EDITS.map((e) => e.name).sort(), [], true],
    'the stand-in bundle takes every edit of the host patch once, and the result parses');
  eq(Object.keys(BREAK).sort(), host.EDITS.map((e) => e.name).sort(), 'and BREAK has a way to break the place of each edit');
  const optionsGiven = BUNDLE.replace('{ready:!1,pendingMessages:[],initialRoute:o?.initialRoute}',
    '{isChat:!1,ready:!1,pendingMessages:[],initialRoute:o.initialRoute}');
  const always = host.patchSource(optionsGiven);
  eq([optionsGiven !== BUNDLE, always.error || '', always.skipped, (always.out || '').includes('__codexPlusPanel(p,null,this,o?.initialRoute)'), parses(always.out || '')],
    [true, '', [], true, true], 'a panel record whose options are always given, as Codex 26.1215 writes it, still takes "other panels"');

  const groups = host.optionalGroups();
  eq(groups.map(([name]) => name), ['conversation tabs', 'new tab conversations', 'sidebar conversation', 'page messages', 'app-server traffic',
    'model picks', 'tab bar button', 'new conversation tabs'], 'the host patch has eight optional groups');
  eq(host.EDITS.filter((e) => !e.optional).map((e) => e.name), ['provider instance'], 'and one required edit, the provider');
  eq(groups.filter(([, o]) => !o.title || !patching.L10N_KEYS.includes(o.title)).map(([n]) => n), [],
    'each group has a title, and the title is one of the strings translated with the warning');
  eq(groups.filter(([, o]) => !o.sign || !o.lost || BUNDLE.includes(o.sign) || !all.out.includes(o.sign)).map(([n]) => n), [],
    'each group has text only its own edits write, and a sentence on what it loses');

  /* Each group's last edit is the one broken: an earlier edit of the group going in without it would show here. */
  for (const [name, o, edits] of groups) {
    const r = host.patchSource(broken(edits[edits.length - 1].name));
    const others = host.EDITS.filter((e) => !edits.includes(e)).map((e) => e.name).sort();
    eq([r.error || '', (r.skipped || []).map((s) => s.name), (r.chosen || []).map((c) => c.name).sort(), !!r.out && r.out.includes(o.sign), parses(r.out || '')],
      ['', [name], others, false, true],
      `a build without the place of "${edits[edits.length - 1].name}" is patched with every edit but the ${edits.length} of "${name}", and still parses`);
  }
  const noProvider = host.patchSource(broken('provider instance'));
  eq([!!noProvider.error, /not supported yet$/.test(noProvider.error || ''), noProvider.out], [true, true, undefined],
    'a build without the place of "provider instance" is not patched at all');

  /* Two Codex builds that broke the patch, with the places each one changed. */
  const history = [
    ['26.1106.51428', ['page messages'], ['page messages']],
    ['26.1117.31558', ['conversation panels', 'window broadcasts'], ['conversation tabs', 'sidebar conversation']],
    ['26.1201.41126', ['conversation panels', 'other panels'], ['conversation tabs']],
  ];
  for (const [build, places, left] of history) {
    const r = host.patchSource(broken(...places));
    eq([r.error || '', (r.skipped || []).map((s) => s.name)], ['', left], `as Codex ${build} changed ${places.join(' and ')}, the patch goes in without ${left.join(' and ')}`);
  }

  /* Written to a Codex folder: the file reads as patched, naming the group it went without. */
  const codex = (name, bundle, html) => {
    const dir = tmp(name);
    fs.mkdirSync(path.join(dir, 'out'));
    fs.mkdirSync(path.join(dir, 'webview'));
    fs.writeFileSync(host.targetFile(dir), bundle);
    fs.writeFileSync(page.targetFile(dir), html);
    return dir;
  };
  const sidebarless = codex('codex-sidebarless', broken('window broadcasts'), PAGE_FITS);
  const applied = host.apply(sidebarless);
  eq([applied.current, host.status(sidebarless), host.missingOptional(sidebarless)],
    [true, 'patched', [{ name: 'sidebar conversation', lost: groups.find(([n]) => n === 'sidebar conversation')[1].lost, title: groups.find(([n]) => n === 'sidebar conversation')[1].title }]],
    'a bundle patched without a group still reads as patched, and missingOptional names the group and what goes without it');
  host.restore(sidebarless);
  eq([host.status(sidebarless), fs.readFileSync(host.targetFile(sidebarless), 'utf8')], ['clean', broken('window broadcasts')],
    'and Remove the Patch puts it back byte for byte');

  /* The page script tag after the host patch. */
  const log = [];
  const settings = { enabled: true, patchCodex: 'on' };
  const conversations = [];
  const source = { listConversations: async () => conversations, onDidChangeConversations: () => ({ dispose() {} }), logo: null, _focus() {} };
  const context = { subscriptions: [], globalState: fake.memento(), globalStorageUri: vscode.Uri.file(tmp('gs')) };
  patching.activate(context, { vscode, log: (l) => log.push(l), source, context, settings: () => settings, userTimes: async () => ({ times: [], compactions: [], turns: {} }) });
  await new Promise((r) => setImmediate(r));
  const ensure = async (dir) => {
    control.state.extensions.set('openai.chatgpt', { extensionPath: dir, packageJSON: { version: '0.0.1' } });
    log.length = 0;
    control.state.said.length = 0;
    await patching.ensurePatched(vscode, context, (l) => log.push(l), 'on');
    await new Promise((r) => setImmediate(r));
    return { host: host.status(dir), page: page.status(dir), said: control.state.said.map((m) => m.message) };
  };

  const partly = (said) => said.filter((m) => m.startsWith('Codex Plus does not fully support Codex 0.0.1 yet.'));
  const unfitPage = codex('codex-unfit-page', BUNDLE, PAGE_UNFIT);
  const first = await ensure(unfitPage);
  eq([first.host, first.page, log.includes(patching.PAGE_LEFT_OUT), first.said.filter((m) => /does not support/.test(m)), first.said.filter((m) => /Reload/.test(m)).length],
    ['patched', 'clean', true, [], 1],
    'with a page that does not take the script tag, the host patch still goes in, the log says so, no dialog opens, and a reload is asked for once');
  eq(partly(first.said), ['Codex Plus does not fully support Codex 0.0.1 yet. Until Codex Plus is updated, these are paused: everything Codex Plus '
    + 'draws in Codex\'s pages. Everything else works.'], 'and one warning says the build is not fully supported, naming what is paused');
  const again = await ensure(unfitPage);
  eq([again.host, again.said], ['patched', []], 'on the next start the page is tried again, and with nothing changed no reload is asked for');
  eq(patching.statusLines().some((l) => l.includes(patching.PAGE_LEFT_OUT)), true, 'and Show Status says the page script was left out');

  const unfitHost = codex('codex-unfit-host', broken('provider instance'), PAGE_FITS);
  control.answer('does not support Codex', undefined);
  const refused = await ensure(unfitHost);
  eq([refused.host, refused.page, refused.said.filter((m) => /does not support Codex 0\.0\.1/.test(m)).length], ['clean', 'clean', 1],
    'where a required edit does not fit, neither patch goes in, since the page script would post to nobody, and a warning says so');

  const both = codex('codex-both', broken('window broadcasts'), PAGE_FITS);
  const fine = await ensure(both);
  eq([fine.host, fine.page, fine.said.filter((m) => /does not support/.test(m)), log.some((l) => l.startsWith('Left out of the host patch: "sidebar conversation"'))],
    ['patched', 'patched', [], true], 'a build without an optional group gets both patches, and the group left out is written to the log');
  eq(patching.statusLines().filter((l) => l.includes('Left out of the host patch:')).map((l) => /"sidebar conversation"/.test(l)), [true],
    'and Show Status names that group alone');
  eq(partly(fine.said), ['Codex Plus does not fully support Codex 0.0.1 yet. Until Codex Plus is updated, these are paused: times and figures '
    + 'in Codex\'s sidebar. Everything else works.'], 'the warning names the group by its title');
  eq(partly((await ensure(both)).said), [], 'and is not shown again for the same Codex and the same parts left out');
  eq([patching.leftOutGroup('sidebar conversation'), patching.leftOutGroup('app-server traffic')], [true, false],
    'and the rest of the extension can ask which group this window\'s Codex went without');
  await ensure(codex('codex-unheard', broken('app-server answers'), PAGE_FITS));
  eq(patching.leftOutGroup('app-server traffic'), true, 'and it is read again once Codex\'s bundle changes');
  await ensure(codex('codex-deaf', broken('page messages'), PAGE_FITS));
  const deafView = patching.viewOf({});
  eq([patching.leftOutGroup('page messages'), deafView.hostHears, deafView.infoButton, deafView.chimeButton, patching.canType()],
    [true, false, false, false, false],
    'without "page messages" the view sets hostHears, infoButton and chimeButton to false, and canType is false');
  const wiring = fs.readFileSync(path.join(__dirname, '..', '..', 'extension.js'), 'utf8');
  eq(/createWakeups\(\{[^]*?enabled: \(\) => [^\n]*!patching\.leftOutGroup\('app-server traffic'\)/.test(wiring), true,
    'wake-ups do not run without the "app-server traffic" group, which is how they hear that the user stopped the turn');

  /* The tabs Codex keeps in its own map, found on a redraw with no hook to hand them over. */
  const T = '01a1f0f0-0000-7000-8000-0000000000c1';
  const panelOf = (id) => ({ viewType: 'chatgpt.conversationEditor', webview: { id }, visible: true, viewColumn: 1, iconPath: null, reveal() {},
    onDidDispose(fn) { this.dispose = fn; return { dispose() {} }; } });
  class Provider {}
  Provider.panelViewType = 'chatgpt.panel';
  const provider = new Provider();
  provider.editorPanels = new Map();
  provider.postMessageToWebview = () => {};
  globalThis.__codexPlusMessage({ id: 'sidebar page' }, { type: 'codex-plus', kind: 'none' }, provider);
  const tab = panelOf('tab page');
  const other = Object.assign(panelOf('diff page'), { viewType: 'chatgpt.panel' });
  provider.editorPanels.set(tab, { ready: true, pendingMessages: [], initialRoute: `/local/${T}` });
  provider.editorPanels.set(other, { ready: true, pendingMessages: [], initialRoute: '/diff' });
  try {
    await patching.refreshPanels();
    eq([patching._registry.has(tab) && patching._registry.get(tab).thread, patching._registry.has(other) && patching._registry.get(other).thread],
      [T, ''], 'a redraw finds a tab Codex opened in its own map with the conversation its route names, and another panel with none');
    /* "page messages" is left out of the last Codex set up above. The pass 500 ms after a page arrives runs either way,
       so only what reaches the page after it counts. */
    await new Promise((r) => setTimeout(r, 1200));
    const views = [];
    provider.postMessageToWebview = (webview, m) => { if (webview === tab.webview && m && m.type === 'codex-plus-view') views.push(m); };
    for (let i = 0; i < 80 && !views.length; i++) await new Promise((r) => setTimeout(r, 100));
    eq(views.length > 0, true, 'without "page messages", the view is sent again a few seconds after a page arrives');
  } finally {
    for (const p of [tab, other]) if (patching._registry.has(p) && p.dispose) p.dispose();
    for (const d of context.subscriptions) { try { d.dispose(); } catch (_) { /* gone */ } }
  }
};
