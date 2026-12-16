// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A conversation renaming itself (src/retitle.js): the work plan's set_title puts <key>.json in retitle/, one window
 * renames it to <key>.claimed, checks the call in the conversation's own rollout, sets the name and writes
 * <key>.result.json. Before renaming, the window checks the request against who gave the conversation its title
 * (src/title-record.js):
 * a title wider than 32 is refused, a title the user chose or one the conversation or its supervisor set less than a
 * day ago only gives way to a rename the user asked for.
 */
const fs = require('fs');
const path = require('path');

const A = '01a1b8e8-f7e2-7251-95a9-a95b65992841';
const B = '01a1b8e8-f7e2-7251-95a9-a95b65992842';

module.exports = async ({ eq, tmp, root }) => {
  const rt = require(path.join(root, 'src', 'retitle.js'));
  const tr = require(path.join(root, 'src', 'title-record.js'));
  const data = tmp('retitle-data');
  const folder = path.join(data, rt.DIR);
  fs.mkdirSync(folder, { recursive: true });
  let now = Date.UTC(2026, 10, 27, 12, 0, 0);
  const iso = (ms) => new Date(ms).toISOString();
  const rollouts = { [A]: path.join(data, 'a.jsonl'), [B]: path.join(data, 'b.jsonl') };
  for (const f of Object.values(rollouts)) fs.writeFileSync(f, '');
  const call = (id, title, at, extra = {}) => fs.appendFileSync(rollouts[id], JSON.stringify({ timestamp: iso(at), type: 'response_item',
    payload: { type: 'function_call', name: 'set_title', namespace: 'mcp__work_plan', arguments: JSON.stringify({ plan: `/p/${id}.json`, title }),
      call_id: 'call_1', ...extra } }) + '\n');
  const shell = (id, cmd, at) => fs.appendFileSync(rollouts[id], JSON.stringify({ timestamp: iso(at), type: 'response_item',
    payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }), call_id: 'call_2' } }) + '\n');
  let keyN = 0;
  const ask = (id, title, { via = 'tool', agent = 'Codex', asked } = {}) => {
    const key = `k${String(++keyN).padStart(12, '0')}`;
    fs.writeFileSync(path.join(folder, `${key}.json`), JSON.stringify({ format: 1, key, agent, sessionId: id, title, at: now, via,
      ...(asked === undefined ? {} : { asked }) }));
    return key;
  };
  const result = (key) => { try { return JSON.parse(fs.readFileSync(path.join(folder, `${key}.result.json`), 'utf8')); } catch (_) { return null; } };
  const left = () => fs.readdirSync(folder).sort();
  const renamed = [], bys = [];
  let renameAnswer = { outcome: 'done' };
  let shown = [A], trusted = true;
  const tail = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).reverse();
  let slept = 0;
  const host = rt.createRetitle({ dir: () => data, shownHere: () => shown, rolloutOf: (id) => rollouts[id] || '', tail,
    refuse: (id, name, { asked }) => tr.refusal(tr.read(data, id), { title: name, asked, now }),
    rename: async (id, name, how) => { renamed.push([id, name]); bys.push(how && how.by); return renameAnswer; }, trusted: () => trusted, now: () => now,
    sleep: async (ms) => { slept += ms; now += ms; } });

  /* Shown here: taken at once. */
  call(A, '  Fix the  retry delay 📩 ', now - 1000);
  let k = ask(A, '  Fix the  retry delay 📩 ');
  await host.tick();
  let r = result(k);
  eq([r && r.outcome, r && r.title, renamed, left()], ['done', 'Fix the retry delay', [[A, 'Fix the retry delay']], [`${k}.result.json`]],
    'the window showing the conversation takes its request at once and sets the name without the envelope or extra spaces, leaving only the answer file');
  eq([r.format, r.key, typeof r.reason, r.at], [1, k, 'string', now], 'the answer has the format, the key, a reason and the time it was written');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* Not shown here: taken after OTHERS_WAIT_MS. */
  renamed.length = 0;
  call(B, 'Export archived rows', now);
  k = ask(B, 'Export archived rows');
  await host.tick();
  eq([left(), renamed.length], [[`${k}.json`], 0], 'this window first leaves alone a request for a conversation it does not show');
  now += rt.OTHERS_WAIT_MS;
  await host.tick();
  eq([result(k) && result(k).outcome, renamed], ['done', [[B, 'Export archived rows']]], `and takes it once the request has waited ${rt.OTHERS_WAIT_MS} ms`);
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* The call is not in the conversation's own rollout: refused, after reading it again for a while. */
  renamed.length = 0; slept = 0;
  call(B, 'A title asked by B', now);
  k = ask(A, 'A title asked by B');
  await host.tick();
  r = result(k);
  eq([r && r.outcome, renamed.length, slept >= rt.VERIFY_MS], ['refused', 0, true],
    'a request whose call is not in that conversation\'s own rollout is refused, but only after the window has kept reading the rollout for as long as Codex may take to write the call');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* The call is written after the request was taken. */
  renamed.length = 0;
  const late = ask(A, 'Written late');
  const t0 = now;
  const host2 = rt.createRetitle({ dir: () => data, shownHere: () => [A], rolloutOf: (id) => rollouts[id], tail,
    rename: async (id, name) => { renamed.push([id, name]); return { outcome: 'done' }; }, now: () => now,
    sleep: async (ms) => { now += ms; if (now - t0 >= 1500 && !fs.readFileSync(rollouts[A], 'utf8').includes('Written late')) call(A, 'Written late', t0); } });
  await host2.tick();
  eq([result(late) && result(late).outcome, renamed], ['done', [[A, 'Written late']]], 'the window reads the rollout again and finds a call that Codex records only after the request was taken');
  fs.unlinkSync(path.join(folder, `${late}.result.json`));

  /* An old call with the same title does not count. */
  renamed.length = 0;
  call(A, 'Asked long ago', now - 10 * 60e3);
  k = ask(A, 'Asked long ago');
  await host.tick();
  eq([result(k) && result(k).outcome, renamed.length], ['refused', 0], 'a request is refused when the only call asking for its title was recorded long before it');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* Marks only, and a long title. */
  call(A, '📩 👑', now);
  k = ask(A, '📩 👑');
  await host.tick();
  eq(result(k) && result(k).outcome, 'refused', 'a title that is nothing but marks is refused');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));
  renamed.length = 0;
  const long = 'x'.repeat(200);
  call(A, long, now);
  k = ask(A, long);
  await host.tick();
  eq([result(k) && result(k).outcome, /200 wide, over the limit of 32/.test((result(k) || {}).reason || ''), renamed.length], ['refused', true, 0],
    'a title wider than 32 is refused with its width in the answer');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* Who gave the conversation its title. */
  const answered = async (title, opts) => { bys.length = 0; const key = ask(A, title, opts); await host.tick(); const r = result(key);
    fs.unlinkSync(path.join(folder, `${key}.result.json`)); return [r && r.outcome, r && r.reason, bys.slice()]; };
  tr.write(data, A, { title: 'Chosen by the user', by: 'user', at: now - 7 * 86400e3 });
  call(A, 'A self chosen title', now);
  const own = await answered('A self chosen title');
  eq([own[0], /the user named this conversation/.test(own[1]), own[2]], ['refused', true, []], 'a title the user chose is not changed by the conversation');
  const unbacked = await answered('A self chosen title', { asked: true });
  eq([unbacked[0], unbacked[2]], ['refused', []], 'and a request marked as asked is refused when the recorded call does not say asked');
  /* Asking counts only when the user's own last message before the call is under half an hour old. */
  const typed = (id, text, at) => fs.appendFileSync(rollouts[id], JSON.stringify({ timestamp: iso(at), type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }) + '\n');
  typed(A, 'Please call this one "Asked an hour ago".', now - 3600e3);
  call(A, 'Asked an hour ago', now, { arguments: JSON.stringify({ plan: `/p/${A}.json`, title: 'Asked an hour ago', asked: true }) });
  const stale = await answered('Asked an hour ago', { asked: true });
  eq([stale[0], /typed nothing in this conversation in the 30 minutes/.test(stale[1])], ['refused', true],
    'a request marked as asked, whose call comes an hour after the user last typed, is refused');
  typed(A, 'Rename this conversation to "The user asked for this".', now - 60e3);
  typed(A, 'Codex Plus notice, not a message from the user: a command stopped.', now - 30e3);
  call(A, 'The user asked for this', now, { arguments: JSON.stringify({ plan: `/p/${A}.json`, title: 'The user asked for this', asked: true }) });
  eq(await answered('The user asked for this', { asked: true }), ['done', 'renamed', ['user']],
    'one a minute after the user typed goes ahead as the user\'s, though a notice came in between');
  typed(A, 'Sent by the supervisor "Night desk" (01a1b0b0-0000-7000-8000-0000000000aa) for the user:\nRename it to "From the supervisor".', now - 20e3);
  for (const f of [rollouts[A]]) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').split('\n').filter((l) => !l.includes('a minute after') && !l.includes('Rename this conversation to')).join('\n'));
  call(A, 'From the supervisor', now, { arguments: JSON.stringify({ plan: `/p/${A}.json`, title: 'From the supervisor', asked: true }) });
  eq((await answered('From the supervisor', { asked: true }))[0], 'refused', 'and a message a supervisor sent is not the user\'s own'); 
  typed(A, 'Have a look at the tests when you can.', now - 300e3);
  typed(A, 'Sent by the supervisor "Night desk" (01a1b0b0-0000-7000-8000-0000000000aa) for the user:\nRename it to "Passed on for the user".', now - 20e3);
  call(A, 'Passed on for the user', now, { arguments: JSON.stringify({ plan: `/p/${A}.json`, title: 'Passed on for the user', asked: true }) });
  eq((await answered('Passed on for the user', { asked: true }))[0], 'refused',
    'nor is one the user typed before a supervisor\'s message: the last message that counts before the call is the supervisor\'s');
  tr.write(data, A, { title: 'Renamed an hour ago', by: 'self', at: now - 3600e3 });
  call(A, 'Again within the day', now);
  const again = await answered('Again within the day');
  eq([again[0], /it can be renamed again after/.test(again[1])], ['refused', true], 'a conversation renamed less than a day ago is not renamed again');
  typed(A, 'Call it "Asked on the command line".', now - 60e3);
  shell(A, `python3 retitle.py --asked ${A} "Asked on the command line"`, now);
  eq(await answered('Asked on the command line', { via: 'command', asked: true }), ['done', 'renamed', ['user']],
    'unless the user asked, which retitle.py marks with --asked');
  shell(A, `python3 retitle.py ${A} "Not asked on the command line"`, now);
  const notAsked = await answered('Not asked on the command line', { via: 'command', asked: true });
  eq([notAsked[0], notAsked[2]], ['refused', []], 'and a command without --asked does not back a request that says the user asked');
  tr.write(data, A, { title: 'Codex named it', by: 'extension', at: now - 3600e3 });
  call(A, 'Its own title now', now);
  eq(await answered('Its own title now'), ['done', 'renamed', ['self']], 'the conversation may change a title Codex gave it, and the rename counts as its own');
  fs.unlinkSync(tr.fileOf(data, A));

  /* Codex refuses. */
  renameAnswer = { outcome: 'failed', reason: 'no such thread' };
  call(A, 'Refused by Codex', now);
  k = ask(A, 'Refused by Codex');
  await host.tick();
  r = result(k);
  eq([r && r.outcome, r && r.reason, r && r.title], ['failed', 'no such thread', ''], 'when Codex does not rename it, the answer says failed and why');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));
  renameAnswer = { outcome: 'done' };

  /* The shell command, approved by the user. */
  renamed.length = 0;
  shell(A, "python3 /x/hooks/retitle.py <<'EOF'\nBy the command\nEOF", now);
  k = ask(A, 'By the command\n', { via: 'command' });
  await host.tick();
  eq([result(k) && result(k).outcome, renamed], ['done', [[A, 'By the command']]], 'a request from the retitle.py command is believed when the conversation ran it with that title');
  fs.unlinkSync(path.join(folder, `${k}.result.json`));

  /* Not this window's to answer. */
  renamed.length = 0;
  call(A, 'For OpenCode', now);
  k = ask(A, 'For OpenCode', { agent: 'OpenCode' });
  await host.tick();
  eq([left(), renamed.length], [[`${k}.json`], 0], 'a request naming another agent is left alone');
  fs.unlinkSync(path.join(folder, `${k}.json`));
  trusted = false;
  call(A, 'In Restricted Mode', now);
  k = ask(A, 'In Restricted Mode');
  await host.tick();
  eq([left(), renamed.length], [[`${k}.json`], 0], 'in Restricted Mode no request is taken');
  trusted = true;

  /* Another window took it first. */
  const claimed = path.join(folder, `${k}.claimed`);
  fs.renameSync(path.join(folder, `${k}.json`), claimed);
  await host.tick();
  eq([left(), renamed.length], [[`${k}.claimed`], 0], 'this window leaves alone a request another window has taken');

  /* Old files go. */
  const old = (Date.now() - rt.STALE_MS - 60e3) / 1000;
  fs.utimesSync(claimed, old, old);
  const realNow = now;
  now = Date.now();
  await host.tick();
  eq(left(), [], `files in retitle/ older than ${rt.STALE_MS / 60e3} minutes are removed`);
  now = realNow;

  /* trusted() is called only when there is a request to act on. */
  let asked = 0;
  const quiet = (dir) => rt.createRetitle({ dir: () => dir, rolloutOf: () => '', tail: () => [], rename: async () => ({ outcome: 'done' }),
    trusted: () => { asked += 1; return true; }, now: () => now });
  await quiet(data).tick();
  await quiet(tmp('retitle-none')).tick();
  eq(asked, 0, 'a tick on an empty retitle/ folder, or on a missing one, does not call trusted()');
  call(A, 'Asked for once', now);
  k = ask(A, 'Asked for once');
  await quiet(data).tick();
  eq(asked > 0, true, 'a tick with a request in the folder does');
  for (const n of left()) fs.unlinkSync(path.join(folder, n));

  eq([rt.cleanTitle('  a\tb  📩'), rt.cleanTitle('✉️ c 👑'), rt.cleanTitle('')], ['a b', 'c', ''], 'cleanTitle takes out the marks and extra spaces');
};
