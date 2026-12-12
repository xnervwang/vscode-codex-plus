#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""One hook command for each event on which this plugin runs several scripts. hook_runner.py reads the event from
standard input, runs the scripts TABLE lists for it in one process and prints one answer.

    python3 run-event.py "<plugin data directory>" < hook input

inject-work-plan.py, tell-supervisor.py, resume-work-plan.py and guard-work-plan.py, and mark-waiting.py on the events
where it is the only script, run as commands of their own (hooks.json).
"""
import os
import sys

# Set before hook_runner.py is imported: it points the cache at the data directory only once it has read the argument,
# and until then its own bytecode would go to a __pycache__ in Codex's copy of the plugin.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hook_runner  # noqa: E402

# Event name -> the scripts to run, in order, each with its time limit in seconds. The command's timeout in hooks.json
# is their sum for that event.
TABLE = {
    "UserPromptSubmit": [("tell-time-zone.py", 30), ("tell-reply-images.py", 30), ("tell-skill-search.py", 30), ("tell-message-from.py", 10),
                         ("mark-waiting.py", 10)],
    "PostToolUse": [("remind-work-plan.py", 30), ("refresh-work-plan.py", 30), ("mark-waiting.py", 10)],
    "Stop": [("nudge-work-plan.py", 30), ("refresh-work-plan.py", 30), ("mark-waiting.py", 10)],
    "SessionStart": [("tell-time-zone.py", 30), ("tell-reply-images.py", 30), ("tell-skill-search.py", 30)],
}

if __name__ == "__main__":
    sys.exit(hook_runner.main(TABLE, "codex"))
