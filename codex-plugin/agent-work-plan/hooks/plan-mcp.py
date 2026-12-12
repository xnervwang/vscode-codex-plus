#!/usr/bin/env python3
# BSD 3-Clause License
# Copyright (c) 2026, Xnerv Wang
# All rights reserved.

"""The work plan's row command as an MCP server, so a change of row never needs a sandbox approval.

Codex runs shell commands in a sandbox that may write only the workspace and the temporary directory, and the plan lives
under CODEX_HOME. A row changed from the shell therefore stops for an approval every time, which is the one thing a
change of state must not cost. An MCP server is started by Codex itself, outside that sandbox, so the same change made
through one of its tools goes straight through.

It speaks MCP over standard input and output, one JSON-RPC message per line, and offers two tools that take the same
arguments as the row command, and two more that write the conversation's brief as its summary and status commands do.
Every call is handed to plan-row.py's run(), so the rules for what a row or the brief may say live in one place. A path it is given must be a plan file in this plugin's data directory of the Codex home the server was started
for, named by a thread id: the tools write only there.

set_wakeup and clear_wakeup keep a conversation's wake-up, <thread id>.wakeup in the same data directory: the Codex Plus
extension reads it in every window and, when it is due, queues the prompt for that conversation (src/wakeup.js there).

set_title hands the new title to plan_common.request_retitle, which runs plan_common.check_title on it, puts a request
in retitle/ of the same data directory and waits for the window hosting the conversation to answer (src/retitle.js
there). With suggest it renames nothing and only writes the title into the conversation's titling record, as
retitle.py --suggest does.

list_conversations and message_conversation hand their request to messaging.request_message, which puts it in the
messages/ folder Agent Plus's windows share and waits for one of them to answer (Agent Plus's docs/protocol.md,
"Messages between conversations"). The window checks with Codex Plus that this conversation made the call, from its
rollout (src/messages.js there). Such a call can wait about a minute, so it runs on its own thread and the other
tools keep answering.

The six supervise_* tools are for a conversation the user picked as a supervisor in Claude Code Plus's Supervisor panel
(Agent Plus's docs/protocol.md, "Supervisors in any agent"). Each names its caller by Codex Plus's key for the
conversation, codex:<thread>. supervise_list prints the conversations the supervisor looks after (steward.py --key <key>
--list), and supervise_peek prints one conversation's state, plan and latest reply (peeking.peek()); both read files on
this machine only. The other four hand their request to supervising.py (request_relay and the other request_*
functions), which puts it in Claude Code Plus's relay folder and waits for one of its windows to answer. Before carrying
a request out, the window has Codex Plus confirm that this conversation's rollout records the call (src/messages.js
there). All six run on their own threads too.
"""
import importlib.util
import json
import os
import subprocess
import sys
import threading
import time
import types

sys.dont_write_bytecode = not getattr(sys, "pycache_prefix", None)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from plan_path import (BRIEF_WIDTH, PLAN_NAME, PLUGIN_DIR_NAME, SESSION_NAME, STATES, STATUS_PARTS, WAITING_ON,  # noqa: E402
                       WAKEUP_SUFFIX, codex_home, note_suggestion, read_title, title_fault, title_rule, utc_minute,
                       write_atomic)


def load_row_command():
    spec = importlib.util.spec_from_file_location("plan_row", os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                                                           "plan-row.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


ROW = load_row_command()
import plan_common  # noqa: E402
import messaging  # noqa: E402
import peeking  # noqa: E402
import steward_table  # noqa: E402
import supervising  # noqa: E402
PROTOCOL = "2025-06-18"
WAKEUP_DAYS = 7
MAX_EVERY_MINUTES = 24 * 60
MAX_PROMPT_CHARS = 4000
THREAD = {"type": "string", "description": "This conversation's thread id: the value of $CODEX_THREAD_ID in a shell "
          "command, and the name of the plan file without .json."}

PLAN = {"type": "string", "description": "The plan file's absolute path, as the work plan block gives it at the start "
        "of the turn. Before the conversation has a plan, it is "
        "$CODEX_HOME/plugins/data/%s/$CODEX_THREAD_ID.json (CODEX_HOME defaults to ~/.codex)." % PLUGIN_DIR_NAME}
COMMON = {
    "note": {"type": "string", "description": "Replace the row's note; an empty string removes it."},
    "waiting_on": {"type": "string", "enum": list(WAITING_ON) + [""],
                   "description": "Who a waiting row waits on; an empty string removes it."},
    "question": {"type": "string", "description": "With waiting_on user: the one question the user has to answer."},
    "awaits": {"type": "string", "description": "On a waiting row, the conversation or row it waits for. For a "
               "conversation (waiting_on session), give its key: a Claude Code session id, codex:<thread id> or "
               "opencode-plus:<session id>. For a row of this plan (waiting_on other), give its number, such as 4 or 2.1. "
               "An empty string removes it."},
    "awaits_title": {"type": "string", "description": "With awaits set to a conversation's key: that conversation's "
                     "title, needed when no window lists it."},
}
# What Codex's default approval mode reads: a tool that says it is neither destructive nor open-world runs without asking.
# Both hold here - a call changes or adds a row in this plugin's own plan file and nothing else, no tool deletes a row,
# and nothing leaves the machine - and it is the whole reason this server exists (see the module's docstring).
ANNOTATIONS = {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False, "openWorldHint": False}
TOOLS = [
    {"name": "set_row", "description": "Put a row of this conversation's work plan in a state, or change its note, "
     "description, or who it waits on. The time is read from the clock.",
     "annotations": dict(ANNOTATIONS, title="Change a work plan row"),
     "inputSchema": {"type": "object", "required": ["plan", "row"], "additionalProperties": False, "properties": dict({
         "plan": PLAN,
         "row": {"type": "string", "description": "The number in front of the row, such as 3 or 2.1."},
         "state": {"type": "string", "enum": list(STATES), "description": "Leave it out to keep the row's state."},
         "detail": {"type": "string", "description": "Replace the row's description; an empty string removes it."},
     }, **COMMON)}},
    {"name": "add_row", "description": "Add a row to this conversation's work plan, at the end or under another row. "
     "Creates the plan file when the conversation has none.",
     "annotations": dict(ANNOTATIONS, title="Add a work plan row"),
     "inputSchema": {"type": "object", "required": ["plan", "state", "title"], "additionalProperties": False,
                     "properties": dict({
                         "plan": PLAN,
                         "state": {"type": "string", "enum": list(STATES)},
                         "title": {"type": "string"},
                         "under": {"type": "string", "description": "The row to add it under, such as 2."},
                     }, **COMMON)}},
    {"name": "set_summary", "description": "Write this conversation's summary, which Agent Plus shows when its row is "
     "clicked: what the conversation is for, the stage it has reached, and the decisions made that later work must not "
     "forget. Write it for someone coming back to it, in the conversation's language, with no names coined in it. At "
     "most %d wide, a CJK character counting 2 and any other 1; a longer one is refused. The time is read from the clock."
     % BRIEF_WIDTH["summary"],
     "annotations": dict(ANNOTATIONS, title="Write the conversation's summary", idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["plan", "text"], "additionalProperties": False, "properties": {
         "plan": PLAN, "text": {"type": "string", "description": "The summary."}}}},
    {"name": "set_status", "description": "Write where this conversation stands now, in three parts, for someone who "
     "stepped away and has to pick up at once: what you are doing, the latest progress, and who it waits on or the next "
     "step. In the conversation's language; write none in a part with nothing to say. Widths count a CJK character as "
     "2 and any other as 1, and a part past its limit is refused. The time is read from the clock.",
     "annotations": dict(ANNOTATIONS, title="Write where the conversation stands", idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["plan"] + list(STATUS_PARTS), "additionalProperties": False,
                     "properties": dict({"plan": PLAN}, **{part: {"type": "string", "description": "%s, at most %d wide." % (
                         says, BRIEF_WIDTH[part])} for part, says in zip(STATUS_PARTS, (
                             "What you are doing", "The latest progress", "Who it waits on, or the next step"))})}},
    {"name": "set_wakeup", "description": "Set a recurring wake-up for this conversation: every every_minutes minutes "
     "(5 when left out), the prompt is sent to it as a new message as soon as it is idle, so work it still has to do "
     "carries on after a turn ends instead of waiting for the user. It works while the conversation is open in a VS Code "
     "window with the Codex Plus extension, and expires after 7 days. Set one when the user asks for a periodic nudge "
     "or alarm, or before a long stretch of work that must not stall between turns. Write the prompt for the turn it "
     "starts: what it covers (the task the user named, or every open row of the work plan), to check work already "
     "running before starting new work, and to answer with one line when there is nothing to do. Each message it sends "
     "starts with a line saying it comes from the timer and not from the user. Setting it again replaces it. Remove it "
     "with clear_wakeup in the turn the work it covers is done, or once everything left waits on the user; do not leave "
     "it to run out. When you set it, tell the user the interval, that it expires after 7 days, what it covers and when "
     "you will remove it.",
     "annotations": dict(ANNOTATIONS, title="Set this conversation's wake-up", idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["thread", "prompt"], "additionalProperties": False, "properties": {
         "thread": THREAD,
         "prompt": {"type": "string", "description": "The message each wake-up sends."},
         "every_minutes": {"type": "integer", "minimum": 1, "maximum": MAX_EVERY_MINUTES,
                           "description": "Minutes between wake-ups; 5 when left out."},
     }}},
    {"name": "clear_wakeup", "description": "Remove this conversation's wake-up, in the turn the work it covered is done "
     "or once everything left waits on the user.",
     "annotations": dict(ANNOTATIONS, title="Remove this conversation's wake-up", idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["thread"], "additionalProperties": False,
                     "properties": {"thread": THREAD}}},
    {"name": "set_title", "description": "Rename this conversation when the retitle skill says to. The VS Code "
     "window hosting it renames it only when the request came from this conversation, and sets the title without "
     "marks or extra spaces. The tool refuses any title wider than 32. A CJK or full-width character or an emoji "
     "counts as 2, any other character 1. Unless the user asked for this rename in this turn, the tool also refuses it if the title "
     "contains a date, a percentage or a word about progress; if the user chose the current title; or if the "
     "conversation or its supervisor renamed it less than a day ago. The answer comes within about 15 seconds, at "
     "most about 25.",
     "annotations": dict(ANNOTATIONS, title="Rename this conversation", idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["plan", "title"], "additionalProperties": False, "properties": {
         "plan": PLAN, "title": {"type": "string", "description": "The new title."},
         "asked": {"type": "boolean", "description": "True only when the user asked in this turn, in so many words, for "
                   "this conversation to be renamed. When asked is true, the tool checks only the width limit."},
         "suggest": {"type": "boolean", "description": "Record the title as a suggestion instead of renaming, to put it "
                     "to the user in your reply. Not together with asked."}}}},
    {"name": "list_conversations", "description": "List the other conversations on this machine that this one can "
     "message through Agent Plus, in any VS Code window. For each it gives the title, agent and key, says whether a window "
     "shows it, and how to send to it. Load the messages skill before messaging one.",
     "annotations": dict(ANNOTATIONS, title="List the conversations this one can message", readOnlyHint=True, idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["thread"], "additionalProperties": False,
                     "properties": {"thread": THREAD}}},
    {"name": "message_conversation", "description": "Send a message to another conversation on this machine through "
     "Agent Plus. The text arrives as that conversation's input after a first line naming "
     "this conversation; it is not the user's message there. The answer comes within about a minute.",
     "annotations": dict(ANNOTATIONS, title="Message another conversation"),
     "inputSchema": {"type": "object", "required": ["thread", "to", "text"], "additionalProperties": False, "properties": {
         "thread": THREAD,
         "to": {"type": "string", "description": "The other conversation's key, <source id>:<session id>, as "
                "list_conversations gives it."},
         "text": {"type": "string", "description": "The message, at most %d characters." % messaging.MAX_TEXT}}}},
]
SUPERVISE_KEY = {"type": "string", "description": "The conversation's session id, or its key "
                 "<source id>:<session id>, exactly as supervise_list gives it."}
SUPERVISE_ANSWER = (" A VS Code window with Claude Code Plus open carries the request out; the answer comes within about "
                    "15 seconds when no window takes it, at most about %d seconds otherwise.")
TOOLS += [
    {"name": "supervise_list", "description": "List the conversations you look after for the user as their supervisor: "
     "whether you lead or observe each and how each stands now. Load the supervisor skill before acting on one.",
     "annotations": dict(ANNOTATIONS, title="List the conversations this supervisor looks after", readOnlyHint=True,
                         idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["thread"], "additionalProperties": False,
                     "properties": {"thread": THREAD}}},
    {"name": "supervise_peek", "description": "Read one conversation you look after as a supervisor: its title and who "
     "set it, its state, its open work plan rows with the questions it has for the user, and the text of its latest "
     "reply. With said true, the user's latest messages in it in place of the latest reply, oldest first, each with "
     "its time.",
     "annotations": dict(ANNOTATIONS, title="Read a conversation this supervisor looks after", readOnlyHint=True,
                         idempotentHint=True),
     "inputSchema": {"type": "object", "required": ["thread", "key"], "additionalProperties": False, "properties": {
         "thread": THREAD, "key": SUPERVISE_KEY,
         "said": {"type": "boolean", "description": "True for the user's latest messages there instead of its latest reply."}}}},
    {"name": "supervise_relay", "description": "Pass the user's words on to a conversation you lead as its supervisor, "
     "where they arrive as the user's own message, or rename that conversation. Follow the supervisor skill for what "
     "to pass on and when to rename." + SUPERVISE_ANSWER % 65,
     "annotations": dict(ANNOTATIONS, title="Pass a message on, or rename a conversation"),
     "inputSchema": {"type": "object", "required": ["thread", "to", "text"], "additionalProperties": False, "properties": {
         "thread": THREAD, "to": SUPERVISE_KEY,
         "text": {"type": "string", "description": "The whole message to pass on, or the new title."},
         "action": {"type": "string", "enum": list(supervising.ACTIONS), "description": "send (when left out) or rename."},
         "asked": {"type": "boolean", "description": "With rename: true only when the user asked for this rename or "
                   "agreed to the title."}}}},
    {"name": "supervise_manage", "description": "When the user asks for it in this conversation, tick a conversation "
     "for you in Claude Code Plus's Supervisor panel (op take) or untick it (drop), or turn All, including new ones "
     "(all) or New conversations (new) on or off." + SUPERVISE_ANSWER % 40,
     "annotations": dict(ANNOTATIONS, title="Change the conversations this supervisor looks after"),
     "inputSchema": {"type": "object", "required": ["thread", "op"], "additionalProperties": False, "properties": {
         "thread": THREAD,
         "op": {"type": "string", "enum": list(supervising.OPS)},
         "key": {"type": "string", "description": "With take and drop: the conversation's session id, key or exact title."},
         "value": {"type": "string", "enum": list(supervising.SWITCH_VALUES), "description": "With all and new."}}}},
    {"name": "supervise_take_lead", "description": "Take over the lead of a conversation you observe as a supervisor. "
     "First call it with ask true and put the question it gives to the user; only after a clear yes, call it again "
     "without ask." + SUPERVISE_ANSWER % 40,
     "annotations": dict(ANNOTATIONS, title="Take over a conversation"),
     "inputSchema": {"type": "object", "required": ["thread", "key"], "additionalProperties": False, "properties": {
         "thread": THREAD, "key": SUPERVISE_KEY,
         "ask": {"type": "boolean", "description": "True to get the question for the user first."}}}},
    {"name": "supervise_hand_over", "description": "When a notice asks you to hand a conversation you lead to another "
     "supervisor, hand it over with this tool; text is a short note, which Claude Code Plus sends to the conversation."
     + SUPERVISE_ANSWER % 40,
     "annotations": dict(ANNOTATIONS, title="Hand a conversation over"),
     "inputSchema": {"type": "object", "required": ["thread", "key", "text"], "additionalProperties": False, "properties": {
         "thread": THREAD, "key": SUPERVISE_KEY,
         "text": {"type": "string", "description": "The note for that conversation."}}}},
    {"name": "supervise_model", "description": "Change the model or the effort of a conversation you lead, from its next "
     "message, when the user asked for that model or effort; the supervisor skill says when. An empty model keeps the "
     "model, an empty effort keeps the effort when the new model takes it." + SUPERVISE_ANSWER % 40,
     "annotations": dict(ANNOTATIONS, title="Change a conversation's model"),
     "inputSchema": {"type": "object", "required": ["thread", "key"], "additionalProperties": False, "properties": {
         "thread": THREAD, "key": SUPERVISE_KEY,
         "model": {"type": "string", "description": "The model id, as supervise_peek lists it, or \"\"."},
         "effort": {"type": "string", "description": "The effort, one the model lists, or \"\"."}}}},
]
SEND_HOW = 'message_conversation with to "%s"'
# Outcomes that mean the message was not delivered, or a supervisor's request not carried out.
NOT_SENT = ("refused", "notReceived", "untaken", "failed")
WAITING = ("list_conversations", "message_conversation", "supervise_list", "supervise_peek", "supervise_relay",
           "supervise_manage", "supervise_take_lead", "supervise_hand_over", "supervise_model")
# How long supervise_list lets steward.py run.
LIST_SECONDS = 30


class Refused(Exception):
    pass


def trusted_home():
    """The CODEX_HOME this server belongs to, fixed at start.

    An installed copy sits under <CODEX_HOME>/plugins/cache/..., which names its home whatever environment Codex gave
    the server; a copy run from anywhere else falls back to CODEX_HOME or ~/.codex."""
    here = os.path.realpath(os.path.abspath(__file__))
    parts = here.split(os.sep)
    for i in range(len(parts) - 2, 0, -1):
        if parts[i] == "plugins" and parts[i + 1] == "cache":
            return os.sep.join(parts[:i]) or os.sep
    return codex_home()


PLAN_DIR = os.path.realpath(os.path.join(trusted_home(), "plugins", "data", PLUGIN_DIR_NAME))


def plan_path(value):
    # Resolved, so neither a symbolic link nor a look-alike directory elsewhere passes for the plan directory: a server
    # outside the sandbox writes only the plans of the home it was started for.
    path = os.path.realpath(os.path.abspath(os.path.expanduser(str(value or ""))))
    if not PLAN_NAME.match(os.path.basename(path)) or os.path.dirname(path) != PLAN_DIR:
        raise Refused("%s is not a work plan file: a plan is <thread id>.json in %s." % (path, PLAN_DIR))
    return path


def wakeup_file(args):
    thread = args.get("thread") or os.environ.get("CODEX_THREAD_ID") or ""
    if not isinstance(thread, str) or not SESSION_NAME.match(thread):
        raise Refused("thread is this conversation's thread id ($CODEX_THREAD_ID), not %r." % (thread,))
    return os.path.join(PLAN_DIR, thread + WAKEUP_SUFFIX), thread


def set_wakeup(args):
    path, thread = wakeup_file(args)
    prompt = args.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip():
        raise Refused("prompt is the message each wake-up sends, and it is empty.")
    if len(prompt) > MAX_PROMPT_CHARS:
        raise Refused("prompt is %d characters; keep it to %d." % (len(prompt), MAX_PROMPT_CHARS))
    every = args.get("every_minutes", 5)
    if isinstance(every, bool) or not isinstance(every, int) or not 1 <= every <= MAX_EVERY_MINUTES:
        raise Refused("every_minutes is a whole number from 1 to %d, not %r." % (MAX_EVERY_MINUTES, every))
    now = time.time()
    os.makedirs(PLAN_DIR, exist_ok=True)
    write_atomic(path, json.dumps({"thread": thread, "everyMinutes": every, "prompt": prompt.strip(), "setAt": now,
                                   "expiresAt": now + WAKEUP_DAYS * 86400}))
    until = time.strftime("%Y-%m-%d %H:%M UTC", time.gmtime(now + WAKEUP_DAYS * 86400))
    return ("Wake-up set: every %d minute%s, while this conversation is open in a VS Code window with Codex Plus, until "
            "%s. Remove it with clear_wakeup once the work it covers is done." % (every, "" if every == 1 else "s", until))


def clear_wakeup(args):
    path, _ = wakeup_file(args)
    try:
        os.remove(path)
    except FileNotFoundError:
        return "There was no wake-up set for this conversation."
    return "Wake-up removed."


SUGGEST = " Record the suggestion first with set_title and suggest: true."
NOTED = ('Not renamed: %s is kept as a suggestion. Put it to the user in your reply with the reason. If they agree, call '
         "set_title again with asked: true.")
NOTED_AGAIN = "Not noted: %s was already suggested at %s; do not bring it up again."


def suggest_title(path, title):
    session = os.path.basename(path)[:-len(".json")]
    text = " ".join(title.split())
    quoted = json.dumps(text, ensure_ascii=False)
    fault = title_fault(text)
    if fault:
        raise Refused("Not noted: %s." % fault)
    was = (read_title(path) or {}).get("title", "")
    if " ".join(was.split()) == text:
        raise Refused("Not noted: %s is the title already." % quoted)
    try:
        earlier = note_suggestion(path, session, was, text, "", latest=False)
    except OSError as e:
        raise Refused("Not noted: the titling record could not be written (%s)." % e)
    if earlier:
        raise Refused(NOTED_AGAIN % (quoted, utc_minute(earlier["at"]) if earlier["at"] else "an unrecorded time"))
    return NOTED % quoted


def set_title(args):
    path = plan_path(args.get("plan"))
    title = args.get("title")
    if not isinstance(title, str):
        raise Refused("title is the new title, as text.")
    asked, suggesting = args.get("asked") is True, args.get("suggest") is True
    if asked and suggesting:
        raise Refused("Not renamed: asked and suggest cannot be used together.")
    if suggesting:
        return suggest_title(path, title)
    got = plan_common.request_retitle(os.path.basename(path)[:-len(".json")], title, directory=os.path.dirname(path), via="tool",
                                      asked=asked)
    outcome, reason = got.get("outcome"), got.get("reason") or ""
    if outcome == "done":
        return "Renamed to %s." % json.dumps(got.get("title") or "", ensure_ascii=False)
    if outcome == "untaken":
        return "Not renamed: %s." % reason
    if outcome == "unclear":
        return "Unclear whether the title changed: %s." % reason
    rule = None if asked else title_rule(read_title(path))
    raise Refused("Not renamed: %s.%s" % (reason, SUGGEST if rule and rule[0] == "user" else ""))


def message_thread(args):
    thread = args.get("thread") or os.environ.get("CODEX_THREAD_ID") or ""
    if not isinstance(thread, str) or not SESSION_NAME.match(thread):
        raise Refused("thread is this conversation's thread id ($CODEX_THREAD_ID), not %r." % (thread,))
    return thread


def list_conversations(args):
    got = messaging.request_message("list", message_thread(args), via="tool")
    if got.get("outcome") != "listed":
        raise Refused(messaging.describe(got, SEND_HOW))
    return messaging.describe(got, SEND_HOW)


def message_conversation(args):
    to, text = args.get("to"), args.get("text")
    if not isinstance(to, str) or not to.strip():
        raise Refused("to is the other conversation's key, <source id>:<session id>, as list_conversations gives it.")
    if not isinstance(text, str):
        raise Refused("text is the message, as text.")
    got = messaging.request_message("send", message_thread(args), to=to, text=text, via="tool")
    said = messaging.describe(got, SEND_HOW)
    if got.get("outcome") in NOT_SENT:
        raise Refused(said)
    return said


def supervisor(args):
    """codex:<thread>, this conversation's key in Claude Code Plus's table of supervisors."""
    return "codex:" + message_thread(args)


ARG_TEXT = {"to": "the conversation's session id or key", "key": "the conversation's session id or key, or with supervise_manage "
            "its exact title", "text": "the message, the new title or the note", "action": "send or rename",
            "op": "take, drop, all or new", "value": "on or off"}


def text_arg(args, name, default=None):
    value = args.get(name, default)
    if not isinstance(value, str):
        raise Refused("%s is %s, as text." % (name, ARG_TEXT.get(name, "text")))
    return value


def flag_arg(args, name):
    value = args.get(name, False)
    if not isinstance(value, bool):
        raise Refused("%s is true or false, not %r." % (name, value))
    return value


NO_LIST = ("This conversation looks after no conversations: the user picks a supervisor and ticks conversations for it "
           "in Claude Code Plus's Supervisor panel.")
# The first version of the supervisors' table that can name a Codex conversation as a supervisor.
TABLE_VERSION = 5


def supervise_list(args):
    key = supervisor(args)
    table = steward_table.read(steward_table.claude_data_dir())
    if table.version < TABLE_VERSION or key not in table:
        return NO_LIST
    steward = os.path.join(os.path.dirname(os.path.abspath(__file__)), "steward.py")
    # On Windows a child handed this server's stdin, the request pipe the main thread is reading, stalls at its start
    # until that read returns, which is after supervise_list has answered.
    try:
        done = subprocess.run([sys.executable, "-B", steward, "--key", key, "--list", PLAN_DIR], capture_output=True,
                              stdin=subprocess.DEVNULL, timeout=LIST_SECONDS,
                              env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"))
    except (OSError, subprocess.SubprocessError) as e:
        raise Refused("The list could not be read: %s." % e)
    text = done.stdout.decode("utf-8", "replace").strip()
    if done.returncode != 0:
        raise Refused("The list could not be read: %s" % (done.stderr.decode("utf-8", "replace").strip() or
                                                          "steward.py ended with %d." % done.returncode))
    return text or NO_LIST


def supervise_peek(args):
    text = peeking.peek(supervisor(args), text_arg(args, "key"), said=flag_arg(args, "said"))
    if text.startswith("Not done:"):
        raise Refused(text)
    return text


def supervise_request(name, args):
    """Passes the call to supervising.py with the parameters unchanged: Codex Plus matches them against what the rollout
    records."""
    me = supervisor(args)
    if name == "supervise_relay":
        kind = "relay"
        got = supervising.request_relay(me, text_arg(args, "to"), text_arg(args, "text"), action=text_arg(args, "action", "send"),
                                        asked=flag_arg(args, "asked"), via="tool")
    elif name == "supervise_manage":
        kind = "manage"
        got = supervising.request_manage(me, text_arg(args, "op"), key=text_arg(args, "key", ""),
                                         value=text_arg(args, "value", ""), via="tool")
    elif name == "supervise_take_lead":
        kind = "take-lead"
        got = supervising.request_take_lead(me, text_arg(args, "key"), ask=flag_arg(args, "ask"), via="tool")
    elif name == "supervise_model":
        kind = "model"
        got = supervising.request_model(me, text_arg(args, "key"), model=text_arg(args, "model", ""), effort=text_arg(args, "effort", ""),
                                        via="tool")
    else:
        kind = "hand-over"
        got = supervising.request_hand_over(me, text_arg(args, "key"), text_arg(args, "text"), via="tool")
    said = supervising.describe(got, kind)
    if got.get("outcome") in NOT_SENT:
        raise Refused(said)
    return said


def call(name, args):
    if not isinstance(args, dict):
        raise Refused("The arguments are not an object.")
    if name == "supervise_list":
        return supervise_list(args)
    if name == "supervise_peek":
        return supervise_peek(args)
    if name in ("supervise_relay", "supervise_manage", "supervise_take_lead", "supervise_hand_over", "supervise_model"):
        return supervise_request(name, args)
    if name == "list_conversations":
        return list_conversations(args)
    if name == "message_conversation":
        return message_conversation(args)
    if name == "set_title":
        return set_title(args)
    if name == "set_wakeup":
        return set_wakeup(args)
    if name == "clear_wakeup":
        return clear_wakeup(args)
    if name in ("set_summary", "set_status"):
        ns = types.SimpleNamespace(plan=plan_path(args.get("plan")), action=name[4:], text=args.get("text"),
                                   **{part: args.get(part) for part in STATUS_PARTS})
        try:
            return ROW.run(ns)
        except ROW.Refused as e:
            raise Refused(str(e))
    ns = types.SimpleNamespace(plan=plan_path(args.get("plan")), note=args.get("note"),
                               waiting_on=args.get("waiting_on"), question=args.get("question"),
                               awaits=args.get("awaits"), awaits_title=args.get("awaits_title"))
    if name == "set_row":
        ns.action, ns.row, ns.state, ns.detail = "set", str(args.get("row") or ""), args.get("state"), args.get("detail")
        if ns.state is not None and ns.state not in STATES:
            raise Refused("state is one of %s, not %r." % (", ".join(STATES), ns.state))
    elif name == "add_row":
        ns.action, ns.state, ns.title, ns.under = "add", args.get("state"), str(args.get("title") or ""), args.get("under")
        ns.detail = None
        if ns.state not in STATES:
            raise Refused("state is one of %s, not %r." % (", ".join(STATES), ns.state))
        if ns.under is not None:
            ns.under = str(ns.under)
    else:
        raise Refused("There is no tool named %r." % name)
    try:
        return ROW.run(ns)
    except ROW.Refused as e:
        raise Refused(str(e))


def respond(msg):
    method = msg.get("method")
    if method == "initialize":
        return {"protocolVersion": (msg.get("params") or {}).get("protocolVersion") or PROTOCOL,
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "work_plan", "version": "1.0.0"},
                "instructions": "Changes rows of this conversation's work plan and writes its brief; the plan file's "
                                "path is in the work plan block at the start of each turn."}
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        params = msg.get("params") or {}
        try:
            text, error = call(params.get("name"), params.get("arguments") or {}), False
        except Refused as e:
            text, error = str(e), True
        except Exception as e:  # a bug here must not take the server down with it
            text, error = "The work plan tool failed: %s" % e, True
        return {"content": [{"type": "text", "text": text}], "isError": error}
    if method == "ping":
        return {}
    raise KeyError(method)


WRITING = threading.Lock()


def answer(msg):
    reply = {"jsonrpc": "2.0", "id": msg["id"]}
    try:
        reply["result"] = respond(msg)
    except KeyError:
        reply["error"] = {"code": -32601, "message": "Method not found: %s" % msg.get("method")}
    with WRITING:
        sys.stdout.write(json.dumps(reply, ensure_ascii=False) + "\n")
        sys.stdout.flush()


def main():
    waiting = []
    for raw in sys.stdin.buffer:
        line = raw.decode("utf-8", "replace").strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        if not isinstance(msg, dict) or "id" not in msg:
            continue
        if msg.get("method") == "tools/call" and (msg.get("params") or {}).get("name") in WAITING:
            t = threading.Thread(target=answer, args=(msg,), daemon=True)
            t.start()
            waiting.append(t)
            continue
        answer(msg)
    for t in waiting:
        t.join()
    return 0


if __name__ == "__main__":
    sys.exit(main())
