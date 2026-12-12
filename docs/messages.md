# Messages between conversations

Agent Plus carries [messages between conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md) from your Codex conversation to others in any VS Code window on the same machine, including Claude Code conversations through Claude Code Plus and OpenCode conversations through OpenCode Agent Plus. Codex Plus gives Codex tools to list and message conversations. It checks each request.

## The tools Codex gets

The [work plan plugin](work-plan.md)'s MCP server gives Codex two tools. `list_conversations` returns the title, agent, and key for each conversation Codex can message. Each entry shows whether the conversation is open in a VS Code window and how to send it a message. `message_conversation` sends a message by recipient key. Both tools take the sending conversation's `thread` ID and need no sandbox approval. The plugin's `messages` skill tells Codex when and how to use them.

## How a request is checked

A VS Code window running Agent Plus takes each request and asks Codex Plus to confirm it. Codex Plus checks the sending conversation's record (its rollout) for a `message_conversation` call with the same recipient and text, made at most five minutes before the request. Without a matching call, Codex Plus refuses the request so another program cannot send in that conversation's name. Within about a minute, the sender learns whether the message reached the conversation or is waiting in the recipient's message box. If delivery failed, the sender gets the reason.

## How a message arrives

The receiving conversation must be open in a tab or in Codex's sidebar, since Agent Plus does not queue messages. Codex Plus refuses a message to a conversation that waits for you to approve a tool, make a choice or answer a question, including a question its work plan put to you.

For a Codex conversation that has yet to run a turn or uses Full access (commands run outside the sandbox without asking for approval), the message stays in the message box for you to send or leave. Otherwise, the message starts a turn if the recipient is idle or joins the running turn. If the recipient's tab was restored behind another and has not been shown since, the message brings that tab to the front of its group without taking the focus, and goes in once Codex has loaded the conversation there.

In a turn containing such a message, the plugin tells Codex that the message is not yours. It conveys no request or approval from you and does not count when a rule requires your own words.

## How a message from another conversation looks

When another conversation sends a message, the first line of the input reads `Message from "<title>" (<key>), not from the user:`. On Codex's page, a label at the top of the message replaces that line: "Message from <title>". Click the title to open the sending conversation. The message has a grey background and a 3-pixel bar along its leading edge. The bar matches the sender's title colour in the session list. If the title has no colour, the bar is grey. High-contrast themes omit the background.

For a message the [supervisor](supervisor.md) sends under its own name, the label reads "Message from supervisor <title> · not from you" and the bar is purple. Like the [supervisor badge](supervised.md#the-badge), these labels appear in English or Chinese according to `codexPlus.supervisorBadgeLanguage`.

## See also

- [Messages](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md), in Agent Plus
- [A Codex conversation as supervisor](supervisor.md)
