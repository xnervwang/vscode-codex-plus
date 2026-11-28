// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex puts its "Codex could not start" in a page that has not told it it is ready within 30 seconds of getting its
 * html, which is what a tab restored behind another gets when nobody shows it in time. The patch sees Codex set that
 * page on a panel it was handed (src/patching.js watchGaveUp) and gives the page back the html it replaced
 * (src/broken-pages.js), so the page starts when its tab is shown. The webview here keeps its html behind an accessor on
 * its class, as VS Code's does.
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
    (globalThis.__codexExtrasPanelUris || (globalThis.__codexExtrasPanelUris = new WeakMap())).set(p, uri(`/local/${thread}`));
    globalThis.__codexExtrasPanel(p, thread, provider, `/local/${thread}`);
    return p;
  };
  const again = /^<html>codex page<\/html><!-- Codex Plus loaded this page again at \d+ -->$/;

  /* A restored tab: Codex gave the page its html before the patch was handed the panel. */
  const early = new Webview();
  early.html = '<html>codex page</html>';
  open(THREAD, early);
  eq([early.html, early.sets], ['<html>codex page</html>', 1], 'the patch leaves the html of a panel it is handed as it was, and reads it through VS Code\'s own accessor');
  early.html = GAVE_UP;
  eq(early.sets, 2, 'Codex\'s "Codex could not start" reaches the webview as Codex set it');
  await tick(60);
  eq([again.test(early.html), early.sets], [true, 3], 'and the page is then given back the html it replaced, once');
  eq([logged.some((l) => l === `Codex gave up on the page in the tab of conversation ${THREAD} before it started, and put its "Codex could not start" in it`),
    logged.some((l) => l === `loaded the page in the tab of conversation ${THREAD} again`)], [true, true],
  'the log says Codex gave up on that tab\'s page and that the page was loaded again');

  /* A tab opened while the extension runs: the panel is handed over before Codex gives the page its html. */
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
  eq([plain.html, Object.getOwnPropertyDescriptor(plain, 'html').writable], [GAVE_UP, true], 'a webview whose html is a plain property of its own is left as it is');
  for (const d of context.subscriptions) { try { d.dispose(); } catch (_) { /* gone */ } }
};
