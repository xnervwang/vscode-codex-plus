// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Codex Plus was called Codex Extras, and what a build of that name wrote into Codex's folder still carries the name:
 * its patch marks and the suffix of its backups. Each patch target lists its earlier mark beside its own, so a patch
 * written then reads as outdated, is replaced, and is still taken out by Remove the Patch. adopting() renames a backup
 * kept under the earlier suffix to the current one before a target writes or restores, the only steps that read it.
 */
const fs = require('fs');

/* The name the earlier marks and suffixes were made from. */
const EARLIER = 'codex-extras';

/* A backup under the earlier suffix moves to the current one. When both are there the earlier one is left over from a
   patch already replaced, and goes. */
function adoptBackup(file, suffix, earlierSuffix) {
  const from = file + earlierSuffix;
  try {
    if (!fs.existsSync(from)) return;
    if (fs.existsSync(file + suffix)) fs.unlinkSync(from);
    else fs.renameSync(from, file + suffix);
  } catch (_) { /* left for the next apply or restore */ }
}

/* A patch target's status, apply and restore, with the backup adopted first. `also(dir)` runs then too. */
function adopting(target, fileOf, suffix, earlierSuffix, also = () => {}) {
  const adopt = (dir) => {
    try { adoptBackup(fileOf(dir), suffix, earlierSuffix); also(dir); } catch (_) { /* the target reports what it finds */ }
  };
  return {
    status: (...args) => target.status(...args),
    apply: (dir, ...rest) => { adopt(dir); return target.apply(dir, ...rest); },
    restore: (dir, ...rest) => { adopt(dir); return target.restore(dir, ...rest); },
  };
}

module.exports = { EARLIER, adoptBackup, adopting };
