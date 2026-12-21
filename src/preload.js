'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);
contextBridge.exposeInMainWorld('relay', {
  view: call('view'), check: call('check'), pause: call('pause'), resume: call('resume'), open: call('open'),
  ignore: call('ignore'), defer: call('defer'), permission: call('permission'), settings: call('settings'), export: call('export'),
  onView: (listener) => { ipcRenderer.on('view', (_event, view) => listener(view)); },
});
