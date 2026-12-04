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
 * A message Agent Plus hands to a Codex conversation goes into its message box, unsent, when the conversation has run
 * no turn yet and so its access is not known, or when it runs with Codex's Full access, which asks for no approval and
 * runs commands outside the sandbox (heldFor). It is refused while the conversation waits for its user.
 */
const MCP_NAMESPACE = 'mcp__work_plan';
const TOOL = 'message_conversation';
const VERIFY_MS = 8000;
const VERIFY_EVERY_MS = 500;
/* Codex can record a call before it runs the tool. */
const CALL_BEFORE_MS = 5 * 60e3;
const TAIL_BYTES = 1 << 20;

function parse(text) {
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch (_) { return null; }
}

/* Whether a rollout's `lines` (newest first) hold the message_conversation call that `req` ({ to, text, at }) asks
   for. */
function callFor(lines, req) {
  for (const line of lines) {
    if (!line.includes('function_call') || !line.includes(TOOL)) continue;
    const row = parse(line);
    const p = row && row.type === 'response_item' && row.payload;
    if (!p || p.type !== 'function_call') continue;
    if (!((p.name === TOOL && p.namespace === MCP_NAMESPACE) || p.name === `${MCP_NAMESPACE}__${TOOL}`)) continue;
    const at = Date.parse(row.timestamp);
    if (!(at >= req.at - CALL_BEFORE_MS)) continue;
    const args = parse(typeof p.arguments === 'string' ? p.arguments : JSON.stringify(p.arguments || {})) || {};
    if (typeof args.to === 'string' && args.to.trim() === req.to && args.text === req.text) return true;
  }
  return false;
}

/*
 * `rolloutOf(id)` is a thread's rollout file and `tail(file, bytes)` its last lines, newest first (src/codex-files.js).
 * `trusted()` is false in Restricted Mode.
 */
function createMessageCheck({ rolloutOf, tail, trusted = () => true, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  log = () => {} }) {
  async function madeRequest(sessionId, kind, text, details) {
    const d = details && typeof details === 'object' ? details : {};
    if (!trusted() || kind !== 'send' || d.via !== 'tool' || typeof text !== 'string' || typeof d.to !== 'string' || !Number.isFinite(+d.at)) return false;
    const req = { to: d.to.trim(), text, at: +d.at };
    const until = now() + VERIFY_MS;
    for (;;) {
      let lines = [];
      try { const file = rolloutOf(String(sessionId || '')); lines = file ? tail(file, TAIL_BYTES) : []; } catch (_) { lines = []; }
      if (callFor(lines, req)) return true;
      if (now() >= until) {
        log(`messages: no ${TOOL} call to ${req.to} in ${sessionId}'s rollout matches the request`);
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

module.exports = { createMessageCheck, callFor, heldFor, TOOL, MCP_NAMESPACE, VERIFY_MS, CALL_BEFORE_MS };
