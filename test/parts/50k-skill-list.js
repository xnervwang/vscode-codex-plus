// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The skill list of a conversation written for skill search (src/skill-list.js): Codex's budget and line cost, which
 * skills count, the judgement of whether Codex's own list fits, and the file written beside the work plan.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp }) => {
  const sl = require('../../src/skill-list');

  eq([sl.budgetOf({ maxContextTokens: 20000 }), sl.budgetOf({ maxContextTokens: 3000, contextWindow: 272000 }), sl.budgetOf({ contextWindow: 272000 }),
    sl.budgetOf({ contextWindow: 10 }), sl.budgetOf({})], [10000, 3000, 5440, 1, null],
  'the budget is skills.max_context_tokens up to 10000, else 2% of the context window (at least 1), else not known');

  const long = 'x'.repeat(1030);
  eq([[...sl.capped(long)].length, sl.capped(long).endsWith('...'), sl.capped('short')], [1024, true, 'short'],
    'a description longer than 1024 characters is cut to 1021 and "..."');
  eq([sl.lineCost('a', 'b', '/s/SKILL.md'), sl.lineCost('名', '說明', '/s/SKILL.md')],
    [Math.ceil(Buffer.byteLength('- a: b (file: /s/SKILL.md)\n') / 4), Math.ceil(Buffer.byteLength('- 名: 說明 (file: /s/SKILL.md)\n') / 4)],
    'a line costs its UTF-8 bytes, newline included, over four, rounded up');

  const there = new Set(['/k/a/SKILL.md', '/k/b/SKILL.md', '/k/off/SKILL.md', '/k/c/README.md']);
  const entry = { cwd: '/w', errors: [], skills: [
    { name: 'a', description: 'Does a.', path: '/k/a/SKILL.md', enabled: true },
    { name: 'plug:b', description: 'Does b.', path: '/k/b/SKILL.md', enabled: true },
    { name: 'off', description: 'Off.', path: '/k/off/SKILL.md', enabled: false },
    { name: 'gone', description: 'No file.', path: '/k/gone/SKILL.md', enabled: true },
    { name: 'readme', description: 'Not a skill file.', path: '/k/c/README.md', enabled: true },
    { name: 'rel', description: 'Relative.', path: 'k/rel/SKILL.md', enabled: true },
  ] };
  const usable = sl.usable(entry, (f) => there.has(f));
  eq(usable.map((s) => s.name), ['a', 'plug:b'], 'only enabled skills with an absolute path to an existing SKILL.md count');

  const omitted = sl.judge(usable, {}, 272000);
  eq([omitted.fits, /omit_skill_descriptions is on/.test(omitted.why)], [false, true],
    'with Codex\'s default config (omit_skill_descriptions on) the list does not fit: the model gets names and paths only');
  eq(sl.judge(usable, { features: { omit_skill_descriptions: true } }, null).fits, false, 'and the same with the feature on and no window known');
  const off = { features: { omit_skill_descriptions: false } };
  const fits = sl.judge(usable, off, 272000);
  eq([fits.fits, /of Codex's 5440 tokens/.test(fits.why)], [true, true], 'with descriptions on and lines within 2% of the window, it fits');
  const tight = sl.judge(usable, { ...off, skills: { max_context_tokens: 5 } }, 272000);
  eq([tight.fits, /over Codex's budget of 5/.test(tight.why)], [false, true], 'with lines over skills.max_context_tokens, it does not');
  eq(sl.judge([{ name: 'l', description: long, path: '/k/l/SKILL.md' }], off, 272000).fits, false,
    'a description over 1024 characters means a cut one, so it does not fit');
  eq(sl.judge(usable, off, 0), null, 'with descriptions on and neither a window nor skills.max_context_tokens, it cannot be judged');

  const c = sl.content([{ name: 'a', path: '/k/a/SKILL.md' }, { name: 'b', path: '/k/b/SKILL.md', invoke: 'p:b' }, { name: 'c', path: '/k/c/SKILL.md', invoke: 'c' }],
    { fits: false, why: 'w' }, new Date('2026-12-12T07:00:00Z'));
  eq(c, { format: 1, agent: 'codex', writtenAt: '2026-12-12T07:00:00.000Z', fits: false, why: 'w',
    skills: [{ name: 'a', path: '/k/a/SKILL.md' }, { name: 'b', path: '/k/b/SKILL.md', invoke: 'p:b' }, { name: 'c', path: '/k/c/SKILL.md' }] },
  'the file has the interface\'s fields, with invoke only where it differs from the name');

  /* The writer, with a stand-in for this window's app-server. */
  const dir = tmp('skill-lists');
  const id = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a90';
  let answers = { list: { outcome: 'done', result: { data: [entry] } }, config: { outcome: 'done', result: { config: {} } } };
  const asked = [];
  const lists = sl.createSkillLists({ dir: () => dir, threadOf: () => ({ cwd: '/w' }), stateOf: () => ({ context: { window: 272000 } }),
    shownHere: () => [id], exists: (f) => there.has(f),
    ask: async (m, p) => { asked.push([m, p]); return m === 'skills/list' ? answers.list : answers.config; } });
  const first = await lists.update(id);
  const file = sl.fileOf(dir, id);
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  eq([first && first.written, path.basename(file), read().fits, read().skills.map((s) => s.name)], [true, `${id}.skills`, false, ['a', 'plug:b']],
    'the first check writes <session id>.skills beside the plan, from skills/list and config/read for the conversation\'s folder');
  eq(asked.slice(0, 2), [['skills/list', { cwds: ['/w'] }], ['config/read', { cwd: '/w' }]], 'and asks both of this window\'s app-server');
  const stamp = read().writtenAt;
  const again = await lists.update(id);
  eq([again && again.written, read().writtenAt], [false, stamp], 'an unchanged list is not written again');
  answers = { ...answers, config: { outcome: 'done', result: { config: off } } };
  await lists.update(id);
  eq(read().fits, true, 'a change of config is written');
  fs.rmSync(file);
  answers = { ...answers, list: { outcome: 'sent' } };
  eq([await lists.update(id), fs.existsSync(file)], [null, false], 'with no answer from the app-server, nothing is written');

  /* The list Codex gave the model, as its rollout records it. */
  const dev = (body) => JSON.stringify({ timestamp: '2026-12-12T07:00:00.000Z', type: 'response_item',
    payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: `<skills_instructions>\n## Skills\n${body}\n</skills_instructions>` }] } });
  const user = JSON.stringify({ timestamp: '2026-12-12T07:00:01.000Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } });
  const bare = '- a: (file: /k/a/SKILL.md)\n- plug:b: (file: /k/b/SKILL.md)';
  const whole = '- a: Does a. (file: /k/a/SKILL.md)\n- plug:b: Does b. (file: /k/b/SKILL.md)';
  eq([...sl.catalogOf(sl.catalogTexts([dev(bare), user].join('\n')).pop()).entries()], [['a', ''], ['plug:b', '']],
    'the lines of the list in a rollout give each skill\'s name and description, empty when Codex left it out');
  eq(sl.judgeFromCatalog(usable, sl.catalogOf(whole)).fits, true, 'judged by that list: every skill with its whole description fits');
  const b2 = sl.judgeFromCatalog(usable, sl.catalogOf(bare));
  eq([b2.fits, /by name and path only/.test(b2.why)], [false, true], 'names and paths only does not');
  eq(sl.judgeFromCatalog(usable, sl.catalogOf('- a: Does a. (file: /k/a/SKILL.md)')).fits, false, 'nor a list that leaves a skill out');
  eq(sl.judgeFromCatalog(usable, sl.catalogOf('- a: Does (file: /k/a/SKILL.md)\n- plug:b: Does b. (file: /k/b/SKILL.md)')).fits, false, 'nor one with a shortened description');

  const dir2 = tmp('skill-lists-rollout');
  const rollout = path.join(dir2, 'rollout.jsonl');
  fs.writeFileSync(rollout, [dev(bare), user, ''].join('\n'));
  const fromRollout = sl.createSkillLists({ dir: () => dir2, threadOf: () => ({ cwd: '/w' }), stateOf: () => ({}), shownHere: () => [id],
    exists: (f) => there.has(f), rolloutOf: () => rollout,
    ask: async (m) => (m === 'skills/list' ? { outcome: 'done', result: { data: [entry] } } : { outcome: 'done', result: { config: off } }) });
  await fromRollout.update(id);
  const r1 = JSON.parse(fs.readFileSync(sl.fileOf(dir2, id), 'utf8'));
  eq([r1.fits, /last gave the model names/.test(r1.why)], [false, true],
    'with a list in the rollout it is judged by that list, even where config has descriptions on and no window is known');
  fs.appendFileSync(rollout, [dev(whole), user, ''].join('\n'));
  await fromRollout.update(id);
  eq(JSON.parse(fs.readFileSync(sl.fileOf(dir2, id), 'utf8')).fits, true, 'and a later list in the grown rollout replaces it');
  fs.appendFileSync(rollout, [user, user, ''].join('\n'));
  await fromRollout.update(id);
  eq(JSON.parse(fs.readFileSync(sl.fileOf(dir2, id), 'utf8')).fits, true, 'lines after it without a list leave the last one standing');
};
