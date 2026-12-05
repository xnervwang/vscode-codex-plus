#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""UserPromptSubmit hook: tell a Codex conversation whether it supervises others or has a supervisor.

A conversation the user picked as a supervisor gets the list of the conversations it looks after and how each stands; a
conversation with a supervisor gets a note naming its lead. Both come from steward.py, which Agent Plus shares with
every agent (docs/protocol.md there, "Shared functions"), run here as Codex Plus's key for the conversation,
codex:<thread>, and its output goes into the turn unchanged.

The table is Claude Code Plus's stewards.json (steward_table.claude_data_dir()), which only its VS Code windows write.
This hook reads it once and stops there when the table does not name this conversation (named() below). A table older
than FIRST_VERSION (5) is treated the same way.
"""
import json
import os
import sys

# Set before the imports below: see inject-work-plan.py.
sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
# The script's folder on the import path: see inject-work-plan.py.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import SESSION_NAME, data_dir, read_payload  # noqa: E402
import plan_agent  # noqa: E402
import steward_table  # noqa: E402


def key_of(payload):
    """This conversation's key in the supervisors' table, or "" when the event has no session id SESSION_NAME
    accepts."""
    thread = str(payload.get("session_id") or "").strip()
    return steward_table.managed_id("%s:%s" % (plan_agent.SOURCE_ID, thread)) if SESSION_NAME.match(thread) else ""


# The first version of the table whose writer knew Codex conversations.
FIRST_VERSION = 5


def named(table, key):
    """True when the table names `key`."""
    if getattr(table, "version", 0) < FIRST_VERSION:
        return False
    return key in table or bool(steward_table.stewards_of(table, key)) or bool((steward_table.lead_entry(table, key) or {}).get("tell"))


def respond(payload, own=None, data=None):
    if payload.get("hook_event_name", "UserPromptSubmit") != "UserPromptSubmit":
        return ""
    key = key_of(payload)
    if not key:
        return ""
    data = data or steward_table.claude_data_dir()
    if not named(steward_table.read(data), key):
        return ""
    import steward
    return steward.turn_text(key, data, own or data_dir())


def main():
    try:
        payload = read_payload()
    except Exception:
        return 0
    if not isinstance(payload, dict):
        return 0
    try:
        text = respond(payload)
    except Exception:
        # The table is written by another program, and the turn must not fail because of what is in it.
        return 0
    if text:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": text}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
