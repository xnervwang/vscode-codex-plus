# Codex's list of skills

On each turn, Codex puts a list of installed skills in the model's context. Each skill gets one line with its name, description and the path to its `SKILL.md` file. The entries come from Codex's own skills folders and plugins.

Codex does not read `~/.claude/skills`, Claude Code's folder for personal skills. Codex Plus does not add skills from that folder to Codex's list.

## The list's budget

Codex budgets the list in tokens, counting about 4 bytes per token. If `skills.max_context_tokens` is set in `config.toml`, Codex uses that value up to a maximum of 10k tokens. Otherwise, the budget is 2% of the model's context window.

When `codexPlus.skillsListBudget` is nonzero, Codex Plus writes its value to `skills.max_context_tokens` in Codex's `config.toml`. The default value of `0` leaves Codex's setting alone.

If the list exceeds the budget, Codex keeps each skill's name and path first. It divides the remaining space among the descriptions, one character per description at a time, so long descriptions are cut to about the same length. If the names and paths alone exceed the budget, Codex drops all descriptions and leaves out skills from the end of the list.

For `gpt-6.1-sol`, Codex uses a 475k-token window, so the default budget is about 9,500 tokens.

## Turning skills off

`codexPlus.disabledSkills` names skills to turn off. Codex Plus writes each as a `[[skills.config]]` entry with `enabled = false`. Codex leaves the skill out of its list and does not run it when you name it with `$name`. Name a plugin's skill with its plugin, as `Plugin-name:skill-name`. Removing a name removes only the entry this setting added. A value you wrote into `config.toml` yourself is never changed.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.skillsListBudget` | `0` | Tokens for the list, written to `skills.max_context_tokens`; 0 leaves Codex's default |
| `codexPlus.disabledSkills` | `[]` | Skills Codex leaves out of its list and does not run |

## See also

- [What it costs in tokens](token-costs.md)
