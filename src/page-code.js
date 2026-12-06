// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch target in Codex's page code for the line count at which a user message folds behind Show more, 20 in
 * Codex. The patch has the page read the count from globalThis.codexExtrasFoldLines, which this extension's page script
 * sets from codexPlus.foldedMessageLines, and keeps Codex's own count while the global is unset or below 2, as without
 * the page script. Only the default for messages Codex draws with textTone "user-message" changes; a count Codex
 * passes is left alone. How the file is found among Codex's page code is in src/page-code-target.js.
 */
const { pageCodeTarget } = require('./page-code-target');

/* The description Codex gives its Show more label. It appears only in the file with the fold, since Codex's
   translations name the label by its id. */
const KEY = 'Button label for expanding a truncated user message';
/* The numbers that file has had, newest first, and the Codex builds they came from: 26.1201.41126 */
const KNOWN = ['754838'];
const GLOBAL = 'globalThis.codexExtrasFoldLines';

const EDITS = [{
  name: 'user messages fold at the page\'s line count',
  /* The props of Codex's collapsible text, `collapsedLineCount` defaulting to 20 a few declarations after them; the
     tone is in the same props. */
  re: /(\{[^{}]*\bcollapsedLineCount:([\w$]+)[^{}]*\btextTone:([\w$]+)[^{}]*\}=[\w$]+(?:,[\w$]+=void 0===[\w$]+\?[\w$]+:[\w$]+)*,[\w$]+=void 0===\2\?)(\d+)(:\2)/g,
  to: (m, head, count, tone, lines, tail) => `${head}("user-message"===${tone}&&${GLOBAL}>=2?${GLOBAL}:${lines})${tail}`,
}];

module.exports = pageCodeTarget({ name: 'Codex page code', tag: 'fold', key: KEY, known: KNOWN, edits: EDITS, what: 'folds user messages' });
