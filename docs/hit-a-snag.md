# "ChatGPT hit a snag"

If part of Codex's page code fails to load, Codex replaces the whole page with "ChatGPT hit a snag", and the page's retry button cannot bring your conversation back. Codex Plus reloads the page in the same tab or in Codex's sidebar and returns you to the conversation.

Codex loads parts of its page as it needs them. When one of them fails to load, Codex's error boundary (the React component that catches the error) replaces the whole page with "ChatGPT hit a snag". For the lifetime of the page, the browser that runs it remembers that this part failed to load. The page's own retry button cannot bring the conversation back. Reloading the page from its own script leaves it empty.

## What Codex Plus does

The page script recognizes the "ChatGPT hit a snag" page by the two properties React passes to the component that shows it: the error and a function that resets the error boundary. The script reports only an error that says a module failed to load. The extension host waits two seconds for the cause of the load failure to clear, then sets the page's HTML again.

VS Code builds a new page in place. The tab keeps its position and nothing else comes to the front. Codex's sidebar has no tab, but it gets a new page the same way.

In a tab, the new page opens where the tab was first opened: for a tab opened with Codex's New button, a new conversation page. If the tab showed a different conversation when the page broke, Codex Plus sends the new page there once Codex's code is running in it.

If the first message on the old page had just started a conversation, Codex Plus also waits until Codex has started working on that first message before sending the new page there. Codex Plus does not send the new page to a conversation that Codex created in advance if no one has sent a message to it. Once you start a conversation on the new page in the tab, Codex Plus no longer sends that page to the old conversation.

### How often, and what is logged

Codex Plus counts reloads separately for each tab and for the sidebar. After two reloads of a page in ten minutes, it leaves that page as it is. If you close the tab and reopen the conversation, it gets a new page.

When a page reports the load failure, Codex Plus writes a line to its output channel naming the file Codex could not load, another once it has loaded the page again, and a third if it then sends the new page to a conversation.

## See also

- [Tabs](tabs.md)
- [Show Status and what runs in the background](status.md)
