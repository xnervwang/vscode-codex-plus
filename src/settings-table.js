// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The settings that settings() in extension.js reads out of codexPlus, one row each, in package.json's order:
 *
 *   key       the setting's name under codexPlus, as package.json declares it
 *   name      the setting's name in what settings() returns, where it differs from the key
 *   default   package.json's default
 *   switched  false for a setting the main switch (codexPlus.enabled) does not cover. While the switch is off, each of
 *             the others reads as `off`, or as the switch's own value (false) where the row has no `off`
 *   page      the field of the view message (viewOf in src/patching.js) that carries the setting to Codex's pages, or
 *             true for one a page gets with another message. Changing any of these redraws the open pages.
 *   values    the values a setting may take, where package.json lists them; any other reaches a page as the default
 *   toView    what the value is turned into for a page, for a setting that is neither on/off nor one of `values`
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

const ROWS = [
  /* The page reads it as whether to draw any of its additions at all. */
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
  /* The words of the badge on a supervisor's message; 'auto' follows VS Code's display language. */
  { key: 'supervisorBadgeLanguage', default: 'auto', switched: false, page: 'supervisorLanguage', values: ['auto', 'chinese', 'english'] },
  { key: 'lowContextOutline', default: true, page: 'lowContext' },
  { key: 'contextMeter', default: true, page: 'contextMeter' },
  /* Sent with the list of conversations a page can link to (src/convo-links.js). */
  { key: 'conversationLinks', default: true, page: true },
  { key: 'planBar', default: true },
];
const SETTINGS = Object.freeze(ROWS.map((r) => Object.freeze({ name: r.key, switched: true, ...r })));

/* The keys that redraw Codex's pages when they change. */
const PAGE_SETTINGS = Object.freeze(SETTINGS.filter((r) => r.page).map((r) => r.key));
/* The rows the view message is made of. */
const VIEW = Object.freeze(SETTINGS.filter((r) => typeof r.page === 'string'));

/** Every row's value by its name in settings(), with `get(key, default)` reading a setting under codexPlus. */
function read(get) {
  const set = Object.fromEntries(SETTINGS.map((r) => [r.key, get(r.key, r.default)]));
  const on = set.enabled;
  return Object.fromEntries(SETTINGS.map((r) => {
    const v = set[r.key];
    return [r.name, !r.switched ? v : 'off' in r ? (on ? v : r.off) : on && v];
  }));
}

/**
 * The value a view row's setting is sent to the page as. An on/off value left out counts as on, as the page takes it.
 */
function toPage(row, value) {
  if (row.toView) return row.toView(value);
  if (row.values) return row.values.includes(value) ? value : row.default;
  return value !== false;
}

module.exports = { SETTINGS, PAGE_SETTINGS, VIEW, read, toPage, safeColor };
