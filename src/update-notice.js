// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Tells a window running this extension that a later version has been installed.
 *
 * VS Code does not restart an extension that is running when another version of it is installed, and says nothing about
 * it: the window goes on running the earlier build until someone reloads it. vscode.extensions.onDidChange does not fire
 * in that window either, whether the update comes from the Extensions view (or Install from VSIX) or from the command
 * line's --install-extension, and getExtension still describes the running build. What does change is the editor's
 * list of installed extensions, extensions.json, which names the version now installed.
 *
 * The editor writes extensions.json by replacing it, and a watch stays on the file it was set on, so create() sets a new
 * watch after each replacement.
 *
 * A profile other than the default one keeps its extensions.json in its own folder, unless it uses the default profile's
 * extensions.
 */
const fs = require('fs');
const path = require('path');

const SETTLE_MS = 300;
const VERSION = /^\d+(\.\d+)*$/;

/** Whether version a is behind version b, comparing dot-separated numbers. */
function older(a, b) {
  if (!VERSION.test(String(a)) || !VERSION.test(String(b))) return false;
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x < y;
  }
  return false;
}

function installedVersion(list, id) {
  if (!Array.isArray(list)) return '';
  const want = String(id).toLowerCase();
  let best = '';
  for (const e of list) {
    const v = e && e.identifier && String(e.identifier.id || '').toLowerCase() === want ? String(e.version || '') : '';
    if (VERSION.test(v) && (!best || older(best, v))) best = v;
  }
  return best;
}

/**
 * The version to tell the window about. An uninstall leaves no entry, and the same version installed again or a
 * downgrade to `running` or earlier leaves one that is not later than `running` or was told already, so none of them is
 * told.
 */
function toTell(list, id, running, told) {
  const v = installedVersion(list, id);
  return v && older(running, v) && !told.has(v) ? v : '';
}

function listFile(extensionPath, globalStorage) {
  const m = /^(.*[\\/]profiles[\\/][^\\/]+)[\\/]globalStorage[\\/][^\\/]+[\\/]?$/.exec(String(globalStorage || ''));
  if (m) {
    const own = path.join(m[1], 'extensions.json');
    if (fs.existsSync(own)) return own;
  }
  return path.join(path.dirname(extensionPath), 'extensions.json');
}

const REARM_TRIES = 5;

/*
 * Watches `file` and calls offer(version). In the tests, `watch` and `read` stand in for fs.watch and fs.readFileSync.
 */
function create({ file, id, running, offer, log = () => {}, watch = fs.watch, read = (f) => fs.readFileSync(f, 'utf8'),
  settleMs = SETTLE_MS, later = setTimeout, cancel = clearTimeout }) {
  const told = new Set();
  let watcher = null, timer = null, closed = false, replaced = false, tries = 0;
  const check = () => {
    if (closed) return '';
    let list;
    /* Unreadable, or read halfway through a write: the next change reads it again. */
    try { list = JSON.parse(read(file)); } catch (_) { return ''; }
    const v = toTell(list, id, running, told);
    if (!v) return '';
    told.add(v);
    log(`${id} ${v} is installed; this window runs ${running}`);
    offer(v);
    return v;
  };
  const stop = () => { if (watcher) { try { watcher.close(); } catch (_) { /* gone */ } watcher = null; } };
  const settle = () => {
    timer = null;
    if (replaced) { replaced = false; tries = 0; arm(true); }
    check();
  };
  const arm = (again = false) => {
    stop();
    if (closed) return false;
    try {
      watcher = watch(file, { persistent: false }, (event) => {
        if (event === 'rename') replaced = true;
        if (timer) cancel(timer);
        timer = later(settle, settleMs);
      });
      if (watcher && typeof watcher.on === 'function') watcher.on('error', (e) => { log(`watching ${file}: ${e.message}`); stop(); });
      return true;
    } catch (e) {
      watcher = null;
      if (again && e && e.code === 'ENOENT' && tries < REARM_TRIES) { tries++; timer = later(() => { timer = null; if (arm(true)) check(); }, settleMs); return false; }
      log(`watching ${file}: ${(e && (e.code || e.message)) || e}; a later version installed while this window runs is not told`);
      return false;
    }
  };
  arm();
  check();
  return {
    check,
    watching: () => !!watcher,
    told: () => [...told],
    dispose() { closed = true; if (timer) { cancel(timer); timer = null; } stop(); },
  };
}

module.exports = { SETTLE_MS, older, installedVersion, toTell, listFile, create };
