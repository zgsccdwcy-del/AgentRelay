'use strict';
// npx electron scripts/idle.js. Measure the tray process on real, read-only session
// indexes. Never query accounts, launch other CLIs, write user state or send messages.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Engine } = require('../src/core/engine');
const { Store } = require('../src/core/store');
const { listProcesses } = require('../src/core/processes');
const { createAdapters } = require('../src/core/adapters');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-measure-'));
app.setPath('userData', dir);
app.whenReady().then(async () => {
  const store = new Store(dir);
  store.settings.mode = 'ask';
  store.saveState = () => {};
  const adapters = createAdapters({ home: os.homedir(), dataDir: dir });
  const costs = {};
  for (const a of adapters) {
    a.account = () => null;
    a.resume = () => { throw new Error('Idle mode'); };
    if (a.id !== 'workbuddy' && a.id !== 'claude') a.quota = async () => null;
    const scan = a.scan.bind(a);
    a.scan = (args) => {
      const start = performance.now();
      const tasks = scan(args);
      (costs[a.id] ||= []).push(performance.now() - start);
      return tasks.map((x) => ({ ...x, title: '', cwd: '' }));
    };
  }
  const engine = new Engine({ store, adapters, listProcesses });
  const sample = () => {
    const metrics = app.getAppMetrics();
    return {
      time: Date.now(), processes: metrics.length,
      seconds: metrics.reduce((s, m) => s + m.cpu.cumulativeCPUUsage, 0),
      privateMB: +(metrics.reduce((s, m) => s + m.memory.privateBytes, 0) / 1024).toFixed(2),
      heapMB: +(process.memoryUsage().heapUsed / 1048576).toFixed(2),
    };
  };
  await engine.check();
  for (const a of engine.apps.values()) if (a.error) throw new Error('Cannot scan ' + a.id);
  const rows = [sample()];
  console.log(0, JSON.stringify(rows[0]));
  for (let n = 1; n <= 20; n++) {
    await new Promise((resolve) => setTimeout(resolve, 15000));
    await engine.check(); rows.push(sample());
    console.log(n, JSON.stringify(rows.at(-1)));
  }
  engine.stop();
  const first = rows[0]; const last = rows.at(-1);
  const seconds = (last.time - first.time) / 1000;
  const cores = os.cpus().length;
  const oneCore = 100 * (last.seconds - first.seconds) / seconds;
  const meanScan = Object.fromEntries(Object.entries(costs).map(([key, values]) => [key, values.slice(1).reduce((a,b) => a + b, 0) / 20]));
  console.log(JSON.stringify({ seconds, cores, oneCore, systemPercent: oneCore / cores, meanScan }));
  app.exit();
}).catch((e) => { console.error(e.message); app.exit(1); });
