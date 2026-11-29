// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * How src/user-times.js reads a rollout: which lines it parses, and where the next read starts. It parses every line
 * that names one of the types and roles it reads, which is the same set of lines as looking for each word in turn. A
 * read ends after the last newline in the bytes read, so a line written in two parts, and a line holding a byte that is
 * not UTF-8, are read in full the next time, and a conversation read in steps gives what one read of the whole gives.
 */
const fs = require('fs');
const path = require('path');

const T1 = '019a6a10-0000-7000-8000-0000000000b1';
const T2 = '019a6a10-0000-7000-8000-0000000000b2';

module.exports = ({ eq, tmp }) => {
  const times = require('../../src/user-times');
  const at = (s) => `2026-11-20T10:00:${String(s).padStart(2, '0')}.000Z`;
  const row = (s, type, payload) => JSON.stringify({ timestamp: at(s), type, payload });
  const msg = (s, role, text) => row(s, 'response_item', { type: 'message', role, content: [{ type: 'input_text', text }] });
  const lines = [
    row(1, 'session_meta', { id: T1, instructions: 'the "user" and "assistant" are named here' }),
    row(2, 'turn_context', { turn_id: T1, model: 'gpt-x', effort: 'high' }),
    row(3, 'event_msg', { type: 'task_started', turn_id: T1 }),
    msg(4, 'user', 'first question'),
    msg(5, 'user', '<environment_context>cwd</environment_context>'),
    row(6, 'response_item', { type: 'function_call_output', call_id: 'c1', output: 'grep found "task_complete" and "user" in a log' }),
    row(7, 'event_msg', { type: 'token_count', info: { last_token_usage: { input_tokens: 500 }, model_context_window: 1000 } }),
    msg(8, 'assistant', 'an answer'),
    row(9, 'event_msg', { type: 'task_complete', turn_id: T1, duration_ms: 7000 }),
    row(10, 'compacted', { message: '' }),
    row(11, 'event_msg', { type: 'task_started', turn_id: T2 }),
    msg(12, 'user', 'second question'),
    row(13, 'event_msg', { type: 'turn_aborted', turn_id: T2 }),
    'not json "user"',
    '',
  ];
  /* Which lines were looked at before: those naming any of these words, each looked for in turn. */
  const before = (list) => {
    const words = ['"compacted"', '"token_count"', '"turn_context"', '"task_started"', '"task_complete"', '"turn_aborted"', '"assistant"', '"user"'];
    return list.filter((l) => words.some((w) => l.includes(w)));
  };
  const shape = (r) => ({ times: r.times, compactions: r.compactions, broken: r.broken, figures: times.turnFigures(r.turns), turnTimes: times.turnTimes(r.turns) });
  eq(shape(times.timesIn(lines)), shape(times.timesIn(before(lines))),
    'the lines it parses give what the lines named by any of its words, looked for one at a time, give');

  const dir = tmp('user-times-reads');
  const fresh = (file) => { times.forget(); return times.rolloutMarks(file); };

  /* A line written in two parts. */
  const split = path.join(dir, 'split.jsonl');
  const whole = lines.slice(0, 5).join('\n') + '\n';
  const late = msg(20, 'user', 'a message written in two parts');
  times.forget();
  fs.writeFileSync(split, whole + late.slice(0, 30));
  /* Counted at once: the list it gives is the one the next read appends to. */
  const firstCount = times.rolloutMarks(split).times.length;
  fs.appendFileSync(split, late.slice(30) + '\n');
  const second = JSON.parse(JSON.stringify(times.rolloutMarks(split)));
  eq([firstCount, second, second.times.length], [1, fresh(split), 2],
    'a line whose end was not written yet is read in full the next time, and the two reads give what one read gives');

  /* A byte that is not UTF-8 in a line before the last. */
  const odd = path.join(dir, 'odd-byte.jsonl');
  const output = Buffer.from(row(30, 'response_item', { type: 'function_call_output', call_id: 'c2', output: 'bytes: ?' }));
  output[output.indexOf('?')] = 0xff;
  times.forget();
  fs.writeFileSync(odd, Buffer.concat([Buffer.from(lines.slice(0, 5).join('\n') + '\n'), output, Buffer.from('\n')]));
  times.rolloutMarks(odd);
  fs.appendFileSync(odd, msg(31, 'user', 'after the odd byte') + '\n');
  const stepped = JSON.parse(JSON.stringify(times.rolloutMarks(odd)));
  eq([stepped && stepped.times.length, stepped], [2, fresh(odd)],
    'after a line holding a byte that is not UTF-8, the next read starts where the bytes read ended and gives what one read of the whole gives');
};
