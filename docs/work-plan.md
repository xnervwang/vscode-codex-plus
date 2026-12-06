# The work plan, wake-ups and your time zone

## Work plan

Codex conversations appear in Agent Plus's Work plan, Conversations and Answer views. [Agent Plus's README](https://github.com/xnervwang/vscode-agent-plus) says what each view shows. Each conversation can have a work plan: numbered rows, each with a state. Open rows are `discussing`, `todo`, `doing`, `waiting` or `parked`; closed ones are `done` or `dropped`. Codex keeps the plan across turns (one message of yours and Codex's work on it) and compactions (when context fills up and Codex replaces the conversation so far with a summary).

Agent Plus's Work plan view shows the plan, which Codex receives with every message. Each conversation's plan is a file, `<conversation ID>.json` (the thread ID the [information button](message-box-toolbar.md#the-information-button) shows), in the work plan plugin's data folder, `plugins/data/agent-work-plan-codex-extras/` in Codex's home folder (`~/.codex` unless you set another).

When a turn ends, Codex Plus writes `<conversation ID>.reply.json` in the same folder, even if your conversation has no plan yet. The file contains your last five messages, as many as a supervisor reads, and what Codex wrote after the last one. A supervisor conversation (see [Supervising other conversations](#supervising-other-conversations)) reads the file to see what yours last said. The file is deleted with your conversation.

![Agent Plus's Work plan view for a Codex conversation, with done, to-do and parked rows](../images/shots/work-plan.png)

The work plan needs the work plan plugin, which Codex Plus installs into Codex, and needs its hooks to be trusted. Codex changes rows with the plugin's `set_row` and `add_row` tools, and changes the brief with `set_summary` and `set_status`. These tools come from the plugin's MCP server, a process the plugin runs that offers Codex tools through the Model Context Protocol. Calling them needs no sandbox approval. If Codex edits the plan file directly, the edit is refused.

At the end of a turn, the plugin reminds Codex if any rows are still `doing` (in progress), if Codex hasn't updated the plan to reflect the turn, or if its last reply seems to ask you a question but Codex didn't record the question in a row during the turn and no row already shows that your answer is needed. Each reminder ends by asking Codex to answer you in the language it has been using with you. Before automatic compaction, it reminds Codex to update `doing` rows when the context reaches 70% and 85% of the point where Codex compacts. Codex compacts at 90% of the model's context window, or at `model_auto_compact_token_limit` in Codex's `config.toml` when that is lower. After compaction, the plugin points Codex to the plan. `codexPlus.workPlanQuietWhenReplyMatches`, a regular expression, keeps these reminders quiet when the latest reply matches it, for conversations that relay another model's replies word for word.

If a conversation has no plan, Codex is offered one once, after your third message, in a turn of at least 25 tool calls. `codexPlus.workPlanOfferMinTurns` and `codexPlus.workPlanOfferMinToolCalls` set those two numbers. `codexPlus.workPlan` turns the work plan off.

### The brief

The brief is the conversation's summary and status. The work plan text sent with each message ends with a sentence asking Codex to write the status before its final reply. If a turn did work without writing the status, Codex is asked for it once at the end of that turn.

Codex is also asked for a summary when there is none, after a top-level plan row is added, removed or closed, and after compaction. Clicking the conversation in Agent Plus's Conversations view shows its brief in the Answer view. `codexPlus.conversationBrief` turns off the brief and these requests.

### Answering a plan question

Codex can put questions on rows of its work plan. You answer these plan questions in Agent Plus's Answer view. Your answer goes straight to the conversation as a user message, leaving any draft in the conversation's message box untouched. If a turn is running, the model reads your answer the next time Codex calls it during that turn. If Codex cannot accept the message directly or declines it, the answer goes into the message box only if the box is empty and is then sent as if you had pressed `Enter`.

The answer goes to the conversation's Codex tab, or to Codex's sidebar when the sidebar shows the conversation. The Answer view says whether the answer was sent, left as a draft, or refused because the box held a draft of yours. This needs the patch. Without the patch, the answer stays in the Answer view.

### Writing about a row

Click the pen button at the end of any row in Agent Plus's Work plan view to bring the plan's Codex conversation to the front. If neither a tab nor Codex's sidebar in the current window shows that conversation, Codex Plus opens it in a tab first. Codex Plus appends `About row N (title): ` (with the row's number and title) to any text already in the message box. When VS Code's display language is Chinese, the prefix is `关于第 N 行（标题）：`. Finish writing in the conversation and send the message when you're ready.

If Codex Plus cannot insert the prefix into the message box or cannot tell whether it got there, Agent Plus copies the prefix to the clipboard and shows a notification explaining why. Paste it into the conversation's message box. Clicking the row itself when it asks you a question still opens that question in Agent Plus's Answer view.

## Wake-ups

A wake-up sends a message to an idle conversation every few minutes so unfinished work can continue without you. It works like Claude Code's periodic alarm. The model sets one with the work plan plugin's tool `set_wakeup` when you ask for a wake-up or before a long stretch of work. It gives the tool a prompt of up to 4,000 characters and an interval of 1 to 1,440 minutes, with 5 minutes as the default.

A conversation can have at most one wake-up; setting it again replaces the previous one. The model removes it with `clear_wakeup` when the work is done or only your decisions are left. A wake-up is also removed seven days after it was set.

Every interval, once no turn of the conversation has run for 10 seconds, Codex Plus adds the prompt to the conversation's queue (`thread/queue/add`) over Codex's own connection to its app-server (`codex app-server`, the background process Codex starts for each VS Code window). The prompt goes out at once, so a wake-up never starts straight after one of your turns. Each wake-up is a message of its own and starts a whole turn, with a [first line saying the wake-up sent it](conversation.md#messages-a-wake-up-sent). A wake-up still waiting in the queue is not queued again.

Wake-ups go only to Codex conversations open in this window. A conversation open in no window is not woken; two windows with it open queue it once. If you stop a conversation's turn, its wake-up is paused and its queued prompt withdrawn until another turn starts. Nothing is sent before the patch hands over Codex's connection or while `codexPlus.wakeUps` is off. Wake-ups need the work plan plugin and the patch.

`Codex Plus: Show Status` lists the wake-ups that are set. A conversation's Agent map (see [The message box's toolbar](message-box-toolbar.md)) shows its own wake-up with Remove. The work plan plugin keeps the wake-up as `<conversation ID>.wakeup` in its data folder, with `<conversation ID>.woke` beside it to record when it last fired and whether it is paused. Both files are deleted with the conversation.

## Renaming the conversation

The work plan plugin's `retitle` skill tells Codex to call `set_title` when you ask it to rename the conversation. The skill also calls for `set_title` when the work changes or when the work becomes clear and the title is still a placeholder or the opening words of your first message. The skill instructs Codex to keep a title you set manually unless you request a new one, and to omit progress words, dates and marks such as the envelope Codex Plus adds to a title while a reply is unread.

`set_title` leaves a request in the plugin's `retitle/` data subfolder. A VS Code window with Codex Plus that shows the conversation in a tab or in Codex's sidebar checks that subfolder every half second and answers the request on its next check. Any other window with Codex Plus can answer only after the request has waited two seconds. Only one window answers. Windows in Restricted Mode skip requests. Codex Plus requires a matching `set_title` call and title in the conversation's own record (its rollout), so one conversation cannot rename another.

Codex Plus strips the envelope and other marks it appends, collapses repeated spaces and truncates the title to 80 characters. It uses Codex's app-server connection, like Rename in the session list. Request and reply files in that subfolder are removed when older than 10 minutes.

## Messages between conversations

The work plan plugin's MCP server gives Codex two tools. `list_conversations` returns the title, agent, and key for each conversation Codex can message. Each entry shows whether the conversation is open in a VS Code window and how to send it a message. `message_conversation` sends a message by recipient key. Both tools take the sending conversation's `thread` ID and need no sandbox approval. The plugin's `messages` skill tells Codex when and how to use them.

A VS Code window running Agent Plus takes each request and asks Codex Plus to confirm it. It checks the sending conversation's record (its rollout) for a `message_conversation` call with the same recipient and text, made at most five minutes before the request. Without a matching call, Codex Plus refuses the request so another program cannot send in that conversation's name. Within about a minute, the sender learns whether the message reached the conversation or is waiting in the recipient's message box. If delivery failed, the sender gets the reason.

The receiving conversation must be open in a tab or in Codex's sidebar, since Agent Plus does not queue messages. Agent Plus refuses a message to a recipient that is waiting for you to approve a tool or answer a question.

For a Codex conversation that has yet to run a turn or uses Full access (commands run outside the sandbox without asking for approval), the message stays in the message box for you to send or leave. Otherwise, the message starts a turn if the recipient is idle or joins the running turn. If the recipient's tab was restored behind another and has not been shown since, the message brings that tab to the front of its group without taking the focus, and goes in once Codex has loaded the conversation there.

In a turn containing such a message, the plugin tells Codex that the message is not yours. It conveys no request or approval from you and does not count when a rule requires your own words. Agent Plus does not announce the reply or count the message as your last message in the session list. Two conversations can exchange at most `agentPlus.messages.maxInARow` consecutive messages (5 by default), counting both directions. The count resets when you write in either conversation.

## Supervising other conversations

A supervisor is a conversation you pick to look after other conversations for you. It gets a status update at the start of each of its turns, can read their latest replies and can pass your words on as your own messages to conversations it leads. Of the supervisors that look after a conversation, at most one leads it and can pass your words on; the others only observe. A Codex conversation that supervises has a crown after its title on its tab and in Agent Plus's Conversations view and session list.

In Claude Code Plus's Supervisor panel, pick a Codex conversation as supervisor and tick the Claude Code, Codex or OpenCode Agent Plus conversations it should look after. Codex Plus offers conversations to Agent Plus as supervisors when the window is outside Restricted Mode, the work plan is on and Codex loads the work plan plugin.

At the start of each of its turns, a supervisor gets a list of the conversations it looks after, saying whether it leads or observes each. Each entry includes the conversation's state, the plan rows in progress and the number of questions it has for you. If nothing changed since the previous turn, the plugin says so in one sentence instead.

When a supervisor leads a Codex conversation, the plugin names that supervisor at the start of each of the conversation's turns. The plugin reads Claude Code Plus's table of supervisors once at the start of each turn. If the conversation neither supervises another conversation nor has a supervisor, the plugin adds nothing to the turn.

The plugin's `supervisor` skill tells Codex how to act as a supervisor. The plugin's MCP server gives Codex six tools it can use without sandbox approval.

- `supervise_list` reads the current start-of-turn list.
- `supervise_peek` reads a conversation's title, state, open plan rows with questions for you, and latest reply. It can read your latest messages in that conversation in place of the latest reply.
- `supervise_relay` sends your words as your own message to a conversation the supervisor leads, or renames that conversation.
- `supervise_manage` ticks or unticks conversations or toggles "All, including new ones" or "New conversations" when you ask in the supervisor conversation.
- `supervise_take_lead` lets the supervisor take the lead of a conversation it observes.
- `supervise_hand_over` hands a conversation the supervisor leads to another supervisor.

Before taking the lead, the supervisor asks you and takes the lead only if you clearly say yes. It hands a conversation over only when a notice asks it to. The notice comes after you agree to let another supervisor take over or move the conversation to that supervisor in the Supervisor panel. The supervisor handing over the conversation writes a short note, which Claude Code Plus passes to the conversation being handed over.

The first two tools read only files on the machine Codex runs on and need no VS Code window. `supervise_list` reads Claude Code Plus's table of supervisors. It reads each conversation's state from Claude Code's session records for Claude Code conversations and from Agent Plus's files for other agents' conversations. `supervise_peek` reads Claude Code's transcript for a Claude Code conversation. For a Codex or OpenCode Agent Plus conversation, it reads the `.reply.json` file that Codex Plus or OpenCode Agent Plus writes beside the plan.

Only a Claude Code supervisor can open a new conversation or one that no window shows, close tabs, archive conversations, move conversations to another supervisor at your request, draft suggested answers in Agent Plus's Answer view or record title suggestions. If you ask a Codex supervisor for one of these actions, it tells you the action requires a Claude Code supervisor.

### Requests through Claude Code Plus

Claude Code Plus keeps the assignments. The other four tools require Claude Code Plus on the machine where Codex runs, and only a VS Code window running Claude Code Plus and showing the supervisor conversation can carry out their requests. If no such window shows the supervisor, the request is refused with the reason.

Before Claude Code Plus carries out a request from a Codex supervisor, Codex Plus checks the supervisor's rollout, Codex's record of the conversation. The rollout must show a call to the same tool with the same text and other arguments, made at or before the request and no more than five minutes earlier.

This check rejects a request another program writes in the supervisor's name without a matching call. A request with a field the tool does not have is also refused. When the window refuses a tool's request, the model gets a tool error. A request that stays pending for about 15 seconds is withdrawn, and the tool returns an error saying that no VS Code window took it.

### Notices and handoffs

Claude Code Plus notices about supervised conversations start with `Supervisor notice from Claude Code Plus, not a message from the user`. If a conversation thinks a message belongs elsewhere, it can forward the message to its supervisor. The handoff starts with `Handoff from`. Agent Plus delivers notices and handoffs straight to the supervisor conversation, even when it runs with Full access. With Full access, other messages between conversations wait in the message box. A notice or handoff does not count as your turn or change the time of your last message.

When you view the supervisor conversation in the Codex sidebar or in a tab, Codex Plus folds each notice to one dim line the same way it folds a Stop hook's prompt (see [In a conversation](conversation.md#your-messages-and-hook-prompts)); click anywhere on the folded notice to show the whole notice, or anywhere on the expanded notice to fold it again. The folded line names the sender and joins the lines after the notice's opening (after `Conversations you manage changed:` for a notice about several conversations), leaving out any conversation IDs that appear in brackets after conversation titles.

When nothing in a notice needs your attention, Codex can reply in the supervisor conversation with only `-`; Codex Plus shows that reply as a dim dash, while Codex alone would show an empty bullet.

## Your time zone

When Codex runs on another machine, the plugin tells Codex your time zone, that machine's zone and the current time. It says nothing when Codex's own page (the web page Codex draws its conversation in, in the sidebar or a tab) has told Codex the same zone since the last compaction through `<codex_apps_client_time_context>`. This needs the plugin and the patch. `codexPlus.tellCodexYourTimeZone` turns it off.
