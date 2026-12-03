// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who sent a message into a conversation (src/sent-by.js), and what follows from it: whether the turn that ended last
 * was the user's, read from the rollout (src/codex-files.js rolloutState) and, before the rollout has the turn's end,
 * from this window's app-server (src/patching.js turnHeard, src/codex-source.js conversationOf); when the user last
 * wrote; and whether a question asked with request_user_input_async still waits.
 */
const path = require('path');

module.exports = async ({ eq, root }) => {
  const { sentBy, byUserOf } = require(path.join(root, 'src', 'sent-by.js'));
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const { conversationOf } = require(path.join(root, 'src', 'codex-source.js'));
  const patching = require(path.join(root, 'src', 'patching.js'));
  const UUID = '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f';
  const WAKE = '[Wake-up set in this conversation: sent by its timer, not by the user] Look at the export logs.';
  const ENDED = 'Codex Plus notice, not a message from the user: a command this conversation left running detached is no longer running.';
  const PEER = 'Supervisor notice from Claude Code Plus: a conversation you lead stopped.';
  const HOOK = '<hook_prompt hook_run_id="stop:1:/work/hooks">Bring the plan up to date.</hook_prompt>';

  eq([sentBy('codex-plus-wakeup-1', 'anything'), sentBy('codex-plus-detached-1', 'anything'), sentBy('codex-plus-other-1', 'anything')],
    ['wakeup', 'background', 'notice'], 'this extension\'s own messages are recognised by their client id');
  eq([sentBy(UUID, WAKE), sentBy(UUID, ENDED), sentBy(UUID, PEER), sentBy(UUID, 'Run the tests.')], ['wakeup', 'background', 'peer', 'user'],
    'a message with a uuid from Codex\'s page is recognised by how its text begins');
  eq([sentBy(UUID, `Another Claude session sent a message:\n<cross-session-message from="uds:/run/x.sock">\n${PEER}`),
    sentBy(UUID, `<cross-session-message from="a">${WAKE}`), sentBy(UUID, `Please read this: ${PEER}`)], ['peer', 'wakeup', 'user'],
    'the line and tag Claude Code puts before a message from another session are passed over first; a notice quoted inside a message is the user\'s');
  eq([sentBy(UUID, 'Sent by the supervisor "Night desk" (01a2) for the user:\nRun it again.'), sentBy(UUID, HOOK)], ['user', null],
    'a supervisor\'s message for the user is the user\'s, and a Stop hook\'s prompt is no message');
  eq([byUserOf([]), byUserOf(['wakeup']), byUserOf(['peer', 'notice']), byUserOf(['background']), byUserOf(['wakeup', 'user'])], [true, false, false, true, true],
    'a turn counts as the user\'s unless it had messages and none was the user\'s or a result of its own background work; one with none, as a goal\'s or the meter\'s compaction, is the user\'s');

  /* Rollout lines, oldest first; rolloutState reads them newest first. */
  let clock = Date.UTC(2026, 11, 2, 1, 0, 0);
  const at = () => new Date(clock += 1000).toISOString();
  const row = (type, payload) => ({ timestamp: at(), type, payload });
  const start = (id) => [row('event_msg', { type: 'task_started', turn_id: id, started_at: clock / 1000 }), row('turn_context', { model: 'gpt-test', effort: 'high' })];
  const message = (text, id = UUID) => [row('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }),
    row('event_msg', { type: 'user_message', message: text, client_id: id })];
  const end = (id) => [row('event_msg', { type: 'agent_message', message: 'Done.' }), row('event_msg', { type: 'task_complete', turn_id: id, completed_at: clock / 1000 })];
  const read = (...parts) => files.rolloutState('', parts.flat().map((l) => JSON.stringify(l)).reverse());

  const typed = message('Find the retry delay.');
  const typedAt = Date.parse(typed[0].timestamp);
  const later = read(start('t1'), typed, end('t1'), start('t2'), message(WAKE, 'codex-plus-wakeup-2'), end('t2'));
  eq([later.lastUserMs, later.lastTurnByUser], [typedAt, false], 'the user\'s last message is the last one the user typed, not a wake-up\'s prompt after it');
  eq(read(start('t1'), message(PEER), end('t1')).lastTurnByUser, false, 'a supervisor\'s notice with a uuid opens a turn that is not the user\'s');
  eq(read(start('t1'), message(`Another Claude session sent a message:\n<cross-session-message from="a">${PEER}`), end('t1')).lastTurnByUser, false,
    'so does one Claude Code delivered with its line before it');
  eq([read(message(WAKE, 'codex-plus-wakeup-3'), end('t9')).lastTurnByUser, read(message('Keep going.'), end('t9')).lastTurnByUser, read(end('t9')).lastTurnByUser],
    [false, true, true], 'when the turn\'s start is not in the lines read, the messages read decide, and with none the turn is the user\'s');

  const asked = [row('response_item', { type: 'function_call', name: 'request_user_input_async', call_id: 'call_q', arguments: '{}' }),
    row('response_item', { type: 'function_call_output', call_id: 'call_q', output: '{"accepted":true}' })];
  const woke = read(start('t1'), message('Pick one.'), asked, end('t1'), start('t2'), message(WAKE, 'codex-plus-wakeup-4'), end('t2'));
  eq(woke.askedMs > 0, true, 'a question still waits after a turn a wake-up opened');
  const answered = read(start('t1'), message('Pick one.'), asked, end('t1'), start('t2'), message('Take b.'), end('t2'));
  eq(answered.askedMs, 0, 'and is answered by a turn the user opened');

  /* This window's app-server: the turn's messages arrive as userMessage items before the rollout records the end. */
  patching.installHooks();
  const hear = (method, params) => globalThis.__codexExtrasAppServer('notification', { method, params });
  const item = (thread, turn, clientId, text, n) => hear('item/started', { threadId: thread, turnId: turn,
    item: { type: 'userMessage', id: `item-${n}`, clientId, content: [{ type: 'text', text, text_elements: [] }] } });
  const T1 = '019a6a10-0000-7000-8000-0000000000f1', T2 = '019a6a10-0000-7000-8000-0000000000f2', T3 = '019a6a10-0000-7000-8000-0000000000f3';
  hear('turn/started', { threadId: T1, turn: { id: 'h1' } });
  item(T1, 'h1', 'codex-plus-wakeup-5', WAKE, 1);
  hear('item/completed', { threadId: T1, turnId: 'h1', item: { type: 'userMessage', id: 'item-1', clientId: 'codex-plus-wakeup-5', content: [{ type: 'text', text: WAKE }] } });
  hear('turn/completed', { threadId: T1, turn: { id: 'h1' } });
  item(T2, 'h2', null, 'Run the tests.', 2);
  hear('turn/started', { threadId: T2, turn: { id: 'h2' } });
  hear('turn/completed', { threadId: T2, turn: { id: 'h2' } });
  hear('turn/completed', { threadId: T3, turn: { id: 'h3' } });
  eq([patching.turnHeard(T1).byUser, patching.turnHeard(T1).endedTurn, patching.turnHeard(T2).byUser, patching.turnHeard(T3).byUser], [false, 'h1', true, null],
    'the host knows at a turn\'s end whose it was, even when its first message came before turn/started; for a turn whose start it did not hear it has no answer');

  /* The source takes the host's answer until the rollout has that turn's end, or a later turn's. */
  const thread = { id: T1, title: 'Night run', cwd: '/work', updatedMs: clock, createdMs: clock - 3600e3 };
  const conv = (st, heard) => conversationOf(thread, { unread: new Set([T1]), openHere: new Set(), state: st, heard, now: clock + 2000 });
  const behind = read(start('t0'), message('Earlier.'), end('t0'), start('h1'), message(WAKE, 'codex-plus-wakeup-5'));
  const caught = read(start('h1'), message(WAKE, 'codex-plus-wakeup-5'), end('h1'));
  const own = read(start('h1'), message('Mine after all.'), end('h1'));
  const heard = { running: false, startedMs: clock - 5000, endedMs: clock + 1000, endedTurn: 'h1', byUser: false };
  clock += 60e3;
  const after = read(start('h1'), message(WAKE, 'codex-plus-wakeup-5'), end('h1'), start('h4'), message('Another window.'), end('h4'));
  eq([conv(behind, heard).lastTurnByUser, conv(caught, heard).lastTurnByUser, 'lastTurnByUser' in conv(own, heard), 'lastTurnByUser' in conv(after, heard)],
    [false, false, false, false],
    'a reply of a wake-up\'s turn is not announced while the rollout still shows that turn running; once the rollout has its end, or a later one, the rollout decides');
  eq('lastTurnByUser' in conv(behind, { ...heard, byUser: null }), false, 'with no answer from the host, the rollout decides');

  eq([patching.turnEndChime({ working: false }), patching.turnEndChime({ working: false, lastTurnByUser: false }),
    patching.turnEndChime({ working: false, lastTurnByUser: false, asking: true })], ['done', '', 'question'],
    'a turn that is not the user\'s ends without the finished chime, as Agent Plus does not announce it; one that ends on a question still rings');
};
