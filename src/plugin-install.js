// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Installs the companion Codex plugin (codex-plugin/agent-work-plan: the work plan's hooks, skill and MCP server) into
 * a CODEX_HOME, and removes it again.
 *
 * The plugin reaches Codex the way any plugin does: a local marketplace is registered (marketplace/add) and the plugin
 * installed from it (plugin/install), both through `codex app-server`, which writes config.toml under Codex's own lock.
 * Codex then copies the plugin into its own cache, so the marketplace only has to exist while installing; it is staged
 * in this extension's global storage, which keeps one path across the extension's updates.
 *
 * Codex runs a plugin's hooks only once the user has trusted them, by hash, and the hash changes with every change of
 * the plugin's files. Trusting is the user's act: hookStatus() says what needs review, and trustHooks() writes the same
 * keys Codex's own Settings > Hooks page writes when Trust is clicked, and is only ever called after the user said yes
 * to a dialog naming the hooks.
 *
 * Whether Codex holds the plugin as this extension carries it is a matter of its files, not of its version: the version
 * goes up only when the plugin is released, and the hooks, skill and MCP server change between releases. The staged
 * copy carries a digest of the plugin's files and the Python it was fitted to, Codex copies it into its cache with the
 * rest, and installState() compares that with the digest of the files here and the Python found now.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { withAppServer } = require('./appserver');
const hookSettings = require('./hook-settings');

const MARKETPLACE = 'codex-plus';
const PLUGIN = 'agent-work-plan';
const PLUGIN_ID = `${PLUGIN}@${MARKETPLACE}`;
/* Codex names a plugin's data directory <plugin>-<marketplace>; the hooks fall back to the same name (plan_path.py). */
const DATA_DIR = `${PLUGIN}-${MARKETPLACE}`;
const SOURCE = path.join(__dirname, '..', 'codex-plugin');
const MANIFEST = path.join('.agents', 'plugins', 'marketplace.json');

const planDir = (home) => path.join(home, 'plugins', 'data', DATA_DIR);
/* Must match CACHE_DIR in hook_runner.py. */
const PYCACHE = 'pycache';
const cacheDir = (home) => path.join(home, 'plugins', 'cache', MARKETPLACE, PLUGIN);
const pluginVersion = (source = SOURCE) => JSON.parse(fs.readFileSync(path.join(source, PLUGIN, '.codex-plugin', 'plugin.json'), 'utf8')).version;
/* In the plugin's own directory, which is what Codex copies into its cache; a dot file at that level (.mcp.json) is
   copied like the rest. */
const DIGEST_FILE = '.codex-plus-digest';

/*
 * The plugin's marketplace from when Codex Plus was called Codex Extras. Codex files a plugin, its data directory,
 * whether it loads and the trust given to its hooks under its marketplace's name, so a Codex that still holds the plugin
 * under the earlier name is taken over once, inside an install (takeOverEarlier): the data directory is moved to this
 * name and the earlier path left as a link to it, for the hooks of a conversation started before the move, which Codex
 * still hands the earlier path; then the earlier plugin, its marketplace and the trust in its hooks are removed. Codex
 * asks the user to trust the hooks again, since it keeps that trust by plugin id. The link goes LINK_MS after the move.
 */
const EARLIER_MARKETPLACE = 'codex-extras';
const EARLIER_ID = `${PLUGIN}@${EARLIER_MARKETPLACE}`;
const EARLIER_DATA_DIR = `${PLUGIN}-${EARLIER_MARKETPLACE}`;
const earlierPlanDir = (home) => path.join(home, 'plugins', 'data', EARLIER_DATA_DIR);
const earlierCacheDir = (home) => path.join(home, 'plugins', 'cache', EARLIER_MARKETPLACE, PLUGIN);
/* When the data directory was moved, written beside the plans. */
const MOVED_FILE = 'moved-from-earlier-name.json';
const LINK_MS = 7 * 24 * 3600 * 1000;

/** Whether some version of the plugin is in Codex's cache, and which. */
function installedVersions(home) {
  try { return fs.readdirSync(cacheDir(home)).filter((v) => fs.existsSync(path.join(cacheDir(home), v, '.codex-plugin'))); } catch (_) { return []; }
}

/*
 * A digest of the plugin's files as this extension carries them: every file's path and content, in path order, as
 * they are before fitting to a Python, so that the Python found on a machine does not count as a change of the plugin.
 * __pycache__ is left out, as staging leaves it out.
 */
function sourceDigest(source = SOURCE) {
  const root = path.join(source, PLUGIN);
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '__pycache__' || e.name === DIGEST_FILE) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile()) files.push(r);
    }
  };
  walk(root, '');
  const hash = crypto.createHash('sha256');
  for (const f of files.sort()) hash.update(`${f}\0`).update(fs.readFileSync(path.join(root, ...f.split('/')))).update('\0');
  return hash.digest('hex');
}

/*
 * What a staged copy was fitted to, written under the digest of the plugin's files in DIGEST_FILE. A copy fitted to no
 * Python has no hooks, MCP server or skill, and one fitted to a Python started by another name names that Python's
 * path, so the copy in Codex's cache is current only for the Python found now as well as for the plugin's files. The
 * shipped `python3` is written by name alone, as fitHooks leaves those files untouched.
 */
function fitOf(python) {
  if (!python) return 'no python';
  if (python.launcher.length === 1 && python.launcher[0] === SHIPPED) return SHIPPED;
  return `${python.launcher.join(' ')} -> ${python.executable}`;
}

function digestLines(home, version) {
  try { return fs.readFileSync(path.join(cacheDir(home), version, DIGEST_FILE), 'utf8').trim().split(/\r?\n/); } catch (_) { return []; }
}
/** The digest Codex's cached copy of `version` carries, or '' for a copy without one (staged by an older build). */
function installedDigest(home, version) { return digestLines(home, version)[0] || ''; }
/** What that copy was fitted to (fitOf), or '' for a copy staged by a build that did not write it down. */
function installedFit(home, version) { return digestLines(home, version)[1] || ''; }

/*
 * Whether Codex's cache holds the plugin as it is here. `current` is true only for the same version with the same
 * files, fitted to `python` (what findPython found now, null for none) when one is given; `why` says otherwise:
 * 'not installed', 'other version', 'no digest' (installed by a build that recorded none, so its files are unknown and
 * taken to differ), 'files differ' or 'python differs'.
 */
function installState(home, source = SOURCE, python = undefined) {
  const versions = installedVersions(home);
  if (versions.length && earlierHeld(home)) return { current: false, why: 'earlier name', versions, want: pluginVersion(source), digest: sourceDigest(source) };
  const want = pluginVersion(source);
  const digest = sourceDigest(source);
  let why = 'current';
  if (!versions.length) why = 'not installed';
  else if (!versions.includes(want)) why = 'other version';
  else {
    const have = installedDigest(home, want);
    why = !have ? 'no digest' : have !== digest ? 'files differ'
      : python !== undefined && installedFit(home, want) !== fitOf(python) ? 'python differs' : 'current';
  }
  return { current: why === 'current', why, versions, want, digest };
}

/*
 * Whether Codex is set to load the plugin, which is a thing apart from whether it is installed: 'loaded',
 * 'not loaded', or 'no entry' for a Codex that has never been told about it. Codex keeps it as `enabled` under
 * [plugins."<id>"] in config.toml, and its own settings page writes the same key.
 *
 * Read without a TOML parser, because only this one key of this one section is wanted and the shape of a section is
 * fixed: it runs from its own header to the next header, and `enabled` in it is a bare boolean. Another plugin's
 * section of the very same shape is therefore passed over rather than mistaken for this one.
 */
function pluginLoadState(home, id = PLUGIN_ID) {
  let text;
  try { text = fs.readFileSync(path.join(home, 'config.toml'), 'utf8'); } catch (_) { return 'no entry'; }
  const header = `[plugins.${JSON.stringify(id)}]`;
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => l.trim() === header);
  if (at < 0) return 'no entry';
  for (let i = at + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('[')) break;
    const m = /^enabled\s*=\s*(true|false)\b/.exec(line);
    if (m) return m[1] === 'true' ? 'loaded' : 'not loaded';
  }
  /* Codex writes `enabled` when it installs a plugin, so a section without one has been edited by hand. A plugin Codex
     knows of and has not been told to skip is one it loads. */
  return 'loaded';
}

/*
 * Tell Codex to load the plugin, or to leave it where it is and not load it. Written through the app-server's own
 * config write, which takes Codex's lock on config.toml and keeps the rest of the file as it stands - the plugin, its
 * marketplace entry, the trust the user gave its hooks, and everything of the user's own.
 *
 * This is the step between keeping the plugin and removing it: uninstall() takes the plugin, its marketplace and that
 * trust away, and getting them back means installing and trusting again.
 */
const pluginEnabledEdits = (enabled) => [{ keyPath: `plugins.${JSON.stringify(PLUGIN_ID)}.enabled`,
  value: !!enabled, mergeStrategy: 'upsert' }];

async function setPluginEnabled({ binary, home, enabled }) {
  return withAppServer(binary, home, async (server) => {
    const edits = pluginEnabledEdits(enabled);
    const r = await server.request('config/batchWrite', { edits, filePath: null, expectedVersion: null, reloadUserConfig: true });
    if (r && r.status === 'okOverridden') throw new Error('Another config layer overrides whether this plugin is loaded.');
    return { enabled: !!enabled };
  });
}

/*
 * How the plugin follows the token mode (src/token-mode.js). With `unload` (Interface features), Codex is told to skip
 * the plugin, as "Stop Loading the Work Plan Plugin" does, and a marker is left beside the plans. Any other mode that
 * finds the marker calls `load`, which loads the plugin as the install command does, and removes the marker. The marker
 * tells a plugin the mode stopped from one the user stopped by hand; the user's is left as it is. It lives in
 * CODEX_HOME because each machine has its own, and it is written first, so that a failed write to Codex leaves a marker
 * and not a plugin nothing will load. Resolves to 'unloaded', 'loaded', 'failed' (`load` resolved to false; the marker
 * stays) or 'left'.
 */
const UNLOADED_MARKER = 'unloaded-by-token-mode';
async function followTokenMode({ binary, home, unload, load }) {
  const marker = path.join(planDir(home), UNLOADED_MARKER);
  if (unload) {
    if (!installedVersions(home).length || pluginLoadState(home) === 'not loaded') return fs.existsSync(marker) ? 'unloaded' : 'left';
    fs.mkdirSync(planDir(home), { recursive: true });
    fs.writeFileSync(marker, `${new Date().toISOString()}\n`);
    await setPluginEnabled({ binary, home, enabled: false });
    return 'unloaded';
  }
  if (!fs.existsSync(marker)) return 'left';
  if (await load() === false) return 'failed';
  try { fs.unlinkSync(marker); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
  return 'loaded';
}

/*
 * Copy the marketplace to `stage`, replacing what an earlier version left there, and fit the copy to the Python found
 * on this machine. `python` is what src/python-runtime.js findPython returned, or null when there is none.
 *
 * Every window of the editor stages into the same folder and Codex copies the plugin from it, so the copy is built and
 * fitted beside it and then put in its place by two renames, as Claude Code Plus stages its plugin: the earlier copy
 * moved aside, the new one moved in. A reader finds the whole of one or the other, or, in the moment between the two
 * renames, no folder, which fails its copy rather than giving it half of one.
 */
function stageMarketplace(stage, source = SOURCE, python = SHIPPED_PYTHON) {
  const tag = `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  const next = `${stage}.${tag}.new`, aside = `${stage}.${tag}.old`;
  fs.mkdirSync(path.dirname(stage), { recursive: true });
  try {
    fs.cpSync(source, next, { recursive: true, filter: (p) => !p.includes(`${path.sep}__pycache__`) });
    fitHooks(next, python);
    fs.writeFileSync(path.join(next, PLUGIN, DIGEST_FILE), `${sourceDigest(source)}\n${fitOf(python)}\n`);
    let moved = false;
    try { fs.renameSync(stage, aside); moved = true; } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
    try { fs.renameSync(next, stage); } catch (e) {
      if (moved) { try { fs.renameSync(aside, stage); } catch (_) { /* left aside */ } }
      throw e;
    }
  } finally {
    fs.rmSync(next, { recursive: true, force: true });
    fs.rmSync(aside, { recursive: true, force: true });
  }
  return path.join(stage, MANIFEST);
}

/*
 * One install at a time per staging folder, across the windows of the editor: a second window's staging would replace
 * the folder Codex is copying from. The lock is a directory beside the folder, since mkdir is atomic, with the process
 * id of the extension host that took it. A window reloaded during an install leaves its lock behind, so a lock whose
 * holder has exited is taken over at once. A lock older than STAGE_LOCK_STALE_MS is taken over whatever id it holds,
 * as an install is bounded by the app-server's timeout and the id may since belong to another process.
 */
const STAGE_LOCK_STALE_MS = 120000;
const STAGE_LOCK_WAIT_MS = 130000;
const STAGE_LOCK_POLL_MS = 200;
const HOLDER = 'pid';
function holderGone(lock) {
  let pid = 0;
  try { pid = Number(fs.readFileSync(path.join(lock, HOLDER), 'utf8').trim()); } catch (_) { return false; }
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try { process.kill(pid, 0); return false; } catch (e) { return !!e && e.code === 'ESRCH'; }
}
async function stageLock(stage) {
  const lock = `${stage}.lock`;
  fs.mkdirSync(path.dirname(stage), { recursive: true });
  const until = Date.now() + STAGE_LOCK_WAIT_MS;
  const drop = () => { try { fs.rmSync(lock, { recursive: true, force: true }); } catch (_) { /* taken by another */ } };
  for (;;) {
    try {
      fs.mkdirSync(lock);
      try { fs.writeFileSync(path.join(lock, HOLDER), String(process.pid)); } catch (_) { /* held by age alone */ }
      return drop;
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e;
    }
    let stale = false;
    try { stale = Date.now() - fs.statSync(lock).mtimeMs > STAGE_LOCK_STALE_MS || holderGone(lock); } catch (_) { continue; }
    if (stale) { drop(); continue; }
    if (Date.now() > until) throw new Error(`another window has been installing the plugin from ${stage} for too long; try again`);
    await new Promise((r) => setTimeout(r, STAGE_LOCK_POLL_MS));
  }
}

/* What the plugin ships as: the name in its own hooks and MCP server, which needs no fitting. */
const SHIPPED = 'python3';
const SHIPPED_PYTHON = { launcher: [SHIPPED], executable: SHIPPED, version: '' };
/* A hook command as the plugin ships it; the program is replaced and the rest of the line is left exactly as it was. */
const HOOK_COMMAND = /^python3 (".+")$/;
/* A Windows path cannot contain a double quote. */
const quote = (w) => (/^[\w@%+=:,./\\-]+$/.test(w) ? w : `"${w.replace(/"/g, '')}"`);

/**
 * Rewrite a staged copy of the plugin to use one Python. Returns a description of what it did, for the log.
 *
 * With `python3` nothing is written, because that is what the plugin already says. Rewriting it to the same thing
 * would change the plugin's file hashes, which is what Codex asks the user to trust, so every install would ask again.
 *
 * With any other Python, the three places that start it are rewritten to use the one that was found.
 *
 * Codex runs a hook command as a line for the conversation's own shell: sh, bash or zsh elsewhere, PowerShell on
 * Windows, or cmd there when it finds no PowerShell. The line names the plugin's folders as `${PLUGIN_ROOT}` and
 * `${PLUGIN_DATA}`, which Codex replaces with the paths itself before any shell reads it. A bare `$PLUGIN_ROOT` reaches
 * the shell unchanged: sh, bash and zsh expand the environment variable, PowerShell drops the folder from the script's
 * path because its own variable is unset, and cmd leaves `$PLUGIN_ROOT` literal. Each path goes in as plain text
 * between the double quotes, so a folder name containing `$` or a backquote breaks the line.
 *
 * The program gets the words a person would type (`py -3`, `python`). A bare name needs no quoting and runs under
 * whichever shell Codex uses; a quoted path does not, because PowerShell needs `&` in front of one, and no single
 * spelling runs in both it and a POSIX shell. The shipped command already resolves `python3` through PATH, and keeping
 * to a bare name keeps it that way. The only launcher with no name to use is a Python downloaded by this extension,
 * which is a path and is quoted; plan_path.launcher_quoted marks that same case for the row command.
 *
 * The MCP server does get the full path, since Codex starts it as a program with its arguments rather than as a line
 * for a shell, and hooks/launcher.json gets the launcher words, which is what the model is told to type
 * (plan_path.py launcher, row_command).
 *
 * With no Python at all the copy keeps no hooks, no MCP server and no skill. Hooks that cannot start would put an
 * error in the conversation every turn, and the skill would have the model run a command that cannot start.
 */
function fitHooks(dir, python) {
  const plugin = path.join(dir, PLUGIN);
  const hooksFile = path.join(plugin, 'hooks', 'hooks.json');
  const mcpFile = path.join(plugin, '.mcp.json');
  if (!python) {
    fs.writeFileSync(hooksFile, JSON.stringify({ hooks: {} }, null, 2) + '\n');
    fs.writeFileSync(mcpFile, JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
    fs.rmSync(path.join(plugin, 'skills'), { recursive: true, force: true });
    return { state: 'stripped', hooks: 0, launcher: [] };
  }
  if (python.launcher.length === 1 && python.launcher[0] === SHIPPED) {
    return { state: 'shipped', hooks: hookKeys(dir).length, launcher: [SHIPPED] };
  }
  const program = python.launcher.map(quote).join(' ');
  const config = JSON.parse(fs.readFileSync(hooksFile, 'utf8'));
  let fitted = 0, strange = [];
  for (const groups of Object.values(config.hooks || {})) {
    for (const group of groups || []) {
      for (const hook of group.hooks || []) {
        const m = HOOK_COMMAND.exec(hook.command || '');
        if (m) { hook.command = `${program} ${m[1]}`; fitted++; } else strange.push(hook.command || '(no command)');
      }
    }
  }
  // Loudly, because the alternative is a plugin installed with some hooks still naming a Python that is not there.
  if (strange.length) throw new Error(`these hook commands are not in the form this extension knows how to fit to `
    + `another Python: ${strange.join('; ')}`);
  fs.writeFileSync(hooksFile, JSON.stringify(config, null, 2) + '\n');
  const mcp = JSON.parse(fs.readFileSync(mcpFile, 'utf8'));
  for (const server of Object.values(mcp.mcpServers || {})) {
    // The interpreter itself, so a launcher's own arguments (the -3 of `py -3`) are not for it.
    if (server && server.command === SHIPPED) server.command = python.executable;
  }
  fs.writeFileSync(mcpFile, JSON.stringify(mcp, null, 2) + '\n');
  fs.writeFileSync(path.join(plugin, 'hooks', 'launcher.json'), JSON.stringify({ row: python.launcher }) + '\n');
  return { state: 'fitted', hooks: fitted, launcher: python.launcher };
}

/*
 * What the hooks are told by this editor: written into the plugin's data directory as config.json (plan_path.py reads
 * it), with this editor's global storage directory listed as its marker (src/hook-settings.js). A plugin whose markers
 * are all gone is one whose extension was uninstalled everywhere, and its hooks then do nothing (plan_path.py
 * settings).
 */
function writeHookSettings(home, values, { marker = '' } = {}) {
  return hookSettings.writeHookSettings(planDir(home), values, { marker });
}

/*
 * The reader's time zone, for the time-zone hook (tell-time-zone.py), which cannot ask Codex's page for it. A hook that
 * reads a half-written file leaves the zone out of that turn. Returns whether it wrote.
 */
function writeClientZone(home, zone) {
  return hookSettings.writeClientZone(planDir(home), zone);
}

/* The lines of config.toml, trimmed; none when there is no file. */
function configLines(home) {
  try { return fs.readFileSync(path.join(home, 'config.toml'), 'utf8').split(/\r?\n/).map((l) => l.trim()); } catch (_) { return []; }
}

/* What kind of thing is at `p`: 'none', 'link' (a symbolic link, or on Windows a junction) or 'dir'. */
function kindAt(p) {
  let st;
  try { st = fs.lstatSync(p); } catch (e) { if (e && e.code === 'ENOENT') return 'none'; throw e; }
  return st.isSymbolicLink() ? 'link' : 'dir';
}

/** Whether Codex in `home` still holds anything of the plugin under its earlier name, the link to the plans apart. */
function earlierHeld(home) {
  const lines = configLines(home);
  return fs.existsSync(earlierCacheDir(home)) || lines.includes(`[marketplaces.${EARLIER_MARKETPLACE}]`)
    || lines.includes(`[plugins.${JSON.stringify(EARLIER_ID)}]`) || lines.some((l) => l.startsWith(`[hooks.state."${EARLIER_ID}:`))
    || kindAt(earlierPlanDir(home)) === 'dir';
}

/* Moves what is in `from` into `to`, keeping the later of two files of one name. */
function mergeInto(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) {
    const a = path.join(from, name), b = path.join(to, name);
    const st = fs.lstatSync(a);
    if (st.isDirectory()) { mergeInto(a, b); continue; }
    let keep = true;
    try { keep = st.mtimeMs > fs.statSync(b).mtimeMs; } catch (_) { /* not in `to` */ }
    if (keep) { try { fs.renameSync(a, b); } catch (_) { fs.copyFileSync(a, b); } }
  }
}

/*
 * Moves the plans and everything else in the earlier data directory to this name's, and puts a link to it at the
 * earlier path. Every file is moved before the earlier folder goes, so a failure leaves the plans in one folder or the
 * other. Resolves to 'none' when there was nothing to move, 'linked' or 'kept' (moved, but the link could not be made).
 */
function moveEarlierData(home, now = Date.now()) {
  const from = earlierPlanDir(home), to = planDir(home);
  if (kindAt(from) !== 'dir') return 'none';
  fs.mkdirSync(path.dirname(to), { recursive: true });
  let moved = false;
  if (kindAt(to) === 'none') { try { fs.renameSync(from, to); moved = true; } catch (_) { /* merged below */ } }
  if (!moved) {
    mergeInto(from, to);
    fs.rmSync(from, { recursive: true, force: true });
  }
  try { fs.writeFileSync(path.join(to, MOVED_FILE), JSON.stringify({ at: now }) + '\n'); } catch (_) { /* the link then stays */ }
  return linkEarlier(home) ? 'linked' : 'kept';
}

/* The link at the earlier path to the data directory; true when it is there. */
function linkEarlier(home) {
  const from = earlierPlanDir(home);
  if (kindAt(from) !== 'none') return kindAt(from) === 'link';
  try { fs.symlinkSync(planDir(home), from, process.platform === 'win32' ? 'junction' : 'dir'); return true; } catch (_) { return false; }
}

/*
 * The link at the earlier path goes once LINK_MS has passed since the move and Codex holds nothing of the earlier
 * plugin. Resolves to whether it was removed.
 */
function dropEarlierLink(home, now = Date.now()) {
  if (kindAt(earlierPlanDir(home)) !== 'link' || earlierHeld(home)) return false;
  let at = 0;
  try { at = Number(JSON.parse(fs.readFileSync(path.join(planDir(home), MOVED_FILE), 'utf8')).at) || 0; } catch (_) { /* no record */ }
  if (at && now - at < LINK_MS) return false;
  fs.unlinkSync(earlierPlanDir(home));
  try { fs.unlinkSync(path.join(planDir(home), MOVED_FILE)); } catch (_) { /* gone */ }
  return true;
}

/*
 * The take-over inside an install, through its app-server: the data directory first, so that removing the earlier
 * plugin finds no folder of its own to delete, then the plugin, its marketplace, its load setting and the trust in its
 * hooks. A refusal of something that is not there is no failure. Resolves to whether the earlier plugin was set not to
 * be loaded, which the install keeps.
 */
async function takeOverEarlier(server, home) {
  if (!earlierHeld(home)) return false;
  const off = pluginLoadState(home, EARLIER_ID) === 'not loaded';
  moveEarlierData(home);
  const quietly = async (method, params) => { try { await server.request(method, params); } catch (_) { /* nothing of it */ } };
  await quietly('plugin/uninstall', { pluginId: EARLIER_ID });
  await quietly('marketplace/remove', { marketplaceName: EARLIER_MARKETPLACE });
  const edits = [`plugins.${JSON.stringify(EARLIER_ID)}`, ...new Set([...hookKeys(SOURCE, EARLIER_ID), ...pastHookKeys(EARLIER_ID)].map((k) => `hooks.state.${JSON.stringify(k)}`))]
    .map((keyPath) => ({ keyPath, value: null, mergeStrategy: 'replace' }));
  await quietly('config/batchWrite', { edits, filePath: null, expectedVersion: null, reloadUserConfig: true });
  /* Codex removes the plugin's folder in its cache and leaves the marketplace's, empty. */
  try { fs.rmdirSync(path.dirname(earlierCacheDir(home))); } catch (_) { /* not empty, or not there */ }
  /* A hook of the earlier plugin may have made its folder again meanwhile. */
  if (moveEarlierData(home) === 'none') linkEarlier(home);
  return off;
}

/*
 * Install or upgrade the plugin into `home`. Resolves to { version, marketplace, python, loaded }.
 *
 * `load` says what becomes of whether Codex loads it: true has Codex load it (the install command, which is also the way
 * back from "Stop Loading"); 'keep' leaves a plugin the user set not to be loaded as it was (the install at start-up).
 * Either is written after plugin/install, in the same app-server, so the outcome does not depend on what Codex's install
 * does with the key. `loaded` is false only when it was kept off.
 */
async function install(opts) {
  const release = await stageLock(opts.stage);
  try { return await installLocked(opts); } finally { release(); }
}

async function installLocked({ binary, home, stage, source = SOURCE, python = SHIPPED_PYTHON, load = true }) {
  const manifest = stageMarketplace(stage, source, python);
  let keepOff = load === 'keep' && pluginLoadState(home) === 'not loaded';
  return withAppServer(binary, home, async (server) => {
    if (await takeOverEarlier(server, home) && load === 'keep' && pluginLoadState(home) === 'no entry') keepOff = true;
    const add = () => server.request('marketplace/add', { source: stage });
    let added;
    try {
      added = await add();
    } catch (e) {
      // Codex refuses a second source under a name it already holds, such as a staging path of an earlier build.
      if (!/already added from a different source/i.test(String((e && e.message) || ''))) throw e;
      await server.request('marketplace/remove', { marketplaceName: MARKETPLACE });
      added = await add();
    }
    if (added && added.installedRoot && path.resolve(added.installedRoot) !== path.resolve(fs.realpathSync(stage))
      && path.resolve(added.installedRoot) !== path.resolve(stage)) {
      // A marketplace of this name registered elsewhere (an older staging path): point it here.
      await server.request('marketplace/remove', { marketplaceName: MARKETPLACE });
      await server.request('marketplace/add', { source: stage });
    }
    await server.request('plugin/install', { marketplacePath: manifest, pluginName: PLUGIN });
    /* On Python 3.8 and later the bytecode goes under the data directory, in a folder named by each script's path, and
       each version of the plugin is installed at a path of its own. Dropping the pycache folder keeps the bytecode of
       earlier versions from piling up; it is written again when the scripts next run. */
    try { fs.rmSync(path.join(planDir(home), PYCACHE), { recursive: true, force: true }); } catch (_) { /* tried again on the next install */ }
    if (load === true || keepOff) {
      const r = await server.request('config/batchWrite', { edits: pluginEnabledEdits(!keepOff), filePath: null,
        expectedVersion: null, reloadUserConfig: true });
      if (r && r.status === 'okOverridden') throw new Error('Another config layer overrides whether this plugin is loaded.');
    }
    return { version: pluginVersion(source), marketplace: stage, python, loaded: !keepOff };
  });
}

/*
 * Remove the plugin and its marketplace from `home`. The plans are copied first to
 * <home>/agent-work-plan-plans-<timestamp>/, because removing a plugin may remove its data directory with it. Resolves
 * to the folder they were copied to, or '' when there were none. When they cannot be copied (the folder cannot be read
 * for any reason but not existing, or a copy fails) it throws before anything is removed, and the plans stay where they
 * are.
 */
async function uninstall({ binary, home }) {
  /* Plans still under the earlier name are moved first, so that they are among those copied. */
  try { moveEarlierData(home); } catch (_) { /* copied from where they are below, or the uninstall stops */ }
  const kept = savePlans(home);
  const said = [];
  const ask = async (server, method, params) => {
    try { await server.request(method, params); } catch (e) { said.push(`${method}: ${(e && e.message) || e}`); }
  };
  await withAppServer(binary, home, async (server) => {
    await ask(server, 'plugin/uninstall', { pluginId: PLUGIN_ID });
    await ask(server, 'marketplace/remove', { marketplaceName: MARKETPLACE });
    if (earlierHeld(home)) {
      await ask(server, 'plugin/uninstall', { pluginId: EARLIER_ID });
      await ask(server, 'marketplace/remove', { marketplaceName: EARLIER_MARKETPLACE });
    }
    // The trust the user gave the hooks is kept by Codex under each hook's key; a null removes it.
    const edits = [...new Set([...hookKeys(), ...pastHookKeys(), ...hookKeys(SOURCE, EARLIER_ID), ...pastHookKeys(EARLIER_ID)])]
      .map((key) => ({ keyPath: `hooks.state.${JSON.stringify(key)}`, value: null, mergeStrategy: 'replace' }));
    await ask(server, 'config/batchWrite', { edits, filePath: null, expectedVersion: null, reloadUserConfig: true });
  });
  if (kindAt(earlierPlanDir(home)) === 'link') { try { fs.unlinkSync(earlierPlanDir(home)); } catch (_) { /* reported below */ } }
  /* A request refused because there was nothing of its to remove is no failure, so what counts is what is left. */
  const left = leftAfterRemoval(home);
  if (left.length) {
    throw new Error(`${left.join('; ')}${said.length ? ` (Codex said: ${said.join('; ')})` : ''}`
      + `${kept ? `. The plans were copied to ${kept} first.` : ''}`);
  }
  return kept;
}

/* What a removal leaves of the plugin in `home`: its copy in Codex's cache, its marketplace's entry in config.toml, and
   the trust given to its hooks, which Codex keeps under hooks.state."<plugin id>:...". */
function leftAfterRemoval(home) {
  const left = [];
  if (installedVersions(home).length) left.push(`the plugin is still in Codex's cache (${cacheDir(home)})`);
  let lines = [];
  try { lines = fs.readFileSync(path.join(home, 'config.toml'), 'utf8').split(/\r?\n/).map((l) => l.trim()); } catch (_) { /* none */ }
  if (lines.includes(`[marketplaces.${MARKETPLACE}]`)) left.push(`config.toml still lists the ${MARKETPLACE} marketplace`);
  if (lines.some((l) => l.startsWith(`[hooks.state."${PLUGIN_ID}:`))) left.push('config.toml still holds the trust given to its hooks');
  if (earlierHeld(home)) left.push(`Codex still holds the plugin under its earlier name, ${EARLIER_MARKETPLACE}`);
  return left;
}

/* Beside the copied plans, since nothing else in the Codex home says what the folder is. */
const savedNote = (home) => `These files are work plans from the agent-work-plan plugin for Codex. Each one belongs to a
conversation and is named by its thread id.

Codex Plus copied them here before removing the plugin from Codex, which may delete the plugin's data directory with
it. Nothing reads this folder; keep it or delete it.

To use them again, install Codex Plus, then copy these files back into
${planDir(home)}
`;

/* Copies the plans out of `home` before an uninstall. '' when there are none; throws when they could not all be copied. */
function savePlans(home, stamp = new Date().toISOString().replace(/[:.]/g, '-')) {
  const dir = planDir(home);
  let names;
  try { names = fs.readdirSync(dir); } catch (e) {
    if (e && e.code === 'ENOENT') return '';
    throw new Error(`The plans in ${dir} could not be read (${(e && e.code) || e}), so the plugin was not removed and they are where they were.`);
  }
  const plans = names.filter((n) => n.endsWith('.json') && n !== 'config.json');
  if (!plans.length) return '';
  const kept = path.join(home, `agent-work-plan-plans-${stamp}`);
  try {
    fs.mkdirSync(kept, { recursive: true });
    for (const n of plans) fs.copyFileSync(path.join(dir, n), path.join(kept, n));
    fs.writeFileSync(path.join(kept, 'WHAT-THIS-IS.txt'), savedNote(home), 'utf8');
  } catch (e) {
    throw new Error(`The plans in ${dir} could not all be copied to ${kept} (${(e && e.code) || e}), so the plugin was not removed `
      + 'and they are where they were.');
  }
  return kept;
}

/* The keys Codex files the plugin's hooks under: <plugin id>:<hooks file>:<event in snake case>:<group>:<handler>. */
function hookKeys(source = SOURCE, id = PLUGIN_ID) {
  const file = path.join(source, PLUGIN, 'hooks', 'hooks.json');
  const hooks = JSON.parse(fs.readFileSync(file, 'utf8')).hooks || {};
  const snake = (e) => e.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
  const out = [];
  for (const [event, groups] of Object.entries(hooks)) {
    groups.forEach((g, gi) => (g.hooks || []).forEach((_, hi) => out.push(`${id}:hooks/hooks.json:${snake(event)}:${gi}:${hi}`)));
  }
  return out;
}

/*
 * For each event, the number of hook commands it had in earlier builds, which registered each script as a command of its
 * own. Uninstalling also removes the trust Codex keeps under those commands' keys.
 */
const PAST_HOOKS = { user_prompt_submit: 6, pre_tool_use: 1, permission_request: 1, post_tool_use: 3, stop: 3, subagent_stop: 1,
  interrupt: 1, session_start: 3 };
function pastHookKeys(id = PLUGIN_ID) {
  const out = [];
  for (const [event, n] of Object.entries(PAST_HOOKS)) for (let i = 0; i < n; i++) out.push(`${id}:hooks/hooks.json:${event}:0:${i}`);
  return out;
}

/* Our plugin's hooks as Codex lists them for `cwds`. */
async function listOurHooks(server, cwds) {
  const r = await server.request('hooks/list', { cwds });
  const out = [];
  for (const entry of (r && r.data) || []) {
    for (const h of entry.hooks || []) if (h.pluginId === PLUGIN_ID) out.push(h);
  }
  const seen = new Set();
  return out.filter((h) => (seen.has(h.key) ? false : seen.add(h.key)));
}

const NEEDS_REVIEW = new Set(['untrusted', 'modified']);

/** { total, review: [{ key, eventName, command, trustStatus, currentHash }] } for the plugin's hooks in `home`. */
async function hookStatus({ binary, home, cwds }) {
  return withAppServer(binary, home, async (server) => {
    const hooks = await listOurHooks(server, cwds);
    return { total: hooks.length, review: hooks.filter((h) => NEEDS_REVIEW.has(h.trustStatus)) };
  });
}

/*
 * Trust the plugin's hooks that need review, exactly as Codex's Settings > Hooks page does on Trust: the current hash
 * written to hooks.state."<key>".trusted_hash in the user's config.toml. Only for a caller that has the user's yes, and
 * only for what the user was shown: `shown` is that list of { key, currentHash }. When the hooks needing review are no
 * longer exactly those (the plugin was updated, another window trusted some, the Codex home changed) nothing is written
 * and the new list comes back to be shown again. Resolves to { trusted, changed, review }.
 */
async function trustHooks({ binary, home, cwds, shown }) {
  return withAppServer(binary, home, async (server) => {
    const review = (await listOurHooks(server, cwds)).filter((h) => NEEDS_REVIEW.has(h.trustStatus));
    if (!sameHooks(review, shown)) return { trusted: 0, changed: true, review };
    if (!review.length) return { trusted: 0, changed: false, review };
    const edits = review.map((h) => ({ keyPath: `hooks.state.${JSON.stringify(h.key)}.trusted_hash`, value: h.currentHash,
      mergeStrategy: 'upsert' }));
    const r = await server.request('config/batchWrite', { edits, filePath: null, expectedVersion: null, reloadUserConfig: true });
    if (r && r.status === 'okOverridden') throw new Error('Another config layer overrides these hook settings.');
    return { trusted: review.length, changed: false, review };
  });
}

/* Whether two lists of hooks name the same keys with the same hashes, in any order. */
function sameHooks(a, b) {
  const sig = (list) => (Array.isArray(list) ? list : []).map((h) => `${h && h.key}\u0000${h && h.currentHash}`).sort().join('\n');
  return Array.isArray(b) && sig(a) === sig(b);
}

module.exports = {
  MARKETPLACE, PLUGIN, PLUGIN_ID, DATA_DIR, DIGEST_FILE, SOURCE, SHIPPED, SHIPPED_PYTHON, planDir, cacheDir, installedVersions,
  pluginVersion, sourceDigest, installedDigest, installedFit, fitOf, installState, stageMarketplace, fitHooks, pluginLoadState, setPluginEnabled, pluginEnabledEdits,
  followTokenMode, UNLOADED_MARKER, EARLIER_MARKETPLACE, EARLIER_ID, earlierPlanDir, earlierCacheDir, earlierHeld, moveEarlierData,
  dropEarlierLink, takeOverEarlier, MOVED_FILE, LINK_MS,
  writeHookSettings, writeClientZone, install, uninstall, leftAfterRemoval, savePlans, hookStatus, trustHooks, sameHooks, hookKeys, pastHookKeys, PYCACHE,
};
