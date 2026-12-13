# A Codex conversation with a supervisor

Your Codex conversation can have a [supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) from Claude Code, Codex or OpenCode Agent Plus. Codex Plus marks messages the supervisor sends for you with a badge and a purple bar. The [work plan plugin](work-plan.md) tells Codex which supervisor leads your conversation; other supervisors may only observe it.

## What Codex is told

When a supervisor leads a Codex conversation, the plugin names that supervisor at the start of each of the conversation's turns. The plugin reads Claude Code Plus's table of supervisors once at the start of each turn. If the conversation neither supervises another conversation nor has a supervisor, the plugin adds nothing to the turn.

## A supervisor's message

A supervisor can pass your words on to Codex. Codex Plus sends them as a user message without using the message box, so any draft you have there stays as it is. If a turn is running, the message goes into that turn.

### The badge

The message starts with `Sent by the supervisor "<title>" (<key>) for the user:`. If your supervisor is a Claude Code conversation, `<key>` is its session ID. For a Codex conversation, `<key>` is `codex:<thread ID>`. For an OpenCode Agent Plus conversation it is `opencode:<session ID>`, or `opencode-plus:<session ID>`, which OpenCode Agent Plus keeps using until every Plus extension on the machine reads the new form. The model reads the whole message, including that line.

Codex Plus hides the line on the page and shows a badge just below the message time: a small compass icon, then for example `Instruction from supervisor Night desk`, with the link `Open the supervisor ↗` beside it. When the badge is in Chinese (see the setting below), it reads `主管「Night desk」的指示` and the link reads `打开主管 ↗`.

The badge shows the supervisor's title from Agent Plus for this Codex conversation or, if Agent Plus hasn't supplied one, the title on the first line of the message. The title appears in its original language.

Click the link to open the supervisor's conversation through Agent Plus in the agent it belongs to, such as Claude Code. If Agent Plus doesn't know the conversation, you'll see a notice saying so. On a page 560 px wide or narrower (including a narrow Codex sidebar), the badge shows only the compass icon and the supervisor's title, `Night desk`. The link is hidden, and you can click the badge to open the conversation.

### Colours and settings

Supervisor messages have a purple bar down the leading edge and a faint purple fill in place of the bar and blue fill on your own messages. Light themes use a deeper purple for the bar and badge. `codexPlus.userMessageColor` does not colour the text of supervisor messages. A sentence the supervisor marked as its own arrangement or finding, with `(the supervisor's arrangement)`, `(what the supervisor found)`, `（主管的安排）` or `（主管查到的）`, has a stronger purple highlight than the rest of the message.

Use `codexPlus.supervisorBadgeLanguage` to set the language of the badge and link. The default, `auto`, uses Chinese for any Chinese display language in VS Code and English otherwise; you can override it with `chinese` or `english`.

The badge and purple styling appear whenever Codex Plus is on (`codexPlus.enabled`). Neither has a separate off switch.

## Model and effort

While a window shows a Codex conversation, Codex Plus writes a model file beside the conversation's work plan. The file records which model and effort the conversation will use for its next message. It also lists the other models the conversation can switch to, with the available efforts for each, and records the last change a supervisor made. Supervisors can see the model and effort in their list of conversations and with `supervise_peek` (see [The supervisor's tools](supervisor.md#the-supervisors-tools)).

When you ask, the supervisor leading the conversation can change them. Codex Plus updates the conversation's own settings in Codex, so the model picker shows the new model. The change applies from the conversation's next message; a turn already running keeps the model it started with.

A notice appears in the window that has the conversation open, for example: Supervisor "Night desk" changed the model of "Port the importer" to GPT-6.3-Astra, effort low, as you asked. Codex Plus also writes a line to its output channel.

If no window shows the conversation, Codex Plus keeps the choice. When a window opens the conversation, Codex Plus applies the change and displays the notice there.

Picking another model or effort yourself clears the record of the supervisor's change from the model file.

## Closing the conversation's tabs

When a Claude Code supervisor closes a Codex conversation it looks after, Agent Plus passes the request to Codex Plus. Codex Plus closes the editor tabs for the conversation in its window. The conversation stays in the session list, where you can open it again. Codex Plus can close only editor tabs, so it refuses the request if the conversation appears only in Codex's sidebar or is not open in that window.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.supervisorBadgeLanguage` | `auto` | English or Chinese for the badge, the labels on messages from other conversations, and the words of [the plan bar](plan-bar.md): `auto`, `chinese` or `english` |

## See also

- [Codex conversations](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#codex-conversations), in Claude Code Plus
- [Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md), in Claude Code Plus
- [A Codex conversation as supervisor](supervisor.md)
- [The plan bar](plan-bar.md)
