// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Puts the stand-in codex program (test/fixtures/fake-codex.js) where src/appserver.js codexBinary looks for the one
 * the Codex extension ships, bin/<platform>-<arch>/codex, and gives a Codex home a configuration through it. POSIX
 * only: the program is a shell script.
 */
const fs = require('fs');
const path = require('path');
const fake = require('./fixtures/fake-codex');

const supported = process.platform !== 'win32';

/** Makes `codexDir`/bin/<platform>/codex start the fake; returns its path. */
function install(codexDir) {
  const arch = { x64: 'x86_64', arm64: 'aarch64' }[process.arch] || process.arch;
  const plat = { linux: 'linux', darwin: 'macos' }[process.platform] || process.platform;
  const bin = path.join(codexDir, 'bin', `${plat}-${arch}`);
  fs.mkdirSync(bin, { recursive: true });
  const exe = path.join(bin, 'codex');
  fs.writeFileSync(exe, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(__dirname, 'fixtures', 'fake-codex.js'))} "$@"\n`, { mode: 0o755 });
  return exe;
}

/** The configuration earlier releases and Agent Tower leave: Codex Plus's plugin, its marketplace and the trust in its
    hooks, Agent Tower's the same, and values of the user's. */
const SAMPLE = () => ({
  model: 'gpt-6.2-sol',
  model_context_window: 872000,
  plugins: { 'agent-work-plan@codex-plus': { enabled: true }, 'agent-work-plan@agent-tower': { enabled: true }, 'linter@my-market': { enabled: true } },
  marketplaces: { 'codex-plus': { source: '/x/globalStorage/xnervwang.codex-plus/marketplace' }, 'agent-tower': { source: '/x/.agent-tower/marketplace/codex' },
    'my-market': { source: '/x/my-market' } },
  hooks: { state: {
    'agent-work-plan@codex-plus:hooks/hooks.json:stop:0:0': { trusted_hash: 'sha256:aa' },
    'agent-work-plan@codex-plus:hooks/hooks.json:user_prompt_submit:0:0': { trusted_hash: 'sha256:bb' },
    'agent-work-plan@agent-tower:hooks/hooks.json:stop:0:0': { trusted_hash: 'sha256:cc' },
  } },
  skills: { max_context_tokens: 5000 },
});

/** Writes `state` as the configuration of `home`, as the fake keeps it. */
function seed(home, state = SAMPLE()) {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'fake-config.json'), JSON.stringify(state, null, 1));
  fs.writeFileSync(path.join(home, 'config.toml'), fake.toToml(state));
}
const state = (home) => JSON.parse(fs.readFileSync(path.join(home, 'fake-config.json'), 'utf8'));
const requests = (home) => { try { return fs.readFileSync(path.join(home, 'fake-codex.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (_) { return []; } };

module.exports = { supported, install, SAMPLE, seed, state, requests };
