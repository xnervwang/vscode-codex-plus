// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * One row for each codexPlus setting that settings() in extension.js reads, in package.json's order:
 *
 *   key       the setting's name under codexPlus, as package.json declares it
 *   name      the setting's name in what settings() returns, where it differs from the key
 *   default   package.json's default
 *   switched  false for a setting the main switch (codexPlus.enabled) does not cover. While the switch is off, every
 *             other setting reads as its `off` value, or as false where the row has none
 *   page      the field of the view message (viewOf in src/patching.js) that carries the setting to Codex's pages, or
 *             true for a setting a page gets with another message (the conversationLinks row). Changing any setting
 *             with a `page` entry redraws the open pages.
 *   values    the values package.json lists for a setting, if any; a page gets the default for any other value
 *   toView    turns the value into what the page gets, where the setting is neither on/off nor one of `values`
 *
 * Not rows: the settings read where they are used, and the work plan, which the token mode decides (src/token-mode.js).
 * test/parts/40e-settings-table.js checks the rows against package.json and the view fields against those the page
 * script reads.
 */

/** A CSS colour the user typed, or '' for anything else: nothing but a colour may reach the page's stylesheet. */
function safeColor(value) {
  const v = String(value || '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(v) || /^[a-zA-Z]{3,30}$/.test(v) || /^(rgb|rgba|hsl|hsla)\([0-9.,%\s/deg]+\)$/.test(v)) return v;
  return '';
}

const FOLD_LINES = 8, FOLD_LINES_MIN = 2, FOLD_LINES_MAX = 50;
/** A line count within package.json's bounds; 0 passes through (see the foldedMessageLines row). */
function foldLines(value) {
  if (value === 0) return 0;
  const n = typeof value === 'number' ? Math.round(value) : NaN;
  return Number.isFinite(n) ? Math.min(FOLD_LINES_MAX, Math.max(FOLD_LINES_MIN, n)) : FOLD_LINES;
}

const ROWS = [
  /* The page draws none of its additions while this is off. */
  { key: 'enabled', default: true, switched: false, page: 'buttons' },
  { key: 'reopenDroppedTabs', default: true, switched: false },
  { key: 'replyImages', default: true, page: 'replyImages' },
  { key: 'chime', default: true, page: 'chime' },
  { key: 'chimeButton', default: true, page: 'chimeButton' },
  { key: 'infoButton', default: true, page: 'infoButton' },
  { key: 'turnFigures', name: 'figures', default: true, page: 'replyFigures' },
  { key: 'replyDuration', default: true, page: 'replyDuration' },
  { key: 'timestamps', default: true, page: 'timestamps' },
  { key: 'conversationNavigation', default: true, page: 'navigation' },
  { key: 'userMessageColor', default: '', off: '', page: 'userColor', toView: safeColor },
  { key: 'userMessageEdge', default: true, page: 'userEdge' },
  /* The lines at which Codex folds a user message (src/page-code.js); 0, Codex's own count, while the main switch is
     off. */
  { key: 'foldedMessageLines', default: FOLD_LINES, off: 0, page: 'foldLines', toView: foldLines },
  /* The page script passes it on to the edit src/page-send.js makes to Codex's page code. */
  { key: 'showSentMessageAtOnce', default: true, page: 'sentAtOnce' },
  /* The language of the badge on a supervisor's message; 'auto' follows VS Code's display language. */
  { key: 'supervisorBadgeLanguage', default: 'auto', switched: false, page: 'supervisorLanguage', values: ['auto', 'chinese', 'english'] },
  { key: 'lowContextOutline', default: true, page: 'lowContext' },
  { key: 'contextMeter', default: true, page: 'contextMeter' },
  /* Sent with the list of conversations a page can link to (src/convo-links.js). */
  { key: 'conversationLinks', default: true, page: true },
  { key: 'planBar', default: true },
];
const SETTINGS = Object.freeze(ROWS.map((r) => Object.freeze({ name: r.key, switched: true, ...r })));

const PAGE_SETTINGS = Object.freeze(SETTINGS.filter((r) => r.page).map((r) => r.key));
const VIEW = Object.freeze(SETTINGS.filter((r) => typeof r.page === 'string'));

/** The value of each row, under its name in settings(). `get(key, default)` reads a setting under codexPlus. */
function read(get) {
  const set = Object.fromEntries(SETTINGS.map((r) => [r.key, get(r.key, r.default)]));
  const on = set.enabled;
  return Object.fromEntries(SETTINGS.map((r) => {
    const v = set[r.key];
    return [r.name, !r.switched ? v : 'off' in r ? (on ? v : r.off) : on && v];
  }));
}

function toPage(row, value) {
  if (row.toView) return row.toView(value);
  if (row.values) return row.values.includes(value) ? value : row.default;
  return value !== false;
}

module.exports = { SETTINGS, PAGE_SETTINGS, VIEW, read, toPage, safeColor, foldLines };
