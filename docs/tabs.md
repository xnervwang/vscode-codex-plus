# Tabs

You can open a Codex conversation in an editor tab using the Codex button on the editor's tab bar, `New in tab` in Agent Plus's [session list](session-list.md) or Codex's `New Codex Agent` command. Each Codex tab shows its conversation title and a status dot on its logo. After the window reconnects to a remote machine, Codex Plus reopens any Codex tabs VS Code did not restore.

![A Codex tab with its dot and title, and the hover of Codex Plus's tab bar button](../images/shots/tabs.png)

## Opening a conversation in a tab

The Codex button on the editor's tab bar and New in tab in Agent Plus's session list open a new Codex conversation in a tab. They use an editor group holding only Codex tabs if one exists, otherwise a group holding any Codex tab, otherwise the first group (the main editor area). They never open a new split.

With the [patch](patch.md) in effect, the tab bar shows Codex Plus's button instead of Codex's own. It opens what `codexPlus.tabBarButton` specifies: `tab` by default, or `sidebar`. Its hover says *New Codex Conversation in a Tab* or *Open Codex Sidebar* to match. VS Code takes that hover from the command's title in the extension's `package.json`, so the patch adds a condition to Codex's `package.json` that hides Codex's button while this extension's is shown. The button appears once the window has been reloaded after the patch is written.

The patched `Codex: New Codex Agent` command opens a new conversation in a separate tab each time you run it, including when you click `New chat` on a Codex page in an editor tab. The patch gives each tab's address, the URI VS Code opens it on, a unique `#…` ending, just as Codex Plus's tab bar button and `New in tab` in Agent Plus's session list do.

If you turn off `codexPlus.enabled` or run `Codex Plus: Remove the Patch from Codex`, Codex reuses the same address, so VS Code brings the tab already open at that address, with its conversation, back to the front. This is a Codex bug: [openai/codex#15807](https://github.com/openai/codex/issues/15807).

### Commands

In the Command Palette, you can choose `Codex Plus: New Codex Conversation in a Tab` or `Codex Plus: New Codex Conversation in the Sidebar`. `Codex Plus: Open Codex` opens a new conversation in an editor tab by default. If you change `codexPlus.tabBarButton` from its default of `tab` to `sidebar`, the command opens the new conversation in Codex's sidebar. This command doesn't bring an open conversation to the front. To return to one, select it in the session list.

## Dots, titles and the tab menu

The dot on a Codex tab's logo matches Claude Code Plus's dots in colour and size. The tab shows a green dot while a turn runs, a green ring when only work started by the conversation is still running, and a red dot while the conversation waits for your permission or answer. If a turn adds a question for you to the conversation's work plan after your last message, both the tab and the conversation's row in Agent Plus's session list show the red dot once that turn ends. A stopped conversation keeps Codex's own logo with no dot.

The tab title follows the conversation name in Codex, including when you start the conversation in a tab. While you have an unread reply, the title ends with an envelope (📩). In a light theme you see the plain envelope's text form (✉︎). A conversation that [supervises others](supervisor.md) has a crown (👑) after its title, before any envelope. Both marks appear only on screen and are not part of the conversation name.

Rename opens without the envelope and does not save one you type into the new name. When the tab bar cannot fit the whole title, VS Code cuts off the end, including the envelope. Agent Plus's session list draws the envelope separately, so it stays visible there.

### The tab menu

Codex and Claude Code tabs both have Rename and Mark as Unread in their right-click menus; on a Codex tab, both commands act on the conversation in the tab you right-clicked, even if another tab is in front. Conversation groups are kept by Agent Plus's session list. You need the patch for the dots, titles and tab bar button.

In an editor tab, you can also right-click the Codex conversation page and choose Rename or Mark as Unread. Both commands act on the conversation in the front tab. Neither command appears in the Command Palette.

## Reopening tabs

Codex Plus reopens tabs that VS Code did not restore after a reconnect. The status bar reports how many for ten seconds, as Claude Code Plus does. `codexPlus.reopenDroppedTabs` turns this off. After a window reload, VS Code restores Codex tabs. If you open a tab with the Codex Plus tab bar's New button, New in tab in Agent Plus's session list, or Codex's New Codex Agent, Codex shows an empty conversation in the restored tab. Codex Plus remembers which conversation the tab showed and reopens it in the same tab with its name.

VS Code builds a restored Codex tab's page only when the tab is shown, so a conversation in a background tab gets no [wake-ups](wake-ups.md) or notices until you click it. If the tab is not shown within about 30 seconds of the window starting, Codex 26.1212 and earlier replace its page with one titled `Codex could not start` and show the error message `Codex could not start its user interface.`; Codex Plus then restores the original page. From 26.1215, Codex instead shows the message `Codex is taking longer than expected to start.` and leaves the page as it is. When you click the tab, its page starts and shows the conversation.

If you turn on `codexPlus.loadRestoredTabs` (off by default), Codex Plus briefly shows each restored background Codex tab when the window starts, then brings back the tab you had in front.

### Ctrl+Shift+T

In a window with Agent Plus's session list, Ctrl+Shift+T (Cmd+Shift+T on a Mac) reopens the last conversation you closed, whichever agent it belongs to; `codexPlus.reopenClosedSessionShortcut` has no effect there. In a window without the list, Codex Plus reopens the conversation if the last tab you closed was a Codex tab, or runs VS Code's `Reopen Closed Editor` after any other tab. You can turn off the Codex Plus shortcut with `codexPlus.reopenClosedSessionShortcut`.

In the Command Palette, `Codex Plus: Reopen Closed Codex Conversation` takes you back to the Codex conversation you last closed in a tab. If there is none to reopen, it runs VS Code's `Reopen Closed Editor`.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.tabBarButton` | `tab` | What the Codex button on the tab bar opens: `tab` or `sidebar` |
| `codexPlus.reopenDroppedTabs` | `true` | Reopens the Codex tabs VS Code did not restore after a reconnect |
| `codexPlus.loadRestoredTabs` | `false` | Shows each restored background Codex tab briefly when the window starts |
| `codexPlus.reopenClosedSessionShortcut` | `true` | Ctrl+Shift+T reopens the Codex conversation closed last, in a window without Agent Plus's session list |

## See also

- [A conversation open elsewhere](open-elsewhere.md)
- ["ChatGPT hit a snag"](hit-a-snag.md)
- [Codex conversations in the session list](session-list.md)
- [Codex renaming its conversation](renaming.md)
