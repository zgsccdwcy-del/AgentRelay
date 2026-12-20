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

const demo = process.argv.includes('--demo');
const hidden = process.argv.includes('--hidden');
const asset = (name) => path.join(__dirname, '..', 'build', name);
const PERMISSION_TIMEOUT = 30 * 60_000;

if (process.env.AGENT_RELAY_DATA) app.setPath('userData', process.env.AGENT_RELAY_DATA);
app.setAppUserModelId('io.github.agentrelay.app');

let window; let tray; let store; let engine; let t; let quitting = false;
const permissions = new Map();

if (!demo && !app.requestSingleInstanceLock()) app.quit(); else app.whenReady().then(start);
app.on('second-instance', () => showWindow());
app.on('window-all-closed', () => {});
app.on('activate', () => showWindow());

function start() {
  store = demo ? require('./demo').store() : new Store(app.getPath('userData'));
  applySettings();
  engine = demo ? require('./demo').engine(store) : new Engine({
    store, listProcesses, askPermission,
    adapters: createAdapters({ home: os.homedir(), openUrl: (url) => shell.openExternal(url), copy: (text) => clipboard.writeText(text) }),
    defaultMessage: () => t('defaultMessage'),
  });
  engine.on('change', () => { push(); updateTray(); });
  engine.on('event', notify);
  registerIpc();
  if (!demo) {
    tray = new Tray(nativeImage.createFromPath(asset('tray.png')));
    tray.on('click', showWindow);
  }
  updateTray();
  engine.start();
  if (!hidden) showWindow();
}

function applySettings() {
  const { settings } = store;
  t = translator(settings.language, app.getLocale());
  nativeTheme.themeSource = settings.theme;
  if (!demo && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--hidden'] });
}

function showWindow() {
  if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); return; }
  window = new BrowserWindow({
    width: 1080, height: 760, minWidth: 720, minHeight: 520, show: false, autoHideMenuBar: true, title: t('appName'), icon: asset('icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#10202b' : '#e9eef1',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.on('close', (event) => {
    if (quitting || demo) return;
    if (store.settings.closeToTray) { event.preventDefault(); window.hide(); } else { event.preventDefault(); quit(); }
  });
  window.on('closed', () => { window = null; if (demo) app.quit(); });
  window.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

function view() {
  return { ...engine.snapshot(), settings: store.settings, locale: app.getLocale(), version: app.getVersion(), defaultMessage: t('defaultMessage'),
    permissions: [...permissions.values()].map(({ resolve, ...rest }) => rest) };
}

function push() { if (window && !window.isDestroyed()) window.webContents.send('view', view()); }

function updateTray() {
  if (!tray) return;
  const { apps, pausedUntil } = engine.snapshot();
  const waiting = apps.flatMap((a) => a.tasks).filter((task) => task.action === 'wait').length;
  const paused = pausedUntil > Date.now();
  const text = paused ? t('pausedManual') : waiting ? t('waitingN', { n: waiting }) : t('allMoving');
  tray.setToolTip(t('trayTip', { text }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: text, enabled: false }, { type: 'separator' },
    { label: t('trayOpen'), click: showWindow }, { label: t('refresh'), click: () => engine.check({ forceQuota: true }) },
    ...(paused ? [{ label: t('unpause'), click: () => engine.pause(0) }]
      : [{ label: t('pause'), submenu: [[60, 'pause1'], [480, 'pause8'], [5_256_000, 'pauseOn']].map(([minutes, key]) => ({ label: t(key), click: () => engine.pause(minutes) })) }]),
    { type: 'separator' }, { label: t('trayQuit'), click: quit },
  ]));
}

function notify(event) {
  const { notify: wants } = store.settings;
  const allowed = { stopped: wants.stopped, disabled: wants.stopped, resumed: wants.resumed, finished: wants.resumed, failed: wants.failed, quota: wants.quota }[event.type];
  if (!allowed || demo) return;
  popup(t(`event.${event.type}`), t.event(event, engine.apps.get(event.app).name));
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
  handle('check', () => engine.check({ forceQuota: true }));
  handle('pause', (minutes) => engine.pause(Number(minutes) || 0));
  handle('resume', (id, key) => engine.resumeNow(String(id), String(key)));
  handle('open', (id, key) => engine.open(String(id), String(key)));
  handle('ignore', (id, key, on) => engine.setIgnored(String(id), String(key), Boolean(on)));
  handle('permission', (id, optionId) => {
    const pending = permissions.get(String(id));
    pending?.resolve(pending.options.some((o) => o.optionId === optionId) ? optionId : null);
  });
  handle('settings', (patch) => { store.updateSettings(patch || {}); applySettings(); updateTray(); push(); engine.check(); });
  handle('export', exportDiagnostics);
}

async function exportDiagnostics() {
  const { canceled, filePath } = await dialog.showSaveDialog(window, { defaultPath: `agent-relay-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (canceled) return false;
  const { apps, history } = engine.snapshot();
  const clean = (text) => String(text || '').replaceAll(os.homedir(), '~');
  // Deliberately leaves out titles, folders, account hashes and the custom message.
  fs.writeFileSync(filePath, JSON.stringify({
    version: app.getVersion(), windows: os.release(), processError: engine.processError,
    settings: { ...store.settings, message: Boolean(store.settings.message), excludeFolders: store.settings.excludeFolders.length },
    apps: apps.map(({ id, installed, running, quota, error, blocked, tasks }) => ({ id, installed, running, quota, blocked, error: clean(error), tasks: tasks.map(({ reason, at, resetsAt, action, why }) => ({ reason, at, resetsAt, action, why })) })),
    history: history.map(({ type, app: id, at, error, reason, note }) => ({ type, app: id, at, reason, note, error: clean(error) })),
  }, null, 2));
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
