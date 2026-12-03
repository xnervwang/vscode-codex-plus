// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * Who sent a message that went into a Codex conversation, told from its client message id and its text. The rollout
 * reader (src/codex-files.js rolloutState) and the host (src/patching.js, from the app-server's userMessage items) ask
 * the same question, so they answer it the same way.
 *
 *   'user'        typed in Codex's page, by the user or by a supervisor writing for the user ("Sent by the supervisor")
 *   'wakeup'      a wake-up's prompt (src/wakeup.js)
 *   'background'  a notice that a command left running detached, or a claude --bg session, has stopped
 *                 (src/detached-ends.js, src/bg-ends.js)
 *   'peer'        a supervisor's notice sent under its own name
 *   'notice'      another message with this extension's client id
 *   null          a Stop hook's prompt, which Codex records as a user message of the turn it continues
 */

/* The client message ids of what this extension sends into a conversation; a message from Codex's page carries a uuid. */
const PLUGIN_MESSAGE = /^codex-plus-/;
const WAKEUP_ID = /^codex-plus-wakeup-/;
const BACKGROUND_ID = /^codex-plus-detached-/;
/* A notice without one of those ids is told by how it begins: with this extension's own wording, or with one of the
   prefixes Agent Plus gives a supervisor's own notices (STEWARD_NOTICES in codex-plugin/agent-work-plan/hooks/
   plan_common.py), after the line Claude Code puts before a message from another session (PEER_WRAPPER there). */
const WAKEUP_TEXT = /^\[Wake-up set in this conversation/;
const BACKGROUND_TEXT = /^Codex Plus notice, not a message from the user/;
const PEER_TEXT = /^(?:Supervisor notice from |Steward notice from )/;
const PEER_WRAPPER = /^\s*(?:(?:Another Claude session sent a message(?: while you were working)?|A peer session sent a message while you were working):\s*)?(?:<cross-session-message\b[^>]*>\s*)?/;
const HOOK_PROMPT = /^\s*<hook_prompt\b/;

function sentBy(id, text) {
  const clientId = String(id || ''), body = String(text || '');
  if (HOOK_PROMPT.test(body)) return null;
  if (WAKEUP_ID.test(clientId)) return 'wakeup';
  if (BACKGROUND_ID.test(clientId)) return 'background';
  if (PLUGIN_MESSAGE.test(clientId)) return 'notice';
  const start = body.slice(body.match(PEER_WRAPPER)[0].length);
  if (WAKEUP_TEXT.test(start)) return 'wakeup';
  if (BACKGROUND_TEXT.test(start)) return 'background';
  if (PEER_TEXT.test(start)) return 'peer';
  return 'user';
}

/* Whether a turn that had the messages of `kinds` (sentBy's answers, nulls left out) sent into it counts as the user's,
   as Agent Plus's protocol has lastTurnByUser: it does unless it had at least one and none was the user's or the result
   of the conversation's own background work. A turn with no message, such as one a goal continues or the meter's
   compaction, counts as the user's. */
const OWN = new Set(['user', 'background']);
const byUserOf = (kinds) => !(kinds.length > 0 && kinds.every((k) => !OWN.has(k)));

module.exports = { sentBy, byUserOf, PLUGIN_MESSAGE, HOOK_PROMPT };
