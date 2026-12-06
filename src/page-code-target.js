// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A patch target in one file of Codex's page code, the part src/page-code.js and src/page-send.js share.
 *
 * Codex's page code is several thousand files under webview/assets, named by a number and a hash that change from one
 * build to the next, so a target finds its file by a string that no other file contains. Reading every file for it
 * takes a few seconds, so it is done once per Codex install, without holding up the extension host (prepare). It is
 * skipped when the target's backup of the original or a number in `known` already leads to the file. A page that is
 * already open keeps the code it loaded.
 *
 * spec:
 *   name       the target's name in the status and the logs
 *   tag        the word in the comment the patch appends to mark the file (CODEX-EXTRAS-FOLD v1 for src/page-code.js,
 *              whose tag is fold) and in the names of its backup and temporary files; never changed, so every
 *              release of this extension finds an older patch
 *   key        a string that appears in the edited file and in no other
 *   known      the numbers that file has had, newest first
 *   edits      what applyEdits (src/edits.js) applies to the file; the first also decides whether a backup is Codex's
 *              original
 *   what       what the file does, as the end of "the code of Codex's page that ..."
 */
const fs = require('fs');
const path = require('path');
const { applyEdits } = require('./edits');
const { patchTarget } = require('./patch-target');

const folders = (dir) => [path.join(dir, 'webview', 'assets', 'async'), path.join(dir, 'webview', 'assets')];
const namesIn = (d) => { try { return fs.readdirSync(d); } catch (_) { return []; } };

function pageCodeTarget({ name, tag, version = 1, key, known, edits, what }) {
  const ANY_MARK = `/*CODEX-EXTRAS-${tag.toUpperCase()} v`;
  const MARK = `${ANY_MARK}${version}*/`;
  const BACKUP_SUFFIX = `.codex-extras-${tag}.bak`;
  const holds = (file) => { try { return fs.readFileSync(file, 'utf8').includes(key); } catch (_) { return false; } };

  /* What prepare()'s full read found for each Codex install: the file, or '' for none or more than one. */
  const scanned = new Map();

  /* The file, found without reading every file; null when not known yet. */
  function quick(dir) {
    for (const d of folders(dir)) {
      const backup = namesIn(d).find((n) => n.endsWith(`.js${BACKUP_SUFFIX}`));
      if (backup) return path.join(d, backup.slice(0, -BACKUP_SUFFIX.length));
    }
    if (scanned.has(dir)) return scanned.get(dir);
    for (const d of folders(dir)) {
      for (const n of namesIn(d)) {
        if (n.endsWith('.js') && known.some((k) => n.startsWith(`${k}.`)) && holds(path.join(d, n))) return path.join(d, n);
      }
    }
    return null;
  }

  async function holders(dir) {
    const out = [];
    for (const d of folders(dir)) {
      let names = [];
      try { names = await fs.promises.readdir(d); } catch (_) { continue; }
      for (const n of names) {
        if (!n.endsWith('.js')) continue;
        let text = '';
        try { text = await fs.promises.readFile(path.join(d, n), 'utf8'); } catch (_) { continue; }
        if (text.includes(key)) out.push(path.join(d, n));
      }
    }
    return out;
  }

  /** Whether prepare() can answer without a full read. */
  const located = (dir) => quick(dir) !== null;

  /* The full read running for each Codex install; a second pass that needs the file waits for it. */
  const reading = new Map();
  /** Finds the file, with a full read of the page code when quick() cannot. */
  function prepare(dir) {
    const q = quick(dir);
    if (q !== null) return Promise.resolve(q);
    if (!reading.has(dir)) {
      reading.set(dir, holders(dir).then((all) => {
        /* With two files holding the key, patching one would leave the other as Codex wrote it. */
        const file = all.length === 1 ? all[0] : '';
        scanned.set(dir, file);
        return file;
      }).finally(() => reading.delete(dir)));
    }
    return reading.get(dir);
  }

  const fileOf = (dir) => quick(dir) || path.join(folders(dir)[0], `the file that ${what}`);

  /** Pure transform of the file. */
  function patchSource(text) {
    if (!text.includes(key)) return { error: `this file does not hold the code that ${what}` };
    const r = applyEdits(text, edits, 'Codex');
    if (r.error) return { error: r.error };
    /* The file is a module, which vm cannot parse; the unit checks of each target run node --check on the result. */
    return { out: `${r.out}\n${MARK}\n`, chosen: r.chosen };
  }

  function usableBackup(text) {
    return text.includes(key) && !text.includes(ANY_MARK) && new RegExp(edits[0].re.source).test(text);
  }

  const target = patchTarget({
    file: fileOf, mark: MARK, anyMark: ANY_MARK, backupSuffix: BACKUP_SUFFIX, tmpTag: `.codex-extras-${tag}`,
    transform: patchSource, usableBackup,
    say: {
      missing: () => `the code of Codex's page that ${what} was not found`,
      noBackup: 'an older patch of the page code is present but its backup is missing; reinstall Codex',
      markedBackup: 'an older patch of the page code is present and its backup carries one too; reinstall Codex',
      badBackup: 'the backup of the page code is not Codex\'s; not restored, reinstall Codex',
    },
  });

  return {
    id: 'openai.chatgpt', name, standsAlone: true, VERSION: version, MARK, ANY_MARK, BACKUP_SUFFIX, KEY: key, KNOWN: known, EDITS: edits,
    patchSource, usableBackup, located, prepare, holders, status: target.status, apply: target.apply, restore: target.restore, targetFile: fileOf,
  };
}

module.exports = { pageCodeTarget };
