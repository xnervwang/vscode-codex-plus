// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Which Codex conversations are supervisors (src/supervisor-marks.js), read from Claude Code Plus's supervisors'
 * table, and the `steward` field on the conversations src/codex-source.js lists: Agent Plus reads that field to put a
 * crown after a supervisor's title. The table is in the folder the rule of the work plan plugin's claude_data.py
 * finds, judged again on every refresh: checked with only the earlier folder, with both and no mark in the new one,
 * with the mark in the new one, and across the move Claude Code Plus makes.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const SUP = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d01', ALL = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d02';
const NEW = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d03', IDLE = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d04';
const OTHER = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4d05', CLAUDE = 'c1a0d000-1111-4222-8333-444455556666';

module.exports = async ({ eq, note, tmp, root }) => {
  const { createSupervisorMarks, supervisorsIn, tablePath, dataNames } = require(path.join(root, 'src', 'supervisor-marks.js'));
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

  /* ── which folder holds the table ── */
  const { NAME, EARLIER_NAME, MARK } = dataNames();
  eq([typeof NAME, typeof EARLIER_NAME, typeof MARK, NAME !== EARLIER_NAME, /[\\/]/.test(NAME + EARLIER_NAME + MARK)], ['string', 'string', 'string', true, false],
    'the two folder names and the mark are read from the plugin\'s claude_data.py, and the names differ');
  const home = require('os').homedir();
  eq([NAME, EARLIER_NAME].map((n) => path.join(home, '.claude', 'plugins', 'data', n, 'stewards.json')).includes(tablePath({})), true,
    'without CLAUDE_CONFIG_DIR the table is in Claude Code Plus\'s plugin data under ~/.claude');
  /* A configuration folder in one of three states: only the earlier folder; both, the new one without the mark; and the
     new one holding the mark. */
  const state = (kind) => {
    const config = tmp(`crown-${kind}`), data = path.join(config, 'plugins', 'data');
    const s = { env: { CLAUDE_CONFIG_DIR: config }, old: path.join(data, EARLIER_NAME), now: path.join(data, NAME) };
    if (kind !== 'none') fs.mkdirSync(s.old, { recursive: true });
    if (kind === 'both' || kind === 'marked') fs.mkdirSync(s.now, { recursive: true });
    if (kind === 'marked') fs.writeFileSync(path.join(s.now, MARK), '{}\n');
    return s;
  };
  const states = ['none', 'only', 'both', 'marked'].map(state);
  eq(states.map((s) => tablePath(s.env)), states.map((s, i) => path.join(i === 3 ? s.now : s.old, 'stewards.json')),
    'the table is in the folder of the earlier name with neither folder there, with only it there and with both there before the mark, '
      + 'and in the folder of the new name once that holds the mark');
  const py = ['python3', 'python'].find((x) => cp.spawnSync(x, ['-c', 'import sys; assert sys.version_info >= (3, 7)']).status === 0);
  if (!py) note('no Python 3.7 or later here: the folder was not compared with claude_data.folder()');
  else {
    const hooks = path.join(root, 'codex-plugin', 'agent-work-plan', 'hooks');
    const folders = states.map((s) => cp.spawnSync(py, ['-B', '-c', 'import sys; sys.path.insert(0, sys.argv[1]); import claude_data; print(claude_data.folder())', hooks],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...s.env } }).stdout.trim());
    eq(folders, states.map((s) => path.dirname(tablePath(s.env))), 'in each state the folder is the one claude_data.folder() gives the plugin\'s hooks');
  }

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

  /* The path is judged again on each refresh: the mark appearing or going changes which table is read. */
  {
    const s = state('only');
    const at = createSupervisorMarks({ env: s.env });
    fs.writeFileSync(path.join(s.old, 'stewards.json'), JSON.stringify(five));
    const first = [at.refresh(), at.has(SUP)];
    fs.mkdirSync(s.now, { recursive: true });
    fs.writeFileSync(path.join(s.now, 'stewards.json'), JSON.stringify(table({ [`codex:${OTHER}`]: { manages: [], all: true, at: 1 } })));
    const unmarked = [at.refresh(), at.has(SUP), at.has(OTHER)];
    fs.writeFileSync(path.join(s.now, MARK), '{}\n');
    const marked = [at.refresh(), at.has(SUP), at.has(OTHER)];
    fs.unlinkSync(path.join(s.now, MARK));
    const unmarkedAgain = [at.refresh(), at.has(SUP), at.has(OTHER)];
    eq([first, unmarked, marked, unmarkedAgain], [[true, true], [false, true, false], [true, false, true], [true, true, false]],
      'a table in a new folder without the mark is not read; once the mark is there, the next refresh reads the new folder\'s table and '
        + 'reports the change, and without the mark again it goes back to the earlier one');
  }
  /* The move as Claude Code Plus makes it: the mark is written into the earlier folder, which is then renamed, and a link
     of the earlier name is left pointing at it. The table keeps its inode, size and time, so only its path tells it moved. */
  {
    const s = state('both');
    const at = createSupervisorMarks({ env: s.env });
    fs.writeFileSync(path.join(s.old, 'stewards.json'), JSON.stringify(five));
    const before = [at.refresh(), at.has(SUP)];
    fs.writeFileSync(path.join(s.old, MARK), '{}\n');
    fs.rmdirSync(s.now);
    fs.renameSync(s.old, s.now);
    fs.symlinkSync(s.now, s.old, 'junction');
    const moved = [at.refresh(), at.has(SUP), tablePath(s.env)];
    fs.writeFileSync(path.join(s.now, 'stewards.json'), JSON.stringify(table({ [`codex:${OTHER}`]: { manages: [], all: true, at: 1 } })));
    const after = [at.refresh(), at.has(SUP), at.has(OTHER)];
    eq([before, moved, after], [[true, true], [false, true, path.join(s.now, 'stewards.json')], [true, false, true]],
      'after the move the table is read in the folder of the new name, with the same supervisors and no change reported, and a later '
        + 'change to it is picked up');
  }

  const thread = { id: SUP, title: 'Release desk', cwd: '/w', updatedMs: Date.now() };
  const base = { unread: new Set(), openHere: new Set() };
  eq(conversationOf(thread, { ...base, steward: true }).steward, true, 'the Codex source reports a supervisor as steward');
  eq('steward' in conversationOf(thread, base), false, 'and leaves steward out for any other conversation');
  const { sessionOf } = require(path.join(root, 'src', 'session-list-source.js'));
  const listed = { ...thread, kind: 'user', createdMs: 1 };
  eq([sessionOf(listed, conversationOf(thread, { ...base, steward: true }), null).steward, 'steward' in sessionOf(listed, conversationOf(thread, base), null)],
    [true, false], 'its entry in Agent Plus\'s session list carries steward too, and only for a supervisor');
};
