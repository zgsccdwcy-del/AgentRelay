'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { ClaudeUsage, readWindows, parseUsage } = require('../src/core/claude-usage');
const { Claude } = require('../src/core/adapters/claude');
const { Engine } = require('../src/core/engine');
const { Store } = require('../src/core/store');

const MIN = 60_000;
const NOW = Date.UTC(2026, 2, 16, 3, 20);
const settings = { on: true, usage: true };
const limits = (used = 38) => [
  { kind: 'session', group: 'session', percent: used, resets_at: new Date(NOW + 80 * MIN).toISOString(), is_active: false },
  { kind: 'weekly_all', group: 'weekly', percent: 43, resets_at: new Date(NOW + 3 * 86400000).toISOString() },
];
function output(rows = limits(), final = {}) {
  return ['unstructured entry', '{"ignored":',
    JSON.stringify({ type: 'system', subtype: 'init', cwd: 'private', permissions: [] }),
    JSON.stringify({ type: 'assistant', local_command_run: { command: 'usage' },
      usage_report: { session: {}, rate_limits: { limits: rows, extra_usage: { ignore: 'private' } } } }),
    JSON.stringify({ type: 'result', result: 'Last 24h · 1 request · 1 session\nLast 7d · 1,228 requests · 19 sessions',
      is_error: false, num_turns: 0, local_command: 'usage', total_cost_usd: 0, ...final })].join('\r\n');
}
function fixture(t) {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-usage-'));
  const cacheFile = path.join(dir, 'claude-usage.json');
  const log = [];
  const world = { account: 'A', response: { code: 0, stdout: output() }, command: 'standalone', desktop: 'bundled' };
  const a = { id: 'claude', name: 'Claude', home: dir, mode: 'auto', processNames: [], usageFile: cacheFile,
    command: () => world.command, desktopCommand: () => world.desktop, childEnv: () => ({}),
    detect: () => ({ installed: true, running: true }), account: () => world.account, desktopMismatch: () => !!world.mismatch,
    scan: async () => [] };
  a.usage = new ClaudeUsage(a, async (...args) => { log.push(args); return world.response; });
  a.quota = (options) => a.usage.read(options);
  const read = (force = false) => a.quota({ settings, force });
  const status = (at, used = 72) => fs.writeFileSync(cacheFile, JSON.stringify({ at, five_hour: { used_percentage: used, resets_at: (NOW + 2 * 3600000) / 1000 } }));
  return { a, dir, advance: (ms) => now += ms, status, log, world, read };
}

test('Claude /usage: parse only verified plan rows, normalized offsets and machine counts', () => {
  const rows = limits();
  rows.unshift({ kind: 'weekly_sonnet', percent: 91 }, { kind: 'spend_limit', percent: 99 });
  rows.push({ kind: 'weekly_opus', percent: 100 });
  const q = parseUsage(output(rows), NOW);
  assert.deepEqual(q, { at: NOW, windows: [
    { hours: 5, used: 38, resetsAt: NOW + 80 * MIN },
    { hours: 168, used: 43, resetsAt: NOW + 3 * 86400000 },
  ], stats: { dayRequests: 1, weekRequests: 1228 } });
  assert.ok(!JSON.stringify(q).includes('private'));
  assert.equal(readWindows({ limits: [{ kind: 'session', percent: 0, resets_at: '2026-03-16T14:30:00+09:00' }] }, NOW)[0].resetsAt, Date.UTC(2026, 2, 16, 5, 30));
});
test('Claude /usage: never parse ordinary assistant messages, failed results or nonzero turns', () => {
  assert.equal(parseUsage('Current session: 90% used', NOW), null);
  for (const patch of [{local_command:'other'}, {num_turns:1}, {total_cost_usd:0.1}, {is_error:true}]) {
    assert.equal(parseUsage(output(limits(), patch), NOW), null);
  }
  assert.equal(parseUsage(output().replace('"command":"usage"', '"command":"other"'), NOW).windows.length, 0);
  assert.equal(parseUsage(output([], { result: 'unavailable' }), NOW), null);
});
test('Windows ignore missing, expired or malformed values, keep valid zero and decimals', () => {
  const shape = (percent, reset) => readWindows({limits:[{kind:'session', percent, resets_at:reset}]}, NOW);
  for (const bad of [-1, 101, undefined, null, false, [], '0%', '', NaN, Infinity]) assert.deepEqual(shape(bad), []);
  for (const reset of [NOW - 1, NOW, 'yesterday', 0, true, '2026-02-05T03:21:00Z']) assert.deepEqual(shape(10, reset), []);
  assert.equal(shape('0', (NOW + MIN)/1000)[0].used, 0);
  assert.equal(shape(42.25, NOW + MIN)[0].used, 42.25);
  assert.deepEqual(readWindows({ seven_day: { used_percentage: 100, resets_at: NOW / 1000 + 5 } }, NOW),
    [{ hours: 168, used: 100, resetsAt: NOW + 5000 }]);
});
test('Claude reader: explicit opt-in, no session, no tools and no recurrent model prompt', async (t) => {
  const f = fixture(t);
  assert.equal(await f.a.quota({settings:{usage:false}}), null);
  assert.equal(await f.a.quota({settings:{usage:true,on:false}}), null);
  assert.equal(await f.a.quota(), null);
  assert.equal(f.log.length, 0);
  const q = await f.read(); assert.equal(q.source, 'usage'); assert.equal(q.advisory, true);
  const [name, args, options] = f.log[0];
  assert.equal(name, 'standalone'); assert.equal(options.cwd, f.dir);
  assert.deepEqual(args.slice(0,2), ['--print', '/usage']);
  assert.equal(args[args.indexOf('--tools') + 1], '');
  for (const flag of ['--no-session-persistence', '--strict-mcp-config', '--safe-mode', '--verbose']) assert.ok(args.includes(flag));
  assert.ok(!args.includes('--resume'));
  assert.equal(fs.existsSync(f.a.usageFile), false);
});
test('Claude reader: 5 minute interval, force refresh, single flight and short retry on failure', async (t) => {
  const f = fixture(t);
  await Promise.all([f.read(), f.read(true), f.read(true)]);
  assert.equal(f.log.length, 1);
  f.advance(4 * MIN); await f.read(); assert.equal(f.log.length, 1);
  f.advance(MIN); await f.read(); assert.equal(f.log.length, 2);
  f.world.response = { code: -1, stdout: '' };
  const cached = await f.read(true); assert.equal(cached.stale, true); assert.equal(cached.at, NOW + 5 * MIN);
  assert.equal(f.log.length, 3);
  f.advance(MIN); await f.read(); assert.equal(f.log.length, 4);
  f.advance(31 * MIN); const expired = await f.read(); assert.equal(expired.source,'unavailable'); assert.deepEqual(expired.windows, []);
});
test('Claude reader: reset prompts a check, never invent 100% remaining from an expired meter', async (t) => {
  const f = fixture(t);
  const rows = limits(); rows[0].resets_at = NOW / 1000 + 25;
  f.world.response.stdout = output(rows);
  await f.read();
  f.advance(26000);
  f.world.response = { code: -1, stdout: '' };
  const q = await f.read();
  assert.equal(f.log.length, 2); assert.deepEqual(q.windows.map(w=>w.hours), [168]); assert.ok(q.stale);
});
test('Claude reader: switching account or signing out forgets both old readings and old terminal files', async (t) => {
  const f = fixture(t); f.status(NOW - MIN);
  await f.read(); f.advance(3000);
  f.world.account = 'B'; f.world.response = {code: -1, stdout: ''};
  assert.deepEqual((await f.read()).windows, []);
  f.world.response = { code: 0, stdout: output(limits(91)) }; f.world.mismatch = true;
  const fresh = await f.read(true); assert.equal(fresh.windows[0].used, 91); assert.equal(fresh.desktopMismatch, true);
  f.world.account = null; f.world.response = {code: -1, stdout:''};
  assert.deepEqual((await f.read()).windows, []);
});
test('Claude reader: discard an in-flight response when the account changes or display is disabled', async (t) => {
  const f = fixture(t);
  const pending = f.read(); f.world.account = 'B'; assert.equal(await pending, null);
  const pending2 = f.read(); await f.a.quota({ settings: {usage:false} }); assert.equal(await pending2, null);
});
test('Claude reader: Desktop-only installation, status fallback, counts-only and missing CLI', async (t) => {
  const f = fixture(t);
  f.world.command = null;
  const q = await f.read(); assert.equal(q.windows.length, 2); assert.equal(f.log[0][0], 'bundled');
  f.world.response = { code: 0, stdout: output([]) };
  f.advance(31 * MIN); const stats = await f.read(); assert.equal(stats.source, 'activity');
  assert.equal(stats.windows.length, 0); assert.equal(stats.stats.dayRequests, 1);
  f.status(NOW + 31 * MIN); const saved = await f.read(); assert.equal(saved.source,'statusLine');
  assert.equal(saved.windows[0].used, 72);
  f.world.desktop = null; f.advance(31 * MIN); assert.equal((await f.read()).source, 'noCli');
});
test('Claude Desktop discovery chooses the newest version and ignores unrelated executables', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-desktop-'));
  const create = (folder, v, build) => {
    const d = path.join(home, 'Claude-Data', folder, 'claude-code', v, build);
    fs.mkdirSync(d, {recursive:true}); const file = path.join(d,'claude.exe'); fs.writeFileSync(file,''); return file;
  };
  const a = new Claude({home, env:{LOCALAPPDATA:home}});
  assert.equal(a.desktopCommand(), null);
  create('misc', '99.0.0', 'abcde12345'); create('claude_example', '9.0.0', 'not-a-build');
  create('claude_example','2.1.9','12345678');
  const exe = create('claude_example','2.1.109','d1abc2345611');
  assert.equal(a.desktopCommand(), exe); assert.equal(a.detect([]).installed, true);
});
test('Refreshing Claude from its dialog never scans or resumes tasks', async (t) => {
  const f = fixture(t);
  const store = new Store(f.dir); store.updateSettings({ apps: { claude: {usage:true} }, mode:'continuous' });
  const engine = new Engine({store, adapters:[f.a], listProcesses:()=>[]});
  await engine.check();
  const tasks = engine.apps.get('claude').tasks;
  tasks.push({key:'one',id:'one',app:'claude',reason:'quota',resetsAt:NOW-MIN*2,at:NOW-MIN*3});
  let calls = 0; f.a.resume = f.a.scan = () => { calls++; };
  f.world.response.stdout = output(limits(27));
  assert.equal(await engine.refreshClaude(), true); assert.equal(calls, 0);
  assert.equal(engine.snapshot().apps[0].quota.windows[0].used, 27);
  assert.deepEqual(store.state.handled, {});
  store.updateSettings({apps:{claude:{usage:false}}}); assert.equal(await engine.refreshClaude(), false);
});

test('Prefer a complete Desktop reading over request counts from the standalone CLI', async (t) => {
  const f = fixture(t); f.world.response = {code:0, stdout:output([])};
  const call = f.a.usage.execute;
  f.a.usage.execute = (file, ...rest) => file === 'bundled' ? {code:0, stdout:output(limits(29))} : call(file, ...rest);
  const q = await f.read();
  assert.equal(q.source, 'usage'); assert.equal(q.windows[0].used, 29);
});
test('When a signed out session signs in, its previous reading is not reused', async (t) => {
  const f = fixture(t); f.world.account = null;
  f.status(NOW); await f.read(); f.advance(MIN);
  f.world.account = 'B'; f.world.response = {code:1, stdout:''};
  assert.equal((await f.read()).windows.length, 0);
});
test('Desktop mismatch is checked using directory metadata, without reading chat contents', () => {
  const { fingerprint } = require('../src/core/util');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-profiles-'));
  const profile = '00000000-0000-4000-8000-000000000000';
  const org = '00000000-0000-4000-8000-000000000001';
  const folder = path.join(home,'Claude-Data','claude_example','claude-code-sessions',profile,org);
  fs.mkdirSync(folder,{recursive:true}); fs.writeFileSync(path.join(folder,'local_1.json'),'not read');
  const a = new Claude({home,env:{LOCALAPPDATA:home}});
  assert.equal(a.desktopMismatch(fingerprint(profile,org)),false);
  assert.equal(a.desktopMismatch(fingerprint('different',org)),true);
  assert.equal(a.desktopMismatch(null),false);
});
