// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The CODEX_HOME the window runs against: one conversation written by test/render/lib/fake-codex-home.js for each
 * entry of THREADS, and a config.toml that sends every turn to fake-model.js. Each conversation's cwd is changed to the folder
 * the window opens, since the session list shows only conversations whose cwd is in the workspace. The provider sets
 * requires_openai_auth = false, so Codex's page does not ask anyone to sign in.
 *
 * Codex listens on <CODEX_HOME>/ipc/ipc.sock, and a Unix socket's path is limited to about 104 bytes, so the home has to
 * be under a short folder: run.js puts it in the system's temporary folder.
 *
 * The first conversation also has a work plan block (PLAN_BLOCK) after its first message, recorded the way Codex records
 * the plugin's injection, so that the information box shows a Work plan line.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const render = require('../../render/lib/fake-codex-home');

const THREADS = [
  { id: render.THREAD, title: 'Can you find where the retry delay for the inventory sync is set?' },
  { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61', title: 'Why does the nightly export skip archived rows?' },
  { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62', title: 'Add a dry-run flag to the cleanup script' },
];
/* Two more, left out of THREADS so that no step counts them: a run of `codex exec` in the window's folder, which the
   session list leaves out while codexPlus.hideBackgroundSessions is on, and a conversation in a folder the window does
   not open (elsewhereFolder), which Agent Plus still gives to extensions that link to conversations. */
const BACKGROUND = { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a71', title: 'Import the nightly feed (run by codex exec)' };
const ELSEWHERE = { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a72', title: 'Rename the staging bucket in the other project' };
const elsewhereFolder = (folder) => path.join(path.dirname(folder), 'elsewhere');
/* Only held() writes it, for the step where another process holds its writer lock. It is in ELSEWHERE's folder so that
   nothing before that step has loaded or listed it. */
const HELD = { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a73', title: 'Check the lock timeout of the export job' };
const PROVIDER = 'fake';
const PLAN_DIR = path.join('plugins', 'data', 'agent-work-plan-codex-extras');
const PLAN_BLOCK = "This conversation's work plan (1 doing). Only open rows are shown.\n\n> 1. Find the retry delay   [doing]";

/* A developer message holding the work plan block, after the line of the conversation's first message. */
function withPlan(text) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.includes('"id":"msg_u0"'));
  if (at < 0) return text;
  const stamp = JSON.parse(lines[at]).timestamp;
  lines.splice(at + 1, 0, JSON.stringify({ timestamp: stamp, type: 'response_item', payload: { type: 'message', role: 'developer',
    content: [{ type: 'input_text', text: PLAN_BLOCK }] } }));
  return lines.join('\n');
}

/* Writes one rollout per thread of `threads` into the `top` folder of `home`, dating thread i `ago(i)` days back, and
   returns the files written. */
function rollouts(home, { folder, threads, top = 'sessions', ago = (i) => i, edit = (text) => text }) {
  const cwd = JSON.stringify(folder).slice(1, -1);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'cxp-fake-'));
  const written = [];
  try {
    threads.forEach((t, i) => {
      const made = render.write(path.join(scratch, String(i)), { days: [[ago(i), render.FOUR.length]] });
      const sessions = path.join(made.codexHome, 'sessions');
      for (const rel of fs.readdirSync(sessions, { recursive: true })) {
        const from = path.join(sessions, rel);
        if (!from.endsWith('.jsonl')) continue;
        const text = fs.readFileSync(from, 'utf8').split(render.THREAD).join(t.id).split(render.CWD).join(cwd)
          .split('"model_provider":"openai"').join(`"model_provider":"${PROVIDER}"`)
          .split(render.FOUR[0].user).join(t.title);
        const to = path.join(home, top, path.dirname(rel), path.basename(rel).split(render.THREAD).join(t.id));
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, edit(text, i));
        written.push(to);
      }
    });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return written;
}

function write(home, { folder, modelUrl }) {
  rollouts(home, { folder, threads: THREADS, edit: (text, i) => (i === 0 ? withPlan(text) : text) });
  rollouts(home, { folder, threads: [BACKGROUND], ago: () => 1,
    edit: (text) => text.split('"source":"vscode"').join('"source":"exec"').split('"originator":"codex_vscode"').join('"originator":"codex_exec"') });
  /* Codex takes a thread's updated_at from its rollout's time when it first lists it, so this one is dated with its turns,
     not counted as active since the window started. */
  const twoDaysAgo = new Date(Date.now() - 2 * 86400e3);
  for (const f of rollouts(home, { folder: elsewhereFolder(folder), threads: [ELSEWHERE], ago: () => 2 })) fs.utimesSync(f, twoDaysAgo, twoDaysAgo);
  config(home, { modelUrl });
  return { home, threads: THREADS };
}

/* The config.toml alone, which sends every turn to the made-up model at `modelUrl`. */
function config(home, { modelUrl }) {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.toml'), [
    `model = "${render.MODEL}"`, `model_provider = "${PROVIDER}"`, 'model_reasoning_effort = "high"', '',
    `[model_providers.${PROVIDER}]`, 'name = "Made-up model for the tests"', `base_url = "${modelUrl}"`, 'wire_api = "responses"',
    'requires_openai_auth = false', '', '[analytics]', 'enabled = false', ''].join('\n'));
}

/* Conversations Codex archived some time ago: the rollouts go under archived_sessions/, and each one's turns and file
   time are set to its `days` before now. */
function archived(home, { folder, threads }) {
  const files = rollouts(home, { folder, threads, top: 'archived_sessions', ago: (i) => threads[i].days });
  files.forEach((f) => { const t = threads.find((x) => f.includes(x.id)); const at = new Date(Date.now() - t.days * 86400e3); fs.utimesSync(f, at, at); });
  return files;
}

/* Writes HELD's rollout, dated two days back like ELSEWHERE's. */
function held(home, { folder }) {
  const twoDaysAgo = new Date(Date.now() - 2 * 86400e3);
  for (const f of rollouts(home, { folder: elsewhereFolder(folder), threads: [HELD], ago: () => 2 })) fs.utimesSync(f, twoDaysAgo, twoDaysAgo);
  return HELD;
}

/* A conversation whose last message from the user is LONG_LINES lines long, enough to fold at the default of 8 of
   codexPlus.foldedMessageLines but not at 20, for the long message steps of ui.js and ui-look.js. It is in ELSEWHERE's
   folder, like HELD, so that nothing before those steps lists it. */
const LONG = { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a74', title: 'Plan the release checklist for the inventory sync' };
const LONG_LINES = 14;
const LONG_TEXT = Array.from({ length: LONG_LINES }, (_, i) => `Check ${String(i + 1).padStart(2, '0')}: confirm step ${i + 1} of the release checklist.`).join('\n');
function long(home, { folder, thread = LONG, text = LONG_TEXT }) {
  const twoDaysAgo = new Date(Date.now() - 2 * 86400e3);
  const last = render.FOUR[render.FOUR.length - 1].user;
  const edit = (t) => t.split(JSON.stringify(last).slice(1, -1)).join(JSON.stringify(text).slice(1, -1));
  for (const f of rollouts(home, { folder: elsewhereFolder(folder), threads: [thread], ago: () => 2, edit })) fs.utimesSync(f, twoDaysAgo, twoDaysAgo);
  return thread;
}
/* The same, with the long message one of Codex Plus's own notices, which the page folds to one line like a hook's prompt. */
const LONG_NOTICE = { id: '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a75', title: 'Check the nightly export after the release' };
const LONG_NOTICE_TEXT = `Codex Plus notice, not a message from the user: work this conversation left running has ended.\n${LONG_TEXT}`;
const longNotice = (home, { folder }) => long(home, { folder, thread: LONG_NOTICE, text: LONG_NOTICE_TEXT });

/* A wake-up of `thread`, as the work plan's set_wakeup tool writes one (src/wakeup.js), so the Agent map has a timer. */
function wakeup(home, thread, { everyMinutes = 45, prompt = 'Check whether the nightly export has finished.' } = {}) {
  const dir = path.join(home, PLAN_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const now = Math.floor(Date.now() / 1000);
  fs.writeFileSync(path.join(dir, `${thread}.wakeup`), JSON.stringify({ everyMinutes, prompt, setAt: now, expiresAt: now + 7 * 86400 }));
}

module.exports = { write, config, wakeup, archived, held, long, longNotice, THREADS, BACKGROUND, ELSEWHERE, HELD, LONG, LONG_LINES, LONG_TEXT,
  LONG_NOTICE, LONG_NOTICE_TEXT, elsewhereFolder, PLAN_BLOCK };
