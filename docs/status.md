# Show Status and what runs in the background

`Codex Plus: Show Status` writes to the Codex Plus output channel and shows:

- What is installed, what is patched, and what is registered with Agent Plus.
- The token mode and which of the five features that add to Codex's context run (the five are listed under [What it costs in tokens](token-costs.md)).
- Whether the additions are turned off, the patch was removed, or the plugin is installed but not loaded.
- Whether this release was checked against the installed Codex build.
- Any part of the patch that Codex Plus left out because it did not recognize the code it edits in this Codex build, and what stops working without it. Codex Plus also writes this to the output channel when it starts.
- Whether Python is missing, and which commands were tried to find it (see [Python](work-plan.md#python)).
- The [wake-ups](wake-ups.md) that are set.
- Commands Codex started that are still running, when each started, and which conversation it belongs to.
- The last three times a Codex page opened and how long each took.
- At the end, what the page script found in the Codex page in front, explained in [CONTRIBUTING.md](../CONTRIBUTING.md#checking-what-the-page-found).

![The first lines Show Status writes to the Codex Plus output channel](../images/shots/status-output.png)

## How long a Codex page took to open

`Codex Plus: Show How Long Opening a Codex Page Took` shows how long each Codex page, in the sidebar or a tab, took to open. It shows how long it took to run Codex's page script, show the first screen, show the conversation or home page, and restore the conversation. It also shows which pages gave up.

Codex logs these stages only when a setting it fetches from OpenAI allows it. When it does not, for example with no network or with a model provider other than OpenAI, the command shows only how long each page took to start. This command reads Codex's own log, `Codex.log`, in every window's log folder. It needs nothing else.

## A yellow ! in a conversation

When a Codex page shows turns and the script Codex Plus adds to Codex's page has recognised none of the messages in those turns on three checks in a row and for five seconds, one line goes to the Codex Plus output channel and stays in `Codex Plus: Show Status`. The line gives the number of turns and says whether the script found the element the conversation scrolls in. The script sends the line to the output channel once and sends it again only if it finds the messages and later loses track of them.

The script also writes a line to the output channel when it finds the message box container (`data-thread-find-composer`) without a message box inside. In both cases, the page shows a yellow 16 px "!" at the top right of the conversation. Hovering over it explains the warning, and it goes away when the script finds the missing messages or message box.

A sub-agent page opened from the [Agent map](agent-map.md) and a conversation archived while its tab is open have no message box or containing element. The script skips both checks on such read-only pages. `Codex Plus: Show Status` reports the [message box controls](message-box-toolbar.md) as "none, as Codex shows this conversation read-only, with no message box".

## What runs in the background

In the background, Codex Plus checks every 3 seconds whether Codex's files have changed. About every 12 seconds, it scans the machine's processes (`/proc`, so on Linux) for work a conversation started that is still running after its turn. VS Code windows on one machine share a scan: a window uses one another window wrote less than 9 seconds ago instead of scanning itself. If a conversation log has not changed since the last read, it is skipped.

A window accepts a shared scan up to 57 seconds old if no VS Code window has focus and no conversation log has changed for a minute. Codex Plus then reads `/proc` about once a minute instead of every 12 seconds.

The table below shows single operations measured in isolated runs on one machine on 2026-12-12. Each result is the median of 12 runs.

| What | How often | CPU | Read |
| --- | --- | --- | --- |
| Checking whether Codex's files changed, when none did | Every 3 seconds | 0.40 ms | 106 bytes |
| Scanning processes for work left running | About every 12 seconds | About 60 ms, whether or not it also writes the shared result | 0.89 MB |
| Using the scan another window wrote | In place of a scan | 0.40 ms | 2.9 KB |
| Reading the conversations, with the five largest open in tabs | When a file changed | 130 ms the first time, then about 3 ms while those files do not change | 21.3 MB the first time, then about 110 bytes |

Turning `codexPlus.enabled` off stops the process scan in that window unless Agent Plus's session list is on there. The list uses the scan to find which other processes have a conversation open. The 3-second check keeps running because Agent Plus's session list and its other views use it. To stop that check too, disable Codex Plus in VS Code's Extensions view.

## See also

- [Patching Codex](patch.md)
- [Known limits](known-limits.md)
