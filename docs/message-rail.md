# The rail of your messages

The rail at the right edge lists your messages by time and opening words, along with where Codex compacted the context.

![The rail's list of your messages, with one row's time and text in a box beside it](../images/shots/navigation.png)

## Finding a message

Click a row to scroll to it, step with the arrow keys or `,` and `.`, filter, or jump to the top or bottom. As in Claude Code Plus, the list is 280 px wide and shows 44 characters per row. The opening words are read and shown in the page, not sent anywhere. `codexPlus.conversationNavigation` turns the rail off.

Resting on a rail row shows its time and first 220 characters together in a box beside the list. Every rail button has its own explanatory box. After a jump, the view stays on the message for about a second while Codex's turns still move. A wheel, touch or key releases it.

## Limits

A compaction point is placed by how many of your messages came before it in the conversation's rollout, so it is shown only while the page shows exactly as many messages of yours as the rollout holds.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.conversationNavigation` | `true` | The rail of your messages |

## See also

- [The plan bar](plan-bar.md): where the rail moves when the bar is drawn
- [Your messages](your-messages.md)
