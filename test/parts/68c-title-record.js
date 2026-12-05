// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who gave each Codex conversation its title (src/title-record.js): the width Agent Plus's scripts count, the record
 * beside the plan, the checks run when a conversation or its supervisor asks for a rename, and what a list read makes
 * of a title: a name Codex made up counts as Codex's, any other change as the user's, and a record just written is not
 * overwritten from a list read before it. The worker keeps the records as it lists the conversations.
 */
const fs = require('fs');
const path = require('path');

const ID = (n) => `01a1717e-0000-7000-8000-${String(n).padStart(12, '0')}`;

module.exports = async ({ eq, tmp, root }) => {
  const tr = require(path.join(root, 'src', 'title-record.js'));

  /* The width, as plan_common.width counts it: 2 for what Unicode calls wide or fullwidth. */
  eq([tr.width('Fix the build'), tr.width('修复构建'), tr.width('ｆｕｌｌ'), tr.width('한국어'), tr.width('カタカナ'), tr.width('ｶﾀｶﾅ'),
    tr.width('😀'), tr.width('é'), tr.width('')], [13, 8, 8, 6, 8, 4, 2, 1, 0],
  'ASCII counts 1, Chinese, Korean, Japanese kana and fullwidth letters 2, halfwidth kana 1, an emoji 2');
  eq([tr.width('一'.repeat(16)), tr.width('一'.repeat(16) + 'x')], [32, 33], 'so 16 Chinese characters reach the limit of 32');

  /* The record. */
  const dir = tmp('plans');
  const now = Date.UTC(2026, 10, 30, 12, 0, 0);
  eq(tr.read(dir, ID(1)), null, 'read() gives null for a conversation that has no record');
  const rec = tr.write(dir, ID(1), { title: '⏳ Fix the  build 📩', by: 'supervisor', at: now, steward: ID(9) });
  eq([rec, tr.read(dir, ID(1)), fs.readdirSync(dir)], [{ format: 1, title: 'Fix the build', by: 'supervisor', at: now, steward: ID(9) },
    { format: 1, title: 'Fix the build', by: 'supervisor', at: now, steward: ID(9) }, [`${ID(1)}.title.json`]],
  'the record keeps the title without the marks Codex Plus draws, and only a supervisor\'s carries its session id; no temporary file is left');
  eq(tr.write(dir, ID(2), { title: 'Mine', by: 'user', at: now, steward: ID(9) }).steward, '', 'a rename that is not a supervisor\'s has an empty steward');
  fs.writeFileSync(tr.fileOf(dir, ID(3)), JSON.stringify({ format: 1, title: 'x', by: 'someone', at: now }));
  eq(tr.read(dir, ID(3)), null, 'a record whose `by` is none of user, self, supervisor and extension is not read');
  tr.restore(dir, ID(1), { title: 'Before', by: 'self', at: now - 1000 });
  tr.restore(dir, ID(2), null);
  eq([tr.read(dir, ID(1)).title, fs.existsSync(tr.fileOf(dir, ID(2)))], ['Before', false],
    'a rename Codex refused puts the record back as it was, or takes it away when there was none');
  eq(tr.write(path.join(dir, 'nowhere'), ID(4), { title: 'x', by: 'user' }), null, 'without the folder nothing is written');
  const before = fs.readFileSync(tr.fileOf(dir, ID(1)), 'utf8');
  tr.write(dir, ID(1), { title: 'Renamed meanwhile', by: 'supervisor', at: now, steward: ID(9) });
  eq([tr.write(dir, ID(1), { title: 'From the list', by: 'user', at: now }, { was: before }), tr.read(dir, ID(1)).title], [null, 'Renamed meanwhile'],
    'a record based on an earlier read of the file does not overwrite a rename written after that read');
  eq([tr.write(dir, ID(5), { title: 'New', by: 'extension', at: now }, { was: null }).title,
    tr.write(dir, ID(5), { title: 'Again', by: 'extension', at: now }, { was: null }), tr.read(dir, ID(5)).title], ['New', null, 'New'],
  'for a conversation with no record yet, a record is written only if there is still none');
  eq(tr.write(dir, ID(1), { title: 'From the list', by: 'user', at: now }, { was: fs.readFileSync(tr.fileOf(dir, ID(1)), 'utf8') }).title, 'From the list',
    'and one based on the file as it stands is written');
  eq(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), [], 'and no temporary file is left either way');
  fs.unlinkSync(tr.fileOf(dir, ID(5)));

  /* The checks before a rename asked for by the conversation or its supervisor. */
  const day = 86400e3;
  const why = (r, title, asked) => tr.refusal(r, { title, asked, now });
  eq([why(null, 'Short'), why({ by: 'extension', at: now }, 'Short'), why({ by: 'self', at: now - day - 1 }, 'Short')], ['', '', ''],
    'a title Codex gave, or the conversation\'s own rename more than a day old, gives way');
  eq([why(null, '一'.repeat(16) + 'x'), why(null, '一'.repeat(16) + 'x', true)],
    Array(2).fill('the title is 33 wide, over the limit of 32; shorten it. A CJK or full-width character or an emoji counts 2, any other character 1'),
    'a title wider than 32 is refused, asked for or not, in the words of Agent Plus\'s check_title');
  eq([why({ by: 'user', at: now - 30 * day }, 'Short'), why({ by: 'user', at: now - 30 * day }, 'Short', true)],
    ['the user named this conversation, so it keeps that title until they ask for another; suggest the new title in your reply instead', ''],
    'a title the user chose gives way only to a rename the user asked for');
  eq([why({ by: 'supervisor', at: now - 3600e3 }, 'Short'), why({ by: 'self', at: now - 3600e3 }, 'Short'), why({ by: 'self', at: now - 3600e3 }, 'Short', true)],
    ['a supervisor renamed it at 2026-11-30 11:00 UTC; unless the user asks for a new title, it can be renamed again after 2026-12-01 11:00 UTC',
      'it renamed itself at 2026-11-30 11:00 UTC; unless the user asks for a new title, it can be renamed again after 2026-12-01 11:00 UTC', ''],
  'within a day of a rename by itself or a supervisor, another is refused with the time the next may come, unless the user asked');
  eq(/empty/.test(why(null, ' 📩 ')), true, 'a title of marks alone is empty');

  /* What a list read makes of a title. */
  const created = now - 3600e3;
  const t = (over) => ({ id: ID(5), kind: 'user', title: 'Start of the first message', named: false, namedMs: 0, createdMs: created, ...over });
  eq(tr.observed(null, t()), { title: 'Start of the first message', by: 'extension', at: created },
    'a conversation Codex has not named yet shows the start of its first message, which is Codex\'s');
  eq(tr.observed(null, t({ title: 'Codex named it', named: true, namedMs: created + 30e3 })), { title: 'Codex named it', by: 'extension', at: created + 30e3 },
    'one first seen with a name set within ten minutes of its start was named by Codex');
  eq(tr.observed(null, t({ title: 'Renamed later', named: true, namedMs: created + 20 * 60e3 }), { seenAt: now }),
    { title: 'Renamed later', by: 'user', at: created + 20 * 60e3 }, 'and one named later than that was named by the user');
  const start = { title: 'Start of the first message', by: 'extension', at: created };
  eq(tr.observed(start, t({ title: '⏳ Start of the first message 📩' })), null, 'a title that matches the record but for marks changes nothing');
  eq(tr.observed(start, t({ title: 'Codex named it', named: true, namedMs: created + 40e3 }), { seenAt: now }),
    { title: 'Codex named it', by: 'extension', at: created + 40e3 }, 'the name Codex gives soon after the start is Codex\'s');
  eq(tr.observed({ title: 'Codex named it', by: 'extension', at: created + 40e3 }, t({ title: 'Renamed in Codex', named: true, namedMs: now - 60e3 }),
    { seenAt: now }), { title: 'Renamed in Codex', by: 'user', at: now }, 'any later change this extension did not make is the user\'s');
  eq(tr.observed({ title: 'Renamed by itself', by: 'self', at: now - 10e3 }, t({ title: 'Old title', named: true, namedMs: created + 30e3 }), { seenAt: now }),
    null, 'a record written in the last 30 s is not overwritten from a list read before that rename reached Codex');

  /* observe() keeps only top-level conversations. */
  const d2 = tmp('plans2');
  eq(tr.observe(d2, [t({ id: ID(6) }), t({ id: ID(7), kind: 'subagent' }), t({ id: ID(8), kind: 'review' })], { seenAt: now }), 1,
    'records are kept for top-level conversations only');
  eq([fs.readdirSync(d2), tr.observe(d2, [t({ id: ID(6) })], { seenAt: now }), tr.observe(path.join(d2, 'none'), [t()])], [[`${ID(6)}.title.json`], 0, 0],
    'and a second look at the same title writes nothing');
  {
    const d3 = tmp('plans3'), memo = new Map(), file = path.join(d3, `${ID(6)}.title.json`);
    tr.observe(d3, [t({ id: ID(6) })], { seenAt: now, memo });
    fs.writeFileSync(file, 'not read again');
    eq([tr.observe(d3, [t({ id: ID(6) })], { seenAt: now, memo }), fs.readFileSync(file, 'utf8')], [0, 'not read again'],
      'with a memo, a record that matched the conversation\'s title is not read again until that title changes');
    tr.write(d3, ID(7), { title: 'Renamed by itself', by: 'self', at: now - 10e3 });
    const late = t({ id: ID(7), title: 'Old title', named: true, namedMs: now - 60e3 });
    eq([tr.observe(d3, [late], { seenAt: now, memo }), tr.observe(d3, [late], { seenAt: now + 60e3, memo }), tr.read(d3, ID(7)).title],
      [0, 1, 'Old title'], 'but a record that has to wait before taking the title is looked at again, and written once the wait is over');
  }

  /* The worker, as it lists the conversations. */
  const fixture = require('../fixture');
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const install = require(path.join(root, 'src', 'plugin-install.js'));
  const home = tmp('codex-home');
  const at = Date.now();
  fixture.codexHome(home, [
    { id: ID(11), title: 'Not named yet', startMs: at - 3600e3, turns: [{}] },
    { id: ID(12), title: 'Named by Codex', name: 'Named by Codex', startMs: at - 3600e3, turns: [{}] },
    { id: ID(13), title: 'Renamed by the user', name: 'Renamed by the user', startMs: at - 7200e3, turns: [{}] },
    { id: ID(14), title: 'A helper', threadSource: 'subagent', source: JSON.stringify({ subagent: { thread_spawn: { parent_thread_id: ID(11), depth: 1 } } }), turns: [{}] },
  ]);
  fs.writeFileSync(path.join(home, 'session_index.jsonl'), [
    { id: ID(12), thread_name: 'Named by Codex', updated_at: new Date(at - 3600e3 + 20e3).toISOString() },
    { id: ID(13), thread_name: 'Renamed by the user', updated_at: new Date(at - 1800e3).toISOString() },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const plans = install.planDir(home);
  fs.mkdirSync(plans, { recursive: true });
  const was = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    const { ops } = require(path.join(root, 'src', 'codex-worker.js'));
    ops.snapshot({ home });
    const by = (n) => (tr.read(plans, ID(n)) || {}).by || null;
    eq([by(11), by(12), by(13), by(14)], ['extension', 'extension', 'user', null],
      'the worker records a title not named yet and one Codex named as Codex\'s, one named an hour and a half after the start as the user\'s, and none for a sub-agent');
    eq(files.listThreads(home).find((x) => x.id === ID(13)).namedMs, at - 1800e3, 'the time a name was set comes from session_index.jsonl');
  } finally {
    if (was === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = was;
  }
};
