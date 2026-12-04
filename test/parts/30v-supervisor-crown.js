// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which Codex conversations are supervisors (src/supervisor-marks.js), read from Claude Code Plus's supervisors'
 * table, and the `steward` field on the conversations src/codex-source.js lists: Agent Plus reads that field to put a
 * crown after a supervisor's title.
 */
const fs = require('fs');
const path = require('path');

const SUP = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d01', ALL = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d02';
const NEW = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d03', IDLE = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d04';
const OTHER = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d05', CLAUDE = 'c1a0d000-1111-4222-8333-444455556666';

module.exports = async ({ eq, tmp, root }) => {
  const { createSupervisorMarks, supervisorsIn, tablePath } = require(path.join(root, 'src', 'supervisor-marks.js'));
  const { conversationOf } = require(path.join(root, 'src', 'codex-source.js'));

  const table = (stewards, version = 5) => ({ version, stewards, leads: {}, tickets: {} });
  const five = table({
    [`codex:${SUP}`]: { manages: [`codex:${OTHER}`], at: 1 },
    [`codex:${ALL}`]: { manages: [], all: true, at: 2 },
    [`codex:${NEW}`]: { manages: [], newSince: 1764800000000, at: 3 },
    [`codex:${IDLE}`]: { manages: [], at: 4 },
    [CLAUDE]: { manages: [`codex:${OTHER}`], at: 5 },
    'opencode-plus:ses_Docs01': { manages: [`codex:${OTHER}`], at: 6 },
  });
  eq([...supervisorsIn(five)].sort(), [SUP, ALL, NEW].sort(),
    'a Codex conversation is a supervisor when its entry looks after a conversation, or has all or newSince set');
  eq(supervisorsIn(table(five.stewards, 4)).size, 0, 'a table older than version 5 names no Codex supervisor');
  eq([supervisorsIn(null).size, supervisorsIn({ version: 5 }).size, supervisorsIn('x').size], [0, 0, 0], 'no table, or a table without entries, has no supervisors');

  eq(tablePath({ CLAUDE_CONFIG_DIR: path.join('/', 'cfg') }), path.join('/', 'cfg', 'plugins', 'data', 'agent-work-plan-claude-code-extras', 'stewards.json'),
    'the table is in Claude Code Plus\'s plugin data under CLAUDE_CONFIG_DIR when that is set');

  const file = path.join(tmp('crown'), 'stewards.json');
  const marks = createSupervisorMarks({ file });
  eq([marks.refresh(), marks.has(SUP)], [false, false], 'with no table there is no supervisor, and nothing changed');
  fs.writeFileSync(file, JSON.stringify(five));
  eq([marks.refresh(), marks.has(SUP), marks.has(IDLE)], [true, true, false], 'refresh() reports a newly written table as a change, and has() then finds its supervisors');
  eq(marks.refresh(), false, 'refresh() with the table unchanged reports no change');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  eq(marks.refresh(), false, 'a table with a new modification time and the same supervisors is not a change');
  fs.writeFileSync(file, '{"version": 5, "stew');
  eq([marks.refresh(), marks.has(SUP)], [false, true], 'a table that does not parse leaves the earlier supervisors in place');
  fs.writeFileSync(file, JSON.stringify(table({ [`codex:${SUP}`]: { manages: [], at: 1 } })));
  eq([marks.refresh(), marks.has(SUP)], [true, false], 'a supervisor that no longer looks after anything loses its crown, and refresh() reports a change');

  const thread = { id: SUP, title: 'Release desk', cwd: '/w', updatedMs: Date.now() };
  const base = { unread: new Set(), openHere: new Set() };
  eq(conversationOf(thread, { ...base, steward: true }).steward, true, 'the Codex source reports a supervisor as steward');
  eq('steward' in conversationOf(thread, base), false, 'and leaves steward out for any other conversation');
  const { sessionOf } = require(path.join(root, 'src', 'session-list-source.js'));
  const listed = { ...thread, kind: 'user', createdMs: 1 };
  eq([sessionOf(listed, conversationOf(thread, { ...base, steward: true }), null).steward, 'steward' in sessionOf(listed, conversationOf(thread, base), null)],
    [true, false], 'its entry in Agent Plus\'s session list carries steward too, and only for a supervisor');
};
