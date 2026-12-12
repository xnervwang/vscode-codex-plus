# Your messages

Codex Plus marks each of your messages with a light fill and a bar in the theme's focus colour along the leading edge, and sets how many lines of a long message you see before Codex folds it. A Stop hook's prompt and Codex Plus's own notices also appear on your side of the conversation; Codex Plus folds each to one dim line.

## The bar and colour of your messages

Your messages have a bar in the theme's focus colour along their leading edge. In high contrast themes, Codex's own bubble background shows through. In other themes, your messages also have a light fill in the theme's blue. `codexPlus.userMessageEdge` turns off the bar and the fill. `codexPlus.userMessageColor` sets the text colour of your messages to a CSS colour such as `#90EE90`, `lightgreen` or `rgb(144,238,144)`. An empty value, the default, keeps Codex's colour.

## Long messages

`codexPlus.foldedMessageLines` sets how many wrapped lines a message on your side of the conversation can show before Codex folds it. This applies to your own messages, [messages from a supervisor](supervised.md#a-supervisors-message), [messages a wake-up sent](wake-ups.md#the-badge-on-a-wake-ups-message) and [messages from other conversations](messages.md#how-a-message-from-another-conversation-looks).

Codex measures the lines again when the panel width changes. If the text fits within the count, Codex shows all of it and adds no button. A folded message takes up as many lines as the count; from version 26.1204.51411 of the Codex extension onward, each line shows text, and the last line is cut off with an ellipsis.

Through Codex 26.1201.41126, the last line holds only an ellipsis and the preceding lines show text, except at a count of 2, when Codex shows the first two lines of text without an ellipsis. Codex's "Show more" button sits below the text inside the bubble. It expands the message and changes to "Show less", which folds it again.

The setting accepts 2 to 50 lines and defaults to 8, as in Claude Code Plus and OpenCode Agent Plus. With Codex Plus turned off (`Codex Plus: Turn Off`, or `codexPlus.enabled` off), Codex folds at its own 20 lines. After you change the count or turn Codex Plus off, messages already on screen keep the fold they were drawn with; Codex uses the new count as it draws other messages. Reopening the tab redraws its messages with the new count.

## Hook prompts and notices

A Stop hook can prompt Codex to continue a turn. Its bubble appears on your side with "Hook feedback" underneath. Codex Plus folds it to one dim line. It drops the bubble background and skips your message bar and text colour. Folding has no separate setting. Click the line to show the whole prompt, then click it again to fold it.

Codex Plus queues a notice in your conversation when a command the conversation left running detached (with `nohup` or `setsid`) stops, or when a background Claude Code session it started (`claude --bg`) changes state as described in [Status dots and unread replies](session-list.md#status-dots-and-unread-replies). In both cases, Codex receives the notice as a user message. The notice starts with "Codex Plus notice, not a message from the user" and folds and expands like a Stop hook's prompt.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.userMessageEdge` | `true` | The bar and fill on your messages |
| `codexPlus.userMessageColor` | `""` | The text colour of your messages, as a CSS colour; empty keeps Codex's |
| `codexPlus.foldedMessageLines` | `8` | How many lines a message on your side shows before Codex folds it, 2 to 50 |

## See also

- [A Codex conversation with a supervisor](supervised.md#a-supervisors-message)
- [Messages between conversations](messages.md#how-a-message-from-another-conversation-looks)
- [Wake-ups](wake-ups.md#the-badge-on-a-wake-ups-message)
