// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex up to 26.1212 puts its "Codex could not start" in a page that has not reported itself ready within 30 seconds
 * of getting its html. A tab restored behind another gets that page when nobody shows it in time. The patch sees Codex
 * set that page on a panel it was handed (src/patching.js watchGaveUp) and puts back the html Codex replaced
 * (src/broken-pages.js), so the page starts when its tab is shown. A page of Codex's sidebar has the same 30 seconds;
 * its views are never handed over, so the patch finds them on Codex's provider, in the Set Codex keeps them in, the
 * first time it looks at the sidebar. The webview here keeps its html behind an accessor on its class, as VS Code's
 * does. From 26.1215 Codex leaves a page that misses its 30 seconds as it is. In its step "a notice for a tab restored
 * behind another", the window test (test/vscode/ui.js) checks, by Codex's version, whether the page was put back or
 * left as it is.
 */
const path = require('path');
const fake = require('../fake-vscode');

const THREAD = '01a3c0c1-0000-7000-8000-0000000000a1';
const OTHER = '01a3c0c1-0000-7000-8000-0000000000a2';
const PLAIN = '01a3c0c1-0000-7000-8000-0000000000a3';
const GAVE_UP = '<!doctype html>\n<html lang="en">\n  <head>\n    <title>Codex could not start</title>\n  </head>\n  <body>\n    <h1>Codex could not start</h1>\n  </body>\n</html>';
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

class Webview {
  constructor() { this.store = ''; this.sets = 0; }
  get html() { return this.store; }
  set html(value) { this.store = value; this.sets++; }
}

module.exports = async ({ eq, tmp, root }) => {
  const { vscode } = fake.create();
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(root, 'src') + path.sep)) delete require.cache[k];
  const patching = require('../../src/patching');
  const uri = (p) => String(vscode.Uri.from({ scheme: 'openai-codex', authority: 'route', path: p }));
  const logged = [];
  const provider = { editorPanels: new Map(), sendMessageToPanel() {}, postMessageToWebview() {}, navigateToRoute() {} };
  const source = { listConversations: async () => [], onDidChangeConversations: new fake.EventEmitter().event, logo: null, _focus() {}, _heard() {} };
  const context = { subscriptions: [], workspaceState: fake.memento(), globalState: fake.memento(), globalStorageUri: vscode.Uri.file(tmp('gs')) };
  patching.activate(context, { vscode, log: (l) => logged.push(l), source, context, present: () => true, reloadWaitMs: 0,
    settings: () => ({ patchCodex: 'off', chime: false, figures: false, enabled: true, timestamps: false }) });
  const open = (thread, webview) => {
    const p = { webview, title: 'Codex', visible: false, viewColumn: 1, active: false, iconPath: null, reveal() {}, onDidDispose(fn) { this.dispose = fn; } };
    (globalThis.__codexPlusPanelUris || (globalThis.__codexPlusPanelUris = new WeakMap())).set(p, uri(`/local/${thread}`));
    globalThis.__codexPlusPanel(p, thread, provider, `/local/${thread}`);
    return p;
  };
  const again = /^<html>codex page<\/html><!-- Codex Plus loaded this page again at \d+ -->$/;

  /* A restored tab: its page already has its html when the patch gets the panel. */
  const early = new Webview();
  early.html = '<html>codex page</html>';
  open(THREAD, early);
  eq([early.html, early.sets], ['<html>codex page</html>', 1], 'the patch does not touch the html of a panel it takes over, and reads it through VS Code\'s own accessor');
  early.html = GAVE_UP;
  eq(early.sets, 2, 'Codex\'s "Codex could not start" reaches the webview as Codex set it');
  await tick(60);
  eq([again.test(early.html), early.sets], [true, 3], 'and Codex Plus then sets the html it replaced back on the page, once');
  eq([logged.some((l) => l === `Codex gave up on the page in the tab of conversation ${THREAD} before it started, and put its "Codex could not start" in it`),
    logged.some((l) => l === `loaded the page in the tab of conversation ${THREAD} again`)], [true, true],
  'and the log has a line for each');

  const late = new Webview();
  open(OTHER, late);
  late.html = '<html>codex page</html>';
  late.html = '<html>codex page, drawn again by Codex</html>';
  await tick(60);
  eq([late.html, late.sets], ['<html>codex page, drawn again by Codex</html>', 2], 'html other than "Codex could not start" passes as it is, and nothing is loaded again');
  late.html = GAVE_UP;
  await tick(60);
  eq(/^<html>codex page, drawn again by Codex<\/html><!-- Codex Plus loaded this page again at \d+ -->$/.test(late.html), true,
    'the page that gets "Codex could not start" later is given back the html it had just before');

  const blank = new Webview();
  open('01a3c0c1-0000-7000-8000-0000000000a4', blank);
  blank.html = GAVE_UP;
  await tick(60);
  eq([blank.html, blank.sets], [GAVE_UP, 1], 'a page that had no html before Codex gave up is left with Codex\'s page');

  const plain = { html: '<html>codex page</html>' };
  open(PLAIN, plain);
  plain.html = GAVE_UP;
  await tick(60);
  eq([plain.html, Object.getOwnPropertyDescriptor(plain, 'html').writable], [GAVE_UP, true], 'a webview with html as a plain property of its own is not touched');

  /* Codex's sidebar: the view it made last, and the other one it keeps in its Set of views. */
  const view = (webview, visible) => ({ webview, visible, onDidChangeVisibility() { return { dispose() {} }; } });
  const side = new Webview();
  side.html = '<html>codex page</html>';
  const second = new Webview();
  second.html = '<html>codex page</html>';
  provider.sidebarView = view(side, true);
  provider.sidebarViews = new Set([provider.sidebarView, view(second, false)]);
  patching.sidebarShowing();
  eq([side.html, side.sets], ['<html>codex page</html>', 1], 'looking at the sidebar leaves its page\'s html as it is');
  side.html = GAVE_UP;
  await tick(60);
  eq([again.test(side.html), side.sets], [true, 3], 'the sidebar\'s page that gets "Codex could not start" is given back the html it replaced, once');
  eq([logged.includes('Codex gave up on the page in Codex\'s sidebar before it started, and put its "Codex could not start" in it'),
    logged.includes('loaded the page in Codex\'s sidebar again')], [true, true], 'and the log names the sidebar');
  second.html = GAVE_UP;
  await tick(60);
  eq(again.test(second.html), true, 'so is the page of the other sidebar view Codex keeps');
  for (const d of context.subscriptions) { try { d.dispose(); } catch (_) { /* gone */ } }
};
