const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('happyPonyDesktop', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (serverUrl) => ipcRenderer.invoke('settings:save', serverUrl),
  closeSettings: () => ipcRenderer.invoke('settings:close'),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  retry: () => ipcRenderer.invoke('app:retry'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  version: () => ipcRenderer.invoke('app:version'),
  // 本地战绩读取（只读注册表，只返回本人行）
  readLocalResults: (limit) => ipcRenderer.invoke('tourney:read', limit),
  localReaderAvailable: () => ipcRenderer.invoke('tourney:available')
});
