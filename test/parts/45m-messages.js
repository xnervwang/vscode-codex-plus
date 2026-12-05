// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Messages between conversations with Agent Plus from its own checkout (AGENT_WORK_PLAN_DIR, or vscode-agent-plus beside
 * this repository) and this extension activated together in one stand-in VS Code, as in test/parts/45-core.js. Claude
 * Code and OpenCode are stand-in sources registered as Agent Plus's protocol has them: Claude Code with its own
 * SendMessage channel and Agent Plus's, OpenCode with Agent Plus's only. Each direction a Codex conversation takes part
 * in is sent once: from Codex with the work plan server's message_conversation, confirmed from the sender's rollout, and
 * to Codex as Agent Plus hands it over, into a Codex tab Codex Plus can type into, or into the message box of one with Full access.
 *
 * How the page draws a message is checked in test/parts/60q-message-label.js, and that its turn is not the user's in
 * test/parts/30s-messages.js.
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

module.exports = async ({ eq, note, tmp, root }) => {
  const core = process.env.AGENT_WORK_PLAN_DIR || path.join(root, '..', 'vscode-agent-plus');
  if (!fs.existsSync(path.join(core, 'src', 'messages.js'))) { note(`no Agent Plus with messages at ${core}: messages between conversations were not run`); return; }
  const line = require(path.join(root, 'src', 'message-line.js'));
  const fake = require(path.join(core, 'test', 'fake-vscode.js'));
  const { vscode, control } = fake.create();
  vscode.workspace.registerTextDocumentContentProvider = () => ({ dispose() {} });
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
  const shared = tmp('msg-shared');
  const saved = process.env.AGENT_WORK_PLAN_HOME;
  process.env.AGENT_WORK_PLAN_HOME = shared;
  const home = tmp('msg-codex-home');
  const ws = tmp('msg-ws');
  const [sender, receiver, open] = fixture.codexHome(home, [
    { title: 'Nightly export', cwd: ws, turns: [{}] },
    { title: 'Release checks', cwd: ws, turns: [{}] },
    { title: 'Runs with full access', cwd: ws, turns: [{ approval: 'never', sandbox: 'danger-full-access' }] },
  ]);
  vscode.workspace.workspaceFolders = [{ uri: vscode.Uri.file(ws) }];
  process.env.CODEX_HOME = home;
  Object.assign(control.state.config, { 'codexPlus.reopenDroppedTabs': false, 'agentPlus.workPlanView': true, 'agentPlus.conversationsView': true });
  const corePkg = JSON.parse(fs.readFileSync(path.join(core, 'package.json'), 'utf8'));
  const selfPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const coreEntry = { id: 'xnervwang.agent-plus', packageJSON: corePkg, isActive: false, exports: undefined, extensionPath: core };
  control.state.extensions = [coreEntry, { id: 'xnervwang.codex-plus', packageJSON: selfPkg, extensionPath: root }];
  const context = (name) => ({ subscriptions: [], globalState: fake.memento({ 'codexPlus.patchRemoved': true }), workspaceState: fake.memento(),
    globalStorageUri: vscode.Uri.file(tmp(`msg-${name}`)), extensionPath: name === 'core' ? core : root });
  const coreContext = context('core'), selfContext = context('codex');
  const CLAUDE = '8c2b4f9e-1d3a-4b5c-9e7f-0a1b2c3d4e5f', OPENCODE = 'ses_5f2c8a1b9d';
  const got = { claude: [], opencode: [] };
  const conv = (sessionId, title) => ({ sessionId, title, state: 'idle', activity: 'stopped', running: false, lastActiveAt: Date.now(), cwd: ws });
  const standIn = (id, label, sessionId, title, messaging) => ({ protocol: 1, id, label, features: ['messages'], messaging,
    madeRequest: async () => true, listConversations: async () => [conv(sessionId, title)], canDeliver: (s) => s === sessionId,
    deliverAnswer: async (s, text) => { got[id === 'claude-code' ? 'claude' : 'opencode'].push([s, text]); return { outcome: 'submitted' }; } });
  try {
    const exported = require(path.join(core, 'extension.js')).activate(coreContext);
    Object.assign(coreEntry, { isActive: true, exports: exported });
    await require(path.join(root, 'extension.js')).activate(selfContext);
    await until(() => control.state.context['codexPlus.registered']);
    const api = exported.agentPlus;
    api.registerSource(standIn('claude-code', 'Claude Code', CLAUDE, 'Release notes', { generic: true,
      channels: [{ id: 'claude-code-send-message', send: true, receive: true, reach: 'machine' }],
      addressOf: (c, s) => (c === 'claude-code-send-message' ? `name-${s}` : ''), instructionFor: (c, a) => `Send it with SendMessage to "${a}".` }));
    api.registerSource(standIn('opencode-plus', 'OpenCode', OPENCODE, 'Migrate the parser', { generic: true, channels: [] }));

    /* The patch hands over a tab for each of the two Codex conversations that receive. */
    const typed = [], drafted = [];
    const provider = { sendMessageToPanel: (panel, msg) => typed.push([panel.thread, msg]), postMessageToWebview: (webview, msg) => {
      if (msg && msg.type === 'codex-extras-answer') setImmediate(() => globalThis.__codexExtrasMessage(webview, { kind: 'answer', id: msg.id, outcome: 'submitted' }, provider));
      if (msg && msg.type === 'codex-extras-prefill') {
        drafted.push([webview.thread, msg.text]);
        setImmediate(() => globalThis.__codexExtrasMessage(webview, { kind: 'prefill', id: msg.id, outcome: 'drafted' }, provider));
      }
    } };
    for (const t of [receiver, open]) {
      const panel = { thread: t.id, webview: { thread: t.id }, reveal() {}, onDidDispose() {}, iconPath: null };
      globalThis.__codexExtrasPanel(panel, t.id, provider);
    }
    const into = (thread) => typed.filter(([th, m]) => th === thread && m.type === 'navigate-to-route').map(([, m]) => m.state.prefillPrompt);

    /* From Codex: the model's call is in the sender's rollout, and the tool writes the request. */
    const hooks = path.join(root, 'codex-plugin', 'agent-work-plan', 'hooks');
    const sendFromCodex = async (to, text) => {
      fs.appendFileSync(sender.rollout, JSON.stringify({ timestamp: new Date().toISOString(), type: 'response_item', payload: { type: 'function_call',
        name: 'message_conversation', namespace: 'mcp__work_plan', call_id: `call-${Date.now()}`, arguments: JSON.stringify({ thread: sender.id, to, text }) } }) + '\n');
      return new Promise((resolve) => {
        const child = cp.spawn(process.env.PYTHON || 'python3', ['-B', path.join(hooks, 'plan-mcp.py')],
          { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: home, AGENT_WORK_PLAN_HOME: shared } });
        let out = '';
        child.stdout.on('data', (d) => { out += d; });
        child.on('close', () => {
          const r = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((x) => x.id === 1);
          resolve(r ? [r.result.isError, r.result.content[0].text] : null);
        });
        child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'message_conversation', arguments: { thread: sender.id, to, text } } }) + '\n');
      });
    };
    const firstLine = line.firstLine({ title: 'Nightly export', sourceId: 'codex', sessionId: sender.id });
    const toCodex = await sendFromCodex(`codex:${receiver.id}`, 'The export finished.');
    const toClaude = await sendFromCodex(`claude-code:${CLAUDE}`, 'The export finished; the notes can go out.');
    const toOpen = await sendFromCodex(`opencode-plus:${OPENCODE}`, 'The parser can use the new export.');
    eq([toCodex && toCodex[0], toCodex && /^Sent: "Release checks" \(codex:/.test(toCodex[1]), into(receiver.id).pop()],
      [false, true, `${firstLine}\nThe export finished.`],
      'Codex to Codex: message_conversation\'s request is confirmed from the sender\'s rollout and typed into the other conversation\'s tab after the first line');
    eq([toClaude && toClaude[0], got.claude.pop(), toOpen && toOpen[0], got.opencode.pop()],
      [false, [CLAUDE, `${firstLine}\nThe export finished; the notes can go out.`], false, [OPENCODE, `${firstLine}\nThe parser can use the new export.`]],
      'Codex to Claude Code and Codex to OpenCode go on Agent Plus\'s channel, since Codex has none of its own, each with the first line naming the Codex conversation');
    const spoofed = await new Promise((resolve) => {
      const child = cp.spawn(process.env.PYTHON || 'python3', ['-B', path.join(hooks, 'plan-mcp.py')],
        { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: home, AGENT_WORK_PLAN_HOME: shared } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => { const r = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))[0]; resolve(r && [r.result.isError, r.result.content[0].text]); });
      child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'message_conversation',
        arguments: { thread: sender.id, to: `opencode-plus:${OPENCODE}`, text: 'Not in the rollout.' } } }) + '\n');
    });
    eq([spoofed && spoofed[0], spoofed && /found no record that this conversation asked to send this message/.test(spoofed[1]), got.opencode.length],
      [true, true, 0], 'a request the sender\'s rollout does not record is refused, and nothing reaches the other conversation');

    /* To Codex: a request as the other agents' tools write it. */
    const dir = path.join(shared, 'messages');
    const request = (fromSource, fromSession, to, text) => {
      const key = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 20);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${key}.json`), JSON.stringify({ format: 1, key, kind: 'send', from: { sourceId: fromSource, sessionId: fromSession },
        to, text, at: Date.now(), via: 'tool' }));
      return until(() => { try { return JSON.parse(fs.readFileSync(path.join(dir, `${key}.result.json`), 'utf8')); } catch (_) { return null; } });
    };
    const fromClaude = await request('claude-code', CLAUDE, `codex:${receiver.id}`, 'The notes are out.');
    const fromOpen = await request('opencode-plus', OPENCODE, `codex:${receiver.id}`, 'The parser is migrated.');
    eq([fromClaude && fromClaude.outcome, fromOpen && fromOpen.outcome, into(receiver.id).slice(-2)],
      ['submitted', 'submitted', [`${line.firstLine({ title: 'Release notes', sourceId: 'claude-code', sessionId: CLAUDE })}\nThe notes are out.`,
        `${line.firstLine({ title: 'Migrate the parser', sourceId: 'opencode-plus', sessionId: OPENCODE })}\nThe parser is migrated.`]],
      'Claude Code to Codex, though Claude Code has a channel of its own, and OpenCode to Codex both go on Agent Plus\'s channel into the Codex tab');
    const held = await request('claude-code', CLAUDE, `codex:${open.id}`, 'Please merge the branch.');
    eq([held && held.outcome, drafted.pop(), into(open.id)],
      ['drafted', [open.id, `${line.firstLine({ title: 'Release notes', sourceId: 'claude-code', sessionId: CLAUDE })}\nPlease merge the branch.`], []],
      'a message to a Codex conversation with Full access goes into its message box unsent, and the sender is told it is not sent yet');
  } finally {
    for (const c of [selfContext, coreContext]) for (const d of c.subscriptions.splice(0)) { try { d.dispose(); } catch (_) { /* gone */ } }
    try { require(path.join(root, 'extension.js')).deactivate(); } catch (_) { /* closing */ }
    if (saved === undefined) delete process.env.AGENT_WORK_PLAN_HOME; else process.env.AGENT_WORK_PLAN_HOME = saved;
    undo();
  }
};
