'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Codex } = require('../src/core/adapters/codex');
const { Claude } = require('../src/core/adapters/claude');
const { WorkBuddy } = require('../src/core/adapters/workbuddy');
const { Antigravity } = require('../src/core/adapters/antigravity');
const { diagnostics } = require('../src/core/diagnostics');
const { Store } = require('../src/core/store');
const { Engine } = require('../src/core/engine');
const { languages, translator } = require('../src/ui/i18n');
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'relay 测试-'));
const task = (key = 'k') => ({ key, id: key, app: 'codex', title: 'example', reason: 'quota', at: Date.now() - 120000 });
function fixture(patch = {}, folder = dir()) {
  const store = new Store(folder);
  const events = []; const sent = [];
  const world = { allowed: false, tasks: [task()] };
  const a = { id: 'codex', name: 'Codex', mode: 'auto', processNames: [], detect: () => ({ installed: true, running: true }),
    scan: async () => world.tasks, account: () => 'A', quota: async () => ({ allowed: world.allowed, windows: [] }),
    resume: async (t) => { sent.push(t.key); return { ok: true }; }, ...patch };
  const engine = new Engine({ store, adapters: [a], defaultMessage: () => 'go', listProcesses: () => [] });
  engine.on('event', (e) => events.push(e));
  return { store, engine, world, sent, events, a, tasks: () => engine.snapshot().apps[0].tasks, force: () => engine.check({ forceQuota: true }) };
}

test('WorkBuddy uses the first charge in Beijing time, even when stages cross midnight', async () => {
  const midnight = Date.parse('2026-01-02T00:00:00+08:00');
  const records = [['a', -30000, 2], ['a', 800, 1.2], ['b', 0, 5], ['c', -6 * 86400000, 1], ['d', -6 * 86400000 - 1, 80]]
    .map(([request, offset, credit]) => ({ request, at: midnight + offset, credit })).reverse();
  const settings = { balanceAt: midnight, balance: 10 };
  const c = WorkBuddy.totals(records, midnight, settings);
  assert.deepEqual(c.days, [1, 0, 0, 0, 0, 3.2, 5]);
  assert.equal(c.today, 5); assert.equal(c.week, 9.2); assert.equal(c.balance, 8.8);
  const wb = new WorkBuddy({ home: dir() });
  wb.creditRecords = () => records;
  const original = Date.now;
  try { Date.now = () => midnight + 60000; assert.deepEqual((await wb.quota({ settings })).credits, c); }
  finally { Date.now = original; }
});
test('Credit alerts fire once per entry, only below threshold, survive restart and honor mute', async () => {
  let balance = 20;
  const patch = { id: 'workbuddy', mode: 'assist', scan: () => [], quota: async ({ settings }) => ({
    advisory: true, windows: [], credits: { balanceAt: settings.balanceAt, balance },
  }) };
  const f = fixture(patch);
  const set = (n) => ({ apps: { workbuddy: { balanceAt: n, balance: 500 } } });
  f.store.updateSettings({ ...set(1), creditAlertBelow: 20 });
  await f.force(); assert.equal(f.events.length, 0);
  balance = 19.99;
  await f.force(); await f.force(); assert.equal(f.events.length, 1);
  assert.equal(f.events[0].type, 'credits');
  const g = fixture(patch, f.store.dir);
  await g.force(); assert.equal(g.events.length, 0);
  g.store.updateSettings({ ...set(2), notify: { quota: false } });
  await g.force(); assert.equal(g.events.length, 0);
  g.store.updateSettings({ creditAlertBelow: 0, notify: { quota: true } });
  await g.force(); assert.equal(g.events.length, 0);
  g.store.updateSettings({ creditAlertBelow: 30 }); await g.force(); assert.equal(g.events.length, 1);
  g.store.updateSettings(set(0)); await g.force(); assert.equal(g.events.length, 1);
});
test('Snooze applies only to this interruption, persists and rechecks all rules', async () => {
  const f = fixture(); f.world.tasks.push(task('other'));
  await f.force(); await f.engine.defer('codex', 'k', 60);
  assert.equal(f.tasks()[0].why, 'deferred');
  assert.ok(new Store(f.store.dir).state.deferred.k > Date.now());
  f.world.allowed = true; await f.force(); assert.deepEqual(f.sent, ['other']);
  f.store.updateSettings({ mode: 'ask' });
  await f.engine.defer('codex', 'k', 0); assert.equal(f.tasks()[0].why, 'ask');
  await f.engine.defer('codex', 'k', 480); f.store.state.deferred.k = Date.now() - 1; f.store.saveState();
  assert.equal(f.tasks()[0].why, 'ask'); assert.equal(f.store.state.deferred.k, undefined);
  assert.equal(f.engine.defer('codex', 'k', -1).ok, false);
});
test('A second click cannot send again after an automatic or manual continuation', async () => {
  const f = fixture(); await f.force();
  const results = await Promise.all([f.engine.resumeNow('codex', 'k'), f.engine.resumeNow('codex', 'k')]);
  assert.equal(results.filter((r) => r.ok).length, 1); assert.equal(f.tasks()[0].why, 'handled');
  assert.equal((await f.engine.resumeNow('codex', 'k')).ok, false); assert.equal(f.sent.length, 1);
});
test('A stopped task gone during a quota lookup or before a click cannot be resumed', async () => {
  const f = fixture(); await f.force(); f.world.tasks = [];
  assert.equal((await f.engine.resumeNow('codex', 'k')).ok, false);
  f.world.tasks = [task()];
  f.a.quota = async () => { f.world.tasks = []; return { allowed: true }; };
  await f.force(); assert.deepEqual(f.sent, []);
});
test('A pause while the first task is starting protects the rest of the queue', async () => {
  const f = fixture(); f.world.tasks.push(task('next')); f.world.allowed = true;
  f.a.resume = async (t) => { f.sent.push(t.key); void f.engine.pause(60); return { ok: true }; };
  await f.force(); assert.deepEqual(f.sent, ['k']); assert.equal(f.tasks()[1].why, 'paused');
});
test('A setting change during an in-flight check is applied before sending', async () => {
  const f = fixture(); let count = 0;
  f.a.quota = async () => {
    if (!count++) { f.store.updateSettings({ mode: 'ask' }); void f.force(); }
    return { allowed: true };
  };
  await f.force(); assert.equal(count, 2); assert.equal(f.tasks()[0].why, 'ask'); assert.equal(f.sent.length, 0);
});
test('Stale, unknown or mismatched Codex readings never authorize automatic sends', async () => {
  const f = fixture({ accountWithQuota: true });
  f.world.allowed = true; f.store.updateSettings({ mode: 'ask' }); await f.force();
  f.store.updateSettings({ mode: 'auto' });
  f.a.quota = async () => { throw Error('offline'); }; await f.force();
  assert.equal(f.tasks()[0].why, 'quotaFailed');
  f.a.account = () => null; f.a.quota = async () => ({ allowed: true }); await f.force();
  assert.equal(f.tasks()[0].why, 'identityUnknown'); assert.equal(f.sent.length, 0);
  const id = { userId: 'sample', workspaceRouting: { chatgptAccountId: 'test' } };
  assert.equal(Codex.identity(id, { accountId: 'other' }), null);
  assert.match(Codex.identity(id, {}), /^[a-f0-9]{16}$/);
  assert.equal(Codex.judge({}), null);
});
test('A failed task stays visible and retries only by deliberate action', async () => {
  const f = fixture({ resume: async () => ({ ok: false, error: 'noCli' }) });
  f.world.allowed = true; await f.force(); await f.force();
  assert.equal(f.tasks()[0].why, 'failed');
  assert.equal(f.events.filter((e) => e.type === 'failed').length, 1);
  f.a.resume = async () => ({ ok: true });
  assert.equal((await f.engine.resumeNow('codex', 'k')).ok, true); assert.equal(f.tasks()[0].why, 'handled');
});
test('A disabled account remains blocked even if the task was handled or ignored', async () => {
  const f = fixture(); f.world.tasks[0].reason = 'account';
  f.store.state.handled.k = Date.now(); await f.force();
  assert.equal((await f.engine.resumeNow('codex', 'k')).error, 'accountDisabled');
  assert.equal(f.engine.defer('codex', 'k', 30).ok, false); assert.equal(f.sent.length, 0);
});
test('Claude removal requires the exact owned command and keeps concurrent edits', () => {
  const pathRoot = dir(); const c = new Claude({ home: pathRoot, dataDir: path.join(pathRoot, '接力 data'), env: { CLAUDE_CONFIG_DIR: pathRoot } });
  const original = '{ "model" : "test" }\r\n';
  fs.writeFileSync(c.settingsFile, original);
  c.setStatusLine(true); c.setStatusLine(false);
  assert.equal(fs.readFileSync(c.settingsFile, 'utf8'), original);
  assert.equal(fs.existsSync(c.statusScript), false);
  c.setStatusLine(true);
  const field = JSON.parse(fs.readFileSync(c.settingsFile)).statusLine;
  const modified = { statusLine: field, model: 'new' };
  fs.writeFileSync(c.settingsFile, JSON.stringify(modified)); c.setStatusLine(false);
  assert.deepEqual(JSON.parse(fs.readFileSync(c.settingsFile)), { model: 'new' });
  for (const statusLine of [{ ...field, command: 'other/agentrelay-claude-usage.ps1' }, { ...field, padding: 2 }, { ...field, extra: 1 }]) {
    const raw = JSON.stringify({ statusLine });
    fs.writeFileSync(c.settingsFile, raw); assert.equal(c.setStatusLine(true).ok, false);
    c.setStatusLine(false); assert.equal(fs.readFileSync(c.settingsFile, 'utf8'), raw);
  }
});
test('Generic interruptions are not evidence of app restarts', () => {
  assert.equal(Antigravity.classify('The stream was interrupted. Please continue the task you were working on.', Date.now()), null);
  assert.equal(Claude.classify({ type: 'user', timestamp: new Date().toISOString() }), null);
});
test('Diagnostics exclude secrets, errors, task details, account IDs, balance and credits', async () => {
  const f = fixture({ quota: async () => ({ credits: { balance: 777.77 }, windows: [{ group: 'private', used: 3 }] }) });
  f.store.updateSettings({ message: 'private', excludeFolders: ['private'], apps: { workbuddy: { balance: 777.77 } } });
  await f.force();
  const snapshot = f.engine.snapshot();
  snapshot.history.push({ error: 'private', title: 'private' });
  const report = diagnostics({ snapshot, settings: f.store.settings, processError: 'private' });
  assert.doesNotMatch(JSON.stringify(report), /private|777\.77|example|balanceAt|creditAlertAt/);
});
test('Both languages cover the same keys and event parameters', () => {
  assert.deepEqual(Object.keys(languages.zh).sort(), Object.keys(languages.en).sort());
  for (const lang of ['zh','en']) {
    const t = translator(lang);
    assert.match(t.event({ type: 'credits', balance: 12, threshold: 123 }, 'WorkBuddy'), /12.*123/);
  }
});
