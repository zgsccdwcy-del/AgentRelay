'use strict';
const { EventEmitter } = require('node:events');
const { HOUR } = require('./util');

const QUOTA_EVERY = 5 * 60_000;
const SETTLE = 20_000; // give a freshly started app time to load
const GRACE = 60_000; // limits can lag slightly behind their announced reset time
const HANDOFF = 3 * 60_000; // an account switcher that continues tasks itself gets this long to do it
// Account switchers that continue Codex tasks after switching. Leaving them a head start avoids sending the message twice.
const PREFLIGHT_CODES = new Set(['appClosed', 'gone', 'alreadyQueued', 'noFolder', 'noCli', 'accountDisabled', 'healthPreflight']);
const SWITCHERS = { 'cockpit-tools.exe': 'Cockpit Tools' };

/**
 * Decides what to do with one stopped task. Pure, so every rule is testable.
 * Returns { action: 'resume' | 'wait' | 'none', why }.
 */
function decide(task, ctx) {
  const { now, settings, state, app, blocked, accountChanged, switcher, switchedAt } = ctx;
  // An advisory reading (Claude's saved status line numbers, WorkBuddy's spending) does not say whether the app can work
  // right now, so only the reported reset time decides.
  const quota = ctx.quota?.advisory ? null : ctx.quota;
  const options = settings.apps[task.app];
  const assisted = ctx.mode === 'assist' || task.app === 'workbuddy';
  const continuous = settings.mode === 'continuous' && !assisted;
  if (!options?.on) return { action: 'none', why: 'off' };
  if (state.ignored[task.key]) return { action: 'none', why: 'ignored' };
  if (state.handled[task.key]) return { action: 'none', why: 'handled' };
  if (task.reason === 'account' || blocked) return { action: 'none', why: 'accountDisabled' };
  if (state.deferred?.[task.key] > now) return { action: 'wait', why: 'deferred', deferredUntil: state.deferred[task.key] };
  if (task.reason === 'login') return { action: 'wait', why: 'login' };
  if (task.reason === 'restart' && !settings.resumeRestarted) return { action: 'none', why: 'off' };
  if (task.app === 'codex' && !app.running) return { action: 'wait', why: 'appClosed' };
  if (app.identityUnknown) return { action: 'wait', why: 'identityUnknown' };
  if ((app.quotaFailed || quota?.unknown) && ['codex', 'antigravity'].includes(task.app)) return { action: 'wait', why: 'quotaFailed' };
  if (settings.mode === 'auto' && !assisted) {
    const attempts = (state.attempts[`${task.app}:${task.id}`] || []).filter((at) => at > now - 24 * HOUR);
    if (attempts.length >= settings.maxPerDay) return { action: 'none', why: 'tooMany', retryAt: attempts.at(-settings.maxPerDay) + 24 * HOUR };
  }
  if (accountChanged && !continuous && !options.acrossAccounts) return { action: 'wait', why: 'accountChanged' };
  if (switcher && task.app === 'codex' && (accountChanged || task.reason === 'restart')) {
    const since = Math.max(accountChanged ? switchedAt || 0 : 0, app.startedAt || 0);
    // Allow Cockpit to finish its own handoff. In continuous mode one startup
    // interval is enough; the original turn and queue are rechecked at send time.
    const retryAt = since + (continuous ? SETTLE : HANDOFF);
    if (now < retryAt) return { action: 'wait', why: 'otherTool', retryAt };
  }

  if (task.reason === 'quota') {
    if (quota) {
      const freshAfter = continuous && accountChanged ? Math.max(task.at, switchedAt || 0) : task.at + GRACE;
      if (!quota.allowed || !Number.isFinite(quota.at) || quota.at < freshAfter) return { action: 'wait', why: 'quota' };
    } else if (!accountChanged) {
      if (!task.resetsAt) return { action: 'wait', why: 'unknownReset' };
      if (now < task.resetsAt + GRACE) return { action: 'wait', why: 'quota' };
    }
  } else if (quota && !quota.allowed) return { action: 'wait', why: 'quota' };

  if (app.startedAt && now - app.startedAt < SETTLE) return { action: 'wait', why: 'starting', retryAt: app.startedAt + SETTLE };
  if (state.pausedUntil > now) return { action: 'wait', why: 'paused' };
  if (inQuietHours(settings.quietHours, new Date(now))) return { action: 'wait', why: 'quietHours' };
  if (settings.mode === 'ask' || assisted) return { action: 'wait', why: assisted ? 'assist' : 'ask' };
  return { action: 'resume', why: 'ready' };
}

function inQuietHours({ on, from, to }, date) {
  if (!on || from === to) return false;
  const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
  const now = date.getHours() * 60 + date.getMinutes();
  const [start, end] = [minutes(from), minutes(to)];
  return start < end ? now >= start && now < end : now >= start || now < end;
}

function inFolders(cwd, folders) {
  const normal = (text) => `${String(text || '').replace(/[\\/]+/g, '\\').replace(/\\$/, '').toLowerCase()}\\`;
  return folders.some((folder) => normal(cwd).startsWith(normal(folder)));
}

/** Emits 'change' (something to redraw) and 'event' ({type, app, title, ...}) for history and notifications. */
class Engine extends EventEmitter {
  constructor({ adapters, store, listProcesses, defaultMessage, askPermission }) {
    super();
    Object.assign(this, { adapters, store, listProcesses, defaultMessage, askPermission });
    this.apps = new Map(adapters.map((a) => [a.id, {
      id: a.id, name: a.name, mode: a.mode, installed: false, running: false, startedAt: null,
      quota: null, tasks: [], error: null, lastScanAt: 0, lastScanMs: 0, lastQuotaAt: 0,
      quotaSource: null, quotaError: null, note: null,
    }]));
    this.runs = new Map();
    this.resumeLocks = new Set();
    this.preflightErrors = new Map();
    this.alerted = new Set();
  }

  start() { this.stopped = false; this.started = true; this.check(); }
  stop() { this.stopped = true; clearTimeout(this.timer); for (const run of this.runs.values()) run.stop?.(); }

  #schedule() {
    if (!this.started || this.stopped) return;
    const now = Date.now();
    let delay = this.store.settings.intervalSeconds * 1000;
    const scheduleAt = (at) => { if (at > now) delay = Math.min(delay, at - now); };
    scheduleAt(this.store.state.pausedUntil);
    for (const view of this.apps.values()) for (const task of view.tasks) {
      if (this.store.state.handled[task.key] || this.store.state.ignored[task.key]) continue;
      scheduleAt(task.retryAt);
      scheduleAt(task.deferredUntil);
      if (task.resetsAt) scheduleAt(task.resetsAt + GRACE);
    }
    this.timer = setTimeout(() => this.check(), Math.max(250, delay));
  }

  check({ forceQuota = false } = {}) {
    this.forceQuota ||= forceQuota;
    if (this.checking) { this.again = true; return this.checking; }
    clearTimeout(this.timer);
    this.checking = (async () => {
      do {
        this.again = false;
        await this.#check();
      } while (this.again && !this.stopped);
    })().finally(() => { this.checking = null; this.#schedule(); });
    return this.checking;
  }

  async #check() {
    const force = this.forceQuota; this.forceQuota = false;
    let processes = []; this.processError = null;
    try { processes = this.listProcesses(new Set([...this.adapters.flatMap((a) => a.processNames), ...Object.keys(SWITCHERS)])); } catch (error) { this.processError = error.message; }
    this.switcher = SWITCHERS[processes.find((p) => SWITCHERS[p.name])?.name] || null;
    await Promise.all(this.adapters.map((adapter) => this.#checkApp(adapter, processes.filter((p) => adapter.processNames.includes(p.name)), force)));
    this.checkedAt = Date.now();
    this.emit('change');
  }

  async #checkApp(adapter, processes, force) {
    const view = this.apps.get(adapter.id);
    const { settings, state } = this.store;
    view.on = settings.apps[adapter.id].on;
    try {
      const scanStarted = Date.now();
      const prevStart = view.startedAt;
      Object.assign(view, adapter.detect(processes));
      if (!view.on || !view.installed) {
        if (adapter.id === 'claude') adapter.usage?.clear();
        Object.assign(view, { tasks: [], quota: null, error: null, blocked: false, quotaFailed: false, checkedQuota: 0, lastScanAt: 0, lastQuotaAt: 0, quotaError: null, quotaSource: null, note: null });
        return;
      }
      if (!adapter.accountWithQuota) this.#trackAccount(adapter, view);
      const now = Date.now();
      const tasks = (await adapter.scan({ since: now - settings.maxAgeHours * HOUR, app: view })).filter((t) => !inFolders(t.cwd, settings.excludeFolders));
      view.lastScanAt = Date.now();
      view.lastScanMs = view.lastScanAt - scanStarted;
      view.note = null;
      if (adapter.id === 'claude' && view.desktopRunning && !tasks.length) {
        try {
          if (adapter.desktopSessionCount?.(now - settings.maxAgeHours * HOUR)) view.note = 'desktopSessionsHidden';
        } catch { /* Optional Desktop metadata cannot block transcript scanning. */ }
      }
      for (const key of this.preflightErrors.keys()) {
        if (key.startsWith(adapter.id + ':') && !tasks.some((t) => adapter.id + ':' + t.key === key)) this.preflightErrors.delete(key);
      }
      const newest = tasks.reduce((best, t) => (!best || t.at > best.at ? t : best), null);
      const latest = [...tasks].filter((t) => t.reason === 'account').sort((a, b) => b.at - a.at)[0];
      view.blocked = Boolean(latest && latest === newest && !this.#accountChanged(latest));

      const open = tasks.filter((t) => !state.handled[t.key] && !state.ignored[t.key]);
      // Some readings are a cheap file read, so they are looked at on every check.
      const last = view.checkedQuota || 0;
      const stale = now - last >= (view.quotaFailed && open.length ? GRACE : adapter.quotaInterval ?? QUOTA_EVERY);
      const unseenLimit = open.some((t) => last < t.at + GRACE && now >= t.at + GRACE);
      const resetDue = open.length && view.quota?.windows?.some((w) => w.used >= 100 && w.resetsAt && last < w.resetsAt + GRACE && now >= w.resetsAt + GRACE);
      // Notifications are optional. Turning them off must not turn off the dashboard.
      const local = adapter.id === 'claude' || adapter.id === 'workbuddy';
      const newBalance = adapter.id === 'workbuddy' && (view.quota?.credits?.balanceAt || 0) !== settings.apps.workbuddy.balanceAt;
      // Codex exposes the account through the same CLI as its quota. When a task
      // is waiting in continuous mode, notice a manual switch without a 5 min delay.
      const follow = settings.mode === 'continuous' && adapter.accountWithQuota && view.running &&
        open.some((task) => task.reason !== 'account' && !(state.deferred[task.key] > now)) &&
        now - (view.checkedAccount || last) >= Math.max(5000, settings.intervalSeconds * 1000);
      const refresh = force || prevStart !== view.startedAt || unseenLimit || resetDue || stale || newBalance || view.quota?.everyCheck;
      if (refresh || follow) {
        let quota = null;
        try {
          // Only poll the local identity during a known empty window. A changed
          // identity, manual refresh, new limit or scheduled quota lookup reads both.
          const identityOnlyIfSame = Boolean(!refresh && follow && view.quota && !view.quota.allowed && !view.quota.unknown);
          const accounts = state.accounts[adapter.id] || [];
          quota = await adapter.quota({ settings: settings.apps[adapter.id], identityOnlyIfSame, force,
            accountSince: accounts.length > 1 ? accounts.at(-1).since : 0 });
        } catch { /* mark a retained reading as stale below */ }
        if (this.stopped || this.store.settings !== settings) return;
        if (adapter.accountWithQuota) {
          this.#trackAccount(adapter, view);
          view.identityUnknown = !adapter.account();
          view.checkedAccount = Date.now();
        }
        if (!quota?.unchanged) {
          view.checkedQuota = Date.now();
          view.quotaFailed = !quota && !local;
          if (quota) view.quota = { at: view.checkedQuota, ...quota };
          else if (local || adapter.accountWithQuota) view.quota = null;
        }
      }
      if (this.stopped || this.store.settings !== settings) return;
      this.#alertQuota(view);
      view.tasks = tasks.map((task) => this.#describe(task, adapter, view));
      view.error = null;
      for (const task of view.tasks) this.#announce(task);
      if (!this.checkedAt) this.emit('change');
      for (const task of view.tasks) {
        if (this.stopped || this.store.settings !== settings) break;
        if (task.action !== 'resume' || this.runs.has(task.key)) continue;
        // A check can wait on a CLI or an earlier resume. Revalidate before each send.
        const latestTask = await this.#current(adapter, task);
        if (!latestTask) { view.tasks = view.tasks.filter((x) => x.key !== task.key); continue; }
        if (this.stopped || this.store.settings !== settings || this.runs.has(task.key)) continue;
        if (this.#describe(latestTask, adapter, view).action !== 'resume') continue;
        const preflight = await this.#preflight(adapter, latestTask);
        if (!preflight.ok || this.stopped || this.store.settings !== settings ||
            this.runs.has(task.key) || this.resumeLocks.has(task.key) ||
            this.#describe(latestTask, adapter, view).action !== 'resume') continue;
        if (adapter.accountWithQuota && Date.now() - view.checkedQuota > SETTLE) {
          this.again = this.forceQuota = true;
          break;
        }
        await this.#resume(adapter, latestTask);
      }
    } catch (error) {
      view.error = error.message;
      view.lastScanAt ||= Date.now();
    }
  }

  #describe(task, adapter, view) {
    const verdict = decide(task, { now: Date.now(), settings: this.store.settings, state: this.store.state, app: view, quota: view.quota,
      blocked: view.blocked, mode: adapter.mode, accountChanged: this.#accountChanged(task),
      switcher: this.switcher, switchedAt: this.store.state.accounts[task.app]?.at(-1)?.since });
    const run = this.runs.get(task.key);
    if (verdict.why === 'handled') {
      const latest = this.store.state.history.findLast((e) => e.app === task.app && e.key === task.key);
      if (latest?.type === 'failed') verdict.why = 'failed';
      if (latest?.note === 'assist') verdict.why = 'copied';
    }
    const preflightError = this.preflightErrors.get(adapter.id + ':' + task.key);
    return { ...task, ...verdict, running: Boolean(run), preflightError: run || verdict.action === 'none' ? null : preflightError };
  }

  async #current(adapter, task) {
    const { settings } = this.store;
    if (!settings.apps[adapter.id].on) return null;
    const app = this.apps.get(adapter.id);
    const tasks = await adapter.scan({ since: Date.now() - settings.maxAgeHours * HOUR, app });
    return tasks.find((x) => x.key === task.key && x.id === task.id && x.reason === task.reason && !inFolders(x.cwd, settings.excludeFolders));
  }

  #trackAccount(adapter, view) {
    const account = adapter.account();
    if (!account) return;
    const known = (this.store.state.accounts[adapter.id] ||= []);
    if (known.at(-1)?.id === account) return;
    const switched = known.length > 0;
    known.push({ id: account, since: Date.now() });
    this.store.state.accounts[adapter.id] = known.slice(-20);
    view.quota = null; view.checkedQuota = 0;
    // Codex 1.0.2 moved account identity to app-server. Its fingerprint
    // cannot be compared with the old auth-file fingerprint. Establish the
    // first app-server reading as a baseline after an upgrade or restart.
    // Task origins still compare against this new active identity, so a real
    // switch is handled without a false notification.
    const baseline = adapter.accountWithQuota && !this.store.state.accountBaselined[adapter.id];
    this.store.state.accountBaselined[adapter.id] = true;
    if (switched && !baseline) this.#record({ type: 'account', app: adapter.id });
    this.store.saveState();
  }

  #origin(task) {
    const { accounts, origins } = this.store.state;
    const known = accounts[task.app] || [];
    return origins[task.key] || (known.findLast((a) => a.since <= task.at) || known[0])?.id;
  }

  #accountChanged(task) {
    const active = this.store.state.accounts[task.app]?.at(-1);
    return Boolean(active && active.since > task.at && active.id !== this.#origin(task));
  }

  #alertQuota(view) {
    const { settings, state } = this.store;
    if (!settings.notify.quota || view.quotaFailed || view.quota?.stale || view.quota?.desktopMismatch) return;
    const c = view.quota?.credits;
    if (view.id === 'workbuddy' && c?.balanceAt && settings.creditAlertBelow > 0 &&
        c.balance < settings.creditAlertBelow && state.creditAlertAt !== c.balanceAt) {
      state.creditAlertAt = c.balanceAt;
      this.#record({ type: 'credits', app: view.id, balance: Math.max(0, c.balance), threshold: settings.creditAlertBelow });
    }
    for (const w of view.quota?.windows || []) {
      const key = `${view.id}:${w.group || ''}:${w.hours}:${w.resetsAt || ''}`;
      if (w.used >= this.store.settings.alertAt && !this.alerted.has(key)) {
        this.alerted.add(key);
        this.#record({ type: 'quota', app: view.id, used: w.used, hours: w.hours, resetsAt: w.resetsAt });
      }
    }
  }

  #announce(task) {
    const { seen, origins, ready } = this.store.state;
    if (task.why === 'ignored') return;
    const origin = this.#origin(task);
    // Retain the origin of this stop independently of the rolling switch list.
    const captured = !origins[task.key] && origin;
    if (captured) origins[task.key] = origin;
    const about = { app: task.app, id: task.id, key: task.key, title: task.title };
    const needsClick = ['ask', 'assist'].includes(task.why) && !task.running;
    if (!seen[task.key]) {
      seen[task.key] = Date.now();
      this.#record({ type: task.reason === 'account' ? 'disabled' : 'stopped', reason: task.reason, ...about, at: task.at, resetsAt: task.resetsAt, ready: needsClick });
    } else if (captured) this.store.saveState();
    if (needsClick && !ready[task.key]) {
      ready[task.key] = Date.now();
      this.#record({ type: 'ready', ...about });
    }
  }

  #record(event) {
    const entry = { at: Date.now(), ...event };
    this.store.state.history.push(entry);
    this.store.saveState();
    this.emit('event', entry);
  }

  async #resume(adapter, task, { manual = false, text } = {}) {
    const { state, settings } = this.store;
    const run = { task };
    const attemptsKey = `${task.app}:${task.id}`;
    const previous = state.handled[task.key];
    const priorAttempts = state.attempts[attemptsKey] || [];
    // Written first: a crash midway must never lead to the same message being sent twice.
    state.handled[task.key] = Date.now();
    delete state.deferred[task.key];
    if (!manual) state.attempts[attemptsKey] = [...priorAttempts, Date.now()];
    try { this.store.saveState(); } catch (error) {
      // Nothing has been sent. A transient file lock should not hide this stop.
      if (previous) state.handled[task.key] = previous; else delete state.handled[task.key];
      state.attempts[attemptsKey] = priorAttempts;
      throw error;
    }
    this.runs.set(task.key, run);
    this.emit('change');
    const about = { app: task.app, id: task.id, key: task.key, title: task.title };
    const finish = (result) => {
      this.runs.delete(task.key);
      this.#record(result.ok ? { type: 'finished', ...about } : { type: 'failed', ...about, error: result.error });
      this.emit('change');
    };
    let result;
    try {
      result = await adapter.resume(task, { message: text || settings.message || this.defaultMessage(),
        onPermission: (request) => this.askPermission(task, request), onDone: finish });
    } catch (error) { result = { ok: false, error: error.message }; }
    if (result.ok && result.note === 'running') { run.stop = result.stop; this.#record({ type: 'resumed', ...about, note: result.note }); } else {
      this.runs.delete(task.key);
      this.#record(result.ok ? { type: 'resumed', ...about, note: result.note } : { type: 'failed', ...about, error: result.error });
    }
    this.emit('change');
    return result;
  }

  /** A quota refresh in the detail view must never resume or open a task. */
  async refreshClaude() {
    const adapter = this.adapters.find((a) => a.id === 'claude');
    const view = this.apps.get('claude');
    const settings = this.store.settings.apps.claude;
    if (!adapter || !view?.installed || !settings.on || !settings.usage || this.stopped) return false;
    const accounts = this.store.state.accounts.claude || [];
    const quota = await adapter.quota({ settings, force: true, accountSince: accounts.length > 1 ? accounts.at(-1).since : 0 });
    const current = this.store.settings.apps.claude;
    if (this.stopped || !current.usage || !current.on) return false;
    view.quota = quota;
    view.checkedQuota = Date.now();
    this.#alertQuota(view);
    this.emit('change');
    return Boolean(quota?.windows.length && !quota.stale);
  }

  find(app, key) {
    const task = this.apps.get(app)?.tasks.find((t) => t.key === key);
    return task && { task, adapter: this.adapters.find((a) => a.id === app) };
  }

  /** A person clicked "continue": their choice outranks every waiting rule except a disabled account. */
  async resumeNow(app, key, message) {
    const found = this.find(app, key);
    if (!found || this.runs.has(key) || this.resumeLocks.has(key) || this.stopped) return { ok: false, error: 'gone' };
    this.resumeLocks.add(key);
    try {
      const { adapter, task } = found;
      const { state, settings } = this.store;
      const current = await this.#current(adapter, task);
      const view = this.apps.get(app);
      if (!current || this.runs.has(key) || this.stopped || !settings.apps[app].on || state.ignored[key] || view.error) return { ok: false, error: 'gone' };
      if (current.reason === 'account' || view.blocked) return { ok: false, error: 'accountDisabled' };
      const why = this.#describe(current, adapter, view).why;
      if (state.handled[key] && !['failed', 'copied'].includes(why)) return { ok: false, error: 'gone' };
      const preflight = await this.#preflight(adapter, current);
      if (!preflight.ok) { this.emit('change'); return { ok: false, error: preflight.error }; }
      if (this.stopped || this.store.settings !== settings || this.runs.has(key) || state.ignored[key] ||
          !this.find(app, key) || view.blocked) return { ok: false, error: 'gone' };
      const result = await this.#resume(adapter, current, { manual: true, text: message });
      this.check();
      return { ok: result.ok, error: result.error, note: result.note };
    } finally { this.resumeLocks.delete(key); }
  }

  async #preflight(adapter, task) {
    if (!adapter.preflight) return { ok: true };
    const key = adapter.id + ':' + task.key;
    let result;
    try { result = await adapter.preflight(task, { app: this.apps.get(task.app), settings: this.store.settings.apps[task.app] }); }
    catch { /* Do not expose arbitrary CLI errors or paths to the health dialog. */ }
    if (result?.ok) { this.preflightErrors.delete(key); return result; }
    const error = PREFLIGHT_CODES.has(result?.error) ? result.error : 'healthPreflight';
    this.preflightErrors.set(key, error);
    return { ok: false, error };
  }

  // A paste confirmation is a read-only recheck of WorkBuddy. Do not call
  // check(), which can launch unrelated work or change the clipboard.
  async verifyAssist(key) {
    const found = this.find('workbuddy', key);
    const { settings } = this.store;
    const view = this.apps.get('workbuddy');
    if (!found || this.stopped || !settings.apps.workbuddy.on || this.runs.has(key) ||
        this.#describe(found.task, found.adapter, view).why !== 'copied') return { ok: false, error: 'gone' };
    const started = Date.now();
    try {
      const current = await this.#current(found.adapter, found.task);
      if (this.stopped || settings !== this.store.settings) return { ok: false, error: 'gone' };
      if (!current) view.tasks = view.tasks.filter((t) => t.key !== key);
      view.lastScanAt = Date.now();
      view.lastScanMs = view.lastScanAt - started;
      view.error = null;
      this.emit('change');
      return { ok: true, changed: !current };
    } catch { return { ok: false, error: 'healthScan' }; }
  }

  setIgnored(app, key, ignored) {
    if (!this.find(app, key)) return;
    if (ignored) {
      this.store.state.ignored[key] = Date.now();
      delete this.store.state.deferred[key];
    } else delete this.store.state.ignored[key];
    this.store.saveState();
    return this.check();
  }

  defer(app, key, minutes) {
    const found = this.find(app, key);
    const { state } = this.store;
    if (!found || ![0, 30, 60, 480].includes(minutes) || state.handled[key] || state.ignored[key] ||
        this.runs.has(key) || found.task.reason === 'account' || this.apps.get(app).blocked) {
      return { ok: false, error: 'gone' };
    }
    if (minutes) {
      state.deferred[key] = Date.now() + minutes * 60_000;
      delete state.ready[key];
      this.#record({ type: 'deferred', app, key, id: found.task.id, title: found.task.title, resetsAt: state.deferred[key] });
    } else {
      delete state.deferred[key];
      this.store.saveState();
    }
    this.emit('change');
    return this.check();
  }

  open(app, key) { const found = this.find(app, key); return found?.adapter.open(found.task); }

  pause(minutes) {
    this.store.state.pausedUntil = minutes ? Date.now() + minutes * 60_000 : 0;
    this.store.saveState();
    this.emit('change');
    return this.check();
  }

  snapshot() {
    const apps = this.adapters.map((adapter) => {
      const view = this.apps.get(adapter.id);
      const tasks = [...view.tasks];
      for (const { task } of this.runs.values()) if (task.app === adapter.id && !tasks.some((x) => x.key === task.key)) tasks.push(task);
      return { ...view, tasks: tasks.map((task) => this.#describe(task, adapter, view)) };
    });
    return { switcher: this.switcher, apps, history: this.store.state.history.slice(-200), pausedUntil: this.store.state.pausedUntil, checkedAt: this.checkedAt || 0 };
  }

  health() {
    return this.snapshot().apps.map((app) => {
      const q = app.quota;
      const enabled = app.installed && app.on;
      const usageOff = app.id === 'claude' && !this.store.settings.apps.claude.usage;
      const source = usageOff ? 'off' : app.id === 'claude'
        ? (['usage', 'statusLine', 'activity'].includes(q?.source) ? q.source : null) : q ? app.id : null;
      const blocker = app.tasks.find((x) => x.preflightError)?.preflightError;
      const missing = enabled && !usageOff && (app.quotaFailed || q?.stale || q?.unknown ||
        (app.id === 'claude' && !!app.checkedQuota && !q?.windows?.length && !q?.stats));
      return {
        id: app.id, name: app.name, installed: app.installed, on: app.on, running: app.running,
        tasks: app.tasks.filter((x) => x.running || x.action !== 'none' ||
          ['failed', 'copied', 'tooMany', 'accountDisabled'].includes(x.why)).length,
        lastScanAt: app.lastScanAt, lastScanMs: app.lastScanMs,
        lastQuotaAt: usageOff ? 0 : q?.at || app.checkedQuota || 0,
        quotaSource: source, quotaError: missing ? 'healthQuota' : null,
        error: app.error ? 'healthScan' : null, blocker: PREFLIGHT_CODES.has(blocker) ? blocker : null, note: app.note,
      };
    });
  }
}

module.exports = { Engine, decide, inQuietHours, inFolders };
