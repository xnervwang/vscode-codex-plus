# Patching Codex

Almost everything Codex Plus adds to your Codex conversation page, message box and tabs needs the patch. The patch is an edit Codex Plus makes at start-up to four installed Codex files: `out/extension.js`, `webview/index.html`, `package.json` and one page code file under `webview/assets`. Reload the window after Codex Plus writes the patch to see the additions on the page. Until then, the page keeps running the script it was built with.

## When Codex Plus patches Codex

At start-up, what happens depends on the state of Codex's files:

- This Codex Plus build's patch: nothing happens.
- An older Codex Plus build's patch: it is written over without asking, then a reload is offered.
- Codex's own files, never patched: they are patched without asking, then a reload is offered.
- Codex's own files after `Codex Plus: Remove the Patch from Codex`: they stay untouched until you run `Codex Plus: Turn On` or `Codex Plus: Toggle On/Off` to put the patch back. Codex Plus remembers the removal.

The patch is written once, into the Codex that every window on this machine loads. Only the window that wrote it offers a reload. If Codex was already running in another window, that window offers a reload once, the next time it gets focus. Until then, it runs Codex's own code without this extension's additions.

![The notification that Codex is patched, with its Reload Window button](../images/shots/patch-reload-prompt.png)

In Restricted Mode nothing is installed into Codex, Codex is not patched, no file is written, and no archived conversation is deleted.

## After Codex Plus is updated

After an update, each window running Codex Plus says which version is now installed and offers to reload; until you reload the window, it runs the earlier version.

A new build of Codex Plus usually changes what the patch writes into Codex, leaving an older copy in Codex's files. Codex reads `out/extension.js` and `webview/index.html` when its extension starts and when it builds a page. Each page it builds loads the patched message-folding file under `webview/assets`. VS Code reads Codex's `package.json` when a window loads. A reload helps only after the new copy is written. A few seconds after the new build starts, it writes the new copy over the old one and offers one more reload.

## A Codex version not supported yet

Codex ships a new build about every week. `Codex Plus: Show Status` tells you whether this release of Codex Plus was checked against your installed Codex build. Codex Plus patches an unchecked build if it finds the one place in Codex's code it cannot do without. If that is missing, the patch leaves Codex untouched and the status says so. A warning also says that this Codex version is not supported yet, in VS Code's display language (English, Simplified Chinese or Traditional Chinese); its Show Details button runs `Codex Plus: Show Status`.

If Codex Plus skips any [optional groups](#optional-parts-of-the-patch) or cannot add the [script tag](#the-script-tag-in-codexs-page), it shows one warning for each combination of Codex version and missing parts. The warning says Codex Plus does not fully support this Codex version yet and names what is paused. This warning has the same Show Details button.

### Optional parts of the patch

The other places it edits come in optional groups: a group goes in whole, or is skipped when one of its places is missing, and the other groups still go in. `Codex Plus: Show Status` and the Codex Plus output channel name each skipped group and say what stops working without it.

If only the edit that sets the line count for folding long user messages cannot be applied, Codex Plus applies the rest of the patch without a warning. Codex folds long user messages at its default of 20 lines.

### The script tag in Codex's page

Codex Plus adds a script tag to Codex's page only after it has patched Codex's extension code. If the tag cannot be added to the page, the patch to Codex's extension code stays in place. Then you see none of the elements Codex Plus draws inside Codex's pages, and you hear no chimes. The dots on Codex's tabs and the notices that a conversation is waiting for you still work.

## Turning the additions off

`Codex Plus: Turn Off`, `Codex Plus: Toggle On/Off`, and turning off `codexPlus.enabled` stop drawing the times, rail, colouring, chimes, buttons, context meter in the message box's toolbar, row below the message box, dots on tab logos, and envelopes after tab titles. Codex is not patched or kept patched, but a patch already applied stays in Codex's files. Turning the additions off does not change their settings. Your choices return when you turn them back on.

Turning the additions on or off shows no notification, as in Claude Code Plus. After `Codex Plus: Remove the Patch from Codex`, `Codex Plus: Turn On` and `Codex Plus: Toggle On/Off` put the patch back and offer a reload.

Neither `Codex Plus: Turn Off` nor `codexPlus.enabled` controls the [work plan](work-plan.md) or Agent Plus's session list, which has its own settings starting with `agentPlus.sessions`. In Custom mode, `codexPlus.workPlan` controls the work plan; in the other modes, `agentPlus.tokenMode` decides whether it runs (see [What it costs in tokens](token-costs.md)).

## Removing the patch

`Codex Plus: Remove the Patch from Codex` restores Codex's `out/extension.js`, `webview/index.html`, `package.json` and the patched message-folding file under `webview/assets`. Uninstalling this extension also restores those files. Reload the window afterwards.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.enabled` | `true` | Turns all of Codex Plus's additions to Codex on or off, and whether Codex is patched |

## See also

- [Getting started](getting-started.md)
- [Show Status and what runs in the background](status.md)
- [Uninstall](uninstall.md)
- [Known limits](known-limits.md)
