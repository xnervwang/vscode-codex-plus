// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Checks Codex Plus's part in messages between conversations (src/messages.js), from telling a message from another
 * conversation apart from the user's to the work plan server's two tools.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ eq, tmp, root }) => {
  const line = require(path.join(root, 'src', 'message-line.js'));
  const { sentBy, byUserOf } = require(path.join(root, 'src', 'sent-by.js'));
  const files = require(path.join(root, 'src', 'codex-files.js'));
  const messages = require(path.join(root, 'src', 'messages.js'));
  const FROM_CLAUDE = line.compose({ title: 'Release notes', sourceId: 'claude-code', sessionId: '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f', text: 'The notes are ready.' });

  /* ── who sent it ── */
  eq([sentBy('', FROM_CLAUDE), sentBy('8c2b4f9e-0000-4000-8000-000000000001', FROM_CLAUDE), sentBy('', 'Message from me: the notes are ready.'),
    byUserOf([sentBy('', FROM_CLAUDE)])],
  ['peer', 'peer', 'user', false],
  'a message whose first line names another conversation is not the user\'s, whatever id it carries; one that only starts with "Message from" is the user\'s');

  /* ── what the rollout says ── */
  {
    let clock = Date.now() - 60e3;
    const at = () => new Date(clock += 1000).toISOString();
    const row = (type, payload) => ({ timestamp: at(), type, payload });
    const start = (id, access = {}) => [row('event_msg', { type: 'task_started', turn_id: id, started_at: clock / 1000 }),
      row('turn_context', Object.assign({ model: 'gpt-test', effort: 'high' }, access))];
    const said = (text) => [row('event_msg', { type: 'user_message', message: text })];
    const end = (id) => [row('event_msg', { type: 'agent_message', message: 'Done.' }), row('event_msg', { type: 'task_complete', turn_id: id, completed_at: clock / 1000 })];
    const read = (...parts) => files.rolloutState('', parts.flat().map((l) => JSON.stringify(l)).reverse());
    const typed = read(start('t1'), said('Write the notes.'), end('t1'));
    const userAt = typed.lastUserMs;
    const after = read(start('t1'), said('Write the notes.'), end('t1'), start('t2'), said(FROM_CLAUDE), end('t2'));
    eq([after.lastTurnByUser, after.lastUserMs === userAt, typed.lastTurnByUser], [false, true, true],
      'a turn opened by a message from another conversation is not the user\'s, and the user\'s last message is still the one they typed');
    const full = read(start('t1', { approval_policy: 'never', sandbox_policy: { type: 'danger-full-access' } }), said('Go.'), end('t1'));
    const boxed = read(start('t1', { approval_policy: 'never', sandbox_policy: { type: 'read-only' } }), said('Go.'), end('t1'));
    const asks = read(start('t1', { approval_policy: 'on-request', sandbox_policy: { type: 'danger-full-access' } }), said('Go.'), end('t1'));
    const before = read([row('session_meta', { id: 'x' })]);
    eq([full.fullAccess, boxed.fullAccess, asks.fullAccess, before.fullAccess], [true, false, false, null],
      'fullAccess comes from the newest turn_context: true with no approval and no sandbox, false with either, null before the first turn');
    eq([messages.heldFor(full), messages.heldFor(boxed), messages.heldFor(asks), messages.heldFor(before), messages.heldFor(null)],
      [true, false, false, true, true], 'a message is held in the box for Full access and for a conversation not yet known');
  }

  /* ── confirming a request to send ── */
  {
    const now = Date.now();
    const call = (args, ms = now - 2000, name = 'message_conversation', namespace = 'mcp__work_plan') => JSON.stringify({ timestamp: new Date(ms).toISOString(),
      type: 'response_item', payload: { type: 'function_call', name, namespace, call_id: 'c1', arguments: JSON.stringify(args) } });
    const req = { to: 'codex:019a6a10-0000-7000-8000-0000000000b1', text: 'Done with the export.', at: now };
    eq([messages.callFor([call({ thread: 't', to: req.to, text: req.text })], req),
      messages.callFor([call({ thread: 't', to: ` ${req.to} `, text: req.text })], req),
      messages.callFor([call({ to: req.to, text: req.text }, now - 2000, 'mcp__work_plan__message_conversation', undefined)], req),
      messages.callFor([call({ to: req.to, text: 'Something else.' })], req),
      messages.callFor([call({ to: 'codex:other', text: req.text })], req),
      messages.callFor([call({ to: req.to, text: req.text }, now - 6 * 60e3)], req),
      messages.callFor([call({ to: req.to, text: req.text }, now, 'set_title')], req)],
    [true, true, true, false, false, false, false],
    'the call must be the work plan server\'s message_conversation, to the same conversation with the same text, made within five minutes before the request');
    let lines = [];
    let clock = now;
    const check = messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => lines, now: () => clock, sleep: async (ms) => { clock += ms; if (clock - now >= 2000) lines = [call({ to: req.to, text: req.text })]; } });
    const late = await check.madeRequest('t', 'send', req.text, { to: req.to, at: now, via: 'tool' });
    lines = [];
    clock = now;
    const never = messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => [], now: () => clock, sleep: async (ms) => { clock += ms; } });
    const none = await never.madeRequest('t', 'send', req.text, { to: req.to, at: now, via: 'tool' });
    const ready = messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => [call({ to: req.to, text: req.text })] });
    eq([late, none, await ready.madeRequest('t', 'send', req.text, { to: req.to, at: now, via: 'command' }),
      await ready.madeRequest('t', 'list', '', { at: now, via: 'tool' }),
      await messages.createMessageCheck({ rolloutOf: () => '/rollout', tail: () => [call({ to: req.to, text: req.text })], trusted: () => false })
        .madeRequest('t', 'send', req.text, { to: req.to, at: now, via: 'tool' })],
    [true, false, false, false, false],
    'a call the rollout records a moment later is found by reading again; without one the request is refused after the wait, and so are a request from a shell command, a list request and any request in Restricted Mode');
  }

  /* ── a message handed to the source ── */
  {
    const { vscode, control } = fake.create();
    fake.install(vscode);
    const { CodexReader } = require(path.join(root, 'src', 'codex-reader.js'));
    const home = tmp('msg-home');
    const made = fixture.codexHome(home, [
      { title: 'Asks first', cwd: '/work', turns: [{}] },
      { title: 'Full access', cwd: '/work', turns: [{ approval: 'never', sandbox: 'danger-full-access' }] },
      { title: 'Sandboxed', cwd: '/work', turns: [{ approval: 'never', sandbox: 'workspace-write' }] },
      { title: 'Not started', cwd: '/work', turns: [] },
    ]);
    files.setCodexHome(home);
    const reader = new CodexReader({ inline: true });
    await reader.refresh({ home, force: true });
    const typed = [], drafted = [];
    const patching = { canDeliver: () => true, canType: () => true, deliver: async (id, text) => { typed.push([id, text]); return { outcome: 'submitted' }; },
      prefill: async (id, text, opts) => { drafted.push([id, text, !!(opts && opts.quiet)]); return { outcome: 'drafted' }; }, sidebarThread: () => '' };
    const { createCodexSource } = require(path.join(root, 'src', 'codex-source.js'));
    const source = createCodexSource(vscode, { reader, patching, trusted: () => true });
    try {
      eq([source.features.includes('messages'), source.messaging, typeof source.madeRequest], [true, { generic: true, channels: [] }, 'function'],
        'the source lists messages among its features, offers only Agent Plus\'s channel, and confirms its conversations\' requests');
      const [asks, full, boxed, fresh] = made;
      const got = [];
      for (const t of [asks, full, boxed, fresh]) got.push((await source.deliverAnswer(t.id, FROM_CLAUDE, { deliveryId: `m-${t.id}` })).outcome);
      const answer = await source.deliverAnswer(full.id, 'Yes, merge it.', { deliveryId: 'a-1' });
      eq([got, answer.outcome, typed.map((x) => x[0]), drafted.map((x) => [x[0], x[2]])],
        [['submitted', 'drafted', 'submitted', 'drafted'], 'submitted', [asks.id, boxed.id, full.id], [[full.id, true], [fresh.id, true]]],
        'a message goes in as input where the conversation asks for approval or runs in a sandbox; with Full access, or before any turn, it goes '
        + 'into the message box unsent, without taking the focus; an answer the user typed in the Answer view is sent either way');
      const held = source.threadState;
      source.threadState = () => ({ activity: 'waiting' });
      const waiting = await source.deliverAnswer(asks.id, FROM_CLAUDE, { deliveryId: 'm-waiting' });
      source.threadState = held;
      eq([waiting.outcome, /waiting for its user/.test(waiting.reason), typed.length], ['notReceived', true, 3],
        'a message to a conversation waiting for its user is refused with that reason, and nothing is typed');
      /* A supervisor's notice or relay has no message line. */
      const NOTICE = 'Supervisor notice from Claude Code Plus: "Fix the export" finished its turn.';
      source.threadState = () => ({ activity: 'waiting', state: 'prompt' });
      const onPrompt = await source.deliverAnswer(asks.id, NOTICE, { deliveryId: 'n-prompt' });
      source.threadState = () => ({ activity: 'waiting', state: 'idle' });
      const onPlan = await source.deliverAnswer(asks.id, NOTICE, { deliveryId: 'n-plan' });
      source.threadState = held;
      eq([onPrompt.outcome, /waiting for its user/.test(onPrompt.reason || ''), onPlan.outcome, typed.length], ['notReceived', true, 'submitted', 4],
        'a supervisor\'s notice to a conversation stopped on an approval or a question of Codex\'s is refused too; one waiting only on a question in its plan takes it');
    } finally {
      source.dispose();
      reader.dispose();
    }
    void control;
  }

  /* ── who sent a message, for its label ── */
  {
    const { createSupervisors } = require(path.join(root, 'src', 'supervisors.js'));
    const { createConversationLinks } = require(path.join(root, 'src', 'convo-links.js'));
    const coreOf = { features: ['stewardList', 'allConversations'], stewardsOf: (src, id) => (id === 't1' ? [{ sourceId: 'claude-code', sessionId: 'lead', title: 'Night desk', lead: true }] : []),
      allConversations: () => [{ sourceId: 'claude-code', sessionId: 'lead', title: 'Night desk', label: 'Claude Code', color: 'purple' },
        { sourceId: 'opencode-plus', sessionId: 'ses_1', title: 'Parser', label: 'OpenCode', color: 'not-a-colour' }],
      onDidChangeAllConversations: () => ({ dispose() {} }) };
    const sup = createSupervisors({ core: coreOf });
    const links = createConversationLinks({ core: coreOf, enabled: () => true });
    links.sync();
    eq([sup.isSupervisor('t1', 'claude-code', 'lead'), sup.isSupervisor('t2', 'claude-code', 'lead'), sup.isSupervisor('t1', 'opencode-plus', 'lead'),
      links.find('claude-code', 'lead'), links.find('opencode-plus', 'ses_1'), links.find('codex', 'x')],
    [true, false, false, { title: 'Night desk', color: 'purple' }, { title: 'Parser', color: '' }, null],
    'a sender is a supervisor only of the conversations Agent Plus lists it for, by agent and id; its title and title colour come from Agent Plus\'s list, and a colour Agent Plus does not name is dropped');
    links.dispose();
    const opened = [];
    const both = createConversationLinks({ core: coreOf, enabled: () => true, exec: async (...a) => { opened.push(a); } });
    both.sync();
    eq([both.find('opencode', 'ses_1'), await both.open('opencode', 'ses_1'), opened.pop(), await both.openSession('ses_1', { sourceId: 'opencode', waitMs: 20 }), opened.pop()],
      [{ title: 'Parser', color: '' }, true, ['agentPlus.openConversation', { sourceId: 'opencode-plus', sessionId: 'ses_1', title: 'Parser', cwd: '' }],
        true, ['agentPlus.openConversation', { sourceId: 'opencode-plus', sessionId: 'ses_1', title: 'Parser', cwd: '' }]],
      'a sender or link named with OpenCode\'s source id opencode is the conversation Agent Plus lists as opencode-plus, which the two ids name alike, and it opens under the id Agent Plus lists');
    both.dispose();
  }

  /* ── the work plan server's tools ── */
  {
    const py = process.env.PYTHON || 'python3';
    const hooks = path.join(root, 'codex-plugin', 'agent-work-plan', 'hooks');
    const shared = tmp('msg-shared');
    const codexHome = tmp('msg-codex');
    const plans = path.join(codexHome, 'plugins', 'data', 'agent-work-plan-codex-plus');
    fs.mkdirSync(plans, { recursive: true });
    const thread = '019a6a10-0000-7000-8000-0000000000c1';
    fs.writeFileSync(path.join(plans, `${thread}.json`), JSON.stringify({ nodes: [{ title: 'Export', state: 'doing' }] }));
    const asked = [];
    /* A stand-in window: takes each request and answers as Agent Plus would. */
    const dir = path.join(shared, 'messages');
    let stop = false;
    const window = (async () => {
      while (!stop) {
        let names = [];
        try { names = fs.readdirSync(dir).filter((n) => /^[0-9a-z]{12,40}\.json$/.test(n)); } catch (_) { names = []; }
        for (const n of names) {
          const key = n.slice(0, -5);
          try { fs.renameSync(path.join(dir, n), path.join(dir, `${key}.claimed`)); } catch (_) { continue; }
          const r = JSON.parse(fs.readFileSync(path.join(dir, `${key}.claimed`), 'utf8'));
          asked.push(r);
          await wait(300);
          const answer = r.kind === 'list'
            ? { outcome: 'listed', conversations: [{ key: 'claude-code:8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f', title: 'Release notes', agent: 'Claude Code', open: true,
              running: false, channel: 'agent-plus', instruction: '', reason: '' }], max: 5 }
            : { outcome: 'submitted', reason: '', to: r.to, title: 'Release notes', count: 1, max: 5 };
          fs.writeFileSync(path.join(dir, `${key}.result.json`), JSON.stringify(Object.assign({ format: 1, key, at: Date.now() }, answer)));
          fs.unlinkSync(path.join(dir, `${key}.claimed`));
        }
        await wait(50);
      }
    })();
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'message_conversation', arguments: { thread, to: 'claude-code:8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f', text: 'The export is done.' } } },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'set_row', arguments: { plan: path.join(plans, `${thread}.json`), row: '1', state: 'done' } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_conversations', arguments: { thread } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'message_conversation', arguments: { thread, to: 'claude-code:x', text: '   ' } } },
    ];
    const order = [];
    const replies = await new Promise((resolve) => {
      const child = cp.spawn(py, [path.join(hooks, 'plan-mcp.py')], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: codexHome, AGENT_WORK_PLAN_HOME: shared } });
      let out = '';
      child.stdout.on('data', (d) => {
        out += d;
        for (const l of out.split('\n').slice(0, -1)) { try { const id = JSON.parse(l).id; if (!order.includes(id)) order.push(id); } catch (_) { /* partial */ } }
      });
      child.on('close', () => resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))));
      child.stdin.end(msgs.map((m) => JSON.stringify(m)).join('\n') + '\n');
    });
    stop = true;
    await window;
    const byId = (id) => replies.find((r) => r.id === id).result;
    const send = asked.find((r) => r.kind === 'send');
    eq([send && send.from, send && send.to, send && send.text, send && send.via, asked.map((r) => r.kind).sort()],
      [{ sourceId: 'codex', sessionId: thread }, 'claude-code:8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f', 'The export is done.', 'tool', ['list', 'send']],
      'message_conversation writes a send request from this thread, marked as a tool call, with the key and text it was given; list_conversations writes a list request');
    eq([byId(2).isError, byId(2).content[0].text, byId(4).isError, /Other conversations on this machine \(1\):/.test(byId(4).content[0].text),
      /send with message_conversation with to "claude-code:8c2b4f9e/.test(byId(4).content[0].text), byId(5).isError, byId(5).content[0].text],
    [false, 'Sent: "Release notes" (claude-code:8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f) has the message. That is message 1 of the 5 the two conversations may send in a row.',
      false, true, true, true, 'Not sent: the message is empty.'],
    'each answer is Agent Plus\'s description of the outcome, the list says to send with message_conversation, and a message that cannot be sent comes back as an error');
    eq([order.indexOf(3) < order.indexOf(2), byId(3).isError], [true, false],
      'a set_row call made while a message waits for its answer gets its reply first: the tools that wait run on their own threads');
  }
};
