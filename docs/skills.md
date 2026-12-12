# Codex's list of skills

On each turn, Codex puts a list of installed skills in the model's context. Each skill gets one line with its name, description and the path to its `SKILL.md` file. The entries come from Codex's own skills folders and plugins.

Codex does not read `~/.claude/skills`, Claude Code's folder for personal skills. Codex Plus does not add skills from that folder to Codex's list.

## The list's budget

In Codex 26.1209.22210, `omit_skill_descriptions` is on by default, so Codex lists only each skill's name and path. Set `omit_skill_descriptions = false` under `[features]` in Codex's `config.toml` to include descriptions. Only then does Codex apply the token budget to descriptions and cut them when the list is over budget.

Codex budgets the list in tokens, counting about 4 bytes per token. If `skills.max_context_tokens` is set in `config.toml`, Codex uses that value up to a maximum of 10k tokens. Otherwise, the budget is 2% of the model's context window.

When `codexPlus.skillsListBudget` is nonzero, Codex Plus writes its value to `skills.max_context_tokens` in Codex's `config.toml`. The default value of `0` leaves Codex's setting alone.

If the list exceeds the budget, Codex keeps each skill's name and path first. It divides the remaining space among the descriptions, one character per description at a time, so long descriptions are cut to about the same length. If the names and paths alone exceed the budget, Codex drops all descriptions and leaves out skills from the end of the list.

For `gpt-6.1-sol`, Codex uses a 475k-token window, so the default budget is about 9,500 tokens.

## Turning skills off

`codexPlus.disabledSkills` names skills to turn off. Codex Plus writes each as a `[[skills.config]]` entry with `enabled = false`. Codex leaves the skill out of its list and does not run it when you name it with `$name`. Name a plugin's skill with its plugin, as `Plugin-name:skill-name`. Removing a name removes only the entry this setting added. A value you wrote into `config.toml` yourself is never changed.

## Skill search

Codex Plus installs Agent Plus, which provides skill search. When Codex leaves descriptions out of its list or cuts them, the model can search all skills available to the conversation, including their descriptions.

The Agent Plus setting `agentPlus.skillSearch` defaults to `auto`, which turns search on in conversations where Codex's list does not fit. Set it to `on` to turn search on in every conversation or `off` to turn it off. The Interface features token mode turns search off regardless of this setting.

For each conversation shown in a tab or in Codex's sidebar, Codex Plus writes a skill list to a file beside the conversation's work plan. The file lists the skills Codex reports for the conversation's folder that are turned on and have a `SKILL.md` file. It also records whether Codex's own list fits: a list fits if it names each of those skills and includes its full description.

To check whether the list fits, Codex Plus reads the last skill list Codex gave the model from the conversation's log. Before the first turn, it uses Codex's config. It checks again every minute and when Codex reports that skills changed.

With Codex's default config, the list never fits because Codex leaves out every description. In `auto`, search turns on for each conversation once Codex Plus writes its list. A new conversation's first message usually arrives before its list exists, so in `auto` the model gets the search instructions with a later message.

The work plan plugin tells the model how to search with the first message for which search is on. It repeats the instructions after each compaction while search is on because the summary drops them. The instructions give the full command, including the Python interpreter that runs the plugin's hooks, the path to the search script and the conversation's ID.

Turning search off sends no message to the model. Earlier instructions stay in the conversation.

The plugin's `skill-search` skill tells the model when to search and how to pick keywords. The model runs the command with a few keywords, and the plugin uses its bundled `skillfind` 0.1.0 to rank the matches. The command prints up to five of the best matches, each with the name the model uses to load the skill, its description cut to 300 characters and the path to its `SKILL.md`.

See Agent Plus's [Skill search](https://github.com/xnervwang/vscode-agent-plus/blob/main/docs/skill-search.md) chapter.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.skillsListBudget` | `0` | Tokens for the list, written to `skills.max_context_tokens`; 0 leaves Codex's default |
| `codexPlus.disabledSkills` | `[]` | Skills Codex leaves out of its list and does not run |
| `agentPlus.skillSearch` | `auto` | Agent Plus's setting for where skill search is on: `auto`, `on` or `off` |

## See also

- [What it costs in tokens](token-costs.md)
