'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('./util');

const DEFAULT_SETTINGS = {
  language: 'auto',
  theme: 'system',
  mode: 'auto', // 'ask', 'auto' or explicit 'continuous' (no local attempt cap, follows account changes)
  message: '',
  maxAgeHours: 24,
  intervalSeconds: 15,
  maxPerDay: 3,
  resumeRestarted: true,
  excludeFolders: [],
  alertAt: 90,
  creditAlertBelow: 100, // 0 disables credit warnings independently of usage warnings
  notify: { stopped: true, ready: true, resumed: true, failed: true, quota: true },
  quietHours: { on: false, from: '23:00', to: '07:00' },
  launchAtLogin: false,
  closeToTray: true,
  apps: {
    codex: { on: true, acrossAccounts: false },
    claude: { on: true, acrossAccounts: false, usage: false }, // usage: show the plan usage through Claude Code's status line
    antigravity: { on: true, acrossAccounts: false },
    // balance: credits the person read off WorkBuddy at balanceAt (0 = not set); the estimate subtracts spending since.
    workbuddy: { on: true, acrossAccounts: false, balance: 0, balanceAt: 0 },
  },
};

const DEFAULT_STATE = {
  handled: {}, ignored: {}, deferred: {}, attempts: {}, accounts: {}, origins: {}, seen: {}, ready: {}, accountBaselined: {},
  history: [], pausedUntil: 0, creditAlertAt: 0,
};
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);

/** Keeps known keys with the right type, so a damaged or hostile file cannot break the app. */
function merge(base, extra) {
  const result = {};
  for (const key of Object.keys(base)) {
    const value = extra?.[key];
    if (Array.isArray(base[key])) result[key] = Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()).slice(0, 50) : base[key];
    else if (isObject(base[key])) result[key] = merge(base[key], isObject(value) ? value : {});
    else result[key] = typeof value === typeof base[key] ? value : base[key];
  }
  return result;
}

const LIMITS = { maxAgeHours: [1, 168], intervalSeconds: [5, 600], maxPerDay: [1, 20], alertAt: [50, 100] };

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.settings = this.#clean(merge(DEFAULT_SETTINGS, readJson(this.#file('settings'))));
    this.state = { ...structuredClone(DEFAULT_STATE), ...readJson(this.#file('state')) };
    for (const name of ['handled', 'ignored', 'deferred', 'attempts', 'accounts', 'origins', 'seen', 'ready', 'accountBaselined']) {
      if (!isObject(this.state[name])) this.state[name] = {};
    }
    if (!Array.isArray(this.state.history)) this.state.history = [];
    this.state.history = this.state.history.filter((e) => isObject(e) && typeof e.type === 'string' && Number.isFinite(e.at)).slice(-500);
    for (const name of ['attempts', 'accounts']) {
      for (const [key, values] of Object.entries(this.state[name])) {
        this.state[name][key] = Array.isArray(values) ? values.filter((v) => name === 'attempts' ? Number.isFinite(v) : isObject(v) && Number.isFinite(v.since) && typeof v.id === 'string') : [];
      }
    }
  }

  #file(name) { return path.join(this.dir, `${name}.json`); }

  #write(name, value) {
    const file = this.#file(name);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2));
    fs.renameSync(`${file}.tmp`, file);
  }

  #clean(settings) {
    for (const [key, [low, high]] of Object.entries(LIMITS)) settings[key] = Math.min(high, Math.max(low, Math.round(settings[key]) || low));
    for (const key of ['from', 'to']) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.quietHours[key])) settings.quietHours[key] = DEFAULT_SETTINGS.quietHours[key];
    const wb = settings.apps.workbuddy;
    if (!(Number.isFinite(wb.balance) && wb.balance >= 0 && wb.balance < 1e9) || !(Number.isFinite(wb.balanceAt) && wb.balanceAt >= 0)) Object.assign(wb, { balance: 0, balanceAt: 0 });
    wb.balance = Math.round(wb.balance * 100) / 100;
    settings.creditAlertBelow = Number.isFinite(settings.creditAlertBelow) ? Math.min(999999999, Math.max(0, Math.round(settings.creditAlertBelow * 100) / 100)) : DEFAULT_SETTINGS.creditAlertBelow;
    for (const [k, choices] of Object.entries({ mode: ['auto', 'ask', 'continuous'], theme: ['system', 'dark', 'light'], language: ['auto', 'zh', 'en'] })) {
      if (!choices.includes(settings[k])) settings[k] = DEFAULT_SETTINGS[k];
    }
    return settings;
  }

  updateSettings(patch) {
    const next = { ...this.settings };
    for (const [key, value] of Object.entries(patch)) next[key] = isObject(value) && isObject(next[key]) ? deepAssign(next[key], value) : value;
    const clean = this.#clean(merge(DEFAULT_SETTINGS, next));
    this.#write('settings', clean);
    this.settings = clean;
    return this.settings;
  }

  saveState() {
    for (const [key, until] of Object.entries(this.state.deferred)) {
      if (!Number.isFinite(until) || until <= Date.now()) delete this.state.deferred[key];
    }
    const cutoff = Date.now() - 14 * 86400_000;
    for (const map of ['handled', 'ignored', 'seen', 'ready']) {
      for (const [key, at] of Object.entries(this.state[map])) if (at < cutoff) delete this.state[map][key];
    }
    for (const key of Object.keys(this.state.origins)) if (!this.state.seen[key]) delete this.state.origins[key];
    for (const [key, times] of Object.entries(this.state.attempts)) {
      // Only the standard mode compares attempts with a threshold (at most 20).
      const recent = times.filter((at) => at > Date.now() - 86400_000).slice(-LIMITS.maxPerDay[1]);
      if (recent.length) this.state.attempts[key] = recent; else delete this.state.attempts[key];
    }
    this.state.history = this.state.history.slice(-500);
    this.#write('state', this.state);
  }
}

function deepAssign(target, patch) {
  const result = { ...target };
  for (const [key, value] of Object.entries(patch)) result[key] = isObject(value) && isObject(result[key]) ? deepAssign(result[key], value) : value;
  return result;
}

module.exports = { Store, DEFAULT_SETTINGS };
