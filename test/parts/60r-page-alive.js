// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The page reports in at least once a minute (src/page/codex-extras-page.js ALIVE_MS), and the host keeps when a page
 * of this window last sent anything (src/patching.js pageHeardAt), which the window's entry carries as pageAt.
 */
const path = require('path');
const vm = require('vm');
const { createDom } = require('../fake-dom');

module.exports = async ({ eq, root }) => {
  const dom = createDom();
  dom.setBody(dom.el('body'));
  const posted = [], intervals = [];
  const win = {
    acquireVsCodeApi: () => ({ postMessage: (m) => posted.push(m) }),
    addEventListener: () => {},
    location: { pathname: '/index.html', hash: '' },
  };
  const ctx = vm.createContext(Object.assign({ globalThis: win }, dom.sandbox, {
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
  }));
  vm.runInContext(require(path.join(root, 'src', 'webview-inject.js')).pageScript(), ctx);
  const alive = intervals.filter((t) => { const n = posted.length; t.fn(); return posted.slice(n).some((m) => m.kind === 'alive'); });
  eq([alive.length, alive.every((t) => t.ms > 0 && t.ms <= 60000)], [1, true], 'the page sends an alive message on a timer of at most a minute');

  const patching = require(path.join(root, 'src', 'patching.js'));
  patching.installHooks();
  const before = Date.now();
  globalThis.__codexExtrasMessage({}, { kind: 'alive' }, null);
  const heard = patching.pageHeardAt();
  eq(heard >= before && heard <= Date.now(), true, 'the host notes the time a page last sent anything');
};
