'use strict';
const { readJson, run } = require('./util');

const MINUTE = 60_000;
const REFRESH = 5 * MINUTE;
const RETRY = MINUTE;
const RETAIN = 30 * MINUTE;
const FLAGS = ['--print', '/usage', '--output-format', 'stream-json', '--verbose', '--no-session-persistence',
  '--setting-sources', 'user', '--strict-mcp-config', '--tools', '', '--no-chrome', '--safe-mode'];

function number(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : null;
}

function windowOf(hours, percent, reset, now) {
  const used = number(percent);
  if (used == null || used < 0 || used > 100) return null;
  let resetsAt = null;
  if (reset != null && reset !== '') {
    const n = number(reset);
    resetsAt = n == null ? (typeof reset === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(reset) ? Date.parse(reset) : NaN)
      : n < 1e12 ? n * 1000 : n;
    // An old reading cannot tell us how much has been used since the reset.
    if (!Number.isFinite(resetsAt) || resetsAt <= now || resetsAt > now + (hours + 24) * 3600_000) return null;
  }
  return { hours, used, resetsAt };
}

function readWindows(data, now) {
  const byHours = new Map();
  const add = (w) => { if (w) byHours.set(w.hours, w); };
  // Only the plan-wide session and all-models rows belong on the main meters.
  // Leave per-model limits, spend and extra usage out of the calculation.
  for (const row of Array.isArray(data?.limits) ? data.limits : []) {
    const hours = row?.kind === 'session' ? 5 : row?.kind === 'weekly_all' ? 168 : 0;
    if (hours) add(windowOf(hours, row.percent, row.resets_at, now));
  }
  for (const [key, hours] of [['five_hour', 5], ['seven_day', 168]]) {
    const row = data?.[key];
    if (row && !byHours.has(hours)) add(windowOf(hours, row.used_percentage, row.resets_at, now));
  }
  return [...byHours.values()].sort((a, b) => a.hours - b.hours);
}

function parseActivity(text) {
  const count = (m) => {
    const n = m && Number(m[1].replaceAll(',', ''));
    return Number.isSafeInteger(n) ? n : null;
  };
  const dayRequests = count(/^\s*Last\s+24h\s*[·•]\s*([\d,]+)\s+requests?\b/im.exec(text));
  const weekRequests = count(/^\s*Last\s+7d\s*[·•]\s*([\d,]+)\s+requests?\b/im.exec(text));
  return dayRequests == null && weekRequests == null ? null : { dayRequests, weekRequests };
}

/** Parse only Claude's local usage report. Never persist CLI stdout, stderr, session metadata or text. */
function parseUsage(output, at = Date.now()) {
  let report; let result;
  for (const line of String(output || '').split(/\r?\n/)) {
    if (!line.includes('"usage_report"') && !line.includes('"local_command"')) continue;
    let item;
    try { item = JSON.parse(line); } catch { continue; }
    if (item?.type === 'assistant' && item.local_command_run?.command === 'usage') report = item.usage_report;
    if (item?.type === 'result' && item.local_command === 'usage') result = item;
  }
  if (!result || result.is_error || result.num_turns !== 0 || result.total_cost_usd > 0) return null;
  const windows = readWindows(report?.rate_limits, at);
  const stats = typeof result.result === 'string' ? parseActivity(result.result) : null;
  return windows.length || stats ? { at, windows, stats } : null;
}

function activeWindows(reading, now) {
  if (!reading || now - reading.at > RETAIN) return [];
  return reading.windows.filter((w) => !w.resetsAt || w.resetsAt > now);
}

function snapshot(at, windows, source, stats, stale = false) {
  return { advisory: true, everyCheck: true, at, windows, source, stale,
    allowed: windows.length > 0 && windows.every((w) => w.used < 100), ...(stats ? { stats } : {}) };
}

class ClaudeUsage {
  constructor(adapter, execute = run) {
    this.adapter = adapter;
    this.execute = execute;
    this.clear();
  }

  clear() { this.cache = { next: 0, since: 0, account: null }; }

  async query() {
    const adapter = this.adapter;
    const commands = [...new Set([adapter.command(), adapter.desktopCommand()].filter(Boolean))];
    if (!commands.length) return { reason: 'noCli' };
    const env = { ...adapter.childEnv(), DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1' };
    // The same Claude Code login can report plan usage even when work is done
    // in Desktop. Run only /usage, with no project hooks, tools or saved session.
    let fallback;
    for (const command of commands) {
      const result = await this.execute(command, [...FLAGS], { cwd: adapter.home, env, timeout: 15_000 });
      if (result.code === -1) break;
      if (result.code !== 0) continue;
      const report = parseUsage(result.stdout);
      if (report?.windows.length) return { report };
      fallback ??= report;
    }
    return fallback ? { report: fallback } : { reason: 'unavailable' };
  }

  async read({ settings, force = false, accountSince = 0 } = {}) {
    if (settings && (!settings.usage || settings.on === false)) { this.clear(); return null; }
    const a = this.adapter;
    const account = a.account();
    const start = Date.now();
    if (this.cache.account !== account) {
      const changed = this.cache.account != null || Boolean(this.cache.checkedAt);
      this.cache = { account, next: 0, since: changed ? start : accountSince };
    }
    const c = this.cache;
    c.since = Math.max(c.since, accountSince);
    // Standalone tests and read-only probes without an opt-in only read the status file.
    if (settings?.usage && (force || start >= c.next || c.busy)) {
      c.busy ??= this.query().catch(() => ({ reason: 'unavailable' })).then(({ report, reason }) => {
        const now = Date.now();
        if (c !== this.cache) return;
        if (a.account() !== account) { this.clear(); return; }
        c.reason = reason;
        c.stats = report?.stats;
        c.checkedAt = now;
        c.latest = report?.windows.length ? report : null;
        if (c.latest) c.previous = report;
        const reset = (report?.windows || []).map((w) => w.resetsAt).filter((at) => at > now);
        c.next = Math.min(now + (c.latest ? REFRESH : RETRY), ...reset);
        c.desktopMismatch = a.desktopMismatch(account);
      }).finally(() => { c.busy = null; });
      await c.busy;
    }
    if (c !== this.cache) return null;
    const now = Date.now();
    const active = activeWindows(c.latest, now);
    const file = readJson(a.usageFile);
    const fromFile = Number.isFinite(file?.at) && file.at >= c.since && file.at <= now + MINUTE && now - file.at <= RETAIN
      ? readWindows(file, now) : [];
    let result;
    const preferFile = fromFile.length && (!active.length || (file.at > c.latest.at && fromFile.length >= active.length));
    if (active.length && !preferFile) {
      result = snapshot(c.latest.at, active, 'usage', c.stats);
    } else if (fromFile.length) {
      result = snapshot(file.at, fromFile, 'statusLine', c.stats, now - file.at > REFRESH || file.at < c.checkedAt && !c.latest);
    } else {
      const previous = activeWindows(c.previous, now);
      if (previous.length) result = snapshot(c.previous.at, previous, 'usage', c.stats, true);
      else if (c.stats) result = snapshot(c.checkedAt, [], 'activity', c.stats);
      else if (settings?.usage) result = snapshot(c.checkedAt || now, [], c.reason || 'unavailable');
      else return null;
    }
    if (c.desktopMismatch) result.desktopMismatch = true;
    return result;
  }
}

module.exports = { ClaudeUsage, parseUsage, parseActivity, readWindows };
