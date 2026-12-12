# Known limits

These limits apply across features; for a limit that affects just one feature, see that feature's chapter in the last section.

## Systems

- Only on Linux can Codex Plus read `/proc` to find what your conversation left running outside Codex: shells detached with `setsid` or `nohup`, and `codex exec` and `claude -p` runs. On macOS and Windows, the session list shows no green ring for them, the Agent map does not list them, and your conversation gets no notice when a detached command stops. [Codex conversations in the session list](session-list.md#status-dots-and-unread-replies)
- Only on Linux can Codex Plus read `/proc/locks` to find which process has your conversation open. On macOS and Windows, the session list marks a conversation as open elsewhere only if another VS Code window running Codex Plus has it open, and you get no notification naming where it is still open. [A conversation open in another place](open-elsewhere.md)

## Remote machines and windows

- In a Remote-SSH window, Codex runs on the remote machine, so you need both Codex Plus and Agent Plus installed there. The patch, the work plan plugin and your plans are on that machine. [Getting started](getting-started.md)
- Each VS Code window runs its own Codex app-server, so Codex Plus counts only commands started by Codex in your window. An approval request from another window or from Codex's terminal interface reaches your window only through a mark left by the work plan plugin's hook, which requires you to trust the hooks. [Chimes and waiting for your permission](waiting-and-chimes.md#waiting-for-your-permission)
- A wake-up reaches your conversation only while a tab or Codex's sidebar in a VS Code window shows it. When VS Code restores a tab in the background, it builds the page only when you show the tab, so until then the conversation gets no wake-ups or notices. [Wake-ups](wake-ups.md), [Tabs](tabs.md#reopening-tabs)
- In Restricted Mode, Codex Plus installs nothing into Codex, does not patch Codex and writes no files. You can only open conversations from the session list. [Patching Codex](patch.md#when-codex-plus-patches-codex)

## Codex builds

- Codex ships a build about every week; run `Codex Plus: Show Status` to see which builds your Codex Plus release was checked against. On other builds, Codex Plus may skip optional parts of the patch or leave the script tag out of Codex's page, and it tells you what stops working. [Patching Codex](patch.md#a-codex-build-this-release-was-not-checked-against)
- To see what Codex Plus draws in Codex's page, you need the patch and then a window reload. [Patching Codex](patch.md)
- The work plan plugin's hooks, MCP server and skills need Python 3.7 or later. Without it, your work plan stays empty. [The work plan in Codex](work-plan.md#python)

## Limits of single features

- The plan bar stays hidden if your Agent Plus does not provide plan summaries. [The plan bar](plan-bar.md#limits)
- The rail marks where Codex compacted the context only while the page shows as many of your messages as Codex's conversation record contains. [The rail of your messages](message-rail.md#limits)
