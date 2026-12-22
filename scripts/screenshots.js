'use strict';
// Captures the demo window for the README: npx electron scripts/screenshots.js [outDir]
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow } = require('electron');

const out = path.resolve(process.argv.find((a) => a.startsWith('--out='))?.slice(6) || path.join(__dirname, '..', 'docs'));
const suffix = process.argv.find((a) => a.startsWith('--suffix='))?.slice(9) || '';
process.argv.push('--demo', '--capture');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
require('../src/main.js');

app.whenReady().then(async () => {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(1300);
  const [window] = BrowserWindow.getAllWindows();
  window.webContents.on('console-message', (event) => console.log('console:', event.message));
  fs.mkdirSync(out, { recursive: true });
  const shoot = async (name) => { await wait(500); fs.writeFileSync(path.join(out, `${name}${suffix}.png`), (await window.webContents.capturePage()).toPNG()); };
  if (process.argv.includes('--plan')) {
    // A single demo-only capture. Live usage checks write to dist instead.
    await window.webContents.executeJavaScript("document.querySelectorAll('.lane-quota')[1].click()");
    await wait(650);
    const rect = await window.webContents.executeJavaScript(`(() => {
      const box = document.querySelector('#detail[open] .plan-panel')?.closest('dialog')?.getBoundingClientRect();
      if (!box) throw Error('Claude plan dialog unavailable');
      return { x: Math.floor(box.left) - 12, y: Math.floor(box.top) - 12, width: Math.ceil(box.width) + 24, height: Math.ceil(box.height) + 24 };
    })()`);
    const image = await window.webContents.capturePage(rect);
    fs.writeFileSync(path.join(out, `claude-plan${suffix}.png`), image.toPNG());
    return app.exit(0);
  }
  await shoot('track');
  for (const [index, name] of [[1, 'history'], [2, 'settings']]) {
    await window.webContents.executeJavaScript(`document.querySelectorAll('.tab')[${index}].click()`);
    await shoot(name);
  }
  if (process.argv.includes('--narrow')) { window.setSize(720, 560); await window.webContents.executeJavaScript("document.querySelectorAll('.tab')[0].click()"); await shoot('narrow'); }
  app.exit();
}).catch((error) => { console.error(error.message); app.exit(1); });
