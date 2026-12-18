// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The manifest of a release folded into Agent Tower: it depends on Agent Tower alone, starts once the window is up,
 * contributes nothing but the settings of the last full release (test/fixtures/settings-1.28.1.json) with their keys,
 * types, values, defaults and scopes unchanged, and keeps the name Agent Tower calls it by. The files it ships are only
 * the shell's.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, root }) => {
  const m = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  eq(m.extensionDependencies, ['xnervwang.agent-tower'], 'it depends on Agent Tower and nothing else');
  eq(m.activationEvents, ['onStartupFinished'], 'it starts once the window is up');
  eq([m.displayName, `${m.publisher}.${m.name}`], ['Codex Plus', 'xnervwang.codex-plus'], 'its name and id are the same');
  eq('agentTower' in m || 'agentPlus' in m, false, 'it carries no field Agent Tower or Agent Plus reads to take it as a source');
  eq(Object.keys(m.contributes || {}), ['configuration'], 'it contributes the settings only: no commands, menus, key bindings or views');
  eq(m.scripts, { 'vscode:uninstall': 'node ./uninstall.js' }, 'VS Code runs the uninstall hook when it deletes the folder');
  const was = JSON.parse(fs.readFileSync(path.join(root, 'test', 'fixtures', 'settings-1.28.1.json'), 'utf8'));
  const now = m.contributes.configuration;
  const plain = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, Object.fromEntries(Object.entries(v)
    .filter(([kk]) => kk !== 'markdownDescription' && kk !== 'description'))]));
  eq(now.title, was.title, 'the settings keep their title');
  eq(plain(now.properties), was.properties, 'every setting of 1.28.1 is declared with the same key, type, values, default and scope');
  eq(Object.values(now.properties).every((p) => /now part of Agent Tower/.test(p.markdownDescription || p.description || '')), true,
    'each setting says it is no longer used here');

  const pack = require(path.join(root, 'build', 'pack-vsix.js'));
  const listed = fs.readFileSync(path.join(root, 'build', 'pack.sh'), 'utf8').match(/"\$root" (.+)$/m)[1].split(/\s+/);
  eq(listed, ['package.json', 'extension.js', 'uninstall.js', 'src', 'images', 'README.md'], 'the package holds the extension, its modules, the icon and the README');
  const shipped = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else shipped.push(r); } };
  walk(path.join(root, 'src'), 'src');
  walk(path.join(root, 'images'), 'images');
  const rules = pack.ignoreRules(root);
  eq(shipped.filter((f) => !pack.ignored(rules, f)).sort(), ['images/icon.png', 'src/appserver.js', 'src/cleanup.js', 'src/codex-restore.js',
    'src/context-window-removal.js', 'src/files.js', 'src/installed-copies.js', 'src/plugin-removal.js', 'src/uninstall-plan.js', 'src/update-hold-pin.js'],
    'of src/ and images/ it ships the cleanup modules and the icon');
  /* Every module the two entry points load is shipped. */
  const seen = new Set();
  const follow = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, rel] of fs.readFileSync(file, 'utf8').matchAll(/require\('(\.{1,2}\/[^']+)'\)/g)) {
      const p = path.resolve(path.dirname(file), rel);
      follow(fs.existsSync(p) ? p : `${p}.js`);
    }
  };
  follow(path.join(root, 'extension.js'));
  follow(path.join(root, 'uninstall.js'));
  const loaded = [...seen].map((f) => path.relative(root, f).split(path.sep).join('/')).filter((f) => f !== 'package.json').sort();
  eq(loaded.filter((f) => f !== 'extension.js' && f !== 'uninstall.js' && !shipped.includes(f) || pack.ignored(rules, f)), [],
    'every module extension.js and uninstall.js load is in the package', loaded.join(', '));
};
