// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * lastTurnByUser: whether the turn a conversation ended last was the user's (src/codex-files.js rolloutState). Agent
 * Plus does not announce a reply from a turn that was not, as one a wake-up or a notice of this extension started,
 * while its envelope stays. The rollout lines are given newest first, as rolloutState reads them.
 */
const path = require('path');

module.exports = async ({ eq, root }) => {
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const { conversationOf } = require(path.join(root, 'src', 'codex-source.js'));
  const { sessionOf } = require(path.join(root, 'src', 'session-list-source.js'));
  let clock = Date.UTC(2026, 11, 2, 1, 0, 0);
  const at = () => new Date(clock += 1000).toISOString();
  /* One turn, oldest line first: its start, a message for each id in `sent` (null for none), a reply, its end. */
  const turn = (sent, { ends = true } = {}) => {
    const id = `turn-${clock}`;
    const lines = [{ timestamp: at(), type: 'event_msg', payload: { type: 'task_started', turn_id: id, started_at: clock / 1000 } },
      { timestamp: at(), type: 'turn_context', payload: { model: 'gpt-test', effort: 'high' } }];
    for (const cid of sent) lines.push({ timestamp: at(), type: 'event_msg', payload: { type: 'user_message', message: 'go on', ...(cid === null ? {} : { client_id: cid }) } });
    lines.push({ timestamp: at(), type: 'event_msg', payload: { type: 'agent_message', message: 'Still running.' } });
    if (ends) lines.push({ timestamp: at(), type: 'event_msg', payload: { type: 'task_complete', turn_id: id, completed_at: clock / 1000, last_agent_message: 'Still running.' } });
    return lines;
  };
  const read = (...turns) => files.rolloutState('', turns.flat().map((l) => JSON.stringify(l)).reverse());
  const UUID = '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f';

  eq([
    read(turn([UUID])).lastTurnByUser,
    read(turn(['codex-plus-wakeup-1796174640940'])).lastTurnByUser,
    read(turn(['codex-plus-detached-1796173839754'])).lastTurnByUser,
  ], [true, false, false], 'a turn the user\'s message began is the user\'s; one a wake-up or a notice of this extension began is not');
  eq(read(turn(['codex-plus-wakeup-1796174640940', UUID])).lastTurnByUser, true,
    'a message of the user\'s queued into a turn a wake-up began makes that turn the user\'s: the user waits for its answer');
  eq([read(turn([])).lastTurnByUser, read(turn([null])).lastTurnByUser], [true, true],
    'a turn with no message sent into it, such as one a hook continued, or one whose message has no id, counts as the user\'s');
  eq(read(turn([UUID]), turn(['codex-plus-wakeup-1796174640940'], { ends: false })).lastTurnByUser, true,
    'while a turn a wake-up began still runs, nothing is said about it');
  eq([read(turn(['codex-plus-wakeup-1']), turn([UUID])).lastTurnByUser, read(turn([UUID]), turn(['codex-plus-wakeup-2'])).lastTurnByUser], [true, false],
    'only the turn that ended last counts');

  const thread = { id: '019a6a10-0000-7000-8000-0000000000e1', title: 'Long run', cwd: '/work', updatedMs: clock, createdMs: clock - 3600e3 };
  const conv = (st) => conversationOf(thread, { unread: new Set([thread.id]), openHere: new Set(), state: st });
  const quiet = conv(read(turn(['codex-plus-wakeup-1796174640940'])));
  const own = conv(read(turn([UUID])));
  eq([quiet.activity, quiet.unseen, quiet.lastTurnByUser, 'lastTurnByUser' in own], ['stopped', true, false, false],
    'a conversation reports lastTurnByUser false only when the turn it ended last was not the user\'s, and keeps its envelope');
  const s = sessionOf(thread, quiet, null);
  eq([s.unseen, s.lastTurnByUser, 'lastTurnByUser' in sessionOf(thread, own, null)], [true, false, false],
    'and the session Agent Plus reads carries it, leaving it out otherwise');
};
