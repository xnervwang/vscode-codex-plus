// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
const fs = require('fs');

/*
 * Puts a patched file's original back by moving its backup over it in one step, so no process can find a clean file
 * beside its backup. Of two restores at once, the one whose move finds no backup has nothing left to do.
 */
function moveBack(backup, file) {
  try { fs.renameSync(backup, file); } catch (e) {
    if (e && e.code === 'ENOENT') return { changed: false, message: 'nothing to restore' };
    throw e;
  }
  return { changed: true, message: 'restored' };
}

module.exports = { moveBack };
