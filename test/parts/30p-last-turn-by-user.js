// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * lastTurnByUser: whether a conversation's last finished turn counts as the user's (src/codex-files.js rolloutState).
 * Agent Plus does not announce the reply of a turn a wake-up or a supervisor's own notice started, though its envelope
 * stays; a turn the end of the conversation's own background work started is announced. The rollout lines are given newest first, as rolloutState reads them.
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
  ], [true, false, true], 'a turn begun by the user\'s message is the user\'s, and so is one begun by a detached command\'s end notice; one begun by a wake-up is not');
  /* A rollout written with item events records each message as a UserMessage item. */
  const asItems = (lines) => lines.map((l) => (l.payload.type === 'user_message' ? { ...l, payload: { type: 'item_completed', turn_id: 'turn-x',
    item: { type: 'UserMessage', id: 'item-1', ...(l.payload.client_id ? { client_id: l.payload.client_id } : {}), content: [{ type: 'text', text: l.payload.message }] } } } : l));
  eq([
    read(asItems(turn([UUID]))).lastTurnByUser,
    read(asItems(turn(['codex-plus-wakeup-1796174640940']))).lastTurnByUser,
    read(asItems(turn(['codex-plus-detached-1796173839754']))).lastTurnByUser,
    read(asItems(turn(['codex-plus-wakeup-1796174640940', UUID]))).lastTurnByUser,
  ], [true, false, true, true], 'turns whose messages are UserMessage items read as they do with user_message events');
  /* said() gives each message the uuid one from Codex's page has, so only its text tells a notice from the user's. */
  const said = (texts, { ends = true } = {}) => {
    const lines = turn([], { ends });
    const k = lines.findIndex((l) => l.payload.type === 'agent_message');
    lines.splice(k, 0, ...texts.map((message) => ({ timestamp: lines[k].timestamp, type: 'event_msg', payload: { type: 'user_message', message, client_id: UUID } })));
    return lines;
  };
  const HOOK = '<hook_prompt hook_run_id="stop:1:/work/hooks">Bring the plan up to date.</hook_prompt>';
  eq([
    read(said(['Supervisor notice from OpenCode Agent Plus: a conversation you lead stopped.'])).lastTurnByUser,
    read(said(['Steward notice from Claude Code Plus: one stopped.'])).lastTurnByUser,
    read(said(['Sent by the supervisor "Night desk" (01a2) for the user:\nRun it again.'])).lastTurnByUser,
    read(asItems(turn(['codex-plus-wakeup-1796174640940']))).lastTurnByUser,
  ], [false, false, true, false], 'a notice a supervisor sends under its own name is not the user\'s, its message for the user is');
  const woke = asItems(turn(['codex-plus-wakeup-1796174640940']));
  woke.splice(woke.length - 1, 0, { timestamp: at(), type: 'event_msg', payload: { type: 'user_message', message: HOOK } },
    { timestamp: at(), type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: HOOK }] } } });
  eq([read(woke).lastTurnByUser, read(said([HOOK])).lastTurnByUser], [false, true],
    'a Stop hook\'s prompt is not a message: a wake-up\'s turn a hook continued is still not the user\'s, and a turn with only a hook\'s prompt counts as the user\'s');
  eq(read(turn(['codex-plus-wakeup-1796174640940', UUID])).lastTurnByUser, true,
    'a message from the user queued into a wake-up\'s turn makes that turn the user\'s');
  eq([read(turn([])).lastTurnByUser, read(turn([null])).lastTurnByUser], [true, true],
    'a turn with no message sent into it, such as one a hook continued, or one whose message has no id, counts as the user\'s');
  eq(read(turn([UUID]), turn(['codex-plus-wakeup-1796174640940'], { ends: false })).lastTurnByUser, true,
    'while a wake-up\'s turn still runs, nothing is said about it');
  eq([read(turn(['codex-plus-wakeup-1']), turn([UUID])).lastTurnByUser, read(turn([UUID]), turn(['codex-plus-wakeup-2'])).lastTurnByUser], [true, false],
    'only the turn that ended last counts');

  const thread = { id: '019a6a10-0000-7000-8000-0000000000e1', title: 'Long run', cwd: '/work', updatedMs: clock, createdMs: clock - 3600e3 };
  const conv = (st) => conversationOf(thread, { unread: new Set([thread.id]), openHere: new Set(), state: st });
  const quiet = conv(read(turn(['codex-plus-wakeup-1796174640940'])));
  const own = conv(read(turn([UUID])));
  eq([quiet.activity, quiet.unseen, quiet.lastTurnByUser, 'lastTurnByUser' in own], ['stopped', true, false, false],
    'a conversation reports lastTurnByUser false only when its last finished turn was not the user\'s, and keeps its envelope');
  const s = sessionOf(thread, quiet, null);
  eq([s.unseen, s.lastTurnByUser, 'lastTurnByUser' in sessionOf(thread, own, null)], [true, false, false],
    'the session sent to Agent Plus has lastTurnByUser false too, and no such field otherwise');
};
