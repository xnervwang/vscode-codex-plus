// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The uninstall hook (uninstall.js) as VS Code starts it, on a machine as earlier releases left it
 * (test/shell-layout.js), and deactivate on an uninstall (src/uninstall-plan.js finishUninstall): the same cleanup as
 * the activation but the context window, whose record is in the global state the hook cannot read; Codex put back in
 * another editor's folder that no longer has this extension and left in one that still has it; every step safe to run
 * twice; the extension's data unchanged.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, note, tmp, root }) => {
  const L = require('../shell-layout');
  const c = require('../codex-folder');
  const fake = require('../fake-codex-install');
  const plan = require('../../src/uninstall-plan');
  if (!fake.supported) { note('the stand-in codex program is a shell script: the uninstall hook checks run on Linux and macOS only'); return; }

  const layout = L.build(tmp('machine'), root);
  /* Another editor's folder with a patched Codex and no copy of this extension, and a third with both. */
  const desktop = path.join(layout.home, '.vscode', 'extensions', 'openai.chatgpt-26.1215.22330-linux-x64');
  c.make(desktop, '26.1215.22330', 'desktop'); const cleanDesktop = c.snapshot(desktop); c.patch(desktop);
  const insiders = path.join(layout.home, '.vscode-insiders', 'extensions');
  const kept = path.join(insiders, 'openai.chatgpt-26.1215.22330-linux-x64');
  c.make(kept, '26.1215.22330', 'insiders'); c.patch(kept); const patchedKept = c.snapshot(kept);
  fs.mkdirSync(path.join(insiders, `${L.PLUS}-1.28.1`));
  const env = { PATH: path.dirname(process.execPath) + path.delimiter + '/usr/bin:/bin', HOME: layout.home, CODEX_HOME: layout.codexHome, TMPDIR: layout.home };
  const hook = () => cp.spawnSync(process.execPath, [path.join(layout.self, 'uninstall.js'), '--type=extension-post-uninstall'],
    { encoding: 'utf8', timeout: 60000, env });
  const r1 = hook();
  eq(r1.status, 0, 'the hook exits with 0', r1.stdout + r1.stderr);
  eq([c.snapshot(layout.now), c.snapshot(layout.before), c.snapshot(desktop)], [layout.clean.now, layout.clean.before, cleanDesktop],
    'it puts Codex back in its own extensions folder, every version, and in another editor\'s that no longer has this extension');
  eq(c.snapshot(kept), patchedKept, 'an editor that still has a copy of this extension keeps its Codex as that copy left it');
  eq([layout.codexEntry().metadata.pinned, layout.record()], [undefined, null], 'it takes the pin off Codex');
  const cfg = layout.config();
  eq([Object.keys(cfg.plugins), Object.keys(cfg.marketplaces)], [['agent-work-plan@agent-tower', 'linter@my-market'], ['agent-tower', 'my-market']],
    'it takes Codex Plus\'s plugin out of config.toml and leaves Agent Tower\'s');
  eq(cfg.model_context_window, 872000, 'the context window is left to the activation, which can read what was written');
  eq(layout.dataNow(), layout.data, 'the extension\'s data is unchanged to the byte');
  const said = r1.stdout;
  const r2 = hook();
  eq([r2.status, r2.stdout, c.snapshot(layout.now)], [0, '', layout.clean.now], 'run a second time it finds nothing to do and prints nothing', said + '\n---\n' + r2.stdout + r2.stderr);

  /* deactivate: an uninstall puts Codex back at once and starts the hook; an update does neither. */
  const l2 = L.build(tmp('machine-deactivate'), root);
  const spawned = [];
  const spawn = (cmd, args, opts) => { spawned.push([cmd, args, opts && opts.detached]); return { unref() {} }; };
  eq([plan.finishUninstall(l2.self, plan.IDS, spawn), spawned.length, c.snapshot(l2.now)], [false, 0, c.snapshot(l2.now)],
    'deactivate when the copy is not being uninstalled does nothing');
  fs.mkdirSync(path.join(l2.exts, `${L.PLUS}-1.30.0`));
  fs.writeFileSync(path.join(l2.exts, '.obsolete'), JSON.stringify({ [path.basename(l2.self)]: true }));
  eq([plan.finishUninstall(l2.self, plan.IDS, spawn), spawned.length], [false, 0], 'nor when a newer copy replaces it, as an update does');
  fs.rmdirSync(path.join(l2.exts, `${L.PLUS}-1.30.0`));
  eq(plan.finishUninstall(l2.self, plan.IDS, spawn), true, 'an uninstall is recognised');
  eq([c.snapshot(l2.now), c.snapshot(l2.before), spawned.length, spawned[0] && spawned[0][1][0], spawned[0] && spawned[0][2]],
    [l2.clean.now, l2.clean.before, 1, path.join(l2.self, 'uninstall.js'), true],
    'on an uninstall deactivate puts Codex back in its folder at once and starts the hook in a process of its own');
};
