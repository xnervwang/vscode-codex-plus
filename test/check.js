// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The whole suite, with no dependencies. Run it after every change:
 *
 *   node test/check.js [<part name>]
 *
 * Each file in test/parts/ is one subject and is run in file-name order. A part exports a function taking the shared
 * harness (ok, bad, note, eq, tmp, root); a part that cannot run here says so with note() rather than passing silently,
 * and the count of those is printed with the total.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
let passed = 0, failures = 0, skipped = 0;
const ok = (msg) => { passed++; console.log('  ok    ' + msg); };
const bad = (msg) => { failures++; console.log('  FAIL  ' + msg); };
const note = (msg) => { skipped++; console.log('  note  ' + msg); };
const eq = (got, want, msg, detail) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok(msg); else bad(`${msg}: got ${g}, want ${w}${detail === undefined ? '' : `\n        ${String(detail).split('\n').join('\n        ')}`}`);
};
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-plus-check-'));
let n = 0;
/** A fresh empty directory for one check, removed with the rest when the suite ends. */
const tmp = (name = 'd') => { const d = path.join(scratch, `${++n}-${name}`); fs.mkdirSync(d, { recursive: true }); return d; };
/* Nothing the suite starts reaches the user's own Codex home. */
process.env.CODEX_HOME = tmp('default-codex-home');

const only = process.argv[2] || '';
/* A part that awaits something nothing is left to settle lets Node run out of work and exit with 0 in the middle of the
   suite, which would read as a pass. */
let finished = false;
process.on('beforeExit', () => {
  if (finished) return;
  console.log('\n  FAIL  the suite stopped before its end: a part awaited something that nothing was left to settle');
  process.exit(1);
});
(async () => {
  const dir = path.join(__dirname, 'parts');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) {
    if (only && !f.includes(only)) continue;
    console.log(`\n\u2500\u2500 ${f.replace(/\.js$/, '')}`);
    try {
      await require(path.join(dir, f))({ ok, bad, note, eq, tmp, root });
    } catch (e) {
      bad(`${f} threw: ${e && e.stack || e}`);
    }
  }
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch (_) { /* left for the OS */ }
  console.log(`\n${passed} passed, ${failures} failed, ${skipped} could not run here`);
  finished = true;
  process.exit(failures ? 1 : 0);
})();
