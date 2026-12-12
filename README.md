# Codex Plus

Codex Plus extends Codex, OpenAI's VS Code extension (`openai.chatgpt`), with a time above each message, a rail of your messages on the right, and conversation titles and status dots on tabs. It adds an information button, a chime button, a context meter and an Agent map to the message box's toolbar, lists your Codex conversations in the session list, and keeps a plan for each conversation in the Work plan view of [Agent Plus](https://github.com/xnervwang/vscode-agent-plus), the companion extension VS Code installs with it.

![A Codex conversation beside its work plan in Agent Plus](images/shots/codex-plus-work-plan.png)

## Install

Install Codex Plus from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=xnervwang.codex-plus) or [Open VSX](https://open-vsx.org/extension/xnervwang/codex-plus). You need VS Code 1.96 or later. VS Code installs Codex and Agent Plus with it if they're missing.

In a Remote-SSH window, install Codex Plus on the remote machine, where Codex runs.

Codex Plus installs its work plan plugin into Codex and patches Codex's installed files without asking. Trust the work plan hooks when Codex Plus asks, then reload the window when it offers. See [Getting started](docs/getting-started.md) for the remaining steps.

## Handbook

- [Getting started](docs/getting-started.md): requirements, Marketplace, Open VSX and `.vsix` installs, the first start, the first conversation, where Codex Plus shows up
- [Patching Codex](docs/patch.md): when patching happens, reloads after updates, unchecked Codex builds, turning the additions off, removing the patch
- [Codex conversations in the session list](docs/session-list.md): listed conversations, status dots, unread replies, opening, renaming, deleting, temporary conversations, Account & usage
- [A conversation open in another place](docs/open-elsewhere.md): the list's mark for a conversation another process has open, and Retry clicked for you
- [Tabs](docs/tabs.md): how to open and reopen conversation tabs, read dots and titles, and use the menu
- [Times and turn figures](docs/times.md): message times, a reply's context share, model, effort and duration, and the row below the message box
- [Model and effort per conversation](docs/model-and-effort.md): your model and effort choices stay in the conversation without changing defaults in `config.toml`
- [The rail of your messages](docs/message-rail.md): how to jump between your messages using the rail on the right
- [Your messages](docs/your-messages.md): bars and colour on your messages, folding long messages, and folded hook prompts and notices
- [Links to your other conversations](docs/conversation-links.md): how to open another conversation from a link in a reply
- [Images in replies](docs/reply-images.md): how the model saves and links images, and Codex Plus shows them at their own size
- [The message box's toolbar](docs/message-box-toolbar.md): where Codex Plus's controls sit in the message box, and the information button
- [The context meter](docs/context-meter.md): context used, details on hover, compacting from the meter, and each model's context window
- [The Agent map](docs/agent-map.md): how the pill and dialog show sub-agents, work left running, wake-up and goal
- [Chimes and waiting for your permission](docs/waiting-and-chimes.md): what the three chimes mean and how to spot conversations waiting for your permission
- [The work plan in Codex](docs/work-plan.md): the work plan plugin, trusting its hooks, reminders, the brief, plan questions, and Python
- [The plan bar](docs/plan-bar.md): where the plan bar sits above the message box, and its settings
- [Wake-ups](docs/wake-ups.md): how the model schedules a prompt for its idle conversation every few minutes
- [Goals](docs/goals.md): where to find Codex goals in the session list and Command Palette
- [Codex renaming its conversation](docs/renaming.md): when Codex renames a conversation with `set_title` and which requests the tool refuses
- [Your time zone](docs/time-zone.md): how Codex gets your time zone when it runs in a different one
- [Messages between conversations](docs/messages.md): tools for messaging other conversations and how incoming messages arrive and appear
- [A Codex conversation as supervisor](docs/supervisor.md): what a Codex supervisor receives each turn, its tools, notices, and handoffs
- [A Codex conversation with a supervisor](docs/supervised.md): how a supervisor's messages appear in your Codex conversation, and a supervisor closing its tabs
- [Codex's list of skills](docs/skills.md): the budget for Codex's list of skills and how to turn skills off
- [Codex's updates](docs/codex-updates.md): how Codex Plus limits Codex updates to versions the patch applies to
- ["ChatGPT hit a snag"](docs/hit-a-snag.md): when Codex Plus reloads a Codex page after part of it fails to load
- [Show Status and what runs in the background](docs/status.md): `Show Status`, page opening times, the yellow "!", and CPU and disk use
- [Settings and commands](docs/settings.md): every setting and command, with the chapter that explains it
- [Token costs](docs/token-costs.md): what each feature adds to Codex's context
- [Known limits](docs/known-limits.md): what works only on Linux, only within one window, or only with some Codex builds
- [Uninstall](docs/uninstall.md): what uninstalling restores, what stays on disk, and how to delete it
- [FAQ](docs/faq.md): short answers to common questions, each with a link to its chapter

## Contributing

How Codex Plus is checked against each new Codex build, and the render check that draws Codex's real page with this extension's script in it, are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

BSD 3-Clause; see [LICENSE](LICENSE).
