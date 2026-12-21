'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Codex } = require('../src/core/adapters/codex');
const { Claude } = require('../src/core/adapters/claude');
const { Antigravity } = require('../src/core/adapters/antigravity');
const { WorkBuddy } = require('../src/core/adapters/workbuddy');
const { parseDuration, nextClockTime } = require('../src/core/util');

const now = Date.now(); const since = now - 24 * 3600_000; const sec = Math.floor(now / 1000);
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'relay-测试-'));
const jsonl = (file, records) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join('\n') + '\n'); };
function database(file, sql) { fs.mkdirSync(path.dirname(file), { recursive: true }); const db = new DatabaseSync(file); db.exec(sql); return db; }

test('Codex: finds limit and restart stops, skips everything else', () => {
  const dir = home(); const root = path.join(dir, '.codex');
  const threads = database(path.join(root, 'state_5.sqlite'), 'CREATE TABLE threads (id, name, title, cwd, source, thread_source, updated_at, archived)');
  const turns = database(path.join(root, 'thread_history_1.sqlite'), 'CREATE TABLE thread_turns (thread_id, turn_id, rollout_ordinal, status, error_json, started_at, completed_at)');
  const limit = JSON.stringify({ message: 'x', codexErrorInfo: 'usageLimitExceeded' });
  const add = (id, status, error, o = {}) => {
    threads.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?,?)').run(id, null, `title ${id}`, 'D:\\x', o.source || 'vscode', o.kind || 'user', o.updated ?? sec - 600, o.archived || 0);
    turns.prepare('INSERT INTO thread_turns VALUES (?,?,?,?,?,?,?)').run(id, `${id}-1`, 1, status, error, sec - 900, status === 'inProgress' ? null : sec - 600);
  };
  add('limit', 'failed', limit); add('other', 'failed', '{"codexErrorInfo":"other"}'); add('done', 'completed', null);
  add('sub', 'failed', limit, { kind: 'subagent' }); add('exec', 'failed', limit, { source: 'exec' }); add('archived', 'failed', limit, { archived: 1 });
  add('continued', 'failed', limit); turns.prepare('INSERT INTO thread_turns VALUES (?,?,?,?,?,?,?)').run('continued', 'continued-2', 2, 'completed', null, sec, sec);
  add('cut', 'inProgress', null); add('leftover', 'inProgress', null, { updated: sec - 20000 }); add('live', 'inProgress', null, { updated: sec });
  threads.close(); turns.close();
  const found = new Codex({ home: dir, env: {} }).scan({ since, app: { startedAt: now - 300_000 } });
  assert.deepEqual(found.map((t) => [t.id, t.reason]).sort(), [['cut', 'restart'], ['limit', 'quota']]);
});

test('Codex: quota verdicts', () => {
  const window = (used) => ({ usedPercent: used, windowDurationMins: 300, resetsAt: 1 });
  assert.equal(Codex.judge({ ordinaryUsageAllowed: true, rateLimits: { primary: window(10) } }).allowed, true);
  assert.equal(Codex.judge({ ordinaryUsageAllowed: null, rateLimits: { primary: window(10) } }).unknown, true);
  assert.equal(Codex.judge({ ordinaryUsageAllowed: null, rateLimits: { primary: window(100) } }).allowed, false);
  assert.equal(Codex.judge({ ordinaryUsageAllowed: false, rateLimits: { primary: window(10) } }).allowed, false);
  assert.equal(Codex.judge({ ordinaryUsageAllowed: false, rateLimits: { primary: window(100), credits: { hasCredits: true } } }).allowed, false);
});

test('Claude: reads the reset time, skips archived, finished and program-run sessions', () => {
  const dir = home(); const projects = path.join(dir, '.claude', 'projects', 'p');
  const stamp = new Date(now - 60_000).toISOString(); const reset = sec + 3600;
  const stop = (id, extra = {}) => ({ type: 'assistant', uuid: `u-${id}`, sessionId: id, cwd: 'D:\\work', timestamp: stamp, isApiErrorMessage: true, error: 'rate_limit', entrypoint: 'claude-desktop',
    apiErrorParams: { rate_limit_info: { resetsAt: reset } }, message: { content: [{ type: 'text', text: 'limit' }] }, ...extra });
  jsonl(path.join(projects, 'a.jsonl'), [{ type: 'user' }, stop('a'), { type: 'system' }]);
  jsonl(path.join(projects, 'b.jsonl'), [stop('b'), { type: 'user', timestamp: stamp }]);
  jsonl(path.join(projects, 'c.jsonl'), [stop('c', { entrypoint: 'sdk-cli' })]);
  jsonl(path.join(projects, 'd.jsonl'), [stop('d')]);
  jsonl(path.join(projects, 'e.jsonl'), [stop('e', { error: 'server_error' })]);
  const meta = path.join(dir, 'Local', 'Claude-Data', 'claude_x', 'claude-code-sessions', 'acc', 'org'); fs.mkdirSync(meta, { recursive: true });
  fs.writeFileSync(path.join(meta, 'local_1.json'), JSON.stringify({ cliSessionId: 'a', title: '写文档' }));
  fs.writeFileSync(path.join(meta, 'local_2.json'), JSON.stringify({ cliSessionId: 'd', title: 'x', isArchived: true }));
  const found = new Claude({ home: dir, env: { LOCALAPPDATA: path.join(dir, 'Local') } }).scan({ since });
  assert.deepEqual(found.map((t) => [t.id, t.title, t.resetsAt]), [['a', '写文档', reset * 1000]]);
});

test('Claude: falls back to the clock time in the message', () => {
  const at = Date.parse('2026-11-11T22:33:52Z'); // 07:33 next day in Tokyo
  const record = { isApiErrorMessage: true, error: 'rate_limit', timestamp: new Date(at).toISOString(), message: { content: [{ text: "You've hit your 5-hour limit · resets 12:20pm (Asia/Tokyo)" }] } };
  assert.equal(new Date(Claude.classify(record).resetsAt).toISOString(), '2026-11-12T03:20:00.000Z');
  assert.equal(Claude.classify({ isApiErrorMessage: true, error: 'authentication_failed', timestamp: record.timestamp }).reason, 'login');
});

test('Antigravity: tells a limit from a disabled account', () => {
  const at = 1_000_000;
  const limit = Antigravity.classify('Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 4h2m3s.', at);
  assert.deepEqual(limit, { reason: 'quota', resetsAt: at + ((4 * 60 + 2) * 60 + 3) * 1000 });
  assert.deepEqual(Antigravity.classify('This service has been disabled in this account for violation of Terms of Service.', at), { reason: 'account' });
  assert.equal(Antigravity.classify('API error (attempt 1): unexpected EOF', at), null);
  const report = (left) => ({ command: { data: { groups: [{ name: 'g', buckets: [{ window: '5h', remaining_fraction: left }] }] } } });
  assert.equal(Antigravity.judge(report(0.2)).allowed, true); assert.equal(Antigravity.judge(report(0)).allowed, false);
});

test('Antigravity: scans saved conversations', () => {
  const dir = home(); const root = path.join(dir, '.gemini', 'antigravity');
  const index = database(path.join(root, 'conversation_summaries.db'), 'CREATE TABLE conversation_summaries (conversation_id, title, preview, workspace_uris, last_modified_time, parent_conversation_id, killed)');
  for (const [id, parent, type] of [['one', '', 17], ['child', 'one', 17], ['fine', '', 15]]) {
    index.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,0)').run(id, id, '', '["file:///D:/my%20work"]', new Date(now - 60_000).toISOString().replace('T', ' ').replace('Z', '+00:00'), parent);
    const db = database(path.join(root, 'conversations', `${id}.db`), 'CREATE TABLE steps (idx INTEGER, step_type INTEGER, step_payload BLOB, error_details BLOB)');
    db.prepare('INSERT INTO steps VALUES (3, ?, ?, NULL)').run(type, Buffer.from('\x08\x01RESOURCE_EXHAUSTED: Individual quota reached. Resets in 1h0m0s.')); db.close();
  }
  index.close();
  const found = new Antigravity({ home: dir, env: {} }).scan({ since });
  assert.deepEqual(found.map((t) => [t.id, t.reason, t.cwd, t.store]), [['one', 'quota', 'D:\\my work', 'antigravity']]);
});

test('WorkBuddy: reads the limit and its reset time', () => {
  const dir = home(); const root = path.join(dir, '.workbuddy');
  const db = database(path.join(root, 'workbuddy.db'), 'CREATE TABLE sessions (id, cwd, user_id, title, custom_title, updated_at INTEGER, last_activity_at INTEGER, deleted_at, transport, is_background_automation)');
  for (const [id, auto] of [['s1', 0], ['s2', 1]]) {
    db.prepare("INSERT INTO sessions VALUES (?, 'D:\\w', 'u', '标题', NULL, ?, ?, NULL, 'local', ?)").run(id, now, now, auto);
    jsonl(path.join(root, 'projects', 'p', `${id}.jsonl`), [{ type: 'message', id: 'm', timestamp: now - 1000, providerData: { error: { message: '429 您的使用量已超出频率限制，将在 2026-10-16 21:05:54 UTC+8 重置，您也可以切换其他模型继续使用。' } } }, { type: 'credit-usage' }]);
  }
  db.close();
  const found = new WorkBuddy({ home: dir, env: {} }).scan({ since });
  assert.deepEqual(found.map((t) => [t.id, t.resetsAt]), [['s1', Date.parse('2026-10-16T13:05:54Z')]]);
});

test('time helpers', () => {
  assert.equal(parseDuration('3h24m5s'), 12245000); assert.equal(parseDuration('45s'), 45000); assert.equal(parseDuration('soon'), null);
  assert.equal(nextClockTime(5, 0, 'am', 'UTC', Date.parse('2026-01-01T05:00:00Z')), Date.parse('2026-01-02T05:00:00Z'));
});
