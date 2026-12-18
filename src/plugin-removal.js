// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Takes the work plan plugin that earlier releases installed into Codex out of Codex's config.toml, so that Codex no
 * longer loads it beside Agent Tower's own copy.
 *
 * Earlier releases installed agent-work-plan@codex-plus from a marketplace named codex-plus (before that,
 * agent-work-plan@codex-extras from codex-extras), and the user trusted its hooks, which Codex keeps under
 * hooks.state."<plugin id>:...". Codex loads a plugin only while config.toml registers it, so what goes is:
 *
 *   plugins."<plugin id>"        the plugin's entry
 *   marketplaces."<name>"        its marketplace's entry, while no other plugin config.toml lists comes from it
 *   hooks.state."<plugin id>:*"  the trust given to its hooks
 *
 * Everything else of Agent Tower's or the user's stays as it is, and nothing else in CODEX_HOME is touched but one
 * link: the plugin's data directory holds the plans, which Agent Tower carries over, and its files in Codex's cache are
 * what a conversation already running has loaded the hooks from. Codex's plugin/uninstall and marketplace/remove are
 * not used, since they may delete files with the entry.
 *
 * The link is the one an earlier release left at the data directory's earlier name, plugins/data/agent-work-plan-
 * codex-extras, when it moved the plans to the current name (moved-from-earlier-name.json beside the plans records
 * when). A conversation started before the move went on writing its plans through it, so it stays LINK_MS after the
 * move, as that release kept it, and goes after that (dropEarlierLink); the record beside the plans is only read.
 *
 * config.toml is read as text first, and an app-server (src/appserver.js) is started only when the text names one of
 * these entries; the app-server reads the file as Codex does (config/read) and writes it under Codex's own lock
 * (config/batchWrite), keeping the rest of the file as it stands. Running it again finds nothing to do.
 */
const fs = require('fs');
const path = require('path');
const { withAppServer } = require('./appserver');

const PLUGIN = 'agent-work-plan';
const MARKETPLACES = Object.freeze(['codex-plus', 'codex-extras']);
const IDS = Object.freeze(MARKETPLACES.map((m) => `${PLUGIN}@${m}`));
const EARLIER_DATA = `${PLUGIN}-codex-extras`;
const DATA = `${PLUGIN}-codex-plus`;
const MOVED_FILE = 'moved-from-earlier-name.json';
const LINK_MS = 7 * 24 * 3600 * 1000;
const marketOf = (id) => String(id).slice(String(id).indexOf('@') + 1);
const table = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** Whether config.toml in `home` mentions an entry of ours, read as text; false when there is no config.toml. */
function mentioned(home) {
  let text = '';
  try { text = fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch (_) { return false; }
  return IDS.some((id) => text.includes(id)) || MARKETPLACES.some((m) => new RegExp(`marketplaces\\.(?:"${m}"|${m})\\s*[\\].=]`).test(text));
}

/* The edits for a config/read answer's config: [{ keyPath, value: null, mergeStrategy: 'replace' }]. */
function editsFor(config) {
  const plugins = table(config.plugins), marketplaces = table(config.marketplaces), state = table(table(config.hooks).state);
  const keys = [];
  for (const id of IDS) if (plugins[id] !== undefined && plugins[id] !== null) keys.push(`plugins.${JSON.stringify(id)}`);
  for (const m of MARKETPLACES) {
    if (marketplaces[m] === undefined || marketplaces[m] === null) continue;
    const others = Object.keys(plugins).filter((p) => !IDS.includes(p) && marketOf(p) === m);
    if (!others.length) keys.push(`marketplaces.${JSON.stringify(m)}`);
  }
  for (const k of Object.keys(state)) if (IDS.some((id) => k.startsWith(`${id}:`))) keys.push(`hooks.state.${JSON.stringify(k)}`);
  return keys.map((keyPath) => ({ keyPath, value: null, mergeStrategy: 'replace' }));
}

/* What of ours a config/read answer's config still registers, for the log. */
function leftIn(config) {
  return editsFor(config).map((e) => e.keyPath);
}

/*
 * Takes the entries out of config.toml in `home` with the codex program `binary`. Resolves to { state, removed, left,
 * why }: state 'none' (config.toml names none), 'removed', 'partly' (some are left, listed in `left`), 'no codex'
 * (there is no program to write with) or 'failed'. Never rejects. `server` replaces the app-server, for the tests.
 */
async function removePlugin({ binary, home, run = withAppServer }) {
  if (!mentioned(home)) return { state: 'none', removed: [], left: [] };
  if (!binary) return { state: 'no codex', removed: [], left: [], why: 'the codex program of the Codex extension was not found' };
  try {
    return await run(binary, home, async (server) => {
      const read = async () => table(((await server.request('config/read', { includeLayers: false })) || {}).config);
      const before = await read();
      const edits = editsFor(before);
      if (!edits.length) return { state: 'none', removed: [], left: [] };
      let why = '';
      try {
        const r = await server.request('config/batchWrite', { edits, filePath: null, expectedVersion: null, reloadUserConfig: true });
        if (r && r.status === 'okOverridden') why = 'another layer of Codex\'s configuration overrides these entries';
      } catch (e) { why = (e && e.message) || String(e); }
      const left = leftIn(await read());
      const removed = edits.map((e) => e.keyPath).filter((k) => !left.includes(k));
      return { state: left.length ? 'partly' : 'removed', removed, left, ...(why ? { why } : {}) };
    });
  } catch (e) {
    return { state: 'failed', removed: [], left: [], why: (e && e.message) || String(e) };
  }
}

/*
 * Removes the link at the earlier name once LINK_MS has passed since the move, while config.toml does not register the
 * plugin under that name. Returns the path removed, or ''.
 */
function dropEarlierLink(home, now = Date.now()) {
  const link = path.join(home, 'plugins', 'data', EARLIER_DATA);
  try { if (!fs.lstatSync(link).isSymbolicLink()) return ''; } catch (_) { return ''; }
  let text = '';
  try { text = fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch (_) { /* none */ }
  if (text.includes(IDS[1])) return '';
  let at = 0;
  try { at = Number(JSON.parse(fs.readFileSync(path.join(home, 'plugins', 'data', DATA, MOVED_FILE), 'utf8')).at) || 0; } catch (_) { /* no record */ }
  if (at && now - at < LINK_MS) return '';
  try { fs.unlinkSync(link); } catch (_) { return ''; }
  return link;
}

module.exports = { PLUGIN, MARKETPLACES, IDS, LINK_MS, mentioned, editsFor, leftIn, removePlugin, dropEarlierLink };
