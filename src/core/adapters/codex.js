'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { AcpClient } = require('../acp');
const { DatabaseSync } = require('node:sqlite');
const { query, fingerprint, run, cleanTitle } = require('../util');

const RESTART_WINDOW = 15 * 60_000;
const LAST_TURN = 'SELECT turn_id, status, error_json, started_at, completed_at FROM thread_turns WHERE thread_id = ? ORDER BY rollout_ordinal DESC LIMIT 1';

/** Codex desktop app. Continues a task with the app's own queue and wake link. */
class Codex {
  constructor({ home, env = process.env, openUrl, wait = 20000 } = {}) {
    this.id = 'codex'; this.name = 'Codex'; this.mode = 'auto';
    this.processNames = ['chatgpt.exe', 'codex.exe'];
    this.accountWithQuota = true;
    this.home = env.CODEX_HOME || path.join(home, '.codex');
    this.openUrl = openUrl; this.wait = wait;
  }

  detect(processes) {
    const app = processes.filter((p) => /\\openai\.codex_[^\\]+\\app\\[^\\]+\.exe$/i.test(p.path)).sort((a, b) => a.startedAt - b.startedAt)[0];
    this.exe = app ? path.join(path.dirname(app.path), 'resources', 'codex.exe') : null;
    return { installed: fs.existsSync(this.home), running: Boolean(app), startedAt: app?.startedAt ?? null };
  }

  // Read the active identity and limits through the same short-lived app-server.
  // Only the fingerprint survives this request. No credential files are opened here.
  account() { return this.currentAccount || null; }

  lastTurn(threadId) {
    return query(path.join(this.home, 'thread_history_1.sqlite'), LAST_TURN, threadId)[0];
  }

  scan({ since, app }) {
    const threads = query(path.join(this.home, 'state_5.sqlite'),
      `SELECT id, name, title, cwd, source, thread_source, updated_at FROM threads
       WHERE archived = 0 AND updated_at >= ? ORDER BY updated_at`, Math.floor(since / 1000));
    const tasks = [];
    const roots = threads.filter((t) => t.thread_source !== 'subagent' && !String(t.source).includes('subagent') && t.source !== 'exec');
    if (!roots.length) return tasks;
    // Share one read-only connection and statement for this pass only.
    const db = new DatabaseSync(path.join(this.home, 'thread_history_1.sqlite'), { readOnly: true });
    let turns;
    try {
      db.exec('PRAGMA busy_timeout = 3000');
      const stmt = db.prepare(LAST_TURN);
      turns = roots.map((thread) => stmt.get(thread.id));
    } finally { db.close(); }
    for (const [i, thread] of roots.entries()) {
      const turn = turns[i];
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

  async quota({ identityOnlyIfSame = false } = {}) {
    const previous = this.currentAccount;
    this.currentAccount = null;
    if (!this.exe) return null;
    const client = new AcpClient({ command: this.exe, args: ['app-server'], cwd: this.home });
    try {
      await client.request('initialize', { clientInfo: { name: 'agent-relay', version: require('../../../package.json').version }, capabilities: { experimentalApi: true } }, 30000);
      client.notify('initialized');
      const identity = await client.request('account/read', { refreshToken: false }, 15000);
      if (identityOnlyIfSame && previous && identity.workspaceRouting?.chatgptAccountId && previous === Codex.identity(identity, {})) {
        this.currentAccount = previous;
        return { unchanged: true };
      }
      const report = await client.request('account/rateLimits/read', { excludeResetCreditDetails: true }, 30000);
      this.currentAccount = Codex.identity(identity, report);
      return Codex.judge(report);
    } finally { await client.close(); }
  }

  static identity(identity, report) {
    const workspace = identity.workspaceRouting?.chatgptAccountId;
    if (workspace && report.accountId && report.accountId !== workspace) return null;
    const user = identity.userId || identity.account?.email;
    return user ? fingerprint(workspace || report.accountId, user) : null;
  }

  static judge(result) {
    const limits = result.rateLimitsByLimitId?.codex || result.rateLimits || {};
    const windows = [limits.primary, limits.secondary].filter((w) => Number.isFinite(w?.usedPercent)).map((w) => ({
      hours: Math.round((w.windowDurationMins || 0) / 60), used: Math.min(100, Math.max(0, Math.round(w.usedPercent))), resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
    }));
    if (result.ordinaryUsageAllowed == null && !windows.length && !limits.credits && !limits.rateLimitReachedType) return null;
    // Only the active account's explicit ordinary-usage verdict permits an
    // automatic continuation. Displayed percentages and paid credits do not.
    return { allowed: result.ordinaryUsageAllowed === true, unknown: typeof result.ordinaryUsageAllowed !== 'boolean', windows };
  }

  preflight(task) {
    if (!this.exe) return { ok: false, error: 'appClosed' };
    const latest = this.lastTurn(task.id);
    if (!latest || latest.turn_id !== task.key) return { ok: false, error: 'gone' };
    const queued = query(path.join(this.home, 'queue_1.sqlite'), 'SELECT COUNT(*) AS n FROM queued_items WHERE thread_id = ?', task.id)[0]?.n || 0;
    if (queued) return { ok: false, error: 'alreadyQueued' };
    return { ok: true };
  }

  async resume(task, { message }) {
    const preflight = this.preflight(task);
    if (!preflight.ok) return preflight;
    const result = await run(this.exe, ['queue', '--thread', task.id, '--message', message], { cwd: this.home });
    if (result.code !== 0) return { ok: false, error: result.stderr.trim().slice(-200) };
    for (let attempt = 0; attempt < 3; attempt++) {
      const latest = this.lastTurn(task.id);
      if (!latest) return { ok: false, error: 'gone' };
      if (latest.turn_id !== task.key) return { ok: true };
      await this.openUrl(`codex://threads/wake/${task.id}`);
      const deadline = Date.now() + this.wait;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const turn = this.lastTurn(task.id);
        if (turn && turn.turn_id !== task.key) return { ok: true };
      }
    }
    return { ok: false, error: 'noResponse' };
  }

  open(task) { return this.openUrl(`codex://threads/${task.id}`); }
}

module.exports = { Codex };
