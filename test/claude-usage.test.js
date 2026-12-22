'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Claude } = require('../src/core/adapters/claude');
const { decide } = require('../src/core/engine');
const { DEFAULT_SETTINGS } = require('../src/core/store');

function setup(settings) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-claude-'));
  const config = path.join(root, 'claude'); const data = path.join(root, 'data');
  fs.mkdirSync(config);
  if (settings !== undefined) fs.writeFileSync(path.join(config, 'settings.json'), typeof settings === 'string' ? settings : JSON.stringify(settings));
  return { root, config, data, claude: new Claude({ home: root, env: { CLAUDE_CONFIG_DIR: config }, dataDir: data }) };
}
const read = (config) => JSON.parse(fs.readFileSync(path.join(config, 'settings.json'), 'utf8'));

test('Claude status line: added, kept apart from other settings, and removed again', () => {
  const { config, data, claude } = setup({ model: 'opus', permissions: { allow: ['Read'] } });
  assert.equal(claude.statusLineState(), 'none');
  assert.deepEqual(claude.setStatusLine(true), { ok: true });
  const on = read(config);
  assert.equal(on.model, 'opus'); assert.deepEqual(on.permissions, { allow: ['Read'] });
  assert.match(on.statusLine.command, /agentrelay-claude-usage\.ps1/);
  assert.ok(fs.existsSync(path.join(data, 'agentrelay-claude-usage.ps1')));
  assert.ok(fs.existsSync(path.join(config, 'settings.json.agentrelay-backup')));
  assert.equal(claude.statusLineState(), 'ours');
  assert.deepEqual(claude.setStatusLine(true), { ok: true }, 'turning it on twice is harmless');
  fs.writeFileSync(path.join(data, 'claude-usage.json'), '{}');
  assert.deepEqual(claude.setStatusLine(false), { ok: true });
  assert.deepEqual(read(config), { model: 'opus', permissions: { allow: ['Read'] } });
  assert.ok(!fs.existsSync(path.join(data, 'claude-usage.json')), 'the saved reading goes with it');
});

test('Claude status line: never replaces one the person set up, never touches broken settings', () => {
  const mine = { statusLine: { type: 'command', command: 'my-line.sh' } };
  const taken = setup(mine);
  assert.equal(taken.claude.setStatusLine(true).error, 'claudeStatusLineTaken');
  assert.deepEqual(read(taken.config), mine);
  assert.equal(taken.claude.setStatusLine(false).ok, true);
  assert.deepEqual(read(taken.config), mine, 'turning it off leaves their status line alone');
  const broken = setup('{ not json');
  assert.equal(broken.claude.setStatusLine(true).error, 'claudeSettingsBroken');
  assert.equal(fs.readFileSync(path.join(broken.config, 'settings.json'), 'utf8'), '{ not json');
  const fresh = setup();
  assert.equal(fresh.claude.setStatusLine(true).ok, true, 'works without a settings file');
  assert.match(read(fresh.config).statusLine.command, /powershell/);
});

test('Claude status line script: saves the usage and prints a status line', { skip: process.platform !== 'win32' }, () => {
  const { data, claude } = setup({});
  claude.setStatusLine(true);
  const resets = Math.floor(Date.now() / 1000) + 3600;
  const input = JSON.stringify({ model: { display_name: 'Opus' }, rate_limits: { five_hour: { used_percentage: 23.5, resets_at: resets }, seven_day: { used_percentage: 41.2, resets_at: resets + 86400 } } });
  const run = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(data, 'agentrelay-claude-usage.ps1')], { input, encoding: 'utf8' });
  assert.equal(run.stdout.trim(), 'Opus | 5h 24% | 7d 41%');
  return claude.quota().then((quota) => {
    assert.equal(quota.advisory, true);
    assert.deepEqual(quota.windows.map((w) => [w.hours, w.used, w.resetsAt]), [[5, 23.5, resets * 1000], [168, 41.2, (resets + 86400) * 1000]]);
    assert.equal(quota.allowed, true);
    const plain = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(data, 'agentrelay-claude-usage.ps1')], { input: JSON.stringify({ model: { display_name: 'Opus' } }), encoding: 'utf8' });
    assert.equal(plain.stdout.trim(), 'Opus', 'without plan usage (an API key) it just names the model');
  });
});

test('Claude quota: a window that reset is unknown until a new reading', async () => {
  const { data, claude } = setup({});
  fs.mkdirSync(data, { recursive: true });
  const past = Math.floor(Date.now() / 1000) - 60;
  fs.writeFileSync(path.join(data, 'claude-usage.json'), JSON.stringify({ at: Date.now() - 15 * 60_000, five_hour: { used_percentage: 100, resets_at: past }, seven_day: { used_percentage: 70, resets_at: past + 5 * 86400 } }));
  const quota = await claude.quota();
  assert.deepEqual(quota.windows.map((w) => [w.hours, w.used]), [[168, 70]]);
  assert.equal(quota.allowed, true);
  assert.equal(await new Claude({ home: os.tmpdir(), env: {}, dataDir: path.join(os.tmpdir(), 'nothing-here') }).quota(), null);
});

test('Claude Desktop activity fallback parses the official /usage local command', () => {
  const text = 'Last 24h · 137 requests · 5 sessions\nLast 7d · 1,589 requests · 26 sessions';
  assert.deepEqual(Claude.parseActivity(text), { dayRequests: 137, weekRequests: 1589 });
  assert.equal(Claude.parseActivity('Usage unavailable'), null);
});

test('engine: a saved Claude reading never holds a task back, the reported reset time decides', () => {
  const now = Date.now();
  const task = { app: 'claude', id: 'a', key: 'k', reason: 'quota', at: now - 3 * 3600_000, resetsAt: now - 2 * 3600_000 };
  const ctx = { now, settings: structuredClone(DEFAULT_SETTINGS), state: { ignored: {}, handled: {}, attempts: {}, accounts: {} }, app: { running: true }, mode: 'auto',
    quota: { advisory: true, at: now - 4 * 3600_000, allowed: false, windows: [{ hours: 5, used: 100 }] } };
  assert.equal(decide(task, ctx).action, 'resume');
  assert.equal(decide({ ...task, resetsAt: now + 3600_000 }, ctx).action, 'wait');
});
