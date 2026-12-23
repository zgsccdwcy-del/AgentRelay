'use strict';
// Sample data for screenshots and trying the window: npm start -- --demo
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('./core/store');

const HOUR = 3600_000;

exports.store = (dir) => {
  const store = new Store(dir || fs.mkdtempSync(path.join(os.tmpdir(), 'agent-relay-demo-')));
  const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  store.updateSettings({ language: option('lang') || 'zh', theme: option('theme') || 'light', mode: option('mode') || 'auto',
    apps: { claude: { usage: true }, workbuddy: { balance: 1234.56, balanceAt: Date.now() - (process.argv.includes('--stale') ? 200 : 26) * HOUR } } });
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
    { id: 'claude', name: 'Claude', mode: 'auto', on: true, installed: true, running: true, quota: { source: 'usage', advisory: true, at: now - 2 * 60_000, allowed: false, windows: [{ hours: 5, used: 100, resetsAt: now + 0.7 * HOUR }, { hours: 168, used: 58, resetsAt: now + 96 * HOUR }] }, tasks: [task('claude', 1, say('整理项目文档的目录', 'Tidy the docs index'), 3.4, { why: 'quota', resetsAt: now + 0.7 * HOUR })] },
    { id: 'antigravity', name: 'Antigravity', mode: 'auto', on: true, installed: true, running: false, quota: { allowed: true, windows: [{ group: 'Gemini Models', hours: 5, used: 22 }, { group: 'Gemini Models', hours: 168, used: 64 }] }, tasks: [] },
    { id: 'workbuddy', name: 'WorkBuddy', mode: 'assist', on: true, installed: true, running: true,
      quota: { advisory: true, allowed: true, windows: [], at: now, credits: { today: 18.6, week: 312.4, balance: 1215.96, balanceSet: 1234.56, balanceAt: now - 26 * HOUR } }, tasks: [task('workbuddy', 1, say('写本周进展小结', "Summarise this week's progress"), 5, { why: 'assist', resetsAt: now - 0.4 * HOUR })] },
  ];
  const history = [
    { type: 'stopped', app: 'codex', title: apps[0].tasks[1].title, at: now - 8 * HOUR, resetsAt: now - 5.5 * HOUR }, { type: 'resumed', app: 'codex', title: apps[0].tasks[1].title, at: now - 5.4 * HOUR },
    { type: 'stopped', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 10 * HOUR }, { type: 'resumed', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 6.6 * HOUR, note: 'running' },
    { type: 'finished', app: 'antigravity', title: say('关卡地图配色', 'Level map colours'), at: now - 6.1 * HOUR }, { type: 'quota', app: 'codex', used: 90, hours: 5, at: now - 1.7 * HOUR },
    { type: 'stopped', app: 'claude', title: apps[1].tasks[0].title, at: now - 3.4 * HOUR, resetsAt: now + 0.7 * HOUR }, { type: 'stopped', app: 'codex', title: apps[0].tasks[0].title, at: now - 1.2 * HOUR, resetsAt: now + 1.6 * HOUR },
  ].sort((a, b) => a.at - b.at);
  if (process.argv.includes('--empty')) { history.length = 0; for (const a of apps) a.tasks = []; Object.assign(apps[2], { running: false, quota: null }); Object.assign(apps[3], { installed: false, running: false }); }
  let pausedUntil = 0; let checkedAt = now;
  const initial = structuredClone(apps);
  const find = (list, app, key) => list.find((a) => a.id === app).tasks.find((x) => x.key === key);
  function snapshot() {
    const current = apps.map((a) => {
      const { on, balanceAt, balance, usage } = store.settings.apps[a.id];
      const app = { ...a, on, tasks: on && a.installed ? a.tasks : [] };
      if (a.id === 'claude') {
        if (!usage) app.quota = null;
        else if (process.argv.includes('--activity')) app.quota = { source: 'activity', advisory: true, at: now, windows: [], stats: { dayRequests: 37, weekRequests: 268 } };
        else if (process.argv.includes('--plan')) {
          app.quota = { source: 'usage', advisory: true, at: now, allowed: true, stats: { dayRequests: 37, weekRequests: 268 },
            windows: [{ hours: 5, used: 32, resetsAt: now + 2.5 * HOUR }, { hours: 168, used: 46, resetsAt: now + 31 * HOUR }] };
          app.tasks = [];
        }
      }
      if (a.id === 'workbuddy') {
        const c = a.quota.credits;
        app.quota = { ...a.quota, credits: { ...c, balanceSet: balance, balanceAt,
          balance: balanceAt < now ? balance - c.today : balance, days: [53, 28.2, 76.3, 31.1, 62.4, 42.8, 18.6] } };
      }
      return app;
    });
    return { apps: current, history, pausedUntil, checkedAt };
  }
  const engine = new EventEmitter();
  const changed = async () => { engine.emit('change'); return { ok: true }; };
  return Object.assign(engine, {
    apps: new Map(apps.map((a) => [a.id, a])), runs: new Map(), start: changed, stop() {}, check: () => { checkedAt = Date.now(); return changed(); }, open: changed,
    resumeNow: (app, key) => {
      const item = find(apps, app, key);
      const assist = app === 'workbuddy';
      Object.assign(item, { action: 'none', why: assist ? 'copied' : 'handled' });
      history.push({ type: 'resumed', app, title: item.title, at: Date.now(), note: assist ? 'assist' : undefined });
      return changed();
    },
    setIgnored: (app, key, on) => {
      Object.assign(find(apps, app, key), on ? { action: 'none', why: 'ignored' } : find(initial, app, key));
      return changed();
    },
    defer: (app, key, minutes) => {
      const item = find(apps, app, key);
      Object.assign(item, minutes ? { why: 'deferred', deferredUntil: Date.now() + minutes * 60000 } : find(initial, app, key));
      return changed();
    },
    pause: (minutes) => { pausedUntil = minutes ? Date.now() + minutes * 60_000 : 0; return changed(); },
    verifyAssist: async (key) => {
      const app = apps.find((a) => a.id === 'workbuddy');
      app.tasks = app.tasks.filter((x) => x.key !== key);
      await changed(); return { ok: true, changed: true };
    },
    health: () => snapshot().apps.map((a) => ({ id: a.id, name: a.name, installed: a.installed, on: store.settings.apps[a.id].on,
      running: a.running, tasks: a.tasks.filter((x) => x.action !== 'none' || x.why === 'copied').length, lastScanAt: checkedAt, lastScanMs: 8, lastQuotaAt: checkedAt,
      quotaSource: a.quota ? a.quota.source || a.id : null, quotaError: null, error: null, note: null,
      quota: a.quota ? { source: a.quota.source || 'demo', stale: false, desktopMismatch: false,
        windows: a.quota.windows?.length || 0, stats: Boolean(a.quota.credits?.days) } : null })),
    snapshot,
  });
};
