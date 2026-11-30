// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Whose work a detached program is (src/detached-owner.js), and what a scan does with the answer (src/left-running.js
 * scan): a program that leads its own session and is not a shell counts for the conversation whose id it carries only
 * when one of the conversation's commands from the half hour before it started names its program, and never when a
 * word after its program's name starts with `__`, the form a tool's helper mode takes. The verdict is made once and
 * kept in the scan the windows share; the programs that are not the conversation's leave the Agent map's list and the
 * conversation's kinds.
 *
 * /proc and the rollouts are made up for the test.
 */
const fs = require('fs');
const path = require('path');

const ID = (n) => `01a1ab0e-0000-7000-8000-${String(n).padStart(12, '0')}`;

module.exports = async ({ eq, tmp, root }) => {
  const owner = require(path.join(root, 'src', 'detached-owner.js'));
  const left = require(path.join(root, 'src', 'left-running.js'));

  const started = Date.UTC(2026, 10, 18, 7, 0, 0);
  const call = (cmd, ms) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'response_item',
    payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }), call_id: `c${ms}` } });
  const said = (text, ms) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'event_msg', payload: { type: 'agent_message', message: text } });
  const meta = (ms) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'session_meta', payload: {} });

  /* ranBy, on a rollout's lines newest first. */
  const lines = [call('brazil-build release', started - 60e3), call('setsid ./serve.sh --port 9000 &', started - 120e3),
    call('python3 driver.py --all &', started - 40 * 60e3), meta(started - 3600e3)];
  const telemetry = '/home/u/.toolbox/tools/toolbox/2.1/toolbox-telemetry -t brazilcli --payload x';
  eq([owner.ranBy(lines, telemetry, started), owner.ranBy(lines, 'bash ./serve.sh --port 9000', started),
    owner.ranBy(lines, 'setsid -f timeout 300 ./serve.sh', started)], [false, true, true],
  'a program no command names, such as the usage uploader Builder Toolbox leaves after a brazil command, is not the conversation\'s, '
    + 'and a program a command names is the conversation\'s, even behind launchers and their flags');
  eq([owner.ranBy(lines, 'python3 driver.py --all', started), owner.ranBy(lines, 'python3 driver.py --all', 0)], [false, true],
    'a command from more than half an hour before the program started does not count, unless the start time is unknown');
  eq([owner.ranBy([call('sleep 600 &', started + 4000)], 'sleep 600', started), owner.ranBy([call('sleep 600 &', started + 6000)], 'sleep 600', started)],
    [true, false], 'one up to 5 seconds after the start counts, as the two times come from different clocks, and one later does not');
  eq([owner.ranBy([], 'sleep 600', started), owner.ranBy(lines, 'bash', started)], [false, true],
    'with no command in the half hour nothing is named, and a bare shell counts whatever the commands were');

  /* linesBack and owns, on rollout files. */
  const dir = tmp('rollouts');
  const write = (name, rows) => { const f = path.join(dir, name); fs.writeFileSync(f, rows.join('\n') + '\n'); return f; };
  const old = write('old.jsonl', [meta(started - 3 * 3600e3), call('python3 driver.py --all &', started - 2 * 3600e3),
    said('x'.repeat(2000), started - 3600e3), call('make test', started - 10 * 60e3), said('done', started - 5 * 60e3)]);
  const back = owner.linesBack(old, started - owner.RAN_BEFORE_MS);
  eq([back.whole, back.lines.map((l) => JSON.parse(l).payload.arguments)], [true, [JSON.stringify({ cmd: 'make test' })]],
    'reading back stops at the first line stamped before the half hour, keeping only the commands, newest first');
  const long = write('long.jsonl', [meta(started - 3600e3), call('node serve.js &', started - 60e3), said('y'.repeat(1.5 * (1 << 20)), started - 30e3)]);
  eq(owner.linesBack(long, started - owner.RAN_BEFORE_MS).lines.length, 1, 'a line longer than one read is put back together');
  eq([owner.linesBack(long, started - owner.RAN_BEFORE_MS, 1 << 20).whole, owner.linesBack(path.join(dir, 'none.jsonl'), 0)], [false, null],
    'linesBack reports when it stops at its limit, and gives null for a file that is not there');

  const entry = (cmd) => ({ cmd, startMs: started });
  eq([owner.owns(entry('/x/codex amzn __otel-server'), old), owner.owns(entry('make __serve'), write('named.jsonl', [call('make __serve', started - 1000)]))],
    [false, false], 'a program with a word starting with __ after its name is not the conversation\'s, even one a command names');
  eq([owner.owns(entry('make test'), old), owner.owns(entry('/opt/bin/uploader --payload x'), old)], [true, false],
    'otherwise a program a command from the half hour names is the conversation\'s, and one no command names is not');
  eq([owner.owns(entry('/opt/bin/uploader --payload x'), long, { max: 1 << 20 }), owner.owns(entry('uploader'), ''), owner.owns(entry('uploader'), null)],
    [true, true, null], 'one whose half hour starts before the part of the rollout read back counts, as does one whose rollout is compressed; with no rollout yet, '
    + 'it cannot be told');

  /* A made-up /proc for a scan. */
  const procDir = tmp('proc');
  fs.writeFileSync(path.join(procDir, 'stat'), `btime ${Math.round(started / 1000) - 10}\n`);
  const put = (pid, { comm, ppid = 1, sid = 0, start = 1000, argv, env = {} }) => {
    const d = path.join(procDir, String(pid));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'stat'), `${pid} (${comm}) S ${ppid} 0 ${sid} ${Array(15).fill(0).join(' ')} ${start} 0 0\n`);
    fs.writeFileSync(path.join(d, 'cmdline'), (argv || [comm]).join('\0') + '\0');
    fs.writeFileSync(path.join(d, 'environ'), Object.entries({ HOME: '/h', ...env }).map(([k, v]) => `${k}=${v}`).join('\0') + '\0');
  };
  /* Started 10 s after boot: `started`. */
  put(10, { comm: 'tool', sid: 10, argv: ['/opt/tool/bin/tool', 'serve', '__metrics'], env: { CODEX_THREAD_ID: ID(1) } });
  put(11, { comm: 'codex', sid: 11, argv: ['/t/codex', 'amzn', '__otel-server'], env: { CODEX_THREAD_ID: ID(5) } });
  put(20, { comm: 'python3', sid: 20, argv: ['python3', 'driver.py', '--all'], env: { CODEX_THREAD_ID: ID(2) } });
  put(30, { comm: 'uploader', sid: 30, argv: ['/opt/bin/uploader', '--payload', 'x'], env: { CODEX_THREAD_ID: ID(3) } });
  put(31, { comm: 'bash', argv: ['bash', '-c', 'make all'], env: { CODEX_THREAD_ID: ID(3) } });
  put(40, { comm: 'node', sid: 40, argv: ['node', 'serve.js'], env: { CODEX_THREAD_ID: ID(4) } });
  const rollouts = {
    [ID(1)]: write('t1.jsonl', [call('tool build --all', started - 60e3)]),
    [ID(2)]: write('t2.jsonl', [call('setsid python3 driver.py --all &', started - 2000)]),
    [ID(3)]: write('t3.jsonl', [call('brazil-build release', started - 60e3), call('nohup bash -c "make all" &', started - 30e3)]),
  };
  const asked = [];
  const rolloutOf = (id) => { asked.push(id); return rollouts[id] || null; };
  const share = path.join(tmp('plans'), left.SHARE_DIR);
  fs.mkdirSync(path.dirname(share), { recursive: true });
  const file = path.join(share, left.SHARE_FILE);
  const sessionsDir = tmp('sessions');
  const now = started + 60e3;

  const first = left.scan({ proc: procDir, sessionsDir, share, now, rolloutOf });
  const pids = (list) => list.map((e) => [e.thread, e.pid]);
  eq(pids(first.detached), [[ID(2), 20], [ID(3), 31], [ID(4), 40]],
    'the Agent map lists a leader named by a command of its conversation, a detached shell, and a leader whose conversation has no rollout yet');
  eq(pids(first.foreign), [[ID(1), 10], [ID(3), 30]], 'and not a tool\'s helper mode, even one whose tool a command names, or a leader no command names');
  eq(first.threads[ID(5)], undefined, 'the OpenTelemetry server the Toolbox build of codex starts is a codex process, and not listed either way');
  eq([first.threads[ID(1)], first.threads[ID(2)], first.threads[ID(3)], first.threads[ID(4)]], [undefined, ['detached'], ['detached'], ['detached']],
    'a conversation whose only detached program is not its work is not running; a conversation that also has a program of its own is running');
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const startOf = first.detached.find((e) => e.pid === 20).start;
  eq([d.checked, pids(d.foreign), pids(d.detached), d.threads[ID(1)]],
    [{ [`${ID(1)}:10:${startOf}`]: false, [`${ID(2)}:20:${startOf}`]: true, [`${ID(3)}:30:${startOf}`]: false }, pids(first.foreign), pids(first.detached), undefined],
    'the shared scan keeps each verdict, and lists what it took out, so a build without the check reads the same answer');

  asked.length = 0;
  const again = left.scan({ proc: procDir, sessionsDir, share, now: now + left.SHARE_MS, rolloutOf });
  eq([asked, pids(again.detached), pids(again.foreign)], [[ID(4)], pids(first.detached), pids(first.foreign)],
    'the next scan takes the verdicts from the shared scan and asks again only about the one whose conversation had no rollout');
  rollouts[ID(4)] = write('t4.jsonl', [call('brazil-build', started - 60e3)]);
  const later = left.scan({ proc: procDir, sessionsDir, share, now: now + 2 * left.SHARE_MS, rolloutOf });
  eq([pids(later.foreign).some(([t]) => t === ID(4)), later.threads[ID(4)]], [true, undefined],
    'once that rollout is there, the leader it does not name is taken out too');

  const owners = new Map();
  asked.length = 0;
  left.scan({ proc: procDir, sessionsDir, now, rolloutOf, owners });
  const firstAsked = asked.length;
  asked.length = 0;
  left.scan({ proc: procDir, sessionsDir, now: now + 1, rolloutOf, owners });
  eq([firstAsked, asked.length, owners.size], [4, 0, 4], 'with no shared scan, the worker keeps the verdicts itself');
  fs.rmSync(path.join(procDir, '20'), { recursive: true, force: true });
  left.scan({ proc: procDir, sessionsDir, now: now + 2, rolloutOf, owners });
  eq([...owners.keys()].some((k) => k.startsWith(`${ID(2)}:`)), false, 'and drops the verdict of a program that has gone');

  const r = left.leftRunning({ proc: procDir, sessionsDir, now: now + 3, rolloutOf: () => null });
  eq([pids(r.foreign), pids(r.detached)], [[[ID(1), 10]], [[ID(3), 30], [ID(3), 31], [ID(4), 40]]],
    'leftRunning passes on what is not the conversations\' work; without a rollout only the __ word decides');
};
