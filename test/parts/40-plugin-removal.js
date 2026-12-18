// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The work plan plugin taken out of Codex's config.toml (src/plugin-removal.js) through a stand-in app-server
 * (test/fixtures/fake-codex.js) that src/appserver.js starts as it starts Codex's: only Codex Plus's entries go, Agent
 * Tower's and the user's stay, nothing outside config.toml is touched, and with nothing of ours left no app-server is
 * started at all.
 */
const fs = require('fs');
const path = require('path');

const main = async ({ eq, note, tmp }) => {
  const p = require('../../src/plugin-removal');
  const fake = require('../fake-codex-install');

  eq(p.editsFor(fake.SAMPLE()).map((e) => e.keyPath), ['plugins."agent-work-plan@codex-plus"', 'marketplaces."codex-plus"',
    'hooks.state."agent-work-plan@codex-plus:hooks/hooks.json:stop:0:0"', 'hooks.state."agent-work-plan@codex-plus:hooks/hooks.json:user_prompt_submit:0:0"'],
  'the edits name Codex Plus\'s plugin, its marketplace and the trust in its hooks, and nothing of Agent Tower\'s');
  const shared = fake.SAMPLE();
  shared.plugins['other@codex-plus'] = { enabled: true };
  eq(p.editsFor(shared).map((e) => e.keyPath).includes('marketplaces."codex-plus"'), false,
    'a marketplace another listed plugin comes from stays');
  const earlier = { plugins: { 'agent-work-plan@codex-extras': { enabled: false } }, marketplaces: { 'codex-extras': { source: '/x' } },
    hooks: { state: { 'agent-work-plan@codex-extras:hooks/hooks.json:stop:0:0': {} } } };
  eq(p.editsFor(earlier).length, 3, 'the plugin under the earlier name, Codex Extras, goes the same way');
  eq(p.editsFor({}), [], 'an empty configuration needs no edit');

  if (!fake.supported) { note('the stand-in codex program is a shell script: the app-server checks run on Linux and macOS only'); return; }
  const codex = tmp('codex-ext');
  const binary = fake.install(codex);
  const home = tmp('codex-home');
  fake.seed(home);
  const data = path.join(home, 'plugins', 'data', 'agent-work-plan-codex-plus');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, '019b0000-0000-7000-8000-000000000001.json'), '{"rows":[]}');
  const cache = path.join(home, 'plugins', 'cache', 'codex-plus', 'agent-work-plan', '3.1.0', '.codex-plugin');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'plugin.json'), '{}');
  const r1 = await p.removePlugin({ binary, home });
  const after = fake.state(home);
  eq([r1.state, r1.left], ['removed', []], 'the entries are taken out', JSON.stringify(r1));
  eq([Object.keys(after.plugins), Object.keys(after.marketplaces), Object.keys(after.hooks.state)],
    [['agent-work-plan@agent-tower', 'linter@my-market'], ['agent-tower', 'my-market'], ['agent-work-plan@agent-tower:hooks/hooks.json:stop:0:0']],
    'Agent Tower\'s plugin, marketplace and hook trust stay, and so does the user\'s plugin');
  eq([after.model, after.model_context_window, after.skills], ['gpt-6.2-sol', 872000, { max_context_tokens: 5000 }], 'and the rest of config.toml is as it was');
  eq([fs.readdirSync(data), fs.existsSync(path.join(cache, 'plugin.json'))], [['019b0000-0000-7000-8000-000000000001.json'], true],
    'the plugin\'s data folder and its copy in Codex\'s cache are not touched');
  const writes = fake.requests(home).filter((q) => q.method !== 'initialize' && q.method !== 'initialized');
  eq(writes.map((q) => q.method), ['config/read', 'config/batchWrite', 'config/read'], 'it reads the configuration, writes once under Codex\'s lock and reads it back');
  eq(writes.some((q) => /uninstall|remove/.test(q.method)), false, 'Codex\'s plugin/uninstall and marketplace/remove are not used');
  const n = fake.requests(home).length;
  eq([(await p.removePlugin({ binary, home })).state, fake.requests(home).length], ['none', n], 'run again it finds nothing and starts no app-server');

  const home2 = tmp('codex-home-none');
  fake.seed(home2, { model: 'gpt-6.2-sol', plugins: { 'agent-work-plan@agent-tower': { enabled: true } } });
  eq([(await p.removePlugin({ binary, home: home2 })).state, fake.requests(home2).length], ['none', 0], 'a config.toml with nothing of ours starts no app-server');
  eq((await p.removePlugin({ binary, home: tmp('codex-home-empty') })).state, 'none', 'without a config.toml there is nothing to do');

  const home3 = tmp('codex-home-nocodex');
  fake.seed(home3);
  eq((await p.removePlugin({ binary: '', home: home3 })).state, 'no codex', 'without a codex program nothing is written and it says so');
  eq(fake.state(home3), fake.SAMPLE(), 'and config.toml is as it was');

  const home4 = tmp('codex-home-refused');
  fake.seed(home4);
  process.env.FAKE_CODEX_FAIL = 'config/batchWrite';
  let r4;
  try { r4 = await p.removePlugin({ binary, home: home4 }); } finally { delete process.env.FAKE_CODEX_FAIL; }
  eq([r4.state, r4.left.length, /refused by the fake/.test(r4.why || '')], ['partly', 4, true], 'a write Codex refuses leaves the entries, listed, with Codex\'s answer');
  eq((await p.removePlugin({ binary, home: home4 })).state, 'removed', 'and the next run takes them out');

  const r5 = await p.removePlugin({ binary: path.join(codex, 'no-such-program'), home: home4 + '-x' });
  eq(r5.state, 'none', 'a missing config.toml is checked before the program is started');
  const home6 = tmp('codex-home-badbin');
  fake.seed(home6);
  const r6 = await p.removePlugin({ binary: path.join(codex, 'no-such-program'), home: home6 });
  eq(r6.state, 'failed', 'a codex program that does not start is reported, not thrown');
};

/* The link at the data folder's earlier name. */
const link = async ({ eq, tmp }) => {
  const p = require('../../src/plugin-removal');
  const home = tmp('link-home');
  const data = path.join(home, 'plugins', 'data');
  const mine = path.join(data, 'agent-work-plan-codex-plus'), earlier = path.join(data, 'agent-work-plan-codex-extras');
  fs.mkdirSync(mine, { recursive: true });
  fs.writeFileSync(path.join(mine, 'plan.json'), '{}');
  fs.symlinkSync(mine, earlier, process.platform === 'win32' ? 'junction' : 'dir');
  const now = Date.now();
  fs.writeFileSync(path.join(mine, 'moved-from-earlier-name.json'), JSON.stringify({ at: now - 24 * 3600 * 1000 }));
  eq([p.dropEarlierLink(home, now), fs.existsSync(earlier)], ['', true], 'a link made less than seven days ago stays');
  fs.writeFileSync(path.join(home, 'config.toml'), '[plugins."agent-work-plan@codex-extras"]\nenabled = true\n');
  eq(p.dropEarlierLink(home, now + p.LINK_MS), '', 'and so does one while config.toml registers the plugin under the earlier name');
  fs.writeFileSync(path.join(home, 'config.toml'), '');
  eq([p.dropEarlierLink(home, now + p.LINK_MS), fs.existsSync(earlier), fs.readdirSync(mine).sort()],
    [earlier, false, ['moved-from-earlier-name.json', 'plan.json']], 'seven days on the link goes, and the plans and the record of the move stay');
  fs.mkdirSync(earlier);
  eq([p.dropEarlierLink(home, now + p.LINK_MS), fs.existsSync(earlier)], ['', true], 'a real folder at the earlier name is never removed');
};

module.exports = async (h) => { await main(h); await link(h); };
