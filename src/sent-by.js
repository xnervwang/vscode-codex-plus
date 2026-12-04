// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who sent a message into a Codex conversation, judged from its client message id and its text. Both the rollout
 * reader (src/codex-files.js rolloutState) and the host (src/patching.js, from the app-server's userMessage items)
 * use it.
 *
 *   'user'        typed in Codex's page, by the user or by a supervisor writing for the user ("Sent by the supervisor")
 *   'wakeup'      a wake-up's prompt (src/wakeup.js)
 *   'background'  a notice that a command left running detached, or a claude --bg session, has stopped
 *                 (src/detached-ends.js, src/bg-ends.js)
 *   'peer'        a supervisor's notice sent under its own name, a hand-over to a supervisor, or a message another
 *                 conversation sent through Agent Plus, by its first line (src/message-line.js)
 *   'notice'      another message with this extension's client id
 *   null          a Stop hook's prompt, which Codex records as a user message of the turn it continues
 */

/* The client message ids of what this extension sends into a conversation; a message from Codex's page carries a uuid. */
const PLUGIN_MESSAGE = /^codex-plus-/;
const WAKEUP_ID = /^codex-plus-wakeup-/;
const BACKGROUND_ID = /^codex-plus-detached-/;
/* Without one of those ids, a notice is recognised by how its text begins: with this extension's own wording, or with
   one of the prefixes Agent Plus's protocol gives what reaches a supervisor and is not the user's ("Notices and
   hand-offs" in its docs/protocol.md): a notice, also in the "Steward notice" wording of older builds, and a hand-over.
   Claude Code may have put the line it uses for a message from another session before it (PEER_WRAPPER in
   codex-plugin/agent-work-plan/hooks/plan_common.py). */
const WAKEUP_TEXT = /^\[Wake-up set in this conversation/;
const BACKGROUND_TEXT = /^Codex Plus notice, not a message from the user/;
const PEER_TEXT = /^(?:Supervisor notice from |Steward notice from |Handoff from )/;
const PEER_WRAPPER = /^\s*(?:(?:Another Claude session sent a message(?: while you were working)?|A peer session sent a message while you were working):\s*)?(?:<cross-session-message\b[^>]*>\s*)?/;
const HOOK_PROMPT = /^\s*<hook_prompt\b/;
const messageLine = require('./message-line');

function sentBy(id, text) {
  const clientId = String(id || ''), body = String(text || '');
  if (HOOK_PROMPT.test(body)) return null;
  if (WAKEUP_ID.test(clientId)) return 'wakeup';
  if (BACKGROUND_ID.test(clientId)) return 'background';
  if (PLUGIN_MESSAGE.test(clientId)) return 'notice';
  const start = body.slice(body.match(PEER_WRAPPER)[0].length);
  if (WAKEUP_TEXT.test(start)) return 'wakeup';
  if (BACKGROUND_TEXT.test(start)) return 'background';
  if (PEER_TEXT.test(start) || messageLine.isMessage(start)) return 'peer';
  return 'user';
}

/* Whether a turn counts as the user's, from `kinds`, sentBy's answers for the messages sent into it with the nulls
   left out. It does when the user sent one of them, when the end of the conversation's own background work did, or
   when nothing was sent into it, as when a goal continues or the meter compacts. */
const OWN = new Set(['user', 'background']);
const byUserOf = (kinds) => !(kinds.length > 0 && kinds.every((k) => !OWN.has(k)));

module.exports = { sentBy, byUserOf, PLUGIN_MESSAGE, HOOK_PROMPT };
