// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks what Codex's turn/steer and turn/start do while a turn runs, which a message sent to a conversation relies on
 * (src/patching.js deliver): steered into the running turn, read by the model at its next request, and that turn going
 * on to its end.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

module.exports = async ({ eq, note, root }) => {
  if (process.platform !== 'linux') { note('the probe needs a network namespace of its own, which only Linux gives, so turn/steer was not checked'); return; }
  const roots = [path.join(os.homedir(), '.vscode-server', 'extensions'), path.join(os.homedir(), '.vscode', 'extensions')];
  const dir = roots.flatMap((r) => { try { return fs.readdirSync(r).filter((n) => /^openai\.chatgpt-/.test(n)).map((n) => path.join(r, n)); } catch (_) { return []; } }).sort().pop();
  const binary = dir ? require(path.join(root, 'src', 'appserver')).codexBinary(dir) : '';
  if (!binary) { note('no Codex is installed here, so what its turn/steer does was not checked'); return; }
  const why = require(path.join(root, 'test', 'render', 'lib', 'app-server')).offlineProblem();
  if (why) { note(`Codex's app-server cannot be run offline here (${why}), so what its turn/steer does was not checked`); return; }
  const r = spawnSync(process.execPath, [...process.execArgv, path.join(root, 'test', 'turn-steer-probe.js'), binary], { encoding: 'utf8', timeout: 120000 });
  let out = null;
  try { out = JSON.parse((r.stdout || '').trim().split('\n').pop()); } catch (_) { out = null; }
  if (!out) { note(`the probe could not run (${((r.error && r.error.message) || r.stderr || `exit ${r.status}`).trim().slice(0, 200)}), so turn/steer was not checked`); return; }
  if (out.unavailable) { note(`the probe could not make its network namespace (${out.unavailable}), so turn/steer was not checked`); return; }
  if (out.error) { eq(out.error, '', 'the probe ran to the end'); return; }

  const words = require(path.join(root, 'src', 'patching'))._steerWords;
  eq([out.steerIdle.error, words.noTurn.test(out.steerIdle.error || '')], ['no active turn to steer', true],
    'with no turn running, turn/steer is refused with words deliver reads as "start a turn instead"');
  eq(out.started, ['turn/started <turn> inProgress', 'user First message.'], 'turn/start starts a turn, its message a user message in it');
  const stale = words.found.exec((out.steerStale && out.steerStale.error) || '');
  eq([out.steerStale.error, stale && stale[1]], ['expected active turn id `turn-before` but found `<turn>`', '<turn>'],
    'a turn/steer naming another turn is refused with the running turn\'s id, which deliver reads out of the refusal');
  eq([out.steer, out.steerHeard], [{ turnId: '<turn>' }, ['user Steered into the turn.']],
    'turn/steer naming the running turn answers with that turn and puts the message into it as a user message');
  eq([out.startRunning, out.startHeard], [{ turn: '<turn>', status: 'inProgress' }, ['user Started while the turn runs.']],
    'turn/start while a turn runs starts no second turn: it answers with the running one and puts the message into it, '
      + 'which is what a window that missed the turn\'s start sends');
  eq(out.ended, ['turn/completed <turn> completed'], 'the turn then ends once, completed rather than interrupted');
  eq(out.lastRequest, ['First message.', 'Steered into the turn.', 'Started while the turn runs.'],
    'and the model\'s last request in it holds both messages sent while it ran, after the first');
};
