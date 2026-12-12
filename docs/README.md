# Codex Plus handbook

## Start here

- [Getting started](getting-started.md): requirements, Marketplace, Open VSX and `.vsix` installs, the first start, the first conversation, where Codex Plus shows up

## Features

- [Patching Codex](patch.md): when patching happens, reloads after updates, Codex versions not supported yet, turning the additions off, removing the patch
- [Codex conversations in the session list](session-list.md): which Codex conversations the list shows, their status dots and unread replies, opening, renaming and deleting them, temporary conversations, Account & usage
- [A conversation open elsewhere](open-elsewhere.md): how the list marks a conversation another process has open, and Codex Plus clicking Retry on "This is open in another app"
- [Tabs](tabs.md): how to open and reopen conversation tabs, read dots and titles, and use the menu
- [Times and turn figures](times.md): the time above messages and replies, the share of the context window in use beside each reply, model, effort and duration, and the row below the message box
- [Model and effort per conversation](model-and-effort.md): your model and effort choices stay in the conversation without changing defaults in `config.toml`
- [The rail of your messages](message-rail.md): how to jump between your messages using the rail on the right
- [Your messages](your-messages.md): bars and colour on your messages, folding long messages, and folded hook prompts and notices
- [Links to your other conversations](conversation-links.md): how to open another conversation from a link in a reply
- [Images in replies](reply-images.md): how the model saves and links images, and Codex Plus shows them at their own size
- [The message box's toolbar](message-box-toolbar.md): Codex Plus's controls in the message box, where they move when the toolbar is full, and the information button
- [The context meter](context-meter.md): context used, details on hover, compacting from the meter, and each model's context window
- [The Agent map](agent-map.md): how the Agent map's pill and dialog show sub-agents, work left running, wake-up and goal
- [Chimes and waiting for your permission](waiting-and-chimes.md): what the three chimes mean and how to spot conversations waiting for your permission
- [The work plan in Codex](work-plan.md): the plugin that keeps the plan for Codex, its hooks and reminders, the brief, plan questions and Python
- [The plan bar](plan-bar.md): where the bar sits in Codex's page, and its settings
- [Wake-ups](wake-ups.md): how the model schedules a prompt for its idle conversation every few minutes
- [Goals](goals.md): where to find Codex goals in the session list and Command Palette
- [Codex renaming its conversation](renaming.md): when Codex renames a conversation with `set_title` and which requests the tool refuses
- [Your time zone](time-zone.md): how Codex gets your time zone when it runs in a different one
- [Messages between conversations](messages.md): Codex's tools for messaging other conversations, and how a message from one arrives and looks
- [A Codex conversation as supervisor](supervisor.md): what a Codex supervisor receives each turn, its tools, notices, and handoffs
- [A Codex conversation with a supervisor](supervised.md): the badge on a supervisor's messages, a supervisor changing the model at your request, and which tabs close when a supervisor closes the conversation
- [Codex's list of skills](skills.md): how many tokens the list may use each turn, turning skills off, and skill search
- [Codex's updates](codex-updates.md): how Codex Plus limits Codex updates to versions the patch applies to
- ["ChatGPT hit a snag"](hit-a-snag.md): when Codex Plus reloads a Codex page after part of it fails to load
- [Show Status and what runs in the background](status.md): `Show Status`, page opening times, the yellow "!" in a conversation page, and CPU and disk use

## Reference

- [Settings and commands](settings.md): every setting and command, with the chapter that explains it
- [Token costs](token-costs.md): what each feature adds to Codex's context
- [Known limits](known-limits.md): what works only on Linux, only within one window, or only with some Codex builds
- [Uninstall](uninstall.md): what uninstalling restores, what stays on disk, and how to delete it
- [FAQ](faq.md): short answers to common questions, each with a link to its chapter

## Shared with the other Plus extensions

- [Work plan, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md): the plan's rows and states, and how you or the model change them
- [Plan bar, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/plan-bar.md): the summary of the plan above the message box
- [Conversations panel, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations-panel.md): the questions your plans ask, the Answer view, and each conversation's brief
- [Conversations sidebar, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md): the conversations of every agent in this workspace, the New bar and Account & usage
- [Archive and delete conversations, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/archive-and-delete.md): archiving, restoring and deleting, by hand and on a schedule
- [Temporary conversations, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/temporary-conversations.md): conversations deleted a few minutes after you close them
- [Notifications, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md): the status bar count and notifications
- [Messages, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/messages.md): how to send messages between conversations
- [Token mode, in Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/token-costs.md): the four token modes, and which features each one turns on
- [Supervisor, in Claude Code Plus](https://github.com/xnervwang/vscode-claude-code-plus/blob/main/docs/supervisor.md): the Supervisor panel, the New conversations switch, and how the supervisor passes your words on
