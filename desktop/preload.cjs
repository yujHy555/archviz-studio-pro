const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('archvizDesktop', {
  isDesktop: true,
  platform: process.platform,
  getGpuInfo: () => ipcRenderer.invoke('archviz:get-gpu-info'),
  getBridgeInfo: () => ipcRenderer.invoke('archviz:get-bridge-info'),
  openImportsFolder: () => ipcRenderer.invoke('archviz:open-imports-folder'),
});
