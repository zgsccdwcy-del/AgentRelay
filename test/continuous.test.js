'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Engine, decide } = require('../src/core/engine');
const { Store, DEFAULT_SETTINGS } = require('../src/core/store');

const MIN = 60_000;
const stop = (app, key, at, overrides = {}) => ({ app, id: 'same-project', key, title: 'Demo', reason: 'quota', at, ...overrides });
const setTime = (t) => {
  let now = Date.UTC(2026, 6, 1, 10);
  t.mock.method(Date, 'now', () => now);
  return (ms = 0) => (now += ms);
};

function fake(t, id) {
  const clock = setTime(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-continuous-'));
  const sent = []; const events = [];
  const world = { account: 'first', allowed: false, tasks: [], queries: 0 };
  const adapter = {
    id, name: id, mode: id === 'workbuddy' ? 'assist' : 'auto', processNames: [],
    accountWithQuota: id === 'codex', detect: () => ({ installed: true, running: true }),
    account: () => world.account, scan: async () => world.tasks,
    quota: async () => {
      world.queries++;
      if (id === 'claude' || id === 'workbuddy') return null;
      return { allowed: world.allowed, windows: [{ used: world.allowed ? 20 : 100, hours: 5 }] };
    },
    resume: async (task) => { sent.push([task.id, task.key, world.account]); return { ok: true }; },
  };
  const restart = () => {
    const store = new Store(dir);
    const engine = new Engine({ store, adapters: [adapter], listProcesses: () => [], defaultMessage: () => 'continue' });
    engine.on('event', (e) => events.push(e));
    return { store, engine, check: (forceQuota = false) => engine.check({ forceQuota }),
      why: () => engine.snapshot().apps[0].tasks[0]?.why };
  };
  return { ...restart(), restart, world, sent, events, clock, adapter };
}

test('Continuous mode is opt-in, persists, releases a capped project and leaves ordinary limits intact', async (t) => {
  const f = fake(t, 'codex');
  assert.equal(f.store.settings.mode, 'auto');
  f.store.updateSettings({ maxPerDay: 1 });
  f.store.state.attempts['codex:same-project'] = [f.clock()];
  f.world.tasks = [stop('codex', 'one', f.clock() - 2 * MIN)];
  f.world.allowed = true; await f.check();
  assert.equal(f.why(), 'tooMany');
  f.store.updateSettings({ mode: 'continuous' });
  const g = f.restart(); assert.equal(g.store.settings.mode, 'continuous');
  await g.check(); assert.equal(f.sent.length, 1);
  g.store.updateSettings({ mode: 'auto' });
  assert.equal(g.store.settings.apps.codex.acrossAccounts, false);
  assert.equal(g.store.settings.maxPerDay, 1);
  f.world.tasks = [stop('codex', 'two', f.clock() - 2 * MIN)];
  await g.check(true); assert.equal(g.why(), 'tooMany'); assert.equal(f.sent.length, 1);
});

test('The same project survives 100 manual switches, repeat checks and restarts without duplicate sends', async (t) => {
  const f = fake(t, 'codex');
  f.store.updateSettings({ mode: 'continuous' });
  let agent = f;
  await agent.check();
  for (let i = 1; i <= 100; i++) {
    f.world.allowed = false;
    f.world.tasks = [stop('codex', 'turn-' + i, f.clock(1000))];
    await agent.check(true); assert.equal(agent.why(), 'quota');
    f.world.account = 'account' + (i % 9);
    f.world.allowed = true;
    f.clock(15100);
    await agent.check();
    assert.equal(f.sent.length, i);
    assert.deepEqual(f.sent.at(-1), ['same-project', 'turn-' + i, f.world.account]);
    if (i % 13 === 0) agent = f.restart();
    await agent.check(true);
    assert.equal(agent.why(), 'handled');
    assert.equal(f.sent.length, i);
  }
  assert.equal(f.events.filter((e) => e.type === 'account').length, 100);
  assert.equal(agent.store.state.accounts.codex.length, 20);
  assert.equal(agent.store.state.attempts['codex:same-project'].length, 20);
  assert.equal(new Set(f.sent.map((x) => x[1])).size, 100);
});

test('An interrupted Claude session remembers its own account beyond 20 switches and a restart', async (t) => {
  const f = fake(t, 'claude');
  f.store.updateSettings({ mode: 'continuous' });
  await f.check();
  f.world.tasks = [stop('claude', 'one', f.clock(100), { resetsAt: f.clock() + 15 * 60 * MIN })];
  await f.check();
  assert.equal(f.why(), 'quota');
  await f.engine.defer('claude', 'one', 30);
  for (let i = 1; i <= 43; i++) { f.clock(1000); f.world.account = 'profile' + i; await f.check(); }
  assert.equal(f.sent.length, 0);
  const g = f.restart();
  f.world.account = 'first'; f.clock(31 * MIN); await g.check();
  assert.equal(g.why(), 'quota', 'returning to the original account still waits for its quota');
  f.world.account = 'different'; f.clock(5000); await g.check(); await g.check();
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0][2], 'different');
});

test('Antigravity re-reads the new account quota even when the old snapshot is fresh', async (t) => {
  const f = fake(t, 'antigravity');
  f.store.updateSettings({ mode: 'continuous' });
  f.world.tasks = [stop('antigravity', 'one', f.clock() - 3 * MIN)];
  await f.check();
  f.world.account = 'B'; f.clock(3000); await f.check(); assert.equal(f.sent.length, 0);
  f.world.allowed = true; f.world.account = 'C'; f.clock(3000); await f.check(); assert.equal(f.sent.length, 1);
  assert.equal(f.world.queries, 3);
});
test('The first app-server identity after an upgrade is a baseline, not a false switch event', async (t) => {
  const f = fake(t, 'codex');
  f.store.state.accounts.codex = [{ id: 'old-auth-file-fingerprint', since: f.clock() - 10 * MIN }];
  f.store.updateSettings({ mode: 'continuous' });
  f.world.tasks = [stop('codex', 'one', f.clock() - 3 * MIN)];
  f.world.allowed = false;
  await f.check(true);
  assert.equal(f.events.filter((e) => e.type === 'account').length, 0);
  f.world.account = 'new-active-account'; f.clock(5000); await f.check(true);
  assert.equal(f.events.filter((e) => e.type === 'account').length, 1);
});

test('Unlimited mode never overrides app availability, user stops, provider decisions or manual-only adapters', () => {
  const now = Date.now();
  const ctx = { now, settings: { ...structuredClone(DEFAULT_SETTINGS), mode: 'continuous' },
    state: { ignored: {}, handled: {}, deferred: {}, attempts: { 'codex:same-project': Array(100).fill(now) } },
    mode: 'auto', accountChanged: true, switchedAt: now - 30000, quota: { allowed: true, at: now }, app: { running: true } };
  const task = stop('codex', 'once', now - MIN);
  const why = (opts, change) => decide({ ...task, ...change }, { ...ctx, ...opts }).why;
  assert.equal(why({}), 'ready');
  assert.equal(why({ quota: { allowed: false, at: now } }), 'quota');
  assert.equal(why({ quota: { allowed: true, at: now - MIN } }), 'quota');
  assert.equal(why({ blocked: true }), 'accountDisabled');
  assert.equal(why({}, { reason: 'account' }), 'accountDisabled');
  assert.equal(why({}, { reason: 'login' }), 'login');
  assert.equal(why({ app: { running: false } }), 'appClosed');
  assert.equal(why({ app: { running: true, identityUnknown: true } }), 'identityUnknown');
  assert.equal(why({ switcher: 'Cockpit Tools', switchedAt: now - 2000 }), 'otherTool');
  assert.equal(why({ switcher: 'Cockpit Tools' }), 'ready');
  for (const [key, value, expected] of [['deferred', { once: now + MIN }, 'deferred'], ['ignored', { once: now }, 'ignored'],
    ['handled', { once: now }, 'handled'], ['pausedUntil', now + MIN, 'paused']]) {
    assert.equal(why({ state: { ...ctx.state, [key]: value } }), expected);
  }
  const quietHours = { on: true, from: '00:00', to: '23:59' };
  if (new Date(now).getHours() === 23) { quietHours.from = '22:00'; quietHours.to = '07:00'; }
  assert.equal(why({ settings: { ...ctx.settings, quietHours } }), 'quietHours');
  assert.equal(why({ accountChanged: false, mode: 'assist' }, { app: 'workbuddy' }), 'assist');
  ctx.settings.apps.codex.on = false;
  assert.equal(why({}), 'off');
});

test('Ask-first sends one ready event per stop and snooze can request another', async (t) => {
  const f = fake(t, 'codex'); f.store.updateSettings({ mode: 'ask' });
  f.world.tasks = [stop('codex', 'once', f.clock() - MIN * 3)];
  await f.check(); f.world.allowed = true; await f.check(true);
  const g = f.restart(); await g.check(); await g.check(true);
  assert.equal(f.events.filter((e) => e.type === 'ready').length, 1);
  await g.engine.defer('codex', 'once', 30);
  f.clock(31 * MIN); await g.check();
  assert.equal(f.events.filter((e) => e.type === 'ready').length, 2);
  assert.equal(f.sent.length, 0);
});
