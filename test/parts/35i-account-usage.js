// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * ACCOUNT & USAGE: requests and answers use the shapes that `codex app-server generate-json-schema` of Codex
 * 26.1021.22027 gives for account/read, account/rateLimits/read, account/usage/read and the two notifications. An
 * Amazon Bedrock account, whose rate limits Codex cannot read (its /status says "Rate limit: Unavailable"), shows the
 * Account line alone; no amount of money is ever shown.
 */
const fake = require('../fake-vscode');

module.exports = async ({ eq }) => {
  const { vscode } = fake.create();
  fake.install(vscode);
  const { createAccountUsage, viewOf, windowName, planName, RELOAD_MS } = require('../../src/account-usage');

  eq([windowName(300), windowName(290), windowName(10080), windowName(10079), windowName(9800), windowName(1440 * 30), windowName(1440 * 2), windowName(90), windowName(null)],
    ['5h', '5h', 'Weekly', 'Weekly', '9800m', 'Monthly', '2-day', '90m', 'Limit'],
    'a window within 5% or a minute of five hours or 30 days, or within a minute of a week, is named for that length, as on Codex\'s page, and any other by its days, hours or minutes');
  eq([planName('team'), planName('business'), planName('prolite'), planName('plus'), planName('edu_plus'), planName('unknown'), planName(null)],
    ['Business', 'Enterprise', 'Pro', 'Plus', 'Edu Plus', '', ''],
    'a plan type gets the name Codex\'s page gives it; a type without one is named by its parts, capitalised, and unknown gets none');

  /* ── an Amazon Bedrock account ── */
  let t = 1000;
  const asked = [];
  const answers = {
    'account/read': { outcome: 'done', result: { account: { type: 'amazonBedrock', usesCodexManagedCredentials: false }, requiresOpenaiAuth: false } },
    'account/rateLimits/read': { outcome: 'failed', reason: 'codex account authentication required to read rate limits' },
    'account/usage/read': { outcome: 'failed', reason: 'codex account authentication required to read token usage' },
  };
  let changes = 0;
  const au = createAccountUsage({ ask: async (m, p, o) => { asked.push([m, o]); return answers[m]; }, onChange: () => changes++, now: () => t });
  eq(await au.load(), { account: [{ label: 'Sign-in', value: 'Amazon Bedrock' }], windows: [], tokens: [] }, 'an Amazon Bedrock account shows the Account line and no usage at all');
  eq(asked, [['account/read', { fallback: false }], ['account/rateLimits/read', { fallback: false }], ['account/usage/read', { fallback: false }]],
    'it asks the three once, on Codex\'s own connection only');
  t += 1000;
  await au.load();
  eq([asked.length, changes], [3, 1], 'coming into view again within a minute asks nothing more');
  t += RELOAD_MS;
  await au.load();
  eq([asked.length, changes], [6, 1], 'after a minute it asks again, and draws nothing new when nothing changed');

  /* ── a ChatGPT account with its windows, merged from notifications ── */
  answers['account/read'] = { outcome: 'done', result: { account: { type: 'chatgpt', email: 'demo.user@example.com', planType: 'pro' }, requiresOpenaiAuth: true } };
  answers['account/rateLimits/read'] = { outcome: 'done', result: { rateLimits: { limitId: 'codex', primary: { usedPercent: 23.4, windowDurationMins: 300, resetsAt: 1794300000 },
    secondary: { usedPercent: 61, windowDurationMins: 10080, resetsAt: 1794800000 }, credits: { hasCredits: true, unlimited: false, balance: '12.50' } } } };
  answers['account/usage/read'] = { outcome: 'done', result: { summary: { lifetimeTokens: 98765432 }, dailyUsageBuckets: [{ startDate: '2026-11-10', tokens: 1234567 }],
    threadUsage: null } };
  t += RELOAD_MS;
  const v = await au.load();
  eq([v.account, v.windows], [[{ label: 'Email', value: 'demo.user@example.com' }, { label: 'Plan', value: 'Pro' }], [{ name: '5h', usedPercent: 23, resetsAt: 1794300000 }, { name: 'Weekly', usedPercent: 61, resetsAt: 1794800000 }]],
    'a ChatGPT account shows its email and plan, and each window\'s share used with when it resets');
  eq(JSON.stringify(v).includes('12.50'), false, 'and no credit balance or other amount of money');
  const before = asked.length;
  au.heard('account/rateLimits/updated', { rateLimits: { primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1794300000 }, secondary: null } });
  eq(au.view().windows.map((w) => w.usedPercent), [40, 61], 'an update is merged into the last answer: what it leaves out stays');
  await new Promise((r) => setImmediate(r));
  eq([asked.slice(before).map(([m]) => m), au.view().windows.map((w) => w.usedPercent)],
    [['account/read', 'account/rateLimits/read', 'account/usage/read'], [23, 61]],
    'and since it left out a window the last answer had, the three reads are sent again at once and their answer is shown');
  au.heard('account/rateLimits/updated', { rateLimits: { primary: { usedPercent: 41, windowDurationMins: 300, resetsAt: 1794300000 },
    secondary: { usedPercent: 62, windowDurationMins: 10080, resetsAt: 1794800000 }, credits: null } });
  await new Promise((r) => setImmediate(r));
  eq([asked.length, au.view().windows.map((w) => w.usedPercent)], [before + 3, [41, 62]], 'an update that keeps every window sends no request');
  au.heard('account/updated', { authMode: 'bedrockAccessKeys', planType: null });
  eq(au.view().account, [{ label: 'Sign-in', value: 'Amazon Bedrock' }], 'a change of sign-in is shown at once');
  eq(viewOf({ account: { type: 'chatgpt', email: null, planType: 'plus' }, limits: null, usage: { summary: {}, dailyUsageBuckets: [{ startDate: '2026-11-10', tokens: 5 }] } }, '2026-11-10'),
    { account: [{ label: 'Sign-in', value: 'ChatGPT' }, { label: 'Plan', value: 'Plus' }], windows: [], tokens: [{ label: 'Tokens today', value: 5 }] }, 'tokens by day are shown when Codex has them, with no money');
  eq(viewOf({ account: { type: 'chatgpt', planType: 'plus' }, usage: { dailyUsageBuckets: [{ startDate: '2026-11-10T00:00:00Z', tokens: 7 }, { startDate: '2026-11-09', tokens: 3 }] } }, '2026-11-10').tokens,
    [{ label: 'Tokens today', value: 7 }], 'a bucket whose startDate carries a time of day still counts for its day, and another day\'s does not');
  const said = [];
  const logged = createAccountUsage({ ask: async (m) => answers[m], now: () => t, log: (line) => said.push(line) });
  await logged.load();
  eq(said, ['account usage: Codex reports token use by day for 1 day(s), 2026-11-10 to 2026-11-10'], 'the days Codex reports token use for are written to the log');
  eq([viewOf({ account: null, read: true }).account, viewOf({ account: null }).account, viewOf({ account: { type: 'somethingNew' }, read: true }).account],
    [[{ label: 'Sign-in', value: 'Not signed in' }], [{ label: 'Sign-in', value: 'Not known yet' }], [{ label: 'Sign-in', value: 'Signed in' }]],
    'with no account the section says so: not signed in once Codex has answered, not known yet before it has; an account of a kind this extension does not know shows as signed in');
  const out = createAccountUsage({ ask: async (m) => (m === 'account/read' ? { outcome: 'done', result: { account: null, requiresOpenaiAuth: true } } : { outcome: 'failed' }), now: () => t });
  eq([out.view().account, (await out.load()).account], [[{ label: 'Sign-in', value: 'Not known yet' }], [{ label: 'Sign-in', value: 'Not signed in' }]],
    'before Codex is asked the section says not known yet, and once account/read answers with no account, not signed in');
  out.heard('account/updated', { authMode: 'apikey' });
  out.heard('account/updated', { authMode: null });
  eq(out.view().account, [{ label: 'Sign-in', value: 'Not signed in' }], 'after a sign-out is heard, the section says not signed in again');

  /* ── handed to Agent Plus's session list, which draws it at the top ── */
  const { accountOf } = require('../../src/session-list-source');
  const view = { account: [{ label: 'Sign-in', value: 'Amazon Bedrock' }], windows: [], tokens: [] };
  eq(accountOf(view, null), { rows: [{ label: 'Sign-in', value: 'Amazon Bedrock' }], bars: [] }, 'the section is what Agent Plus\'s list is given for Codex');

  /* ── no connection: nothing is started to find out ── */
  const quiet = createAccountUsage({ ask: async () => ({ outcome: 'unavailable' }), now: () => t });
  eq((await quiet.load()).account, [{ label: 'Sign-in', value: 'Not known yet' }], 'without Codex\'s connection nothing is asked, and the section says the account is not known yet');

  /* ── the patch hands the notifications over ── */
  const patching = require('../../src/patching');
  patching.installHooks();
  const heard = [];
  const sub = patching.onAccountNotification((m, p) => heard.push([m, p]));
  globalThis.__codexExtrasAppServer('notification', { method: 'account/rateLimits/updated', params: { rateLimits: { primary: null } } });
  globalThis.__codexExtrasAppServer('notification', { method: 'turn/started', params: { threadId: 'x', turn: { id: 't' } } });
  sub.dispose();
  eq(heard, [['account/rateLimits/updated', { rateLimits: { primary: null } }]], 'the patch passes on the account notifications, and only those');
};
