'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { WorkBuddy } = require('../src/core/adapters/workbuddy');
const { Store } = require('../src/core/store');
const { decide } = require('../src/core/engine');

const HOUR = 3600_000;
const line = (type, at, credit, extra = {}) => JSON.stringify(type === 'credit-usage'
  ? { type, timestamp: at, providerData: { credit, requestId: extra.request || `r${at}`, stageId: extra.stage || 's1' } }
  : { type, timestamp: at, providerData: { requestId: extra.request || `r${at}`, messageId: extra.message || `m${at}`, rawUsage: { credit, inputTokens: 10 } } });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-wb-'));
  const project = path.join(root, 'projects', 'd-work');
  fs.mkdirSync(path.join(project, 'sess1', 'subagents'), { recursive: true });
  return { root, project, wb: new WorkBuddy({ home: root, env: { WORKBUDDY_CONFIG_DIR: root } }) };
}

test('WorkBuddy credits: today and the last 7 days, each charge counted once', async () => {
  const { project, wb } = setup();
  const now = Date.now(); const midnight = new Date(now).setHours(0, 0, 0, 0);
  fs.writeFileSync(path.join(project, 'sess1.jsonl'), [
    line('credit-usage', now - 60_000, 4.91, { request: 'a', stage: 'x' }),
    line('credit-usage', now - 60_000, 4.91, { request: 'a', stage: 'x' }), // the same charge written twice
    line('function_call', now - 120_000, 1.5, { request: 'b', message: 'm1' }),
    line('message', now - 120_000, 0, { request: 'b', message: 'm2' }), // free
    JSON.stringify({ type: 'message', timestamp: now, providerData: { usage: { requests: 1 } } }), // no credit at all
    line('credit-usage', midnight - 2 * 86400_000, 10), line('credit-usage', midnight - 9 * 86400_000, 99),
    '{"credit": broken',
  ].join('\n'));
  fs.writeFileSync(path.join(project, 'sess1', 'subagents', 'agent-1.jsonl'), line('function_call', now - 30_000, 0.59, { request: 'c' }));
  const quota = await wb.quota({ settings: { balance: 0, balanceAt: 0 } });
  assert.equal(quota.advisory, true);
  assert.deepEqual(quota.windows, []);
  const todayPart = Math.round((4.91 + 1.5 + 0.59) * 100) / 100;
  assert.equal(quota.credits.today, now - 120_000 >= midnight ? todayPart : quota.credits.today);
  assert.equal(quota.credits.week, Math.round((4.91 + 1.5 + 0.59 + 10) * 100) / 100);
  assert.equal(quota.credits.balance, undefined, 'no balance until one is entered');
});

test('WorkBuddy credits: the estimate subtracts only what was spent after the balance was entered', async () => {
  const { project, wb } = setup();
  const now = Date.now(); const setAt = now - 2 * HOUR;
  fs.writeFileSync(path.join(project, 'sess1.jsonl'), [line('credit-usage', setAt - HOUR, 50), line('credit-usage', setAt + HOUR, 3.4), line('function_call', now - 60_000, 1.22)].join('\n'));
  const quota = await wb.quota({ settings: { balance: 1234.56, balanceAt: setAt } });
  assert.equal(quota.credits.balance, Math.round((1234.56 - 3.4 - 1.22) * 100) / 100);
  assert.equal(quota.credits.balanceSet, 1234.56);
  assert.equal(quota.credits.balanceAt, setAt);
  // A file that grew since the last look is read again.
  fs.appendFileSync(path.join(project, 'sess1.jsonl'), `\n${line('credit-usage', now, 2)}`);
  assert.equal((await wb.quota({ settings: { balance: 1234.56, balanceAt: setAt } })).credits.balance, Math.round((1234.56 - 3.4 - 1.22 - 2) * 100) / 100);
  assert.equal(await new WorkBuddy({ home: os.tmpdir(), env: { WORKBUDDY_CONFIG_DIR: path.join(os.tmpdir(), 'no-wb-here') } }).quota({}), null);
});

test('WorkBuddy credits never decide when a task continues', () => {
  const now = Date.now();
  const task = { app: 'workbuddy', id: 'a', key: 'k', reason: 'quota', at: now - 3 * HOUR, resetsAt: now - HOUR };
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'relay-store-')));
  const ctx = { now, settings: store.settings, state: { ignored: {}, handled: {}, attempts: {}, accounts: {} }, app: { running: true }, mode: 'assist',
    quota: { advisory: true, allowed: true, windows: [], credits: { today: 1, week: 2 }, at: now - 4 * HOUR } };
  assert.equal(decide(task, ctx).why, 'assist', 'ready, waiting for the paste, as without credits');
});

test('store: a bad balance is dropped', () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'relay-store-')));
  assert.deepEqual(store.updateSettings({ apps: { workbuddy: { balance: -5, balanceAt: 123 } } }).apps.workbuddy, { on: true, acrossAccounts: false, balance: 0, balanceAt: 0 });
  assert.equal(store.updateSettings({ apps: { workbuddy: { balance: 1234.564, balanceAt: 123 } } }).apps.workbuddy.balance, 1234.56);
});
