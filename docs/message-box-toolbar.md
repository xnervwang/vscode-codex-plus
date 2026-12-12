# The message box's toolbar

Codex Plus puts four controls in Codex's toolbar row in the message box. The information and note buttons follow Codex's permissions button. The context meter sits left of the model picker, where Codex puts its own meter. The Agent map sits right of the context meter. The note button is described under [Chimes](waiting-and-chimes.md#chimes).

## Where the controls sit

The controls look like Codex's buttons because they take CSS classes read from the page: the two icons use the add-context button's classes, and the meter uses the permissions pill's. Pressing a control leaves the caret in the message box, and its click reaches nothing else on the page. The controls enter the toolbar only after the model picker shows the model's name. If the row is full when Codex lays out that name, Codex draws the picker as a bare icon and keeps it that way.

### When the toolbar is full

The controls move to a line of their own inside the message box, below Codex's buttons, when they do not fit in the toolbar, would move the model picker, or would hide more of the model's name. The information and note buttons sit at the left of that line, and the context meter and the Agent map sit at the right. The two buttons and the meter are the same size as Codex's buttons. Claude Code's message box footer wraps its buttons the same way.

The extra line makes Codex's message box about one button row taller. The controls go to the row Codex Plus adds below the message box only if the message box cannot hold their line (see [The row below the message box](times.md#the-row-below-the-message-box)).

They try the toolbar again only when it has room for them plus 24 pixels. This keeps them from moving back and forth when you resize near the edge. Once back in the toolbar, they leave it if room runs out, the picker loses its name, or more of the name becomes hidden than when they entered. They stay in the toolbar when the model picker would cut a long model name just as much if the controls were not there. None moves while your pointer is on a control or a box it opened.

## The information button

The information button shows the conversation's thread ID, this window's Codex app-server process ID, folder, conversation log and its size, context window use, tokens used, account and token mode. Click a value to copy it. `codexPlus.infoButton` hides the button. It needs the patch.

![The information box: thread, title, folder, rollout, model, context, tokens, account and token mode](../images/shots/session-info.png)

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.infoButton` | `true` | The information button |

## See also

- [The context meter](context-meter.md)
- [The Agent map](agent-map.md)
- [Chimes](waiting-and-chimes.md#chimes), for the note button
