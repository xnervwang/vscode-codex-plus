# Codex Plus

Codex Plus adds features to the conversation page, message box and tabs in Codex, OpenAI's VS Code extension (`openai.chatgpt`). It lists your Codex conversations, each with a [work plan](docs/work-plan.md), in [Agent Plus](https://github.com/xnervwang/vscode-agent-plus), a companion extension.

![A Codex conversation beside its work plan in Agent Plus](images/shots/codex-plus-work-plan.png)

## Install

Install Codex Plus from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/codex-plus). You need VS Code 1.96 or later. VS Code installs Codex and Agent Plus with it if they're missing.

In a Remote-SSH window, install Codex Plus on the remote machine, where Codex runs.

Codex Plus installs its work plan plugin into Codex and patches Codex's installed files without asking. Trust the [work plan hooks](docs/work-plan.md#trusting-the-plugins-hooks) when Codex Plus asks, then reload the window when it offers. See [Getting started](docs/getting-started.md) for the remaining steps.

## Handbook

- [Getting started](docs/getting-started.md): requirements, Marketplace, Open VSX and `.vsix` installs, the first start, the first conversation, where Codex Plus shows up
- [Patching Codex](docs/patch.md): when patching happens, reloads after updates, Codex versions not supported yet, turning the additions off, removing the patch
- [Codex conversations in the session list](docs/session-list.md): which Codex conversations the list shows, their status dots and unread replies, opening, renaming and deleting them, temporary conversations, Account & usage
- [A conversation open elsewhere](docs/open-elsewhere.md): how the list marks a conversation another process has open, and Codex Plus clicking Retry on "This is open in another app"
- [Tabs](docs/tabs.md): how to open and reopen conversation tabs, read dots and titles, and use the menu
- [Times and turn figures](docs/times.md): the time above messages and replies, the share of the context window in use beside each reply, model, effort and duration, and the row below the message box
- [Model and effort per conversation](docs/model-and-effort.md): your model and effort choices stay in the conversation without changing defaults in `config.toml`
- [The rail of your messages](docs/message-rail.md): how to jump between your messages using the rail on the right
- [Your messages](docs/your-messages.md): bars and colour on your messages, folding long messages, and folded hook prompts and notices
- [Links to your other conversations](docs/conversation-links.md): how to open another conversation from a link in a reply
- [Images in replies](docs/reply-images.md): how the model saves and links images, and Codex Plus shows them at their own size
- [The message box's toolbar](docs/message-box-toolbar.md): Codex Plus's controls in the message box, where they move when the toolbar is full, and the information button
- [The context meter](docs/context-meter.md): context used, details on hover, compacting from the meter, and each model's context window
- [The Agent map](docs/agent-map.md): how the Agent map's pill and dialog show sub-agents, work left running, wake-up and goal
- [Chimes and waiting for your permission](docs/waiting-and-chimes.md): what the three chimes mean and how to spot conversations waiting for your permission
- [The work plan in Codex](docs/work-plan.md): the plugin that keeps the plan for Codex, its hooks and reminders, the brief, plan questions and Python
- [The plan bar](docs/plan-bar.md): where the bar sits in Codex's page, and its settings
- [Wake-ups](docs/wake-ups.md): how the model schedules a prompt for its idle conversation every few minutes
- [Goals](docs/goals.md): where to find Codex goals in the session list and Command Palette
- [Codex renaming its conversation](docs/renaming.md): when Codex renames a conversation with `set_title` and which requests the tool refuses
- [Your time zone](docs/time-zone.md): how Codex gets your time zone when it runs in a different one
- [Messages between conversations](docs/messages.md): Codex's tools for messaging other conversations, and how a message from one arrives and looks
- [A Codex conversation as supervisor](docs/supervisor.md): what a Codex supervisor receives each turn, its tools, notices, and handoffs
- [A Codex conversation with a supervisor](docs/supervised.md): the badge on a supervisor's messages, and which tabs close when a supervisor closes the conversation
- [Codex's list of skills](docs/skills.md): how many tokens the list may use each turn, and turning skills off
- [Codex's updates](docs/codex-updates.md): how Codex Plus limits Codex updates to versions the patch applies to
- ["ChatGPT hit a snag"](docs/hit-a-snag.md): when Codex Plus reloads a Codex page after part of it fails to load
- [Show Status and what runs in the background](docs/status.md): `Show Status`, page opening times, the yellow "!" in a conversation page, and CPU and disk use
- [Settings and commands](docs/settings.md): every setting and command, with the chapter that explains it
- [Token costs](docs/token-costs.md): what each feature adds to Codex's context
- [Known limits](docs/known-limits.md): what works only on Linux, only within one window, or only with some Codex builds
- [Uninstall](docs/uninstall.md): what uninstalling restores, what stays on disk, and how to delete it
- [FAQ](docs/faq.md): short answers to common questions, each with a link to its chapter

## Contributing

How Codex Plus is checked against each new Codex build, and the render check that draws Codex's real page with this extension's script in it, are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

BSD 3-Clause; see [LICENSE](LICENSE).
