# The plan bar

Just above Codex's message box, the plan bar shows you the number of open work plan rows in each state and the number of questions waiting for your answer, all on one line. Agent Plus's [Work plan chapter](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md) explains what each part of this shared bar shows and what happens when you click it.

![The plan bar: a bubble for each state with open rows and one question to decide](../images/shots/plan-bar.png)

## Where it sits

The bar updates as the plan changes. It sits on one line just above the message box and matches its width. The bar leaves 32 px less space for the conversation above it without covering the conversation or Codex's question or approval cards. Conversations without a work plan have no bar.

If you're at or very near the conversation's end, Codex Plus briefly keeps you there when the bar appears, disappears, changes text or becomes compact in Codex's narrow sidebar (described below); switching Codex Plus off and on again has the same effect. If you're farther up, the conversation doesn't move. Using the scroll wheel, touching the page, pressing a key or clicking anywhere on the page ends the hold early.

If the [rail of your messages](message-rail.md) would end too close to the plan bar, or under it, when centred vertically in Codex's panel, Codex Plus moves the rail up just enough to leave a small gap, but not into Codex's header at the top of the panel. In a panel too short for both, the rail stays just below the header and the bar covers its lower buttons. It returns to the centre when the bar disappears.

## In a narrow page

Below 400 px wide, for example in Codex's sidebar, the bar leaves out "Plan" and the arrow, "N to decide" shows only the number, and the supervisor label shows the lead's title without "Supervisor:". In a supervisor's own conversation it shows "Lead 2 · Obs 1", then "L2 · O1" if that does not fit, or only the number with Agent Plus 1.19 or earlier.

## Language

`codexPlus.supervisorBadgeLanguage` sets English or Chinese for the label, for "N to decide" (`N 待你定` in Chinese) and for the badge on a supervisor's message. The plan bar uses Traditional Chinese for its Chinese text when that's VS Code's display language. Titles stay untranslated.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.planBar` | `true` | The plan bar |
| `codexPlus.supervisorBadgeLanguage` | `auto` | English or Chinese for the bar's own words; see [A Codex conversation with a supervisor](supervised.md#colours-and-settings) |
| `codexPlus.enabled` | `true` | Off turns off all of Codex Plus's additions, the bar included |

## Limits

The bar uses the plan summary from Agent Plus and stays hidden if your release of Agent Plus does not provide plan summaries.

## See also

- [Work plan](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/work-plan.md), in Agent Plus, for what the bar shows and what its parts do
- [The work plan in Codex](work-plan.md)
- [The rail of your messages](message-rail.md)
