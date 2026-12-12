// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The model file of a conversation for a supervisor, and setModel (src/model-file.js).
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp }) => {
  const mf = require('../../src/model-file');
  const id = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a50';

  const applied = (model, effort) => JSON.stringify({ type: 'event_msg', payload: { type: 'thread_settings_applied', thread_id: id,
    thread_settings: { model, model_provider_id: 'openai', reasoning_effort: effort } } });
  const turn = (model, effort) => JSON.stringify({ type: 'turn_context', payload: { turn_id: 't1', model, effort, summary: 'none' } });
  const user = JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } });
  eq([mf.lastSettings([applied('gpt-6.1-sol', 'ultra'), turn('gpt-6.1-sol', 'ultra'), user].join('\n')),
    mf.lastSettings([turn('gpt-6-luna', 'low'), applied('gpt-6.2-sol', 'high'), user].join('\n')), mf.lastSettings(user)],
  [{ model: 'gpt-6.1-sol', effort: 'ultra' }, { model: 'gpt-6.2-sol', effort: 'high' }, null],
  'a rollout\'s last settings are its last thread_settings_applied event or turn_context; a rollout with neither has none');

  const listed = { data: [
    { model: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', hidden: false, defaultReasoningEffort: 'low',
      supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }] },
    { model: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol', hidden: false, defaultReasoningEffort: 'medium',
      supportedReasoningEfforts: [{ reasoningEffort: 'medium' }, { reasoningEffort: 'ultra' }] },
    { model: 'gpt-internal', displayName: 'Internal', hidden: true, supportedReasoningEfforts: [] },
  ] };
  const choices = mf.choicesOf(listed);
  eq(choices.map((c) => [c.model, c.label, c.efforts.join('/')]), [['gpt-6.3-astra', 'GPT-6.3-Astra', 'low/medium/high'], ['gpt-6.1-sol', 'GPT-6.1-Sol', 'medium/ultra']],
    'the choices are model/list\'s models less the hidden ones, labelled by displayName, with their efforts in its order');
  eq([(mf.choiceFor(choices, 'global.openai.gpt-6.1-sol') || {}).model, mf.choiceFor(choices, 'gpt-9')], ['gpt-6.1-sol', null],
    'a model named with a provider\'s prefix is found by its name without it');

  const now = { model: 'gpt-6.1-sol', effort: 'ultra' };
  eq(mf.decide(now, { model: 'gpt-6.3-astra', effort: 'high' }, choices), { outcome: 'set', model: 'gpt-6.3-astra', effort: 'high' },
    'a request for a model and an effort Codex lists for it is set');
  eq(mf.decide(now, { effort: 'medium' }, choices), { outcome: 'set', model: 'gpt-6.1-sol', effort: 'medium' }, 'an effort on its own keeps the model');
  eq(mf.decide(now, { model: 'gpt-6.3-astra' }, choices), { outcome: 'set', model: 'gpt-6.3-astra', effort: 'low' },
    'a model on its own takes its default effort when it lacks the current one');
  eq([mf.decide(now, { model: 'gpt-6.1-sol', effort: 'ultra' }, choices).outcome, mf.decide(now, { model: 'gpt-9' }, choices).outcome,
    mf.decide(now, { effort: 'low' }, choices).outcome, mf.decide(now, {}, choices).outcome], ['unchanged', 'refused', 'refused', 'refused'],
  'asking for the current settings changes nothing, and a model or effort Codex does not list is refused, as is an empty request');
  eq(mf.decide(now, { model: 'gpt-9', effort: 'x' }, null), { outcome: 'set', model: 'gpt-9', effort: 'x' }, 'with no list from Codex, any model and effort are taken');
  eq(/takes the efforts medium, ultra, not low/.test(mf.decide(now, { effort: 'low' }, choices).reason), true, 'a refusal names the efforts the model takes');

  /* A window's model files, with a stand-in app-server. */
  const dir = tmp('model-files');
  const rollout = path.join(dir, 'rollout.jsonl');
  fs.writeFileSync(rollout, [applied('gpt-6.1-sol', 'ultra'), user, ''].join('\n'));
  const sent = [];
  const told = [];
  let shown = [id];
  let updateFails = false;
  const ask = async (method, params) => {
    sent.push([method, params]);
    if (method === 'model/list') return { outcome: 'done', result: listed };
    if (method === 'thread/settings/update') return updateFails ? { outcome: 'failed', reason: 'thread not loaded' } : { outcome: 'done', result: {} };
    return { outcome: 'failed', reason: 'unknown' };
  };
  let clock = 1765555200000;
  const files = mf.createModelFiles({ dir: () => dir, ask, shownHere: () => shown, rolloutOf: () => rollout, titleOf: () => 'Port the importer',
    notify: (n) => told.push(n), now: () => clock });
  const file = path.join(dir, `${id}.model.json`);
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  await files.pass(true);
  const first = read();
  eq([first.format, first.agent, first.model, first.label, first.effort, first.choices.length, first.change, first.writtenAt],
    [1, 'codex', 'gpt-6.1-sol', 'GPT-6.1-Sol', 'ultra', 2, undefined, clock],
    'a conversation shown here gets <session id>.model.json with its model, label, effort and choices, from its rollout and model/list');
  clock += 1000;
  const again = await files.update(id);
  eq([again.written, read().writtenAt], [false, first.writtenAt], 'an unchanged file is not written again');

  files.heard('thread/settings/updated', { threadId: id, threadSettings: { model: 'gpt-6.3-astra', effort: 'medium' } });
  await new Promise((r) => setTimeout(r, 50));
  eq([read().model, read().effort], ['gpt-6.3-astra', 'medium'], 'a change Codex reports (the user\'s pick) is written at once');

  const by = { key: 'codex:0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51', title: 'Plus supervisor' };
  sent.length = 0;
  clock += 1000;
  const r1 = await files.setModel(id, { model: 'gpt-6.1-sol', effort: 'medium', by, shown: true });
  const set1 = read();
  eq([r1.outcome, r1.model, r1.effort, r1.label, r1.from, sent.filter(([m]) => m === 'thread/settings/update').map(([, p]) => p)],
    ['set', 'gpt-6.1-sol', 'medium', 'GPT-6.1-Sol', { model: 'gpt-6.3-astra', effort: 'medium' }, [{ threadId: id, model: 'gpt-6.1-sol', effort: 'medium' }]],
    'setModel on a shown conversation sends thread/settings/update, answers set and reports the settings before');
  eq([set1.model, set1.effort, set1.change && set1.change.by, set1.change && set1.change.byTitle, set1.change && set1.change.from],
    ['gpt-6.1-sol', 'medium', by.key, 'Plus supervisor', { model: 'gpt-6.3-astra', effort: 'medium' }],
    'and the model file has the change: who asked, and the model and effort before');
  eq(told, [{ supervisor: 'Plus supervisor', title: 'Port the importer', label: 'GPT-6.1-Sol', effort: 'medium' }], 'and the window is told');
  eq((await files.setModel(id, { model: 'gpt-6.1-sol', effort: 'medium', by, shown: true })).outcome, 'unchanged', 'the same again is unchanged');
  const refused = await files.setModel(id, { model: 'gpt-9', by, shown: true });
  eq([refused.outcome, /can switch to gpt-6\.3-astra, gpt-6\.1-sol/.test(refused.reason)], ['refused', true], 'a model Codex does not list is refused with the ones it has');

  files.heard('thread/settings/updated', { threadId: id, threadSettings: { model: 'gpt-6.3-astra', effort: 'low' } });
  await new Promise((r) => setTimeout(r, 50));
  eq([read().model, read().change], ['gpt-6.3-astra', undefined], 'once the user picks something else the change is dropped from the file');

  /* A conversation no window shows: the choice is kept and sent when one does. */
  shown = [];
  told.length = 0;
  updateFails = true;
  sent.length = 0;
  const r2 = await files.setModel(id, { model: 'gpt-6.1-sol', effort: 'ultra', by, shown: false });
  const pending = path.join(dir, `${id}.model-pending.json`);
  eq([r2.outcome, fs.existsSync(pending), sent.filter(([m]) => m === 'thread/settings/update').length, read().model, read().effort, told.length],
    ['set', true, 0, 'gpt-6.1-sol', 'ultra', 0],
    'setModel on a conversation no window shows keeps the choice beside its plan, answers set, writes it into the model file, and tells no window yet');
  shown = [id];
  updateFails = false;
  await files.pass(true);
  eq([fs.existsSync(pending), sent.filter(([m]) => m === 'thread/settings/update').map(([, p]) => p), told.length, read().change && read().change.by],
    [false, [{ threadId: id, model: 'gpt-6.1-sol', effort: 'ultra' }], 1, by.key],
    'once a window here shows it, the kept choice is sent and its file deleted, and that window shows the notice');
};
