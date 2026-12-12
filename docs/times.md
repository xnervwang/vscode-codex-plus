# Times and turn figures

Codex Plus puts a timestamp in your time zone above each message and reply. Beside each reply's timestamp, you see the share of the context window used by that turn, the model and effort used, and the turn duration if Codex omits it. A row Codex Plus adds below the message box shows the current tool call and how many of the commands Codex started are still running.

![A time above each message, and above a reply its context share, model and effort](../images/shots/reply-figures.png)

## Times above messages and replies

The time appears above every message and reply block in your own time zone, including a message you send while a turn runs. It replaces Codex's time below a reply and beside your message. A time read from the conversation log includes seconds (`HH:MM:SS`); one read from the clock Codex shows on its page has only `HH:MM`. Messages from another day start with `MM/DD HH:MM:SS`, or include the year (`YYYY/MM/DD`) if it is not this year. `codexPlus.timestamps` turns the times off.

## Figures beside a reply's time

Beside each reply's time, you see that turn's share of the context window (see [The context meter](context-meter.md)), model and effort, for example `14:02:11  ctx 33% · gpt-6.1-sol high`. Codex Plus matches them by the turn ID Codex puts on the reply; `codexPlus.turnFigures` turns them off. When Codex shows no "Worked for" of its own, the time also includes the turn's duration, for example `14:02:11  9s · ctx 33% · …`. Codex draws "Worked for" only when a turn did something before its reply. `codexPlus.replyDuration` turns the added duration off.

## The row below the message box

Codex Plus adds a row below the message box. At its right end, it shows the tool call running now, such as `exec_command running for 2m55s (since 11:11:18)`, while Codex's row for that call is out of view. When Codex's row is in view, it already says this. The same place counts commands Codex started that are still running, such as a build or a `sleep` left in the background, until Codex reports that the process ended.

The controls described in [The message box's toolbar](message-box-toolbar.md) appear in this row only when the toolbar has no room for them and the message box cannot hold a line of their own.

`Codex Plus: Show Status` lists each still-running command, when it started and which conversation it belongs to. Codex Plus sees only this window's Codex. If you reload the window while a command runs, Codex Plus learns of that command only when the command ends. `codexPlus.turnFigures` turns off the tool-call display and command count too.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.timestamps` | `true` | The time above every message and reply |
| `codexPlus.turnFigures` | `true` | A turn's context share, model and effort beside its reply's time, and the row below the message box |
| `codexPlus.replyDuration` | `true` | A turn's duration beside its reply's time, when Codex shows no "Worked for" |

## See also

- [Model and effort per conversation](model-and-effort.md)
- [The context meter](context-meter.md)
- [Where the page script reads the times](../CONTRIBUTING.md#inside-a-codex-conversation), for developers
