// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Small stand-ins for a Codex extension folder (openai.chatgpt-<version>-<platform>), with the four files earlier
 * releases of this extension patched, patched the way those releases left them: Codex's own file in a backup beside
 * it, a mark in the file, and the page script beside index.html. `earlier` uses the marks and suffixes of the earlier
 * name, Codex Extras.
 *
 * The real patches are checked against real Codex packages by the window test (test/vscode/shell.js); these only have
 * to carry the marks and pass the same checks a backup has to pass before it is put back.
 */
const fs = require('fs');
const path = require('path');

const FOLD = 'webview/assets/async/391223.0a1b2c3d4e.js';
const FILES = (version, salt = '') => ({
  'out/extension.js': `"use strict";\n/* Codex ${version}${salt} */\nmodule.exports = { activate() { return ${JSON.stringify(version)}; } };\n`,
  'webview/index.html': `<!doctype html>\n<html><head><meta charset="utf-8"></head>\n  <body>\n    <div id="root"></div>\n`
    + `<script type="module" crossorigin src="./assets/12.9f8e7d6c5b.js"></script><script type="module" crossorigin src="./assets/13.1a2b3c4d5e.js"></script>\n  </body>\n</html>\n${salt ? `<!-- ${salt} -->\n` : ''}`,
  'package.json': `${JSON.stringify({ name: 'chatgpt', publisher: 'openai', version, contributes: { menus: { 'editor/title': [
    { command: 'chatgpt.openSidebar', group: 'navigation' }] } } }, null, 2)}\n`,
  [FOLD]: `const t={id:"x",description:"Button label for expanding a truncated user message"};${salt}`
    + 'function F(e){const{text:a,collapsedLineCount:n,textTone:o,className:r}=e,s=void 0===r?d:r,l=void 0===n?20:n;return[a,l,o,s]}\n',
  'webview/assets/12.9f8e7d6c5b.js': 'export const a = 1;\n',
  'README.md': `Codex ${version}\n`,
});

const MARKS = {
  now: { host: '/* CODEX-PLUS-HOST v1-0123456789ab */', page: '<!-- CODEX-PLUS-PAGE v1-0123456789ab -->', manifest: 'CODEX-PLUS-MANIFEST v1-0123456789ab',
    fold: '/*CODEX-PLUS-FOLD v1*/', suffix: { host: '.codex-plus-host.bak', page: '.codex-plus-page.bak', manifest: '.codex-plus-manifest.bak', fold: '.codex-plus-fold.bak' },
    script: 'codex-plus-page.js', key: 'codexPlusPatch' },
  earlier: { host: '/* CODEX-EXTRAS-HOST v1-0123456789ab */', page: '<!-- CODEX-EXTRAS-PAGE v1-0123456789ab -->', manifest: 'CODEX-EXTRAS-MANIFEST v1-0123456789ab',
    fold: '/*CODEX-EXTRAS-FOLD v1*/', suffix: { host: '.codex-extras-host.bak', page: '.codex-extras-page.bak', manifest: '.codex-extras-manifest.bak', fold: '.codex-extras-fold.bak' },
    script: 'codex-extras-page.js', key: 'codexExtrasPatch' },
};

/** Writes a clean Codex folder `dir` of `version`; returns { file: bytes } of what was written. */
function make(dir, version, salt = '') {
  const files = FILES(version, salt);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return files;
}

const TARGET = { host: 'out/extension.js', page: 'webview/index.html', manifest: 'package.json', fold: FOLD };

/* The patched text of each target, as earlier releases left it. */
function patched(kind, text, m) {
  if (kind === 'host') return `${m.host}\n${text}`;
  if (kind === 'page') return text.replace('<script type="module" crossorigin src="./assets/12', `${m.page}<script type="module" src="./${m.script}"></script>\n    <script type="module" crossorigin src="./assets/12`);
  if (kind === 'manifest') return text.replace('"group": "navigation"', `"group": "navigation",\n          "when": "!codexPlus.ownsTabBarButton",\n          "${m.key}": "${m.manifest}"`);
  return `${text.replace('void 0===n?20:n', 'void 0===n?("user-message"===o&&globalThis.codexPlusFoldLines>=2?globalThis.codexPlusFoldLines:20):n')}\n${m.fold}\n`;
}

/** Patches the clean folder `dir` as earlier releases did; `kinds` picks the targets, `earlier` the earlier name. */
function patch(dir, { kinds = ['host', 'page', 'manifest', 'fold'], earlier = false } = {}) {
  const m = earlier ? MARKS.earlier : MARKS.now;
  for (const k of kinds) {
    const file = path.join(dir, TARGET[k]);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file + m.suffix[k], text);
    fs.writeFileSync(file, patched(k, text, m));
  }
  if (kinds.includes('page')) fs.writeFileSync(path.join(dir, 'webview', m.script), '(function () { /* page script */ })();\n');
}

/** Every file under `dir`, as { relative path: content }, for comparing a folder with what was written. */
function snapshot(dir) {
  const out = {};
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else out[r] = fs.readFileSync(path.join(d, e.name), 'utf8');
    }
  };
  walk(dir, '');
  return out;
}

module.exports = { FOLD, FILES, MARKS, TARGET, make, patch, patched, snapshot };
