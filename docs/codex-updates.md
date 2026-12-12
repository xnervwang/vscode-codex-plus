# Codex's updates

`codexPlus.manageCodexUpdates` is off by default. When it is on, Codex Plus takes over Codex updates from VS Code and installs a newer version only if the patch applies to it. On each machine that runs Codex (the remote one, in a remote window), the first time you start a version of Codex Plus that has this feature, a notification asks you to choose "Manage Updates" or "Keep Automatic Updates". If you close it without choosing, the setting stays off and Codex Plus does not ask again on that machine.

## Turning it on

When you turn the setting on, Codex Plus reinstalls the version of Codex you already have. VS Code marks that version as pinned and skips Codex during automatic updates.

## How Codex Plus checks

Codex Plus automatically checks the VS Code Marketplace at most once every 4 hours across all windows on that machine, and once more after Codex Plus itself is updated. The check considers only versions your VS Code can run that are built for the same platform (operating system and processor) as your installed version of Codex. It includes pre-releases only if your installed version is a pre-release.

To try the patch on a newer version, Codex Plus downloads only the parts of that version's package that contain the files the patch changes, or the whole package from a server that does not send parts. For Codex 26.1209.22210, that was about 6 MB of a 452 MB package. For these checks Codex Plus contacts only the VS Code Marketplace, with the same kinds of requests VS Code makes when it updates extensions: a query for Codex's versions and a download of all or part of the package.

Before installing the newer version, Codex Plus tries the patch on that version's files the same way it would after installation. If the patch applies, Codex Plus installs the newer version, keeping it pinned, and asks you to reload the window. If the patch does not apply, Codex stays at its installed version. For each newer version the patch does not apply to, a notification says once that the version waits for a Codex Plus release that supports it.

## Updating Codex yourself

You can update Codex manually at any time, and Codex Plus will not roll it back. If you check "Auto Update" for Codex in the Extensions view, Codex Plus turns off `codexPlus.manageCodexUpdates` and notifies you.

## Turning it off

Turning `codexPlus.manageCodexUpdates` off leaves Codex at its installed version. A notification says that Codex Plus no longer manages Codex's updates; it has a button that shows Codex in the Extensions view. To resume VS Code's automatic updates, right-click Codex in the Extensions view and check "Auto Update".

## Checking now

`Codex Plus: Check for Codex Updates` checks immediately and offers to turn `codexPlus.manageCodexUpdates` on if it is off. A line in `Codex Plus: Show Status` says whether the setting is off or, if enabled, gives the installed Codex version and says whether a newer version is waiting.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.manageCodexUpdates` | `false` | Codex Plus updates Codex in place of VS Code, only to a version the patch applies to |

## See also

- [Uninstall](uninstall.md), for what happens to the pin
- [Patching Codex](patch.md)
