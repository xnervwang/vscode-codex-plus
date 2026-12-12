# A conversation open elsewhere

Because Codex lets only one process at a time write to a conversation, Codex Plus marks the conversation in your session list if another VS Code window has it open or, on Linux, if Codex's terminal interface or a `codex exec` run has it open. Codex Plus clicks Retry for you when Codex shows "This is open in another app".

## In the session list

A Codex process holds a lock while it has a conversation loaded, even when the conversation is idle. Only one process can hold the lock, at `thread-writer-locks/<conversation id>.lock` in Codex's home folder. On Linux, Codex Plus reads `/proc/locks` to find the process without taking a lock itself. It does this during its [scan for work left running](status.md#what-runs-in-the-background). The windows on the machine share one scan, which runs about every 12 seconds.

The list marks conversations open elsewhere and excludes this window's own Codex process. Hover over the row to see whether the lock belongs to the Codex extension in another VS Code window, Codex's terminal interface or a `codex exec` run. For the terminal interface, the hover shows the terminal (such as `pts/3`), the folder the terminal interface runs in, and whether it runs in tmux or a VS Code terminal.

If a tab or Codex's sidebar in this window also shows the conversation, the row warns that two processes have it open. Only the other process holds the writer lock, so Codex shows that this window cannot write to the conversation.

On any system, Agent Plus can identify another VS Code window running Codex Plus by its window title, using the record that window keeps of its open conversations. On macOS and Windows, the list detects a conversation open elsewhere only if it's open in another VS Code window. After you close a conversation in another VS Code window, Codex can keep its lock for up to a minute, so the list can still show it as open there.

### Clicking a conversation that is open elsewhere

If a conversation is open in another VS Code window, clicking its row asks that window to bring the conversation to the front. If the other window doesn't respond, the list tells you so and asks you to close the conversation there or reload that window. This can happen when the other window doesn't have Agent Plus.

Clicking the row opens nothing when a terminal or a `codex exec` run has the conversation open. The list asks you to close the conversation first and shows you where it is open. If two processes wrote to the same conversation, turns would be lost.

## "This is open in another app"

When Codex shows "This is open in another app" with a Retry button, the script Codex Plus adds to Codex's page waits 3 seconds and clicks it for you. It then clicks Retry every 5 seconds for the first 2 minutes and every 15 seconds after that. If the notice stays, the page stops after 48 clicks, about 8 minutes after the notice appears.

After the last click, the notice stays open for you to retry. When Codex Plus runs on Linux, it reads `/proc/locks` to find which processes have the conversation open for writing. If it can identify where the conversation is still open, it shows a notification naming that place, such as another VS Code window or a terminal. Codex Plus shows no notification on other platforms.

The page resets the click count to zero if the notice is missing at two consecutive checks, 5 seconds apart (it goes away for a moment each time Codex retries). It also resets the count if the notice is about a different conversation. The page leaves a disabled Retry button alone for two checks in a row and clicks it on the third if it is still disabled. Starting with Codex 26.1201, Retry stays disabled after a failed attempt.

While the conversation is open in another app, Codex also fails to load the conversation's earlier messages and shows "Couldn't load messages" with its own Retry button. During automatic retries, two checks in a row without "This is open in another app" mark the switch to retrying the earlier messages. The page clicks Retry on "Couldn't load messages" every 5 seconds for as long as that message remains, up to 3 times.

### Why the notice comes

Codex's app-server, the background process that runs Codex's conversations, opens a conversation for writing only when no other process holds the conversation's writer lock. After a window reload, the app-server of the window before still holds the lock while it exits, which can take half a minute or more. Codex's page asks for the conversation once, shows the open-in-another-app notice and waits for a click.

A window that lost its connection to a remote keeps its extension host (the process that runs the window's extensions on the remote), and with it the app-server that holds the lock, for VS Code's reconnection grace time, 3 hours by default. When another VS Code window connects to the same remote, VS Code's server shortens the wait to 5 minutes and logs "Another client has connected, will shorten the wait for reconnection 5m before disposing".

At the end of the wait, the server disposes of the old extension host. That extension host's app-server exits and releases the lock within about 5 minutes of the new connection, before the 8 minutes of clicking on the new window's page run out.

Codex Plus writes a line to its output channel when it starts clicking Retry on the open-in-another-app notice. When the page confirms that the notice is gone, Codex Plus logs how many times it clicked Retry. It also logs when it gives up after 48 clicks.

## See also

- [Codex conversations in the session list](session-list.md)
- [Show Status and what runs in the background](status.md)
