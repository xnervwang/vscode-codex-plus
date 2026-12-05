#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""One command for each event that runs several of this plugin's scripts: hook_runner.py runs the scripts TABLE lists
for the event on standard input in one process, and prints one answer for them all.

    python3 run-event.py "<plugin data directory>" < hook input

The hooks that inject the work plan, tell a supervisor and resume after a compaction, the guard and the hooks that
only mark a wait run as commands of their own (hooks.json).
"""
import os
import sys

# Set before the imports below: hook_runner.py points the cache at the data directory only once it has read the
# argument, so nothing of this file or hook_runner.py is cached, and Codex's copy of the plugin gets no __pycache__.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import hook_runner  # noqa: E402

# Event name -> the scripts to run, in order, each with the seconds it may take, the timeout it had as a command of its
# own. The command's timeout in hooks.json is their sum for that event.
TABLE = {
    "UserPromptSubmit": [("tell-time-zone.py", 30), ("tell-reply-images.py", 30), ("tell-message-from.py", 10), ("mark-waiting.py", 10)],
    "PostToolUse": [("remind-work-plan.py", 30), ("refresh-work-plan.py", 30), ("mark-waiting.py", 10)],
    "Stop": [("nudge-work-plan.py", 30), ("refresh-work-plan.py", 30), ("mark-waiting.py", 10)],
    "SessionStart": [("tell-time-zone.py", 30), ("tell-reply-images.py", 30)],
}

if __name__ == "__main__":
    sys.exit(hook_runner.main(TABLE, "codex"))
