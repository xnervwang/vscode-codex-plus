// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The companion Codex plugin: its manifests agree with each other, every hook it names exists, the Python parts pass
 * their own self-tests, the MCP server answers the protocol and writes only where it should, and the injected block
 * puts a plan in front of the model.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const fixture = require('../fixture');

const python = () => {
  for (const exe of ['python3', 'python']) {
    const r = cp.spawnSync(exe, ['-c', 'import sys; print(sys.version_info[:2] >= (3, 7))'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim() === 'True') return exe;
  }
  return '';
};

module.exports = async ({ ok, bad, note, eq, tmp, root }) => {
  const plugin = path.join(root, 'codex-plugin', 'agent-work-plan');
  const hooksDir = path.join(plugin, 'hooks');
  const market = JSON.parse(fs.readFileSync(path.join(root, 'codex-plugin', '.agents', 'plugins', 'marketplace.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(plugin, '.codex-plugin', 'plugin.json'), 'utf8'));
  const install = require('../../src/plugin-install');
  eq([market.name, market.plugins[0].name, market.plugins[0].version], [install.MARKETPLACE, install.PLUGIN, manifest.version],
    'marketplace, plugin manifest and installer name the same plugin and version');
  /* Codex draws a plugin's logo beside each call to that plugin's tools, and a coloured placeholder for a plugin without
     one. It takes the logo only from the plugin's assets/ folder. */
  const logo = String((manifest.interface || {}).logo || '');
  const logoFile = path.join(plugin, ...logo.split('/'));
  eq([/^\.\/assets\/[^/]+\.png$/.test(logo), fs.existsSync(logoFile) && fs.readFileSync(logoFile).subarray(1, 4).toString('latin1')], [true, 'PNG'],
    'the plugin names a PNG logo in its assets folder');
  eq(install.DATA_DIR, 'agent-work-plan-codex-plus', 'the data directory is <plugin>-<marketplace>, as Codex names it');

  // Before an uninstall the plans are copied out; when that fails, nothing is removed.
  const noPlans = tmp('no-plans');
  eq(install.savePlans(noPlans), '', 'no plan folder means nothing to save');
  const withPlans = tmp('with-plans');
  fs.mkdirSync(install.planDir(withPlans), { recursive: true });
  fs.writeFileSync(path.join(install.planDir(withPlans), '01a1b8e8-f7e2-7251-95a9-a95b65992849.json'), '{}');
  fs.writeFileSync(path.join(install.planDir(withPlans), 'config.json'), '{}');
  const saved = install.savePlans(withPlans, 'T');
  eq([path.basename(saved), fs.readdirSync(saved).filter((n) => n.endsWith('.json'))], ['agent-work-plan-plans-T', ['01a1b8e8-f7e2-7251-95a9-a95b65992849.json']], 'the plans are copied, without the settings');
  fs.writeFileSync(path.join(withPlans, 'agent-work-plan-plans-U'), 'a file where the copy would go');
  let threw = '';
  try { install.savePlans(withPlans, 'U'); } catch (e) { threw = e.message; }
  eq(/could not all be copied .* so the plugin was not removed/.test(threw), true, 'a copy that fails stops the uninstall, saying why');
  if (process.getuid && process.getuid() !== 0) {
    const shut = tmp('shut');
    fs.mkdirSync(install.planDir(shut), { recursive: true });
    fs.chmodSync(install.planDir(shut), 0);
    let why = '';
    try { install.savePlans(shut); } catch (e) { why = e.message; }
    fs.chmodSync(install.planDir(shut), 0o700);
    eq(/could not be read \(EACCES\)/.test(why), true, 'a plan folder that cannot be read is not taken for an empty one');
  }
  // Trusting hooks binds to the list the user was shown.
  const shown = [{ key: 'a', currentHash: '1' }, { key: 'b', currentHash: '2' }];
  eq([install.sameHooks([shown[1], shown[0]], shown), install.sameHooks([{ key: 'a', currentHash: '9' }, shown[1]], shown),
    install.sameHooks(shown.slice(1), shown), install.sameHooks(shown, undefined)], [true, false, false, false],
  'a hook whose hash changed, or a hook less or more, is not the list that was shown');
  /* plan_path.py is plan_common.py and plan_agent.py together (Agent Plus's shared code), and plan_common.py imports
     claude_data.py. */
  const planPath = ['plan_path.py', 'plan_common.py', 'plan_agent.py', 'claude_data.py'].map((f) => fs.readFileSync(path.join(hooksDir, f), 'utf8')).join('\n');
  if (planPath.includes(`PLUGIN_DIR_NAME = "${install.DATA_DIR}"`)) ok('the hooks fall back to the same data directory');
  else bad('plan_path.py names a different data directory');

  // The keys Codex lists for this plugin's hooks (hooks/list, in the form Codex 0.164 listed them), which uninstalling
  // removes from config.toml.
  const listed = ['pre_tool_use:0:0', 'permission_request:0:0', 'post_tool_use:0:0', 'session_start:0:0', 'session_start:0:1',
    'user_prompt_submit:0:0', 'user_prompt_submit:0:1', 'user_prompt_submit:0:2', 'stop:0:0', 'subagent_stop:0:0', 'interrupt:0:0']
    .map((k) => `${install.PLUGIN_ID}:hooks/hooks.json:${k}`);
  eq(install.hookKeys().sort(), listed.sort(), 'the hook trust keys computed for uninstalling are the ones Codex lists');
  const before = ['post_tool_use:0:2', 'session_start:0:2', 'user_prompt_submit:0:5', 'stop:0:2'].map((k) => `${install.PLUGIN_ID}:hooks/hooks.json:${k}`);
  eq([listed.every((k) => install.pastHookKeys().includes(k)), before.every((k) => install.pastHookKeys().includes(k))], [true, true],
    'and uninstalling also clears the keys of earlier builds, which registered one command for each script');
  const hooks = JSON.parse(fs.readFileSync(path.join(hooksDir, 'hooks.json'), 'utf8')).hooks;
  const KNOWN = ['UserPromptSubmit', 'PreToolUse', 'PermissionRequest', 'PostToolUse', 'PreCompact', 'PostCompact',
    'SessionStart', 'SessionEnd', 'SubagentStart', 'SubagentStop', 'Stop', 'Interrupt'];
  const unknown = Object.keys(hooks).filter((e) => !KNOWN.includes(e));
  eq(unknown, [], 'every hook event is one Codex has (it has no PostToolBatch)');
  const scripts = [], bare = [];
  for (const groups of Object.values(hooks)) for (const g of groups) for (const h of g.hooks) {
    const m = /"\$\{PLUGIN_ROOT\}\/hooks\/([\w-]+\.py)" "\$\{PLUGIN_DATA\}"$/.exec(h.command);
    if (!m) bad(`hook command does not run a script of the plugin: ${h.command}`);
    else scripts.push(m[1]);
    if (/\$(?!\{)/.test(h.command)) bare.push(h.command);
  }
  /* Codex replaces ${PLUGIN_ROOT} and ${PLUGIN_DATA} in the line itself; a bare $PLUGIN_ROOT is left to the shell, which
     on Windows is PowerShell or cmd, and neither reads it as the environment variable. */
  eq(bare, [], 'every hook command names the plugin\'s folders as ${PLUGIN_ROOT} and ${PLUGIN_DATA}, which Codex fills in before any shell reads the line');
  const missing = scripts.filter((s) => !fs.existsSync(path.join(hooksDir, s)));
  eq(missing, [], `every script hooks.json names exists (${new Set(scripts).size} scripts)`);
  const mcp = JSON.parse(fs.readFileSync(path.join(plugin, '.mcp.json'), 'utf8')).mcpServers.work_plan;
  eq([mcp.cwd, fs.existsSync(path.join(plugin, mcp.args[0]))], ['.', true],
    'the MCP server runs from the plugin root (Codex starts it in CODEX_HOME otherwise)');
  const skill = fs.readFileSync(path.join(plugin, 'skills', 'maintain', 'SKILL.md'), 'utf8');
  if (/^---\nname: maintain\ndescription: .+\n/m.test(skill)) ok('the skill has the name and description Codex reads');
  else bad('SKILL.md frontmatter lacks name or description');
  /* Claude Code may appear only as another agent whose conversation a row can wait for (awaits). */
  const otherAgent = skill.replace(/CLAUDE_PLUGIN/g, '').replace(/session id for Claude Code \(`claude-code:<session id>` also works\)/g, '')
    .replace(/a conversation of this agent or of Claude Code/g, '');
  if (/claude|CLAUDE_CODE/i.test(otherAgent)) bad('the skill still mentions Claude');
  else ok('the skill says nothing that only holds for Claude Code');

  // The states, waiting-on values and description limits agree between the Python side and the extension's reader.
  const workplan = (() => { try { return require('../../src/workplan'); } catch (_) { return null; } })();
  if (workplan) {
    const list = (name) => JSON.parse('[' + new RegExp(`^${name} = \\(([^)]*)\\)`, 'm').exec(planPath)[1].replace(/,\s*$/, '') + ']');
    eq(workplan.STATES, list('STATES'), 'states agree between plan_path.py and src/workplan.js');
    eq(workplan.WAITING_ON, list('WAITING_ON'), 'waiting-on values agree');
    eq([workplan.MAX_DETAIL_LINES, workplan.MAX_DETAIL_CHARS],
      [+/^MAX_DETAIL_LINES = (\d+)/m.exec(planPath)[1], +/^MAX_DETAIL_CHARS = (\d+)/m.exec(planPath)[1]],
      'description limits agree');
  }

  const py = python();
  if (!py) { note('no Python 3.7+ here: the plugin\'s self-tests and MCP checks did not run'); return; }
  for (const script of ['changes.py', 'guard-work-plan.py', 'mark-waiting.py', 'refresh-work-plan.py', 'resume-work-plan.py', 'tell-time-zone.py', 'tell-reply-images.py', 'tell-skill-search.py']) {
    const r = cp.spawnSync(py, [path.join(hooksDir, script), '--selftest'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    if (r.status === 0 && /all checks pass/.test(r.stdout)) ok(`${script} self-test`);
    else bad(`${script} self-test failed:\n${(r.stdout + r.stderr).split('\n').filter((l) => /FAIL|Error/.test(l)).join('\n')}`);
  }

  // The MCP server over stdio: initialize, list, add a row, refuse a write outside the plan directory.
  const mcpHome = tmp('mcp');
  const data = path.join(mcpHome, 'plugins', 'data', install.DATA_DIR);
  const lookalike = path.join(tmp('mcp-elsewhere'), install.DATA_DIR, '01a1b8e8-f7e2-7251-95a9-a95b65992849.json');
  const plan = path.join(data, '01a1b8e8-f7e2-7251-95a9-a95b65992849.json');
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'add_row', arguments: { plan, state: 'doing', title: 'T' } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'set_row', arguments: { plan, row: '1', state: 'waiting' } } },
    { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'set_row', arguments: { plan: '/etc/x.json', row: '1' } } },
    { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'add_row', arguments: { plan: lookalike, state: 'doing', title: 'T' } } },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'set_summary', arguments: { plan, text: 'What it is for.' } } },
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'set_status', arguments: { plan, doing: 'd', progress: 'p', next: 'none' } } },
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'set_status', arguments: { plan, doing: 'x'.repeat(81), progress: 'p', next: 'n' } } },
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'set_summary', arguments: { plan: lookalike, text: 'x' } } },
  ];
  const r = cp.spawnSync(py, [path.join(hooksDir, 'plan-mcp.py')], { input: msgs.map((m) => JSON.stringify(m)).join('\n') + '\n',
    encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: mcpHome } });
  const replies = r.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  eq(replies.map((x) => x.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'the MCP server answers every request and no notification');
  eq(replies[1].result.tools.map((t) => t.name), ['set_row', 'add_row', 'set_summary', 'set_status', 'set_wakeup', 'clear_wakeup', 'set_title',
    'list_conversations', 'message_conversation', 'supervise_list', 'supervise_peek', 'supervise_relay', 'supervise_manage', 'supervise_take_lead',
    'supervise_hand_over', 'supervise_model'],
    'it offers set_row, add_row, set_summary, set_status, set_wakeup, clear_wakeup, set_title, list_conversations, message_conversation and the seven supervise_* tools');
  eq(replies[2].result.isError, false, 'add_row creates the plan');
  eq(JSON.parse(fs.readFileSync(plan, 'utf8')).nodes[0].state, 'doing', 'with the row in it');
  eq(replies[3].result.isError, true, 'a move to waiting without waiting_on is refused, as by the row command');
  eq(replies[4].result.isError, true, 'a path outside the plan directory is refused');
  eq([replies[5].result.isError, fs.existsSync(lookalike)], [true, false],
    'a directory with the plan directory\'s name outside this Codex home is refused, and nothing is written there');
  {
    const brief = JSON.parse(fs.readFileSync(plan, 'utf8')).brief || {};
    const tools = Object.fromEntries(replies[1].result.tools.map((t) => [t.name, t]));
    eq([replies[6].result.isError, replies[7].result.isError, brief.summary, brief.status, /80/.test(replies[8].result.content[0].text),
      replies[8].result.isError, replies[9].result.isError, tools.set_status.inputSchema.required,
      tools.set_summary.annotations.destructiveHint, tools.set_status.annotations.openWorldHint],
    [false, false, 'What it is for.', { doing: 'd', progress: 'p', next: 'none' }, true, true, true, ['plan', 'doing', 'progress', 'next'],
      false, false],
    'set_summary and set_status write the brief as the row command does, refuse a part past its width and a plan outside the plan '
      + 'directory, and run without an approval');
  }

  // src/retitle.js, over the same data directory, stands in for the window hosting the conversation.
  {
    const retitle = require(path.join(root, 'src', 'retitle.js'));
    const thread = path.basename(plan, '.json');
    const rollout = path.join(mcpHome, 'rollout.jsonl');
    const asked = (title) => fs.writeFileSync(rollout, JSON.stringify({ timestamp: new Date().toISOString(), type: 'response_item',
      payload: { type: 'function_call', name: 'set_title', namespace: 'mcp__work_plan', arguments: JSON.stringify({ plan, title }), call_id: 'c' } }) + '\n');
    const renamed = [];
    let clock = Date.now();
    const host = retitle.createRetitle({ dir: () => data, shownHere: () => [thread], rolloutOf: () => rollout,
      tail: (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).reverse(), now: () => clock,
      sleep: async (ms) => { clock += ms; }, rename: async (id, name) => { renamed.push([id, name]); return { outcome: 'done' }; } });
    const ask = (title, extra = {}) => new Promise((resolve) => {
      const child = cp.spawn(py, [path.join(hooksDir, 'plan-mcp.py')], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: mcpHome } });
      let out = '';
      child.stdout.on('data', (d) => { out += d; });
      const timer = setInterval(() => { clock = Date.now(); host.tick().catch(() => {}); }, 100);
      child.on('close', () => { clearInterval(timer); resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).pop()); });
      child.stdin.end([msgs[0], msgs[1], { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'set_title', arguments: { plan, title, ...extra } } }]
        .map((x) => JSON.stringify(x)).join('\n') + '\n');
    });
    asked('Retry delay 📩');
    const done = await ask('Retry delay 📩');
    eq([done.result.isError, done.result.content[0].text, renamed], [false, 'Renamed to "Retry delay".', [[thread, 'Retry delay']]],
      'set_title has the window rename the conversation, without the envelope, and replies with the new title');
    renamed.length = 0;
    const refused = await ask('Asked by no call');
    eq([refused.result.isError, /^Not renamed: the conversation's record has no set_title call/.test(refused.result.content[0].text), renamed.length],
      [true, true, 0], 'and when the conversation\'s own record has no call asking for that title, it says it was not renamed and why');
    const tool = replies[1].result.tools.find((t) => t.name === 'set_title');
    eq([tool.inputSchema.required, tool.annotations.destructiveHint, tool.annotations.openWorldHint], [['plan', 'title'], false, false],
      'set_title takes the plan and the title, and runs without an approval');
    eq([Object.keys(tool.inputSchema.properties), /cut at/.test(tool.description), /wider than 32/.test(tool.description)],
      [['plan', 'title', 'asked', 'suggest'], false, true], 'it takes asked and suggest, and its description says a title wider than 32 is refused');

    /* Who gave the conversation its title (src/title-record.js), as Agent Plus's plan_common.check_title reads it. */
    const titleFile = path.join(data, `${thread}.title.json`);
    fs.writeFileSync(titleFile, JSON.stringify({ format: 1, title: 'Chosen by the user', by: 'user', at: Date.now() - 3 * 86400e3, steward: '' }));
    renamed.length = 0;
    asked('A title of its own');
    const theirs = await ask('A title of its own');
    eq([theirs.result.isError, theirs.result.content[0].text, renamed.length], [true, 'Not renamed: the user named this conversation, so it keeps that title '
      + 'until they ask for another; suggest the new title in your reply instead. Record the suggestion first with set_title and suggest: true.', 0],
    'a title the user chose is not changed: set_title refuses without asking the window, and says how to record a suggestion instead');
    const noted = await ask('A title of its own', { suggest: true });
    let titling = null;
    try { titling = JSON.parse(fs.readFileSync(path.join(data, `${thread}.titling.json`), 'utf8')); } catch (_) { titling = null; }
    eq([noted.result.isError, /^Not renamed: "A title of its own" is kept as a suggestion/.test(noted.result.content[0].text),
      titling && titling.suggested.map((x) => [x.from, x.to])], [false, true, [['Chosen by the user', 'A title of its own']]],
    'with suggest it only notes the title in the titling record beside the plan, to put to the user');
    const twice = await ask('A title of its own', { suggest: true });
    const both = await ask('Both at once', { suggest: true, asked: true });
    eq([twice.result.isError, /was already suggested at/.test(twice.result.content[0].text), both.result.isError, /^Not renamed: asked and suggest cannot be used together\.$/.test(both.result.content[0].text)],
      [true, true, true, true], 'the same suggestion is not recorded twice, and asked and suggest together are refused');
    fs.writeFileSync(titleFile, JSON.stringify({ format: 1, title: 'Chosen by the user', by: 'extension', at: Date.now() - 3 * 86400e3, steward: '' }));
    const wide = await ask('一'.repeat(17));
    eq([wide.result.isError, wide.result.content[0].text], [true, 'Not renamed: the title is 34 wide, over the limit of 32; shorten it. '
      + 'A CJK or full-width character or an emoji counts 2, any other character 1.'], 'one wider than 32 is refused with its width in the answer');
    fs.writeFileSync(titleFile, JSON.stringify({ format: 1, title: 'Chosen by the user', by: 'user', at: Date.now() - 3 * 86400e3, steward: '' }));
    fs.writeFileSync(rollout, [{ timestamp: new Date(Date.now() - 60e3).toISOString(), type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Call it "The user asked".' }] } },
    { timestamp: new Date().toISOString(), type: 'response_item', payload: { type: 'function_call', name: 'set_title', namespace: 'mcp__work_plan',
      arguments: JSON.stringify({ plan, title: 'The user asked', asked: true }), call_id: 'c' } }].map((x) => JSON.stringify(x)).join('\n') + '\n');
    renamed.length = 0;
    const theirAsk = await ask('The user asked', { asked: true });
    eq([theirAsk.result.isError, renamed], [false, [[thread, 'The user asked']]], 'but one the user asked for a minute before goes ahead');
    fs.rmSync(titleFile, { force: true });
    fs.rmSync(path.join(data, `${thread}.titling.json`), { force: true });
  }

  // A row moved to the archive is changed through the tools as any other: set_row puts it back.
  {
    const old = path.join(data, '01a1b8e8-f7e2-7251-95a9-a95b65992848.json');
    const day = 86400e3;
    const at = (ms) => new Date(Date.now() - ms).toISOString().replace(/\.\d+Z$/, '+00:00');
    fs.writeFileSync(old, JSON.stringify({ nodes: [{ title: 'Closed long ago', state: 'done', closed: at(3 * day), note: 'kept' },
      { title: 'Open', state: 'todo' }] }));
    const call = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: { plan: old, ...args } } });
    const once = (m) => cp.spawnSync(py, [path.join(hooksDir, 'plan-mcp.py')], { input: [msgs[0], msgs[1], m].map((x) => JSON.stringify(x)).join('\n') + '\n',
      encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: mcpHome } });
    once(call(2, 'set_row', { row: '2', note: 'touched' }));
    const archived = JSON.parse(fs.readFileSync(old, 'utf8')).nodes[0];
    const back = once(call(2, 'set_row', { row: '1', state: 'todo' }));
    const row = JSON.parse(fs.readFileSync(old, 'utf8')).nodes[0];
    eq([archived.archived, /row 1: done -> todo/.test(back.stdout), row.title, row.note, row.archived,
      fs.existsSync(path.join(data, 'closed', path.basename(old)))],
    [true, true, 'Closed long ago', 'kept', undefined, false],
    'set_row moves a row closed days ago to the archive with the next write, and puts it back when it is reopened');
    fs.unlinkSync(old);
  }

  // awaits and awaits_title reach the row command, so a Codex conversation can set a waiting row's awaits.
  {
    const file = path.join(data, '01a1b8e8-f7e2-7251-95a9-a95b6599284a.json');
    const other = 'codex:01a2f3f3-0000-7000-8000-0000000000d2';
    fs.writeFileSync(file, JSON.stringify({ nodes: [{ title: 'Build the export', state: 'doing' }, { title: 'Ship it', state: 'todo' }] }));
    const call = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: { plan: file, ...args } } });
    const once = (m) => {
      const r = cp.spawnSync(py, [path.join(hooksDir, 'plan-mcp.py')], { input: [msgs[0], msgs[1], m].map((x) => JSON.stringify(x)).join('\n') + '\n',
        encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', CODEX_HOME: mcpHome } });
      const lines = r.stdout.trim().split('\n').filter(Boolean);
      return JSON.parse(lines[lines.length - 1]).result;
    };
    const rows = () => JSON.parse(fs.readFileSync(file, 'utf8')).nodes;
    const onRow = once(call(2, 'set_row', { row: '2', state: 'waiting', waiting_on: 'other', awaits: '1' }));
    eq([onRow.isError, rows()[1].awaits], [false, { row: '1' }], 'set_row with awaits as a row number writes it on the waiting row');
    const onSession = once(call(2, 'add_row', { state: 'waiting', title: 'Wait for the release desk', waiting_on: 'session',
      awaits: other, awaits_title: 'Release desk' }));
    eq([onSession.isError, rows()[2].awaits], [false, { session: other, title: 'Release desk' }],
      'add_row with awaits as another conversation\'s key and awaits_title writes both');
    const onOpencode = once(call(2, 'add_row', { state: 'waiting', title: 'Wait for the index pass', waiting_on: 'session',
      awaits: 'opencode:ses_7a8b9c0d1e', awaits_title: 'Index pass' }));
    eq([onOpencode.isError, rows()[3].awaits], [false, { session: 'opencode-plus:ses_7a8b9c0d1e', title: 'Index pass' }],
      'an OpenCode conversation\'s key with the source id opencode is written with the id OpenCode uses now, opencode-plus while source-ids.json does not name the other');
    const before = fs.readFileSync(file, 'utf8');
    const lone = once(call(2, 'set_row', { row: '2', awaits_title: 'Release desk' }));
    eq([lone.isError, fs.readFileSync(file, 'utf8') === before], [true, true], 'awaits_title without awaits is refused and leaves the plan as it was');
    const cleared = once(call(2, 'set_row', { row: '2', awaits: '' }));
    eq([cleared.isError, 'awaits' in rows()[1]], [false, false], 'an empty awaits removes it');
    fs.unlinkSync(file);
  }

  // The injection hook: a plan with an open row puts it in front of the model, with the tools to change it.
  const payload = { hook_event_name: 'UserPromptSubmit', session_id: path.basename(plan, '.json'), turn_id: 'turn-1',
    transcript_path: null, cwd: data, model: 'm', permission_mode: 'default', prompt: 'p' };
  const inj = cp.spawnSync(py, [path.join(hooksDir, 'inject-work-plan.py'), data], { input: JSON.stringify(payload), encoding: 'utf8' });
  let ctx = '';
  try { ctx = JSON.parse(inj.stdout).hookSpecificOutput.additionalContext; } catch (_) { /* empty */ }
  if (/> 1\. T {3}\[doing/.test(ctx) && /set_row/.test(ctx) && ctx.includes(plan)) ok('the injected block lists the open row and names the tools');
  else bad(`the injected block is wrong: ${inj.stdout.slice(0, 300)} ${inj.stderr.slice(0, 300)}`);
  eq(JSON.parse(fs.readFileSync(plan.replace(/\.json$/, '.turn'), 'utf8')).prompt, 'turn-1', 'it marks the turn by Codex\'s turn_id');

  /* The title reminder: after a compaction, or once a top-level row is added a day after the last rename, and never in a
     conversation a supervisor leads, which Codex Plus marks beside the plan (src/steward-files.js). */
  {
    const injected = (turn) => {
      const r = cp.spawnSync(py, [path.join(hooksDir, 'inject-work-plan.py'), data], { input: JSON.stringify({ ...payload, turn_id: turn }), encoding: 'utf8',
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
      try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; } catch (_) { return ''; }
    };
    const hinted = (turn) => /Rename this conversation with the retitle skill/.test(injected(turn));
    const side = (suffix) => plan.replace(/\.json$/, suffix);
    const addTop = (title) => { const d = JSON.parse(fs.readFileSync(plan, 'utf8')); d.nodes.push({ title, state: 'todo' }); fs.writeFileSync(plan, JSON.stringify(d)); };
    const steward = { format: 1, sourceId: 'codex', sessionId: payload.session_id, stewards: [{ sourceId: 'claude-code', sessionId: 'a1' }], lead: { sourceId: 'claude-code', sessionId: 'a1' } };
    fs.writeFileSync(side('.compacted'), '2026-11-30T10:00:00Z');
    eq([hinted('turn-t1'), hinted('turn-t2')], [true, false], 'the first injection after a compaction reminds the conversation of its title, the next does not');
    fs.writeFileSync(side('.steward.json'), JSON.stringify(steward));
    fs.writeFileSync(side('.compacted'), '2026-11-30T11:00:00Z');
    eq(hinted('turn-t3'), false, 'a conversation a supervisor leads is not reminded: its supervisor renames it');
    fs.rmSync(side('.steward.json'), { force: true });
    fs.writeFileSync(path.join(data, `${payload.session_id}.title.json`), JSON.stringify({ format: 1, title: 'T', by: 'extension', at: Date.now() - 60e3, steward: '' }));
    addTop('Second');
    eq(hinted('turn-t4'), false, 'a new top-level row within a day of the last title is not a reason to rename');
    fs.writeFileSync(path.join(data, `${payload.session_id}.title.json`), JSON.stringify({ format: 1, title: 'T', by: 'extension', at: Date.now() - 2 * 86400e3, steward: '' }));
    addTop('Third');
    eq(hinted('turn-t5'), true, 'one added more than a day after it is');
    fs.rmSync(path.join(data, `${payload.session_id}.title.json`), { force: true });
  }

  // The end-of-turn hook keeps the turn going with a reason, once, and never on its own continuation.
  const stop = { ...payload, hook_event_name: 'Stop', stop_hook_active: false, last_assistant_message: 'done' };
  const rollout = path.join(data, '..', 'rollout.jsonl');
  const asRows = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(rollout, asRows(fixture.userMessageRows({ at: Date.now(), threadId: payload.session_id, turnId: 'turn-1', text: 'x' })));
  stop.transcript_path = rollout;
  const run = (p) => cp.spawnSync(py, [path.join(hooksDir, 'nudge-work-plan.py'), data], { input: JSON.stringify(p), encoding: 'utf8' }).stdout.trim();
  const first = run(stop);
  let parsed = {};
  try { parsed = JSON.parse(first); } catch (_) { /* empty */ }
  eq([parsed.decision, /still `doing`/.test(parsed.reason || '')], ['block', true], 'a turn ending with a doing row is kept going, with the reason');
  eq(run(stop), '', 'and not asked again about the same rows');
  eq(run({ ...stop, stop_hook_active: true }), '', 'and nothing is said on the continuation it caused');

  /* With no plan yet, a conversation the user has spoken in three times, whose last turn used 25 tools, is offered one
     once. The user's messages are written as Codex 0.164 writes them in VS Code (fixture.userMessageRows), which is what
     the hook has to find to know where the turn began and how often the user spoke. */
  const lone = '01a1b8e8-f7e2-7251-95a9-a95b65992852';
  const loneRollout = path.join(data, '..', 'rollout-no-plan.jsonl');
  const lines = [];
  const t0 = Date.now() - 600e3;
  for (let turn = 0; turn < 3; turn++) {
    const at = t0 + turn * 60e3;
    lines.push({ timestamp: new Date(at).toISOString(), type: 'event_msg', payload: { type: 'task_started', turn_id: `t${turn}` } });
    lines.push(...fixture.userMessageRows({ at: at + 1, threadId: lone, turnId: `t${turn}`, text: 'go', item: lines.length }));
    for (let k = 0; k < (turn === 2 ? 25 : 2); k++) {
      lines.push({ timestamp: new Date(at + 10 + k).toISOString(), type: 'response_item', payload: { type: 'function_call',
        name: 'exec_command', arguments: JSON.stringify({ cmd: 'ls' }), call_id: `c${turn}-${k}` } });
    }
  }
  fs.writeFileSync(loneRollout, asRows(lines));
  const lonePayload = { ...stop, session_id: lone, transcript_path: loneRollout, last_assistant_message: 'Finished.' };
  let offer = {};
  try { offer = JSON.parse(run(lonePayload)); } catch (_) { /* empty */ }
  eq([offer.decision, /You have spoken at least 3 times and this turn used 25 tools/.test(offer.reason || '')], ['block', true],
    'with no plan, three user messages and a turn of 25 tool calls get the offer of one');
  /* The same turn's end through run-event.py, the command hooks.json registers for Stop. A second session id, since the
     offer is made only once in a conversation. */
  const viaEvent = cp.spawnSync(py, [path.join(hooksDir, 'run-event.py'), data],
    { input: JSON.stringify({ ...lonePayload, session_id: lone.replace(/2$/, '3') }), encoding: 'utf8' });
  let merged = {};
  try { merged = JSON.parse(viaEvent.stdout.trim()); } catch (_) { /* empty */ }
  eq([merged.decision, /You have spoken at least 3 times and this turn used 25 tools/.test(merged.reason || ''), viaEvent.status, /Traceback/.test(viaEvent.stderr)],
    ['block', true, 0, false], 'run-event.py answers for the Stop scripts with one block whose reason has the offer');
  eq(run(lonePayload), '', 'and the offer is made only once');

  // The row command does not write while another writer holds the plan's lock: it waits out a dead holder's lock
  // (LOCK_STALE) and then refuses, with nothing changed.
  const locked = path.join(tmp('locked'), '01a1b8e8-f7e2-7251-95a9-a95b65992850.json');
  fs.writeFileSync(locked, JSON.stringify({ nodes: [{ title: 'A', state: 'todo' }] }));
  const lock = locked + '.lock';
  fs.mkdirSync(lock);
  const keepFresh = setInterval(() => { try { const t = new Date(); fs.utimesSync(lock, t, t); } catch (_) { /* gone */ } }, 500);
  const refused = await new Promise((resolve) => {
    const child = cp.spawn(py, [path.join(hooksDir, 'plan-row.py'), locked, 'set', '1', 'doing'], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => resolve({ code, err }));
  });
  clearInterval(keepFresh);
  eq([refused.code, /Nothing was written, because the plan's lock could not be taken/.test(refused.err), JSON.parse(fs.readFileSync(locked, 'utf8')).nodes[0].state],
    [1, true, 'todo'], 'with the plan\'s lock held by a live writer, the row command refuses and writes nothing');
  fs.rmdirSync(lock);
  const freed = cp.spawnSync(py, [path.join(hooksDir, 'plan-row.py'), locked, 'set', '1', 'doing'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  eq([freed.status, JSON.parse(fs.readFileSync(locked, 'utf8')).nodes[0].state], [0, 'doing'], 'and writes once the lock is free');
};
