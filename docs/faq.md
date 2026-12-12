# FAQ

### Why does Codex Plus ask me to reload the window?

Codex Plus offers to reload the window after it writes its patch to Codex's installed files. It writes the patch at start-up when those files have no patch or still have one from an older Codex Plus build. An open Codex page keeps running the script it was built with, so the Codex Plus additions appear only after you reload the window. See [Patching Codex](patch.md).

### A Codex conversation shows no times and no rail. What is wrong?

The times and the [rail of your messages](message-rail.md) need the patch and a window reload after it. Running `Codex Plus: Turn Off` or turning off `codexPlus.enabled` also stops them from appearing. Codex Plus may leave out parts of the patch on a Codex version it does not support yet; see [Patching Codex](patch.md#a-codex-version-not-supported-yet). Run `Codex Plus: Show Status` to see what Codex Plus patched and what it left out, as described in [Show Status and what runs in the background](status.md).

### How do I get Codex's own files back?

Run `Codex Plus: Remove the Patch from Codex`, then reload the window. Codex Plus remembers that you removed the patch and leaves it off until you run `Codex Plus: Turn On` or `Codex Plus: Toggle On/Off`. Uninstalling Codex Plus also restores Codex's files. See [Patching Codex](patch.md#removing-the-patch).

### How do I stop Codex Plus from adding text to what Codex sends the model?

Set Agent Plus's token mode (`agentPlus.tokenMode`) to `Interface features`. In `Interface features` mode, Codex skips loading the work plan plugin that Codex Plus installs, so new conversations have none of the text the plugin adds. If you switch to this mode during a conversation started in another mode, Codex keeps sending the plugin's skills and tools for that conversation, but the hooks stop adding text from your next message. Codex sends nothing that Codex Plus shows in VS Code to the model. See [What it costs in tokens](token-costs.md).

### Why doesn't the model I pick become the default for new conversations?

The model and effort you pick apply only to the current conversation. Codex Plus stops Codex from writing either choice to `config.toml`. To change the defaults, edit `model` and `model_reasoning_effort` in Codex's `config.toml`. See [Model and effort per conversation](model-and-effort.md).

### Codex says "This is open in another app". What do I do?

You usually don't need to do anything. After a reload, the Codex process of the previous window still holds the conversation while it exits, and Codex Plus clicks Retry for you for about 8 minutes. If you have the conversation open in a terminal or another window, close it there. See [A conversation open elsewhere](open-elsewhere.md).

### Does Codex Plus need Python?

The work plan plugin's hooks and MCP server need Python 3.7 or later on the machine where Codex runs. Without Python, Codex Plus installs the plugin without its hooks, MCP server or skills, so your work plan stays empty and other plugin features, including messages between conversations and [wake-ups](wake-ups.md), do not work. What Codex Plus shows on your Codex conversation page and tab still works. On Windows, Codex Plus can download a copy of Python into its own storage. See [The work plan in Codex](work-plan.md#python).

### Why does Ctrl+Shift+T reopen another agent's conversation?

Where Agent Plus's session list runs, Ctrl+Shift+T (Cmd+Shift+T on a Mac) is Agent Plus's shortcut. It reopens whichever conversation you closed last, regardless of the agent. See [Tabs](tabs.md#reopening-tabs).

### What is the time in brackets at the start of a notification?

Each Codex Plus notification starts with the time it appeared, such as `[14:05]`, in the time zone of the machine displaying your VS Code window. For a notification from another day, the month and day come first. Until Codex Plus knows the display machine's time zone, it uses the time zone of the machine running the extension and adds the zone's name after the time. Claude Code Plus and OpenCode Agent Plus use the same format; see Agent Plus's [Notifications](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/notifications.md).

### Does Codex Plus work on macOS and Windows?

Yes. A few features need `/proc`, Linux's view of running processes, and work only on Linux, including finding commands that a conversation left running detached. See [Known limits](known-limits.md).

### Why didn't Codex update?

With `codexPlus.manageCodexUpdates` on, Codex Plus installs a newer Codex version only if the patch applies to it. Otherwise, Codex stays at its installed version, and a notification tells you the update is waiting for a Codex Plus release that supports it. You can still update Codex yourself from the Extensions view. See [Codex's updates](codex-updates.md).

### A tab has an unread reply but no dot. Is that right?

Yes. An envelope after the tab's title marks an unread reply. On Codex's logo on the tab, a green dot means a turn is running, a green ring means work the conversation started is still running after its turn, and a red dot means Codex is waiting for your permission or answer. See [Tabs](tabs.md#dots-titles-and-the-tab-menu).
