// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Agent Plus's switch record (src/switch-record.js, copied from Agent Plus): which states of the `codex` part leave
 * Codex to this extension, and what this extension stops once the part is not `legacy`: the start-up install of the work plan plugin, the
 * install, trust and Stop Loading commands, and the Codex source's messages and supervise features with its
 * confirmation of its conversations' requests.
 */
const fs = require('fs');
const path = require('path');
const fake = require('../fake-vscode');
const fixture = require('../fixture');

/* A codex program that answers the installer's app-server requests and writes down each one. */
const FAKE_APP_SERVER = `'use strict';
const fs = require('fs');
const path = require('path');
const home = process.env.CODEX_HOME;
const log = path.join(home, 'fake-codex-requests.jsonl');
let buf = '';
const answer = (id, result) => process.stdout.write(JSON.stringify({ id, result }) + '\\n');
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id === undefined) continue;
    fs.appendFileSync(log, JSON.stringify({ method: msg.method }) + '\\n');
    if (msg.method === 'marketplace/add') answer(msg.id, { installedRoot: msg.params.source });
    else if (msg.method === 'plugin/install') {
      const stage = path.dirname(path.dirname(path.dirname(msg.params.marketplacePath)));
      const plugin = path.join(stage, msg.params.pluginName);
      const version = JSON.parse(fs.readFileSync(path.join(plugin, '.codex-plugin', 'plugin.json'), 'utf8')).version;
      const into = path.join(home, 'plugins', 'cache', 'codex-plus', msg.params.pluginName, version);
      fs.rmSync(into, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(into), { recursive: true });
      fs.cpSync(plugin, into, { recursive: true });
      answer(msg.id, {});
    } else if (msg.method === 'hooks/list') answer(msg.id, { data: [] });
    else answer(msg.id, {});
  }
});
`;

module.exports = async ({ note, eq, tmp, root }) => {
  const sw = require(path.join(root, 'src', 'switch-record.js'));

  /* ── reading the record ── */
  const dir = path.join(tmp('switch-home'), '.agent-plus');
  const file = path.join(dir, 'switch.json');
  const put = (text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text); };
  const record = (parts, format = 1) => JSON.stringify({ format, parts });
  const states = [];
  states.push(sw.read('codex', { home: dir }));
  put('not json'); states.push(sw.read('codex', { home: dir }));
  put(record({ claude: { state: 'agent-plus' } })); states.push(sw.read('codex', { home: dir }));
  put(record({ codex: { state: 'legacy' } })); states.push(sw.read('codex', { home: dir }));
  put(record({ codex: { state: 'migrating' } })); states.push(sw.read('codex', { home: dir }));
  put(record({ codex: { state: 'agent-plus' } })); states.push(sw.read('codex', { home: dir }));
  put(record({ codex: { state: 'retired' } }, 2)); states.push(sw.isLegacy('codex', { home: dir }));
  eq(states, ['legacy', 'legacy', 'legacy', 'legacy', 'migrating', 'agent-plus', false],
    'Codex is this extension\'s while the record is missing, not JSON, without a codex part, or says legacy; migrating, agent-plus and a state of a newer format are Agent Plus\'s');

  /* ── what the extension leaves alone ── */
  if (process.platform === 'win32') { note('the stand-in codex is a shell script, so the extension is not run against it on Windows'); return; }
  const bin = tmp('switch-fake-codex');
  fs.writeFileSync(path.join(bin, 'app-server.js'), FAKE_APP_SERVER);
  const codex = path.join(bin, 'codex');
  fs.writeFileSync(codex, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(path.join(bin, 'app-server.js'))}\n`);
  fs.chmodSync(codex, 0o755);

  const { vscode, control } = fake.create();
  vscode.workspace.isTrusted = false;
  vscode.workspace.onDidGrantWorkspaceTrust = () => ({ dispose() {} });
  fake.install(vscode);
  for (const k of Object.keys(require.cache)) if (k.startsWith(root + path.sep) && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  const userHome = tmp('switch-user-home');
  const homeWas = process.env.HOME;
  process.env.HOME = userHome;
  const codexHome = tmp('switch-codex-home');
  fixture.codexHome(codexHome, [{ title: 'One', cwd: codexHome, turns: [{}] }]);
  process.env.CODEX_HOME = codexHome;
  const userRecord = path.join(userHome, '.agent-plus', 'switch.json');
  fs.mkdirSync(path.dirname(userRecord), { recursive: true });
  fs.writeFileSync(userRecord, record({ codex: { state: 'agent-plus', since: 1, by: 'host' } }));
  control.state.config = { reopenDroppedTabs: false, cliExecutable: codex };
  control.state.extensions.set('xnervwang.agent-plus', { isActive: true, exports: { agentPlus: { protocol: 1, accepts: [1], features: [],
    registerSource: (s) => { control.state.source = s; return { accepted: true, code: '', reason: '', registration: { dispose() {} } }; } } } });
  const ext = require(path.join(root, 'extension.js'));
  const subs = [];
  const context = { subscriptions: subs, workspaceState: fake.memento(), globalState: fake.memento({ 'codexPlus.patchRemoved': true }),
    globalStorageUri: vscode.Uri.file(tmp('switch-gs')), extensionPath: root };
  await ext.activate(context);
  vscode.workspace.isTrusted = true;
  const requests = () => {
    try { return fs.readFileSync(path.join(codexHome, 'fake-codex-requests.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).method); } catch (_) { return []; }
  };
  const infos = () => control.state.said.filter((m) => /Agent Plus now looks after the work plan plugin in Codex/.test(String(m.message))).length;
  const until = async (cond, ms) => {
    for (const end = Date.now() + ms; !cond();) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 5)); }
    return true;
  };
  try {
    await ext._ensurePlugin(context, () => {});
    await control.state.handlers['codexPlus.installWorkPlanPlugin']();
    await control.state.handlers['codexPlus.trustWorkPlanHooks']();
    await control.state.handlers['codexPlus.stopLoadingWorkPlanPlugin']();
    eq([requests().filter((m) => m !== 'initialize'), infos()], [[], 3],
      'once Agent Plus has taken Codex over, neither the start-up install nor the install, trust or Stop Loading command asks Codex for anything, and each command says Agent Plus looks after the plugin');
    const src = control.state.source;
    eq([!!src && src.features.includes('messages'), !!src && src.features.includes('supervise'), src && await src.madeRequest('01a10001-0000-7000-8000-000000000001', 'send', 'hi', { via: 'tool', to: 'x', at: Date.now() })],
      [false, false, false], 'and the Codex source offers neither messages nor supervise, and confirms no request of its conversations');
    fs.unlinkSync(userRecord);
    await ext._ensurePlugin(context, () => {});
    /* The window also sees the record go (src/switch-record.js watch) and checks the plugin then. Each check ends by
       asking Codex which hooks need trust, so once there are two such requests both checks are done. */
    const back = await until(() => control.state.log.some((l) => /gives Codex's work plan plugin back to Codex Plus/.test(l)), 10000);
    const both = await until(() => requests().filter((m) => m === 'hooks/list').length >= 2, 10000);
    eq([back, both, requests().filter((m) => m === 'plugin/install').length], [true, true, 1],
      'with the record gone the plugin is Codex Plus\'s again: starting up checks it, and so does the window on seeing the record go, and between them Codex installs it once');
    eq(src.features.includes('messages'), true, 'and the source offers messages again');
  } finally {
    for (const d of subs) { try { d.dispose(); } catch (_) { /* gone */ } }
    ext.deactivate();
    process.env.HOME = homeWas;
  }
};
