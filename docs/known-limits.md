# Known limits

These limits affect more than one feature, and each links to the chapter that explains it. The last section lists limits specific to a single feature and points you to its chapter.

## Systems

- Only on Linux can Codex Plus read `/proc` to find what your conversation left running outside Codex: shells detached with `setsid` or `nohup`, and `codex exec` and `claude -p` runs. On macOS and Windows, the session list shows no green ring for them, the [Agent map](agent-map.md) does not list them, and your conversation gets no notice when a detached command stops. [Codex conversations in the session list](session-list.md#status-dots-and-unread-replies)
- Codex Plus reads `/proc/locks` to find which process has your conversation open, a check it can make only on Linux. The session list on macOS and Windows marks a conversation as open elsewhere only if another VS Code window running Codex Plus has it open. You get no notification telling you where it's still open. [A conversation open elsewhere](open-elsewhere.md)

## Remote machines and windows

- In a Remote-SSH window, Codex runs on the remote machine, so you need both Codex Plus and Agent Plus installed there. The [patch](patch.md), the [work plan plugin](work-plan.md) and your plans are on that machine. [Getting started](getting-started.md)
- Each VS Code window runs its own Codex app-server, so Codex Plus counts only commands started by Codex in your window. An approval request from another window or from Codex's terminal interface reaches your window only through a mark left by the work plan plugin's hook, which requires you to trust the plugin's hooks. [Chimes and waiting for your permission](waiting-and-chimes.md#waiting-for-your-permission)
- A wake-up reaches your conversation only while a tab or Codex's sidebar in a VS Code window shows it. When VS Code restores a tab in the background, it builds the page only when you show the tab, so until then the conversation gets no wake-ups or notices. [Wake-ups](wake-ups.md), [Tabs](tabs.md#reopening-tabs)
- In Restricted Mode, Codex Plus installs nothing into Codex, does not patch Codex and writes no files. You can only open conversations from the session list. [Patching Codex](patch.md#when-codex-plus-patches-codex)

## Codex builds

- Codex ships a build about every week; run `Codex Plus: Show Status` to see whether your Codex Plus release was checked against your installed Codex build. On a Codex build your Codex Plus release was not checked against, Codex Plus may skip optional parts of the patch or leave the [script tag](patch.md#the-script-tag-in-codexs-page) out of Codex's page, and it tells you what stops working. [Patching Codex](patch.md#a-codex-version-not-supported-yet)

## Requirements

- To see what Codex Plus draws in Codex's page, you need the patch and then a window reload. [Patching Codex](patch.md)
- The work plan plugin's hooks, MCP server and skills need Python 3.7 or later. Without it, Codex Plus installs the plugin without them, so your work plan stays empty and the plugin's other features do not work: wake-ups, the [brief](work-plan.md#the-brief), the notes on your time zone and on images, messages between conversations and the tools of a [Codex supervisor](supervisor.md). [The work plan in Codex](work-plan.md#python)

## Limits of single features

- The plan bar stays hidden if your Agent Plus does not provide plan summaries. [The plan bar](plan-bar.md#limits)
- The rail marks where Codex compacted the context only while the page shows as many of your messages as Codex's conversation record contains. [The rail of your messages](message-rail.md#limits)
