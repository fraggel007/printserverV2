const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('printAPI', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (payload) => ipcRenderer.invoke('config:save', payload),
  saveProfile: (payload) => ipcRenderer.invoke('profile:save', payload),
  deleteProfile: (profileId) => ipcRenderer.invoke('profile:delete', profileId),
  setActiveProfile: (profileId) => ipcRenderer.invoke('profiles:setActive', profileId),
  createProfile: (payload) => ipcRenderer.invoke('profiles:create', payload),
  listPrinters: () => ipcRenderer.invoke('printers:list'),
  selectPdfTool: () => ipcRenderer.invoke('pdftool:select'),
  selectOutlook: () => ipcRenderer.invoke('outlook:select'),
  testMail: () => ipcRenderer.invoke('mail:test'),
  getActivity: () => ipcRenderer.invoke('activity:get'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on('status:update', listener);
    return () => ipcRenderer.removeListener('status:update', listener);
  },
  onActivity: (callback) => {
    const listener = (_event, entry) => callback(entry);
    ipcRenderer.on('activity:new', listener);
    return () => ipcRenderer.removeListener('activity:new', listener);
  },
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  }
});
