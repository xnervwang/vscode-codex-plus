// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Usage: node test/turn-steer-probe.js <codex program>
 *
 * test/parts/35w-turn-steer-codex.js runs this. It runs Codex's own app-server and test/vscode/lib/fake-model.js together
 * in a network namespace of their own, whose loopback is the only network there is, on a throwaway Codex home. It
 * starts a conversation, holds the model's answer so the turn keeps running, and sends turn/steer and turn/start into
 * that turn the way src/patching.js deliver does.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const BIN = process.argv[2];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (out) => { process.stdout.write(`${JSON.stringify(out)}\n`); process.exit(0); };

if (!process.env.CODEX_PLUS_PROBE_INNER) {
  const r = spawnSync('unshare', ['-rn', 'sh', '-c', 'ip link set lo up && exec "$@"', 'sh', process.execPath, __filename, BIN],
    { env: { ...process.env, CODEX_PLUS_PROBE_INNER: '1' }, encoding: 'utf8', timeout: 100000 });
  if (r.status !== 0 || !r.stdout.trim()) say({ unavailable: ((r.error && r.error.message) || r.stderr || `exit ${r.status}`).trim().slice(0, 200) });
  process.stdout.write(r.stdout);
  process.exit(0);
}

(async () => {
  const out = {};
  const model = await require('./vscode/lib/fake-model').start({ reply: 'Noted.' });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cxs-'));
  const home = path.join(root, 'c'), hh = path.join(root, 'h'), cwd = path.join(root, 'w');
  for (const d of [home, hh, cwd]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.toml'), ['model = "gpt-6.1-sol"', 'model_provider = "fake"', '', '[model_providers.fake]',
    'name = "Made-up model for the probe"', `base_url = "${model.url}"`, 'wire_api = "responses"', 'requires_openai_auth = false', '',
    '[analytics]', 'enabled = false', ''].join('\n'));
  const proc = spawn(BIN, ['app-server'], { env: { PATH: process.env.PATH, CODEX_HOME: home, HOME: hh, LANG: 'C.UTF-8', RUST_LOG: 'warn' },
    cwd: hh, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', next = 1;
  const pending = new Map(), heard = [];
  proc.stdout.on('data', (d) => {
    buf += d;
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      let m;
      try { m = JSON.parse(line); } catch (_) { continue; }
      if (m.id !== undefined && (m.result !== undefined || m.error !== undefined) && pending.has(String(m.id))) {
        pending.get(String(m.id))(m);
        pending.delete(String(m.id));
      } else if (m.id !== undefined && m.method) proc.stdin.write(`${JSON.stringify({ id: m.id, result: {} })}\n`);
      else if (m.method) heard.push(m);
    }
  });
  const request = (method, params) => new Promise((resolve) => {
    const id = `p${next++}`;
    pending.set(id, resolve);
    proc.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
  });
  const answerOf = (r) => (r.error ? { error: r.error.message } : r.result);
  /* The turn notifications and user messages heard since the last call, as "<method> <turn>" and "user <text>". */
  const took = () => heard.splice(0).map((m) => {
    const p = m.params || {};
    if (/^turn\/(started|completed)$/.test(m.method)) return `${m.method} ${p.turn && p.turn.id} ${p.turn && p.turn.status}`;
    if (m.method === 'item/completed' && p.item && p.item.type === 'userMessage') return `user ${(p.item.content || []).map((c) => c.text).join('')}`;
    return '';
  }).filter(Boolean);
  const text = (t) => [{ type: 'text', text: t }];
  try {
    const init = await request('initialize', { clientInfo: { name: 'codex_vscode', title: 'Probe', version: 'probe' }, capabilities: { experimentalApi: true } });
    if (init.error) throw new Error(`initialize: ${init.error.message}`);
    proc.stdin.write(`${JSON.stringify({ method: 'initialized', params: {} })}\n`);
    const st = await request('thread/start', { cwd });
    if (st.error) throw new Error(`thread/start: ${st.error.message}`);
    const thread = st.result.thread.id;
    await wait(500);
    took();
    out.steerIdle = answerOf(await request('turn/steer', { threadId: thread, input: text('Steered with no turn.'), expectedTurnId: 'none' }));
    model.hold();
    const started = await request('turn/start', { threadId: thread, input: text('First message.') });
    if (started.error) throw new Error(`turn/start: ${started.error.message}`);
    const turn = started.result.turn.id;
    await wait(1500);
    out.started = took().map((h) => h.split(turn).join('<turn>'));
    const wrong = answerOf(await request('turn/steer', { threadId: thread, input: text('Steered with a stale id.'), expectedTurnId: 'turn-before' }));
    out.steerStale = wrong.error ? { error: wrong.error.split(turn).join('<turn>') } : wrong;
    const right = answerOf(await request('turn/steer', { threadId: thread, input: text('Steered into the turn.'), expectedTurnId: turn }));
    out.steer = right.turnId === turn ? { turnId: '<turn>' } : right;
    await wait(800);
    out.steerHeard = took();
    const again = answerOf(await request('turn/start', { threadId: thread, input: text('Started while the turn runs.') }));
    out.startRunning = again.turn ? { turn: again.turn.id === turn ? '<turn>' : again.turn.id, status: again.turn.status } : again;
    await wait(800);
    out.startHeard = took();
    model.release();
    for (let i = 0; i < 60 && !heard.some((m) => m.method === 'turn/completed'); i++) await wait(250);
    await wait(500);
    out.ended = took().map((h) => h.split(turn).join('<turn>'));
    const last = model.seen.filter((s) => s.context).pop();
    out.lastRequest = last ? last.context.said.filter((s) => !s.startsWith('<')) : null;
  } catch (e) {
    out.error = e.stack || String(e);
  }
  try { proc.kill('SIGKILL'); } catch (_) { /* gone */ }
  await model.close();
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* left for the OS */ }
  say(out);
})();
