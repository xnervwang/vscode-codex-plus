# Your time zone

When your time zone differs from the time zone of the machine running Codex, as can happen with Remote SSH, the plugin tells Codex both zones and the current time. It sends no note when the zones match. It says nothing when Codex's own page (the web page Codex draws its conversation in, in the sidebar or a tab) has told Codex the same zone since the last compaction through `<codex_apps_client_time_context>`. This needs the plugin and the patch. With `agentPlus.tokenMode` set to Custom, `codexPlus.tellCodexYourTimeZone` controls the note. Essential features and All features enable it; Interface features disables it.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.tellCodexYourTimeZone` | `true` | The time zone note; used only while `agentPlus.tokenMode` is Custom |

## See also

- [Times and turn figures](times.md)
- [What it costs in tokens](token-costs.md)
