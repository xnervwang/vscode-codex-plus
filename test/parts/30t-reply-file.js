// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The latest reply file beside a Codex conversation's plan (src/reply-file.js): the user's latest messages and what the
 * conversation wrote after them, read from the rollout once a turn has ended, in the form a supervisor's peek reads.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const fixture = require('../fixture');

const UUID = '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f';
const SUP = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4c09';

module.exports = async ({ eq, note, tmp, root }) => {
  const reply = require(path.join(root, 'src', 'reply-file.js'));
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const install = require(path.join(root, 'src', 'plugin-install.js'));
  const workplan = require(path.join(root, 'src', 'workplan.js'));
  const line = require(path.join(root, 'src', 'message-line.js'));
  const { CodexReader } = require(path.join(root, 'src', 'codex-reader.js'));

  /* Rollout rows, oldest first, as Codex 0.164 writes them: a message sent into the conversation is a response_item
     for the model and then a UserMessage item; `legacy` is the user_message event of a thread in legacy history mode. */
  let clock = Date.UTC(2026, 11, 2, 1, 0, 0);
  const at = () => new Date(clock += 1000).toISOString();
  const row = (type, payload) => ({ timestamp: at(), type, payload });
  const sent = (text, clientId = UUID) => {
    const ts = at();
    return [{ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } },
      { timestamp: ts, type: 'event_msg', payload: { type: 'item_completed', thread_id: 'th', turn_id: 'tu',
        item: { type: 'UserMessage', id: 'item-1', client_id: clientId, content: [{ type: 'text', text, text_elements: [] }] }, completed_at_ms: Date.parse(ts) } }];
  };
  const legacy = (text, clientId = UUID) => [row('event_msg', { type: 'user_message', message: text, client_id: clientId })];
  const wrote = (text) => [row('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] })];
  /* Reasoning and a tool call, whose output names the words a reply line is looked for by. */
  const tool = (output = 'the assistant said "assistant" and "user_message"') => [
    row('response_item', { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Thinking it over.' }] }),
    row('response_item', { type: 'function_call', name: 'exec_command', call_id: 'c1', arguments: '{"cmd":"ls"}' }),
    row('response_item', { type: 'function_call_output', call_id: 'c1', output })];
  const start = (id) => [row('event_msg', { type: 'task_started', turn_id: id, started_at: clock / 1000 }),
    row('turn_context', { turn_id: id, model: 'gpt-test', effort: 'high' })];
  const end = (id) => [row('event_msg', { type: 'task_complete', turn_id: id, completed_at: Math.floor(clock / 1000) })];
  const newestFirst = (...parts) => parts.flat().map((l) => JSON.stringify(l)).reverse();
  const atOf = (rows) => Date.parse(rows[rows.length - 1].timestamp);

  const WAKE = '[Wake-up set in this conversation: sent by its timer, not by the user] Look at the export logs.';
  const ENDED = 'Codex Plus notice, not a message from the user: a command this conversation left running detached is no longer running.';
  const NOTICE = 'Supervisor notice from Claude Code Plus: a conversation you lead stopped.';
  const HOOK = '<hook_prompt hook_run_id="stop:1:/work/hooks">Bring the plan up to date.</hook_prompt>';
  const PEER = line.compose({ title: 'Release notes', sourceId: 'claude-code', sessionId: UUID, text: 'The notes are ready.' });
  const FOR_USER = `Sent by the supervisor "Night desk" (${SUP}) for the user:\nRun the tests again.`;
  const AGENTS = '# AGENTS.md instructions\n\n<INSTRUCTIONS>\nRead the rules first.\n</INSTRUCTIONS>';

  /* ── whose messages count ── */
  const typed = sent('Find the retry delay.');
  const forUser = sent(FOR_USER);
  const rows = [
    start('t1'), [row('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: AGENTS }] })], typed,
    wrote('Looking.'), tool(), wrote('It is 8 seconds.\n'), end('t1'),
    start('t2'), sent(WAKE, 'codex-plus-wakeup-1'), wrote('Woke; nothing new.'), end('t2'),
    start('t3'), forUser, wrote('Running them again.'), legacy(HOOK), wrote('All pass.'), end('t3'),
    start('t4'), sent(PEER), wrote('Noted the message.'), sent(NOTICE), wrote('Noted the notice.'), sent(ENDED, 'codex-plus-detached-1'),
    wrote('The command ended.'), end('t4'),
  ];
  const got = reply.replyOf(newestFirst(...rows));
  eq(got.said, [{ text: 'Find the retry delay.', at: atOf(typed) }, { text: FOR_USER, at: atOf(forUser) }],
    'said holds the messages the user typed, oldest first, with when each was sent, and a supervisor\'s message for the user with its first line; '
      + 'not the context Codex adds, a wake-up, a Stop hook\'s prompt, a message from another conversation, a supervisor\'s notice or this extension\'s notice');
  eq([got.lastUserAt, got.reply], [atOf(forUser), 'Running them again.\n\nAll pass.\n\nNoted the message.\n\nNoted the notice.\n\nThe command ended.'],
    'lastUserAt is the newest of them, and reply is every reply written after it, across turns, each trimmed and joined by a blank line, '
      + 'without reasoning or tool output');
  const old = reply.replyOf(newestFirst(start('t1'), legacy('Ship it.'), wrote('Shipped.'), end('t1')));
  eq([old.said.map((x) => x.text), old.reply], [['Ship it.'], 'Shipped.'], 'a user_message event counts as a UserMessage item does');
  eq(reply.replyOf(newestFirst(start('t1'), wrote('Started on my own.'), end('t1'))), { said: [], lastUserAt: 0, reply: 'Started on my own.', full: false },
    'with no message of the user\'s in the lines read, said is empty and reply is everything written');

  /* ── the limits ── */
  {
    const many = [];
    for (let i = 1; i <= 7; i++) many.push(start(`m${i}`), sent(`Message ${i}.`), wrote(`Reply ${i}.`), end(`m${i}`));
    const r = reply.replyOf(newestFirst(...many));
    eq([r.said.map((x) => x.text), r.reply, r.full], [['Message 3.', 'Message 4.', 'Message 5.', 'Message 6.', 'Message 7.'], 'Reply 7.', true],
      `said keeps the user's latest ${reply.MAX_SAID} messages`);
    const long = 'x'.repeat(2500);
    eq(reply.replyOf(newestFirst(sent(long))).said[0].text, `${'x'.repeat(reply.MAX_SAID_CHARS)}...`,
      `a message longer than ${reply.MAX_SAID_CHARS} characters is cut to that many, with "..." after them`);
    const parts = [];
    for (let i = 0; i < 40; i++) parts.push(`Part ${i}: ${'y'.repeat(300)}`);
    const r2 = reply.replyOf(newestFirst(sent('Write a lot.'), ...parts.map(wrote)));
    const whole = parts.join('\n\n');
    eq([r2.reply, r2.reply.length], [`...${whole.slice(-reply.MAX_REPLY_CHARS)}`, reply.MAX_REPLY_CHARS + 3],
      `a reply longer than ${reply.MAX_REPLY_CHARS} characters keeps its last ${reply.MAX_REPLY_CHARS}, with "..." before them, `
        + 'the same as when every part is joined first');
  }

  /* ── written once a turn has ended ── */
  const home = tmp('home');
  const [done, running] = fixture.codexHome(home, [
    { title: 'Retry delay', cwd: '/work', startMs: Date.now() - 600e3, turns: [{}] },
    { title: 'Still going', cwd: '/work', startMs: Date.now() - 300e3, turns: [{ running: true }] },
  ]);
  files.setCodexHome(home);
  const write = (file, parts) => fs.writeFileSync(file, parts.flat(Infinity).map((l) => JSON.stringify(l)).join('\n') + '\n');
  clock = Date.now() - 500e3;
  const first = sent('Find the retry delay.');
  const turn1 = [[row('session_meta', { id: done.id, cwd: '/work', source: 'vscode' })], start('a1'), first, wrote('Looking.'), tool('x'.repeat(300 * 1024)),
    wrote('It is 8 seconds.'), end('a1')];
  write(done.rollout, turn1);
  const dir = install.planDir(home);
  const plan = path.join(dir, `${done.id}.json`);
  const fileOf = (t) => reply.fileOf(dir, t.id);
  const read = (t) => { try { return JSON.parse(fs.readFileSync(fileOf(t), 'utf8')); } catch (_) { return null; } };
  const statesOf = () => ({ [done.id]: files.rolloutState(done.rollout), [running.id]: files.rolloutState(running.rollout) });
  const threads = () => files.listThreads(home);

  eq([reply.update(path.join(home, 'no-such-folder'), threads(), statesOf(), new Map()), fs.existsSync(path.join(home, 'no-such-folder'))], [0, false],
    'with no plans folder, nothing is written and no folder is made');
  fs.mkdirSync(dir, { recursive: true });
  const handled = new Map();
  const st1 = statesOf()[done.id];
  eq(reply.update(dir, threads(), statesOf(), handled), 1, 'one file is written, for the conversation whose turn has ended');
  eq([fileOf(done), fs.existsSync(plan), read(done), read(running)],
    [`${plan.slice(0, -'.json'.length)}.reply.json`, false,
      { format: 1, at: st1.endedMs, lastUserAt: atOf(first), said: [{ text: 'Find the retry delay.', at: atOf(first) }], reply: 'Looking.\n\nIt is 8 seconds.' },
      null],
    'it is the plan\'s path with .reply.json for .json, written though no plan is there yet, with when the turn ended, what the user said and the reply '
      + 'past a tool output larger than the first window read; a conversation whose turn still runs gets none');
  eq(fs.readdirSync(dir).filter((n) => n.endsWith('.tmp')), [], 'no temporary file is left beside it');
  const stamp = fs.statSync(fileOf(done)).mtimeMs;
  eq([reply.update(dir, threads(), statesOf(), handled), reply.update(dir, threads(), statesOf(), new Map()), fs.statSync(fileOf(done)).mtimeMs === stamp],
    [0, 0, true], 'it is not written again for the same turn, by this window or by another one that finds the file already holds it');

  clock = Date.now() - 200e3;
  const busy = [start('a2'), sent('Now ship it.'), wrote('Shipping.')];
  write(done.rollout, [turn1, busy]);
  eq([reply.update(dir, threads(), statesOf(), handled), read(done).at], [0, st1.endedMs], 'while a turn runs, the file stays as the last turn left it');
  const shipped = [wrote('Shipped.'), end('a2')];
  write(done.rollout, [turn1, busy, shipped]);
  const st2 = statesOf()[done.id];
  eq([reply.update(dir, threads(), statesOf(), handled), read(done).at, read(done).said.map((x) => x.text), read(done).reply],
    [1, st2.endedMs, ['Find the retry delay.', 'Now ship it.'], 'Shipping.\n\nShipped.'], 'once that turn has ended, the file is written again');

  /* ── through the reader's snapshot ── */
  {
    const h2 = tmp('home2');
    const [t] = fixture.codexHome(h2, [{ title: 'Snapshot', cwd: '/work', startMs: Date.now() - 600e3, turns: [{ prompt: 'Check the build.' }] }]);
    fs.mkdirSync(install.planDir(h2), { recursive: true });
    const off = new CodexReader({ inline: true });
    await off.refresh({ home: h2 });
    const there = () => fs.existsSync(reply.fileOf(install.planDir(h2), t.id));
    const before = there();
    const on = new CodexReader({ inline: true, replies: () => true });
    await on.refresh({ home: h2 });
    eq([before, there(), JSON.parse(fs.readFileSync(reply.fileOf(install.planDir(h2), t.id), 'utf8')).said.map((x) => x.text)], [false, true, ['Check the build.']],
      'the reader\'s snapshot writes the file only when the extension asks for it, as it does while the work plan runs');
    off.dispose();
    on.dispose();
    files.setCodexHome(home);
  }

  /* ── what a supervisor's peek reads of it ── */
  {
    const core = process.env.AGENT_WORK_PLAN_DIR || path.join(root, '..', 'vscode-agent-plus');
    const peek = path.join(core, 'shared', 'plugin', 'claude', 'steward-peek.py');
    let py = '';
    for (const exe of ['python3', 'python']) {
      const r = cp.spawnSync(exe, ['-c', 'import sys; print(sys.version_info[:2] >= (3, 7))'], { encoding: 'utf8' });
      if (r.status === 0 && r.stdout.trim() === 'True') { py = exe; break; }
    }
    if (!fs.existsSync(peek) || !py) note(`no steward-peek.py at ${peek} or no Python: the file was not read the way peek reads it`);
    else {
      clock = Date.now() - 100e3;
      write(done.rollout, [turn1, busy, shipped, start('a3'), sent(FOR_USER), wrote('Running them again.'), end('a3')]);
      reply.update(dir, threads(), statesOf(), handled);
      const script = [
        'import importlib.util, json, sys',
        'sys.path[:0] = [sys.argv[1], sys.argv[2]]',
        'spec = importlib.util.spec_from_file_location("peek", sys.argv[3])',
        'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
        'fmt, d = m.reply_file(sys.argv[4])',
        'said = [[x["text"].strip(), m.sent_by(x["text"])] for x in d["said"] if not m.is_message(x["text"])]',
        'print(json.dumps([fmt, said, d["reply"]]))',
      ].join('\n');
      /* -B: nothing is written into the Agent Plus checkout, which -I's isolation would not stop. */
      const r = cp.spawnSync(py, ['-I', '-B', '-c', script, path.join(core, 'shared', 'plugin', 'claude'), path.join(core, 'shared', 'plugin', 'hooks'), peek, plan],
        { encoding: 'utf8' });
      let out = null;
      try { out = JSON.parse(r.stdout); } catch (_) { out = r.stdout + r.stderr; }
      eq(out, [1, [['Find the retry delay.', ''], ['Now ship it.', ''], [FOR_USER, `"Night desk" (${SUP})`]], 'Running them again.'],
        'steward-peek.py finds the file from the plan\'s path, reads its format, and names the supervisor that sent the message for the user');
    }
  }

  /* ── deleted with the conversation ── */
  eq([workplan.SIDE_SUFFIXES.includes('.reply.json'), workplan.removeSideFiles(dir, [done.id]), fs.existsSync(fileOf(done))], [true, [], false],
    'it is one of the conversation\'s side files, removed when Codex deletes the conversation and swept with an orphaned plan');
};
