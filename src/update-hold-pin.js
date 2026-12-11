// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The pin that src/update-hold.js put on its target, recorded so that this extension's uninstall hook can take it off.
 *
 * VS Code skips an extension in its automatic updates when the extension is pinned (metadata.pinned in the
 * extensions.json of the folder it is installed in), when the user unchecked its Auto Update, or when automatic updates
 * are off altogether. Managing the target's updates changes only the first: a target that is not pinned when management
 * starts is installed again at its own version, which pins it, and every version installed after that is pinned too.
 * Only then is a record written. A target pinned already is never installed again for the pin, and has no record.
 *
 * The record is a file in the extensions folder, beside extensions.json. The uninstall hook runs without the VS Code API,
 * from this extension's folder in that same extensions folder, and VS Code deletes the extension's global storage after
 * the hook has run, so the record is not kept there.
 *
 * restore() takes the pin off while the installed version is still pinned and is not older than the recorded one. A newer
 * one was installed by hand through Update, which keeps the pin the version before had. An older one is a version the
 * user went back to, and its pin is theirs; so is the lack of one after the user checked Auto Update. VS Code stores an
 * unpinned extension without the pinned key, and restore() removes the key the same way.
 */
const fs = require('fs');
const path = require('path');

const fileOf = (extensionsDir, plusId) => path.join(extensionsDir, `.update-hold-${String(plusId).toLowerCase()}.json`);
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
/* Release versions only: the target's own versions are x.y.z. */
const older = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};

function read(extensionsDir, plusId) {
  try {
    const r = JSON.parse(fs.readFileSync(fileOf(extensionsDir, plusId), 'utf8'));
    return r && typeof r.target === 'string' && typeof r.version === 'string' ? r : null;
  } catch (_) {
    return null;
  }
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* Windows refuses to replace a file that another process has open, and VS Code opens extensions.json to read it. */
function replace(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (i >= 20 || !e || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) {
        try { fs.unlinkSync(tmp); } catch (_) { /* gone */ }
        throw e;
      }
      pause(100);
    }
  }
}

function remember(extensionsDir, plusId, target, version) {
  replace(fileOf(extensionsDir, plusId), JSON.stringify({ target, version, at: Date.now() }));
}

/* The recorded version follows the target to `version`; without a record there is nothing to follow. */
function moved(extensionsDir, plusId, version) {
  const r = read(extensionsDir, plusId);
  if (r && r.version !== version) remember(extensionsDir, plusId, r.target, version);
}

function forget(extensionsDir, plusId) {
  try { fs.unlinkSync(fileOf(extensionsDir, plusId)); } catch (_) { /* none */ }
}

/*
 * Returns what was done, '' when there is no record. A failure keeps the record, for the hook's second run, and is
 * returned rather than thrown.
 */
function restore({ extensionsDir, plusId, targetId }) {
  const r = read(extensionsDir, plusId);
  if (!r) return '';
  let said;
  try {
    if (!same(r.target, targetId)) return `the record is for ${r.target}, not ${targetId}`;
    const file = path.join(extensionsDir, 'extensions.json');
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    const mine = (Array.isArray(list) ? list : []).filter((e) => e && e.identifier && same(e.identifier.id, r.target));
    const pinned = mine.filter((x) => x.metadata && x.metadata.pinned === true);
    const e = pinned.find((x) => !older(x.version, r.version));
    if (!mine.length) said = `${r.target} is not installed`;
    else if (!pinned.length) said = `${r.target} ${mine.map((x) => x.version).join(', ')} is not pinned any more`;
    else if (!e) said = `${r.target} is at ${pinned.map((x) => x.version).join(', ')}, older than the ${r.version} recorded; its pin is left`;
    else {
      delete e.metadata.pinned;
      replace(file, JSON.stringify(list));
      said = `unpinned ${r.target} ${e.version}, so VS Code updates it automatically again`;
    }
  } catch (err) {
    return `${r.target} could not be unpinned: ${(err && err.message) || err}`;
  }
  forget(extensionsDir, plusId);
  return said;
}

module.exports = { fileOf, read, remember, moved, forget, restore };
