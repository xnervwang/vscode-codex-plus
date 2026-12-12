# The Agent map

The Agent map is a pill in the message box's toolbar, like Claude Code's, that appears when a conversation has sub-agents, a wake-up or a goal, or while work it started is still running.

![The Agent map with the conversation's own row, a detached command left running and a wake-up](../images/shots/agent-map.png)

## The pill

The Agent map requires the patch. It appears as a pill like Claude Code's, for example `2 agents · 1 detached · 1 terminal · 1 timer · goal`. A conversation with a wake-up (the timer), a goal or sub-agents shows the pill.

The pill also appears while any work the conversation started is still running: detached commands, background terminals, `codex exec` runs, `claude -p` workers or `claude --bg` sessions. The pill's dot is green while work runs, orange when only a wake-up is still to be sent, and grey once nothing is left to run or send. A red dot means a sub-agent is waiting for you.

## The dialog

Click the pill to open the dialog, or press Esc or click outside it to close it. At the top, "This conversation" has a card with the conversation title, the dot shown on its tab, the model and the number of tokens in its context. Below it, SUB-AGENTS, WORK LEFT RUNNING, WAKE-UPS and GOAL appear in that order, each with a count; empty sections are omitted. A wake-up's card has an orange dot, or a grey one while the wake-up is paused until a turn starts.

### Cards and the Stop button

Hover over any row to see the full command line or title; each row is a card with a dot, a one-line title and a line of details below it. A sub-agent card shows its name, an envelope for an unread reply and when it was last active; its dot uses the same four states as a Codex tab's dot, and clicking the card opens the sub-agent in a tab.

Under WORK LEFT RUNNING, detached commands, background terminals and `codex exec` runs use the command line as the title, with just the last part of the program's path; `claude -p` workers and `claude --bg` sessions use the names Claude Code gives them. The second line shows the kind of work, its PID, with the job ID before it for a `claude --bg` session, and when it started, and a green dot marks running work.

Click the Stop button below a card with a PID to end that work immediately without confirmation. For a `claude --bg` session, Stop runs `claude stop`, which keeps its conversation; anything else gets SIGTERM, together with the rest of its process group when it leads one. A background terminal whose PID Codex Plus could not find has no Stop button.

### Wake-up and goal cards

A wake-up card shows the first line of its prompt above its interval, next wake-up and end, while the goal card shows the first line of the goal above its state and the tokens it has used. Click either card to read the full prompt or goal, or use the buttons below the card: Remove for a wake-up, and Pause, Resume or Clear for the goal.

## See also

- [Wake-ups](wake-ups.md)
- [Goals](goals.md)
- [The message box's toolbar](message-box-toolbar.md)
