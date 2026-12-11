// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * src/settings-table.js, the table of what settings() hands over. settings(), the redraw of the open pages when a
 * setting changes, and viewOf in src/patching.js are made from it. The checks hold each of them to the table, and the
 * table to what cannot be made from it: package.json's declarations, and the page script's own reading of the view
 * message (src/page/codex-extras-page.js).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

/* The settings package.json declares that are not rows: the work plan, which settings() reads through the token mode
   (src/token-mode.js), and those read where they are used. */
const NOT_ROWS = ['workPlan', 'tabBarButton', 'deleteArchivedAfterDays', 'reopenClosedSessionShortcut', 'loadRestoredTabs',
  'conversationBrief', 'tellCodexYourTimeZone', 'wakeUps', 'detachedEndNotices', 'skillsListBudget', 'disabledSkills',
  'contextWindow', 'workPlanOfferMinTurns', 'workPlanOfferMinToolCalls', 'workPlanQuietWhenReplyMatches', 'manageCodexUpdates'];

const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const withoutType = (view) => { const o = { ...view }; delete o.type; return o; };
/* A value of a row other than its default, and one that reads as on. */
const other = (r) => (typeof r.default === 'boolean' ? !r.default : r.values ? r.values.find((v) => v !== r.default)
  : typeof r.default === 'number' ? r.default + 1 : 'teal');
const lit = (r) => (typeof r.default === 'boolean' ? true : other(r));

module.exports = async ({ eq, tmp, root }) => {
  const table = require(path.join(root, 'src', 'settings-table.js'));
  const rows = table.SETTINGS;
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const declared = {};
  for (const [k, v] of Object.entries(pkg.contributes.configuration.properties)) {
    if (k.startsWith('codexPlus.')) declared[k.slice('codexPlus.'.length)] = v;
  }

  /* ── the table against package.json ── */
  const keys = rows.map((r) => r.key);
  eq(Object.keys(declared).filter((k) => !keys.includes(k) && !NOT_ROWS.includes(k)), [],
    'every setting package.json declares is either a row of the table or one of NOT_ROWS');
  eq(NOT_ROWS.filter((k) => !declared[k]), [], 'and each of those is still declared');
  eq(keys.filter((k) => NOT_ROWS.includes(k) || !declared[k]), [], 'and every row is a setting package.json declares');
  eq(rows.filter((r) => !same(declared[r.key] && declared[r.key].default, r.default)).map((r) => r.key), [],
    'each with package.json\'s default');
  eq(rows.filter((r) => !same(declared[r.key] && declared[r.key].enum || null, r.values || null)).map((r) => r.key), [],
    'and with the values package.json lists for it, if any');

  /* ── settings(), made from the table ── */
  const { vscode, control } = fake.create();
  const heard = [];
  vscode.workspace.onDidChangeConfiguration = (fn) => { heard.push(fn); return { dispose() {} }; };
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const home = tmp('home');
  fixture.codexHome(home, [{ title: 'One', cwd: home, turns: [{}] }]);
  process.env.CODEX_HOME = home;
  control.state.config = { reopenDroppedTabs: false };
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], features: [],
    registerSource: () => ({ accepted: true, code: '', reason: '', registration: { dispose() {} } }) } } });
  const ext = require(path.join(root, 'extension.js'));
  const patching = require(path.join(root, 'src', 'patching.js'));
  const subs = [];
  await ext.activate({ subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true }),
    globalStorageUri: vscode.Uri.file(tmp('gs')), extensionPath: root });
  try {
    const others = rows.filter((r) => r.key !== 'enabled');
    const settingsWith = (config) => { control.state.config = config; return ext._settings(); };

    const set = Object.fromEntries(others.map((r) => [r.key, other(r)]));
    const on = settingsWith({ ...set, enabled: true });
    eq(others.filter((r) => !same(on[r.name], set[r.key])).map((r) => r.key), [],
      'with the main switch on, settings() returns every row but the switch under its name, with the value it is set to');
    const lights = Object.fromEntries(others.map((r) => [r.key, r.switched ? lit(r) : other(r)]));
    const off = settingsWith({ ...lights, enabled: false });
    eq(others.filter((r) => !same(off[r.name], r.switched ? ('off' in r ? r.off : false) : lights[r.key])).map((r) => r.key), [],
      'and with it off, every row the switch covers reads as off and every other as set');
    eq(off.enabled, false, 'and the switch itself reads as it is set');

    /* ── the redraw of the open pages ── */
    const real = patching.refreshPanels;
    let redrawn = 0;
    patching.refreshPanels = async () => { redrawn++; };
    const redraws = (key) => {
      const before = redrawn;
      for (const fn of heard) fn({ affectsConfiguration: (k) => k === 'codexPlus' || k === `codexPlus.${key}` });
      return redrawn > before;
    };
    try {
      const page = rows.filter((r) => r.page).map((r) => r.key);
      eq(page.filter((k) => !redraws(k)), [], 'a change to any setting Codex\'s pages draw from redraws the open pages at once');
      eq(keys.filter((k) => !page.includes(k)).filter(redraws), [], 'and a change to any other row leaves them alone');
    } finally {
      patching.refreshPanels = real;
    }
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
  }

  /* ── the view message, and the page script that reads it ── */
  const unset = patching.viewOf({});
  eq(Object.keys(unset).sort(), ['type', 'displayLanguage', 'hostHears', ...table.VIEW.map((r) => r.page)].sort(),
    'the view message has a field for each page row of the table carried in it, VS Code\'s display language, and whether the host hears the page');
  const flips = table.VIEW.filter((r) => typeof r.default === 'boolean');
  eq(flips.filter((r) => { const v = patching.viewOf({ [r.name]: false }); return Object.keys(unset).some((k) => v[k] !== (k === r.page ? false : unset[k])); })
    .map((r) => r.key), [], 'and an on/off setting set to false in settings() makes only its own field false');
  eq(table.VIEW.filter((r) => r.values && patching.viewOf({ [r.name]: 'none of these' })[r.page] !== r.default).map((r) => r.key), [],
    'a value outside a setting\'s list reaches the page as its default');

  /* The page script's own defaults, and the object it makes of a view message: two object literals there, which hold
     nothing but the fields. */
  const script = fs.readFileSync(path.join(root, 'src', 'page', 'codex-extras-page.js'), 'utf8');
  const defaults = /\bvar view = (\{[^}]*\});/.exec(script);
  const reading = /m\.type === 'codex-extras-view'\) \{[^]*?\bview = (\{[^}]*\});/.exec(script);
  eq([!!defaults, !!reading], [true, true], 'the page\'s defaults and its reading of the view message are found in the page script');
  if (!defaults || !reading) return;
  eq(sorted(vm.runInNewContext(`(${defaults[1]})`)), sorted(withoutType(unset)),
    'the page\'s own defaults, which it draws from until the host speaks, are the fields and values of a message with nothing set');
  const sent = patching.viewOf({ ...Object.fromEntries(table.VIEW.map((r) => [r.name, other(r)])), displayLanguage: 'zh-CN' });
  eq(sorted(vm.runInNewContext(`(${reading[1]})`, { m: sent })), sorted(withoutType(sent)),
    'and the page keeps every field of a message in which each setting differs from its default, under the field name the host used');
};
