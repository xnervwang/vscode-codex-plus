// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * How Codex Plus takes part in messages between conversations (Agent Plus's docs/protocol.md, "Messages between
 * conversations"). A Codex conversation sends a message by calling the work plan server's message_conversation tool,
 * which writes the request through shared/plugin/hooks/messaging.py. Agent Plus then asks this extension, the sender's
 * source, to confirm that the conversation made the call (madeRequest). A shell command cannot write that request
 * without the user's approval, so Codex Plus accepts only a request the tool made.
 *
 * Codex Plus confirms the request only when the sender's rollout records a message_conversation call with the same
 * recipient and text, made no more than CALL_BEFORE_MS before the request. Codex writes that record on its own
 * schedule, which can be after the tool has started, so the rollout is read again for up to VERIFY_MS, inside the 10
 * seconds Agent Plus allows.
 *
 * A Codex conversation that supervises others asks Claude Code Plus for things through the work plan server's
 * supervise_relay, supervise_manage, supervise_take_lead and supervise_hand_over (Agent Plus's docs/protocol.md,
 * "Supervisor request kinds"). Claude Code Plus asks Agent Plus's confirmRequest(), which asks this source with kind
 * relay, manage, take-lead or hand-over. The request is confirmed only when the rollout records a call of that tool
 * made at or before the request and no more than CALL_BEFORE_MS before it, by the tool rather than a command, whose
 * text and other parameters, with the defaults in SUPERVISE filled in, equal the request's. `details` must carry
 * exactly the tool's parameters besides at and via, so that a field the tool does not have cannot ride along.
 *
 * A message Agent Plus hands to a Codex conversation goes into its message box, unsent, when the conversation has run
 * no turn yet and so its access is not known, or when it runs with Codex's Full access, which asks for no approval and
 * runs commands outside the sandbox (heldFor). It is refused while the conversation waits for its user.
 */
const MCP_NAMESPACE = 'mcp__work_plan';
const TOOL = 'message_conversation';
/* For each supervisor request kind: its tool, whether the tool's text parameter is the request's text, and the tool's
   other parameters with the values a call that leaves one out stands for. */
const SUPERVISE = {
  relay: { tool: 'supervise_relay', text: true, params: { to: '', action: 'send', asked: false } },
  manage: { tool: 'supervise_manage', text: false, params: { op: '', key: '', value: '' } },
  'take-lead': { tool: 'supervise_take_lead', text: false, params: { key: '', ask: false } },
  'hand-over': { tool: 'supervise_hand_over', text: true, params: { key: '' } },
};
const VERIFY_MS = 8000;
const VERIFY_EVERY_MS = 500;
/* Codex can record a call before it runs the tool. */
const CALL_BEFORE_MS = 5 * 60e3;
const TAIL_BYTES = 1 << 20;

function parse(text) {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
}

/* Whether a rollout's `lines` (newest first) hold a call of the work plan server's tool `tool` that `fits(args, at)`
   accepts, `at` being when the rollout recorded it. */
function callOf(lines, tool, fits) {
  for (const line of lines) {
    if (!line.includes('function_call') || !line.includes(tool)) continue;
    const row = parse(line);
    const p = row && row.type === 'response_item' && row.payload;
    if (!p || p.type !== 'function_call') continue;
    if (!((p.name === tool && p.namespace === MCP_NAMESPACE) || p.name === `${MCP_NAMESPACE}__${tool}`)) continue;
    const args = parse(typeof p.arguments === 'string' ? p.arguments : JSON.stringify(p.arguments || {})) || {};
    if (fits(args, Date.parse(row.timestamp))) return true;
  }
  return false;
}

/* Whether a rollout's `lines` (newest first) hold the message_conversation call that `req` ({ to, text, at }) asks
   for. */
const callFor = (lines, req) => callOf(lines, TOOL, (args, at) => at >= req.at - CALL_BEFORE_MS
  && typeof args.to === 'string' && args.to.trim() === req.to && args.text === req.text);

/* The value of parameter `name` in a call's `args`, or the value a call that leaves it out stands for; undefined when
   the call gives it as another type than `fallback`'s. */
function paramOf(args, name, fallback) {
  if (!Object.prototype.hasOwnProperty.call(args, name)) return fallback;
  if (typeof fallback === 'boolean') return args[name] === true;
  return typeof args[name] === typeof fallback ? args[name] : undefined;
}

/* `details` and `text` as a supervisor request of `kind` has them, or null when they are not its fields: exactly the
   tool's parameters besides at and via, with values of the types the tool takes, `via` 'tool' and `at` a time. */
function supervisorRequest(kind, text, d) {
  const spec = Object.prototype.hasOwnProperty.call(SUPERVISE, kind) ? SUPERVISE[kind] : null;
  if (!spec || !d || typeof d !== 'object' || d.via !== 'tool' || typeof d.at !== 'number' || !Number.isFinite(d.at) || typeof text !== 'string') return null;
  const names = Object.keys(spec.params);
  const given = Object.keys(d).filter((k) => k !== 'at' && k !== 'via');
  if (given.length !== names.length || !names.every((n) => given.includes(n))) return null;
  if (!names.every((n) => typeof d[n] === typeof spec.params[n])) return null;
  if (!spec.text && text !== '') return null;
  return { spec, text, details: d, at: d.at };
}

/* Whether `lines` hold the call that supervisor request `req` (supervisorRequest) asks for. */
const supervisorCallFor = (lines, req) => callOf(lines, req.spec.tool, (args, at) => at <= req.at && at >= req.at - CALL_BEFORE_MS
  && (!req.spec.text || args.text === req.text)
  && Object.keys(req.spec.params).every((n) => paramOf(args, n, req.spec.params[n]) === req.details[n]));

/*
 * `rolloutOf(id)` is a thread's rollout file and `tail(file, bytes)` its last lines, newest first (src/codex-files.js).
 * `trusted()` is false in Restricted Mode.
 */
function createMessageCheck({ rolloutOf, tail, trusted = () => true, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = () => {} }) {
  async function madeRequest(sessionId, kind, text, details) {
    const d = details && typeof details === 'object' ? details : {};
    if (!trusted()) return false;
    let found, what;
    if (kind === 'send') {
      if (d.via !== 'tool' || typeof text !== 'string' || typeof d.to !== 'string' || !Number.isFinite(+d.at)) return false;
      const req = { to: d.to.trim(), text, at: +d.at };
      found = (lines) => callFor(lines, req);
      what = `${TOOL} call to ${req.to}`;
    } else {
      const req = supervisorRequest(kind, text, d);
      if (!req) return false;
      found = (lines) => supervisorCallFor(lines, req);
      what = `${req.spec.tool} call`;
    }
    const until = now() + VERIFY_MS;
    for (;;) {
      let lines = [];
      try { const file = rolloutOf(String(sessionId || '')); lines = file ? tail(file, TAIL_BYTES) : []; } catch (_) { lines = []; }
      if (found(lines)) return true;
      if (now() >= until) {
        log(`messages: no ${what} in ${sessionId}'s rollout matches the request`);
        return false;
      }
      await sleep(VERIFY_EVERY_MS);
    }
  }
  return { madeRequest };
}

/* True when a message to a conversation with rollout state `st` (src/codex-files.js rolloutState) only goes into its
   message box. */
const heldFor = (st) => !st || st.fullAccess !== false;

module.exports = { createMessageCheck, callFor, supervisorRequest, supervisorCallFor, heldFor, TOOL, SUPERVISE, MCP_NAMESPACE, VERIFY_MS, CALL_BEFORE_MS };
