// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The model_context_window earlier releases wrote into config.toml for codexPlus.contextWindow, taken out
 * (src/context-window-removal.js) only while config.toml holds exactly the value they wrote: the one their record in the
 * global state names, or with no record the one the setting gives for the default model. Both are only read.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, note, tmp }) => {
  const w = require('../../src/context-window-removal');
  const fake = require('../fake-codex-install');
  eq([w.topLevel('model = "x"\nmodel_context_window = 872_000 # set by hand\n[profiles.p]\nmodel_context_window = 5\n', 'model_context_window'),
    w.topLevel('[profiles.p]\nmodel_context_window = 5\n', 'model_context_window'), w.topLevel('model_context_window = "big"\n', 'model_context_window')],
  [872000, 0, 0], 'only a top-level integer is read, as earlier releases wrote it; a profile\'s value is not taken for it');

  eq([w.settingValue({ 'gpt-6.2-sol': '1.05M' }, 'gpt-6.2-sol'), w.settingValue({ 'openai.gpt-6.2-sol': '512K' }, 'us.openai.gpt-6.2-sol'),
    w.settingValue({ 'my-model': '200k' }, 'my-model'), w.settingValue({ 'gpt-6.2-sol': 'big' }, 'gpt-6.2-sol'), w.settingValue({}, 'gpt-6.2-sol')],
  [921000, 384000, 200000, 0, 0], 'the value the setting gives is what earlier releases wrote: a published window less its output, other models as given');
  eq([w.modelOf('model = "gpt-5.5"\n'), w.modelOf('profile = "p"\nmodel = "gpt-5.5"\n[profiles.p]\nmodel = "gpt-6.2-sol"\n'), w.modelOf('[x]\nmodel = "y"\n')],
    ['gpt-5.5', 'gpt-6.2-sol', ''], 'the default model is the selected profile\'s, else the top-level one');

  if (!fake.supported) { note('the stand-in codex program is a shell script: the app-server checks run on Linux and macOS only'); return; }
  const binary = fake.install(tmp('codex-ext'));
  const written = { value: 872000, model: 'gpt-6.2-sol', key: 'gpt-6.2-sol', text: '1.05M' };

  const h1 = tmp('home-ours');
  fake.seed(h1);
  const frozen = JSON.stringify(written);
  const r1 = await w.removeContextWindow({ binary, home: h1, written });
  eq([r1.state, 'model_context_window' in fake.state(h1), fake.state(h1).model], ['removed', false, 'gpt-6.2-sol'],
    'the value recorded as written is taken out, and the rest of config.toml stays');
  eq(JSON.stringify(written), frozen, 'the record is not changed');
  const n = fake.requests(h1).length;
  eq([(await w.removeContextWindow({ binary, home: h1, written })).state, fake.requests(h1).length], ['none', n], 'a second run finds nothing and starts no app-server');

  const h2 = tmp('home-theirs');
  fake.seed(h2, { ...fake.SAMPLE(), model_context_window: 400000 });
  eq([(await w.removeContextWindow({ binary, home: h2, written })), fake.state(h2).model_context_window, fake.requests(h2).length],
    [{ state: 'theirs', value: 400000 }, 400000, 0], 'a value that is not the one recorded was written by someone else and stays');

  const hs = tmp('home-setting');
  fake.seed(hs, { ...fake.SAMPLE(), model_context_window: 921000 });
  const rs = await w.removeContextWindow({ binary, home: hs, written: undefined, setting: { 'gpt-6.2-sol': '1.05M' } });
  eq([rs.state, 'model_context_window' in fake.state(hs)], ['removed', false], 'with no record, the value the setting gives for the default model is taken out');
  const ht = tmp('home-setting-other');
  fake.seed(ht, { ...fake.SAMPLE(), model_context_window: 400000 });
  eq((await w.removeContextWindow({ binary, home: ht, written: undefined, setting: { 'gpt-6.2-sol': '1.05M' } })).state, 'theirs',
    'and a value the setting does not give stays');

  const h3 = tmp('home-none');
  fake.seed(h3);
  for (const rec of [undefined, { value: 0 }, {}]) {
    eq([(await w.removeContextWindow({ binary, home: h3, written: rec })).state, fake.state(h3).model_context_window], ['none', 872000],
      `with no value recorded (${JSON.stringify(rec)}) the value in config.toml stays`);
  }
  eq((await w.removeContextWindow({ binary: '', home: h3, written })).state, 'no codex', 'without a codex program it says so');
  process.env.FAKE_CODEX_FAIL = 'config/value/write';
  let r4;
  try { r4 = await w.removeContextWindow({ binary, home: h3, written }); } finally { delete process.env.FAKE_CODEX_FAIL; }
  eq([r4.state, fake.state(h3).model_context_window], ['failed', 872000], 'a write Codex refuses is reported and the value stays');
  fs.rmSync(path.join(h3, 'config.toml'));
  eq((await w.removeContextWindow({ binary, home: h3, written })).state, 'none', 'without a config.toml there is nothing to do');
};
