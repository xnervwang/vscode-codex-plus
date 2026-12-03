// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * What Agent Plus announces when a conversation's turn ends, from what this source reports (src/codex-source.js
 * conversationOf), with Agent Plus's own notice code. A turn a wake-up opened is not announced, whether the rollout
 * already has its end or only this window's app-server has heard it end; a turn the end of the conversation's own
 * background work opened is, as is one the user opened.
 */
const fs = require('fs');
const path = require('path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ eq, note, tmp, root }) => {
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const { conversationOf } = require(path.join(root, 'src', 'codex-source.js'));
  const core = process.env.AGENT_WORK_PLAN_DIR || path.join(root, '..', 'vscode-agent-plus');
  const attention = fs.existsSync(path.join(core, 'src', 'attention.js')) ? require(path.join(core, 'src', 'attention.js')) : null;
  if (!attention) { note(`no Agent Plus checkout at ${core}: what it announces was not checked`); return; }

  const WAKE = '[Wake-up set in this conversation: sent by its timer, not by the user] Look at the export logs.';
  const ENDED = 'Codex Plus notice, not a message from the user: a command this conversation left running detached is no longer running.';
  let clock = Date.now() - 60e3;
  const at = () => new Date(clock += 1000).toISOString();
  const row = (type, payload) => ({ timestamp: at(), type, payload });
  const start = (id) => [row('event_msg', { type: 'task_started', turn_id: id, started_at: clock / 1000 }), row('turn_context', { model: 'gpt-test', effort: 'high' })];
  const message = (text, id) => [row('event_msg', { type: 'user_message', message: text, client_id: id })];
  const end = (id) => [row('event_msg', { type: 'agent_message', message: 'Done.' }), row('event_msg', { type: 'task_complete', turn_id: id, completed_at: clock / 1000 })];
  const read = (...parts) => files.rolloutState('', parts.flat().map((l) => JSON.stringify(l)).reverse());

  /* Announced texts when one conversation runs a turn opened by `opener` and stops with its reply not seen. `heardOnly`
     leaves the rollout showing the turn running, with only the host's answer saying it ended. */
  const announced = async (n, text, clientId, { heardOnly = false } = {}) => {
    const thread = { id: `019a6a10-0000-7000-8000-00000000a${n}00`.slice(0, 36), title: `Run ${n}`, cwd: '/work', updatedMs: clock, createdMs: clock - 3600e3 };
    const turn = `turn-${n}`;
    const running = read(start(turn), message(text, clientId));
    const ended = heardOnly ? running : read(start(turn), message(text, clientId), end(turn));
    const heard = { running: false, startedMs: clock - 3000, endedMs: clock + 500, endedTurn: turn, byUser: !/^(\[Wake-up|Supervisor)/.test(text) };
    const shown = [];
    const att = attention.createAttention({ dir: path.join(tmp(`attention-${n}`), 'attention'), windowId: `check-0000000${n}`, focused: () => true,
      settings: () => ({ enabled: true, finished: true, waiting: true }), warmupMs: 0, batchMs: 10, stableMs: 50, show: (t) => shown.push(t) });
    const feed = async (c) => { att.publish([{ sourceId: 'codex', label: 'Codex', conversations: [c] }]); att.refresh(); await wait(80); att.refresh(); };
    try {
      await feed(conversationOf(thread, { unread: new Set(), openHere: new Set(), state: running, now: clock + 200 }));
      clock += 2000;
      const stopped = conversationOf(thread, { unread: new Set([thread.id]), openHere: new Set(), state: ended, heard: heardOnly ? heard : null, now: clock + 1000 });
      await feed(stopped);
      await wait(80);
      await feed(stopped);
      return { activity: stopped.activity, byUser: stopped.lastTurnByUser !== false, shown: shown.length };
    } finally { if (typeof att.dispose === 'function') att.dispose(); }
  };

  eq(await announced(1, WAKE, 'codex-plus-wakeup-1'), { activity: 'stopped', byUser: false, shown: 0 },
    'Agent Plus does not announce the reply of a turn a wake-up opened');
  eq(await announced(2, WAKE, 'codex-plus-wakeup-2', { heardOnly: true }), { activity: 'stopped', byUser: false, shown: 0 },
    'nor when only this window\'s app-server has heard the turn end and the rollout still shows it running');
  eq(await announced(3, ENDED, 'codex-plus-detached-3'), { activity: 'stopped', byUser: true, shown: 1 },
    'it announces the reply when the notice that a detached command ended opened the turn');
  eq(await announced(4, 'Run the tests.', '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f'), { activity: 'stopped', byUser: true, shown: 1 },
    'and of a turn the user opened');
};
