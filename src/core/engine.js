'use strict';
const { EventEmitter } = require('node:events');
const { HOUR } = require('./util');

const QUOTA_EVERY = 5 * 60_000;
const SETTLE = 20_000; // give a freshly started app time to load
const GRACE = 60_000; // limits can lag slightly behind their announced reset time
const HANDOFF = 3 * 60_000; // an account switcher that continues tasks itself gets this long to do it
// Account switchers that continue Codex tasks after switching. Leaving them a head start avoids sending the message twice.
const SWITCHERS = { 'cockpit-tools.exe': 'Cockpit Tools' };

/**
 * Decides what to do with one stopped task. Pure, so every rule is testable.
 * Returns { action: 'resume' | 'wait' | 'none', why }.
 */
function decide(task, ctx) {
  const { now, settings, state, app, quota, blocked, accountChanged, switcher, switchedAt } = ctx;
  const options = settings.apps[task.app];
  if (state.ignored[task.key]) return { action: 'none', why: 'ignored' };
  if (state.handled[task.key]) return { action: 'none', why: 'handled' };
  if (task.reason === 'account' || blocked) return { action: 'none', why: 'accountDisabled' };
  if (task.reason === 'login') return { action: 'wait', why: 'login' };
  if (task.reason === 'restart' && !settings.resumeRestarted) return { action: 'none', why: 'off' };
  if ((state.attempts[`${task.app}:${task.id}`] || []).filter((at) => at > now - 24 * HOUR).length >= settings.maxPerDay) return { action: 'none', why: 'tooMany' };
  if (accountChanged && !options.acrossAccounts) return { action: 'wait', why: 'accountChanged' };
  if (switcher && task.app === 'codex' && (accountChanged || task.reason === 'restart')) {
    const since = Math.max(accountChanged ? switchedAt || 0 : 0, app.startedAt || 0);
    if (now - since < HANDOFF) return { action: 'wait', why: 'otherTool' };
  }

  if (task.reason === 'quota') {
    if (quota) {
      if (!quota.allowed || quota.at < task.at + GRACE) return { action: 'wait', why: 'quota' };
    } else if (!accountChanged) {
      if (!task.resetsAt) return { action: 'wait', why: 'unknownReset' };
      if (now < task.resetsAt + GRACE) return { action: 'wait', why: 'quota' };
    }
  } else if (quota && !quota.allowed) return { action: 'wait', why: 'quota' };

  if (task.app === 'codex' && !app.running) return { action: 'wait', why: 'appClosed' };
  if (app.startedAt && now - app.startedAt < SETTLE) return { action: 'wait', why: 'starting' };
  if (state.pausedUntil > now) return { action: 'wait', why: 'paused' };
  if (inQuietHours(settings.quietHours, new Date(now))) return { action: 'wait', why: 'quietHours' };
  if (settings.mode === 'ask' || ctx.mode === 'assist') return { action: 'wait', why: ctx.mode === 'assist' ? 'assist' : 'ask' };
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
    this.apps = new Map(adapters.map((a) => [a.id, { id: a.id, name: a.name, mode: a.mode, installed: false, running: false, startedAt: null, quota: null, tasks: [], error: null }]));
    this.runs = new Map();
    this.alerted = new Set();
  }

  start() { this.stopped = false; this.#loop(); }
  stop() { this.stopped = true; clearTimeout(this.timer); for (const run of this.runs.values()) run.stop?.(); }

  async #loop() {
    await this.check();
    if (!this.stopped) this.timer = setTimeout(() => this.#loop(), this.store.settings.intervalSeconds * 1000);
  }

  check({ forceQuota = false } = {}) {
    this.forceQuota ||= forceQuota;
    this.checking ??= this.#check().finally(() => { this.checking = null; });
    return this.checking;
  }

  async #check() {
    const force = this.forceQuota; this.forceQuota = false;
    let processes = [];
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
      Object.assign(view, adapter.detect(processes));
      if (!view.on || !view.installed) { view.tasks = []; return; }
      this.#trackAccount(adapter, view);
      const now = Date.now();
      const tasks = (await adapter.scan({ since: now - settings.maxAgeHours * HOUR, app: view })).filter((t) => !inFolders(t.cwd, settings.excludeFolders));
      const newest = tasks.reduce((best, t) => (!best || t.at > best.at ? t : best), null);
      const latest = [...tasks].filter((t) => t.reason === 'account').sort((a, b) => b.at - a.at)[0];
      view.blocked = Boolean(latest && latest === newest && !this.#accountChangedSince(adapter.id, latest.at));

      const open = tasks.filter((t) => !state.handled[t.key] && !state.ignored[t.key]);
      const stale = !view.quota || now - view.quota.at > QUOTA_EVERY;
      const unseenLimit = view.quota && open.some((t) => view.quota.at < t.at + GRACE && now >= t.at + GRACE);
      if (force || unseenLimit || (stale && (open.length || settings.notify.quota))) {
        try { const quota = await adapter.quota(); if (quota) view.quota = { ...quota, at: Date.now() }; } catch { /* keep the previous reading */ }
        this.#alertQuota(view);
      }
      view.tasks = tasks.map((task) => this.#describe(task, adapter, view));
      view.error = null;
      for (const task of view.tasks) this.#announce(task);
      for (const task of view.tasks) if (task.action === 'resume' && !this.runs.has(task.key)) await this.#resume(adapter, task);
    } catch (error) {
      view.error = error.message;
    }
  }

  #describe(task, adapter, view) {
    const verdict = decide(task, { now: Date.now(), settings: this.store.settings, state: this.store.state, app: view, quota: view.quota,
      blocked: view.blocked, mode: adapter.mode, accountChanged: this.#accountChangedSince(task.app, task.at),
      switcher: this.switcher, switchedAt: this.store.state.accounts[task.app]?.at(-1)?.since });
    const run = this.runs.get(task.key);
    return { ...task, ...verdict, running: Boolean(run) };
  }

  #trackAccount(adapter, view) {
    const account = adapter.account();
    if (!account) return;
    const known = (this.store.state.accounts[adapter.id] ||= []);
    if (known.at(-1)?.id === account) return;
    const switched = known.length > 0;
    known.push({ id: account, since: Date.now() });
    this.store.state.accounts[adapter.id] = known.slice(-20);
    view.quota = null;
    if (switched) this.#record({ type: 'account', app: adapter.id });
    this.store.saveState();
  }

  /** Unknown history counts as unchanged: the first account seen has no earlier one to differ from. */
  #accountChangedSince(app, at) {
    const known = this.store.state.accounts[app] || [];
    return known.length > 1 && known.at(-1).since > at && known.at(-1).id !== (known.findLast((a) => a.since <= at) || known[0]).id;
  }

  #alertQuota(view) {
    if (!this.store.settings.notify.quota) return;
    for (const w of view.quota?.windows || []) {
      const key = `${view.id}:${w.group || ''}:${w.hours}:${w.resetsAt || ''}`;
      if (w.used >= this.store.settings.alertAt && !this.alerted.has(key)) {
        this.alerted.add(key);
        this.#record({ type: 'quota', app: view.id, used: w.used, hours: w.hours, resetsAt: w.resetsAt });
      }
    }
  }

  #announce(task) {
    const { seen } = this.store.state;
    if (seen[task.key] || task.why === 'ignored') return;
    seen[task.key] = Date.now();
    this.#record({ type: task.reason === 'account' ? 'disabled' : 'stopped', reason: task.reason, app: task.app, id: task.id, title: task.title, at: task.at, resetsAt: task.resetsAt });
  }

  #record(event) {
    const entry = { at: Date.now(), ...event };
    this.store.state.history.push(entry);
    this.store.saveState();
    this.emit('event', entry);
  }

  async #resume(adapter, task, message) {
    const { state, settings } = this.store;
    const run = {};
    this.runs.set(task.key, run);
    // Written first: a crash midway must never lead to the same message being sent twice.
    state.handled[task.key] = Date.now();
    (state.attempts[`${task.app}:${task.id}`] ||= []).push(Date.now());
    this.store.saveState();
    this.emit('change');
    const about = { app: task.app, id: task.id, title: task.title };
    const finish = (result) => {
      this.runs.delete(task.key);
      this.#record(result.ok ? { type: 'finished', ...about } : { type: 'failed', ...about, error: result.error });
      this.emit('change');
    };
    let result;
    try {
      result = await adapter.resume(task, { message: message || settings.message || this.defaultMessage(),
        onPermission: (request) => this.askPermission(task, request), onDone: finish });
    } catch (error) { result = { ok: false, error: error.message }; }
    if (result.ok && result.note === 'running') { run.stop = result.stop; this.#record({ type: 'resumed', ...about, note: result.note }); } else {
      this.runs.delete(task.key);
      this.#record(result.ok ? { type: 'resumed', ...about, note: result.note } : { type: 'failed', ...about, error: result.error });
    }
    this.emit('change');
    return result;
  }

  find(app, key) {
    const task = this.apps.get(app)?.tasks.find((t) => t.key === key);
    return task && { task, adapter: this.adapters.find((a) => a.id === app) };
  }

  /** A person clicked "continue": their choice outranks every waiting rule except a disabled account. */
  async resumeNow(app, key, message) {
    const found = this.find(app, key);
    if (!found || this.runs.has(key)) return { ok: false, error: 'gone' };
    if (found.task.why === 'accountDisabled') return { ok: false, error: 'accountDisabled' };
    const result = await this.#resume(found.adapter, found.task, message);
    this.check();
    return { ok: result.ok, error: result.error, note: result.note };
  }

  setIgnored(app, key, ignored) {
    if (!this.find(app, key)) return;
    if (ignored) this.store.state.ignored[key] = Date.now(); else delete this.store.state.ignored[key];
    this.store.saveState();
    return this.check();
  }

  open(app, key) { const found = this.find(app, key); return found?.adapter.open(found.task); }

  pause(minutes) {
    this.store.state.pausedUntil = minutes ? Date.now() + minutes * 60_000 : 0;
    this.store.saveState();
    return this.check();
  }

  snapshot() {
    return { switcher: this.switcher, apps: [...this.apps.values()], history: this.store.state.history.slice(-200), pausedUntil: this.store.state.pausedUntil, checkedAt: this.checkedAt || 0 };
  }
}

module.exports = { Engine, decide, inQuietHours, inFolders };
