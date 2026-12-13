# The work plan in Codex

In Agent Plus's [Work plan view](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md), you can see the numbered rows your conversation keeps across turns and compactions, with a state for each row. Codex Plus installs the work plan plugin in Codex. The plugin's hooks give the model the open rows with each message and remind it to keep the plan current; its [MCP server](#the-work-plan-plugin) gives Codex the tools to change the plan.

![Agent Plus's Work plan view for a Codex conversation, with done, to-do and parked rows](../images/shots/work-plan.png)

## The work plan plugin

The work plan needs the work plan plugin, which Codex Plus installs into Codex, and needs its hooks to be trusted. Codex changes rows with the plugin's `set_row` and `add_row` tools, and changes the [brief](#the-brief) with `set_summary` and `set_status`. These tools come from the plugin's MCP server, a process the plugin runs that offers Codex tools through the Model Context Protocol. Calling them needs no sandbox approval. If Codex edits the plan file directly, the edit is refused.

Agent Plus's Work plan view shows the plan, which Codex receives with every message. Each conversation's plan is a file, `<conversation ID>.json` (the thread ID the [information button](message-box-toolbar.md#the-information-button) shows), in the work plan plugin's data folder, `plugins/data/agent-work-plan-codex-plus/` in Codex's home folder (`~/.codex` unless you set another).

When a turn ends, Codex Plus writes `<conversation ID>.reply.json` in the same folder, even if your conversation has no plan yet. The file contains your last five messages, as many as a supervisor reads, and what Codex wrote after the last one. A supervisor conversation (see [A Codex conversation as supervisor](supervisor.md)) reads the file to see what yours last said. The file is deleted with your conversation.

## Trusting the plugin's hooks

Codex runs a plugin's hooks only after you trust them, and it runs them outside its sandbox. You need to trust the work plan hooks again for each new version of the plugin. When the hooks need your trust, Codex Plus opens a dialog titled "Trust the work plan hooks in Codex?" It shows how many hooks need your trust and how many of those have changed since you last trusted them.

`Trust them` records your trust in the same way as `Settings > Hooks` in Codex. `Show the hooks` opens a read-only document titled "Work plan hooks". It lists each hook's event, whether the hook is new or changed, and its command. It also explains what the plugin's scripts do at each event. The dialog then asks again. `Open Codex settings` opens Codex's sidebar, where you can trust the hooks yourself under `Settings > Hooks`. If the hooks that need trust change while the dialog is open, Codex Plus shows the new list without trusting any hooks.

You can open the same dialog at any time with `Codex Plus: Trust the Work Plan Hooks in Codex`. If you already trust all the hooks, the dialog says so.

When Codex Plus was called Codex Extras, its work plan plugin was in the `codex-extras` marketplace, and Codex kept your plans in `plugins/data/agent-work-plan-codex-extras` under `CODEX_HOME`. On the first launch of a post-rename build, Codex Plus moves your plans to `plugins/data/agent-work-plan-codex-plus`; for conversations that started before the move, it leaves a link at the old folder for a week. Codex Plus removes the old plugin and its marketplace entry, but carries over your setting if you had disabled the plugin. Codex keeps your trust under the plugin's marketplace name, so the move to `codex-plus` prompts Codex to ask you to trust the hooks again.

## Reminders and the offer of a plan

At the end of a turn, the plugin reminds Codex if any rows are still `doing` (in progress), if Codex hasn't updated the plan to reflect the turn, or if its last reply seems to ask you a question but Codex didn't record the question in a row during the turn and no row already shows that your answer is needed. Each reminder ends by asking Codex to answer you in the language it has been using with you.

Before automatic compaction, it reminds Codex to update `doing` rows when the context reaches 70% and 85% of the point where Codex compacts. Codex compacts at 90% of the model's context window, or at `model_auto_compact_token_limit` in Codex's `config.toml` when that is lower. After compaction, the plugin points Codex to the plan. For conversations that relay another model's replies word for word, you can set `codexPlus.workPlanQuietWhenReplyMatches` to a regular expression. When the latest reply matches, the plugin skips only the two reminders before compaction and the plan pointer, time-zone note and image notes after compaction.

If a conversation has no plan, Codex is offered one once, after your third message, in a turn of at least 25 tool calls. `codexPlus.workPlanOfferMinTurns` and `codexPlus.workPlanOfferMinToolCalls` set those two numbers. The work plan runs in All features (the default) and Essential features, and is off in Interface features. `codexPlus.workPlan` controls it only if you choose Custom for `agentPlus.tokenMode`. See [What it costs in tokens](token-costs.md).

## The brief

The brief is the conversation's summary and status. The work plan text sent with each message ends with a sentence asking Codex to write the status before its final reply. If a turn did work without writing the status, Codex is asked for it once at the end of that turn.

Codex is also asked for a summary when there is none, after a top-level plan row is added, removed or closed, and after compaction.

## Answering a plan question

Codex can put questions on rows of its work plan. You answer these plan questions in Agent Plus's [Answer view](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations-panel.md). Your answer goes straight to the conversation as a user message, leaving any draft in the conversation's message box untouched. If a turn is running, the model gets your answer with Codex's next call to it. If Codex cannot accept the message directly or declines it, the answer goes into the message box only if the box is empty and is then sent as if you had pressed `Enter`.

The answer goes to the conversation's Codex tab, or to Codex's sidebar when the sidebar shows the conversation. The Answer view says whether the answer was sent, left as a draft, or refused because the box held a draft of yours. Codex Plus does not deliver the answer while Codex waits for you to approve a tool, make a choice or answer a question Codex asked. This needs the [patch](patch.md). Without the patch, the answer stays in the Answer view.

![Agent Plus's Conversations view with a plan question, and the conversation's brief in the Answer view](../images/shots/answer-view.png)

## Writing about a row

Click the pen button at the end of any row in Agent Plus's Work plan view to bring the plan's Codex conversation to the front. If neither a tab nor Codex's sidebar in the current window shows that conversation, Codex Plus opens it in a tab first. Codex Plus appends `About row N (title): ` (with the row's number and title) to any text already in the message box. When VS Code's display language is Chinese, the prefix is `关于第 N 行（标题）：`. Finish writing in the conversation and send the message when you're ready.

If Codex Plus cannot insert the prefix into the message box or cannot tell whether it got there, Agent Plus copies the prefix to the clipboard and shows a notification explaining why. Paste it into the conversation's message box. Clicking the row itself when it asks you a question still opens that question in Agent Plus's Answer view.

## Python

The work plan plugin's hooks and MCP server need Python 3.7 or later. On Windows, the install tries `py -3`, `python` and `python3` in that order; elsewhere, it tries `python3` then `python`. It writes the first one that answers into the installed plugin. Each install starts fresh, so it can find Python if you installed it since the last one.

If the installer cannot find Python, it installs the plugin without its hooks, MCP server or four skills (instructions for keeping the work plan, messaging other conversations, renaming the conversation and acting as a supervisor). The work plan then stays empty, and no turn runs a hook that would fail.

A line above the plan in Agent Plus's Work plan view, and `Codex Plus: Show Status`, report the missing Python and the commands tried. As in Claude Code Plus, that line shows the problem to fix first: an installation failure (click to retry), missing Python (click to download it or install again), or untrusted hooks (click to trust them). The line goes once that problem is fixed.

On Windows, clicking that line fetches python.org's embeddable build (11 MB) into this extension's own storage, checks it against a recorded SHA-256, and installs the plugin again. The download is also offered once per version of that build at start-up, as Claude Code Plus offers it. It does not install anything system-wide. It fetches nothing before you press a button.

Elsewhere, install Python 3 and click the line, or run `Codex Plus: Install the Work Plan Plugin into Codex`. python.org publishes an embeddable build for Windows only.

## Stopping the plugin

`Codex Plus: Stop Loading the Work Plan Plugin` keeps the plugin, its marketplace entry (`codex-plus` in Codex's `config.toml`) and the trust you gave its hooks. It sets `enabled = false` under `[plugins."agent-work-plan@codex-plus"]` in `config.toml`, so Codex does not load it. Run `Codex Plus: Install the Work Plan Plugin into Codex` to load it again; the install at start-up does not do that. Uninstalling this extension instead removes all three, as [Uninstall](uninstall.md) describes.

The Interface features token mode, set with `agentPlus.tokenMode` or from Agent Plus's token mode entry in the status bar, makes the work plan, brief, time zone and [wake-ups](wake-ups.md) add nothing. Codex is set not to load the plugin, as with Stop Loading. Any other mode loads it again unless you stopped loading it yourself.

## When Agent Plus takes over

Agent Plus, a separate extension, records its takeover of the work plan plugin in `~/.agent-plus/switch.json`; Codex Plus reads this file but never writes to it. When the `codex` part has a state other than `legacy`, Codex Plus leaves `agent-work-plan@codex-plus` in Codex: it does not install the plugin at start-up, repair it, register it again, or remove it.

After takeover, `Codex Plus: Install the Work Plan Plugin into Codex`, `Codex Plus: Trust the Work Plan Hooks in Codex`, and `Codex Plus: Stop Loading the Work Plan Plugin` take no action and show a notice that Agent Plus manages the plugin. Switching token modes no longer affects whether Codex loads the plugin. Codex Plus leaves requests from its Codex conversations to message another conversation or act as a supervisor to Agent Plus, without confirming or handling them itself.

Changes to `~/.agent-plus/switch.json` take effect within a minute without reloading the window. `Codex Plus: Show Status` shows when Agent Plus has taken over the plugin. The session list, the tabs and the rest of what Codex Plus adds to Codex's pages keep working as before.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.workPlan` | `true` | The work plan; used only while `agentPlus.tokenMode` is Custom |
| `codexPlus.workPlanOfferMinTurns` | `3` | Your messages before a conversation without a plan is offered one |
| `codexPlus.workPlanOfferMinToolCalls` | `25` | Tool calls one turn must make before that offer |
| `codexPlus.workPlanQuietWhenReplyMatches` | `""` | A regular expression; a matching reply silences what the plugin says around a compaction |
| `codexPlus.conversationBrief` | `true` | The brief and the requests for it; used only while `agentPlus.tokenMode` is Custom |

`codexPlus.workPlan`, `codexPlus.workPlanOfferMinTurns`, `codexPlus.workPlanOfferMinToolCalls`, `codexPlus.workPlanQuietWhenReplyMatches`, `codexPlus.conversationBrief` and `codexPlus.tellCodexYourTimeZone` are user settings only. Every window and every `codex` run reads them from one file under `CODEX_HOME`; VS Code ignores their workspace or folder values.

## See also

- [Work plan](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md), in Agent Plus
- [Conversations panel](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/conversations-panel.md), in Agent Plus, for the Answer view and the brief
- [The plan bar](plan-bar.md)
- [Wake-ups](wake-ups.md)
- [Codex renaming its conversation](renaming.md)
- [What it costs in tokens](token-costs.md)
