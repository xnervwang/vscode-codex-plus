# Wake-ups

A wake-up sends a message to an idle conversation every few minutes so unfinished work can continue without you. It works like Claude Code's periodic alarm.

![The Agent map with a wake-up's card opened to its whole prompt](../images/shots/wake-up.png)

## Setting a wake-up

The model sets one with the [work plan plugin](work-plan.md)'s tool `set_wakeup` when you ask for a wake-up or before a long stretch of work. It gives the tool a prompt of up to 4,000 characters and an interval of 1 to 1,440 minutes, with 5 minutes as the default.

A conversation can have at most one wake-up; setting it again replaces the previous one. The model removes it with `clear_wakeup` when the work is done or only your decisions are left. A wake-up is also removed seven days after it was set.

## When the prompt is sent

Every interval, once no turn of the conversation has run for 10 seconds, Codex Plus adds the prompt to the conversation's queue (`thread/queue/add`) over Codex's own connection to its app-server (`codex app-server`, the background process Codex starts for each VS Code window). The prompt goes out at once, so a wake-up never starts straight after one of your turns. Each wake-up is a message of its own and starts a whole turn, with a [first line saying the wake-up sent it](wake-ups.md#the-badge-on-a-wake-ups-message). A wake-up still waiting in the queue is not queued again.

Wake-ups go only to Codex conversations open in this window. A conversation open in no window is not woken; two windows with it open queue it once. If you stop a conversation's turn, its wake-up is paused and its queued prompt withdrawn until another turn starts. Codex Plus can send wake-ups only after the [patch](patch.md) hands over Codex's connection. Wake-ups need the work plan plugin and the patch.

## Seeing and removing a wake-up

`Codex Plus: Show Status` lists the wake-ups that are set. A conversation's Agent map (see [The Agent map](agent-map.md)) shows its own wake-up with Remove. The work plan plugin keeps the wake-up as `<conversation ID>.wakeup` in its [data folder](work-plan.md#the-work-plan-plugin), with `<conversation ID>.woke` beside it to record when it last fired and whether it is paused. Both files are deleted with the conversation.

## The badge on a wake-up's message

A [wake-up](wake-ups.md) sends its prompt as a message whose first line says the wake-up's timer sent it. On Codex's page that line is hidden and a grey badge at the top of the message reads "Scheduled wake-up", or 定时唤醒 when VS Code's display language is Chinese. Apart from the badge, the message is drawn like one of yours. Claude Code Plus shows the same badge when Claude Code's `claudeCode.newLook` setting is on.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.wakeUps` | `true` | Sends the wake-ups; used only while `agentPlus.tokenMode` is Custom |

## See also

- [The Agent map](agent-map.md)
- [Reopening tabs](tabs.md#reopening-tabs), for a tab VS Code restored in the background, which gets no wake-ups until you show it
- [What it costs in tokens](token-costs.md)
