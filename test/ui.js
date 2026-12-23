'use strict';
// npx electron test/ui.js [--lang=en] [--theme=dark] [--out=dist/...]
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (out) fs.mkdirSync(out, { recursive: true });
process.argv.push('--demo', '--capture', '--stale');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
require('../src/main');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const errors = [];
app.on('web-contents-created', (_e, contents) => {
  contents.on('console-message', (event) => {
    if (event.level === 'error') errors.push(event.message);
  });
});
app.whenReady().then(async () => {
  const [win] = BrowserWindow.getAllWindows();
  win.webContents.setBackgroundThrottling(false);
  await wait(1250);
  const run = (js) => win.webContents.executeJavaScript(js);
  const click = async (sel, i = 0) => {
    await run(`document.querySelectorAll('${sel}')[${i}].click()`); await wait(95);
  };
  const set = async (sel, value, event = 'change') => {
    await run(`(()=>{const el=document.querySelector('${sel}');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('${event}',{bubbles:true}))})()`);
    await wait(120);
  };
  const count = (selector) => run(`document.querySelectorAll('${selector}').length`);
  const shoot = async (label) => {
    await wait(180);
    const issues = await run(`(() => {
      const problems=[];
      const w=document.documentElement.clientWidth;
      for (const el of document.querySelectorAll('#page, .tab, .segments, .top, .lane, .legend, .task, .toolbar, .field, .settings, .quota-row, .lane-name, .task-actions, .summary, .queue-head, .log li, .control, .pin-label:not(.hidden)')) {
        const r=el.getBoundingClientRect();
        if (r.width && (el.scrollWidth>el.clientWidth+2 || r.right>w+1 || r.left<-1)) problems.push([el.className,el.scrollWidth,el.clientWidth,r.right]);
      }
      for(const a of document.querySelectorAll('.lane-quota,.lane-name')){
        if(a.scrollHeight>a.clientHeight+1) problems.push([a.className,a.scrollHeight,a.clientHeight]);
      }
      for(const lane of document.querySelectorAll('.lane-run')) {
        const pins=Array.from(lane.querySelectorAll('button.pin')).map(x=>x.getBoundingClientRect());
        if(pins.some((box,i)=>i>0&&box.left<pins[i-1].right))problems.push('pin overlap');
      }
      return problems;
    })()`);
    if (issues.length) errors.push([label,issues]);
    if (out) {
      for (let attempt = 0; attempt < 4; attempt++) {
        try { fs.writeFileSync(path.join(out, label + '.png'), (await win.webContents.capturePage()).toPNG()); break; }
        catch (e) { if (attempt === 3) throw e; await wait(300); }
      }
    }
    console.log(label,issues.length?'layout issue':'ok');
  };
  for (let i=0; i<50 && !(await count('.task')); i++) await wait(120);
  assert.equal(await count('.task'), 3);
  assert.equal(await count('.lane .warn'), 1);
  await shoot('track');
  await click('#topActions .plain');
  assert.equal(await count('#detail[open] .health-card'), 4);
  await shoot('health');
  await click('#detail .row .primary');
  assert.equal(await count('#detail[open] .health-card'), 4);
  await click('#detail .square');
  win.webContents.send('show-claude'); await wait(140);
  assert.equal(await count('dialog[data-plan=true][open] .plan-detail'), 2);
  await click('#detail .square');
  await click('#find-task');
  await set('#task-query', 'claude-1', 'input');
  assert.equal(await count('.task:not([hidden])'), 1);
  await click('.refresh');
  assert.equal(await count('.task:not([hidden])'), 1);
  await set('#task-query', 'no-result', 'input');
  assert.equal(await count('#no-results:not([hidden])'), 1);
  await click('#no-results button');
  await click('.forecast');
  assert.equal(await count('#detail[open] .window-detail'), 2);
  assert.equal(await count('.plan-panel .meter'), 2);
  await click('.refresh-plan');
  assert.equal(await count('.refresh-plan:disabled'), 0);
  await shoot('claude');
  await run(`(() => {
    const app = appOf('claude');
    const q = app.quota;
    app.quota = { ...q, windows: [{hours: 5, used: 32, resetsAt: Date.now() + 9000000}, {hours: 168, used: 46, resetsAt: Date.now() + 86400000}], stats: { dayRequests: 37, weekRequests: 268 } };
    showClaude(app); app.quota = q;
  })()`);
  assert.equal(await count('.plan-panel .meter'), 2);
  assert.equal(await count('.activity-counts'), 1);
  assert.ok(await run("document.querySelector('.plan-detail b').textContent.includes('68%')"));
  await shoot('plan');
  await run(`showClaude({ ...appOf('claude'), quota: {at: Date.now(), windows: [], source: 'activity', stats: {dayRequests: 37, weekRequests: 268} } })`);
  assert.equal(await count('.plan-panel .meter'), 0);
  assert.equal(await count('.activity-counts'), 1);
  await shoot('activity');
  await run(`showClaude({ ...appOf('claude'), quota: {at: Date.now(), windows: [], source: 'noCli'} })`);
  assert.equal(await count('.empty-plan'), 1);
  await shoot('missing');
  await click('#detail .square');
  await click('.mode-chip');
  assert.equal(await count('.mode-card .segments button'), 3);
  await click('.mode-card .segments button', 2);
  assert.equal(await run('view.settings.mode'), 'continuous');
  assert.equal(await count('input[max="20"]'), 0);
  await shoot('continuous');
  await click('aside button', 1);
  assert.equal(await count('.managed'), 3);
  await click('.tab');
  assert.equal(await count('.mode-chip.continuous'), 1);
  await shoot('unlimited-track');
  await click('.mode-chip');
  await click('.mode-card .segments button', 1);
  assert.equal(await run('view.settings.mode'), 'ask');
  await click('.mode-card .segments button', 0);
  assert.equal(await run('view.settings.mode'), 'auto');
  assert.equal(await count('input[max="20"]'), 1);
  await click('.tab');
  await click('.summary .segments button', 0);
  assert.equal(await run('range'), 6); assert.equal(await count('.lane-run .finished'), 0);
  await shoot('short');
  await click('.summary .segments button', 2);
  assert.equal(await run('range'), 36); assert.equal(await count('.lane-run button.finished'), 1);
  await shoot('long');
  await click('.summary .segments button', 1);
  assert.equal(await run('range'), 18);
  await click('.pin .count'); assert.ok(await count('dialog[open] .event-line') > 1);
  await shoot('events'); await click('#detail .square');
  await click('.lane-quota', 3);
  assert.equal(await count('dialog[open] .chart i'), 7); await shoot('credits');
  await click('#detail .primary'); await shoot('balance');
  await set('#app-workbuddy input[type=number]', '185.64');
  await click('#app-workbuddy .primary');
  assert.equal(await run('view.settings.apps.workbuddy.balance'), 185.64);
  await click('#app-workbuddy .inline button.plain'); assert.equal(await run('view.settings.apps.workbuddy.balanceAt'), 0);
  await click('#app-claude .field:last-child input[type=checkbox]');
  assert.equal(await run('view.claudeLine'), false);
  assert.equal(await run('view.settings.apps.claude.usage'), true);
  await click('#app-claude .field:nth-last-child(2) input[type=checkbox]');
  assert.equal(await run('view.settings.apps.claude.usage'), false);
  await click('#app-claude .field:last-child input[type=checkbox]');
  assert.equal(await run('view.settings.apps.claude.usage'), true);
  assert.equal(await run('view.claudeLine'), false);
  await click('aside button', 2); await set('input[step="0.01"]', '25.25');
  assert.equal(await run('view.settings.creditAlertBelow'), 25.25); await shoot('alerts');
  await click('aside button', 3); await click('.revert button');
  assert.equal(await run('view.settings.apps.claude.usage'), false); await shoot('general');
  await click('aside button');
  await set('textarea', 'Temporary draft', 'input'); await click('.refresh');
  assert.equal(await run('document.querySelector("textarea").value'), 'Temporary draft');
  await click('.tab', 0);
  await click('.task .delay'); await click('#detail .row button', 0);
  assert.equal(await count('.task .deferred'), 1);
  await click('#toast button'); assert.equal(await count('.task .deferred'), 0);
  await click('.task:first-child .task-actions .button:last-child');
  assert.equal(await count('.task'), 2);
  await click('#toast button'); assert.equal(await count('.task'), 3);
  await click('.queue-head .segments button', 1); assert.equal(await count('.task'), 1);
  await click('.queue-head .segments button', 0);
  await click('.task:nth-child(2) .task-actions button'); assert.equal(await count('#detail[open] pre'), 1);
  await click('#detail .row button'); assert.equal(await count('.task'), 3);
  await set('.pause select','60'); assert.equal(await count('.notice'),1);
  await click('#topActions .primary'); assert.equal(await count('.notice'),0);
  await click('.task .task-info'); await click('#detail .row button:last-child');
  await set('.search input','missing title','input'); assert.equal(await count('.log li'),0);
  await click('.toolbar .plain'); assert.equal(await count('.log li'),8);
  await set('.toolbar select','codex'); assert.equal(await count('.log li'),4);
  await set('.toolbar select:nth-of-type(2)','cost'); assert.equal(await count('.log li'),1);
  await click('.toolbar .plain'); await shoot('history');
  win.setSize(720,560); await wait(200);
  await shoot('narrow-log'); await click('.tab',2); await shoot('narrow-settings');
  await click('aside button',1); await shoot('narrow-apps');
  await click('aside button',2); await shoot('narrow-alerts');
  await click('.tab'); await shoot('narrow');
  await run(`(() => {
    const sample = structuredClone(view);
    sample.settings.apps.claude.usage = true;
    sample.apps[1].quota = { source: 'activity', windows: [], at: Date.now(), stats: { dayRequests: 81, weekRequests: 568 } };
    render(sample);
  })()`);
  await shoot('narrow-activity');
  await run("window.relay.view().then(s => render(s))");
  await run("document.querySelector('#page').scrollTop=500"); await shoot('narrow-queue');
  await click('.task .primary'); assert.equal(await count('.task'),3);
  assert.equal(await count('.task .copiedLabel'), 1);
  assert.equal(await run("document.querySelector('.copiedLabel').closest('li').innerText.includes('assistSent')"), false);
  await shoot('awaiting-paste');
  await run("document.querySelector('.copiedLabel').closest('li').querySelector('.primary').click()");
  await wait(200); assert.equal(await count('.task'),2);
  await click('.queue-head .segments button',2); assert.equal(await count('.task'),1);
  assert.deepEqual(errors, []);
  console.log('UI passed'); app.exit();
}).catch((error) => { console.error(error,errors); app.exit(1); });
