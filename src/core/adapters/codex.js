'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { AcpClient } = require('../acp');
const { query, readJson, fingerprint, run, cleanTitle } = require('../util');

const RESTART_WINDOW = 15 * 60_000;

/** Codex desktop app. Continues a task with the app's own queue and wake link. */
class Codex {
  constructor({ home, env = process.env, openUrl, wait = 20000 } = {}) {
    this.id = 'codex'; this.name = 'Codex'; this.mode = 'auto';
    this.processNames = ['chatgpt.exe', 'codex.exe'];
    this.home = env.CODEX_HOME || path.join(home, '.codex');
    this.openUrl = openUrl; this.wait = wait;
  }

  detect(processes) {
    const app = processes.filter((p) => /\\openai\.codex_[^\\]+\\app\\[^\\]+\.exe$/i.test(p.path)).sort((a, b) => a.startedAt - b.startedAt)[0];
    if (app) this.exe = path.join(path.dirname(app.path), 'resources', 'codex.exe');
    return { installed: fs.existsSync(this.home), running: Boolean(app), startedAt: app?.startedAt ?? null };
  }

  account() {
    const tokens = readJson(path.join(this.home, 'auth.json'))?.tokens;
    if (!tokens) return null;
    let subject = '';
    try { subject = JSON.parse(Buffer.from(String(tokens.id_token).split('.')[1], 'base64url')).sub || ''; } catch { /* not a JWT */ }
    return fingerprint(tokens.account_id, subject);
  }

  lastTurn(threadId) {
    return query(path.join(this.home, 'thread_history_1.sqlite'),
      'SELECT turn_id, status, error_json, started_at, completed_at FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1', threadId)[0];
  }

  scan({ since, app }) {
    const threads = query(path.join(this.home, 'state_5.sqlite'),
      `SELECT id, name, title, cwd, source, thread_source, updated_at FROM threads
       WHERE archived = 0 AND updated_at >= ? ORDER BY updated_at`, Math.floor(since / 1000));
    const tasks = [];
    for (const thread of threads) {
      // The main task picks its own sub-agents up again, and "exec" runs belong to whatever program started them.
      if (thread.thread_source === 'subagent' || String(thread.source).includes('subagent') || thread.source === 'exec') continue;
      const turn = this.lastTurn(thread.id);
      if (!turn) continue;
      const task = { app: this.id, id: thread.id, key: turn.turn_id, title: cleanTitle(thread.name || thread.title, thread.id), cwd: thread.cwd };
      if (turn.status === 'failed' && turn.error_json) {
        let error = {};
        try { error = JSON.parse(turn.error_json); } catch { /* unknown shape */ }
        const at = (turn.completed_at || turn.started_at) * 1000;
        if (error.codexErrorInfo === 'usageLimitExceeded' && at >= since) tasks.push({ ...task, at, reason: 'quota' });
      } else if (turn.status === 'inProgress' && app.startedAt) {
        // Closing the app mid-task leaves the turn "in progress" for good. Only count it
        // when it was active right up to the restart, not as a leftover from days ago.
        const active = thread.updated_at * 1000;
        if (active < app.startedAt && active >= app.startedAt - RESTART_WINDOW) tasks.push({ ...task, at: active, reason: 'restart' });
      }
    }
    return tasks;
  }

  async quota() {
    if (!this.exe) return null;
    const client = new AcpClient({ command: this.exe, args: ['app-server'], cwd: this.home });
    try {
      await client.request('initialize', { clientInfo: { name: 'agent-relay', version: '1.0.0' }, capabilities: { experimentalApi: true } }, 30000);
      client.notify('initialized');
      return Codex.judge(await client.request('account/rateLimits/read', { excludeResetCreditDetails: true }, 30000));
    } finally { await client.close(); }
  }

  static judge(result) {
    const limits = result.rateLimitsByLimitId?.codex || result.rateLimits || {};
    const windows = [limits.primary, limits.secondary].filter(Boolean).map((w) => ({
      hours: Math.round((w.windowDurationMins || 0) / 60), used: Math.round(w.usedPercent), resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
    }));
    let allowed = result.ordinaryUsageAllowed;
    if (limits.credits?.hasCredits || limits.credits?.unlimited) allowed = true;
    else if (allowed == null) allowed = !limits.rateLimitReachedType && windows.every((w) => w.used < 100);
    return { allowed: Boolean(allowed), windows };
  }

  async resume(task, { message }) {
    if (!this.exe) return { ok: false, error: 'appClosed' };
    const queued = query(path.join(this.home, 'queue_1.sqlite'), 'SELECT COUNT(*) AS n FROM queued_items WHERE thread_id = ?', task.id)[0].n;
    if (!queued) {
      const result = await run(this.exe, ['queue', '--thread', task.id, '--message', message], { cwd: this.home });
      if (result.code !== 0) return { ok: false, error: result.stderr.trim().slice(-200) };
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.openUrl(`codex://threads/wake/${task.id}`);
      const deadline = Date.now() + this.wait;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (this.lastTurn(task.id)?.turn_id !== task.key) return { ok: true };
      }
    }
    return { ok: false, error: 'noResponse' };
  }

  open(task) { return this.openUrl(`codex://threads/${task.id}`); }
}

module.exports = { Codex };
