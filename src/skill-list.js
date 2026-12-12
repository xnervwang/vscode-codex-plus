// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The skill list of each Codex conversation this window shows, written for skill search (Agent Plus's agentPlus.
 * skillSearch) as <session id>.skills beside the conversation's work plan: the skills the model can load in it, and
 * whether the list Codex itself puts in front of the model names every one of them with its whole description.
 *
 * The skills come from this window's app-server (skills/list for the conversation's folder): the host skills the
 * running session loads, with the same config, plugin skill roots and extra roots, less those config disables. Skills
 * Codex serves from a remote environment or from the cloud are not in that answer and are not listed.
 *
 * Whether the list fits is read from the list Codex last gave the model, the developer message between
 * <skills_instructions> and </skills_instructions> in the conversation's rollout, one line per skill:
 * "- name: description (file: path)", or "- name: (file: path)" without one. It fits when every usable skill has a line
 * with its whole description. Before the conversation's first turn there is no such message, and the judgement
 * follows Codex's own renderer (codex-rs ext/skills/src/render.rs, 0.177) instead:
 *   - with the omit_skill_descriptions feature on, which is Codex's default, the model gets names and paths only;
 *   - otherwise the budget is skills.max_context_tokens (at most 10000), or 2% of the model's context window, in
 *     tokens of four bytes; each skill takes one line "- name: description (file: path)", a description is cut at 1024
 *     characters, and when the lines are over the budget Codex shortens the descriptions or drops skills.
 * Without a context window and without skills.max_context_tokens the budget is not known, and no file is written.
 */
const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./files');

const SUFFIX = '.skills';
const MAX_CONFIGURED_TOKENS = 10000;
const WINDOW_PERCENT = 2;
const MAX_DESCRIPTION_CHARS = 1024;
const BYTES_PER_TOKEN = 4;
/* How often a conversation shown here is checked again, and how often the shown ones are looked over. */
const RECHECK_MS = 60000;
const TICK_MS = 15000;
/* A rollout is read again from a little before where the last read ended, so a line cut at the end is read whole. */
const OVERLAP = 64 * 1024;

/* Codex's budget for the list's lines, in tokens, or null when it cannot be known. */
function budgetOf({ maxContextTokens, contextWindow }) {
  const set = +maxContextTokens;
  if (Number.isFinite(set) && set > 0) return Math.min(Math.floor(set), MAX_CONFIGURED_TOKENS);
  const w = +contextWindow;
  if (Number.isFinite(w) && w > 0) return Math.max(1, Math.floor((w * WINDOW_PERCENT) / 100));
  return null;
}

/* A description as Codex puts it in the list: cut at 1024 characters, the last three being "...". */
function capped(description) {
  const chars = [...String(description || '')];
  return chars.length > MAX_DESCRIPTION_CHARS ? `${chars.slice(0, MAX_DESCRIPTION_CHARS - 3).join('')}...` : chars.join('');
}

/* The tokens Codex counts for one skill's line with its description. */
function lineCost(name, description, file) {
  return Math.ceil(Buffer.byteLength(`- ${name}: ${description} (file: ${file})\n`, 'utf8') / BYTES_PER_TOKEN);
}

/* The skills of a skills/list entry the model can load: enabled, with a SKILL.md file. */
function usable(entry, exists = (f) => fs.existsSync(f)) {
  const skills = entry && Array.isArray(entry.skills) ? entry.skills : [];
  return skills.filter((s) => s && s.enabled !== false && typeof s.name === 'string' && s.name
    && typeof s.path === 'string' && path.isAbsolute(s.path) && /(^|[\\/])SKILL\.md$/i.test(s.path) && exists(s.path));
}

/* The features and skills tables of config/read's effective config. */
const omitsDescriptions = (config) => {
  const v = config && config.features && config.features.omit_skill_descriptions;
  return v === undefined || v === null ? true : v !== false;
};
const maxContextTokensOf = (config) => (config && config.skills ? config.skills.max_context_tokens : undefined);

/** { fits, why } for `skills` (usable ones) under `config`, or null when it cannot be judged. */
function judge(skills, config, contextWindow) {
  const n = skills.length;
  if (omitsDescriptions(config)) {
    return { fits: false, why: `Codex lists the ${n} skill(s) by name and path only, since omit_skill_descriptions is on` };
  }
  const long = skills.filter((s) => [...String(s.description || '')].length > MAX_DESCRIPTION_CHARS).length;
  if (long) return { fits: false, why: `Codex cuts ${long} of the ${n} skill description(s) at ${MAX_DESCRIPTION_CHARS} characters` };
  const budget = budgetOf({ maxContextTokens: maxContextTokensOf(config), contextWindow });
  if (budget === null) return null;
  const cost = skills.reduce((t, s) => t + lineCost(s.name, capped(s.description), s.path), 0);
  if (cost > budget) return { fits: false, why: `the ${n} skill(s) need about ${cost} tokens, over Codex's budget of ${budget}, so Codex shortens descriptions or drops skills` };
  return { fits: true, why: `the ${n} skill(s) with whole descriptions take about ${cost} of Codex's ${budget} tokens` };
}

const OPEN = '<skills_instructions>';
const CLOSE = '</skills_instructions>';
/* A line of the list: the name, the description ('' when left out) and the kind of place in brackets. */
const LINE = /^- (.+?): (.*?)\s*\((?:file|executor package|cloud package|custom resource): (.+)\)$/;

/* The texts of the developer messages in rollout lines (JSONL) that hold Codex's skill list, last one last. */
function catalogTexts(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.includes(OPEN)) continue;
    let row;
    try { row = JSON.parse(line); } catch (_) { continue; }
    const p = row && row.payload;
    if (!p || p.type !== 'message' || p.role !== 'developer' || !Array.isArray(p.content)) continue;
    for (const c of p.content) {
      const t = c && typeof c.text === 'string' ? c.text : '';
      const a = t.lastIndexOf(OPEN);
      if (a >= 0) out.push(t.slice(a + OPEN.length, t.indexOf(CLOSE, a) >= 0 ? t.indexOf(CLOSE, a) : undefined));
    }
  }
  return out;
}

/** Name -> description of each skill in one of Codex's lists, or null when `body` lists none. */
function catalogOf(body) {
  const map = new Map();
  for (const raw of String(body || '').split('\n')) {
    const m = LINE.exec(raw.trim());
    if (m) map.set(m[1], m[2].trim());
  }
  return map.size ? map : null;
}

/** { fits, why } for the usable `skills` against the list Codex gave the model. */
function judgeFromCatalog(skills, catalog) {
  const n = skills.length;
  const missing = skills.filter((s) => !catalog.has(s.name)).length;
  const bare = skills.filter((s) => catalog.has(s.name) && !catalog.get(s.name)).length;
  const cut = skills.filter((s) => catalog.has(s.name) && catalog.get(s.name) && catalog.get(s.name) !== String(s.description || '').trim()).length;
  if (missing) return { fits: false, why: `the list Codex last gave the model leaves out ${missing} of the ${n} skill(s)` };
  if (n && bare === n) return { fits: false, why: `the list Codex last gave the model names the ${n} skill(s) by name and path only` };
  if (bare || cut) return { fits: false, why: `the list Codex last gave the model shortens or leaves out ${bare + cut} of the ${n} description(s)` };
  return { fits: true, why: `the list Codex last gave the model has all ${n} skill(s) with whole descriptions` };
}

/** The file's content, as an object, for the usable skills and the judgement. */
function content(skills, verdict, now = new Date()) {
  return { format: 1, agent: 'codex', writtenAt: now.toISOString(), fits: verdict.fits, why: verdict.why,
    skills: skills.map((s) => (s.invoke && s.invoke !== s.name ? { name: s.name, path: s.path, invoke: s.invoke } : { name: s.name, path: s.path })) };
}

const fileOf = (dir, id) => path.join(dir, `${id}${SUFFIX}`);
/* Everything but writtenAt, so that a list unchanged since the last write is not written again. */
const sameAs = (file, next) => {
  try {
    const was = JSON.parse(fs.readFileSync(file, 'utf8'));
    const strip = (o) => JSON.stringify({ ...o, writtenAt: undefined });
    return strip(was) === strip(next);
  } catch (_) { return false; }
};

/**
 * Keeps the .skills file of each conversation shown in this window. `ask(method, params)` sends a request to this
 * window's app-server and resolves to { outcome, result }; `threadOf(id)` gives the conversation's record with its cwd,
 * `stateOf(id)` its state with the context window Codex last reported, `shownHere()` the conversations shown here.
 */
function createSkillLists({ dir, ask, threadOf, stateOf, shownHere, rolloutOf = () => '', log = () => {}, enabled = () => true, exists, now = () => new Date() }) {
  const checked = new Map();
  let timer = null, busy = false;
  /* Per conversation, how far its rollout has been read and the last list found in it. */
  const lastList = new Map();
  function listInRollout(id) {
    const file = rolloutOf(id);
    if (!file) return null;
    let size = 0;
    try { size = fs.statSync(file).size; } catch (_) { return null; }
    const was = lastList.get(id);
    if (was && was.file === file && was.size === size) return was.catalog;
    /* A grown rollout is read from a little before the last read's end; any other is read whole. */
    const grown = !!was && was.file === file && was.size < size;
    const from = grown ? Math.max(0, was.size - OVERLAP) : 0;
    let text = '';
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const buf = Buffer.alloc(size - from);
        fs.readSync(fd, buf, 0, buf.length, from);
        text = buf.toString('utf8');
      } finally { fs.closeSync(fd); }
    } catch (_) { return grown ? was.catalog : null; }
    let catalog = grown ? was.catalog : null;
    const texts = catalogTexts(text);
    for (let i = texts.length - 1; i >= 0; i--) {
      const c = catalogOf(texts[i]);
      if (c) { catalog = c; break; }
    }
    lastList.set(id, { file, size, catalog });
    return catalog;
  }
  async function update(id) {
    const t = threadOf(id);
    const cwd = t && t.cwd;
    if (!cwd) return null;
    const [list, cfg] = await Promise.all([ask('skills/list', { cwds: [cwd] }), ask('config/read', { cwd })]);
    if (!list || list.outcome !== 'done' || !cfg || cfg.outcome !== 'done') return null;
    const entry = ((list.result && list.result.data) || []).find((e) => e && e.cwd === cwd) || ((list.result && list.result.data) || [])[0];
    const skills = usable(entry, exists);
    const st = stateOf(id) || {};
    const given = listInRollout(id);
    const verdict = given ? judgeFromCatalog(skills, given) : judge(skills, cfg.result && cfg.result.config, st.context && st.context.window);
    if (!verdict) return null;
    const next = content(skills, verdict, now());
    const file = fileOf(dir(), id);
    if (sameAs(file, next)) return { file, written: false };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(next, null, 2) + '\n', undefined, { tag: '.cxp-skills' });
    log(`wrote the skill list of conversation ${id}: ${skills.length} skill(s), fits ${verdict.fits} (${verdict.why})`);
    return { file, written: true };
  }
  async function pass(force = false) {
    if (busy || !enabled()) return;
    busy = true;
    try {
      const at = Date.now();
      for (const id of [...new Set(shownHere().filter(Boolean))]) {
        if (!force && at - (checked.get(id) || 0) < RECHECK_MS) continue;
        checked.set(id, at);
        try { await update(id); } catch (e) { log(`the skill list of conversation ${id} was not written: ${(e && e.message) || e}`); }
      }
    } finally { busy = false; }
  }
  return {
    update, pass,
    /* Codex tells its clients when skills change on disk or in config. */
    heard(method) { if (method === 'skills/changed') { checked.clear(); pass(true).catch(() => {}); } },
    start() {
      timer = setInterval(() => { pass().catch(() => {}); }, TICK_MS);
      if (timer.unref) timer.unref();
      return { dispose: () => { clearInterval(timer); timer = null; } };
    },
  };
}

module.exports = { SUFFIX, budgetOf, capped, lineCost, usable, judge, catalogTexts, catalogOf, judgeFromCatalog, content, fileOf, createSkillLists, omitsDescriptions };
