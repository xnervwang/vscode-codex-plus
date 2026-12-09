# In a conversation

Codex Plus draws the additions described below into Codex's own page. Each needs the patch and a window reload, because the page keeps running the script it was built with.

How the page script (the script Codex Plus adds to Codex's page) reads the times and what it changes there is in [docs/codex-page.md](codex-page.md#inside-a-codex-conversation).

## Times above messages and replies

The time appears above every message and reply block in your own time zone, including a message you send while a turn runs. It replaces Codex's time below a reply and beside your message. A time read from the conversation log includes seconds (`HH:MM:SS`); one read from the clock Codex shows on its page has only `HH:MM`. Messages from another day start with `MM/DD HH:MM:SS`, or include the year (`YYYY/MM/DD`) if it is not this year. `codexPlus.timestamps` turns the times off.

Beside each reply's time, you see that turn's share of the context window (see [The context meter](message-box-toolbar.md#the-context-meter)), model and effort, for example `14:02:11  ctx 33% · gpt-6.1-sol high`. Codex Plus matches them by the turn ID Codex puts on the reply; `codexPlus.turnFigures` turns them off. When Codex shows no "Worked for" of its own, the time also includes the turn's duration, for example `14:02:11  9s · ctx 33% · …`. Codex draws "Worked for" only when a turn did something before its reply. `codexPlus.replyDuration` turns the added duration off.

The model and effort beside each reply show what Codex used for that turn. Each conversation keeps its model and effort when you close and reopen its tab, reload the window, or restart Codex. In an existing conversation, you can change the model without writing to Codex's `config.toml` or changing the model or effort in any other conversation. When you choose a model on the new conversation page, Codex writes `model` and `model_reasoning_effort` to its `config.toml`. These settings apply only when a new conversation starts. When a conversation is opened, Codex Plus sets the context window Codex uses for that conversation from the VS Code setting `codexPlus.contextWindow`, without changing its model or effort.

![A time above each message, and above a reply its context share, model and effort](../images/shots/reply-figures.png)

## The rail of your messages

The rail at the right edge lists your messages by time and opening words, along with where Codex compacted the context. Click a row to scroll to it, step with the arrow keys or `,` and `.`, filter, or jump to the top or bottom. As in Claude Code Plus, the list is 280 px wide and shows 44 characters per row. The opening words are read and shown in the page, not sent anywhere. `codexPlus.conversationNavigation` turns the rail off.

Resting on a rail row shows its time and first 220 characters together in a box beside the list. Every rail button has its own explanatory box. After a jump, the view stays on the message for about a second while Codex's turns still move. A wheel, touch or key releases it.

![The rail's list of your messages, with one row's time and text in a box beside it](../images/shots/navigation.png)

## Your messages and hook prompts

Your messages have a bar in the theme's focus colour along their leading edge. In high contrast themes, Codex's own bubble background shows through. In other themes, your messages also have a light fill in the theme's blue. `codexPlus.userMessageEdge` turns off the bar and the fill. `codexPlus.userMessageColor` sets the text colour of your messages to a CSS colour such as `#90EE90`, `lightgreen` or `rgb(144,238,144)`. An empty value, the default, keeps Codex's colour.

A Stop hook can prompt Codex to continue a turn. Its bubble appears on your side with "Hook feedback" underneath. Codex Plus folds it to one dim line. It drops the bubble background and skips your message bar and text colour. Folding has no separate setting. Click the line to show the whole prompt, then click it again to fold it.

When a command your conversation started detached (with `nohup` or `setsid`) stops, Codex Plus queues a notice in that conversation. If your conversation started a background Claude Code session (`claude --bg`), Codex Plus queues a notice in that conversation when the session finishes, fails, waits for an answer or is stopped. In both cases, Codex receives the notice as a user message. The notice starts with "Codex Plus notice, not a message from the user" and folds and expands like a Stop hook's prompt. For more on detached commands and `claude --bg` sessions, see [Status dots and unread replies](session-list.md#status-dots-and-unread-replies).

### Long messages

`codexPlus.foldedMessageLines` sets how many wrapped lines a message on your side of the conversation can show before Codex folds it. This applies to your own messages, [messages from a supervisor](#messages-from-a-supervisor), [messages a wake-up sent](#messages-a-wake-up-sent) and [messages from other conversations](#messages-from-other-conversations).

Codex measures the lines again when the panel width changes. If the text fits within the count, Codex shows all of it and adds no button. A folded message takes up as many lines as the count; from version 26.1204.51411 of the Codex extension onward, each line shows text, and the last line is cut off with an ellipsis. Through Codex 26.1201.41126, the last line holds only an ellipsis and the preceding lines show text, except at a count of 2, when Codex shows the first two lines of text without an ellipsis. Codex's "Show more" button sits below the text inside the bubble. It expands the message and changes to "Show less", which folds it again.

The setting accepts 2 to 50 lines and defaults to 8, as in Claude Code Plus and OpenCode Agent Plus. With Codex Plus turned off (`Codex Plus: Turn Off`, or `codexPlus.enabled` off), Codex folds at its own 20 lines. After you change the count or turn Codex Plus off, messages already on screen keep the fold they were drawn with; Codex uses the new count as it draws other messages. Reopening the tab redraws its messages with the new count.

## Messages from a supervisor

A supervisor is another conversation, such as one in Claude Code, that you've asked to look after this Codex conversation. Supervisors are managed by Claude Code Plus, and Agent Plus, Codex Plus's companion extension, lists the supervisors of each conversation.

A supervisor can pass your words on to Codex. Codex Plus sends them as a user message without using the message box, so any draft you have there stays as it is. If a turn is running, the message goes into that turn.

### The badge

The message starts with `Sent by the supervisor "<title>" (<key>) for the user:`. If your supervisor is a Claude Code conversation, `<key>` is its session ID. For a Codex or OpenCode Agent Plus conversation, `<key>` is `codex:<thread ID>` or `opencode-plus:<session ID>`. The model reads the whole message, including that line. Codex Plus hides the line on the page and shows a badge just below the message time: a small compass icon, then for example `Instruction from supervisor Night desk`, with the link `Open the supervisor ↗` beside it. When the badge is in Chinese (see the setting below), it reads `主管「Night desk」的指示` and the link reads `打开主管 ↗`.

The badge shows the supervisor's title from Agent Plus for this Codex conversation or, if Agent Plus hasn't supplied one, the title on the first line of the message. The title appears in its original language.

Click the link to open the supervisor's conversation through Agent Plus in the agent it belongs to, such as Claude Code. If Agent Plus doesn't know the conversation, you'll see a notice saying so. On a page 560 px wide or narrower (including a narrow Codex sidebar), the badge shows only the compass icon and the supervisor's title, `Night desk`. The link is hidden, and you can click the badge to open the conversation.

### Colours and settings

Supervisor messages have a purple bar down the leading edge and a faint purple fill in place of the bar and blue fill on your own messages. Light themes use a deeper purple for the bar and badge. `codexPlus.userMessageColor` does not colour the text of supervisor messages. A sentence the supervisor marked as its own arrangement or finding, with `(the supervisor's arrangement)`, `(what the supervisor found)`, `（主管的安排）` or `（主管查到的）`, has a stronger purple highlight than the rest of the message.

Use `codexPlus.supervisorBadgeLanguage` to set the language of the badge and link. The default, `auto`, uses Chinese for any Chinese display language in VS Code and English otherwise; you can override it with `chinese` or `english`.

The badge and purple styling appear whenever Codex Plus is on (`codexPlus.enabled`). Neither has a separate off switch.

## Messages from other conversations

When another conversation sends a message, the first line of the input reads `Message from "<title>" (<key>), not from the user:`. On Codex's page, a label at the top of the message replaces that line: "Message from <title>". Click the title to open the sending conversation. The message has a grey background and a 3-pixel bar along its leading edge. The bar matches the sender's title colour in the session list. If the title has no colour, the bar is grey. High-contrast themes omit the background.

For a message the supervisor sends under its own name, the label reads "Message from supervisor <title> · not from you" and the bar is purple. Like the supervisor badge, these labels appear in English or Chinese according to `codexPlus.supervisorBadgeLanguage`.

## Messages a wake-up sent

A [wake-up](work-plan.md#wake-ups) sends its prompt as a message whose first line says the wake-up's timer sent it. On Codex's page that line is hidden and a grey badge at the top of the message reads "Scheduled wake-up", or 定时唤醒 when VS Code's display language is Chinese. Apart from the badge, the message is drawn like one of yours. Claude Code Plus shows the same badge when Claude Code's `claudeCode.newLook` setting is on.

## Links to your other conversations

When a reply names another of your conversations, Codex Plus shows the name as a link in the theme's link colour. Agent Plus supplies conversations from every agent it knows, including Claude Code. Codex Plus leaves the reply unchanged while Codex writes it and adds links about half a second after the reply is complete, once Codex has drawn it again.

A whole title between 「 and 」 matches if it has at least 4 characters or at least 2 Chinese, Japanese or Korean characters. Without brackets, the whole title must be at least 10 characters wide (a Chinese, Japanese or Korean character counts as two), with no letter or digit immediately before or after it. These minimums keep short titles from matching ordinary words. A full conversation ID also matches, as do its first 8 characters if no other conversation's ID starts with them.

Codex Plus skips the conversation the reply belongs to, placeholder titles such as "untitled" and "New chat", code blocks and text that is already a link. Only conversation IDs can become links in inline code, and an ID stays unlinked wherever it appears next to a slash or is followed by a file extension.

Hover over a link to see the conversation's title, its agent, the first 8 characters of its ID and how long ago it was active. If several conversations have the same title, the link opens the one that was active most recently, and the hover lists the others.

Clicking a link opens the conversation through Agent Plus. A VS Code window already showing the conversation brings it to the front; otherwise, Agent Plus follows its usual rule for that agent, which for Codex offers "Open it here".

`codexPlus.conversationLinks` is on by default. The links add nothing to what Codex sends the model.

## The row below the message box

Codex Plus adds a row below the message box. At its right end, it shows the tool call running now, such as `exec_command running for 2m55s (since 11:11:18)`, while Codex's row for that call is out of view. When Codex's row is in view, it already says this. The same place counts commands Codex started that are still running, such as a build or a `sleep` left in the background, until Codex reports that the process ended.

The controls described in [The message box's toolbar](message-box-toolbar.md) appear in this row only when the toolbar has no room for them and the message box cannot hold a line of their own.

`Codex Plus: Show Status` lists each still-running command, when it started and which conversation it belongs to. Codex Plus sees only this window's Codex. If you reload the window while a command runs, it learns of that command only when it ends. `codexPlus.turnFigures` turns off the tool-call display and command count too.

## The plan bar

The plan bar shows the conversation's [work plan](work-plan.md), a list of numbered rows, some nested under others, that Codex maintains using the work plan plugin's tools. The bar updates as the plan changes. It sits on one line just above the message box and matches its width. The bar leaves 32 px less space for the conversation above it without covering the conversation or Codex's question or approval cards. Conversations without a work plan have no bar.

If you're at or very near the conversation's end, Codex Plus briefly keeps you there when the bar appears, disappears, changes text or becomes compact in Codex's narrow sidebar (described below); switching Codex Plus off and on again has the same effect. If you're farther up, the conversation doesn't move. Using the scroll wheel, touching the page, pressing a key or clicking anywhere on the page ends the hold early.

If the [rail of your messages](#the-rail-of-your-messages) would end too close to the plan bar, or under it, when centred vertically in Codex's panel, Codex Plus moves the rail up just enough to leave a small gap, but not into Codex's header at the top of the panel. In a panel too short for both, the rail stays just below the header and the bar covers its lower buttons. It returns to the centre when the bar disappears.

From left to right, the bar shows:

- A list icon and "Plan".
- One bubble per state with open rows, in this order: doing, waiting, discussing and to do. Each bubble shows the state's icon and row count. Parked rows have no bubble. When all rows are done, a green tick and "All rows done" replace the bubbles.
- "N to decide" counts this conversation's [plan questions](work-plan.md#answering-a-plan-question) waiting for your answer. Its solid amber background uses the theme's `charts.yellow`, the same colour you see in Agent Plus's Work plan view on the question mark beside each row that holds one of these questions. Those rows count here only, not in their state's bubble.
- A [supervisor](#messages-from-a-supervisor) label starting with a compass if this conversation has a supervisor or is one. It sits in a light grey capsule as tall and as round as "N to decide".
- An arrow.

In the supervisor label, "Supervisor:" precedes the title of the supervisor that [leads](work-plan.md#supervising-other-conversations) this conversation. If no VS Code window shows that supervisor's conversation, "not open" follows in grey. If this conversation's supervisors only observe it, the label reads "No lead supervisor". `codexPlus.supervisorBadgeLanguage` sets English or Chinese for the label, for "N to decide" (`N 待你定` in Chinese) and for the badge on a supervisor's message. The plan bar uses Traditional Chinese for its Chinese text when that's VS Code's display language. Titles stay untranslated. When the words don't fit, the label drops "Supervisor:" and shows the title alone.

In a supervisor's own conversation, the label counts the conversations the supervisor leads and observes, as in "Leads 2 · Observes 1", and its hover lists them. With Agent Plus 1.19 or earlier, the label reads "Manages N conversations". Clicking it opens this conversation's plan.

Below 400 px wide, for example in Codex's sidebar, the bar leaves out "Plan" and the arrow, "N to decide" shows only the number, and the supervisor label shows the lead's title without "Supervisor:". In a supervisor's own conversation it shows "Lead 2 · Obs 1", then "L2 · O1" if that does not fit, or only the number with Agent Plus 1.19 or earlier.

Rest the pointer on the bar for 350 ms to open a list above it. Hover over a state's bubble to see its rows, or over "N to decide" to see the questions waiting for your answer. Over the supervisor label, the list names the conversation's supervisors, the lead first, and marks those whose conversation no window shows as not open; in a supervisor's own conversation, it lists the conversations that supervisor leads and observes. Anywhere else on the bar, the list starts with the full title of the most deeply nested doing row, followed by up to 30 open rows. If a waiting row names what it waits for, the next line has a link that reads "waiting for" followed by the title of the conversation it waits for, or "waiting for row N" followed by the title of row N in the same plan. Click it to open that conversation, or to show the plan in Agent Plus's Work plan view with that row selected.

Click the bar to open this conversation's plan in the Work plan view of Agent Plus, the companion extension. Click "N to decide" to open Agent Plus's Answer view at the first question, or the lead supervisor's title to open that supervisor's conversation in the agent it belongs to. The bar uses the plan summary from Agent Plus and stays hidden if your release of Agent Plus does not provide plan summaries. The bar is on by default. Turn off `codexPlus.planBar` to hide it, or `codexPlus.enabled` to turn off Codex Plus.

## Images in replies

Codex's VS Code panel shows images linked by absolute local paths, `file://` URLs or `data:` URLs. Relative paths do not display images. When `codexPlus.replyImages` is on (the default), the plugin sends the model a note of about 450 characters explaining that the panel shows images. It asks the model to save a PNG or SVG with an ASCII name in the conversation's folder and link to its absolute path. For a web image, it asks the model to download the file into that folder first. The folder is `$CODEX_HOME/scratch/<working directory>/<conversation ID>/`, with each character other than a letter or digit in the working directory replaced by `-`. The plugin sends the note when a panel conversation starts and after each compaction. It skips `codex exec`, terminal conversations and Codex builds that Codex Plus has not been checked against.

![A Codex reply showing a bar chart the model saved as a PNG file](../images/shots/images-in-replies.png)

In Codex, reply images are thumbnails up to 10rem high. The patch displays each image at its own size, scaling it down as needed to fit within 640 by 480 pixels and 70% of the panel's height.

Whether the setting is on or off, the patch shows a web image as a plain link. The link text is the image's alt text, or its address if there is no alt text. Codex Plus does not fetch it. With a ChatGPT login, Codex checks the address with OpenAI's service and can load the image before the patch turns it into a link. Turn `codexPlus.replyImages` off and the patch shows other images as `[Image]`, with the path on hover. If it sent the note earlier in the conversation, it tells the model in the next message that the panel no longer shows images. The setting has no effect when `codexPlus.enabled` is off.
