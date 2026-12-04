// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Supervisors across agents with Agent Plus from its own checkout (AGENT_WORK_PLAN_DIR, or vscode-agent-plus beside this
 * repository) and this extension activated together in one stand-in VS Code, as test/parts/45m-messages.js does for
 * messages (Agent Plus's docs/protocol.md, "Supervisors in any agent"). Claude Code and OpenCode are stand-in sources
 * listing 'supervise', each keeping a record of its conversations' supervise_* calls, which its madeRequest looks up
 * field by field as Agent Plus's test/parts/89q-shared-supervisor-cross.js does.
 *
 * Three pairings: a Codex supervisor of a Claude Code and of an OpenCode conversation, an OpenCode supervisor of a Codex
 * conversation, and a Claude Code supervisor of a Codex conversation. For each, a notice reaches the supervisor, a
 * message passed on is confirmed and reaches the conversation while a forged one is refused, peek reads the
 * conversation, a Codex one through the reply file this extension writes, and a change of the supervisor's list is
 * taken. Claude Code Plus's part is played here: the table it writes, and its window taking each request from the relay
 * folder, asking Agent Plus's confirmRequest() for a supervisor outside Claude Code (a Claude Code supervisor's
 * transcript check is taken as passed), and passing a message on through deliver() after the supervisor's first line.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const fixture = require('../fixture');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000, every = 100) => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v || Date.now() - t0 >= ms) return v;
    await wait(every);
  }
};
const CC1 = '4c1e0000-1111-4222-8333-444455556666', CCS = '4c1e0000-9999-4222-8333-444455556666';
const OC1 = 'ses_DocsPass01', OCS = 'ses_OpenDesk01';
/* The tool of each kind and its parameters besides text, with the defaults of those a call may leave out. */
const TOOLS = { relay: 'supervise_relay', manage: 'supervise_manage', 'take-lead': 'supervise_take_lead', 'hand-over': 'supervise_hand_over' };
const NAMES = { relay: ['to', 'action', 'asked'], manage: ['op', 'key', 'value'], 'take-lead': ['key', 'ask'], 'hand-over': ['key'] };
const DEFAULTS = { relay: { action: 'send', asked: false }, manage: { key: '', value: '' }, 'take-lead': { ask: false }, 'hand-over': {} };
const KIND = { send: 'relay', rename: 'relay', take: 'manage', drop: 'manage', all: 'manage', new: 'manage', 'take-lead': 'take-lead', 'hand-over': 'hand-over' };
const NO_RECORD = 'the supervisor\'s agent has no record of that call.';
const split = (key) => { const i = key.indexOf(':'); return i < 0 ? ['claude-code', key] : [key.slice(0, i), key.slice(i + 1)]; };

function python() {
  for (const exe of [process.env.PYTHON, 'python3', 'python'].filter(Boolean)) {
    const r = cp.spawnSync(exe, ['-c', 'import sys; print(sys.version_info[:2] >= (3, 7))'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim() === 'True') return exe;
  }
  return '';
}

module.exports = async ({ eq, note, tmp, root }) => {
  const core = process.env.AGENT_WORK_PLAN_DIR || path.join(root, '..', 'vscode-agent-plus');
  if (!fs.existsSync(path.join(core, 'src', 'confirm-request.js'))) { note(`no Agent Plus with supervisors of any agent at ${core}: supervisors across agents were not run`); return; }
  const py = python();
  if (!py) { note('no Python 3.7 or later here: supervisors across agents were not run'); return; }
  const line = require(path.join(root, 'src', 'supervisor-line.js'));
  const install = require(path.join(root, 'src', 'plugin-install.js'));
  const fake = require(path.join(core, 'test', 'fake-vscode.js'));
  const { vscode, control } = fake.create();
  vscode.window.registerTreeDataProvider = (id, provider) => { control.state.views[id] = { id, provider }; return { dispose() {} }; };
  const plainWebview = vscode.window.registerWebviewViewProvider;
  vscode.window.registerWebviewViewProvider = (id, provider, ...rest) => {
    if (id === 'codexPlus.sessions') { control.state.views[id] = { id, provider }; return { dispose() {} }; }
    return plainWebview(id, provider, ...rest);
  };
  vscode.window.registerFileDecorationProvider = () => ({ dispose() {} });
  vscode.FileDecoration = class { constructor(badge, tooltip, color) { Object.assign(this, { badge, tooltip, color }); } };
  vscode.MarkdownString.prototype.appendCodeblock = function (s) { this.value += '\n```\n' + s + '\n```\n'; return this; };
  const undo = fake.install(vscode);
  for (const dir of [root, core]) fake.fresh(dir);
  const shared = tmp('sup-x-shared'), config = tmp('sup-x-config');
  const saved = { home: process.env.AGENT_WORK_PLAN_HOME, claude: process.env.CLAUDE_CONFIG_DIR };
  process.env.AGENT_WORK_PLAN_HOME = shared;
  process.env.CLAUDE_CONFIG_DIR = config;
  const home = tmp('sup-x-codex-home');
  const ws = tmp('sup-x-ws');
  const [desk, parser, writer] = fixture.codexHome(home, [
    { title: 'Release desk', cwd: ws, turns: [{ approval: 'never', sandbox: 'danger-full-access' }] },
    { title: 'Port the parser', cwd: ws, turns: [{}] },
    { title: 'Port the writer', cwd: ws, turns: [{}] },
  ]);
  /* What the two looked-after Codex conversations last said, before their turn's end. */
  const replied = { [parser.id]: 'The parser is ported.', [writer.id]: 'The writer is half done.' };
  for (const t of [parser, writer]) {
    const rows = fs.readFileSync(t.rollout, 'utf8').trim().split('\n');
    const end = rows.pop();
    rows.push(JSON.stringify({ timestamp: new Date(JSON.parse(end).payload.completed_at * 1000 - 500).toISOString(), type: 'response_item',
      payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: replied[t.id] }] } }), end);
    fs.writeFileSync(t.rollout, rows.join('\n') + '\n');
  }
  /* Codex holds the plugin, so the source lists 'supervise'. */
  fs.mkdirSync(path.join(install.cacheDir(home), install.pluginVersion(), '.codex-plugin'), { recursive: true });
  const plans = install.planDir(home);
  fs.mkdirSync(plans, { recursive: true });
  const SUP = `codex:${desk.id}`, CX1 = `codex:${parser.id}`, CX2 = `codex:${writer.id}`, OCK = `opencode-plus:${OC1}`, OCSK = `opencode-plus:${OCS}`;
  const TITLES = { [SUP]: 'Release desk', [OCSK]: 'OpenCode desk', [CCS]: 'Night desk' };

  /* Claude Code Plus's data folder and the table it writes: each supervisor leads its conversations. */
  const data = path.join(config, 'plugins', 'data', 'agent-work-plan-claude-code-extras');
  const relayDir = path.join(data, 'relay');
  fs.mkdirSync(data, { recursive: true });
  const ocPlans = tmp('sup-x-oc-plans');
  const table = { version: 5, stewards: {
    [SUP]: { manages: [CC1, OCK], at: 1, title: TITLES[SUP], names: { [CC1]: 'Fix the build', [OCK]: 'Docs pass' }, paths: { [OCK]: path.join(ocPlans, `${OC1}.json`) } },
    [OCSK]: { manages: [CX1], at: 2, title: TITLES[OCSK], names: { [CX1]: 'Port the parser' }, paths: { [CX1]: path.join(plans, `${parser.id}.json`) } },
    [CCS]: { manages: [CX2], at: 3, title: TITLES[CCS], names: { [CX2]: 'Port the writer' }, paths: { [CX2]: path.join(plans, `${writer.id}.json`) } } },
  leads: { [CC1]: { lead: SUP, term: 1, at: 1, why: 'first' }, [OCK]: { lead: SUP, term: 1, at: 1, why: 'first' },
    [CX1]: { lead: OCSK, term: 1, at: 1, why: 'first' }, [CX2]: { lead: CCS, term: 1, at: 1, why: 'first' } }, tickets: {} };
  fs.writeFileSync(path.join(data, 'stewards.json'), JSON.stringify(table));
  fs.writeFileSync(path.join(ocPlans, `${OC1}.reply.json`), JSON.stringify({ format: 1, at: Date.now(), lastUserAt: Date.now() - 60e3,
    said: [{ text: 'Docs pass, please.', at: Date.now() - 60e3 }], reply: 'The docs pass is done.' }));
  const project = path.join(config, 'projects', '-work');
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(path.join(project, `${CC1}.jsonl`), [
    { type: 'user', timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'Fix the build, please.' } },
    { type: 'assistant', timestamp: '2026-12-01T10:05:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'The build is green again.' }] } },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n');

  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  process.env.CODEX_HOME = home;
  Object.assign(control.state.config, { 'codexPlus.reopenDroppedTabs': false, 'agentPlus.workPlanView': true, 'agentPlus.conversationsView': true });
  const corePkg = JSON.parse(fs.readFileSync(path.join(core, 'package.json'), 'utf8'));
  const selfPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const coreEntry = { id: 'xnervwang.agent-plus', packageJSON: corePkg, isActive: false, exports: undefined, extensionPath: core };
  control.state.extensions = [coreEntry, { id: 'xnervwang.codex-plus', packageJSON: selfPkg, extensionPath: root }];
  const context = (name) => ({ subscriptions: [], globalState: fake.memento({ 'codexPlus.patchRemoved': true }), workspaceState: fake.memento(),
    globalStorageUri: vscode.Uri.file(tmp(`sup-x-${name}`)), extensionPath: name === 'core' ? core : root });
  const coreContext = context('core'), selfContext = context('codex');

  /* A stand-in for Claude Code's or OpenCode's extension: what deliver() typed into its conversations, and the
     supervise_* calls they made, which madeRequest looks up: the same conversation and means, before the request and
     within 5 minutes of it, the text and every other parameter equal, and details with exactly the tool's fields. */
  const standIn = (id, label, sessions) => {
    const calls = [], typed = [], asked = [];
    const via = id === 'claude-code' ? 'command' : 'tool';
    const source = { protocol: 1, id, label, features: ['messages', 'supervise'], messaging: { generic: true, channels: [] },
      listConversations: async () => sessions.map((sessionId) => ({ sessionId, title: sessionId, state: 'idle', activity: 'stopped', running: true, lastActiveAt: Date.now(), cwd: ws })),
      canDeliver: (s) => sessions.includes(s),
      deliverAnswer: async (s, text) => { typed.push([s, text]); return { outcome: 'submitted' }; },
      madeRequest: async (s, kind, text, d) => {
        asked.push([s, kind]);
        if (!TOOLS[kind] || !d || typeof d.at !== 'number') return false;
        if (Object.keys(d).filter((k) => k !== 'at' && k !== 'via').sort().join() !== NAMES[kind].slice().sort().join()) return false;
        return calls.some((c) => c.sessionId === s && c.tool === TOOLS[kind] && c.via === d.via && c.at <= d.at && c.at >= d.at - 5 * 60e3
          && (['manage', 'take-lead'].includes(kind) ? '' : c.params.text) === text && NAMES[kind].every((n) => (n in c.params ? c.params[n] : DEFAULTS[kind][n]) === d[n]));
      } };
    const called = (s, tool, params) => calls.push({ sessionId: s, tool, params, at: Date.now() - 500, via });
    return { source, typed, asked, called };
  };
  const claude = standIn('claude-code', 'Claude Code', [CC1, CCS]);
  const opencode = standIn('opencode-plus', 'OpenCode Agent Plus', [OC1, OCS]);

  let timer = null;
  try {
    const exported = require(path.join(core, 'extension.js')).activate(coreContext);
    Object.assign(coreEntry, { isActive: true, exports: exported });
    await require(path.join(root, 'extension.js')).activate(selfContext);
    await until(() => control.state.context['codexPlus.registered']);
    const api = exported.agentPlus;
    api.registerSource(claude.source);
    api.registerSource(opencode.source);

    /* The patch hands over a tab for each of the three Codex conversations. */
    const typed = [];
    const provider = { sendMessageToPanel: (panel, msg) => typed.push([panel.thread, msg]), postMessageToWebview: (webview, msg) => {
      if (msg && msg.type === 'codex-extras-answer') setImmediate(() => globalThis.__codexExtrasMessage(webview, { kind: 'answer', id: msg.id, outcome: 'submitted' }, provider));
      if (msg && msg.type === 'codex-extras-prefill') setImmediate(() => globalThis.__codexExtrasMessage(webview, { kind: 'prefill', id: msg.id, outcome: 'drafted' }, provider));
    } };
    for (const t of [desk, parser, writer]) globalThis.__codexExtrasPanel({ thread: t.id, webview: { thread: t.id }, reveal() {}, onDidDispose() {}, iconPath: null }, t.id, provider);
    const into = (thread) => typed.filter(([th, m]) => th === thread && m.type === 'navigate-to-route').map(([, m]) => m.state.prefillPrompt);

    const listed = await until(() => {
      const all = typeof api.allConversations === 'function' ? api.allConversations() : [];
      const mine = all.filter((c) => c.sourceId === 'codex');
      return mine.length >= 3 && mine.every((c) => c.supervises === true) && mine;
    }, 20000, 200);
    eq(!!listed, true, 'Codex Plus lists supervise, so each of its conversations in Agent Plus\'s list of every conversation can be picked as a supervisor');

    /* Claude Code Plus's window, played: it takes each request, asks confirmRequest() for a caller outside Claude Code,
       and passes a confirmed message on to another agent's conversation through deliver() after the first line. */
    const taker = { seen: [], checked: [] };
    let busy = false;
    const carry = async (r) => {
      const kind = KIND[r.action];
      let how = 'transcript', yes = true;
      if (!/^[0-9a-f-]{36}$/.test(String(r.caller || ''))) {
        const [sourceId, sessionId] = split(String(r.caller || ''));
        const { tool, text, ...rest } = r.call || {};
        void tool;
        how = 'confirmRequest';
        yes = await api.confirmRequest(sourceId, sessionId, kind, text, Object.assign(rest, { at: r.at, via: r.via }));
      }
      taker.checked.push({ action: r.action, how, yes });
      if (!yes) return { outcome: 'refused', reason: NO_RECORD };
      if (r.action === 'send') {
        const [sourceId, sessionId] = split(r.to);
        const got = await api.deliver({ sourceId, sessionId, text: `${line.firstLine({ title: TITLES[r.caller], key: r.caller })}\n${r.text}` });
        return { outcome: got.outcome, reason: got.reason || '' };
      }
      return { outcome: 'submitted', reason: r.action === 'take' ? 'Ticked.' : r.action === 'all' ? 'Turned on.' : '' };
    };
    const pump = async () => {
      if (busy) return;
      busy = true;
      try {
        let names = [];
        try { names = fs.readdirSync(relayDir); } catch (_) { return; }
        for (const n of names) {
          const m = /^([0-9a-f-]{36})\.v4\.json$/.exec(n);
          if (!m) continue;
          const held = path.join(relayDir, `${m[1]}.taken-${process.pid}`);
          try { fs.renameSync(path.join(relayDir, n), held); } catch (_) { continue; }
          let r = null;
          try { r = JSON.parse(fs.readFileSync(held, 'utf8')); } catch (_) { /* answered as unreadable */ }
          taker.seen.push(r);
          const answer = r ? await carry(r) : { outcome: 'refused', reason: 'the request could not be read.' };
          const out = path.join(relayDir, `${m[1]}.result.json`);
          fs.writeFileSync(`${out}.tmp`, JSON.stringify(answer));
          fs.renameSync(`${out}.tmp`, out);
          fs.unlinkSync(held);
        }
      } finally { busy = false; }
    };
    timer = setInterval(() => { pump().catch(() => {}); }, 30);

    const hooks = path.join(root, 'codex-plugin', 'agent-work-plan', 'hooks');
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: home, CLAUDE_CONFIG_DIR: config, AGENT_WORK_PLAN_HOME: shared };
    /* A tool of the work plan server, as the Codex supervisor's model calls it: the call goes in its rollout first, as
       Codex records it, unless `unrecorded`. */
    const tool = (name, args, unrecorded = false) => {
      if (!unrecorded) {
        fs.appendFileSync(desk.rollout, JSON.stringify({ timestamp: new Date().toISOString(), type: 'response_item', payload: { type: 'function_call',
          name, namespace: 'mcp__work_plan', call_id: `call-${Date.now()}`, arguments: JSON.stringify({ thread: desk.id, ...args }) } }) + '\n');
      }
      return new Promise((resolve) => {
        const child = cp.spawn(py, ['-B', path.join(hooks, 'plan-mcp.py')], { env });
        let out = '';
        child.stdout.on('data', (d) => { out += d; });
        child.on('close', () => {
          const r = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.id === 1);
          resolve(r ? [r.result.isError, r.result.content[0].text] : null);
        });
        child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { thread: desk.id, ...args } } }) + '\n');
      });
    };
    /* The shared Python another agent's plugin carries (supervising.py, peeking.py), run from this plugin's copy. */
    const pyRun = (code, args = []) => new Promise((resolve) => {
      const c = cp.spawn(py, ['-B', '-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(hooks)})\n${code}`, ...args], { env });
      let out = '', err = '';
      c.stdout.on('data', (d) => { out += d; });
      c.stderr.on('data', (d) => { err += d; });
      c.on('close', () => { try { resolve(JSON.parse(out)); } catch (_) { resolve({ err: (err || out).slice(-900) }); } });
    });
    const REQUEST = `
import supervising as S
FN = {"relay": S.request_relay, "manage": S.request_manage}
kind, args, kw = json.loads(sys.argv[1])
got = FN[kind](*args, **kw)
print(json.dumps({"outcome": got.get("outcome"), "said": S.describe(got, kind), "ok": S.succeeded(got, kind)}))`;
    const PEEK = 'import peeking as P\nprint(json.dumps(P.peek(sys.argv[1], sys.argv[2])))';
    const after = (from) => ({ seen: taker.seen.slice(from), checked: taker.checked.slice(from) });

    /* ── a Codex supervisor ── */
    {
      const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Docs pass" finished its turn.';
      const got = await api.deliver({ sourceId: 'codex', sessionId: desk.id, text: notice });
      eq([got.outcome, into(desk.id).pop()], ['submitted', notice],
        'Codex supervisor: Claude Code Plus\'s notice goes through deliver() straight into the supervisor\'s Codex tab, though it runs with Full access');
      /* The shared functions word a send to a Claude Code conversation as typed into its message input. */
      const SENT = { claude: 'Sent: it was typed into the conversation\'s message input and sent as the user\'s message.',
        opencode: 'Sent: it reached the conversation as the user\'s message.' };
      for (const [key, sessionId, agent, name, said] of [[CC1, CC1, claude, 'a Claude Code', SENT.claude], [OCK, OC1, opencode, 'an OpenCode', SENT.opencode]]) {
        const from = taker.seen.length, before = agent.typed.length;
        const sent = await tool('supervise_relay', { to: key, text: 'Run the tests.' });
        const forged = await tool('supervise_relay', { to: key, text: 'Ship the release.' }, true);
        const { seen, checked } = after(from);
        eq([sent, seen[0] && [seen[0].caller, seen[0].via, seen[0].call], checked[0], agent.typed.slice(before)],
          [[false, said], [SUP, 'tool', { tool: 'supervise_relay', text: 'Run the tests.', to: key, action: 'send', asked: false }],
            { action: 'send', how: 'confirmRequest', yes: true }, [[sessionId, `Sent by the supervisor "Release desk" (${SUP}) for the user:\nRun the tests.`]]],
          `Codex supervisor of ${name} conversation: supervise_relay's request is confirmed by Codex Plus from the supervisor's rollout through confirmRequest() and `
            + 'reaches the conversation after the first line naming the supervisor by its codex key');
        eq([forged, checked[1], agent.typed.length - before], [[true, `Not sent: ${NO_RECORD}`], { action: 'send', how: 'confirmRequest', yes: false }, 1],
          `Codex supervisor of ${name} conversation: a request the rollout records no call for is refused, and nothing reaches the conversation`);
      }
      const at = Date.now();
      const extra = await api.confirmRequest('codex', desk.id, 'relay', 'Run the tests.', { to: OCK, action: 'send', asked: false, extra: 'x', at, via: 'tool' });
      const plain = await api.confirmRequest('codex', desk.id, 'relay', 'Run the tests.', { to: OCK, action: 'send', asked: false, at, via: 'tool' });
      eq([plain, extra], [true, false], 'Codex supervisor: confirmRequest() with the recorded call\'s fields is confirmed, and with one field more is not');
      const [peekCc, peekOc] = [await tool('supervise_peek', { key: CC1 }), await tool('supervise_peek', { key: OCK })];
      eq([peekCc[0], peekCc[1].split('latest reply:\n')[1], peekOc[0], peekOc[1].split('\n')[0], peekOc[1].split('latest reply:\n')[1]],
        [false, 'The build is green again.', false, 'source: OpenCode Agent Plus', 'The docs pass is done.'],
        'Codex supervisor: supervise_peek reads the Claude Code conversation\'s transcript and the OpenCode conversation\'s reply file');
      const from = taker.seen.length;
      const take = await tool('supervise_manage', { op: 'take', key: 'Port the parser' });
      const all = await tool('supervise_manage', { op: 'all', value: 'on' });
      const { seen, checked } = after(from);
      eq([take, all, seen.map((r) => [r.action, r.to, r.call]), checked],
        [[false, 'Done: Ticked.'], [false, 'Done: Turned on.'], [['take', 'Port the parser', { tool: 'supervise_manage', text: '', op: 'take', key: 'Port the parser', value: '' }],
          ['all', 'on', { tool: 'supervise_manage', text: '', op: 'all', key: '', value: 'on' }]],
        [{ action: 'take', how: 'confirmRequest', yes: true }, { action: 'all', how: 'confirmRequest', yes: true }]],
        'Codex supervisor: supervise_manage\'s take and all on are confirmed by Codex Plus and taken');
      const listed2 = await tool('supervise_list', {});
      eq([listed2[0], listed2[1].startsWith('You are the supervisor of 2 conversations the user picked for you in the Supervisor panel (1 Claude Code, 1 OpenCode Agent Plus)'),
        listed2[1].includes(`"Docs pass" (${OCK}, OpenCode Agent Plus)`), listed2[1].includes(`"Fix the build" (${CC1})`)], [false, true, true, true],
        'Codex supervisor: supervise_list gives the Claude Code and the OpenCode conversation it looks after');
    }

    /* ── an OpenCode supervisor of a Codex conversation ── */
    {
      const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Port the parser" finished its turn.';
      const before = opencode.typed.length;
      const got = await api.deliver({ sourceId: 'opencode-plus', sessionId: OCS, text: notice });
      eq([got.outcome, opencode.typed.slice(before)], ['submitted', [[OCS, notice]]], 'OpenCode supervisor of a Codex conversation: the notice reaches the OpenCode supervisor through deliver()');
      const from = taker.seen.length, intoBefore = into(parser.id).length;
      opencode.called(OCS, 'supervise_relay', { text: 'Rebase on main.', to: CX1 });
      const sent = await pyRun(REQUEST, [JSON.stringify(['relay', [OCSK, CX1, 'Rebase on main.'], { via: 'tool' }])]);
      const forged = await pyRun(REQUEST, [JSON.stringify(['relay', [OCSK, CX1, 'Delete the branch.'], { via: 'tool' }])]);
      const { checked } = after(from);
      const arrived = into(parser.id).slice(intoBefore);
      eq([sent, checked[0], arrived, line.senderOf(arrived[0]), require(path.join(root, 'src', 'sent-by.js')).sentBy('', arrived[0])],
        [{ outcome: 'submitted', said: 'Sent: it reached the conversation as the user\'s message.', ok: true }, { action: 'send', how: 'confirmRequest', yes: true },
          [`Sent by the supervisor "OpenCode desk" (${OCSK}) for the user:\nRebase on main.`], { key: OCSK, title: 'OpenCode desk', sourceId: 'opencode-plus', sessionId: OCS }, 'user'],
        'OpenCode supervisor of a Codex conversation: the request is confirmed by OpenCode and typed into the Codex tab, whose first line Codex Plus reads as that supervisor\'s, for the user');
      eq([forged.outcome, checked[1], into(parser.id).length - intoBefore], ['refused', { action: 'send', how: 'confirmRequest', yes: false }, 1],
        'OpenCode supervisor of a Codex conversation: a forged request is refused and nothing is typed into the Codex tab');
      const reply = path.join(plans, `${parser.id}.reply.json`);
      await until(() => fs.existsSync(reply), 20000, 200);
      const peek = await pyRun(PEEK, [OCSK, CX1]);
      eq([typeof peek === 'string' && peek.split('\n')[0], typeof peek === 'string' && peek.split('latest reply:\n')[1], fs.existsSync(path.join(plans, `${parser.id}.json`))],
        ['source: Codex Plus', 'The parser is ported.', false],
        'OpenCode supervisor of a Codex conversation: peek reads the reply file Codex Plus writes beside where the conversation\'s plan would be, no plan written yet');
      const mfrom = taker.seen.length;
      opencode.called(OCS, 'supervise_manage', { op: 'take', key: 'Port the writer' });
      const take = await pyRun(REQUEST, [JSON.stringify(['manage', [OCSK, 'take'], { key: 'Port the writer', via: 'tool' }])]);
      eq([take, after(mfrom).checked], [{ outcome: 'submitted', said: 'Done: Ticked.', ok: true }, [{ action: 'take', how: 'confirmRequest', yes: true }]],
        'OpenCode supervisor of a Codex conversation: a change of its list is confirmed by OpenCode and taken');
    }

    /* ── a Claude Code supervisor of a Codex conversation ── */
    {
      const notice = 'Supervisor notice from Claude Code Plus, not a message from the user: "Port the writer" finished its turn.';
      const before = claude.typed.length;
      const got = await api.deliver({ sourceId: 'claude-code', sessionId: CCS, text: notice });
      eq([got.outcome, claude.typed.slice(before)], ['submitted', [[CCS, notice]]],
        'Claude Code supervisor of a Codex conversation: a notice delivered through deliver() reaches the Claude Code supervisor');
      const from = taker.seen.length, intoBefore = into(writer.id).length, askedBefore = claude.asked.length;
      const sent = await pyRun(REQUEST, [JSON.stringify(['relay', [CCS, CX2, 'Finish the writer.'], { via: 'command' }])]);
      const { seen, checked } = after(from);
      const arrived = into(writer.id).slice(intoBefore);
      eq([sent.outcome, seen[0] && seen[0].caller, checked[0], claude.asked.length - askedBefore, arrived, line.senderOf(arrived[0])],
        ['submitted', CCS, { action: 'send', how: 'transcript', yes: true }, 0, [`Sent by the supervisor "Night desk" (${CCS}) for the user:\nFinish the writer.`],
          { key: CCS, title: 'Night desk', sourceId: 'claude-code', sessionId: CCS }],
        'Claude Code supervisor of a Codex conversation: its request, checked by its transcript, is typed into the Codex tab after a first line naming it by its bare id');
      /* The Codex conversation it looks after cannot pass for a supervisor: Codex Plus finds no such call in its rollout. */
      const forged = await api.confirmRequest('codex', writer.id, 'relay', 'Finish the writer.', { to: CX1, action: 'send', asked: false, at: Date.now(), via: 'tool' });
      eq(forged, false, 'Claude Code supervisor of a Codex conversation: a request in the Codex conversation\'s name that its rollout does not record is not confirmed');
      const reply = path.join(plans, `${writer.id}.reply.json`);
      await until(() => fs.existsSync(reply), 20000, 200);
      const peek = await pyRun(PEEK, [CCS, CX2]);
      eq([typeof peek === 'string' && peek.split('\n')[0], typeof peek === 'string' && peek.split('latest reply:\n')[1]], ['source: Codex Plus', 'The writer is half done.'],
        'Claude Code supervisor of a Codex conversation: peek reads the reply file Codex Plus writes');
      const mfrom = taker.seen.length;
      const take = await pyRun(REQUEST, [JSON.stringify(['manage', [CCS, 'take'], { key: 'Port the parser', via: 'command' }])]);
      eq([take, after(mfrom).checked, claude.asked.length - askedBefore], [{ outcome: 'submitted', said: 'Done: Ticked.', ok: true }, [{ action: 'take', how: 'transcript', yes: true }], 0],
        'Claude Code supervisor of a Codex conversation: a change of its list is checked by its transcript and taken, no extension asked');
    }
  } finally {
    if (timer) clearInterval(timer);
    for (const c of [selfContext, coreContext]) for (const d of c.subscriptions.splice(0)) { try { d.dispose(); } catch (_) { /* gone */ } }
    try { require(path.join(root, 'extension.js')).deactivate(); } catch (_) { /* closing */ }
    if (saved.home === undefined) delete process.env.AGENT_WORK_PLAN_HOME; else process.env.AGENT_WORK_PLAN_HOME = saved.home;
    if (saved.claude === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved.claude;
    undo();
  }
};
