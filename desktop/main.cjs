const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// ==================== HIGH-FIDELITY DEDICATED GPU FLAGS ====================
// Force discrete NVIDIA/AMD GPU, native Direct3D11 hardware ANGLE, WebGL2 & 4GB V8 heap
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('use-angle', 'd3d11');
app.commandLine.appendSwitch('enable-webgl2-compute-context');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.env': 'application/octet-stream',
  '.exr': 'application/octet-stream',
  '.obj': 'text/plain; charset=utf-8',
  '.mtl': 'text/plain; charset=utf-8',
  '.py': 'text/x-python; charset=utf-8',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

let mainWindow = null;
let localServer = null;
let activePort = 5182;
let latestBlenderEvent = null;
const sseClients = new Set();

function resolveDistDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'app_dist');
  }
  return path.resolve(__dirname, '../dist');
}

function resolveBlenderImportDir() {
  const dir = path.join(app.getPath('userData'), 'blender_imports');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Starts the built-in high-speed local NVMe asset server + Production Blender Live Bridge.
 * Serves dist/ directly from local disk and accepts live .GLB pushes from the Blender add-on!
 */
function startLocalStudioServer() {
  const distDir = resolveDistDir();
  const importDir = resolveBlenderImportDir();

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = req.url || '/';
      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = decodeURIComponent(parsed.pathname);

      // 1. Live Blender Bridge API endpoints
      if (pathname.startsWith('/api/blender-bridge')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (pathname === '/api/blender-bridge/ping') {
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              ok: true,
              app: 'Archviz Studio Pro (Desktop)',
              port: activePort,
              clients: sseClients.size,
              latest: latestBlenderEvent,
            })
          );
          return;
        }

        if (pathname === '/api/blender-bridge/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(`data: ${JSON.stringify({ type: 'connected', app: 'Archviz Studio Pro Desktop' })}\n\n`);
          sseClients.add(res);
          const keepAlive = setInterval(() => {
            try {
              res.write(': ping\n\n');
            } catch {
              clearInterval(keepAlive);
              sseClients.delete(res);
            }
          }, 15000);
          req.on('close', () => {
            clearInterval(keepAlive);
            sseClients.delete(res);
          });
          return;
        }

        if (pathname === '/api/blender-bridge/upload' && req.method === 'POST') {
          const modeParam = parsed.searchParams.get('mode') === 'mesh' ? 'mesh' : 'building';
          const rawName = (parsed.searchParams.get('name') || 'BlenderAsset').replace(/[^a-zA-Z0-9_-]/g, '_');
          const chunks = [];
          req.on('data', (chunk) => chunks.push(chunk));
          req.on('end', () => {
            const body = Buffer.concat(chunks);
            if (body.length < 16) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'Empty GLB payload' }));
              return;
            }
            const id = `${Date.now()}_${rawName}`;
            const fileName = `${id}.glb`;
            const outPath = path.join(importDir, fileName);
            fs.writeFileSync(outPath, body);

            const payload = {
              id,
              mode: modeParam,
              name: rawName.replace(/_/g, ' '),
              url: `/assets/blender_imports/${fileName}`,
              timestamp: Date.now(),
              sizeBytes: body.length,
            };
            latestBlenderEvent = payload;

            const sseFrame = `data: ${JSON.stringify({ type: 'import', ...payload })}\n\n`;
            for (const client of sseClients) {
              try {
                client.write(sseFrame);
              } catch {
                sseClients.delete(client);
              }
            }

            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, ...payload }));
          });
          return;
        }
      }

      // 2. Serve Blender-imported .GLB files from writable userData/blender_imports
      if (pathname.startsWith('/assets/blender_imports/')) {
        const safeName = path.basename(pathname);
        const filePath = path.join(importDir, safeName);
        if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          res.writeHead(200, {
            'Content-Type': 'model/gltf-binary',
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*',
          });
          fs.createReadStream(filePath).pipe(res);
          return;
        }
      }

      // 3. Static high-speed local dist/ file serving
      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.normalize(path.join(distDir, relPath));
      if (!fullPath.startsWith(distDir)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }

      let targetFile = fullPath;
      if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
        targetFile = path.join(distDir, 'index.html');
      }

      if (!fs.existsSync(targetFile)) {
        res.statusCode = 404;
        res.end('Build dist/ not found. Run npm run build first.');
        return;
      }

      const ext = path.extname(targetFile).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const stat = fs.statSync(targetFile);
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      });
      fs.createReadStream(targetFile).pipe(res);
    });

    // Prefer port 5182 so the Blender Live Bridge add-on connects automatically!
    const tryListen = (port) => {
      server.once('error', (err) => {
        if (err && err.code === 'EADDRINUSE' && port === 5182) {
          tryListen(0);
        } else {
          reject(err);
        }
      });
      server.listen(port, '127.0.0.1', () => {
        const addr = server.address();
        activePort = typeof addr === 'object' && addr ? addr.port : port;
        localServer = server;
        resolve(activePort);
      });
    };

    tryListen(5182);
  });
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Reload Studio',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.reload(),
        },
        {
          label: 'Open Blender Imports Folder',
          click: () => shell.openPath(resolveBlenderImportDir()),
        },
        { type: 'separator' },
        {
          label: 'Quit Archviz Studio Pro',
          accelerator: 'Alt+F4',
          click: () => app.quit(),
        },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Fullscreen',
          accelerator: 'F11',
          click: () => {
            if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
          },
        },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        {
          label: 'Toggle Developer Tools',
          accelerator: 'F12',
          click: () => mainWindow?.webContents.toggleDevTools(),
        },
      ],
    },
    {
      label: 'Studio & GPU',
      submenu: [
        {
          label: 'Show Hardware GPU & Blender Bridge Info',
          click: async () => {
            const gpu = await app.getGPUInfo('basic');
            const gpus = Array.isArray(gpu?.gpuDevice)
              ? gpu.gpuDevice.map((d) => `Vendor 0x${(d.vendorId || 0).toString(16)} / Device 0x${(d.deviceId || 0).toString(16)}`).join('\n')
              : 'Hardware Accelerated';
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Archviz Studio Pro — Desktop GPU & Bridge',
              message: 'Archviz Studio Pro Standalone Desktop Engine',
              detail: [
                `Local Studio URL: http://127.0.0.1:${activePort}`,
                `Blender Live Bridge: http://127.0.0.1:${activePort}/api/blender-bridge/ping`,
                `Graphics Acceleration: Direct3D11 (High-Performance Discrete GPU)`,
                `Detected GPU Devices:\n${gpus}`,
                `Blender Imports Folder:\n${resolveBlenderImportDir()}`,
              ].join('\n\n'),
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  const port = await startLocalStudioServer();

  const iconPath = path.join(__dirname, 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1640,
    height: 980,
    minWidth: 1180,
    minHeight: 720,
    title: 'Archviz Studio Pro — Standalone Desktop Edition',
    backgroundColor: '#0b1019',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      webgl: true,
    },
  });

  buildAppMenu();

  mainWindow.once('ready-to-show', () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}/`);
}

ipcMain.handle('archviz:get-gpu-info', async () => {
  try {
    const info = await app.getGPUInfo('basic');
    return { ok: true, bridgeUrl: `http://127.0.0.1:${activePort}`, gpu: info };
  } catch {
    return { ok: true, bridgeUrl: `http://127.0.0.1:${activePort}` };
  }
});

ipcMain.handle('archviz:get-bridge-info', () => ({
  port: activePort,
  url: `http://127.0.0.1:${activePort}`,
  importsDir: resolveBlenderImportDir(),
}));

ipcMain.handle('archviz:open-imports-folder', () => {
  shell.openPath(resolveBlenderImportDir());
  return true;
});

// Single-instance lock so double-clicking the desktop icon focuses the running studio
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createMainWindow().catch((err) => {
      console.error('[Archviz Desktop] Startup error:', err);
      dialog.showErrorBox('Archviz Studio Pro Startup Error', String(err?.message || err));
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // ignore
      }
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
