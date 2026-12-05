// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The state of a rollout that is being written (src/codex-files.js cachedRolloutState): while the file grows a little
 * between reads, the last state is carried over and only the end is read again. A rollout is written here a line at a
 * time, with long tool outputs, turns opened by a wake-up, a question answered later, commands left running and ended,
 * and an interrupted turn.
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ eq, tmp, root }) => {
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const { PREFIX } = require(path.join(root, 'src', 'wakeup.js'));
  let seed = 7;
  const rand = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const t0 = Date.UTC(2026, 11, 5, 8, 0, 0);
  let clock = t0;
  const iso = () => new Date(clock += 700).toISOString();
  const rows = [];
  const push = (type, payload) => rows.push(JSON.stringify({ timestamp: iso(), type, payload }));
  const user = (text, turn) => {
    push('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
    push('event_msg', { type: 'item_completed', turn_id: turn, item: { type: 'UserMessage', id: `u-${rows.length}`, content: [{ type: 'text', text }] } });
  };
  let open = [];
  for (let turn = 1; turn <= 40; turn++) {
    const id = `turn-${turn}`;
    push('event_msg', { type: 'task_started', turn_id: id, started_at: Math.floor(clock / 1000) });
    push('turn_context', { turn_id: id, model: turn % 2 ? 'gpt-a' : 'gpt-b', effort: 'low', approval_policy: 'never', sandbox_policy: { type: 'danger-full-access' } });
    if (turn % 3 === 0 || (turn >= 20 && turn <= 34)) user(`${PREFIX}Keep going.`, id); else user(`Question ${turn}`, id);
    const calls = turn === 10 || turn === 25 ? 30 : 2 + rand(5);
    for (let c = 0; c < calls; c++) {
      const call = `call-${turn}-${c}`;
      const asks = turn === 5 && c === 0;
      push('response_item', { type: 'function_call', name: asks ? 'request_user_input_async' : 'exec_command', call_id: call, arguments: '{}' });
      const detached = rand(4) === 0;
      const out = detached ? `Process running with session ID ${turn}${c}` : 'x'.repeat(2000 + rand(14000));
      push('response_item', { type: 'function_call_output', call_id: call, output: out });
      if (detached) open.push(call);
      if (open.length && rand(3) === 0) {
        push('event_msg', { type: 'item_completed', item: { type: 'CommandExecution', id: open.shift(), status: 'completed' } });
      }
      push('event_msg', { type: 'token_count', info: { last_token_usage: { input_tokens: 1000 * turn + c }, total_token_usage: { total_tokens: 5000 * turn + c },
        model_context_window: 258400 } });
    }
    if (turn === 7) user('My answer to the question', id);
    push('event_msg', { type: turn === 9 ? 'turn_aborted' : 'task_complete', turn_id: id, duration_ms: 1000 * turn,
      completed_at: Math.floor(clock / 1000), ...(turn === 11 ? { error: 'model failed' } : {}) });
  }

  const file = path.join(tmp('grown'), 'rollout.jsonl');
  fs.writeFileSync(file, '');
  const cache = new Map();
  const differ = [];
  let carried = 0, size = 0;
  for (let i = 0; i < rows.length; i++) {
    fs.appendFileSync(file, rows[i] + '\n');
    size += rows[i].length + 1;
    const before = cache.get(file);
    const got = files.cachedRolloutState(file, cache, Date.now());
    if (before && before.base && size - before.base.size < files.GROWN_MAX) carried++;
    const want = files.rolloutState(file);
    /* Codex writes a turn's task_started and then its turn_context, which names the model. Read between the two, the
       whole file gives the start of the turn before, because the walk reads on back to find a model; the carried state
       gives the new turn's own start. */
    if (/"task_started"/.test(rows[i])) continue;
    for (const k of Object.keys(want)) {
      if (k === 'openCommandIds' || k === 'openCommands') continue;
      if (JSON.stringify(got[k]) !== JSON.stringify(want[k])) differ.push(`line ${i + 1} ${k}: ${JSON.stringify(got[k])} vs ${JSON.stringify(want[k])}`);
    }
    /* A read from the whole file stops as soon as it has a turn's start, a model, the tokens in context and the user's
       last message, so it can miss commands left running further back that the carried list still holds from an
       earlier, longer read. Each command the list holds has to be still running. */
    const running = new Set(files.openCommandsOf(rows.slice(0, i + 1).reverse()));
    const held = new Set(got.openCommandIds);
    if (!want.openCommandIds.every((c) => held.has(c)) || ![...held].every((c) => running.has(c)) || got.openCommands !== held.size) {
      differ.push(`line ${i + 1} openCommandIds: ${JSON.stringify(got.openCommandIds)} vs ${JSON.stringify(want.openCommandIds)}`);
    }
  }
  eq([size > 1024 * 1024, carried > rows.length / 2], [true, true], 'the test rollout grows past 1 MB, and most reads carry the last state over');
  eq(differ.slice(0, 5), [], 'after every line but a task_started, the state carried over equals the one read from the whole file but for the commands left running');
};
