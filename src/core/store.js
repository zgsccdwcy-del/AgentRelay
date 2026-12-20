'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readJson } = require('./util');

const DEFAULT_SETTINGS = {
  language: 'auto',
  theme: 'system',
  mode: 'auto', // 'auto' continues by itself, 'ask' waits for a click
  message: '',
  maxAgeHours: 24,
  intervalSeconds: 15,
  maxPerDay: 3,
  resumeRestarted: true,
  excludeFolders: [],
  alertAt: 90,
  notify: { stopped: true, resumed: true, failed: true, quota: true },
  quietHours: { on: false, from: '23:00', to: '07:00' },
  launchAtLogin: false,
  closeToTray: true,
  apps: {
    codex: { on: true, acrossAccounts: false },
    claude: { on: true, acrossAccounts: false },
    antigravity: { on: true, acrossAccounts: false },
    workbuddy: { on: true, acrossAccounts: false },
  },
};

const DEFAULT_STATE = { handled: {}, ignored: {}, attempts: {}, accounts: {}, seen: {}, history: [], pausedUntil: 0 };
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
    return settings;
  }

  updateSettings(patch) {
    const next = { ...this.settings };
    for (const [key, value] of Object.entries(patch)) next[key] = isObject(value) && isObject(next[key]) ? deepAssign(next[key], value) : value;
    this.settings = this.#clean(merge(DEFAULT_SETTINGS, next));
    this.#write('settings', this.settings);
    return this.settings;
  }

  saveState() {
    const cutoff = Date.now() - 14 * 86400_000;
    for (const map of ['handled', 'ignored', 'seen']) {
      for (const [key, at] of Object.entries(this.state[map])) if (at < cutoff) delete this.state[map][key];
    }
    for (const [key, times] of Object.entries(this.state.attempts)) {
      const recent = times.filter((at) => at > Date.now() - 86400_000);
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
