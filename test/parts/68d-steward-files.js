// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * <id>.steward.json beside a Codex conversation's plan while a supervisor leads it (src/steward-files.js), from the lead
 * Agent Plus names (src/supervisors.js leadOf): written when a lead appears or changes, removed when none leads, and
 * left alone otherwise. Agent Plus's injection hook reads its `lead` to leave the conversation's title to the supervisor.
 */
const fs = require('fs');
const path = require('path');

const ID = (n) => `01a1ab1d-0000-7000-8000-${String(n).padStart(12, '0')}`;

module.exports = async ({ eq, tmp, root }) => {
  const { createStewardFiles, SUFFIX } = require(path.join(root, 'src', 'steward-files.js'));
  const { createSupervisors } = require(path.join(root, 'src', 'supervisors.js'));

  /* leadOf, from Agent Plus's list of supervisors, or its single answer where the list is not offered. */
  const LEAD = { sourceId: 'claude-code', sessionId: 'a1' };
  const listed = { features: ['stewardList'], stewardsOf: (src, id) => (id === ID(1) ? [{ sourceId: 'claude-code', sessionId: 'w1', title: 'Watcher' },
    { ...LEAD, title: 'Lead', lead: true }] : id === ID(2) ? [{ sourceId: 'claude-code', sessionId: 'w1', title: 'Watcher' }] : []) };
  const single = { features: ['stewards'], stewardOf: (src, id) => (id === ID(1) ? LEAD : null) };
  const of = (core, id) => createSupervisors({ core }).leadOf(id);
  eq([of(listed, ID(1)), of(listed, ID(2)), of(single, ID(1)), of(single, ID(2)), of(null, ID(1))], [LEAD, null, LEAD, null, null],
    'the lead is the supervisor Agent Plus marks as such; one that only watches is not, and without Agent Plus there is none');
  eq(of({ features: ['stewardList'], stewardsOf: () => { throw new Error('gone'); } }, ID(1)), null, 'an Agent Plus that throws names none');

  /* The files. */
  const dir = tmp('plans');
  const leads = new Map([[ID(1), LEAD]]);
  let asked = 0;
  const files = createStewardFiles({ dir: () => dir, leadOf: (id) => { asked++; return leads.get(id) || null; } });
  const file = (n) => path.join(dir, `${ID(n)}${SUFFIX}`);
  const read = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (_) { return null; } };
  eq([files.sync([ID(1), ID(2)]), read(1), fs.existsSync(file(2))],
    [1, { format: 1, sourceId: 'codex', sessionId: ID(1), stewards: [LEAD], lead: LEAD }, false],
    'a conversation with a lead gets the file, in the form OpenCode Agent Plus keeps, and one without gets none');
  const before = fs.statSync(file(1)).mtimeMs;
  eq([files.sync([ID(1), ID(2)]), fs.statSync(file(1)).mtimeMs === before, asked], [0, true, 4], 'the same lead again writes nothing');
  leads.set(ID(1), { sourceId: 'claude-code', sessionId: 'a2' });
  leads.set(ID(2), LEAD);
  eq([files.sync([ID(1), ID(2)]), read(1).lead.sessionId, read(2).lead], [2, 'a2', LEAD], 'a new lead, or a first one, is written');
  leads.clear();
  eq([files.sync([ID(1), ID(2)]), fs.existsSync(file(1)), fs.existsSync(file(2)), fs.readdirSync(dir)], [2, false, false, []],
    'once none leads, the file goes, and no temporary file is left');
  fs.writeFileSync(file(3), JSON.stringify({ format: 1, lead: LEAD }));
  const fresh = createStewardFiles({ dir: () => dir, leadOf: () => null });
  eq([fresh.sync([ID(3)]), fs.existsSync(file(3))], [1, false], 'a window that starts finds a file an earlier one left and removes it when none leads');
  eq(createStewardFiles({ dir: () => path.join(dir, 'none'), leadOf: () => LEAD }).sync([ID(1)]), 0, 'without the plan directory nothing is written');
};
