'use strict';
// Read-only look at what the adapters find on this machine: node scripts/inspect.js [hours]
const os = require('node:os');
const { listProcesses } = require('../src/core/processes');
const { createAdapters } = require('../src/core/adapters');

(async () => {
  const hours = Number(process.argv[2]) || 24;
  for (const adapter of createAdapters({ home: os.homedir(), openUrl: async () => {}, copy: () => {} })) {
    const app = adapter.detect(listProcesses(new Set(adapter.processNames)));
    console.log(`\n${adapter.name}:`, app.installed ? 'installed' : 'not installed', app.running ? `running since ${new Date(app.startedAt).toLocaleString()}` : 'not running');
    if (!app.installed) continue;
    try {
      const quota = await adapter.quota();
      console.log('  account known:', Boolean(adapter.account()), ' quota:', JSON.stringify(quota));
      const started = Date.now();
      const tasks = await adapter.scan({ since: Date.now() - hours * 3600_000, app });
      console.log(`  ${tasks.length} stopped task(s), scanned in ${Date.now() - started} ms`);
      for (const t of tasks) console.log('  -', t.reason, new Date(t.at).toLocaleString(), t.resetsAt ? `resets ${new Date(t.resetsAt).toLocaleString()}` : '', t.title.slice(0, 24), '|', t.cwd);
    } catch (error) { console.log('  error:', error.message); }
  }
})();
