'use strict';
// End-to-end check with the real Codex and Claude programs against a fake local API.
// Uses throwaway profiles: no account, no quota and no existing task is touched.
//   node test/live.js
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { AcpClient } = require('../src/core/acp');
const { listProcesses } = require('../src/core/processes');
const { run } = require('../src/core/util');
const { Codex } = require('../src/core/adapters/codex');
const { Claude } = require('../src/core/adapters/claude');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-live-'));
const work = path.join(root, 'work'); fs.mkdirSync(work);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let limited = true; const seen = []; let failures = 0;
const check = (name, ok, extra = '') => { if (!ok) failures++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : extra); };

const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const json = (code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    const events = (list) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(list.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('')); };
    const reset = Math.floor(Date.now() / 1000) + 3600;
    if (req.method !== 'POST') return json(200, { data: [], models: [] });
    if (req.url.includes('/responses')) {
      seen.push(['codex', limited, raw.includes('CONTINUE-MARK')]);
      if (limited) return json(429, { error: { type: 'usage_limit_reached', message: 'limit', plan_type: 'plus', resets_at: reset } });
      return events([{ type: 'response.created', response: { id: 'r' } }, { type: 'response.output_item.done', item: { type: 'message', role: 'assistant', id: 'm', content: [{ type: 'output_text', text: 'done' }] } },
        { type: 'response.completed', response: { id: 'r', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } }]);
    }
    if (req.url.includes('/v1/messages') && !req.url.includes('count_tokens')) {
      seen.push(['claude', limited, raw.includes('CONTINUE-MARK')]);
      if (limited) return json(429, { type: 'error', error: { type: 'rate_limit_error', message: 'limit' } }, { 'anthropic-ratelimit-unified-status': 'rejected', 'anthropic-ratelimit-unified-reset': String(reset), 'anthropic-ratelimit-unified-representative-claim': 'five_hour', 'x-should-retry': 'false' });
      return events([{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'done' } }, { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }]);
    }
    json(200, { input_tokens: 1 });
  });
});

async function codex(port) {
  const app = new Codex({ home: root, env: {} }).detect(listProcesses(new Set(['chatgpt.exe', 'codex.exe'])));
  if (!app.running) return console.log('SKIP Codex: the desktop app is not open');
  const home = path.join(root, 'codex'); fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, 'config.toml'), `model = "gpt-5"\nmodel_provider = "mock"\n[model_providers.mock]\nname = "mock"\nbase_url = "http://127.0.0.1:${port}/v1"\nwire_api = "responses"\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
  process.env.CODEX_HOME = home; // inherited by `codex queue`
  let server2;
  const adapter = new Codex({ home: root, env: { CODEX_HOME: home }, openUrl: async (url) => { await server2.request('thread/resume', { threadId: url.split('/').pop(), excludeTurns: true }); } });
  adapter.detect(listProcesses(new Set(adapter.processNames)));
  const start = async () => { server2 = new AcpClient({ command: adapter.exe, args: ['app-server'], cwd: work }); await server2.request('initialize', { clientInfo: { name: 't', version: '0' }, capabilities: { experimentalApi: true } }); server2.notify('initialized'); };
  await start();
  const { thread } = await server2.request('thread/start', { cwd: work, approvalPolicy: 'never', sandbox: 'read-only' });
  await server2.request('turn/start', { threadId: thread.id, input: [{ type: 'text', text: 'hello', text_elements: [] }] }); await wait(5000);
  await server2.close(); await start(); // what switching accounts does
  const tasks = adapter.scan({ since: Date.now() - 3600_000, app: { startedAt: Date.now() } });
  check('Codex: stopped task found', tasks.length === 1 && tasks[0].reason === 'quota', JSON.stringify(tasks));
  limited = false;
  const result = await adapter.resume(tasks[0], { message: 'CONTINUE-MARK 继续' }); await wait(2500);
  check('Codex: continued in the same task', result.ok && adapter.lastTurn(thread.id).status === 'completed', JSON.stringify(result));
  check('Codex: message sent exactly once', seen.filter((s) => s[0] === 'codex' && !s[1]).length === 1, JSON.stringify(seen));
  check('Codex: no longer listed', adapter.scan({ since: 0, app: { startedAt: Date.now() } }).length === 0);
  await server2.close();
}

async function claude(port) {
  const config = path.join(root, 'claude'); fs.mkdirSync(config);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-test-local', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', CLAUDE_CODE_MAX_RETRIES: '0', LOCALAPPDATA: '', APPDATA: '' };
  const adapter = new Claude({ home: os.homedir(), env });
  const command = adapter.command();
  if (!command) return console.log('SKIP Claude: no claude command');
  // The background service signs in on its own; a key helper gives it the fake key too.
  fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ apiKeyHelper: 'echo sk-test-local' }));
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, projects: { [work.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } } }));
  limited = true;
  const child = { ...adapter.childEnv(), LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA };
  adapter.childEnv = () => child;
  await run(command, ['-p', 'hello'], { cwd: work, env: child, timeout: 90000 });
  // A headless run stands in for an interactive one, which needs a terminal.
  const relabel = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) relabel(f); else if (f.endsWith('.jsonl')) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('"entrypoint":"sdk-cli"', '"entrypoint":"cli"')); } };
  relabel(path.join(config, 'projects'));
  const tasks = adapter.scan({ since: Date.now() - 3600_000 });
  check('Claude: stopped session found', tasks.length === 1 && tasks[0].reason === 'quota', JSON.stringify(tasks));
  if (!tasks.length) return;
  limited = false;
  const result = await adapter.resume(tasks[0], { message: 'CONTINUE-MARK 继续' });
  for (let i = 0; i < 40 && !seen.some((s) => s[0] === 'claude' && s[2]); i++) await wait(1000);
  await wait(3000);
  check('Claude: continued in the background', result.ok && seen.some((s) => s[0] === 'claude' && !s[1] && s[2]), JSON.stringify({ result, seen }));
  check('Claude: no longer listed', adapter.scan({ since: Date.now() - 3600_000 }).length === 0);
  const jobs = await run(command, ['agents', '--json', '--all'], { env: child });
  try { for (const job of JSON.parse(jobs.stdout)) await run(command, ['stop', job.id || job.sessionId], { env: child }); } catch { /* nothing left to stop */ }
}

server.listen(0, '127.0.0.1', async () => {
  const { port } = server.address();
  const only = process.argv[2];
  try { if (only !== 'claude') await codex(port); if (only !== 'codex') await claude(port); } catch (error) { failures++; console.log('FAIL', error.stack); }
  server.close(); console.log(failures ? `${failures} failed` : 'all good'); process.exit(failures ? 1 : 0);
});
