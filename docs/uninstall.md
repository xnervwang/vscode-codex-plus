# Uninstall

Select Codex Plus in VS Code's Extensions view and choose `Uninstall`. Once you uninstall Codex Plus from the last editor on the machine, Codex is back as it was before you installed Codex Plus, apart from the files and settings listed under [What stays after an uninstall](#what-stays-after-an-uninstall).

## What an uninstall puts back

Uninstalling this extension puts Codex's own files back in this editor's extensions folder and in the extensions folder of any other editor that no longer has this extension. Once no editor on the machine has it, the work plan plugin is removed from Codex too. The plans are first copied to `agent-work-plan-plans-<time>` under `CODEX_HOME` (Codex's home folder, `~/.codex` unless you set it).

Removing the plugin deletes its marketplace entry, `codex-plus`, from Codex's `config.toml` and revokes the [trust you gave its hooks](work-plan.md#trusting-the-plugins-hooks).

After Agent Plus takes over, uninstalling Codex Plus leaves the plugin in place and skips the copy to `agent-work-plan-plans-<time>`. Agent Plus moves the plans and removes the plugin. See [When Agent Plus takes over](work-plan.md#when-agent-plus-takes-over).

If Codex Plus could not remove the plugin, the plugin stops doing anything once VS Code has deleted the folder where VS Code keeps this extension's data: on each run the plugin checks whether that folder still exists.

If Codex is already running, it keeps the patched code it loaded until you reload the window. To get Codex's own files back without uninstalling Codex Plus, run `Codex Plus: Remove the Patch from Codex`. See [Patching Codex](patch.md#removing-the-patch).

### The pin on Codex

Codex Plus pins Codex to a version only if you turn on `codexPlus.manageCodexUpdates`. See [Codex's updates](codex-updates.md).

Uninstalling Codex Plus removes the pin it put on Codex, so VS Code can update Codex again during its automatic checks. If you uninstall Codex Plus in a VS Code window, the pin comes off when that window reloads, restarts its extensions or closes; if you uninstall it while VS Code is not running, the pin comes off the next time VS Code starts.

VS Code keeps Codex at its installed version if you chose a specific version of Codex to install before Codex Plus began managing its updates or if you have since gone back to a version older than the one Codex Plus last installed.

## What stays after an uninstall

Agent Plus is a separate extension and stays installed when you uninstall Codex Plus. Claude Code Plus and OpenCode Agent Plus use it too. Uninstall Agent Plus from the Extensions view when none of your extensions need it.

### On disk

Paths are relative to `CODEX_HOME`.

| Path | What is in it | What to do |
|---|---|---|
| `agent-work-plan-plans-<time>/` | Copies of your work plans, one `<thread id>.json` file per conversation. `WHAT-THIS-IS.txt` explains what the files are. Nothing reads this folder. | Delete the folder, or copy the plan files back into `plugins/data/agent-work-plan-codex-plus/` after you install Codex Plus again. |
| `plugins/data/agent-work-plan-codex-plus/` | The work plan plugin keeps its plans, briefs, wake-ups and reply files here. Codex may delete the folder when it removes the plugin. If the folder remains, nothing uses it. | Delete the folder; the plans are in the copy above. |
| `plugins/cache/codex-plus/agent-work-plan/` | The work plan plugin itself, only when Codex Plus could not remove it. `config.toml` then still lists the `codex-plus` marketplace and keeps the trust given to the plugin's hooks. | Delete the folder, the `[marketplaces.codex-plus]` table in `config.toml`, and the `hooks.state` entries elsewhere in `config.toml` whose keys start with `agent-work-plan@codex-plus`. |
| `scratch/<working directory>/<conversation id>/` | The work plan plugin gives each conversation a folder where the model saves the images it links in its replies. Codex Plus leaves these folders in place on uninstall. It deletes a folder only when it deletes a [temporary conversation](session-list.md#temporary-conversations). | Delete the folders you no longer need. |
| `config.toml` | Three settings can leave values in this file: `codexPlus.skillsListBudget` writes `skills.max_context_tokens`; `codexPlus.disabledSkills` writes a `[[skills.config]]` entry with `enabled = false` for each skill it names; `codexPlus.contextWindow` writes `model_context_window`. | Reset the three settings to their defaults before you uninstall so Codex Plus removes the values it wrote, or edit `config.toml` afterwards. See [Codex's list of skills](skills.md) and [The context meter](context-meter.md). |
