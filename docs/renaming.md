# Codex renaming its conversation

A Codex conversation can rename itself with `set_title`, a tool from the work plan plugin, when you ask for a new title or when the work has moved on and the title no longer fits. A VS Code window running Codex Plus carries out the rename through Codex.

## When Codex renames it

The work plan plugin's `retitle` skill tells Codex to call `set_title` when you ask it to rename the conversation. The skill also calls for `set_title` when the work changes or when the work becomes clear and the title is still a placeholder or the opening words of your first message. The skill instructs Codex to keep a title you set manually unless you request a new one, and to omit progress words, dates and marks such as the envelope Codex Plus adds to a title while a reply is unread.

## What the tool refuses

`set_title` refuses a title wider than 32. A CJK character, a full-width character or an emoji counts as 2; any other character counts as 1. If you ask for a rename in that turn, only the width limit applies. Otherwise, `set_title` also refuses a title that contains a date, a percentage or a word about progress. It refuses the rename if you chose the current title or if less than a day has passed since the conversation or its supervisor last renamed it.

When `set_title` refuses a rename because you chose the current title, it tells the model to record the proposed title as a suggestion. Recording a suggestion leaves the title unchanged. The same width and wording limits apply, and `set_title` refuses a suggestion that matches the current title or a previous suggestion. The model offers the suggestion in its reply. If you agree, it calls `set_title` again as a rename you asked for.

## How the rename happens

`set_title` leaves a request in the plugin's `retitle/` data subfolder. A VS Code window with Codex Plus that shows the conversation in a tab or in Codex's sidebar checks that subfolder every half second and answers the request on its next check. Any other window with Codex Plus can answer only after the request has waited two seconds. Only one window answers. Windows in Restricted Mode skip requests. Codex Plus requires a matching `set_title` call and title in the conversation's own record (its rollout), so one conversation cannot rename another.

Codex Plus removes the envelope and other marks it adds and replaces repeated spaces with a single space. It uses Codex's app-server connection, like Rename in the session list. `set_title` usually replies to the model within about 15 seconds, and takes at most about 25 seconds; the reply gives the title Codex Plus set or explains why it did not rename the conversation. If no VS Code window is running Codex Plus, the reply says the title did not change. Request and reply files in that subfolder are removed when older than 10 minutes.

## See also

- [Tabs](tabs.md#dots-titles-and-the-tab-menu), for Rename on a tab
- [Codex conversations in the session list](session-list.md#opening-renaming-and-deleting), for Rename in the list
