'use strict';
const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, clipboard, dialog, nativeTheme, nativeImage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('./core/store');
const { Engine } = require('./core/engine');
const { listProcesses } = require('./core/processes');
const { createAdapters } = require('./core/adapters');
const { translator } = require('./ui/i18n');

const version = require('../package.json').version;
const demo = process.argv.includes('--demo');
const hidden = process.argv.includes('--hidden');
const asset = (name) => path.join(__dirname, '..', 'build', name);
const PERMISSION_TIMEOUT = 30 * 60_000;

if (demo) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'relay-preview-')));
else if (process.env.AGENT_RELAY_DATA) app.setPath('userData', process.env.AGENT_RELAY_DATA);
app.setAppUserModelId('io.github.agentrelay.app');

let window; let tray; let store; let engine; let t; let quitting = false;
const permissions = new Map();
let claudeLine = false;

if (!demo && !app.requestSingleInstanceLock()) app.quit(); else app.whenReady().then(start);
app.on('second-instance', (_event, args) => { if (args.includes('--show-claude')) showClaudePlan(); else showWindow(); });
app.on('window-all-closed', () => {});
app.on('activate', () => showWindow());

function start() {
  store = demo ? require('./demo').store(app.getPath('userData')) : new Store(app.getPath('userData'));
  applySettings();
  engine = demo ? require('./demo').engine(store) : new Engine({
    store, listProcesses, askPermission,
    adapters: createAdapters({ home: os.homedir(), dataDir: app.getPath('userData'), openUrl: (url) => shell.openExternal(url), copy: (text) => clipboard.writeText(text) }),
    defaultMessage: () => t('defaultMessage'),
  });
  // 1.0.2 tied quota display to the terminal status line. Preserve existing
  // installations without changing Claude's settings when the app starts.
  claudeLine = demo || (store.settings.apps.claude.usage && claudeAdapter().statusLineState() === 'ours');
  engine.on('change', () => { push(); updateTray(); });
  engine.on('event', notify);
  if (process.argv.includes('--startup-check')) {
    const report = () => {
      const snapshot = engine.snapshot();
      if (!snapshot.checkedAt) return;
      engine.off('change', report);
      // Local verification only. No account, path, balance, titles or message text.
      console.log('AgentRelay started', JSON.stringify({ version, mode: store.settings.mode, demo,
        apps: snapshot.apps.map((a) => ({ id: a.id, watching: a.on && a.installed, error: Boolean(a.error),
          quota: Boolean(a.quota), source: a.quota?.source, periods: a.quota?.windows?.map((w) => w.hours) })),
        historyCount: snapshot.history.length, paused: snapshot.pausedUntil > Date.now() }));
    };
    engine.on('change', report);
  }
  registerIpc();
  if (!demo) {
    tray = new Tray(nativeImage.createFromPath(asset('tray.png')));
    tray.on('click', showWindow);
  }
  updateTray();
  engine.start();
  if (process.argv.includes('--show-claude')) showClaudePlan();
  else if (!hidden) showWindow();
}

const claudeAdapter = () => engine.adapters.find((a) => a.id === 'claude');

function applySettings() {
  const { settings } = store;
  t = translator(settings.language, app.getLocale());
  nativeTheme.themeSource = settings.theme;
  if (!demo && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] });
}

function showClaudePlan() {
  const opening = !window;
  showWindow();
  const show = () => { if (window && !window.isDestroyed()) window.webContents.send('show-claude'); };
  if (opening || window.webContents.isLoadingMainFrame()) window.webContents.once('did-finish-load', show);
  else show();
}

function showWindow() {
  if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); return; }
  window = new BrowserWindow({
    width: 1160, height: 870, minWidth: 720, minHeight: 520, show: false, autoHideMenuBar: true, title: t('appName'), icon: asset('icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#11151f' : '#f5f7fb',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.on('show', push);
  if (demo && process.argv.includes('--self-test')) {
    const timer = setTimeout(() => app.exit(2), 15000);
    window.webContents.once('did-finish-load', async () => {
      try {
        const ok = await window.webContents.executeJavaScript(`(async () => {
          const state = await window.relay.view();
          return state.demo && state.version === ${JSON.stringify(version)} && document.querySelectorAll('.lane').length === 4 &&
            document.querySelectorAll('.task').length === 3 && document.querySelector('.mode-chip')?.classList.contains(state.settings.mode);
        })()`);
        clearTimeout(timer);
        app.exit(ok ? 0 : 1);
      } catch { app.exit(3); }
    });
  }
  window.once('ready-to-show', () => { if (!demo || !process.argv.includes('--capture')) window.show(); });
  window.on('close', (event) => {
    if (quitting || demo) return;
    if (store.settings.closeToTray) { event.preventDefault(); window.hide(); } else { event.preventDefault(); quit(); }
  });
  window.on('closed', () => { window = null; if (demo) app.quit(); });
  window.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

function view() {
  return { ...engine.snapshot(), demo, claudeLine, settings: store.settings, locale: app.getLocale(), version, defaultMessage: t('defaultMessage'),
    permissions: [...permissions.values()].map(({ resolve, ...rest }) => rest) };
}

function push() { if (window && !window.isDestroyed() && (demo || window.isVisible())) window.webContents.send('view', view()); }

function updateTray() {
  if (!tray) return;
  const { apps, pausedUntil } = engine.snapshot();
  const waiting = apps.flatMap((a) => a.tasks).filter((task) => !task.running && (task.action === 'wait' || ['failed', 'copied', 'accountDisabled', 'tooMany'].includes(task.why))).length;
  const paused = pausedUntil > Date.now();
  const text = paused ? t('pausedManual') : waiting ? t('waitingN', { n: waiting }) : t('allMoving');
  const enablePlan = store.settings.apps.claude.on && store.settings.apps.claude.usage;
  const key = JSON.stringify([text, paused, t.lang, store.settings.mode, enablePlan]);
  if (updateTray.key === key) return;
  updateTray.key = key;
  tray.setToolTip(t('trayTip', { text }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: text, enabled: false }, { label: t(({ auto: 'modeAuto', ask: 'modeAsk', continuous: 'modeContinuous' })[store.settings.mode]), enabled: false }, { type: 'separator' },
    { label: t('trayOpen'), click: showWindow },
    ...(enablePlan ? [{ label: t('claudePlan'), click: showClaudePlan }] : []),
    { label: t('refresh'), click: () => engine.check({ forceQuota: true }) },
    ...(paused ? [{ label: t('unpause'), click: () => engine.pause(0) }]
      : [{ label: t('pause'), submenu: [[60, 'pause1'], [480, 'pause8'], [5_256_000, 'pauseOn']].map(([minutes, key]) => ({ label: t(key), click: () => engine.pause(minutes) })) }]),
    { type: 'separator' }, { label: t('trayQuit'), click: quit },
  ]));
}

function notify(event) {
  const { notify: wants } = store.settings;
  const allowed = { stopped: wants.stopped && !(event.ready && wants.ready), ready: wants.ready, disabled: wants.stopped, resumed: wants.resumed, finished: wants.resumed, failed: wants.failed, quota: wants.quota, credits: wants.quota }[event.type];
  if (!allowed || demo) return;
  popup(t(`event.${event.note === 'assist' ? 'assist' : event.type}`), t.event(event, engine.apps.get(event.app).name));
}

function popup(title, body) {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title, body, icon: asset('icon.png') });
  notification.on('click', showWindow);
  notification.show();
}

/** A continued task asks to do something: hand the question to the person, never answer for them. */
function askPermission(task, request) {
  return new Promise((resolve) => {
    const id = String(Date.now() + Math.random());
    const finish = (optionId) => { clearTimeout(timer); if (permissions.delete(id)) { push(); resolve(optionId); } };
    const timer = setTimeout(finish, PERMISSION_TIMEOUT, null);
    const call = request.toolCall || {};
    permissions.set(id, { id, app: task.app, title: task.title, action: String(call.title || call.kind || ''), detail: call.rawInput ? JSON.stringify(call.rawInput, null, 2).slice(0, 4000) : '',
      options: (request.options || []).map(({ optionId, name, kind }) => ({ optionId, name, kind })), resolve: finish });
    push();
    popup(t('permTitle', { app: engine.apps.get(task.app).name }), task.title);
  });
}

function registerIpc() {
  const handle = (name, action) => ipcMain.handle(name, (event, ...args) => {
    if (event.senderFrame !== window?.webContents.mainFrame) throw new Error('Unknown sender');
    return action(...args);
  });
  handle('view', () => view());
  handle('health', () => engine.health());
  handle('verifyAssist', (key) => engine.verifyAssist(String(key)));
  handle('check', () => engine.check({ forceQuota: true }));
  handle('refreshClaude', () => demo ? true : engine.refreshClaude());
  handle('claudeLine', (on) => {
    if (typeof on !== 'boolean' || (on && !store.settings.apps.claude.usage)) return { error: 'claudeWriteFailed' };
    try {
      if (!demo) {
        const result = claudeAdapter().setStatusLine(on);
        if (result.error) return result;
      }
      claudeLine = on;
      push();
      return { ok: true };
    } catch { return { error: 'claudeWriteFailed' }; }
  });
  handle('pause', (minutes) => engine.pause(Number(minutes) || 0));
  handle('resume', (id, key) => engine.resumeNow(String(id), String(key)));
  handle('open', (id, key) => engine.open(String(id), String(key)));
  handle('ignore', (id, key, on) => engine.setIgnored(String(id), String(key), Boolean(on)));
  handle('defer', (id, key, minutes) => engine.defer(String(id), String(key), Number(minutes)));
  handle('permission', (id, optionId) => {
    const pending = permissions.get(String(id));
    pending?.resolve(pending.options.some((o) => o.optionId === optionId) ? optionId : null);
  });
  handle('settings', (patch, undo = false) => {
    const before = store.settings.apps.claude.usage;
    store.updateSettings(patch || {});
    let error = null;
    if (!store.settings.apps.claude.usage && (undo || before && claudeLine)) {
      try {
        if (!demo) error = claudeAdapter().setStatusLine(false).error || null;
        if (!error) claudeLine = false;
      } catch { error = 'claudeWriteFailed'; }
      if (error) store.updateSettings({ apps: { claude: { usage: before } } });
    }
    if (!demo && (!store.settings.apps.claude.on || !store.settings.apps.claude.usage)) {
      claudeAdapter().usage.clear();
      engine.apps.get('claude').quota = null;
    }
    applySettings(); updateTray(); push(); engine.check({ forceQuota: Boolean(patch?.mode || patch?.apps || patch?.notify || patch?.alertAt) });
    return error ? { error } : null;
  });
  handle('export', exportDiagnostics);
}

async function exportDiagnostics() {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: `agent-relay-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (canceled) return false;
  const report = require('./core/diagnostics').diagnostics({ version, windows: os.release(), processError: engine.processError, settings: store.settings, snapshot: engine.snapshot() });
  fs.writeFileSync(filePath, JSON.stringify(report, null, 2));
  return true;
}

async function quit() {
  if (engine.runs.size) {
    const { response } = await dialog.showMessageBox({ type: 'warning', title: t('appName'), message: t('quitTitle'), detail: t('quitBody', { n: engine.runs.size }), buttons: [t('cancel'), t('quitAnyway')], defaultId: 0, cancelId: 0 });
    if (response === 0) return;
  }
  quitting = true; engine.stop(); app.quit();
}
app.on('before-quit', () => { quitting = true; engine?.stop(); });
