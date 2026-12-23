'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { AcpClient } = require('../acp');
const { query, fingerprint, run, findOnPath, cleanTitle, parseDuration } = require('../util');

const ERROR_STEP = 17;
const DISABLED = /disabled in this account|violation of (the )?Terms of Service/i;
const LIMITED = /quota reached|RESOURCE_EXHAUSTED|exhausted your (capacity|quota)/i;

/** Antigravity desktop and CLI. Continues a conversation over the Agent Client Protocol. */
class Antigravity {
  constructor({ home, env = process.env, openUrl } = {}) {
    this.id = 'antigravity'; this.name = 'Antigravity'; this.mode = 'auto';
    this.processNames = ['antigravity.exe', 'agy.exe'];
    this.root = path.join(home, '.gemini'); this.env = env; this.openUrl = openUrl;
  }

  detect(processes) {
    const apps = processes.filter((p) => p.name === 'antigravity.exe');
    return { installed: ['antigravity', 'antigravity-cli'].some((d) => fs.existsSync(path.join(this.root, d))),
      running: apps.length > 0, startedAt: apps.length ? Math.min(...apps.map((p) => p.startedAt)) : null };
  }

  account() {
    try { return fingerprint(fs.readFileSync(path.join(this.env.APPDATA || '', 'Antigravity', 'credential-user-scope'), 'utf8')); } catch { return null; }
  }

  command() {
    const local = path.join(this.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe');
    return fs.existsSync(local) ? local : findOnPath('agy.exe', this.env);
  }

  scan({ since }) {
    const tasks = new Map();
    for (const dir of ['antigravity', 'antigravity-cli']) {
      const index = path.join(this.root, dir, 'conversation_summaries.db');
      if (!fs.existsSync(index)) continue;
      const rows = query(index, `SELECT conversation_id AS id, title, preview, workspace_uris, last_modified_time AS modified FROM conversation_summaries
        WHERE parent_conversation_id = '' AND killed = 0 AND last_modified_time >= ?`, new Date(since - 86400_000).toISOString().slice(0, 10));
      for (const row of rows) {
        const at = Date.parse(String(row.modified).replace(' ', 'T'));
        const file = path.join(this.root, dir, 'conversations', `${row.id}.db`);
        if (!(at >= since) || !fs.existsSync(file)) continue;
        const step = query(file, 'SELECT idx, step_type, step_payload, error_details FROM steps ORDER BY idx DESC LIMIT 1')[0];
        const stop = step?.step_type === ERROR_STEP && Antigravity.classify(Buffer.concat([step.step_payload, step.error_details].filter(Boolean)).toString('utf8'), at);
        if (stop) tasks.set(row.id, { app: this.id, id: row.id, key: `${row.id}:${step.idx}`, title: cleanTitle(row.title || row.preview, row.id), cwd: folderOf(row.workspace_uris), store: dir, at, ...stop });
      }
    }
    return [...tasks.values()];
  }

  static classify(text, at) {
    // "The stream was interrupted" also occurs on an idle conversation with no
    // restart evidence. Never turn a transport error or cancellation into a restart.
    if (DISABLED.test(text)) return { reason: 'account' };
    if (!LIMITED.test(text)) return null;
    const left = parseDuration(/Resets? (?:in|after) (\w+)/i.exec(text)?.[1]);
    return { reason: 'quota', resetsAt: left ? at + left : null };
  }

  async quota() {
    const command = this.command();
    if (!command) return null;
    const result = await run(command, ['usage', '--json'], { timeout: 45000 });
    try { return Antigravity.judge(JSON.parse(result.stdout)); } catch { return null; }
  }

  /** Several model groups have separate limits; allow only when none is used up. */
  static judge(report) {
    const windows = (report.command?.data?.groups || []).flatMap((group) => (group.buckets || []).map((bucket) => ({
      group: group.name, hours: bucket.window === 'weekly' ? 168 : parseInt(bucket.window, 10) || 0,
      used: Math.round((1 - bucket.remaining_fraction) * 100), resetsAt: bucket.reset_time ? Date.parse(bucket.reset_time) : null,
    })));
    return windows.length ? { allowed: windows.every((w) => w.used < 100), windows } : null;
  }

  async preflight(task) {
    if (!this.command()) return { ok: false, error: 'noCli' };
    if (!fs.existsSync(task.cwd || '')) return { ok: false, error: 'noFolder' };
    const file = path.join(this.root, task.store || 'antigravity', 'conversations', task.id + '.db');
    if (!fs.existsSync(file)) return { ok: false, error: 'gone' };
    const step = query(file, 'SELECT idx, step_type FROM steps ORDER BY idx DESC LIMIT 1')[0];
    return step?.step_type === ERROR_STEP && task.key === task.id + ':' + step.idx
      ? { ok: true } : { ok: false, error: 'gone' };
  }

  async resume(task, options) {
    let last;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) {
        // Retry only the connection or session load. When a prompt has been
        // submitted we cannot know whether a disconnected server accepted it.
        const check = await this.preflight(task);
        if (!check.ok) return check;
      }
      last = await this.resumeOnce(task, options);
      if (!last.retryLoad || attempt) break;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
    return last;
  }

  client(launch, handlers) { return new AcpClient(launch, handlers); }

  async resumeOnce(task, { message, onPermission, onDone }) {
    const command = this.command();
    if (!command) return { ok: false, error: 'noCli' };
    const cwd = fs.existsSync(task.cwd || '') ? task.cwd : undefined;
    if (!cwd) return { ok: false, error: 'noFolder' };
    let reply = ''; let loading = true; let permissionAsked = false;
    const client = this.client({ command, args: ['acp', '--app-data-dir', task.store || 'antigravity'], cwd }, {
      onPermission: (request) => { permissionAsked = true; return onPermission?.(request); },
      onUpdate: (update) => { if (!loading && update.sessionUpdate === 'agent_message_chunk') reply = (reply + (update.content?.text || '')).slice(-2000); },
    });
    try {
      await client.initialize();
      await client.request('session/load', { sessionId: task.id, cwd, mcpServers: [] });
      const latest = await this.preflight(task);
      if (!latest.ok) { await client.close(); return latest; }
      loading = false;
      const turn = client.request('session/prompt', { sessionId: task.id, prompt: [{ type: 'text', text: message }] }, 0)
        .then(() => (DISABLED.test(reply) ? { ok: false, error: 'accountDisabled' } : LIMITED.test(reply) ? { ok: false, error: 'limitedAgain' } : { ok: true }),
          (error) => ({ ok: false, error: error.message }));
      // Quick refusals arrive within seconds; anything longer is real work.
      let timer;
      const early = await Promise.race([turn, new Promise((resolve) => { timer = setTimeout(resolve, 15000, null); })]);
      clearTimeout(timer);
      if (early) { await client.close(); return early; }
      turn.then(async (result) => { await client.close(); onDone?.(result); });
      return { ok: true, note: 'running', stop: () => client.close() };
    } catch (error) {
      await client.close();
      const retryLoad = loading && !permissionAsked && !DISABLED.test(error.message) && !LIMITED.test(error.message) &&
        /timed out|exited|EOF|ECONN|network|EPIPE/i.test(error.message);
      return { ok: false, error: error.message, retryLoad };
    }
  }

  open() { return this.openUrl('antigravity://open'); }
}

function folderOf(value) {
  const uri = /file:\/\/\/[^"'\]\s,]+/.exec(value || '')?.[0];
  try { return uri ? fileURLToPath(uri) : null; } catch { return null; }
}

module.exports = { Antigravity };
