const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('archvizDesktop', {
  isDesktop: true,
  platform: process.platform,
  reportBootProgress: (pct, status) => ipcRenderer.send('archviz:boot-progress', { pct, status }),
  notifyStudioReady: () => ipcRenderer.send('archviz:studio-ready'),
  getGpuInfo: () => ipcRenderer.invoke('archviz:get-gpu-info'),
  getBridgeInfo: () => ipcRenderer.invoke('archviz:get-bridge-info'),
  openImportsFolder: () => ipcRenderer.invoke('archviz:open-imports-folder'),
  openCustomModelsFolder: () => ipcRenderer.invoke('archviz:open-custom-models-folder'),
  listCustomModels: () => ipcRenderer.invoke('archviz:list-custom-models'),
  saveProjectFile: (opts) => ipcRenderer.invoke('archviz:save-project', opts),
  openProjectFile: () => ipcRenderer.invoke('archviz:open-project'),
  saveBinaryFile: (opts) => ipcRenderer.invoke('archviz:save-binary-file', opts),
  revealInExplorer: (filePath) => ipcRenderer.invoke('archviz:reveal-file', filePath),
  onMenuAction: (cb) => {
    ipcRenderer.removeAllListeners('archviz:menu-action');
    ipcRenderer.on('archviz:menu-action', (_ev, action) => cb(action));
  },
});
