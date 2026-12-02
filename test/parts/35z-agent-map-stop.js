// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The Agent map's Stop (src/map-stop.js): the pid and job id the page sends are checked against the work the map lists
 * and against the process now holding the pid; a claude --bg session is stopped with `claude stop <job>` run with its own
 * process's executable, never killed; anything else is sent SIGTERM by pid, to its process group when it leads one.
 *
 * Most cases read a made-up /proc in a scratch folder and record what would be run and signalled instead. The last ones
 * stop real processes: a group of two node processes, and a stand-in `claude` that prints what Claude Code prints.
 * The page's Stop button is covered by test/parts/61f-agent-map-work-page.js.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

const ID = '01a1f0f0-0000-7000-8000-000000000001';
const SELF = 900, PARENT = 800;

/* A stat line with the fields src/map-stop.js reads: the parent, the process group and the start time. */
function writeProc(proc, pid, { ppid = 1, pgrp = pid, start = '1000', exe } = {}) {
  const dir = path.join(proc, String(pid));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'stat'), `${pid} (some prog) S ${ppid} ${pgrp} ${pgrp} 0 -1 4194304 0 0 0 0 0 0 0 0 20 0 1 0 ${start} 1000 10 0\n`);
  if (exe) fs.symlinkSync(exe, path.join(dir, 'exe'));
}

module.exports = async ({ eq, note, tmp, root }) => {
  const { createMapStop, statOf, isClaude, stopConfirmed, runFile } = require(path.join(root, 'src', 'map-stop'));
  if (process.platform === 'win32') { note('the Agent map\'s Stop is not checked on Windows, which has no process groups or /proc for this test to fake'); return; }

  /* ── made-up processes ── */
  const proc = tmp('proc'), bin = tmp('bin');
  const claude = path.join(bin, 'claude'), sh = path.join(bin, 'sh');
  const native = path.join(bin, 'share', 'claude', 'versions', '2.1.330');
  fs.mkdirSync(path.dirname(native), { recursive: true });
  for (const f of [claude, sh, native]) fs.writeFileSync(f, '');
  writeProc(proc, PARENT, { ppid: 1, pgrp: 700 });
  writeProc(proc, SELF, { ppid: PARENT, pgrp: 700 });
  writeProc(proc, 700, { ppid: 1, pgrp: 700, start: '700' });
  writeProc(proc, 60, { pgrp: 55, start: '300', exe: claude });
  writeProc(proc, 61, { pgrp: 55, start: '310', exe: native });
  writeProc(proc, 62, { pgrp: 55, start: '320', exe: sh });
  writeProc(proc, 4100, { start: '41000' });
  writeProc(proc, 50, { pgrp: 11, start: '500' });
  writeProc(proc, 4300, { start: '43001' });

  const listed = [
    { thread: ID, pid: 4100, start: '41000', startMs: 1, cmd: 'sleep 600' },
    { thread: ID, pid: 4300, start: '43000', startMs: 2, cmd: 'sleep 700' },
    { thread: ID, pid: PARENT, start: '1000', startMs: 3, cmd: 'code' },
    { thread: ID, pid: 700, start: '700', startMs: 4, cmd: 'bash' },
    { thread: ID, kind: 'claudeWorker', pid: 50, start: '500', startMs: 5, cmd: 'claude -p go', name: 'night worker', job: '' },
    { thread: ID, kind: 'claudeBg', pid: 60, start: '300', startMs: 6, cmd: '', name: 'night suite', job: 'abcd1234' },
    { thread: ID, kind: 'claudeBg', pid: 61, start: '310', startMs: 7, cmd: '', name: 'other suite', job: 'beef0001' },
    { thread: ID, kind: 'claudeBg', pid: 62, start: '320', startMs: 8, cmd: '', name: 'wrapped suite', job: 'beef0002' },
    { thread: ID, kind: 'command', pid: 0, start: '', startMs: 9, cmd: 'npm run watch', name: '', job: '' },
  ];
  /* One stopper per case, recording what it ran, signalled, logged and refreshed. `refuse` lists the signal targets
     process.kill throws for, as { [target]: code }. */
  const make = ({ entries = () => listed, answer = () => ({ code: 0, stdout: '', stderr: '' }), refuse = {}, at = proc } = {}) => {
    const r = { ran: [], killed: [], logged: [], refreshed: 0 };
    r.stopper = createMapStop({ entries, proc: at, self: SELF, log: (l) => r.logged.push(l), refresh: () => { r.refreshed++; },
      run: async (file, args) => { r.ran.push([file, args]); return answer(file, args); },
      kill: (pid, signal) => {
        r.killed.push([pid, signal]);
        if (refuse[pid]) throw Object.assign(new Error(`kill ${refuse[pid]}`), { code: refuse[pid] });
      } });
    return r;
  };
  const stop = async (ask, opts) => { const r = make(opts); r.outcome = await r.stopper.stop(ID, ask); return r; };

  /* ── claude --bg ── */
  {
    const r = await stop({ pid: 60, job: 'abcd1234' }, { answer: () => ({ code: 0, stdout: 'stopped abcd1234\n', stderr: '' }) });
    eq([r.outcome, r.ran, r.killed, r.refreshed], ['stopped', [[claude, ['stop', 'abcd1234']]], [], 1],
      'a claude --bg session is stopped with claude stop and its job id, run with its own process\'s executable; it is not killed, and the map is drawn again');
    const n = await stop({ pid: 61, job: 'beef0001' }, { answer: () => ({ code: 0, stdout: 'stopped beef0001\n', stderr: '' }) });
    eq([n.outcome, n.ran.map(([f]) => f)], ['stopped', [native]], 'so is one whose program is a version in the native installer\'s claude/versions folder');
  }
  {
    const chat = 'I can help with that. Which session would you like me to stop? Please share more details about abcd1234.\n';
    const said = await stop({ pid: 60, job: 'abcd1234' }, { answer: () => ({ code: 0, stdout: chat, stderr: '' }) });
    const two = await stop({ pid: 60, job: 'abcd1234' }, { answer: () => ({ code: 0, stdout: 'stopped abcd1234\nand something else\n', stderr: '' }) });
    const none = await stop({ pid: 60, job: 'abcd1234' }, { answer: () => ({ code: 1, stdout: '', stderr: "No session matching 'abcd1234'. Run 'claude agents' to list running sessions.\n" }) });
    const other = await stop({ pid: 60, job: 'abcd1234' }, { answer: () => ({ code: 0, stdout: 'stopped beef0001\n', stderr: '' }) });
    eq([said.outcome, two.outcome, none.outcome, other.outcome, [said, two, none, other].map((x) => x.killed.length + x.refreshed)],
      ['failed', 'failed', 'failed', 'failed', [1, 1, 1, 1]],
      'an answer that is not the one line "stopped <job>" with a zero exit is not taken as stopped: a conversation, more than one line, an error, another job; '
      + 'nothing is killed instead and the map is drawn again');
    eq([/did not confirm the stop/.test(said.logged.join('\n')), /No session matching/.test(none.logged.join('\n'))], [true, true],
      'and the log says so, with the first line of the answer');
  }
  {
    const r = await stop({ pid: 62, job: 'beef0002' });
    eq([r.outcome, r.ran, r.killed, /which is not a Claude Code program on disk/.test(r.logged.join('\n'))], ['failed', [], [], true],
      'a session whose process runs something other than Claude Code\'s program, such as a launcher script, is left running: nothing is run or killed');
  }
  {
    const r = await stop({ pid: 60, job: 'abcd1234' }, { entries: () => listed.map((x) => (x.pid === 60 ? { ...x, start: '299' } : x)) });
    eq([r.outcome, r.ran, r.killed], ['gone', [], []], 'nor one whose pid is now held by a process that started at another time');
    const odd = await stop({ pid: 60, job: '../x' }, { entries: () => listed.map((x) => (x.pid === 60 ? { ...x, job: '../x' } : x)) });
    const empty = await stop({ pid: 60, job: '' }, { entries: () => listed.map((x) => (x.pid === 60 ? { ...x, job: '' } : x)) });
    eq([odd.outcome, odd.ran, empty.outcome, empty.killed], ['refused', [], 'refused', []],
      'a job id that is not eight hex digits is not run, and a claude --bg session listed with no job id is not killed');
  }
  {
    const bare = tmp('no-proc');
    const lsof = (file, args) => (file === 'lsof' ? { code: 0, stdout: `p60\nftxt\nn${claude}\nftxt\nn/usr/lib/libc.dylib\n`, stderr: '' }
      : { code: 0, stdout: 'stopped abcd1234\n', stderr: '' });
    const r = await stop({ pid: 60, job: 'abcd1234' }, { at: bare, answer: lsof });
    eq([r.outcome, r.ran], ['stopped', [['lsof', ['-a', '-p', '60', '-d', 'txt', '-Fn']], [claude, ['stop', 'abcd1234']]]],
      'without /proc the program is the one lsof lists as the process\'s text');
  }

  /* ── a process ── */
  {
    const leader = await stop({ pid: 4100, job: '' }, { refuse: { [-4100]: 'EPERM' } });
    eq([leader.outcome, leader.killed, leader.ran], ['stopped', [[-4100, 'SIGTERM'], [4100, 'SIGTERM']], []],
      'a process that leads its process group is sent SIGTERM to the group first, and when that fails to the process alone; claude stop is not run');
    const whole = await stop({ pid: 4100, job: '' });
    eq([whole.outcome, whole.killed], ['stopped', [[-4100, 'SIGTERM']]], 'and when the group is signalled that is all');
    const worker = await stop({ pid: 50, job: '' });
    eq([worker.outcome, worker.killed], ['stopped', [[50, 'SIGTERM']]], 'one in another\'s group, as a claude -p worker under a command, is signalled alone');
    const mine = await stop({ pid: 700, job: '' });
    eq([mine.outcome, mine.killed], ['stopped', [[700, 'SIGTERM']]], 'and so is the leader of this window\'s own process group, whose group is never signalled');
    const stuck = await stop({ pid: 50, job: '' }, { refuse: { 50: 'EPERM' } });
    eq([stuck.outcome, /could not stop pid 50: EPERM/.test(stuck.logged.join('\n')), stuck.refreshed], ['failed', true, 1],
      'a refused signal is logged, the stop comes back failed, and the map is drawn again');
  }
  {
    const reused = await stop({ pid: 4300, job: '' });
    const unlisted = await stop({ pid: 4400, job: '' });
    const wrongJob = await stop({ pid: 60, job: '' });
    const other = await stop({ pid: 4100, job: '' }, { entries: (t) => (t === ID ? [] : listed) });
    const broken = await stop({ pid: 4100, job: '' }, { entries: () => { throw new Error('no scan'); } });
    eq([reused, unlisted, wrongJob, other, broken].map((x) => [x.outcome, x.killed.length, x.ran.length, x.refreshed]),
      [['gone', 0, 0, 1], ['gone', 0, 0, 1], ['gone', 0, 0, 1], ['gone', 0, 0, 1], ['gone', 0, 0, 1]],
      'nothing is signalled or run for a pid now held by a process that started later than the one listed, a pid not listed, '
      + 'a pid listed with another job id, a pid listed only for another conversation, or a list that cannot be read; the map is drawn again');
  }
  {
    const self = await stop({ pid: SELF, job: '' }, { entries: () => [{ pid: SELF, start: '1000' }] });
    const parent = await stop({ pid: PARENT, job: '' });
    const bad = await Promise.all([{ pid: 0, job: '' }, { pid: 1, job: '' }, { pid: -4100, job: '' }, { pid: '4100', job: '' }, null].map((a) => stop(a)));
    eq([self.outcome, parent.outcome, self.killed, parent.killed, bad.map((x) => [x.outcome, x.killed.length])],
      ['refused', 'refused', [], [], [['refused', 0], ['refused', 0], ['refused', 0], ['refused', 0], ['refused', 0]]],
      'this window\'s own process and its parents are never signalled, nor a pid of 0 or 1, a negative one, or one that is not a number');
    const terminal = await stop({ pid: 0, job: '' });
    eq([terminal.outcome, terminal.killed], ['refused', []], 'a background terminal only this window\'s Codex reports has no pid to stop');
  }

  /* ── the pieces ── */
  eq([isClaude('/opt/claude-code/2.1.330/claude'), isClaude('/x/claude.exe'), isClaude('/h/.local/share/claude/versions/2.1.330'),
    isClaude('/bin/sh'), isClaude('/h/.local/share/other/versions/2.1.330'), isClaude('/usr/bin/node'), isClaude('')],
  [true, true, true, false, false, false, false], 'Claude Code\'s program is a file named claude, or a version in claude/versions');
  eq([stopConfirmed({ code: 0, stdout: 'stopped abcd1234\n' }, 'abcd1234'), stopConfirmed({ code: 0, stdout: 'removed abcd1234' }, 'abcd1234'),
    stopConfirmed({ code: 1, stdout: 'stopped abcd1234\n' }, 'abcd1234'), stopConfirmed({ code: 0, stdout: 'Stopped abcd1234' }, 'abcd1234'), stopConfirmed(null, 'abcd1234')],
  [true, true, false, false, false], 'only a zero exit with the one line stopped or removed and the job id counts as stopped');
  {
    const own = statOf(process.pid);
    const hasProc = !!own;
    eq(hasProc ? [/^\d+$/.test(own.start), Number.isInteger(own.pgrp), own.ppid === process.ppid] : [true, true, true], [true, true, true],
      'the stat file of a running process gives its start time, process group and parent');
    eq([statOf(4100, proc), statOf(4999, proc)], [{ ppid: 1, pgrp: 4100, start: '41000' }, null], 'and none for a pid with no process');
  }

  /* ── real processes ── */
  if (!statOf(process.pid)) return;
  {
    /* A process leading its own group, as setsid makes one, with a child in the group. Both hold the write end of the
       pipe the test reads, which ends only once both have exited. */
    const script = 'const c = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1e6)"], { stdio: ["ignore", "inherit", "ignore"] });'
      + 'process.stdout.write(c.pid + "\\n"); setInterval(() => {}, 1e6);';
    const lead = cp.spawn(process.execPath, ['-e', script], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const ended = new Promise((resolve) => lead.stdout.on('end', resolve));
    const exited = new Promise((resolve) => lead.on('exit', (code, signal) => resolve(signal)));
    await new Promise((resolve) => lead.stdout.on('data', (b) => { out += b; if (out.includes('\n')) resolve(); }));
    const child = Number(out.trim());
    const st = statOf(lead.pid);
    const before = [st && st.pgrp === lead.pid, (statOf(child) || {}).pgrp === lead.pid];
    const logged = [];
    const stopper = createMapStop({ entries: () => [{ thread: ID, pid: lead.pid, start: st.start, startMs: 1, cmd: 'node -e ...' }], log: (l) => logged.push(l) });
    let guard;
    const outcome = await stopper.stop(ID, { pid: lead.pid, job: '' });
    const done = await Promise.race([Promise.all([exited, ended]).then(([signal]) => signal),
      new Promise((resolve) => { guard = setTimeout(() => resolve('still running after 20 s'), 20000); })]);
    clearTimeout(guard);
    if (done !== 'SIGTERM') { try { process.kill(-lead.pid, 'SIGKILL'); } catch (_) { /* gone */ } }
    eq([before, outcome, done, logged], [[true, true], 'stopped', 'SIGTERM', [`agent map: sent SIGTERM to process group ${lead.pid}`]],
      'a real process leading its group is stopped with SIGTERM, and the child in its group with it');
  }
  {
    /* A stand-in for Claude Code's program, named claude, answering as `claude stop` does; and a launcher that reads
       the words as a prompt. */
    const dir = tmp('real-claude'), fakeProc = tmp('real-proc');
    const real = path.join(dir, 'claude'), launcher = path.join(dir, 'other', 'claude');
    fs.mkdirSync(path.dirname(launcher), { recursive: true });
    fs.writeFileSync(real, '#!/bin/sh\n[ "$1" = stop ] && [ "$#" = 2 ] && { echo "stopped $2"; exit 0; }\necho "unexpected: $*" >&2\nexit 2\n', { mode: 0o755 });
    fs.writeFileSync(launcher, '#!/bin/sh\necho "Sure, I can help you stop $2."\necho "What would you like to do next?"\n', { mode: 0o755 });
    writeProc(fakeProc, SELF, { ppid: 1 });
    writeProc(fakeProc, 60, { start: '300', exe: real });
    writeProc(fakeProc, 61, { start: '310', exe: launcher });
    const logged = [];
    const stopper = createMapStop({ entries: () => listed.slice(5, 7), proc: fakeProc, self: SELF, log: (l) => logged.push(l),
      kill: () => { throw new Error('nothing may be killed here'); } });
    const outcomes = [await stopper.stop(ID, { pid: 60, job: 'abcd1234' }), await stopper.stop(ID, { pid: 61, job: 'beef0001' })];
    eq([outcomes, logged[0], /did not confirm the stop \(exit 0\): Sure, I can help you stop beef0001\.$/.test(logged[1] || '')],
      [['stopped', 'failed'], 'agent map: stopped claude --bg session abcd1234', true],
      'run for real, the one-line answer counts as stopped and a launcher\'s chat does not');
    const late = await runFile(process.execPath, ['-e', 'setInterval(() => {}, 1e6)'], { timeoutMs: 300 });
    const missing = await runFile(path.join(dir, 'nothing-here'), ['stop', 'abcd1234']);
    eq([late.code, /no answer within 0.3 s/.test(late.stderr), missing.code, !!missing.stderr], [null, true, null, true],
      'runFile gives no exit code for a program it stopped at the time limit or one that could not start, and says why');
  }

  /* ── extension.js ── */
  const ext = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
  eq([/createMapStop\(\{ entries: \(id\) => \[\.\.\.source\.detachedOf\(id\), \.\.\.source\.runningOf\(id\)\], refresh: \(\) => source\._poll\(\)/.test(ext),
    /const agentMapAct = async \(thread, action, id, ask\) => \{\n\s+if \(action === 'stop'\) \{ await mapStop\.stop\(thread, ask\); return; \}/.test(ext)],
  [true, true], 'extension.js gives the stopper the two lists the map is drawn from, and redraws the map after a stop');
};
