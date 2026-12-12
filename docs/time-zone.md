# Your time zone

When your time zone differs from the time zone of the machine running Codex, as can happen with Remote SSH, the plugin tells Codex both zones and the current time. The plugin skips the note if the zones match or if Codex's own page (the web page Codex draws its conversation in, in the sidebar or a tab) has already sent Codex your time zone through `<codex_apps_client_time_context>` since the last compaction.

The note needs the [work plan plugin](work-plan.md) and the [patch](patch.md).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codexPlus.tellCodexYourTimeZone` | `true` | The time zone note; used only while `agentPlus.tokenMode` is Custom |

## See also

- [Times and turn figures](times.md)
- [What it costs in tokens](token-costs.md)
