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
  await shoot('track');
  for (const [index, name] of [[1, 'history'], [2, 'settings']]) {
    await window.webContents.executeJavaScript(`document.querySelectorAll('.tab')[${index}].click()`);
    await shoot(name);
  }
  if (process.argv.includes('--narrow')) { window.setSize(720, 560); await window.webContents.executeJavaScript("document.querySelectorAll('.tab')[0].click()"); await shoot('narrow'); }
  app.exit();
});
