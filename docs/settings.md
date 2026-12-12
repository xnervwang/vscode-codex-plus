# Settings and commands

## Settings

| Setting | Default | Explained in |
| --- | --- | --- |
| `codexPlus.enabled` | `true` | [Patching Codex](patch.md#turning-the-additions-off) |
| `codexPlus.workPlan` | `true` | [The work plan in Codex](work-plan.md#reminders-and-the-offer-of-a-plan) |
| `codexPlus.tabBarButton` | `tab` | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| `codexPlus.deleteArchivedAfterDays` | `30` | [Codex conversations in the session list](session-list.md#what-the-list-takes-over-from-codex) |
| `codexPlus.reopenClosedSessionShortcut` | `true` | [Tabs](tabs.md#reopening-tabs) |
| `codexPlus.reopenDroppedTabs` | `true` | [Tabs](tabs.md#reopening-tabs) |
| `codexPlus.loadRestoredTabs` | `false` | [Tabs](tabs.md#reopening-tabs) |
| `codexPlus.conversationBrief` | `true` | [The work plan in Codex](work-plan.md#the-brief) |
| `codexPlus.tellCodexYourTimeZone` | `true` | [Your time zone](time-zone.md) |
| `codexPlus.wakeUps` | `true` | [Wake-ups](wake-ups.md#when-the-prompt-is-sent) |
| `codexPlus.detachedEndNotices` | `true` | [Codex conversations in the session list](session-list.md#status-dots-and-unread-replies) |
| `codexPlus.replyImages` | `true` | [Images in replies](reply-images.md) |
| `codexPlus.skillsListBudget` | `0` | [Codex's list of skills](skills.md#the-lists-budget) |
| `codexPlus.disabledSkills` | `[]` | [Codex's list of skills](skills.md#turning-skills-off) |
| `codexPlus.contextWindow` | `{}` | [The context meter](context-meter.md#codexs-meter-and-this-one) |
| `codexPlus.workPlanOfferMinTurns` | `3` | [The work plan in Codex](work-plan.md#reminders-and-the-offer-of-a-plan) |
| `codexPlus.workPlanOfferMinToolCalls` | `25` | [The work plan in Codex](work-plan.md#reminders-and-the-offer-of-a-plan) |
| `codexPlus.workPlanQuietWhenReplyMatches` | `""` | [The work plan in Codex](work-plan.md#reminders-and-the-offer-of-a-plan) |
| `codexPlus.chime` | `true` | [Chimes and waiting for your permission](waiting-and-chimes.md#chimes) |
| `codexPlus.chimeButton` | `true` | [Chimes and waiting for your permission](waiting-and-chimes.md#chimes) |
| `codexPlus.infoButton` | `true` | [The message box's toolbar](message-box-toolbar.md#the-information-button) |
| `codexPlus.turnFigures` | `true` | [Times and turn figures](times.md#figures-beside-a-replys-time) |
| `codexPlus.replyDuration` | `true` | [Times and turn figures](times.md#figures-beside-a-replys-time) |
| `codexPlus.timestamps` | `true` | [Times and turn figures](times.md#times-above-messages-and-replies) |
| `codexPlus.conversationNavigation` | `true` | [The rail of your messages](message-rail.md) |
| `codexPlus.userMessageColor` | `""` | [Your messages](your-messages.md#the-bar-and-colour-of-your-messages) |
| `codexPlus.userMessageEdge` | `true` | [Your messages](your-messages.md#the-bar-and-colour-of-your-messages) |
| `codexPlus.foldedMessageLines` | `8` | [Your messages](your-messages.md#long-messages) |
| `codexPlus.supervisorBadgeLanguage` | `auto` | [A Codex conversation with a supervisor](supervised.md#colours-and-settings) |
| `codexPlus.lowContextOutline` | `true` | [The context meter](context-meter.md#the-outline-before-compaction) |
| `codexPlus.contextMeter` | `true` | [The context meter](context-meter.md) |
| `codexPlus.conversationLinks` | `true` | [Links to your other conversations](conversation-links.md) |
| `codexPlus.planBar` | `true` | [The plan bar](plan-bar.md) |
| `codexPlus.manageCodexUpdates` | `false` | [Codex's updates](codex-updates.md) |

## Commands

| Command | Where you find it | Explained in |
| --- | --- | --- |
| Codex Plus: Show Status | Command Palette | [Show Status and what runs in the background](status.md) |
| Codex Plus: Settings | Command Palette | [Getting started](getting-started.md#where-you-see-codex-plus) |
| Codex Plus: Check for Codex Updates | Command Palette | [Codex's updates](codex-updates.md#updating-or-checking-yourself) |
| Codex Plus: Toggle On/Off | Command Palette | [Patching Codex](patch.md#turning-the-additions-off) |
| Codex Plus: Turn On | Command Palette | [Patching Codex](patch.md#turning-the-additions-off) |
| Codex Plus: Turn Off | Command Palette | [Patching Codex](patch.md#turning-the-additions-off) |
| Codex Plus: Install the Work Plan Plugin into Codex | Command Palette | [The work plan in Codex](work-plan.md#stopping-the-plugin) |
| Codex Plus: Download Python for the Work Plan Hooks | the line above the plan in Agent Plus's Work plan view, on Windows | [The work plan in Codex](work-plan.md#python) |
| Codex Plus: Trust the Work Plan Hooks in Codex | Command Palette | [The work plan in Codex](work-plan.md#trusting-the-plugins-hooks) |
| Codex Plus: Stop Loading the Work Plan Plugin | Command Palette | [The work plan in Codex](work-plan.md#stopping-the-plugin) |
| Codex Plus: New Codex Conversation in a Tab | Command Palette | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| Codex Plus: New Codex Conversation in the Sidebar | Command Palette | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| Codex Plus: Open Codex | Command Palette | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| Codex Plus: New Codex Conversation in a Tab | the Codex button on the editor's tab bar | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| Codex Plus: Open Codex Sidebar | the Codex button on the editor's tab bar, with `codexPlus.tabBarButton` set to `sidebar` | [Tabs](tabs.md#opening-a-conversation-in-a-tab) |
| Codex Plus: Reopen Closed Codex Conversation | Command Palette; Ctrl+Shift+T in a window without Agent Plus's session list | [Tabs](tabs.md#reopening-tabs) |
| Codex Plus: Rename | the right-click menu of a Codex tab and of a Codex conversation's page | [Tabs](tabs.md#dots-titles-and-the-tab-menu) |
| Codex Plus: Mark as Unread | the right-click menu of a Codex tab and of a Codex conversation's page | [Tabs](tabs.md#dots-titles-and-the-tab-menu) |
| Codex Plus: Remove the Patch from Codex (restore original files) | Command Palette | [Patching Codex](patch.md#removing-the-patch) |
| Codex Plus: Show How Long Opening a Codex Page Took | Command Palette | [Show Status and what runs in the background](status.md#how-long-a-codex-page-took-to-open) |
| Codex Plus: Pause Goal | Command Palette | [Goals](goals.md#from-the-command-palette) |
| Codex Plus: Resume Goal | Command Palette | [Goals](goals.md#from-the-command-palette) |
| Codex Plus: Clear Goal | Command Palette | [Goals](goals.md#from-the-command-palette) |
