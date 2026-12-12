# A Codex conversation with a supervisor

Your Codex conversation can have a [supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) from Claude Code, Codex or OpenCode Agent Plus. Codex Plus marks messages the supervisor sends for you with a badge and a purple bar. The work plan plugin tells Codex which supervisor leads your conversation; other supervisors may only observe it.

## What Codex is told

When a supervisor leads a Codex conversation, the plugin names that supervisor at the start of each of the conversation's turns. The plugin reads Claude Code Plus's table of supervisors once at the start of each turn. If the conversation neither supervises another conversation nor has a supervisor, the plugin adds nothing to the turn.

## A supervisor's message

A supervisor can pass your words on to Codex. Codex Plus sends them as a user message without using the message box, so any draft you have there stays as it is. If a turn is running, the message goes into that turn.

### The badge

The message starts with `Sent by the supervisor "<title>" (<key>) for the user:`. If your supervisor is a Claude Code conversation, `<key>` is its session ID. For a Codex or OpenCode Agent Plus conversation, `<key>` is `codex:<thread ID>` or `opencode-plus:<session ID>`. The model reads the whole message, including that line.

Codex Plus hides the line on the page and shows a badge just below the message time: a small compass icon, then for example `Instruction from supervisor Night desk`, with the link `Open the supervisor ↗` beside it. When the badge is in Chinese (see the setting below), it reads `主管「Night desk」的指示` and the link reads `打开主管 ↗`.

The badge shows the supervisor's title from Agent Plus for this Codex conversation or, if Agent Plus hasn't supplied one, the title on the first line of the message. The title appears in its original language.

Click the link to open the supervisor's conversation through Agent Plus in the agent it belongs to, such as Claude Code. If Agent Plus doesn't know the conversation, you'll see a notice saying so. On a page 560 px wide or narrower (including a narrow Codex sidebar), the badge shows only the compass icon and the supervisor's title, `Night desk`. The link is hidden, and you can click the badge to open the conversation.

### Colours and settings

Supervisor messages have a purple bar down the leading edge and a faint purple fill in place of the bar and blue fill on your own messages. Light themes use a deeper purple for the bar and badge. `codexPlus.userMessageColor` does not colour the text of supervisor messages. A sentence the supervisor marked as its own arrangement or finding, with `(the supervisor's arrangement)`, `(what the supervisor found)`, `（主管的安排）` or `（主管查到的）`, has a stronger purple highlight than the rest of the message.

Use `codexPlus.supervisorBadgeLanguage` to set the language of the badge and link. The default, `auto`, uses Chinese for any Chinese display language in VS Code and English otherwise; you can override it with `chinese` or `english`.

The badge and purple styling appear whenever Codex Plus is on (`codexPlus.enabled`). Neither has a separate off switch.

## Closing the conversation's tabs

A Claude Code supervisor can close a conversation it looks after. Agent Plus then asks that conversation's extension to close it. For a Codex conversation, Codex Plus closes the editor tabs in that window that show the conversation. The conversation stays in the session list, where you can open it again. Codex Plus refuses the request if the window shows the conversation only in Codex's sidebar, because only an editor tab can be closed. It also refuses if the window doesn't show the conversation.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.supervisorBadgeLanguage` | `auto` | English or Chinese for the badge, the labels on messages from other conversations, and the plan bar's words: `auto`, `chinese` or `english` |

## See also

- [Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md), in Claude Code Plus
- [A Codex conversation as supervisor](supervisor.md)
- [The plan bar](plan-bar.md)
