'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { query, tailJsonl, fingerprint, listDirs, cleanTitle } = require('../util');

const jsonlIn = (dir) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).map((n) => path.join(dir, n)); } catch { return []; } };
const LIMITED = /使用量已超出|超出频率限制|额度(已|不足)|usage limit|quota exceeded/i;
const DAY = 86400_000;
const CST = 8 * 3600_000;

/**
 * WorkBuddy. Its command line only works with the sign-in the desktop app hands over,
 * so this opens the chat with the message ready to paste instead of sending it.
 */
class WorkBuddy {
  constructor({ home, env = process.env, openUrl, copy } = {}) {
    this.id = 'workbuddy'; this.name = 'WorkBuddy'; this.mode = 'assist';
    // Discovering every project and subagent is more expensive than checking
    // active conversations. A credit estimate never gates a continuation.
    this.quotaInterval = 60_000;
    this.processNames = ['workbuddy-app.exe', 'workbuddy.exe'];
    this.root = env.WORKBUDDY_CONFIG_DIR || path.join(home, '.workbuddy');
    this.openUrl = openUrl; this.copy = copy;
  }

  get database() { return path.join(this.root, 'workbuddy.db'); }

  detect(processes) {
    return { installed: fs.existsSync(this.database), running: processes.length > 0,
      startedAt: processes.length ? Math.min(...processes.map((p) => p.startedAt)) : null };
  }

  account() {
    return fingerprint(query(this.database, 'SELECT user_id FROM sessions ORDER BY updated_at DESC LIMIT 1')[0]?.user_id);
  }

  scan({ since }) {
    const rows = query(this.database, `SELECT id, COALESCE(NULLIF(custom_title, ''), title) AS title, cwd FROM sessions
      WHERE deleted_at IS NULL AND transport = 'local' AND COALESCE(is_background_automation, 0) = 0
        AND MAX(updated_at, COALESCE(last_activity_at, 0)) >= ?`, since);
    if (!rows.length) return [];
    const projects = listDirs(path.join(this.root, 'projects'));
    const tasks = [];
    for (const row of rows) {
      const file = projects.map((dir) => path.join(dir, `${row.id}.jsonl`)).find((f) => fs.existsSync(f));
      const last = file && tailJsonl(file).findLast((r) => ['message', 'function_call', 'function_call_result', 'reasoning'].includes(r.type));
      const stop = last && WorkBuddy.classify(last);
      if (stop && stop.at >= since) tasks.push({ app: this.id, id: row.id, key: last.id || `${row.id}:${last.timestamp}`, title: cleanTitle(row.title, row.id), cwd: row.cwd, ...stop });
    }
    return tasks;
  }

  static classify(record) {
    const error = record.error || record.providerData?.error;
    const text = typeof error === 'string' ? error : error?.message || '';
    if (!LIMITED.test(text)) return null;
    const reset = /(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) UTC([+-]\d{1,2})/.exec(text);
    const zone = reset && `${reset[3][0]}${reset[3].slice(1).padStart(2, '0')}:00`;
    return { at: Number(record.timestamp), reason: 'quota', resetsAt: reset ? Date.parse(`${reset[1]}T${reset[2]}${zone}`) : null };
  }

  /**
   * WorkBuddy keeps the credit balance on its servers, behind its sign-in. What it does keep here is what each request cost,
   * in the session files; its own usage list shows the same numbers. So the spending is exact, and the balance is an estimate:
   * the balance the person typed in, minus what was spent since. Buying credits, expiry and plan refreshes are not recorded
   * here, which is why the estimate says when it was set.
   */
  async quota({ settings } = {}) {
    const now = Date.now();
    // In 5/5 matched desktop usage rows the displayed minute was the FIRST charge of
    // the request in UTC+8, not the user's message or the machine's local time (UTC+9).
    // Group the stages for daily totals, but deduct each charge at its own time from a
    // manually entered balance. Never shift the timestamps stored in the transcripts.
    const midnight = Math.floor((now + CST) / DAY) * DAY - CST;
    const week = midnight - 6 * DAY;
    const balanceAt = settings?.balanceAt > 0 ? settings.balanceAt : null;
    const records = this.creditRecords(Math.min(week - DAY, balanceAt ?? Infinity));
    if (!records.length && !balanceAt) return null;
    const credits = WorkBuddy.totals(records, midnight, settings);
    return { advisory: true, allowed: true, windows: [], credits };
  }

  static totals(records, midnight, settings = {}) {
    const { balanceAt, balance } = settings;
    const requests = new Map();
    let spent = 0;
    for (const r of records) {
      const group = requests.get(r.request) || { at: r.at, sum: 0 };
      group.at = Math.min(group.at, r.at);
      group.sum += r.credit;
      requests.set(r.request, group);
      if (balanceAt && r.at > balanceAt) spent += r.credit;
    }
    const days = Array(7).fill(0);
    for (const { at, sum } of requests.values()) {
      const i = 6 + Math.floor((at - midnight) / DAY);
      if (i >= 0 && i < 7) days[i] += sum;
    }
    const round = (n) => Math.round(n * 100) / 100;
    const credits = { today: round(days[6]), week: round(days.reduce((a, b) => a + b)), days: days.map(round), midnight };
    if (balanceAt) Object.assign(credits, { balance: round(balance - round(spent)), balanceAt, balanceSet: balance });
    return credits;
  }

  /** One entry per charged request stage, as WorkBuddy itself counts them. Files are re-read only when they change. */
  creditRecords(since) {
    this.creditCache ||= new Map();
    const files = [];
    for (const project of listDirs(path.join(this.root, 'projects'))) {
      files.push(...jsonlIn(project));
      for (const session of listDirs(project)) files.push(...jsonlIn(path.join(session, 'subagents')));
    }
    const seen = new Set(); const records = [];
    const present = new Set(files);
    for (const [file, cached] of this.creditCache) if (!present.has(file) || cached.mtimeMs < since) this.creditCache.delete(file);
    for (const file of files) {
      let stat; try { stat = fs.statSync(file); } catch { continue; }
      if (stat.mtimeMs < since) continue;
      let cached = this.creditCache.get(file);
      if (!cached || cached.mtimeMs !== stat.mtimeMs || cached.size !== stat.size) {
        cached = { mtimeMs: stat.mtimeMs, size: stat.size, records: WorkBuddy.readCredits(file) };
        this.creditCache.set(file, cached);
      }
      for (const r of cached.records) if (r.at >= since && !seen.has(r.id)) { seen.add(r.id); records.push(r); }
    }
    return records;
  }

  static readCredits(file) {
    let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
    const records = [];
    for (const line of text.split('\n')) {
      if (!line.includes('"credit"')) continue;
      let r; try { r = JSON.parse(line); } catch { continue; }
      const usage = r.type === 'credit-usage';
      const credit = usage ? r.providerData?.credit : r.providerData?.rawUsage?.credit;
      const request = r.providerData?.conversationRequestId ?? r.providerData?.requestId;
      const at = Number(r.timestamp) || Date.parse(r.timestamp);
      if (typeof request !== 'string' || !request || !Number.isFinite(credit) || credit <= 0 || !Number.isFinite(at)) continue;
      records.push({ id: `${request}\n${usage ? `stage:${r.providerData.stageId}` : `message:${r.providerData.messageId}`}`, request, at, credit });
    }
    return records;
  }

  async resume(task, { message }) {
    this.copy(message);
    await this.open(task);
    return { ok: true, note: 'assist' };
  }

  open(task) { return this.openUrl(`workbuddy://chat/${encodeURIComponent(task.id)}`); }
}

module.exports = { WorkBuddy };
