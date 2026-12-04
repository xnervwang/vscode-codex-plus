// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which Codex conversations are supervisors (src/supervisor-marks.js), read from Claude Code Plus's supervisors'
 * table, and the `steward` that tells Agent Plus to put a crown after such a conversation's title.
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
    'a Codex conversation is a supervisor when its entry looks after a conversation, or has All or New conversations on');
  eq(supervisorsIn(table(five.stewards, 4)).size, 0, 'a table older than version 5 names no Codex supervisor');
  eq([supervisorsIn(null).size, supervisorsIn({ version: 5 }).size, supervisorsIn('x').size], [0, 0, 0], 'no table, or one without entries, names none');

  eq(tablePath({ CLAUDE_CONFIG_DIR: path.join('/', 'cfg') }), path.join('/', 'cfg', 'plugins', 'data', 'agent-work-plan-claude-code-extras', 'stewards.json'),
    'the table is in Claude Code Plus\'s plugin data under CLAUDE_CONFIG_DIR when that is set');

  const file = path.join(tmp('crown'), 'stewards.json');
  const marks = createSupervisorMarks({ file });
  eq([marks.refresh(), marks.has(SUP)], [false, false], 'with no table there is no supervisor, and nothing changed');
  fs.writeFileSync(file, JSON.stringify(five));
  eq([marks.refresh(), marks.has(SUP), marks.has(IDLE)], [true, true, false], 'once the table is written, its supervisors are known and the change is reported');
  eq(marks.refresh(), false, 'a table not changed since is not read again as a change');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  eq(marks.refresh(), false, 'a table written again with the same supervisors is not a change');
  fs.writeFileSync(file, '{"version": 5, "stew');
  eq([marks.refresh(), marks.has(SUP)], [false, true], 'a table that cannot be read keeps the supervisors last read');
  fs.writeFileSync(file, JSON.stringify(table({ [`codex:${SUP}`]: { manages: [], at: 1 } })));
  eq([marks.refresh(), marks.has(SUP)], [true, false], 'a supervisor that no longer looks after anything loses its crown, and that is a change');

  const thread = { id: SUP, title: 'Release desk', cwd: '/w', updatedMs: Date.now() };
  const base = { unread: new Set(), openHere: new Set() };
  eq(conversationOf(thread, { ...base, steward: true }).steward, true, 'the source reports a supervisor as steward, for the crown in Agent Plus');
  eq('steward' in conversationOf(thread, base), false, 'and leaves steward out for any other conversation');
};
