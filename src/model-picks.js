// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * A model picked in Codex's message box stays in the conversation it was picked in. Codex keeps the pick in the
 * conversation's own settings (thread/settings/update, recorded in its rollout), and also writes it to config.toml as
 * the model and effort every new conversation starts with: one config/batchWrite holding exactly the two keys, under
 * the active profile when there is one. Codex's host sends that write (src/host.js "model picks"); a build whose page
 * sends it goes through the page's requests instead. This empties the write's edits, so the app-server writes nothing
 * and answers as it does for any write that changes nothing. Every other write to config.toml goes through as Codex
 * sent it.
 */
const KEYS = ['model', 'model_reasoning_effort'];

/* The prefix both keys share ('' or 'profiles.<name>.'), or null when `edits` is not Codex's write of the default. */
function defaultsPrefix(edits) {
  if (!Array.isArray(edits) || edits.length !== KEYS.length) return null;
  let prefix = null;
  const seen = new Set();
  for (const e of edits) {
    if (!e || typeof e.keyPath !== 'string' || e.mergeStrategy !== 'upsert') return null;
    const m = /^(profiles\.[^.]+\.)?([a-z_]+)$/.exec(e.keyPath);
    if (!m || !KEYS.includes(m[2]) || seen.has(m[2])) return null;
    const p = m[1] || '';
    if (prefix !== null && p !== prefix) return null;
    prefix = p;
    seen.add(m[2]);
  }
  return prefix;
}

/** Whether `request` is Codex writing a picked model and effort to config.toml as the default. */
function writesDefault(request) {
  const params = request && request.method === 'config/batchWrite' && request.params;
  return !!params && (params.filePath === null || params.filePath === undefined) && defaultsPrefix(params.edits) !== null;
}

/**
 * Empties the edits of Codex's write of a picked model to config.toml. Returns what it held, as
 * { model, effort, profile }, or null for any other request, which is left as it was.
 */
function keepInConversation(request) {
  if (!writesDefault(request)) return null;
  const edits = request.params.edits;
  const prefix = defaultsPrefix(edits);
  const value = (k) => { const e = edits.find((x) => x.keyPath === `${prefix}${k}`); return e ? e.value : null; };
  const held = { model: value('model'), effort: value('model_reasoning_effort'), profile: prefix ? prefix.slice(9, -1) : null };
  request.params.edits = [];
  return held;
}

module.exports = { KEYS, writesDefault, keepInConversation };
