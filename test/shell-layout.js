// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A machine as earlier releases leave it, for the checks of the activation and the uninstall hook: an extensions folder
 * with this extension, two Codex versions patched (the earlier one marked for deletion, as after VS Code updated Codex),
 * Codex pinned with the record of the pin, a Codex home whose config.toml registers Codex Plus's plugin beside Agent
 * Tower's and holds the context window written for codexPlus.contextWindow, and the extension's own data in the places
 * Agent Tower carries it from. hash() of a folder tells whether any byte under it changed.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const c = require('./codex-folder');
const fake = require('./fake-codex-install');
const pins = require('../src/update-hold-pin');

const PLUS = 'xnervwang.codex-plus';
const CODEX = 'openai.chatgpt';
const NOW = '26.1215.22330', BEFORE = '26.1209.32027';
const WRITTEN = { value: 872000, model: 'gpt-6.2-sol', key: 'gpt-6.2-sol', text: '1.05M' };

function hash(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d, rel) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const e of list.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) { h.update(`d${r}\0`); walk(path.join(d, e.name), r); } else h.update(`f${r}\0`).update(fs.readFileSync(path.join(d, e.name))).update('\0');
    }
  };
  walk(dir, '');
  return h.digest('hex');
}

/* `root`: an empty folder. `copyFrom`: the repository, whose shipped files go into this extension's folder. */
function build(root, copyFrom) {
  const home = path.join(root, 'home');
  const exts = path.join(home, '.vscode-server', 'extensions');
  const self = path.join(exts, `${PLUS}-1.29.0`);
  fs.mkdirSync(self, { recursive: true });
  for (const f of ['package.json', 'extension.js', 'uninstall.js']) fs.copyFileSync(path.join(copyFrom, f), path.join(self, f));
  fs.cpSync(path.join(copyFrom, 'src'), path.join(self, 'src'), { recursive: true });
  const now = path.join(exts, `${CODEX}-${NOW}-linux-x64`), before = path.join(exts, `${CODEX}-${BEFORE}-linux-x64`);
  c.make(now, NOW, 'now'); c.make(before, BEFORE, 'before');
  const binary = fake.install(now);
  const clean = { now: c.snapshot(now), before: c.snapshot(before) };
  c.patch(now); c.patch(before);
  fs.writeFileSync(path.join(exts, '.obsolete'), JSON.stringify({ [path.basename(before)]: true }));
  const entry = (id, version, metadata) => ({ identifier: { id }, version, relativeLocation: `${id}-${version}`, metadata });
  fs.writeFileSync(path.join(exts, 'extensions.json'), JSON.stringify([
    entry(CODEX, NOW, { pinned: true, source: 'gallery', targetPlatform: 'linux-x64' }),
    entry(PLUS, '1.29.0', { source: 'gallery' }), entry('xnervwang.agent-tower', '1.1.0', { source: 'gallery' })]));
  pins.remember(exts, PLUS, CODEX, NOW);
  const codexHome = path.join(home, '.codex');
  fake.seed(codexHome);
  const plans = path.join(codexHome, 'plugins', 'data', 'agent-work-plan-codex-plus');
  fs.mkdirSync(plans, { recursive: true });
  fs.writeFileSync(path.join(plans, '019b0000-0000-7000-8000-000000000001.json'), JSON.stringify({ rows: [{ title: 'a', state: 'doing' }] }));
  fs.writeFileSync(path.join(plans, 'config.json'), '{"extensionMarkers":[]}\n');
  const copies = path.join(codexHome, 'agent-work-plan-plans-2026-12-01T00-00-00-000Z');
  fs.mkdirSync(copies);
  fs.writeFileSync(path.join(copies, '019b0000-0000-7000-8000-000000000002.json'), '{"rows":[]}');
  const cache = path.join(codexHome, 'plugins', 'cache', 'codex-plus', 'agent-work-plan', '3.1.0', '.codex-plugin');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(path.join(cache, 'plugin.json'), '{}');
  const storage = path.join(root, 'user', 'globalStorage', PLUS);
  fs.mkdirSync(path.join(storage, 'marketplace'), { recursive: true });
  fs.writeFileSync(path.join(storage, 'update-hold.json'), '{"pinned":{"version":"26.1215.22330"}}');
  fs.writeFileSync(path.join(storage, 'marketplace', 'marketplace.json'), '{}');
  const agentPlus = path.join(home, '.agent-plus');
  fs.mkdirSync(agentPlus, { recursive: true });
  fs.writeFileSync(path.join(agentPlus, 'switch.json'), '{"format":1,"parts":{}}');
  const data = { plans: hash(plans), copies: hash(copies), cache: hash(path.join(codexHome, 'plugins', 'cache')), storage: hash(storage), agentPlus: hash(agentPlus) };
  return { home, exts, self, now, before, binary, clean, codexHome, plans, copies, storage, agentPlus, data,
    dataNow: () => ({ plans: hash(plans), copies: hash(copies), cache: hash(path.join(codexHome, 'plugins', 'cache')), storage: hash(storage), agentPlus: hash(agentPlus) }),
    codexEntry: () => JSON.parse(fs.readFileSync(path.join(exts, 'extensions.json'), 'utf8')).find((e) => e.identifier.id === CODEX),
    record: () => pins.read(exts, PLUS), config: () => fake.state(codexHome) };
}

module.exports = { PLUS, CODEX, NOW, BEFORE, WRITTEN, hash, build };
