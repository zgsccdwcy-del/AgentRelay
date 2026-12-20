'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Engine, decide, inQuietHours, inFolders } = require('../src/core/engine');
const { Store, DEFAULT_SETTINGS } = require('../src/core/store');

const now = Date.now(); const MIN = 60_000;
const task = (o = {}) => ({ app: 'codex', id: 't', key: 'k', title: 'T', cwd: 'D:\\x', at: now - 30 * MIN, reason: 'quota', ...o });
const context = (o = {}) => ({ now, settings: structuredClone(DEFAULT_SETTINGS), state: { handled: {}, ignored: {}, attempts: {}, pausedUntil: 0 },
  app: { running: true, startedAt: now - 60 * MIN }, quota: { allowed: true, at: now }, blocked: false, accountChanged: false, mode: 'auto', ...o });
const why = (t, c) => { const v = decide(t, c); return `${v.action}:${v.why}`; };

test('decide: continues only when there is room to', () => {
  assert.equal(why(task(), context()), 'resume:ready');
  assert.equal(why(task(), context({ quota: { allowed: false, at: now } })), 'wait:quota');
  assert.equal(why(task(), context({ quota: { allowed: true, at: now - 30 * MIN } })), 'wait:quota', 'a reading from before the stop proves nothing');
  assert.equal(why(task({ app: 'claude', resetsAt: now + MIN }), context({ quota: null })), 'wait:quota');
  assert.equal(why(task({ app: 'claude', resetsAt: now - 2 * MIN }), context({ quota: null })), 'resume:ready');
  assert.equal(why(task({ app: 'claude' }), context({ quota: null })), 'wait:unknownReset');
  assert.equal(why(task(), context({ app: { running: false } })), 'wait:appClosed');
  assert.equal(why(task(), context({ app: { running: true, startedAt: now - 1000 } })), 'wait:starting');
});

test('decide: an account switcher that continues tasks itself goes first', () => {
  const c = (o) => { const x = context({ accountChanged: true, switcher: 'Cockpit Tools', switchedAt: now - MIN, ...o }); x.settings.apps.codex.acrossAccounts = true; x.settings.apps.claude.acrossAccounts = true; return x; };
  assert.equal(why(task(), c()), 'wait:otherTool');
  assert.equal(why(task(), c({ switchedAt: now - 5 * MIN })), 'resume:ready', 'after the head start the task is still stopped, so continue it');
  assert.equal(why(task(), c({ switcher: null })), 'resume:ready');
  assert.equal(why(task({ app: 'claude', resetsAt: now - 2 * MIN }), c({ quota: null })), 'resume:ready', 'only Codex is continued by the switcher');
  assert.equal(why(task({ reason: 'restart' }), context({ switcher: 'Cockpit Tools', app: { running: true, startedAt: now - MIN } })), 'wait:otherTool');
});

test('decide: a disabled account is never worked around', () => {
  const c = context({ accountChanged: true }); c.settings.apps.antigravity.acrossAccounts = true;
  assert.equal(why(task({ app: 'antigravity', reason: 'account' }), c), 'none:accountDisabled');
  assert.equal(why(task({ app: 'antigravity' }), context({ blocked: true })), 'none:accountDisabled');
});

test('decide: switching accounts needs the owner to opt in', () => {
  const c = context({ accountChanged: true });
  assert.equal(why(task(), c), 'wait:accountChanged');
  c.settings.apps.codex.acrossAccounts = true;
  assert.equal(why(task(), c), 'resume:ready');
});

test('decide: personal limits', () => {
  assert.equal(why(task(), context({ state: { handled: { k: 1 }, ignored: {}, attempts: {}, pausedUntil: 0 } })), 'none:handled');
  assert.equal(why(task(), context({ state: { handled: {}, ignored: {}, attempts: { 'codex:t': [now, now, now] }, pausedUntil: 0 } })), 'none:tooMany');
  assert.equal(why(task(), context({ state: { handled: {}, ignored: {}, attempts: {}, pausedUntil: now + MIN } })), 'wait:paused');
  assert.equal(why(task({ app: 'workbuddy', resetsAt: now - 5 * MIN }), context({ quota: null, mode: 'assist' })), 'wait:assist');
  const ask = context(); ask.settings.mode = 'ask'; assert.equal(why(task(), ask), 'wait:ask');
  const hours = { on: true, from: '23:00', to: '07:00' };
  assert.equal(inQuietHours(hours, new Date(2026, 0, 1, 2)), true); assert.equal(inQuietHours(hours, new Date(2026, 0, 1, 12)), false);
  assert.equal(inFolders('C:\\Users\\a\\.bot\\work', ['c:/users/a/.bot/']), true); assert.equal(inFolders('C:\\Users\\a\\.botany', ['C:\\Users\\a\\.bot']), false);
});

function setup(adapterOptions = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-engine-'));
  const sent = []; const events = [];
  const world = { account: 'A', tasks: [], allowed: false, startedAt: now - 60 * MIN };
  const adapter = { id: 'codex', name: 'Codex', mode: 'auto', processNames: [], detect: () => ({ installed: true, running: true, startedAt: world.startedAt }),
    account: () => world.account, scan: async () => world.tasks, quota: async () => ({ allowed: world.allowed, windows: [{ hours: 5, used: world.allowed ? 10 : 100, resetsAt: 1 }] }),
    resume: async (t) => { sent.push(t.id); return { ok: true }; }, open: async () => {}, ...adapterOptions };
  const store = new Store(dir);
  const engine = new Engine({ adapters: [adapter], store, listProcesses: () => [], defaultMessage: () => 'go', askPermission: async () => null });
  engine.on('event', (e) => events.push(e.type));
  return { dir, sent, events, world, store, engine };
}

test('engine: waits for quota, continues once, survives a restart without repeating', async () => {
  const { dir, sent, events, world, engine } = setup();
  world.tasks = [task()];
  await engine.check(); assert.deepEqual(sent, []); assert.ok(events.includes('stopped') && events.includes('quota'));
  world.allowed = true; await engine.check({ forceQuota: true }); await engine.check({ forceQuota: true });
  assert.deepEqual(sent, ['t']); assert.equal(events.filter((e) => e === 'resumed').length, 1);
  assert.ok(new Store(dir).state.handled.k, 'remembered on disk');
});

test('engine: account switch is recorded and respected', async () => {
  const { sent, events, world, store, engine } = setup();
  await engine.check(); world.tasks = [task({ at: Date.now() })]; world.allowed = true;
  await new Promise((resolve) => setTimeout(resolve, 5));
  world.account = 'B'; await engine.check({ forceQuota: true });
  assert.ok(events.includes('account')); assert.equal(engine.snapshot().apps[0].tasks[0].why, 'accountChanged'); assert.deepEqual(sent, []);
  assert.equal((await engine.resumeNow('codex', 'k')).ok, true); assert.deepEqual(sent, ['t']);
  assert.ok(!JSON.stringify(store.state).includes('@'));
});

test('engine: failures are reported and ignoring works', async () => {
  const { events, world, engine } = setup({ resume: async () => { throw new Error('boom'); } });
  world.tasks = [task()]; world.allowed = true; await engine.check({ forceQuota: true });
  assert.ok(events.includes('failed')); assert.equal(engine.runs.size, 0);
  world.tasks = [task({ key: 'k2' })]; world.allowed = false; await engine.check({ forceQuota: true });
  await engine.setIgnored('codex', 'k2', true); assert.equal(engine.snapshot().apps[0].tasks[0].why, 'ignored');
});

test('store: bad values fall back instead of breaking', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-store-'));
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ maxAgeHours: 9999, mode: 5, excludeFolders: null, quietHours: { from: 'x' }, apps: { codex: 'no' }, evil: 1 }));
  const { settings } = new Store(dir);
  assert.equal(settings.maxAgeHours, 168); assert.equal(settings.mode, 'auto'); assert.deepEqual(settings.excludeFolders, []);
  assert.equal(settings.quietHours.from, '23:00'); assert.equal(settings.apps.codex.on, true); assert.equal('evil' in settings, false);
});
