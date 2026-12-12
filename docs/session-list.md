# Codex conversations in the session list

VS Code installs Agent Plus with Codex Plus, and Agent Plus's [Conversations sidebar](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md) in the activity bar lists this workspace's conversations from all your installed agent extensions. Codex Plus decides which Codex conversations appear and shows what each one is doing and where else it is open. Opening, renaming or deleting a Codex conversation from the list goes through Codex.

![Agent Plus's Conversations sidebar listing Codex conversations, with a bar beside the one open in a tab](../images/shots/session-list.png)

## Which conversations

The list includes Codex conversations whose folders are at or below any workspace folder in this window. If you opened a workspace folder through a symbolic link, the list also finds conversations Codex recorded under the real path. Conversations started in another worktree (a linked checkout) of the folder's git repository are listed too, with the worktree's folder name on the row.

Sub-agents appear by nickname under the conversation that started them. Sub-agents, `codex exec` runs (Codex run from a command line without its interface) and approval reviews are background runs. In an approval review, Codex checks whether the conversation can take the action it requested. To see background runs, turn off `agentPlus.sessions.hideBackground`, which is on by default.

Each row shows when the conversation's last message was sent. Renaming the conversation, moving it between Codex sections or archiving it in Codex leaves that time unchanged.

## Status dots and unread replies

Agent Plus uses a dot or ring on each Codex conversation's row to show the status Codex Plus reports.

- Green dot: a turn is running.
- Green ring: the turn has ended, but work it started is still running.
- Red dot: Codex is waiting for your approval or for an answer to its question. You also see a red dot when the conversation has stopped and the [work plan](work-plan.md) contains a question for you that a turn added after your last message.
- Red ring: after your last message, a turn added a question for you to the work plan. The conversation is still running.
- No dot: the conversation has stopped.

Hover over a row with a green ring to see what's running. It can be a sub-agent, a Codex background command, a shell detached with `setsid` or `nohup`, a `codex exec` or `claude -p` run started from a command line, or a `claude --bg` session (Claude Code running in the background). Codex Plus finds detached shells and command-line runs through `/proc` (Linux's view of running processes), so it detects those only on Linux.

Codex Plus shows a detached program under the conversation whose ID is in the program's environment variables. If the program is not a shell and leads its own process session, Codex Plus checks the commands that conversation ran in the half hour before the program started. It shows the program only if one of those commands names it. So a helper that a tool starts on its own is hidden.

A reply is unread if its turn ended after you last viewed the conversation in a focused window, either in its tab or in Codex's visible sidebar. Codex Plus keeps its own read record because nothing inside VS Code clears Codex's unread marks. Mark as Read and Mark as Unread update that record.

Codex Plus notifies a conversation when a command it left running detached stops. If your conversation starts a `claude --bg` session, it gets a notice when the session finishes, fails, waits for an answer or is stopped. It gets no notice if it ran `claude stop` on that session itself. It also gets a notice if Claude Code lists the session as working or waiting but no process has run it for 2 minutes. These notices require the All features token mode, or Custom with `codexPlus.detachedEndNotices` on. See [Token costs](token-costs.md).

## Opening, renaming and deleting

Click a row to open the conversation in a tab or in Codex's sidebar, just as you would with Codex Plus's commands. See [Tabs](tabs.md) for which editor group gets the tab. New starts a Codex conversation in a tab or in the sidebar. Codex cannot show an archived conversation, so Codex Plus unarchives it in Codex before opening it.

Rename trims extra spaces from the name before sending it. Codex won't rename a conversation while it's archived, so Codex Plus takes it out of the archive, renames it and puts it back.

Rename, Delete and the [goal actions](goals.md) send requests over the connection that Codex's own extension uses in this window. At start-up, Codex Plus [patches Codex's installed files](patch.md). Until the patch takes effect, these actions start a short-lived Codex process instead. In VS Code's Restricted Mode, opening conversations is the only action available in the list. If you open an archived conversation in this mode, it stays archived in Codex.

Delete is available only for conversations archived in the list and asks for confirmation. Codex Plus then checks the conversation and its sub-agents itself. It skips deletion if this window has any of them open or running, or if another VS Code window or Codex process has any of them open. The list shows which conversation or sub-agent prevented deletion.

Codex deletes the conversation's log and its sub-agents' logs. For each deleted conversation, Codex Plus removes its work plan, [wake-ups](wake-ups.md), title colour and entry in this window's recently closed tabs. The Codex Plus output channel lists each deleted conversation on its own line.

## Temporary conversations

[Agent Plus](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/temporary-conversations.md) tracks which conversations are temporary and deletes each one a set number of minutes after you close it.

When you start a temporary Codex conversation in a tab from the session list (with the hourglass beside New, or Agent Plus's New Temporary Conversation command), its tab title starts with ⏳ before you type anything. Codex adds the conversation to its own list once you send your first message, and Codex Plus then registers it as temporary with Agent Plus. If New opens Codex's sidebar while the hourglass is on, the next conversation you start in that sidebar is temporary.

The hourglass stays in the tab title for as long as Agent Plus treats the conversation as temporary. Rename never shows or saves the hourglass as part of the name. Choosing Keep on the notice Agent Plus shows when you close the conversation removes the hourglass and makes the conversation ordinary.

When Agent Plus requests deletion, Codex Plus checks that the conversation is still temporary and applies the same checks as Delete in the list: neither the conversation nor any of its sub-agents can be open or running in this window, or open in another VS Code window or another Codex process.

A failed check stops the deletion. Codex Plus tells Agent Plus why, so Agent Plus can try again later. Once the checks pass, Codex deletes the logs for the conversation and its sub-agents, and Codex Plus does the same cleanup as for Delete. Codex Plus also removes their work plan plugin folders under `$CODEX_HOME/scratch`. It leaves your repository files untouched, along with the git worktrees the conversation created and the detached commands and `claude --bg` sessions it started.

## Account & usage

The Codex part of Account & usage, at the top of the session list, shows how you're signed in: Amazon Bedrock, Google Cloud Vertex AI, an API key, or a ChatGPT account. For ChatGPT, it shows your email and the plan name used on Codex's own page. For each rate limit, you can see how much you've used and when it resets. Token counts cover today's usage, total usage and the Codex conversation you last viewed. "Tokens today" counts tokens for the current UTC date and appears only when Codex reports a token count for that date.

These figures require the Codex Plus patch to be active in this window. Codex Plus requests these figures from this window's Codex at most once a minute. Between requests, it uses the notifications Codex already sends to keep the figures current. If a notification omits a rate limit that Account & usage is showing, Codex Plus requests the figures again without waiting for the minute to pass. Codex reports no rate limits for Amazon Bedrock, so those accounts show sign-in details and token counts. No account shows a price or balance.

## What the list takes over from Codex

When Codex conversations first appear in the list, it imports the ones Codex archived and keeps their archive times. Codex sections become groups with the same names. The list pins conversations from Codex's built-in Pinned section and any others Codex marked as pinned. The import also carries over title colours from the former Codex Plus list.

After this one-time import, Agent Plus keeps groups, pins and archive status. Changing them in the list does not move conversations between Codex sections or archive them in Codex.

In each window where Agent Plus's session list runs, it handles archiving and deletes archived conversations after `agentPlus.sessions.deleteAfterDays` days (90 by default). Codex Plus runs its daily check only in windows without the list. It deletes conversations Codex archived at least `codexPlus.deleteArchivedAfterDays` days ago (30 by default).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.detachedEndNotices` | `true` | The notices when a detached command stops or a `claude --bg` session changes; used only while `agentPlus.tokenMode` is Custom |
| `codexPlus.deleteArchivedAfterDays` | `30` | Days after Codex archived a conversation before Codex Plus deletes it, in a window without Agent Plus's session list; 0 turns it off |

## See also

- [Conversations sidebar](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations.md), in Agent Plus
- [Archive and delete conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/archive-and-delete.md), in Agent Plus
- [Temporary conversations](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/temporary-conversations.md), in Agent Plus
- [A conversation open elsewhere](open-elsewhere.md), for the list's mark on a conversation open elsewhere
- [Tabs](tabs.md)
- [Goals](goals.md)
- [Show Status and what runs in the background](status.md)
