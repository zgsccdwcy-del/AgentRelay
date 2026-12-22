'use strict';
// Explicit, opt-in Windows test. Uses Claude's built-in /usage and the shipped
// renderer only. Never scans tasks or opens a conversation. Screenshots stay in dist.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { version } = require('../package.json');
const bundle = process.argv.includes('--installed')
  ? path.join(process.env.LOCALAPPDATA, 'Programs', 'AgentRelay', 'resources', 'app.asar')
  : path.resolve(__dirname, '..', 'dist', 'release-' + version, 'win-unpacked', 'resources', 'app.asar');
const from = (file) => path.join(bundle, 'src', file);
const desktop = process.argv.includes('--desktop');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const target = path.join(__dirname, '..', 'dist', 'qa-' + version.replaceAll('.', ''));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'relay-usage-check-')));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const { Claude } = require(from('core/adapters/claude.js'));
  const { Engine } = require(from('core/engine.js'));
  const { Store } = require(from('core/store.js'));
  const { translator } = require(from('ui/i18n.js'));
  assert.equal(require(path.join(bundle, 'package.json')).version, version);
  const store = new Store(app.getPath('userData'));
  const settings = store.settings;
  settings.language = 'zh'; settings.apps.claude.usage = true;
  const t = translator('zh');
  const adapter = new Claude({ home: os.homedir(), dataDir: app.getPath('userData') });
  if (desktop) adapter.command = () => null;
  // Run the installed scheduler against only the read-only quota path. No
  // session scan, no history on disk, and no possibility of starting a task.
  settings.mode = 'ask'; settings.notify.quota = false;
  store.saveState = () => {};
  adapter.scan = () => [];
  adapter.resume = () => { throw new Error('Unexpected continuation'); };
  const engine = new Engine({ store, adapters: [adapter], listProcesses: () => [] });
  const state = () => ({ ...engine.snapshot(), settings, version, permissions: [] });
  const item = engine.apps.get('claude');
  engine.start();
  await engine.checking;
  if (item.error) throw Error('Isolated engine error: ' + item.error);
  assert.equal(item.quota?.source, 'usage');
  assert.equal(item.quota.stale, false);
  assert.ok(item.quota.windows.length > 0);
  assert.equal(item.quota.desktopMismatch, undefined, 'Desktop and CLI accounts differ');
  ipcMain.handle('view', state);
  let manual = 0;
  ipcMain.handle('refreshClaude', async (event) => {
    manual++;
    return engine.refreshClaude();
  });
  const win = new BrowserWindow({
    width: 1050, height: 790, show: false,
    webPreferences: { preload: from('preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  const run = (js) => win.webContents.executeJavaScript(js);
  engine.on('change', () => win.webContents.send('view', state()));
  await win.loadFile(from('ui/index.html'));
  for (let i = 0; i < 30 && !await run("!!document.querySelector('.plan-row')"); i++) await wait(100);
  win.webContents.send('show-claude');
  await wait(350);
  const verify = async () => {
    const values = await run(`({
      lane: [...document.querySelectorAll('.plan-row .meter')].map(n=>Number(n.getAttribute('aria-valuenow'))),
      detail: [...document.querySelectorAll('#detail[open] .plan-detail .meter')].map(n=>Number(n.getAttribute('aria-valuenow'))),
      reset: [...document.querySelectorAll('#detail[open] .plan-line span:last-child')].map(n=>n.textContent),
      label: document.querySelector('#detail[open] .plan-source time')?.textContent,
      scroll: document.querySelector('#detail').scrollWidth-document.querySelector('#detail').clientWidth
    })`);
    const expected = item.quota.windows.map(w=>Math.round((100-w.used)*10)/10);
    assert.deepEqual(values.lane, expected); assert.deepEqual(values.detail, expected);
    assert.ok(values.scroll <= 1);
    assert.equal(values.label, t('claudeFresh', {time:t.time(item.quota.at)}));
    item.quota.windows.forEach((w,i) => {
      if (w.resetsAt) assert.ok(values.reset[i].includes(t.time(w.resetsAt).slice(-5)));
    });
    console.log(JSON.stringify({ version, desktop, source: item.quota.source, time: t.time(item.quota.at), remaining: values.detail, resets: values.reset }));
  };
  await verify();
  if (process.argv.includes('--cycle')) {
    const initial = item.quota.at; const started = Date.now();
    const first = await run("document.querySelector('.plan-source time').textContent");
    let checks = 0;
    engine.on('change', () => { checks++; });
    while (item.quota?.at === initial && Date.now() - started < 355000) await wait(1000);
    await wait(300);
    assert.equal(manual, 0);
    assert.ok(item.quota?.at > initial && item.quota.source === 'usage' && !item.quota.stale);
    assert.notEqual(await run("document.querySelector('.plan-source time').textContent"), first);
    console.log('Automatic update, no clicks. Checks:', checks, 'elapsed (s):', (Date.now()-started)/1000);
  } else {
    await run("document.querySelector('.refresh-plan').click()");
    for (let i=0; i<190 && !(manual && await run("!!document.querySelector('#detail .refresh-plan:not(:disabled)')")); i++) await wait(180);
    assert.equal(manual,1);
  }
  await verify();
  engine.stop();
  if (process.argv.includes('--screenshot')) {
    await wait(450);
    const rect = await run(`(() => {
      const box = document.querySelector('#detail').getBoundingClientRect();
      return { x:Math.floor(box.left)-12, y:Math.floor(box.top)-12, width:Math.ceil(box.width)+24, height:Math.ceil(box.height)+24 };
    })()`);
    fs.mkdirSync(target, {recursive:true});
    fs.writeFileSync(path.join(target, process.argv.includes('--cycle') ? 'claude-auto.png' : desktop ? 'claude-desktop.png' : 'claude-local.png'), (await win.webContents.capturePage(rect)).toPNG());
  }
  console.log('Verified packaged Claude plan meters, local reset labels and refresh.');
  app.exit(0);
}).catch((error) => { console.error(error.message, error.stack?.split('\n')[1]); app.exit(1); });
