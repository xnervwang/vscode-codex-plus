// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The patch target in Codex's page code that lets the page show a message the moment it is sent.
 *
 * In VS Code, Codex's page draws a sent message only when the extension host pushes the turn back, after several round
 * trips between the page and the host; over a remote connection each one costs the connection's round trip. The page
 * already has a way to draw the message itself first, as a pending row that gives way to the real turn once it arrives,
 * and to put the text back in the message box if the send fails. It takes it only in Codex's desktop app, and only when
 * the follow-up action is not "queue", the default. While globalThis.codexExtrasSentAtOnce is true, which this
 * extension's page script sets from codexPlus.showSentMessageAtOnce, the edit lifts the first condition, and narrows
 * the second to editing a queued message: a send while a reply is running already gets no pending row. With the
 * global unset the condition is Codex's own. How the file is found among Codex's page code is in
 * src/page-code-target.js.
 *
 * On that path Codex also empties the message box at once and keeps the prompt to put back if the send fails. In VS Code
 * the sent text then stays as the conversation's saved draft and comes back into the box, so while the global is true
 * the second edit skips that early clear, and the box is emptied and its draft dropped when the extension host takes the
 * message, as on Codex's own path in VS Code.
 */
const { pageCodeTarget } = require('./page-code-target');

/* A field of the composer's submit options that only the file with the submit holds. */
const KEY = 'presentationSuggestionDraftOverride';
/* The numbers that file has had, newest first, and the Codex builds they came from: 26.1201.41126 */
const KNOWN = ['37269'];
const GLOBAL = 'globalThis.codexExtrasSentAtOnce';

const EDITS = [{
  name: 'a sent message shows before the extension host answers',
  /* The follow-up action set from the queued message being edited or the chosen action, then, further on in the same
     submit, the condition of the pending row: desktop app only, a local target, a conversation and a message id, and
     not the queue action. */
  re: /(null!=([\w$]+)\|\|"queue"===[\w$]+\?([\w$]+)="queue":[\s\S]{0,4000}?[;,])([\w$]+)=!([\w$]+)\|\|("local"!==[\w$]+\.type\|\|null==[\w$]+\|\|null==[\w$]+\|\|)"queue"===\3\|\|/g,
  to: (m, head, editing, action, pending, desktop, middle) =>
    `${head}${pending}=!(${desktop}||${GLOBAL}===!0)||${middle}(${GLOBAL}===!0?null!=${editing}:"queue"===${action})||`,
}, {
  name: 'the message box is emptied when the extension host takes the message',
  /* The pending row's condition as the first edit leaves it, then, further on in the same submit, the early clear that
     runs once there is a pending row: keep the prompt without dropping its saved draft, empty the box. */
  re: /([\w$]+)(=!\([\w$]+\|\|globalThis\.codexExtrasSentAtOnce===!0\)\|\|[\s\S]{0,2000}?null!=\1&&)(?=\([\w$]+=[\w$]+\(\{clearSavedDraft:!1\}\),[\w$]+\(\),[\w$]+=!0,)/g,
  to: (m, pending, rest) => `${pending}${rest}${GLOBAL}!==!0&&`,
}];

module.exports = pageCodeTarget({ name: 'Codex page code (sending)', tag: 'send', version: 2, key: KEY, known: KNOWN, edits: EDITS,
  what: 'sends a message from the message box' });
