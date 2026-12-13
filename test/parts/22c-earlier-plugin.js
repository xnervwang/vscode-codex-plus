// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The take-over of the plugin Codex holds under its earlier marketplace name (src/plugin-install.js takeOverEarlier):
 * the plans move to this name's data directory and keep a link at the earlier path, the earlier plugin, marketplace,
 * load setting and hook trust go, a plugin the user set not to load stays not loaded, and the link goes a week later.
 * A stand-in codex program does what Codex does with each request, deleting a plugin's data directory with the plugin,
 * so that a move done in the wrong order would lose the plans here.
 */
const fs = require('fs');
const path = require('path');

/* A codex program that answers the installer's requests and changes config.toml, the cache and the data directories
   as Codex does. */
const FAKE_APP_SERVER = `'use strict';
const fs = require('fs');
const path = require('path');
const home = process.env.CODEX_HOME;
const log = path.join(home, 'fake-codex-requests.jsonl');
const config = path.join(home, 'config.toml');
const dropBlock = (header) => {
  let lines = [];
  try { lines = fs.readFileSync(config, 'utf8').split('\\n'); } catch (_) { return; }
  const out = [];
  let skip = false;
  for (const l of lines) {
    if (l.trim().startsWith('[')) skip = l.trim() === header;
    if (!skip) out.push(l);
  }
  fs.writeFileSync(config, out.join('\\n'));
};
let buf = '';
const answer = (id, result) => process.stdout.write(JSON.stringify({ id, result }) + '\\n');
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id === undefined) continue;
    fs.appendFileSync(log, JSON.stringify({ method: msg.method, params: msg.params || null }) + '\\n');
    const p = msg.params || {};
    if (msg.method === 'marketplace/add') answer(msg.id, { installedRoot: p.source });
    else if (msg.method === 'marketplace/remove') { dropBlock('[marketplaces.' + p.marketplaceName + ']'); answer(msg.id, {}); }
    else if (msg.method === 'plugin/uninstall') {
      const [plugin, market] = p.pluginId.split('@');
      fs.rmSync(path.join(home, 'plugins', 'cache', market, plugin), { recursive: true, force: true });
      fs.rmSync(path.join(home, 'plugins', 'data', plugin + '-' + market), { recursive: true, force: true });
      dropBlock('[plugins.' + JSON.stringify(p.pluginId) + ']');
      answer(msg.id, {});
    } else if (msg.method === 'plugin/install') {
      const stage = path.dirname(path.dirname(path.dirname(p.marketplacePath)));
      const plugin = path.join(stage, p.pluginName);
      const version = JSON.parse(fs.readFileSync(path.join(plugin, '.codex-plugin', 'plugin.json'), 'utf8')).version;
      const into = path.join(home, 'plugins', 'cache', 'codex-plus', p.pluginName, version);
      fs.mkdirSync(path.dirname(into), { recursive: true });
      fs.cpSync(plugin, into, { recursive: true });
      fs.mkdirSync(path.join(home, 'plugins', 'data', p.pluginName + '-codex-plus'), { recursive: true });
      answer(msg.id, {});
    } else if (msg.method === 'config/batchWrite') {
      for (const e of p.edits || []) if (e.value === null) dropBlock('[' + e.keyPath + ']');
      answer(msg.id, { status: 'ok' });
    } else answer(msg.id, {});
  }
});
`;

module.exports = async ({ note, eq, tmp }) => {
  const pi = require('../../src/plugin-install');

  const PLAN = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a90.json';
  const earlierHome = (label) => {
    const home = tmp(label);
    const earlierCache = path.join(pi.earlierCacheDir(home), '1.0.0', '.codex-plugin');
    fs.mkdirSync(earlierCache, { recursive: true });
    fs.writeFileSync(path.join(earlierCache, 'plugin.json'), '{"name":"agent-work-plan","version":"1.0.0"}\n');
    fs.mkdirSync(path.join(pi.earlierPlanDir(home), 'shared'), { recursive: true });
    fs.writeFileSync(path.join(pi.earlierPlanDir(home), PLAN), '{"rows":[]}\n');
    fs.writeFileSync(path.join(pi.earlierPlanDir(home), 'shared', 'kept.txt'), 'kept\n');
    fs.writeFileSync(path.join(home, 'config.toml'), [`[marketplaces.${pi.EARLIER_MARKETPLACE}]`, 'source = "/stage"',
      `[plugins.${JSON.stringify(pi.EARLIER_ID)}]`, 'enabled = false',
      `[hooks.state."${pi.EARLIER_ID}:hooks/hooks.json:stop:0:0"]`, 'trusted_hash = "abc"', '[projects."/w"]', 'trust_level = "trusted"', ''].join('\n'));
    return home;
  };

  /* ── the move itself, on every system: on Windows the link is a directory junction ── */
  const moving = earlierHome('earlier-move');
  eq(pi.moveEarlierData(moving), 'linked', 'the earlier data directory moves to this name\'s, and a link is left at the earlier path');
  eq([fs.lstatSync(pi.earlierPlanDir(moving)).isSymbolicLink(), fs.readFileSync(path.join(pi.earlierPlanDir(moving), PLAN), 'utf8')],
    [true, '{"rows":[]}\n'], 'the plans read the same through the link');
  const at = JSON.parse(fs.readFileSync(path.join(pi.planDir(moving), pi.MOVED_FILE), 'utf8')).at;
  eq(pi.dropEarlierLink(moving, at + 1000), false, 'Codex holding the earlier plugin still keeps the link');
  fs.rmSync(path.join(moving, 'plugins', 'cache'), { recursive: true, force: true });
  fs.writeFileSync(path.join(moving, 'config.toml'), '');
  eq([pi.dropEarlierLink(moving, at + 1000), pi.dropEarlierLink(moving, at + pi.LINK_MS + 1000), fs.existsSync(pi.earlierPlanDir(moving)),
    fs.existsSync(path.join(pi.planDir(moving), PLAN))], [false, true, false, true], 'the link stays a week after the move and then goes, the plans with it untouched');

  /* ── a data directory under this name already there ── */
  const both = earlierHome('earlier-and-new');
  fs.mkdirSync(pi.planDir(both), { recursive: true });
  const older = path.join(pi.planDir(both), PLAN);
  fs.writeFileSync(older, '{"rows":["older"]}\n');
  fs.utimesSync(older, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  fs.writeFileSync(path.join(pi.planDir(both), 'only-new.json'), '{}\n');
  eq(pi.moveEarlierData(both), 'linked', 'with both folders there, the earlier one is merged in and a link left');
  eq([fs.readFileSync(older, 'utf8'), fs.existsSync(path.join(pi.planDir(both), 'only-new.json')), fs.existsSync(path.join(pi.planDir(both), 'shared', 'kept.txt'))],
    ['{"rows":[]}\n', true, true], 'of two plans of one conversation the later is kept, and nothing of either folder is lost');
  eq(pi.moveEarlierData(both), 'none', 'moving again finds only the link, and does nothing');

  /* ── the earlier plugin back beside this one ── */
  const again = earlierHome('earlier-again');
  const cache = path.join(pi.cacheDir(again), pi.pluginVersion(), '.codex-plugin');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'plugin.json'), '{}\n');
  eq(pi.installState(again).why, 'earlier name', 'this plugin installed while Codex holds the earlier one too is not current, so the earlier one is taken over');

  if (process.platform === 'win32') { note('the stand-in codex is a shell script, so the take-over inside an install is not run on Windows'); return; }
  const bin = tmp('fake-codex-earlier');
  fs.writeFileSync(path.join(bin, 'app-server.js'), FAKE_APP_SERVER);
  const codex = path.join(bin, 'codex');
  fs.writeFileSync(codex, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(bin, 'app-server.js'))}\n`);
  fs.chmodSync(codex, 0o755);

  const home = earlierHome('earlier-home');
  eq([pi.earlierHeld(home), pi.installState(home).why], [true, 'not installed'], 'a Codex holding only the earlier plugin has nothing of this name installed');
  const prev = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    await pi.install({ binary: codex, home, stage: tmp('stage-earlier'), load: 'keep' });
  } finally { if (prev === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = prev; }
  const asked = fs.readFileSync(path.join(home, 'fake-codex-requests.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const methods = asked.filter((r) => r.method !== 'initialize').map((r) => r.method + (r.params && r.params.pluginId ? ` ${r.params.pluginId}` : '') + (r.params && r.params.marketplaceName ? ` ${r.params.marketplaceName}` : ''));
  eq(methods.slice(0, 2), [`plugin/uninstall ${pi.EARLIER_ID}`, `marketplace/remove ${pi.EARLIER_MARKETPLACE}`],
    'the install first removes the earlier plugin and its marketplace');
  eq([methods.indexOf('marketplace/add') > 2, methods.includes('plugin/install')], [true, true], 'and then installs this one');
  eq(fs.existsSync(path.dirname(pi.earlierCacheDir(home))), false, 'the earlier marketplace\'s folder in Codex\'s cache, which Codex leaves empty, goes too');
  eq([fs.readFileSync(path.join(pi.planDir(home), PLAN), 'utf8'), fs.readFileSync(path.join(pi.planDir(home), 'shared', 'kept.txt'), 'utf8')],
    ['{"rows":[]}\n', 'kept\n'], 'the plans and the rest of the earlier data directory are in this name\'s, though Codex deleted the earlier plugin\'s data');
  const link = pi.earlierPlanDir(home);
  eq([fs.lstatSync(link).isSymbolicLink(), fs.readFileSync(path.join(link, PLAN), 'utf8')], [true, '{"rows":[]}\n'],
    'the earlier path is a link to the same plans, for hooks a conversation started before the move still runs');
  const config = fs.readFileSync(path.join(home, 'config.toml'), 'utf8');
  eq([pi.earlierHeld(home), config.includes(pi.EARLIER_MARKETPLACE), config.includes('[projects."/w"]')], [false, false, true],
    'config.toml keeps nothing of the earlier plugin: no marketplace, no load setting, no trust in its hooks; the rest stays');
  const loadEdit = asked.filter((r) => r.method === 'config/batchWrite').flatMap((r) => r.params.edits).find((e) => e.keyPath === `plugins.${JSON.stringify(pi.PLUGIN_ID)}.enabled`);
  eq(loadEdit && loadEdit.value, false, 'the earlier plugin was set not to load, so this one is installed not loaded');

  const moved = JSON.parse(fs.readFileSync(path.join(pi.planDir(home), pi.MOVED_FILE), 'utf8')).at;
  eq([pi.dropEarlierLink(home, moved + pi.LINK_MS - 1000), fs.existsSync(link)], [false, true], 'the link stays for a week after the move');
  eq([pi.dropEarlierLink(home, moved + pi.LINK_MS + 1000), fs.existsSync(link), fs.existsSync(path.join(pi.planDir(home), PLAN))], [true, false, true],
    'and then goes, with the plans left where they are');

};
