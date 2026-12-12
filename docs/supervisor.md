# A Codex conversation as supervisor

In Claude Code Plus's [Supervisor panel](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md), you can choose a Codex conversation as supervisor for conversations in Claude Code, Codex and OpenCode Agent Plus. At the start of each of its turns, the [work plan plugin](work-plan.md) gives the Codex supervisor a list of the conversations it looks after. The supervisor's tools to read those conversations and pass your words on are available throughout the turn. Claude Code Plus must be on the machine where Codex runs.

## Making a Codex conversation a supervisor

Codex Plus offers conversations to Agent Plus as supervisors when the window is outside Restricted Mode, the work plan is on and Codex loads the work plan plugin. A Codex conversation that supervises has a crown after its title on its tab and in Agent Plus's Conversations view and session list.

## What the supervisor is told each turn

At the start of each of its turns, a supervisor gets a list of the conversations it looks after, saying whether it leads or observes each. Each entry includes the conversation's state, its model and effort, the plan rows in progress and the number of questions it has for you. If nothing changed since the previous turn, the plugin says so in one sentence instead.

The list marks each conversation added by the [`New conversations` switch](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md) as "joined through New conversations". The first time one of these conversations that the supervisor leads appears, the list also names the other supervisors in the Supervisor panel and gives their plan summaries so the supervisor can check whether the conversation belongs to one of them. If there are no others, the list says the conversation stays with this supervisor.

## The supervisor's tools

The plugin's `supervisor` skill tells Codex how to act as a supervisor. The plugin's MCP server gives Codex seven tools it can use without sandbox approval.

- `supervise_list` reads the current start-of-turn list.
- `supervise_peek` reads a conversation's title and state, its open plan rows with questions for you, and its latest reply. It also reads the current model and effort and lists the models the conversation can switch to. It can read your latest messages in that conversation in place of the latest reply.
- `supervise_relay` sends your words as your own message to a conversation the supervisor leads, or renames that conversation.
- `supervise_manage` ticks or unticks conversations or toggles "All, including new ones" or "New conversations" when you ask in the supervisor conversation.
- `supervise_take_lead` lets the supervisor take the lead of a conversation it observes.
- `supervise_hand_over` hands a conversation the supervisor leads to another supervisor.
- `supervise_model` changes the model or effort of a conversation the supervisor leads, when you ask for it.

Before taking the lead, the supervisor asks you and takes the lead only if you clearly say yes. It hands a conversation over only when a notice from Claude Code Plus asks it to. The notice comes after you agree to let another supervisor take over or move the conversation to that supervisor in the Supervisor panel. The supervisor handing over the conversation writes a short note, which Claude Code Plus passes to the conversation being handed over.

The supervisor uses `supervise_model` only when you specify the model or effort you want in the supervisor conversation. If you ask for "a cheaper one", the supervisor names the model and effort it would use and waits for you to agree. If it thinks another model would work better, it suggests that model in its reply and leaves the setting alone.

`supervise_model` requires a message from you in the supervisor conversation within the last 30 minutes. If the requested model or effort is unavailable for that conversation, the tool refuses the change and lists the available choices.

The first two tools read only files on the machine Codex runs on and need no VS Code window. `supervise_list` reads Claude Code Plus's table of supervisors. It reads each conversation's state from Claude Code's session records for Claude Code conversations and from Agent Plus's files for other agents' conversations. `supervise_peek` reads Claude Code's transcript for a Claude Code conversation. For a Codex or OpenCode Agent Plus conversation, it reads the `.reply.json` file that Codex Plus or OpenCode Agent Plus writes beside the plan. Both tools read a conversation's model and effort from the `.model.json` file that its agent's extension writes beside the plan.

Only a Claude Code supervisor can open a new conversation or one that no window shows, close tabs, archive conversations, move conversations to another supervisor at your request, draft suggested answers in Agent Plus's Answer view or record title suggestions. If you ask a Codex supervisor for one of these actions, it tells you the action requires a Claude Code supervisor.

### Requests through Claude Code Plus

Claude Code Plus keeps the assignments. The other five tools require Claude Code Plus on the machine where Codex runs, and only a VS Code window running Claude Code Plus and showing the supervisor conversation can carry out their requests. If no such window shows the supervisor, the request is refused with the reason.

Before Claude Code Plus carries out a request from a Codex supervisor, Codex Plus checks the supervisor's rollout, Codex's record of the conversation. The rollout must show a call to the same tool with the same text and other arguments, made at or before the request and no more than five minutes earlier.

This check rejects a request another program writes in the supervisor's name without a matching call. A request with a field the tool does not have is also refused. When the window refuses a tool's request, the model gets a tool error. A request that stays pending for about 15 seconds is withdrawn, and the tool returns an error saying that no VS Code window took it.

## Notices and handoffs

Claude Code Plus notices about supervised conversations start with `Supervisor notice from Claude Code Plus, not a message from the user`. If a conversation thinks a message belongs elsewhere, it can forward the message to its supervisor. The handoff starts with `Handoff from`. Agent Plus delivers notices and handoffs straight to the supervisor conversation, even when it runs with Full access. With Full access, other messages between conversations wait in the message box. A notice or handoff does not count as your turn or change the time of your last message.

When you view the supervisor conversation in the Codex sidebar or in a tab, Codex Plus folds each notice to one dim line the same way it folds a Stop hook's prompt (see [In a conversation](your-messages.md#hook-prompts-and-notices)); click anywhere on the folded notice to show the whole notice, or anywhere on the expanded notice to fold it again. The folded line names the sender and joins the lines after the notice's opening (after `Conversations you manage changed:` for a notice about several conversations), leaving out any conversation IDs that appear in brackets after conversation titles.

When nothing in a notice needs your attention, Codex can reply in the supervisor conversation with only `-`; Codex Plus shows that reply as a dim dash, while Codex alone would show an empty bullet.

## See also

- [Supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md), in Claude Code Plus
- [A Codex or OpenCode Agent Plus conversation as supervisor](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor-other-agents.md#a-codex-or-opencode-agent-plus-conversation-as-supervisor), in Claude Code Plus
- [A Codex conversation with a supervisor](supervised.md)
- [Messages between conversations](messages.md)
