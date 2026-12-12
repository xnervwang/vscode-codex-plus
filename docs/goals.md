# Goals

Ask Codex to set a goal in the conversation. Codex starts another turn whenever the conversation is idle and the goal is active. Codex stops starting turns when the goal is complete, blocked or paused, or when Codex reaches a usage limit or the goal exhausts its token budget.

## In the session list

The row shows `goal`, `goal paused`, `goal blocked`, `goal: usage limit` or `goal: budget spent`. The badge is dimmed unless the goal is active. Hover over it to see the goal and how many tokens it has used from its budget.

In the row's menu, use Pause Goal to pause an active goal or Clear Goal to remove it. Resume Goal is available if the goal is paused, blocked or stopped by a limit.

## From the Command Palette

For the conversation in front of you, use `Codex Plus: Pause Goal`, `Codex Plus: Resume Goal` or `Codex Plus: Clear Goal` in the Command Palette. Codex treats each change as a request from you. Resuming lets Codex start turns again and uses Codex's model calls.

## See also

- [The Agent map](agent-map.md), whose goal card has the same buttons
- [Codex conversations in the session list](session-list.md)
