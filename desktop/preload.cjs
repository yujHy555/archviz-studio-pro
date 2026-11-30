const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  getPathForFile: (file) => (webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : file?.path || ''),
  importSketchupFile: (skpPath, mode = 'building') => ipcRenderer.invoke('archviz:import-skp', { skpPath, mode }),
  convertGlbToBlend: (glbBase64, name) => ipcRenderer.invoke('archviz:convert-glb-to-blend', { glbBase64, name }),
  exportGithubVercelProject: (opts) => ipcRenderer.invoke('archviz:export-github-vercel-project', opts),
  openExternalUrl: (url) => ipcRenderer.invoke('archviz:open-external-url', url),
  switchRenderBackend: (backend) => ipcRenderer.invoke('archviz:switch-render-backend', backend),
  saveProjectFile: (opts) => ipcRenderer.invoke('archviz:save-project', opts),
  openProjectFile: () => ipcRenderer.invoke('archviz:open-project'),
  saveBinaryFile: (opts) => ipcRenderer.invoke('archviz:save-binary-file', opts),
  revealInExplorer: (filePath) => ipcRenderer.invoke('archviz:reveal-file', filePath),
  onMenuAction: (cb) => {
    ipcRenderer.removeAllListeners('archviz:menu-action');
    ipcRenderer.on('archviz:menu-action', (_ev, action) => cb(action));
  },
});
