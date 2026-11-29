const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splashBridge', {
  onProgress: (cb) => {
    ipcRenderer.removeAllListeners('archviz:splash-progress');
    ipcRenderer.on('archviz:splash-progress', (_ev, data) => cb(data));
  },
});
