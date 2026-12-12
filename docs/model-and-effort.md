# Model and effort per conversation

You can pick the model and reasoning effort from the menu in Codex's message box. Both choices apply only to that conversation, and Codex remembers them when you reload the window or restart VS Code.

## What Codex Plus stops

On its own, Codex writes to `config.toml` when you pick a model: it saves the model in `model` and the effort shown beside it in `model_reasoning_effort` as the defaults for new conversations. Codex Plus stops that write. To let Codex write to `config.toml` again, run `Codex Plus: Turn Off`, which disables the `codexPlus.enabled` setting in VS Code.

## Defaults for new conversations

To set the defaults for new conversations, edit `model` and `model_reasoning_effort` in Codex's `config.toml`. You can override the default model for a new conversation on its page before you send the first message.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.enabled` | `true` | Off lets Codex write a picked model and effort to `config.toml` again; see [Patching Codex](patch.md) |

## See also

- [Times and turn figures](times.md): the model and effort beside each reply
- [The context meter](context-meter.md): the context window of each model
- [Model and effort](supervised.md#model-and-effort), in A Codex conversation with a supervisor: a supervisor changing them at your request
