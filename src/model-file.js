// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The model file of each Codex conversation this window shows, for a supervisor: <session id>.model.json beside the
 * conversation's work plan (Agent Plus's interface for supervisors and models, version 1). It holds the model and
 * effort the conversation's next message uses, the models it can switch to with their efforts, and the last change a
 * supervisor made at the user's request. setModel makes such a change.
 *
 * Codex keeps a conversation's model and effort in the conversation's own settings. The app-server changes them with
 * thread/settings/update, which Codex's own model picker sends too, and then tells its clients with
 * thread/settings/updated; the page's picker follows that. The rollout records the settings each turn starts with
 * (a thread_settings_applied event, and the turn's turn_context). The models come from model/list, less the hidden ones;
 * a model's label is its displayName and its efforts are its supportedReasoningEfforts, in that order.
 *
 * A conversation no window shows is not loaded in this window's app-server, so its settings cannot be changed then. The
 * choice is kept beside its plan (PENDING) and sent once a window here shows the conversation, with the notice the
 * change would have had.
 */
const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./files');
const { baseName } = require('./context-window');

const SUFFIX = '.model.json';
const PENDING = '.model-pending.json';
const MAX = 200;
const MAX_CHOICES = 200;
const MAX_EFFORTS = 10;
const RECHECK_MS = 60000;
const TICK_MS = 15000;
const LIST_MS = 10 * 60000;
/* The tail of a rollout read for its last settings. */
const TAIL = 256 * 1024;
const CONTROL = /[\u0000-\u001f\u007f]/;
/* The notice of a change, translated through vscode.l10n: the supervisor's title, the conversation's, the model's label
   and the effort. */
const NOTICE = Object.freeze({
  effort: 'Supervisor "{0}" changed the model of "{1}" to {2}, effort {3}, as you asked.',
  model: 'Supervisor "{0}" changed the model of "{1}" to {2}, as you asked.',
});

const text = (v) => String(v === null || v === undefined ? '' : v).slice(0, MAX);

/* The model and effort recorded last in rollout lines `text`: a thread_settings_applied event or a turn_context. */
function lastSettings(raw) {
  const lines = String(raw || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!l.includes('thread_settings_applied') && !l.includes('"turn_context"')) continue;
    let r;
    try { r = JSON.parse(l); } catch (_) { continue; }
    const p = r && r.payload;
    if (!p || typeof p !== 'object') continue;
    if (r.type === 'event_msg' && p.type === 'thread_settings_applied' && p.thread_settings && typeof p.thread_settings === 'object') {
      return { model: text(p.thread_settings.model), effort: text(p.thread_settings.reasoning_effort) };
    }
    if (r.type === 'turn_context') return { model: text(p.model), effort: text(p.effort) };
  }
  return null;
}

/* The models of a model/list answer a conversation can switch to: { model, label, efforts, defaultEffort }. */
function choicesOf(result) {
  const data = result && Array.isArray(result.data) ? result.data : [];
  return data.filter((m) => m && !m.hidden && typeof m.model === 'string' && m.model).slice(0, MAX_CHOICES).map((m) => ({
    model: text(m.model), label: text(m.displayName || m.model),
    efforts: (Array.isArray(m.supportedReasoningEfforts) ? m.supportedReasoningEfforts : [])
      .map((e) => (e && typeof e === 'object' ? e.reasoningEffort : e)).filter((e) => typeof e === 'string' && e).slice(0, MAX_EFFORTS).map(text),
    defaultEffort: typeof m.defaultReasoningEffort === 'string' ? m.defaultReasoningEffort : '',
  }));
}

/* The entry of `choices` for `model`: the same name, or else the same name less a provider's prefix (Bedrock's
   "global.openai.gpt-6.1-sol" is gpt-6.1-sol). */
function choiceFor(choices, model) {
  if (!model || !Array.isArray(choices)) return null;
  return choices.find((c) => c.model === model) || choices.find((c) => baseName(c.model) === baseName(model)) || null;
}

/** The object of the model file for `now` ({ model, effort }), `choices` (or null) and `change` (or null). */
function content(now, choices, change, at) {
  const c = choiceFor(choices, now.model);
  const out = { format: 1, agent: 'codex', writtenAt: at, model: text(now.model), label: text(c ? c.label : now.model), effort: text(now.effort) };
  if (choices) out.choices = choices.map((x) => ({ model: x.model, label: x.label, efforts: x.efforts }));
  if (change) out.change = change;
  return out;
}

/* Everything but writtenAt. */
const same = (a, b) => !!a && !!b && JSON.stringify({ ...a, writtenAt: 0 }) === JSON.stringify({ ...b, writtenAt: 0 });

function readJson(file) {
  try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
}

/**
 * What setModel decides for a request to change `now` ({ model, effort }) to `want` ({ model, effort }) against
 * `choices` (or null when Codex's list could not be read): { outcome: 'refused', reason } or { outcome: 'unchanged' }
 * or { outcome: 'set', model, effort }.
 */
function decide(now, want, choices) {
  const model = typeof want.model === 'string' ? want.model.trim() : '';
  const effort = typeof want.effort === 'string' ? want.effort.trim() : '';
  if (!model && !effort) return { outcome: 'refused', reason: 'give a model, an effort, or both' };
  if ([model, effort].some((v) => v.length > MAX || CONTROL.test(v))) return { outcome: 'refused', reason: 'a model or effort longer than 200 characters, or with control characters' };
  const toModel = model || now.model;
  const c = choiceFor(choices, toModel);
  if (choices && model && !c) {
    return { outcome: 'refused', reason: `Codex has no model ${model} for this conversation; it can switch to ${choices.map((x) => x.model).join(', ')}` };
  }
  const efforts = c ? c.efforts : null;
  let toEffort = effort;
  if (!toEffort) toEffort = !efforts || !now.effort || efforts.includes(now.effort) ? now.effort : (c.defaultEffort || efforts[0] || '');
  if (effort && efforts && !efforts.includes(effort)) {
    return { outcome: 'refused', reason: `${c.label} takes the efforts ${efforts.join(', ')}, not ${effort}` };
  }
  const resolved = c ? c.model : toModel;
  if (resolved === now.model && toEffort === now.effort) return { outcome: 'unchanged' };
  return { outcome: 'set', model: resolved, effort: toEffort };
}

/**
 * Keeps the model files of the conversations this window shows and changes their models. `ask(method, params)` sends a
 * request to this window's app-server and resolves to { outcome, result, reason }; `shownHere()` gives the
 * conversations this window shows, `rolloutOf(id)` a conversation's rollout file, `titleOf(id)` its title, and
 * `notify({ supervisor, title, label, effort })` shows the notice of a change in this window.
 */
function createModelFiles({ dir, ask, shownHere, rolloutOf = () => '', titleOf = () => '', notify = () => {}, log = () => {},
  enabled = () => true, now = () => Date.now() }) {
  /* Per conversation: the settings last heard of ({ model, effort }), and the last change made here at a supervisor's
     request with the settings it set. */
  const heard = new Map();
  const changes = new Map();
  const checked = new Map();
  let list = null;
  let listAt = 0;
  let timer = null;
  let busy = false;

  const fileOf = (id, suffix = SUFFIX) => path.join(dir(), `${id}${suffix}`);

  async function choices() {
    if (list && now() - listAt < LIST_MS) return list;
    const r = await ask('model/list', {});
    if (r && r.outcome === 'done') { list = choicesOf(r.result); listAt = now(); }
    return list;
  }

  /* The settings the conversation's next message uses: those heard of, else the rollout's last ones. */
  function settingsOf(id) {
    if (heard.has(id)) return heard.get(id);
    const file = rolloutOf(id);
    if (!file) return null;
    let raw = '';
    try {
      const size = fs.statSync(file).size;
      const fd = fs.openSync(file, 'r');
      try {
        const from = Math.max(0, size - TAIL);
        const buf = Buffer.alloc(size - from);
        fs.readSync(fd, buf, 0, buf.length, from);
        raw = buf.toString('utf8');
      } finally { fs.closeSync(fd); }
    } catch (_) { return null; }
    return lastSettings(raw);
  }

  /* A change made here stays in the file until the conversation's settings are something other than what it set. */
  function changeFor(id, settings) {
    const c = changes.get(id);
    if (!c) return null;
    if (c.set.model !== settings.model || c.set.effort !== settings.effort) { changes.delete(id); return null; }
    return c.record;
  }

  async function write(id) {
    const settings = settingsOf(id);
    if (!settings) return null;
    const next = content(settings, await choices(), changeFor(id, settings), now());
    const file = fileOf(id);
    if (same(readJson(file), next)) return { file, written: false };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(next, null, 2) + '\n', undefined, { tag: '.cxp-model' });
    return { file, written: true };
  }

    /* The notice in the window that shows the conversation: { supervisor, title, label, effort }. */
  function said(id, by, set) {
    notify({ supervisor: (by && by.title) || '', title: titleOf(id) || id, label: set.label, effort: set.effort || '' });
  }

  /* Sends a kept choice for a conversation a window here now shows. */
  async function sendPending(id) {
    const pending = readJson(fileOf(id, PENDING));
    if (!pending || typeof pending.model !== 'string') return;
    const r = await ask('thread/settings/update', { threadId: id, model: pending.model || undefined, effort: pending.effort || undefined });
    if (!r || r.outcome !== 'done') { log(`model: the choice kept for conversation ${id} was not sent yet: ${(r && r.reason) || 'no answer'}`); return; }
    try { fs.unlinkSync(fileOf(id, PENDING)); } catch (_) { /* gone */ }
    const set = { model: pending.model, effort: pending.effort };
    heard.set(id, set);
    if (pending.record) changes.set(id, { set, record: pending.record });
    log(`model: conversation ${id} now uses ${pending.model}${pending.effort ? ` ${pending.effort}` : ''}, as a supervisor asked while no window showed it`);
    said(id, pending.by, { label: pending.label || pending.model, effort: pending.effort });
    await write(id);
  }

  async function update(id) {
    if (fs.existsSync(fileOf(id, PENDING))) await sendPending(id);
    return write(id);
  }

  async function pass(force = false) {
    if (busy || !enabled()) return;
    busy = true;
    try {
      const at = now();
      for (const id of [...new Set(shownHere().filter(Boolean))]) {
        if (!force && at - (checked.get(id) || 0) < RECHECK_MS) continue;
        checked.set(id, at);
        try { await update(id); } catch (e) { log(`model: the model file of conversation ${id} was not written: ${(e && e.message) || e}`); }
      }
    } finally { busy = false; }
  }

  /**
   * Changes `id`'s model and effort at a supervisor's request: Agent Plus's setModel(sessionId, { model, effort, by,
   * shown }). Resolves to { outcome, reason, model, effort, label, from }.
   */
  async function setModel(id, { model = '', effort = '', by = null, shown = false } = {}) {
    const fromSettings = settingsOf(id) || { model: '', effort: '' };
    const from = { model: fromSettings.model, effort: fromSettings.effort };
    const answer = (outcome, extra = {}) => ({ outcome, reason: '', model: from.model, effort: from.effort, label: '', from, ...extra });
    if (!enabled()) return answer('refused', { reason: 'Codex Plus keeps no model file here, as the work plan is off' });
    let cs = null;
    try { cs = await choices(); } catch (_) { cs = null; }
    const d = decide(fromSettings, { model, effort }, cs);
    const label = (m) => { const c = choiceFor(cs, m); return c ? c.label : m; };
    if (d.outcome === 'refused') return answer('refused', { reason: d.reason, label: label(from.model) });
    if (d.outcome === 'unchanged') return answer('unchanged', { label: label(from.model) });
    const record = { by: text(by && (by.key || by.sessionId)), byTitle: text(by && by.title), at: now(), from };
    const set = { model: d.model, effort: d.effort };
    const done = { model: set.model, effort: set.effort, label: label(set.model) };
    if (shown) {
      const r = await ask('thread/settings/update', { threadId: id, model: set.model || undefined, effort: set.effort || undefined });
      if (r && r.outcome === 'done') {
        heard.set(id, set);
        changes.set(id, { set, record });
        log(`model: conversation ${id} now uses ${set.model}${set.effort ? ` ${set.effort}` : ''}, as supervisor "${record.byTitle}" asked`);
        said(id, by, { label: done.label, effort: set.effort });
        try { await write(id); } catch (_) { /* written at the next pass */ }
        return answer('set', done);
      }
      if (!r || r.outcome !== 'failed') return answer('failed', { reason: (r && r.reason) || 'Codex\'s app-server did not answer' });
      log(`model: conversation ${id} could not be changed now (${r.reason}); the choice is kept for when a window shows it`);
    }
    fs.mkdirSync(dir(), { recursive: true });
    writeAtomic(fileOf(id, PENDING), JSON.stringify({ ...set, label: done.label, by, record }) + '\n', undefined, { tag: '.cxp-model' });
    heard.set(id, set);
    changes.set(id, { set, record });
    log(`model: conversation ${id} will use ${set.model}${set.effort ? ` ${set.effort}` : ''} once a window shows it, as supervisor "${record.byTitle}" asked`);
    try { await write(id); } catch (_) { /* written at the next pass */ }
    return answer('set', done);
  }

  return {
    update, pass, setModel, settingsOf,
    /* Codex tells its clients when a conversation's settings change, and when a turn ends. */
    heard(method, params) {
      const id = params && params.threadId;
      if (method === 'thread/settings/updated' && id && params.threadSettings) {
        heard.set(id, { model: text(params.threadSettings.model), effort: text(params.threadSettings.effort) });
        update(id).catch(() => {});
      } else if (method === 'turn/completed' && id) {
        update(id).catch(() => {});
      }
    },
    start() {
      timer = setInterval(() => { pass().catch(() => {}); }, TICK_MS);
      if (timer.unref) timer.unref();
      return { dispose: () => { clearInterval(timer); timer = null; } };
    },
  };
}

module.exports = { SUFFIX, PENDING, NOTICE, lastSettings, choicesOf, choiceFor, content, decide, createModelFiles };
