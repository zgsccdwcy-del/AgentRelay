'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('relay', {
  refreshClaude: call('refreshClaude'), claudeLine: call('claudeLine'), health: call('health'), verifyAssist: call('verifyAssist'),
  view: call('view'), check: call('check'), pause: call('pause'), resume: call('resume'), open: call('open'),
  ignore: call('ignore'), defer: call('defer'), permission: call('permission'), settings: call('settings'), export: call('export'),
  onClaude: (listener) => { ipcRenderer.on('show-claude', () => listener()); },
  onView: (listener) => { ipcRenderer.on('view', (_event, view) => listener(view)); },
});
