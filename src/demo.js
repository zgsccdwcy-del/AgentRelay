'use strict';
// Sample data for screenshots and trying the window: npm start -- --demo
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('./core/store');

const HOUR = 3600_000;

exports.store = () => {
  const store = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-relay-demo-')));
  const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  store.updateSettings({ language: option('lang') || 'zh', theme: option('theme') || 'light' });
  return store;
};

exports.engine = (store) => {
  const now = Date.now();
  const english = store.settings.language === 'en';
  const say = (zh, en) => (english ? en : zh);
  const task = (app, n, title, hoursAgo, o) => ({ app, id: `${app}${n}`, key: `${app}${n}`, title, cwd: `D:\\projects\\${app}-${n}`, at: now - hoursAgo * HOUR, reason: 'quota', action: 'wait', ...o });
  const apps = [
    { id: 'codex', name: 'Codex', mode: 'auto', on: true, installed: true, running: true, quota: { allowed: false, windows: [{ hours: 5, used: 100, resetsAt: now + 1.6 * HOUR }, { hours: 168, used: 41, resetsAt: now + 70 * HOUR }] },
      tasks: [task('codex', 1, say('制作城市宣传片的分镜', 'Storyboard the city promo'), 1.2, { why: 'quota', resetsAt: now + 1.6 * HOUR }), task('codex', 2, say('修复登录页的跳转', 'Fix the login redirect'), 8, { action: 'none', why: 'handled' })] },
    { id: 'claude', name: 'Claude', mode: 'auto', on: true, installed: true, running: true, quota: null, tasks: [task('claude', 1, say('整理项目文档的目录', 'Tidy the docs index'), 3.4, { why: 'quota', resetsAt: now + 0.7 * HOUR })] },
    { id: 'antigravity', name: 'Antigravity', mode: 'auto', on: true, installed: true, running: false, quota: { allowed: true, windows: [{ group: 'Gemini Models', hours: 5, used: 22 }, { group: 'Gemini Models', hours: 168, used: 64 }] }, tasks: [] },
    { id: 'workbuddy', name: 'WorkBuddy', mode: 'assist', on: true, installed: true, running: true, quota: null, tasks: [task('workbuddy', 1, say('写本周进展小结', "Summarise this week's progress"), 5, { why: 'assist', resetsAt: now - 0.4 * HOUR })] },
  ];
  const history = [
    { type: 'stopped', app: 'codex', title: apps[0].tasks[1].title, at: now - 8 * HOUR, resetsAt: now - 5.5 * HOUR }, { type: 'resumed', app: 'codex', title: apps[0].tasks[1].title, at: now - 5.4 * HOUR },
    { type: 'stopped', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 10 * HOUR }, { type: 'resumed', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 6.6 * HOUR, note: 'running' },
    { type: 'finished', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 6.1 * HOUR }, { type: 'quota', app: 'codex', used: 90, hours: 5, at: now - 1.7 * HOUR },
    { type: 'stopped', app: 'claude', title: apps[1].tasks[0].title, at: now - 3.4 * HOUR, resetsAt: now + 0.7 * HOUR }, { type: 'stopped', app: 'codex', title: apps[0].tasks[0].title, at: now - 1.2 * HOUR, resetsAt: now + 1.6 * HOUR },
  ].sort((a, b) => a.at - b.at);
  if (process.argv.includes('--empty')) { history.length = 0; for (const a of apps) a.tasks = []; Object.assign(apps[2], { running: false, quota: null }); Object.assign(apps[3], { installed: false, running: false }); }
  let pausedUntil = 0;
  const engine = new EventEmitter();
  const changed = async () => { engine.emit('change'); return { ok: true }; };
  return Object.assign(engine, {
    apps: new Map(apps.map((a) => [a.id, a])), runs: new Map(), start: changed, stop() {}, check: changed, open: changed, resumeNow: changed,
    setIgnored: (app, key, on) => { Object.assign(apps.find((a) => a.id === app).tasks.find((x) => x.key === key), on ? { action: 'none', why: 'ignored' } : { action: 'wait', why: 'quota' }); return changed(); },
    pause: (minutes) => { pausedUntil = minutes ? Date.now() + minutes * 60_000 : 0; return changed(); },
    snapshot: () => ({ apps, history, pausedUntil, checkedAt: Date.now() }),
  });
};
