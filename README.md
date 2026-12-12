# Codex Plus

Codex Plus is a VS Code extension for Codex, OpenAI's VS Code extension (extension ID `openai.chatgpt`). It lists your Codex conversations in [Agent Plus's session list](#the-session-list) and adds a [work plan](#work-plan) for each conversation to Agent Plus's Work plan view. Agent Plus is Codex Plus's companion extension. In Codex, the conversation page shows [times](#times-and-turn-figures) and a [rail of your own messages](#the-rail-of-your-messages). The message box gets a [context meter](#the-context-meter). Codex Plus also adds [chimes](#chimes-and-waiting-for-your-permission) and [tab dots](#tabs).

![A Codex conversation beside its work plan in Agent Plus](images/codex-plus-work-plan.png)

## Getting started

1. Install Codex Plus. VS Code installs Agent Plus along with it. To install from `.vsix` files instead, see [Install](docs/install.md#install).
2. When Codex Plus starts, it installs the work plan plugin into Codex and edits Codex's installed files without asking. This README calls the file edit "the patch". When Codex asks whether to trust the plugin's hooks (scripts Codex runs at set points, such as when you send a message or when Codex has finished working on it), trust them. You can also do this later in Codex: Settings > Hooks. When Codex Plus offers to reload the window, reload it.
3. After the reload, you can find your Codex conversations in three places in Agent Plus: the session list in the Conversations sidebar, the Work plan view, and the Conversations view in the panel. In a Codex conversation, you see the time above every message, a rail of your own messages at the right edge, and an information button, a note button and a context meter in the message box's toolbar. A coloured dot appears on a Codex tab's logo while its conversation is working, has a reply you have not read, or waits for your permission.
4. To turn things off, `Codex Plus: Turn Off` stops drawing what Codex Plus adds to Codex's page and tabs. Agent Plus's token mode (`agentPlus.tokenMode`) decides which features may add text to what Codex sends the model. Set it to Interface features to stop Codex Plus adding anything to what Codex sends the model. `Codex Plus: Remove the Patch from Codex` puts Codex's own files back. All three are in [Turning it all off](docs/install.md#turning-it-all-off).

`Codex Plus: Show Status` shows what is installed, what is patched and what is registered with Agent Plus.

## Features

Most of what Codex Plus draws in Codex's page, message box and tabs needs the patch.

### Work plan

Agent Plus's Work plan view shows a conversation's [work plan](docs/work-plan.md) as numbered rows with states such as `todo`, `doing`, `waiting` and `done`. Codex receives the plan with every message. The work plan plugin gives Codex tools to update the plan and reminds it to do so at the end of a turn and around compaction.

![Agent Plus's Work plan view for a Codex conversation, with done, to-do and parked rows](images/shots/work-plan.png)

### The brief and plan questions

Codex writes a [brief](docs/work-plan.md#the-brief) for each conversation with a summary and status. Click a conversation in Agent Plus's Conversations view to see its brief in the Answer view. Use the Answer view to [answer a question](docs/work-plan.md#answering-a-plan-question) Codex has put on a plan row; the Answer view posts your reply directly to the conversation as a user message and leaves any draft in the conversation's message box untouched.

![Agent Plus's Conversations view with a plan question, and the conversation's brief in the Answer view](images/shots/answer-view.png)

### The plan bar

The [plan bar](docs/conversation.md#the-plan-bar) above Codex's message box counts the plan's open rows by state and shows how many need your answer. Click the bar to open the conversation's plan in Agent Plus. Clicking "N to decide" takes you to the first question waiting for your answer.

![The plan bar: a bubble for each state with open rows and one question to decide](images/shots/plan-bar.png)

### Wake-ups

The model can set a [wake-up](docs/work-plan.md#wake-ups) with the work plan plugin's `set_wakeup` tool when you ask for one or before a long stretch of work. While the conversation is idle, Codex Plus sends the wake-up's prompt at the interval the model chose (every 5 minutes by default). Each conversation can have at most one wake-up and receives its prompts only while open in this VS Code window. The wake-up expires seven days after it was set. To remove it sooner, click the Remove button in the [Agent map](#the-agent-map).

![The Agent map with a wake-up's card opened to its whole prompt](images/shots/wake-up.png)

### Renaming the conversation

Your Codex conversation can rename itself with `set_title` when you ask for a new title, when the work is clear but the title is still a placeholder or the opening words of your first message, or when the work has moved on and the title no longer fits. Like `set_wakeup`, `set_title` is a tool of the work plan plugin's [MCP server](docs/work-plan.md#work-plan) and needs no sandbox approval. It answers the model within about 15 seconds (at most about 25) with the title Codex Plus set, which may be shorter than requested or lack the marks Codex Plus adds to titles, such as the envelope for an unread reply; if Codex Plus did not rename the conversation, the answer says why. With no Codex Plus window open, it reports that the title did not change. See [renaming the conversation](docs/work-plan.md#renaming-the-conversation).

### Messages between conversations

With Agent Plus, a Codex conversation can message another conversation in any VS Code window on the same machine. Claude Code conversations can take part through Claude Code Plus, and OpenCode conversations through OpenCode Agent Plus. See [messages between conversations](docs/work-plan.md#messages-between-conversations) and [how such a message looks](docs/conversation.md#messages-from-other-conversations).

### Supervising other conversations

With Codex Plus, you can use Claude Code Plus's Supervisor panel to pick a Codex conversation as your supervisor and tick the Claude Code, Codex or OpenCode Agent Plus conversations it looks after for you; a crown appears after the supervisor's title on its tab and in Agent Plus. At the start of each turn, the supervisor gets a list showing how each conversation it looks after stands; it can read a conversation's latest reply and pass your words on as your own message to a conversation it leads. You need Claude Code Plus installed on the machine where Codex runs, and your supervisor conversation must be open in a VS Code window running Claude Code Plus. See [supervising other conversations](docs/work-plan.md#supervising-other-conversations).

### Your time zone

When Codex runs on another machine, the work plan plugin tells Codex [your time zone](docs/work-plan.md#your-time-zone), that machine's time zone and the current time. The plugin skips this message if Codex's own page has already told Codex your time zone since the last compaction. You can turn the time zone message off with `codexPlus.tellCodexYourTimeZone`.

### The session list

Open Conversations in the activity bar to find this workspace's Codex conversations alongside conversations from your other installed agents. [Agent Plus](https://github.com/xnervwang/vscode-agent-plus) is installed with Codex Plus and provides the shared list, which Claude Code Plus and OpenCode Agent Plus also use. This list replaces the one that used to be in the Codex Plus sidebar.

Agent Plus manages groups, pins, title colours, read and unread marks, Recently closed, search and the agent filter. Its `agentPlus.sessions.*` settings cover features such as automatic archiving and deletion after a set number of days. See [The session list](docs/session-list.md) for Codex status dots, unread replies, goals and conversation actions.

### Tabs

With the patch, [Codex Plus's tab bar button](docs/tabs.md) replaces Codex's and opens a new conversation in a tab, or opens Codex's sidebar if `codexPlus.tabBarButton` is set to `sidebar`. Each Codex tab uses the conversation name as its title and adds an envelope to the title when there is an unread reply. The tab's logo shows the same status dot as the conversation's row in Agent Plus's session list. Ctrl+Shift+T (Cmd+Shift+T on a Mac) reopens the conversation from the last Codex tab you closed.

Codex Plus reopens any Codex tabs that VS Code did not restore after VS Code reconnects to the remote machine. Codex sometimes reports that a conversation is [open in another app](docs/codex-page.md#a-conversation-open-in-another-app), including after a window reload. Codex Plus clicks the notice's Retry button for you for up to two minutes. If Codex replaces a page with "ChatGPT hit a snag" because part of the page [failed to load](docs/codex-page.md#a-page-that-could-not-load-codexs-code), Codex Plus loads the page again in the same tab.

![A Codex tab with its dot and title, and the hover of Codex Plus's tab bar button](images/shots/tabs.png)

### Times and turn figures

[Times above messages and replies](docs/conversation.md#times-above-messages-and-replies) use your time zone. Beside each reply's time, you see the turn's share of the context window, the model and the effort. If Codex shows no "Worked for" time for the turn, its duration appears there too. When Codex's own row for the current tool call is out of view, the [row below the message box](docs/conversation.md#the-row-below-the-message-box) shows the call. It also shows how many commands Codex started are still running.

![A time above each message, and above a reply its context share, model and effort](images/shots/reply-figures.png)

### The model and effort of each conversation

You can pick the model and reasoning effort from the menu in Codex's message box. Your choices apply only to that conversation; your other conversations keep their own model and effort. Codex remembers both for each conversation when you reload the window or restart VS Code.

On its own, Codex writes to `config.toml` when you pick a model: it saves the model in `model` and the effort shown beside it in `model_reasoning_effort` as the defaults for new conversations. Codex Plus stops that write. If you turn off `codexPlus.enabled`, Codex writes your choices to `config.toml` again.

New conversations start with the model and effort in `config.toml`. To change those defaults, edit `model` and `model_reasoning_effort` in that file. If you pick a model on a new conversation's page before you send its first message, that conversation uses the model you picked.

### The rail of your messages

The [rail at the right edge of the conversation](docs/conversation.md#the-rail-of-your-messages) shows each of your messages by its time and opening words. It also marks where Codex compacted the context. You can filter the list or step through it with the arrow keys or `,` and `.`. Click a row to scroll to that message. [Your messages](docs/conversation.md#your-messages-and-hook-prompts) have a bar along their leading edge in the theme's focus colour. When a Stop hook sends a prompt to continue a turn, Codex Plus folds the prompt into one dim line.

![The rail's list of your messages, with one row's time and text in a box beside it](images/shots/navigation.png)

### Links to your other conversations

Codex Plus turns a reply's mention of another of your conversations into a [link to that conversation](docs/conversation.md#links-to-your-other-conversations). It recognises the whole title, written plainly or between `「` and `」`, and the conversation's ID. Hover over the link to see the title, agent, first 8 characters of the ID and how long ago the conversation was active. Click to open the conversation through Agent Plus. Agent Plus supplies the conversations that replies can link to, from every agent it knows, including Claude Code.

### Images in replies

Codex's VS Code panel shows [images in replies](docs/conversation.md#images-in-replies) when the reply links to an image using an absolute local path, a `file://` URL or a `data:` URL. With `codexPlus.replyImages` on (the default), the work plan plugin tells the model that the panel can show images. It asks the model to save a PNG or SVG in the conversation's folder and link to its absolute path.

The patch replaces Codex's thumbnails (up to 10rem high) with images at their own size. It scales them down as needed to fit within 640 by 480 pixels and 70% of the panel's height. The patch shows web images as plain links without fetching them.

![A Codex reply showing a bar chart the model saved as a PNG file](images/shots/images-in-replies.png)

### The information button

The [information button](docs/message-box-toolbar.md#the-information-button) in Codex's message box toolbar shows the conversation's thread ID, this window's Codex app-server process ID, the folder, the conversation log and its size, context window use, tokens used, the account and the token mode. Click a value to copy it.

![The information box: thread, title, folder, rollout, model, context, tokens, account and token mode](images/shots/session-info.png)

### The context meter

The [context meter](docs/message-box-toolbar.md#the-context-meter) to the left of the model picker shows a ring and the share of the context window in use; Codex's own meter stays hidden while this one is visible.

Hover over the meter to see which context window it uses, how many tokens are in use and how many are free. The tooltip also shows the compaction threshold, how far you are from it, the conversation's token counts and how many tokens the work plan has added since the last compaction. Click the meter to compact the conversation as `/compact` does. Your draft stays unchanged in the message box.

![The context meter's hover: the window, what is in it, where Codex compacts, the conversation's tokens and the work plan's share](images/shots/context-meter.png)

### The Agent map

The [Agent map](docs/message-box-toolbar.md#the-agent-map) is a pill in the message box's toolbar, like Claude Code's, that appears when a conversation has sub-agents, a wake-up or a goal, or while work it started is still running. Click the pill to open a dialog that lists the conversation and any work it left running. A card of work whose process ID Codex Plus found (see [CPU and disk](#cpu-and-disk)) has a Stop button. From the dialog you can also open a sub-agent in a tab, remove a wake-up or pause, resume or clear a goal.

![The Agent map with the conversation's own row, a detached command left running and a wake-up](images/shots/agent-map.png)

### Chimes and waiting for your permission

Codex Plus plays Claude Code Plus's three [chimes](docs/waiting-and-chimes.md#chimes) when a turn finishes, when the model asks a question and waits for your answer, and when Codex [waits for your permission](docs/waiting-and-chimes.md#waiting-for-your-permission); the note button beside the information button in the message box's toolbar turns them on or off. When Codex waits for permission, the conversation shows as waiting in Agent Plus's Conversations view, its tab has a red dot, and Agent Plus shows a VS Code notification that Codex itself does not.

### Token mode

Agent Plus's [token mode](docs/token-costs.md) (`agentPlus.tokenMode`) controls which features may add text to what Codex sends the model: the work plan, the time zone note, the conversation brief, wake-ups and notices when a detached command or a background Claude Code session (`claude --bg`) ends. The four modes are Interface features, Essential features, All features (the default) and Custom.

Nothing Codex Plus draws in VS Code is sent to the model. When a conversation's plan has open rows (rows not `done` or `dropped`), the first message that carries the plan includes those rows and explains the row states and how to change a row. The first message after each compaction does the same. Later messages include the open rows with a short header when the rows change. Time spent in a state does not count as a change. With no changes, a later message includes only one line with the counts of doing and waiting rows and the path of the file that holds the plan.

![Agent Plus's list of the four token modes](images/shots/token-mode.png)

### Codex's own list of skills

On each turn, Codex puts a [list of installed skills](docs/token-costs.md#codexs-own-list-of-skills) in the model's context. The default budget for the list is 2% of the model's context window. If `skills.max_context_tokens` is set in Codex's `config.toml`, Codex uses that value up to a maximum of 10k tokens. When `codexPlus.skillsListBudget` is nonzero, Codex Plus writes its value to `skills.max_context_tokens`. When `codexPlus.skillsListBudget` is 0 (the default), Codex Plus leaves `skills.max_context_tokens` unchanged. Codex leaves the skills named in `codexPlus.disabledSkills` out of the list and does not run them.

### Codex's updates

`codexPlus.manageCodexUpdates` is off by default. When it is on, Codex Plus takes over Codex updates from VS Code and installs a newer version only if the patch applies to it. On each machine that runs Codex (the remote one, in a remote window), the first time you start a version of Codex Plus that has this feature, a notification asks you to choose "Manage Updates" or "Keep Automatic Updates". If you close it without choosing, the setting stays off and Codex Plus does not ask again on that machine.

When you turn the setting on, Codex Plus reinstalls the version of Codex you already have. VS Code marks that version as pinned and skips Codex during automatic updates.

Codex Plus automatically checks the VS Code Marketplace at most once every 4 hours across all windows on that machine, and once more after Codex Plus itself is updated. The check considers only versions your VS Code can run that are built for the same platform (operating system and processor) as your installed version of Codex. It includes pre-releases only if your installed version is a pre-release.

To try the patch on a newer version, Codex Plus downloads only the parts of that version's package that contain the files the patch changes, or the whole package from a server that does not send parts. For Codex 26.1209.22210, that was about 6 MB of a 452 MB package. For these checks Codex Plus contacts only the VS Code Marketplace, with the same kinds of requests VS Code makes when it updates extensions: a query for Codex's versions and a download of all or part of the package.

Before installing the newer version, Codex Plus tries the patch on that version's files the same way it would after installation. If the patch applies, Codex Plus installs the newer version, keeping it pinned, and asks you to reload the window. If the patch does not apply, Codex stays at its installed version. For each newer version the patch does not apply to, a notification says once that the version waits for a Codex Plus release that supports it.

You can update Codex manually at any time, and Codex Plus will not roll it back. If you check "Auto Update" for Codex in the Extensions view, Codex Plus turns off `codexPlus.manageCodexUpdates` and notifies you.

Turning `codexPlus.manageCodexUpdates` off leaves Codex at its installed version. A notification says that Codex Plus no longer manages Codex's updates; it has a button that shows Codex in the Extensions view. To resume VS Code's automatic updates, right-click Codex in the Extensions view and check "Auto Update".

Uninstalling Codex Plus removes the pin it put on Codex, so VS Code can update Codex again during its automatic checks. If you uninstall Codex Plus in a VS Code window, the pin comes off when that window reloads, restarts its extensions or closes; if you uninstall it while VS Code is not running, the pin comes off the next time VS Code starts. VS Code keeps Codex at its installed version if you chose a specific version of Codex to install before Codex Plus began managing its updates or if you have since gone back to a version older than the one Codex Plus last installed.

`Codex Plus: Check for Codex Updates` checks immediately and offers to turn `codexPlus.manageCodexUpdates` on if it is off. A line in `Codex Plus: Show Status` says whether the setting is off or, if enabled, gives the installed Codex version and says whether a newer version is waiting.

### Show Status

[`Codex Plus: Show Status`](docs/status-and-load.md#show-status) writes a report to the Codex Plus output channel. The report shows what is installed, what is patched and what is registered with Agent Plus. It also reports the token mode, configured wake-ups and any commands Codex started that are still running.

### CPU and disk

Codex Plus [checks Codex's files for changes](docs/status-and-load.md#cpu-and-disk) every 3 seconds; when no files had changed, the median check took 0.23 ms across 12 runs on one machine. On Linux, VS Code windows on the same machine share a scan of `/proc` about every 12 seconds. The scan looks for processes that a conversation started during a turn and that are still running after that turn. A scan took 38.5 ms. Turning `codexPlus.enabled` off stops the scan.

## For developers

How Codex Plus is checked against each new Codex build, and the render check that draws Codex's real page with this extension's script in it, are in [CONTRIBUTING.md](CONTRIBUTING.md).
