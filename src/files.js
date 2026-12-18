// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const fs = require('fs');

/* Windows refuses to rename over a file while another process has it open, as Codex's page has its files for a moment
   while it loads them; a refused rename is tried again for about a second and a half. */
const BUSY = new Set(['EPERM', 'EACCES', 'EBUSY']);
const WAITS_MS = [20, 50, 100, 200, 400, 700];
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/*
 * Puts a patched file's original back by moving its backup over it in one step, so no process can find a clean file
 * beside its backup. Of two restores at once, the one whose move finds no backup has nothing left to do.
 */
function moveBack(backup, file, { platform = process.platform, rename = fs.renameSync } = {}) {
  for (let i = 0; ; i++) {
    try {
      rename(backup, file);
      return { changed: true, message: 'restored' };
    } catch (e) {
      if (e && e.code === 'ENOENT') return { changed: false, message: 'nothing to restore' };
      if (platform !== 'win32' || !e || !BUSY.has(e.code) || i >= WAITS_MS.length) throw e;
      pause(WAITS_MS[i]);
    }
  }
}

module.exports = { moveBack };
