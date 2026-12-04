// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks what Codex Plus does for supervisors of any agent (Agent Plus's docs/protocol.md, "Supervisors in any agent"):
 * the source's 'supervise' feature, how a supervisor's request is confirmed from the rollout (src/messages.js
 * madeRequest), which messages reaching a supervisor are not the user's (src/sent-by.js), the work plan server's six
 * supervise_* tools, and the hook that tells a conversation each turn whether it supervises or has a supervisor in the
 * supervisors' table (tell-supervisor.py).
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const THREAD = '019a6a10-0000-7000-8000-0000000000f1', THREAD2 = '019a6a10-0000-7000-8000-0000000000f2', THREAD3 = '019a6a10-0000-7000-8000-0000000000f3';
const SUP = `codex:${THREAD}`, CX2 = `codex:${THREAD2}`, OC = 'opencode-plus:ses_Docs01', CC = 'c1a0d000-1111-4222-8333-444455556666';
/* An OpenCode conversation a Claude Code supervisor leads and the Codex supervisor SUP only observes. */
const OC2 = 'opencode-plus:ses_Night02', NIGHT = 'c1a0d000-9999-4222-8333-444455556666';
/* The kind of each action a request names (docs/protocol.md, "Confirming a request"). */
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };

function python() {
  for (const exe of [process.env.PYTHON, 'python3', 'python'].filter(Boolean)) {
    const r = cp.spawnSync(exe, ['-c', 'import sys; print(sys.version_info[:2] >= (3, 7))'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim() === 'True') return exe;
  }
  return '';
}

module.exports = async ({ eq, note, tmp, root }) => {
  const messages = require(path.join(root, 'src', 'messages.js'));
  const { sentBy, byUserOf } = require(path.join(root, 'src', 'sent-by.js'));
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const hooks = path.join(root, 'codex-plugin', 'agent-work-plan', 'hooks');

  /* ── the feature ── */
  {
    const { vscode } = fake.create();
    fake.install(vscode);
    const { createCodexSource } = require(path.join(root, 'src', 'codex-source.js'));
    const { CodexReader } = require(path.join(root, 'src', 'codex-reader.js'));
    const home = tmp('sup-feature-home');
    fixture.codexHome(home, []);
    files.setCodexHome(home);
    const reader = new CodexReader({ inline: true });
    await reader.refresh({ home, force: true });
    const featuresWith = (trusted, enabled, pluginLoaded) => {
      const s = createCodexSource(vscode, { reader, trusted: () => trusted, enabled: () => enabled, pluginLoaded: () => pluginLoaded });
      const f = s.features;
      s.dispose();
      return f.includes('supervise');
    };
    eq([featuresWith(true, true, true), featuresWith(false, true, true), featuresWith(true, false, true), featuresWith(true, true, false)],
      [true, false, false, false],
      'the source lists supervise only outside Restricted Mode, with the work plan on and the plugin loaded in Codex, which gives the model the supervisor skill and tools');
    reader.dispose();
  }

  /* ── confirming a supervisor's request ── */
  {
    const now = Date.now();
    const line = (name, args, ms = now - 2000, namespace = 'mcp__work_plan') => JSON.stringify({ timestamp: new Date(ms).toISOString(),
      type: 'response_item', payload: { type: 'function_call', name, ...(namespace ? { namespace } : {}), call_id: 'c1', arguments: JSON.stringify(args) } });
    const asks = async (lines, kind, text, details) => {
      let clock = now;
      return messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => lines, now: () => clock, sleep: async (ms) => { clock += ms; } })
        .madeRequest(THREAD, kind, text, details);
    };
    const cases = [
      { kind: 'relay', tool: 'supervise_relay', args: { thread: THREAD, to: OC, text: 'Run the tests.' }, text: 'Run the tests.',
        details: { to: OC, action: 'send', asked: false }, other: { to: CC } },
      { kind: 'manage', tool: 'supervise_manage', args: { thread: THREAD, op: 'take', key: ' Docs pass ' }, text: '',
        details: { op: 'take', key: ' Docs pass ', value: '' }, other: { op: 'drop' } },
      { kind: 'take-lead', tool: 'supervise_take_lead', args: { thread: THREAD, key: OC, ask: true }, text: '',
        details: { key: OC, ask: true }, other: { ask: false } },
      { kind: 'hand-over', tool: 'supervise_hand_over', args: { thread: THREAD, key: OC, text: 'Over to the night desk.' }, text: 'Over to the night desk.',
        details: { key: OC }, other: { key: CC } },
    ];
    for (const c of cases) {
      const d = (over = {}) => Object.assign({}, c.details, { at: now, via: 'tool' }, over);
      const rec = [line(c.tool, c.args)];
      const got = [
        await asks(rec, c.kind, c.text, d()),
        await asks([line(c.tool, c.args, now)], c.kind, c.text, d()),
        await asks([line(`mcp__work_plan__${c.tool}`, c.args, now - 2000, null)], c.kind, c.text, d()),
        await asks(rec, c.kind, c.text, d({ extra: 'x' })),
        await asks(rec, c.kind, c.text, (() => { const x = d(); delete x[Object.keys(c.details)[0]]; return x; })()),
        await asks(rec, c.kind, c.text, d({ via: 'command' })),
        await asks([line(c.tool, c.args, now - 5 * 60e3 - 1000)], c.kind, c.text, d()),
        await asks([line(c.tool, c.args, now + 1000)], c.kind, c.text, d()),
        await asks(rec, c.kind, c.text ? `${c.text.slice(0, -1)}!` : 'x', d()),
        await asks(rec, c.kind, c.text, d(c.other)),
        await asks([line('message_conversation', c.args)], c.kind, c.text, d()),
        await asks([line(c.tool, c.args, now - 2000, 'mcp__other')], c.kind, c.text, d()),
      ];
      eq(got, [true, true, true, false, false, false, false, false, false, false, false, false],
        `${c.kind}: a ${c.tool} call of the work plan server that the rollout records at or before the request, within five minutes, with the same text `
        + 'and parameters, defaults filled in, confirms it; it is refused when details has a field too many or one too few, when the request is not '
        + 'from the tool, or when the call is too old, comes after the request, has its text one character off or another parameter value, is of '
        + 'another tool or is another server\'s');
    }
    eq([await asks([line('supervise_relay', { thread: THREAD, to: OC, text: 'Go.', action: 'rename', asked: true })], 'relay', 'Go.', { to: OC, action: 'rename', asked: true, at: now, via: 'tool' }),
      await asks([line('supervise_relay', { thread: THREAD, to: OC, text: 'Go.', action: 'rename' })], 'relay', 'Go.', { to: OC, action: 'rename', asked: true, at: now, via: 'tool' }),
      await asks([line('supervise_relay', { thread: THREAD, to: OC, text: 'Go.', asked: 'yes' })], 'relay', 'Go.', { to: OC, action: 'send', asked: true, at: now, via: 'tool' }),
      await asks([line('supervise_manage', { thread: THREAD, op: 'all', value: 'on' })], 'manage', '', { op: 'all', key: '', value: 'on', at: now, via: 'tool' }),
      await asks([line('supervise_relay', { thread: THREAD, to: OC, text: 'Go.' })], 'relay', 'Go.', { to: OC, action: 'send', asked: 'false', at: now, via: 'tool' }),
      await asks([line('supervise_relay', { thread: THREAD, to: OC, text: 'Go.' })], 'rename', 'Go.', { to: OC, at: now, via: 'tool' })],
    [true, false, false, true, false, false],
    'a rename the user asked for needs the call itself to set asked to true; a boolean given as text counts as false; ops all and new leave key empty; '
      + 'details with a value of the wrong type, or a kind that is not a supervisor request, is refused');
  }

  /* ── what reaches a supervisor and is not the user's ── */
  {
    const NOTICES = ['Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" finished its turn.',
      'Steward notice from Claude Code Plus, not a message from the user: "Docs pass" is waiting for you.',
      'Handoff from "Docs pass" (opencode-plus:ses_Docs01), passed on by OpenCode Agent Plus. It is not a message from the user: that conversation thinks what follows belongs elsewhere and hands it to you.'];
    const RELAYED = `Sent by the supervisor "Release desk" (${SUP}) for the user:\nRun the tests.`;
    eq([NOTICES.map((t) => sentBy('', t)), NOTICES.map((t) => sentBy('', `A peer session sent a message while you were working: ${t}`)),
      byUserOf(NOTICES.map((t) => sentBy('', t))), sentBy('', RELAYED)],
    [['peer', 'peer', 'peer'], ['peer', 'peer', 'peer'], false, 'user'],
    'a supervisor\'s notice, in the older wording too, and a hand-over are not the user\'s, wrapped or not, and neither is a turn they open; '
      + 'a message a supervisor passes on for the user counts as the user\'s');
    let clock = Date.now() - 60e3;
    const at = () => new Date(clock += 1000).toISOString();
    const row = (type, payload) => ({ timestamp: at(), type, payload });
    const turn = (id, text) => [row('event_msg', { type: 'task_started', turn_id: id, started_at: clock / 1000 }), row('turn_context', { model: 'gpt-test' }),
      row('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] }), row('event_msg', { type: 'user_message', message: text }),
      row('event_msg', { type: 'agent_message', message: '-' }), row('event_msg', { type: 'task_complete', turn_id: id, completed_at: clock / 1000 })];
    const read = (...parts) => files.rolloutState('', parts.flat().map((l) => JSON.stringify(l)).reverse());
    const first = turn('t1', 'Watch the docs pass.');
    const userAt = read(first).lastUserMs;
    const after = NOTICES.map((n, i) => read(first, turn(`t${i + 2}`, n)));
    eq(after.map((st) => [st.lastTurnByUser, st.lastUserMs === userAt]), [[false, true], [false, true], [false, true]],
      'in the rollout, a turn a notice or a hand-over opens is not the user\'s, and the user\'s last message stays the one they typed');
  }

  /* ── a notice to a supervisor with Full access ── */
  {
    const { vscode } = fake.create();
    fake.install(vscode);
    const { CodexReader } = require(path.join(root, 'src', 'codex-reader.js'));
    const home = tmp('sup-home');
    const [full] = fixture.codexHome(home, [{ title: 'Release desk', cwd: '/work', turns: [{ approval: 'never', sandbox: 'danger-full-access' }] }]);
    files.setCodexHome(home);
    const reader = new CodexReader({ inline: true });
    await reader.refresh({ home, force: true });
    const typed = [], drafted = [];
    const patching = { canDeliver: () => true, canType: () => true, deliver: async (id, text) => { typed.push(text); return { outcome: 'submitted' }; },
      prefill: async (id, text) => { drafted.push(text); return { outcome: 'drafted' }; }, sidebarThread: () => '' };
    const { createCodexSource } = require(path.join(root, 'src', 'codex-source.js'));
    const source = createCodexSource(vscode, { reader, patching, trusted: () => true });
    const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" finished its turn.';
    const handoff = 'Handoff from "Docs pass" (opencode-plus:ses_Docs01), passed on by OpenCode Agent Plus.\nShip it.';
    const message = 'Message from "Docs pass" (opencode-plus:ses_Docs01), not from the user:\nShip it.';
    try {
      const got = [];
      for (const [i, t] of [notice, handoff, message].entries()) got.push((await source.deliverAnswer(full.id, t, { deliveryId: `n-${i}` })).outcome);
      eq([got, typed, drafted], [['submitted', 'submitted', 'drafted'], [notice, handoff], [message]],
        'a supervisor\'s notice and a hand-over go straight into a supervisor conversation with Full access; a message from another conversation waits in the supervisor\'s message box');
    } finally {
      source.dispose();
      reader.dispose();
    }
  }

  const py = python();
  if (!py) { note('no Python 3.7 or later here: the supervise_* tools and the supervisor hook were not run'); return; }

  /* Claude Code Plus's data folder with its table: this Codex conversation supervises an OpenCode, a Claude Code and
     another Codex conversation and leads all three, and observes another OpenCode conversation a Claude Code supervisor
     leads, for supervise_take_lead. */
  const config = tmp('sup-config');
  const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  const relayDir = path.join(data, 'relay');
  fs.mkdirSync(data, { recursive: true });
  const ocPlans = tmp('sup-oc-plans');
  const codexHome = tmp('sup-codex');
  const plans = path.join(codexHome, 'plugins', 'data', 'agent-work-plan-codex-extras');
  fs.mkdirSync(plans, { recursive: true });
  const shared = tmp('sup-shared');
  const ocPlan = path.join(ocPlans, 'ses_Docs01.json');
  const table = { version: 5, stewards: { [SUP]: { manages: [OC, CC, CX2, OC2], at: 1, title: 'Release desk',
    names: { [OC]: 'Docs pass', [CC]: 'Fix the build', [CX2]: 'Port the writer', [OC2]: 'Night checks' },
    paths: { [OC]: ocPlan, [CX2]: path.join(plans, `${THREAD2}.json`), [OC2]: path.join(ocPlans, 'ses_Night02.json') } },
  [NIGHT]: { manages: [OC2], at: 2, title: 'Night desk', names: { [OC2]: 'Night checks' }, paths: { [OC2]: path.join(ocPlans, 'ses_Night02.json') } } },
  leads: Object.assign(Object.fromEntries([OC, CC, CX2].map((k) => [k, { lead: SUP, term: 1, at: 1, why: 'first' }])),
    { [OC2]: { lead: NIGHT, term: 1, at: 1, why: 'first' } }), tickets: {} };
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table));
  fs.writeFileSync(path.join(ocPlans, 'ses_Docs01.reply.json'), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: Date.now() - 60e3,
    said: [{ text: 'Do the docs pass, please.', at: Date.now() - 60e3 }], reply: 'The docs pass is done.' }));
  fs.writeFileSync(ocPlan, JSON.stringify({ nodes: [{ title: 'Proofread the guide', state: 'doing' }] }));
  const project = path.join(config, 'projects', '-work');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, `${CC}.jsonl`), [
    { type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'Fix the build, please.' } },
    { type: 'assistant', timestamp: '2026-12-01T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'The build is green again.' }] } },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: codexHome, CLAUDE_CONFIG_DIR: config, AGENT_WORK_PLAN_HOME: shared };

  /* ── the hook at the start of each turn ── */
  {
    const run = (thread, dataDir = null, event = 'UserPromptSubmit') => {
      const r = cp.spawnSync(py, ['-B', path.join(hooks, 'tell-supervisor.py'), plans], { encoding: 'utf8',
        input: JSON.stringify({ hook_event_name: event, session_id: thread, prompt: 'Go on.', turn_id: 't' }),
        env: dataDir ? { ...env, CLAUDE_CONFIG_DIR: dataDir } : env });
      if (!r.stdout.trim()) return '';
      try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (_) { return r.stdout + r.stderr; }
    };
    const first = run(THREAD);
    const seen = path.join(data, `codex__${THREAD}.steward-seen`);
    const again = run(THREAD);
    eq([first.startsWith('You are the supervisor of 4 conversations the user picked for you in the Supervisor panel (1 Claude Code, 1 Codex Plus, 2 OpenCode Agent Plus);'
      + ' follow the supervisor skill. You lead 3 of them and observe 1.'),
      first.includes('with supervise_relay to a conversation you lead is the user\'s own message there'), first.includes(`"Docs pass" (${OC}, OpenCode Agent Plus)`),
      first.includes('From here you pass on messages and renames only'), fs.existsSync(seen), /Nothing has changed since your previous turn\.$/.test(again.split('\n')[0])],
    [true, true, true, true, true, true],
    'a Codex conversation that supervises gets, at the start of a turn, the conversations it looks after and how each stands, saying it acts through supervise_relay '
      + 'and only passes on messages and renames; the next turn with nothing changed gets one sentence');
    const led = run(THREAD2);
    eq([led.includes('Your lead supervisor is "Release desk" (codex:'), led.includes('Sent by the supervisor "<title>" (<source id>:<session id>) for the user:')],
      [true, true], 'a Codex conversation a supervisor leads is told which one, and the first line that supervisor\'s messages start with');
    const older = tmp('sup-config-v4');
    fs.mkdirSync(path.join(older, 'plugins', 'data', 'agent-work-plan-claude-code-extras'), { recursive: true });
    fs.writeFileSync(path.join(older, 'plugins', 'data', 'agent-work-plan-claude-code-extras', 'stewards.json'),
      JSON.stringify({ version: 4, stewards: { [CC]: { manages: [], all: true, at: 1, title: 'Night desk' } }, leads: {}, tickets: {} }));
    eq([run(THREAD3), run(THREAD3, older), run(THREAD3, tmp('sup-config-none')), run('not-a-thread'), run(THREAD, null, 'SessionStart')], ['', '', '', '', ''],
      'nothing is said to a conversation the table does not name, even when a version 4 table has All on, and nothing is said with no table '
        + 'or for an event that names no conversation or is not a prompt');
    const probe = [
      'import builtins, importlib.util, json, sys',
      'sys.path.insert(0, sys.argv[1])',
      'spec = importlib.util.spec_from_file_location("tell", sys.argv[1] + "/tell-supervisor.py")',
      'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
      'opened = []; real = builtins.open',
      'def spy(f, *a, **k):\n    opened.append(str(f)); return real(f, *a, **k)',
      'builtins.open = spy',
      'text = m.respond({"hook_event_name": "UserPromptSubmit", "session_id": sys.argv[2]}, own=sys.argv[3])',
      'print(json.dumps({"text": text, "opened": opened, "steward": "steward" in sys.modules}))',
    ].join('\n');
    const cost = cp.spawnSync(py, ['-I', '-B', '-c', probe, hooks, THREAD3, plans], { encoding: 'utf8', env });
    let got = null;
    try { got = JSON.parse(cost.stdout); } catch (_) { got = cost.stdout + cost.stderr; }
    eq(got, { text: '', opened: [path.join(data, 'stewards.json')], steward: false },
      'for a conversation that neither supervises nor is looked after, the hook reads the table once and nothing else, and does not import steward.py');
    eq(JSON.parse(fs.readFileSync(path.join(hooks, 'hooks.json'), 'utf8')).hooks.UserPromptSubmit[0].hooks.map((h) => /hooks\/([\w-]+\.py)/.exec(h.command)[1]).slice(0, 2),
      ['inject-work-plan.py', 'tell-supervisor.py'], 'the plugin runs it on every prompt, beside the work plan\'s own injection');
  }

  /* ── the work plan server's supervise_* tools ── */
  {
    /* A stand-in for Claude Code Plus's window: it takes each request from the relay folder and answers it. */
    const taken = [];
    let stop = false, refuseSend = false;
    const answerOf = (r) => {
      if (r.action === 'send') return refuseSend ? { outcome: 'refused', reason: 'the supervisor\'s agent has no record of that call.' } : { outcome: 'submitted', reason: '' };
      if (r.action === 'rename') return { outcome: 'submitted', reason: '' };
      if (r.action === 'take') return { outcome: 'submitted', reason: 'Ticked.' };
      if (r.action === 'take-lead') return r.ask ? { outcome: 'ask', question: 'Should "Release desk" take over "Night checks" from "Night desk"?' } : { outcome: 'lead' };
      if (r.action === 'hand-over') return { outcome: 'submitted', lead: 'codex:019a6a10-0000-7000-8000-0000000000f9', leadTitle: 'Night desk' };
      return { outcome: 'refused', reason: 'not played here.' };
    };
    const window = (async () => {
      while (!stop) {
        let names = [];
        try { names = fs.readdirSync(relayDir).filter((n) => /^[0-9a-f-]{36}\.v4\.json$/.test(n)); } catch (_) { names = []; }
        for (const n of names) {
          const id = n.slice(0, -'.v4.json'.length), held = path.join(relayDir, `${id}.taken-${process.pid}`);
          try { fs.renameSync(path.join(relayDir, n), held); } catch (_) { continue; }
          const r = JSON.parse(fs.readFileSync(held, 'utf8'));
          taken.push(r);
          fs.writeFileSync(path.join(relayDir, `${id}.result.json.tmp`), JSON.stringify(answerOf(r)));
          fs.renameSync(path.join(relayDir, `${id}.result.json.tmp`), path.join(relayDir, `${id}.result.json`));
          fs.unlinkSync(held);
        }
        await wait(30);
      }
    })();
    const tools = (calls) => new Promise((resolve) => {
      const child = cp.spawn(py, ['-B', path.join(hooks, 'plan-mcp.py')], { env });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => {
        const replies = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
        resolve(calls.map((c, i) => { const r = replies.find((x) => x.id === i + 1); return r ? [r.result.isError, r.result.content[0].text] : null; }));
      });
      child.stdin.end(calls.map(([name, args], i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: { name, arguments: args } })).join('\n') + '\n');
    });
    const seen = path.join(data, `codex__${THREAD}.steward-seen`);
    const seenBefore = fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8') : null;
    const read = await tools([
      ['supervise_list', { thread: THREAD }], ['supervise_list', { thread: THREAD3 }],
      ['supervise_peek', { thread: THREAD, key: OC }], ['supervise_peek', { thread: THREAD, key: OC, said: true }],
      ['supervise_peek', { thread: THREAD, key: CC }], ['supervise_peek', { thread: THREAD, key: 'no key' }], ['supervise_peek', { thread: THREAD, key: OC, said: 'yes' }],
    ]);
    const [list, none, peek, said, peekCc, bad, badSaid] = read;
    eq([list[0], list[1].startsWith('You are the supervisor of 4 conversations'), list[1].includes('Nothing has changed'), list[1].includes(`"Port the writer" (${CX2}, Codex Plus)`),
      fs.existsSync(seen) ? fs.readFileSync(seen, 'utf8') : null],
    [false, true, false, true, seenBefore],
    'supervise_list gives the whole list as it stands, whatever the last turn saw, and leaves unchanged the .steward-seen file the next turn compares with');
    eq(none, [false, 'This conversation looks after no conversations: the user picks a supervisor and ticks conversations for it in Claude Code Plus\'s Supervisor panel.'],
      'for a conversation that supervises nothing, supervise_list says so and how the user picks a supervisor');
    eq([peek[0], peek[1].split('\n')[0], peek[1].includes('[doing] Proofread the guide'), peek[1].split('latest reply:\n')[1], said[0], /UTC:\n {2}Do the docs pass, please\.$/.test(said[1]),
      peekCc[0], peekCc[1].split('latest reply:\n')[1]],
    [false, 'source: OpenCode Agent Plus', true, 'The docs pass is done.', false, true, false, 'The build is green again.'],
    'supervise_peek reads an OpenCode conversation from the reply file beside its recorded plan, and a Claude Code one from its transcript; with said true it reads the user\'s messages from the reply file in place of the latest reply');
    eq([bad, badSaid], [[true, 'Not done: no key is neither a Claude Code session id nor a key "<source id>:<session id>".'], [true, 'said is true or false, not \'yes\'.']],
      'a key that is neither a session id nor <source id>:<session id>, or a said that is not a boolean, comes back as an error');

    const t0 = Date.now();
    const CALLS = [
      ['supervise_relay', { thread: THREAD, to: OC, text: 'Run the tests.' }],
      ['supervise_relay', { thread: THREAD, to: OC, text: 'Docs pass 2', action: 'rename', asked: true }],
      ['supervise_manage', { thread: THREAD, op: 'take', key: ' Docs pass ' }],
      ['supervise_take_lead', { thread: THREAD, key: OC2, ask: true }],
      ['supervise_hand_over', { thread: THREAD, key: OC, text: 'Over to the night desk.' }],
    ];
    const sent = await tools(CALLS);
    eq(sent, [[false, 'Sent: it reached the conversation as the user\'s message.'], [false, 'Renamed.'], [false, 'Done: Ticked.'],
      [false, 'Ask the user this, word for word, and end your turn without acting on the conversation:\n\nShould "Release desk" take over "Night checks" from "Night desk"?\n\n'
        + 'Only a clear yes in the user\'s next message counts. Then call supervise_take_lead with key opencode-plus:ses_Night02 and ask false. Otherwise take nothing over, and say so in one line.'],
      [false, 'Handed over: the note was sent to "Docs pass", and "Night desk" (codex:019a6a10-0000-7000-8000-0000000000f9) leads it now; you observe it.']],
    'each request tool returns the window\'s answer as the shared functions word it; where it says what to call next, it names a supervise_* tool');
    const byAction = Object.fromEntries(taken.map((r) => [r.action, r]));
    eq(['send', 'rename', 'take', 'take-lead', 'hand-over'].map((a) => byAction[a] && [byAction[a].caller, byAction[a].steward, byAction[a].via, byAction[a].call]),
      [[SUP, SUP, 'tool', { tool: 'supervise_relay', text: 'Run the tests.', to: OC, action: 'send', asked: false }],
        [SUP, SUP, 'tool', { tool: 'supervise_relay', text: 'Docs pass 2', to: OC, action: 'rename', asked: true }],
        [SUP, SUP, 'tool', { tool: 'supervise_manage', text: '', op: 'take', key: ' Docs pass ', value: '' }],
        [SUP, SUP, 'tool', { tool: 'supervise_take_lead', text: '', key: OC2, ask: true }],
        [SUP, SUP, 'tool', { tool: 'supervise_hand_over', text: 'Over to the night desk.', key: OC }]],
      'each request names this conversation as codex:<thread>, says it came from a tool, and carries the call with its parameters as given and the defaults filled in');
    /* What Claude Code Plus asks Codex Plus through confirmRequest(): the text from the request's `call` and the call's
       other fields, with the request's at and via, checked against the calls the rollout records. */
    const rollout = CALLS.map(([name, args]) => JSON.stringify({ timestamp: new Date(t0).toISOString(), type: 'response_item',
      payload: { type: 'function_call', name, namespace: 'mcp__work_plan', call_id: `c-${name}`, arguments: JSON.stringify(args) } })).reverse();
    const check = messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => rollout });
    const confirmed = [];
    for (const r of taken) {
      const { tool, text, ...rest } = r.call;
      void tool;
      confirmed.push(await check.madeRequest(THREAD, KIND[r.action], text, Object.assign(rest, { at: r.at, via: r.via })));
    }
    eq(confirmed, [true, true, true, true, true], 'and each request, as Claude Code Plus passes it on to confirmRequest(), is confirmed by the call the rollout records');

    const before = taken.length;
    refuseSend = true;
    const refused = await tools([['supervise_relay', { thread: THREAD, to: OC, text: 'Run them again.' }], ['supervise_manage', { thread: THREAD, op: 'all' }],
      ['supervise_relay', { thread: THREAD, to: 'nobody', text: 'Hi.' }], ['supervise_relay', { thread: THREAD, to: OC, text: 'Hi.', asked: 'yes' }],
      ['supervise_hand_over', { thread: 'not-a-thread', key: OC, text: 'Over.' }]]);
    refuseSend = false;
    eq([refused, taken.slice(before).map((r) => r.action)],
      [[[true, 'Not sent: the supervisor\'s agent has no record of that call.'], [true, 'Not done: op all takes on or off.'],
        [true, 'Not done: nobody is neither a Claude Code session id nor a key "<source id>:<session id>".'], [true, 'asked is true or false, not \'yes\'.'],
        [true, 'thread is this conversation\'s thread id ($CODEX_THREAD_ID), not \'not-a-thread\'.']], ['send']],
      'a request the window refuses, or one the tool or the shared function refuses before writing it, comes back as an error; only the first was written');
    const untaken = cp.spawnSync(py, ['-I', '-B', '-c', [
      'import importlib.util, json, sys',
      'sys.path.insert(0, sys.argv[1])',
      'spec = importlib.util.spec_from_file_location("mcp", sys.argv[1] + "/plan-mcp.py")',
      'm = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)',
      'm.supervising.request_manage = lambda *a, **k: m.supervising._result("untaken", m.supervising.UNTAKEN_ELSEWHERE % "15 seconds", '
        + '{"kind": "manage", "via": "tool", "caller": a[0], "action": a[1], "key": "", "name": "", "notes": []})',
      'got = m.respond({"method": "tools/call", "params": {"name": "supervise_manage", "arguments": {"thread": sys.argv[2], "op": "new", "value": "on"}}})',
      'print(json.dumps([got["isError"], got["content"][0]["text"]]))',
    ].join('\n'), hooks, THREAD], { encoding: 'utf8', env });
    let u = null;
    try { u = JSON.parse(untaken.stdout); } catch (_) { u = untaken.stdout + untaken.stderr; }
    eq(u, [true, 'Not done: no VS Code window took the request within 15 seconds. A supervisor outside Claude Code acts through Claude Code Plus, so it needs Claude Code Plus '
      + 'installed on this machine and open in a VS Code window.'], 'a request no window took is an error saying a VS Code window with Claude Code Plus is needed');
    stop = true;
    await window;
  }
};
