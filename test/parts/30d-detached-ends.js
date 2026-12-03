// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The notice a conversation gets once a command it left running detached is no longer running (src/detached-ends.js):
 * written down once whichever window saw it go, sent by a window that has the conversation loaded, several ends in one
 * notice, kept for a day for a conversation loaded nowhere, and not at all while notices are off. An end the app-server
 * refuses three times is dropped, and one another window has sent or is sending is not written down again. A program
 * the scan has since found is not the conversation's work gets no notice either. The checks of whose work a program is
 * are in 30o-detached-owner.js.
 */
const fs = require('fs');
const path = require('path');

const ID = (n) => `01a1dede-0000-7000-8000-${String(n).padStart(12, '0')}`;

module.exports = async ({ eq, tmp, root }) => {
  const de = require(path.join(root, 'src', 'detached-ends.js'));
  const shared = tmp('shared');
  let clock = Date.UTC(2026, 10, 18, 6, 0, 0);
  const asked = [];
  let loaded = [ID(1)];
  let queueAnswer = { outcome: 'done', result: {} };
  const ask = async (method, params) => {
    asked.push([method, params]);
    if (method === 'thread/loaded/list') return { outcome: 'done', result: { data: loaded } };
    if (method === 'thread/queue/add') return queueAnswer;
    return { outcome: 'failed', reason: 'not served' };
  };
  let on = true;
  const make = () => de.createDetachedEnds({ dir: () => shared, ask, now: () => clock, enabled: () => on });
  const a = make(), b = make();
  const job = (thread, pid, cmd, startMs = clock - 300e3) => ({ thread, pid, start: String(pid * 10), startMs, cmd });
  const scan = (list, available = true) => ({ available, threads: {}, detached: list });
  const written = () => (fs.existsSync(path.join(shared, de.DIR)) ? fs.readdirSync(path.join(shared, de.DIR)).filter((n) => n.endsWith('.json')).sort() : []);
  const queued = () => asked.filter(([m]) => m === 'thread/queue/add').map(([, p]) => [p.threadId, p.input[0].text]);

  const one = job(ID(1), 4100, 'python3 driver.py --all');
  const two = job(ID(1), 4200, '/jdk/bin/java -jar server.jar');
  const other = job(ID(2), 4300, 'make release');
  a.observe(scan([one, two, other]));
  b.observe(scan([one, two, other]));
  eq([a.observe(scan([one, two, other])), written()], [0, []], 'a command still listed is not an end');
  eq(a.observe(scan([two, other], false)), 0, 'a scan that could not read /proc ends nothing');
  clock += 10e3;
  eq([a.observe(scan([two, other])), b.observe(scan([two, other])), written()], [1, 0, [`${ID(1)}.4100.41000.json`]],
    'one gone from a later scan is written down once, by whichever window saw it first');

  asked.length = 0;
  eq([await a.deliver(), queued()], [1, [[ID(1), 'Codex Plus notice, not a message from the user: a command this conversation left running detached '
    + 'is no longer running. Its exit code cannot be known; look at its output if you need the result.\n'
    + '- python3 driver.py --all (pid 4100, started 2026-11-18 05:55 UTC, ran for about 5m 10s)']]],
  'a window that has the conversation loaded queues one notice, naming the command, its pid and when it started, and saying the exit code '
    + 'cannot be known');
  eq([written(), await b.deliver()], [[], 0], 'and the end is gone once sent, so another window sends nothing');

  clock += 10e3;
  a.observe(scan([other]));
  asked.length = 0;
  eq([await a.deliver(), queued(), written()], [0, [], [`${ID(1)}.4200.42000.json`]],
    'an end within a minute of the last notice to that conversation waits');
  a.observe(scan([other, job(ID(1), 4400, 'sleep 600')]));
  clock += 30e3;
  a.observe(scan([other]));
  clock += 30e3;
  asked.length = 0;
  eq([await a.deliver(), queued().map(([t, text]) => [t, text.split('\n')])], [1, [[ID(1), [
    'Codex Plus notice, not a message from the user: 2 commands this conversation left running detached are no longer running. Their exit '
      + 'codes cannot be known; look at their output if you need the results.',
    '- /jdk/bin/java -jar server.jar (pid 4200, started 2026-11-18 05:55 UTC, ran for about 5m 20s)',
    '- sleep 600 (pid 4400, started 2026-11-18 05:55 UTC, ran for about 5m 30s)']]]],
  'and goes in the next one, with every other end written meanwhile');

  a.observe(scan([]));
  clock += 120e3;
  asked.length = 0;
  eq([await a.deliver(), queued(), written()], [0, [], [`${ID(2)}.4300.43000.json`]],
    'a conversation loaded in no window here keeps its notice');
  loaded = [ID(2)];
  queueAnswer = { outcome: 'failed', reason: 'busy' };
  eq([await a.deliver(), written()], [0, [`${ID(2)}.4300.43000.json`]], 'one Codex refuses is put back for the next pass');
  queueAnswer = { outcome: 'done', result: {} };
  clock += de.KEEP_MS + 1;
  eq([await a.deliver(), written()], [0, []], 'and after a day it is dropped');

  a.observe(scan([job(ID(2), 4800, 'sleep 30')]));
  a.observe(scan([]));
  const sub = [`${ID(2)}.4800.48000.json`];
  const passes = [];
  queueAnswer = { outcome: 'unavailable', reason: 'no channel on Codex\'s app-server connection was free' };
  await a.deliver();
  passes.push(written());
  queueAnswer = { outcome: 'failed', reason: 'direct app-server input is not allowed for multi-agent v2 sub-agents' };
  for (let i = 1; i < de.REFUSALS_KEPT; i++) { await a.deliver(); passes.push(written()); }
  await a.deliver();
  passes.push(written());
  queueAnswer = { outcome: 'done', result: {} };
  eq(passes, [sub, ...Array(de.REFUSALS_KEPT - 1).fill(sub), []],
    `an end the app-server refuses ${de.REFUSALS_KEPT} times is dropped; a pass with no connection does not count`);

  a.observe(scan([job(ID(1), 4500, 'sleep 9')]));
  on = false;
  eq([a.observe(scan([])), written()], [0, []], 'with notices off, an end is not written down');
  on = true;

  /* A program the first scans counted because its conversation had no rollout yet, and a later scan found is not that
     conversation's work (src/left-running.js judged), leaves the list without having ended. */
  const helper = job(ID(1), 4600, '/opt/tool/bin/uploader --payload x');
  const sleeper = job(ID(1), 4700, 'sleep 60');
  a.observe(scan([helper, sleeper]));
  eq([a.observe({ ...scan([sleeper]), foreign: [helper] }), written()], [0, []],
    'a program a later scan lists as not the conversation\'s work is not written down as ended');
  eq([a.observe(scan([])), written()], [1, [`${ID(1)}.4700.47000.json`]], 'and one that did end is written down');

  {
    clock += de.KEEP_MS + 1;
    await a.deliver();
    const c = make(), d = make();
    const late = job(ID(3), 4900, 'sleep 20');
    const later = job(ID(3), 5000, 'sleep 25');
    loaded = [ID(3)];
    c.observe(scan([late, later]));
    d.observe(scan([late, later]));
    c.observe(scan([later]));
    asked.length = 0;
    eq([written(), await c.deliver()], [[`${ID(3)}.4900.49000.json`], 1], 'one window sends the notice of an end');
    clock += de.BATCH_MS + 1;
    eq([d.observe(scan([later])), written()], [0, []], 'a window whose scan sees that end afterwards does not write it down again');
    eq([await d.deliver(), queued().length], [0, 1], 'so no second notice goes out');
    const sending = path.join(shared, de.DIR, `${ID(3)}.5000.50000.json.999.sending`);
    fs.writeFileSync(sending, '{}');
    eq([d.observe(scan([])), written()], [0, []], 'nor does one whose scan sees an end another window is sending');
    fs.unlinkSync(sending);
    clock += de.KEEP_MS + 1;
    await c.deliver();
    eq(fs.readdirSync(path.join(shared, de.DIR)).filter((n) => n.startsWith(ID(3))), [], 'the mark a sent notice leaves is removed after a day');
  }

  /* A conversation that runs a turn, or ended one only just now, gets its notice once it has settled (extension.js
     settling), as it does a wake-up. */
  {
    const here = tmp('shared-settle');
    let busy = true;
    const s = de.createDetachedEnds({ dir: () => here, ask, now: () => clock, enabled: () => true, settling: (t) => busy && t === ID(5) });
    const j = job(ID(5), 4700, 'npm test');
    loaded = [ID(5)];
    queueAnswer = { outcome: 'done', result: {} };
    s.observe(scan([j]));
    clock += 10e3;
    s.observe(scan([]));
    asked.length = 0;
    const held = [await s.deliver(), queued().length];
    busy = false;
    eq([held, await s.deliver(), queued().map(([thread]) => thread)], [[0, 0], 1, [ID(5)]],
      'its notice waits while the conversation is settling, and goes once it has settled');
  }
};
