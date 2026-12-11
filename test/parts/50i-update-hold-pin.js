// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The record of the pin that managing Codex's updates put on Codex, and the uninstall hook taking that pin off
 * (src/update-hold-pin.js). The file, and these checks, are the same as in Claude Code Plus.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp, root }) => {
  const pins = require('../../src/update-hold-pin');
  const PLUS = 'xnervwang.codex-plus', ID = 'openai.chatgpt';
  const entry = (version, metadata) => ({ identifier: { id: ID, uuid: '0d7e1b45-6c2a-4f1e-9b8d-3a5c7e9f1b2d' }, version,
    location: { $mid: 1, path: `/x/${ID}-${version}`, scheme: 'file' }, relativeLocation: `${ID}-${version}`, metadata });
  const other = { identifier: { id: 'xnervwang.agent-plus' }, version: '1.10.1', relativeLocation: 'xnervwang.agent-plus-1.10.1',
    metadata: { installedTimestamp: 1765400000000, pinned: true, source: 'gallery' } };
  const setup = (list) => {
    const dir = tmp('pin-exts');
    fs.writeFileSync(path.join(dir, 'extensions.json'), JSON.stringify(list));
    return dir;
  };
  const listOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'extensions.json'), 'utf8'));
  const codexMeta = (dir) => listOf(dir).find((e) => e.identifier.id === ID).metadata;

  const d1 = setup([other, entry('26.1209.22210', { installedTimestamp: 1765400000000, pinned: true, source: 'gallery', targetPlatform: 'linux-x64' })]);
  pins.remember(d1, PLUS, ID, '26.1209.22210');
  const file = path.join(d1, `.update-hold-${PLUS}.json`);
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  eq([fs.existsSync(file), rec.target, rec.version, typeof rec.at], [true, ID, '26.1209.22210', 'number'],
    'the record is a file beside extensions.json, named after this extension, with the target and the version pinned');
  const said = pins.restore({ extensionsDir: d1, plusId: PLUS, targetId: ID });
  eq([said, codexMeta(d1), listOf(d1)[0], fs.existsSync(file), fs.readdirSync(d1).sort()],
    ['unpinned openai.chatgpt 26.1209.22210, so VS Code updates it automatically again',
      { installedTimestamp: 1765400000000, source: 'gallery', targetPlatform: 'linux-x64' }, other, false, ['extensions.json']],
    'while the recorded version is installed and pinned, the uninstall hook removes the pin key as VS Code does, keeps the rest '
      + 'of the metadata and the other extensions, and deletes the record and leaves no temporary file');
  eq(pins.restore({ extensionsDir: d1, plusId: PLUS, targetId: ID }), '', 'a second run of the hook finds no record and does nothing');

  const d2 = setup([entry('26.1210.10000', { pinned: true })]);
  pins.remember(d2, PLUS, ID, '26.1209.22210');
  eq([pins.restore({ extensionsDir: d2, plusId: PLUS, targetId: ID }), codexMeta(d2), pins.read(d2, PLUS)],
    ['unpinned openai.chatgpt 26.1210.10000, so VS Code updates it automatically again', {}, null],
    'a newer version installed by hand through Update, which keeps the pin the version before had, is unpinned too');
  const d2b = setup([entry('26.1209.22210', { pinned: true })]);
  pins.remember(d2b, PLUS, ID, '26.1210.10000');
  const before2 = fs.readFileSync(path.join(d2b, 'extensions.json'), 'utf8');
  eq([pins.restore({ extensionsDir: d2b, plusId: PLUS, targetId: ID }), fs.readFileSync(path.join(d2b, 'extensions.json'), 'utf8') === before2, pins.read(d2b, PLUS)],
    ['openai.chatgpt is at 26.1209.22210, older than the 26.1210.10000 recorded; its pin is left', true, null],
    'an older version the user went back to keeps its pin; the record is deleted');

  const d3 = setup([entry('26.1209.22210', { source: 'gallery' })]);
  pins.remember(d3, PLUS, ID, '26.1209.22210');
  const before3 = fs.readFileSync(path.join(d3, 'extensions.json'), 'utf8');
  eq([pins.restore({ extensionsDir: d3, plusId: PLUS, targetId: ID }), fs.readFileSync(path.join(d3, 'extensions.json'), 'utf8') === before3, pins.read(d3, PLUS)],
    ['openai.chatgpt 26.1209.22210 is not pinned any more', true, null],
    'a pin the user already took off, by checking Auto Update, leaves extensions.json as it is');

  const d4 = setup([entry('26.1209.22210', { pinned: true })]);
  const before4 = fs.readFileSync(path.join(d4, 'extensions.json'), 'utf8');
  eq([pins.restore({ extensionsDir: d4, plusId: PLUS, targetId: ID }), fs.readFileSync(path.join(d4, 'extensions.json'), 'utf8') === before4],
    ['', true], 'without a record, as for a Codex pinned before management started, the pin is left');

  pins.remember(d4, PLUS, 'anthropic.claude-code', '2.1.330');
  eq([pins.restore({ extensionsDir: d4, plusId: PLUS, targetId: ID }), codexMeta(d4).pinned, !!pins.read(d4, PLUS)],
    ['the record is for anthropic.claude-code, not openai.chatgpt', true, true], 'a record of another target is not acted on');
  pins.forget(d4, PLUS);

  const d5 = tmp('pin-exts-broken');
  fs.writeFileSync(path.join(d5, 'extensions.json'), '[{');
  pins.remember(d5, PLUS, ID, '26.1209.22210');
  const said5 = pins.restore({ extensionsDir: d5, plusId: PLUS, targetId: ID });
  eq([/^openai\.chatgpt could not be unpinned: /.test(said5), !!pins.read(d5, PLUS)], [true, true],
    'an extensions.json that cannot be read is reported, and the record is kept for the hook\'s second run');

  pins.moved(d5, PLUS, '26.1210.10000');
  eq(pins.read(d5, PLUS).version, '26.1210.10000', 'the recorded version follows the target');
  const d6 = tmp('pin-exts-none');
  pins.moved(d6, PLUS, '26.1210.10000');
  eq(pins.read(d6, PLUS), null, 'and without a record nothing is written');

  /* The uninstall hook, run as VS Code runs it: node with the argument VS Code adds, from the extension's folder in the
     extensions folder. */
  const exts = tmp('pin-hook-exts');
  const own = path.join(exts, `${PLUS}-1.23.2`);
  fs.mkdirSync(own);
  for (const f of ['uninstall.js', 'package.json']) fs.copyFileSync(path.join(root, f), path.join(own, f));
  fs.symlinkSync(path.join(root, 'src'), path.join(own, 'src'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(path.join(exts, 'extensions.json'), JSON.stringify([entry('26.1209.22210', { pinned: true, source: 'gallery' })]));
  pins.remember(exts, PLUS, ID, '26.1209.22210');
  /* A bare environment, so the hook reaches nothing of this machine's: VSCODE_EXTENSIONS would add a real extensions
     folder to the ones it puts Codex back in. */
  const home = tmp('pin-hook-home');
  const bare = { PATH: path.dirname(process.execPath), HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'), AGENT_WORK_PLAN_HOME: path.join(home, 'plans'), TMPDIR: home, TEMP: home, TMP: home,
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local', 'share'),
    ...(process.platform === 'win32' && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) };
  const r = cp.spawnSync(process.execPath, [path.join(own, 'uninstall.js'), '--type=extension-post-uninstall'],
    { encoding: 'utf8', timeout: 30000, env: bare });
  eq([r.status, /unpinned openai\.chatgpt 26\.1209\.22210/.test(r.stdout), codexMeta(exts), pins.read(exts, PLUS)],
    [0, true, { source: 'gallery' }, null], 'the uninstall hook takes off the recorded pin in its own extensions folder', r.stdout + r.stderr);
};
