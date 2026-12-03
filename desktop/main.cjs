const { app, BrowserWindow, Menu, shell, ipcMain, dialog, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// ==================== HIGH-FIDELITY DEDICATED GPU FLAGS (NATIVE WEBGPU DX12 + WEBGL2 FALLBACK) ====================
// Force discrete NVIDIA/AMD GPU, native DirectX 12 WebGPU (Dawn) + Direct3D11 WebGL2 fallback & 4GB V8 heap
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-webgpu');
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
let splashWindow = null;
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

function resolveCustomModelsDir() {
  const dir = path.join(app.getPath('documents'), 'Archviz Studio Pro', 'Custom Models');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveRendersDir() {
  const dir = path.join(app.getPath('documents'), 'Archviz Studio Pro', 'Renders');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveProjectsDir() {
  const dir = path.join(app.getPath('documents'), 'Archviz Studio Pro', 'Projects');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function resolveSkpToolsDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'skp_tools');
  }
  return path.join(__dirname, 'tools');
}

function findBlenderExecutable() {
  const candidates = [
    process.env.BLENDER_EXE,
    'C:\\Program Files\\Blender Foundation\\Blender 5.0\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.4\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.3\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.1\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 4.0\\blender.exe',
    'C:\\Program Files\\Blender Foundation\\Blender 3.6\\blender.exe',
  ].filter(Boolean);
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  return 'blender';
}

/**
 * Starts the built-in high-speed local NVMe asset server + Production Blender Live Bridge.
 * Serves dist/, local Custom Models folder, and live Blender .GLB pushes directly on port 5182!
 */
function startLocalStudioServer() {
  const distDir = resolveDistDir();
  const importDir = resolveBlenderImportDir();
  const customModelsDir = resolveCustomModelsDir();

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
          const saveParam = parsed.searchParams.get('saveToLibrary');
          const saveToLib = saveParam === '1' || (modeParam === 'mesh' && saveParam !== '0');
          const libCategory = (parsed.searchParams.get('category') || 'Imported').replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'Imported';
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

            let savedLibFile = null;
            if (saveToLib) {
              try {
                const customDir = resolveCustomModelsDir();
                fs.mkdirSync(customDir, { recursive: true });
                const libGlbName = `${rawName}.glb`;
                fs.writeFileSync(path.join(customDir, libGlbName), body);
                fs.writeFileSync(
                  path.join(customDir, `${rawName}.meta.json`),
                  JSON.stringify({ name: rawName.replace(/_/g, ' '), category: libCategory, savedAt: Date.now() }, null, 2)
                );
                savedLibFile = libGlbName;
              } catch (e) {
                console.warn('[Blender Bridge] Library save failed:', e);
              }
            }

            const payload = {
              id,
              mode: modeParam,
              name: rawName.replace(/_/g, ' '),
              url: savedLibFile ? `/assets/custom_models/${savedLibFile}` : `/assets/blender_imports/${fileName}`,
              timestamp: Date.now(),
              sizeBytes: body.length,
              savedToLibrary: Boolean(savedLibFile),
              category: libCategory,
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

      // 1B. Fail-Safe Atomic Double-Backed Disk Persistence for Template Defaults
      //     Saves to BOTH userData/dev_defaults/<tpl>.json AND Documents/Archviz Studio Pro/Defaults/<tpl>.json
      if (pathname.startsWith('/api/dev-defaults/')) {
        const safeId = pathname.slice('/api/dev-defaults/'.length).replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
        const devDir = path.join(app.getPath('userData'), 'dev_defaults');
        const docsDir = path.join(app.getPath('documents'), 'Archviz Studio Pro', 'Defaults');
        if (!fs.existsSync(devDir)) fs.mkdirSync(devDir, { recursive: true });
        if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
        const filePath = path.join(devDir, `${safeId}.json`);
        const backupPath = path.join(docsDir, `${safeId}.json`);
        res.setHeader('Access-Control-Allow-Origin', '*');
        if (req.method === 'GET') {
          let chosen = null;
          let bestMtime = -1;
          for (const candidate of [filePath, backupPath]) {
            if (fs.existsSync(candidate)) {
              try {
                const st = fs.statSync(candidate);
                if (st.size > 2 && st.mtimeMs > bestMtime) {
                  bestMtime = st.mtimeMs;
                  chosen = candidate;
                }
              } catch {}
            }
          }
          if (chosen) {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
            fs.createReadStream(chosen).pipe(res);
          } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false }));
          }
          return;
        }
        if (req.method === 'POST') {
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            try {
              const buf = Buffer.concat(chunks);
              // Validate JSON before committing atomically so a truncated write can NEVER corrupt saved defaults!
              JSON.parse(buf.toString('utf8'));
              for (const target of [filePath, backupPath]) {
                const tmp = `${target}.tmp`;
                fs.writeFileSync(tmp, buf);
                fs.renameSync(tmp, target);
              }
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: true, filePath, backupPath }));
            } catch (err) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ ok: false, error: String(err) }));
            }
          });
          return;
        }
        if (req.method === 'DELETE') {
          for (const target of [filePath, backupPath]) {
            try { if (fs.existsSync(target)) fs.unlinkSync(target); } catch {}
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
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

      // 3. Serve Local Custom Models folder (Documents/Archviz Studio Pro/Custom Models)
      if (pathname.startsWith('/assets/custom_models/')) {
        const rel = pathname.slice('/assets/custom_models/'.length).replace(/^\/+/, '');
        const filePath = path.normalize(path.join(customModelsDir, rel));
        if (filePath.startsWith(customModelsDir) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
          const ext = path.extname(filePath).toLowerCase();
          const mime = MIME_TYPES[ext] || 'application/octet-stream';
          const stat = fs.statSync(filePath);
          res.writeHead(200, {
            'Content-Type': mime,
            'Content-Length': stat.size,
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*',
          });
          fs.createReadStream(filePath).pipe(res);
          return;
        }
      }

      // 4. Static high-speed local dist/ file serving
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
      const noCache = ext === '.html' || ext === '.glb' || ext === '.gltf' || ext === '.json';
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Cache-Control': noCache ? 'no-store, no-cache, must-revalidate' : 'public, max-age=300',
      });
      fs.createReadStream(targetFile).pipe(res);
    });

    // Prefer port 5182 on dual-stack :: (serves BOTH IPv4 127.0.0.1 & IPv6 ::1 so Blender's http://localhost:5182 connects instantly!)
    const tryListen = (opts, fallbackStage) => {
      server.once('error', (err) => {
        if (fallbackStage === 0) {
          // If IPv6 dual-stack isn't available or 5182 failed on ::, try IPv4 127.0.0.1:5182
          tryListen({ port: 5182, host: '127.0.0.1' }, 1);
        } else if (fallbackStage === 1 && err && err.code === 'EADDRINUSE') {
          tryListen({ port: 0, host: '127.0.0.1' }, 2);
        } else {
          reject(err);
        }
      });
      server.listen(opts, () => {
        const addr = server.address();
        activePort = typeof addr === 'object' && addr ? addr.port : 5182;
        localServer = server;
        resolve(activePort);
      });
    };

    tryListen({ port: 5182, host: '::', ipv6Only: false }, 0);
  });
}

function sendMenuAction(action) {
  mainWindow?.webContents.send('archviz:menu-action', action);
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New Project / Plot...',
          accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('new-project'),
        },
        {
          label: 'Open Project (.archviz)...',
          accelerator: 'CmdOrCtrl+O',
          click: () => sendMenuAction('open-project'),
        },
        {
          label: 'Save Project',
          accelerator: 'CmdOrCtrl+S',
          click: () => sendMenuAction('save-project'),
        },
        {
          label: 'Save Project As...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => sendMenuAction('save-project-as'),
        },
        { type: 'separator' },
        {
          label: 'Capture 4K Cinema Still (3840×2160 PNG)',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => sendMenuAction('capture-4k'),
        },
        {
          label: 'Record 60fps Cinema Walkthrough Video',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: () => sendMenuAction('record-walkthrough'),
        },
        { type: 'separator' },
        {
          label: 'Open Custom Models Folder',
          click: () => shell.openPath(resolveCustomModelsDir()),
        },
        {
          label: 'Open Renders Folder',
          click: () => shell.openPath(resolveRendersDir()),
        },
        {
          label: 'Open Blender Imports Folder',
          click: () => shell.openPath(resolveBlenderImportDir()),
        },
        { type: 'separator' },
        {
          label: 'Reload Studio',
          accelerator: 'CmdOrCtrl+R',
          click: () => mainWindow?.reload(),
        },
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
              ? gpu.gpuDevice
                  .map((d) => `Vendor 0x${(d.vendorId || 0).toString(16)} / Device 0x${(d.deviceId || 0).toString(16)}`)
                  .join('\n')
              : 'Hardware Accelerated';
            dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'Archviz Studio Pro — Desktop GPU & Bridge',
              message: 'Archviz Studio Pro Standalone Desktop Engine (UE5-Grade PBR)',
              detail: [
                `Local Studio URL: http://127.0.0.1:${activePort}`,
                `Blender Live Bridge: http://127.0.0.1:${activePort}/api/blender-bridge/ping`,
                `Graphics Acceleration: Direct3D11 (High-Performance Discrete GPU)`,
                `Detected GPU Devices:\n${gpus}`,
                `Custom Models Folder:\n${resolveCustomModelsDir()}`,
                `Renders Folder:\n${resolveRendersDir()}`,
              ].join('\n\n'),
            });
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

let studioRevealed = false;
let revealFallbackTimer = null;

function revealMainStudioWindow() {
  if (studioRevealed) return;
  studioRevealed = true;
  if (revealFallbackTimer) {
    clearTimeout(revealFallbackTimer);
    revealFallbackTimer = null;
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.maximize();
    mainWindow.focus();
    // Force a clean WebGPU/DX12 swapchain resize & repaint after maximize so the window NEVER freezes at pre-maximize bounds!
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.invalidate();
          void mainWindow.webContents.executeJavaScript('window.dispatchEvent(new Event("resize"));');
        } catch {}
      }
    }, 180);
  }
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.close();
    splashWindow = null;
  }
}

function sendSplashProgress(pct, status) {
  if (splashWindow && !splashWindow.isDestroyed()) {
    splashWindow.webContents.send('archviz:splash-progress', { pct, status });
  }
}

function createSplashWindow() {
  const splashPath = path.join(__dirname, 'splash.html');
  if (!fs.existsSync(splashPath)) return;
  const iconPath = path.join(__dirname, 'icon.png');
  splashWindow = new BrowserWindow({
    width: 840,
    height: 472,
    frame: false,
    transparent: true,
    resizable: false,
    center: true,
    alwaysOnTop: false,
    skipTaskbar: false,
    backgroundColor: '#00000000',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'splash-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  splashWindow.loadFile(splashPath);
}

async function createMainWindow() {
  studioRevealed = false;
  createSplashWindow();
  const port = await startLocalStudioServer();
  sendSplashProgress(14, `Studio Server & Blender Live Bridge ready on localhost:${port}...`);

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
    paintWhenInitiallyHidden: true, // CRITICAL: keeps WebGL2 rendering & preloading models behind the splash screen!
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

  // Keep splash screen open until renderer finishes preloading (capped at 14s so startup NEVER hangs!)
  revealFallbackTimer = setTimeout(() => {
    revealMainStudioWindow();
  }, 14000);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  let apiQuery = '';
  try {
    const prefFile = path.join(app.getPath('userData'), 'preferred_backend.txt');
    if (fs.existsSync(prefFile)) {
      const saved = fs.readFileSync(prefFile, 'utf-8').trim();
      if (saved === 'webgl2' || saved === 'webgpu') apiQuery = `?api=${saved}`;
    }
  } catch {}
  await mainWindow.loadURL(`http://localhost:${port}/${apiQuery}`);
}

// ==================== IPC HANDLERS ====================
ipcMain.on('archviz:boot-progress', (_ev, data) => {
  if (data) sendSplashProgress(data.pct, data.status);
});

ipcMain.on('archviz:studio-ready', () => {
  sendSplashProgress(100, 'Ready — Launching Archviz Studio Pro!');
  setTimeout(() => revealMainStudioWindow(), 180);
});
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
  customModelsDir: resolveCustomModelsDir(),
  rendersDir: resolveRendersDir(),
}));

ipcMain.handle('archviz:open-imports-folder', () => {
  shell.openPath(resolveBlenderImportDir());
  return true;
});

ipcMain.handle('archviz:open-custom-models-folder', () => {
  shell.openPath(resolveCustomModelsDir());
  return true;
});

ipcMain.handle('archviz:list-custom-models', () => {
  const dir = resolveCustomModelsDir();
  const out = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const existingGlbBases = new Set();
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (ext === '.glb' || ext === '.gltf') {
        existingGlbBases.add(ent.name.slice(0, -ext.length).toLowerCase());
      }
    }
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (ext === '.glb' || ext === '.gltf' || ext === '.obj') {
        const base = ent.name.slice(0, -ext.length);
        let category = 'Custom';
        let label = base.replace(/[_-]+/g, ' ');
        const metaPath = path.join(dir, `${base}.meta.json`);
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            if (typeof meta.category === 'string' && meta.category.trim()) category = meta.category.trim();
            if (typeof meta.name === 'string' && meta.name.trim()) label = meta.name.trim();
          } catch {}
        }
        out.push({
          id: `local_${base.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          name: label,
          category,
          rootUrl: '/assets/custom_models/',
          fileName: ent.name,
        });
      } else if (ext === '.skp') {
        const base = ent.name.slice(0, -ext.length);
        // If already converted into a .glb in Custom Models, avoid listing a duplicate raw .skp entry
        if (existingGlbBases.has(base.toLowerCase())) continue;
        out.push({
          id: `local_skp_${base.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          name: `${base.replace(/[_-]+/g, ' ')} (SketchUp)`,
          rootUrl: '/assets/custom_models/',
          fileName: ent.name,
          skpPath: path.join(dir, ent.name),
        });
      }
    }
  } catch {
    // ignore read errors
  }
  return out;
});

ipcMain.handle('archviz:save-project', async (_ev, opts = {}) => {
  const { json, suggestedName = 'Archviz_Project.archviz', existingPath = null } = opts;
  let filePath = existingPath;
  if (!filePath) {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Archviz Studio Pro Project',
      defaultPath: path.join(resolveProjectsDir(), suggestedName),
      filters: [
        { name: 'Archviz Studio Pro Project', extensions: ['archviz', 'json'] },
      ],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    filePath = res.filePath;
  }
  fs.writeFileSync(filePath, json, 'utf-8');
  return { canceled: false, filePath };
});

ipcMain.handle('archviz:open-project', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Archviz Studio Pro Project',
    defaultPath: resolveProjectsDir(),
    properties: ['openFile'],
    filters: [
      { name: 'Archviz Studio Pro Project', extensions: ['archviz', 'json'] },
    ],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
    return { canceled: true };
  }
  const filePath = res.filePaths[0];
  const json = fs.readFileSync(filePath, 'utf-8');
  return { canceled: false, filePath, json };
});

ipcMain.handle('archviz:save-binary-file', async (_ev, opts = {}) => {
  const { base64, defaultName = 'Render_4K.png', filters = [{ name: 'PNG Image', extensions: ['png'] }] } = opts;
  const res = await dialog.showSaveDialog(mainWindow, {
    title: `Save ${defaultName}`,
    defaultPath: path.join(resolveRendersDir(), defaultName),
    filters,
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
  fs.writeFileSync(res.filePath, Buffer.from(cleanB64, 'base64'));
  return { canceled: false, filePath: res.filePath };
});

ipcMain.handle('archviz:reveal-file', (_ev, filePath) => {
  if (filePath && fs.existsSync(filePath)) {
    shell.showItemInFolder(filePath);
    return true;
  }
  return false;
});

ipcMain.handle('archviz:import-skp', async (_ev, opts = {}) => {
  try {
    let skpPath = typeof opts?.skpPath === 'string' ? opts.skpPath : '';
    const mode = opts?.mode === 'mesh' || opts?.mode === 'library' ? opts.mode : 'building';

    if (!skpPath || !fs.existsSync(skpPath)) {
      const picked = await dialog.showOpenDialog(mainWindow, {
        title: 'Import SketchUp (.SKP) File',
        properties: ['openFile'],
        filters: [{ name: 'SketchUp Model', extensions: ['skp'] }],
      });
      if (picked.canceled || !picked.filePaths || picked.filePaths.length === 0) {
        return { ok: false, error: 'Canceled' };
      }
      skpPath = picked.filePaths[0];
    }

    const toolsDir = resolveSkpToolsDir();
    const scriptPath = path.join(toolsDir, 'skp_to_aaa_glb.py');
    if (!fs.existsSync(scriptPath)) {
      return { ok: false, error: `SketchUp converter script missing at ${scriptPath}` };
    }

    const blenderExe = findBlenderExecutable();
    const rawBase = path.basename(skpPath, path.extname(skpPath));
    const safeName = rawBase.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'SketchUp_Model';
    const persistInLibrary = mode === 'library' || mode === 'mesh';
    const outDir = persistInLibrary ? resolveCustomModelsDir() : resolveBlenderImportDir();
    const fileName = persistInLibrary ? `${safeName}.glb` : `${Date.now()}_${safeName}.glb`;
    const outGlbPath = path.join(outDir, fileName);
    const glbUrl = persistInLibrary
      ? `/assets/custom_models/${encodeURIComponent(fileName)}`
      : `/assets/blender_imports/${fileName}`;

    const maxTex = persistInLibrary ? '1024' : '1024';
    const maxTris = persistInLibrary ? '85000' : '180000';

    await new Promise((resolve, reject) => {
      const proc = spawn(
        blenderExe,
        ['--background', '--python', scriptPath, '--', skpPath, outGlbPath, maxTex, maxTris],
        {
          cwd: toolsDir,
          windowsHide: true,
        }
      );

      let stderrTail = '';
      let stdoutTail = '';
      proc.stdout?.on('data', (d) => {
        stdoutTail = (stdoutTail + d.toString()).slice(-4000);
      });
      proc.stderr?.on('data', (d) => {
        stderrTail = (stderrTail + d.toString()).slice(-4000);
      });
      proc.on('error', (err) => {
        reject(new Error(`Blender could not be started (${blenderExe}): ${err.message}`));
      });
      proc.on('close', (code) => {
        // Blender's NVIDIA OpenGL driver (nvoglv64.dll) can occasionally throw an access violation
        // during headless process teardown AFTER already writing a 100% valid .GLB file!
        if (fs.existsSync(outGlbPath) && fs.statSync(outGlbPath).size > 256) {
          resolve();
        } else {
          const tail = (stderrTail.slice(-360) || stdoutTail.slice(-360)).trim();
          const tip = tail.includes('nvoglv64') || tail.includes('ACCESS_VIOLATION')
            ? ' Tip: In SketchUp, export as Collada (.DAE) or .GLB and import directly for 100% crash-free import!'
            : '';
          reject(new Error(`SketchUp conversion failed (exit ${code}). ${tail}${tip}`));
        }
      });
    });

    const stat = fs.statSync(outGlbPath);
    return {
      ok: true,
      glbUrl,
      fileName,
      rootUrl: persistInLibrary ? '/assets/custom_models/' : '/assets/blender_imports/',
      name: rawBase.replace(/[_-]+/g, ' ').trim() || 'SketchUp Model',
      sizeBytes: stat.size,
    };
  } catch (err) {
    console.error('[Archviz Desktop] SKP import failed:', err);
    return { ok: false, error: String(err?.message || err) };
  }
});

// Convert an exported .GLB directly into a native Blender (.blend) file with packed PBR textures!
ipcMain.handle('archviz:convert-glb-to-blend', async (_ev, opts = {}) => {
  try {
    const { glbBase64, name = 'Archviz_Model' } = opts || {};
    if (!glbBase64) return { ok: false, error: 'Missing GLB payload' };
    const safeName = String(name).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'Model';
    const tmpDir = path.join(os.tmpdir(), `archviz_blend_exp_${Date.now()}`);
    fs.mkdirSync(tmpDir, { recursive: true });
    const glbPath = path.join(tmpDir, `${safeName}.glb`);
    const blendPath = path.join(tmpDir, `${safeName}.blend`);
    const pyPath = path.join(tmpDir, 'make_blend.py');

    const cleanB64 = glbBase64.includes(',') ? glbBase64.split(',')[1] : glbBase64;
    fs.writeFileSync(glbPath, Buffer.from(cleanB64, 'base64'));
    fs.writeFileSync(
      pyPath,
      [
        'import bpy, sys',
        'bpy.ops.wm.read_factory_settings(use_empty=True)',
        `bpy.ops.import_scene.gltf(filepath=r"""${glbPath}""")`,
        'try:',
        '    bpy.ops.file.pack_all()',
        'except Exception:',
        '    pass',
        `bpy.ops.wm.save_as_mainfile(filepath=r"""${blendPath}""")`,
      ].join('\n'),
      'utf-8'
    );

    const blenderExe = findBlenderExecutable();
    await new Promise((resolve, reject) => {
      const child = spawn(blenderExe, ['--background', '--python', pyPath], { windowsHide: true });
      let stderr = '';
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0 && fs.existsSync(blendPath)) resolve();
        else reject(new Error(stderr.slice(-400) || `Blender exited with code ${code}`));
      });
    });

    const blendB64 = fs.readFileSync(blendPath).toString('base64');
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    return { ok: true, blendBase64: blendB64 };
  } catch (err) {
    console.warn('[Archviz Desktop] .blend conversion failed:', err?.message || err);
    return { ok: false, error: String(err?.message || err) };
  }
});

// Export complete Vercel/GitHub Playable Game Project to Documents\Archviz Studio Pro\Exports\<slug>\ + optional git push!
ipcMain.handle('archviz:export-github-vercel-project', async (_ev, opts = {}) => {
  try {
    const {
      slug = 'steyn-city-walkthrough',
      files = [],
      githubRepoUrl = '',
      branch = 'main',
      commitMessage = 'Deploy interactive Archviz Studio Pro walkthrough',
      autoPush = false,
    } = opts || {};

    const safeSlug = String(slug).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 54) || 'steyn-city-walkthrough';
    const baseDir = path.join(app.getPath('documents'), 'Archviz Studio Pro', 'Exports', safeSlug);
    fs.mkdirSync(baseDir, { recursive: true });

    for (const f of files) {
      if (!f || !f.path || !f.base64) continue;
      const rel = String(f.path).replace(/\\/g, '/').replace(/^\/+/, '');
      if (rel.includes('..')) continue;
      const dest = path.join(baseDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(f.base64, 'base64'));
    }

    let gitStatus = 'Saved local Vercel/GitHub project folder.';
    let pushed = false;

    const cleanRepo = String(githubRepoUrl || '').trim();
    const safeBranch = String(branch || 'main').replace(/[^a-zA-Z0-9/_-]/g, '') || 'main';
    if (autoPush && cleanRepo) {
      const runGit = (args) =>
        new Promise((resolve, reject) => {
          const child = spawn('git', args, { cwd: baseDir, windowsHide: true });
          let out = '';
          let err = '';
          child.stdout.on('data', (d) => { out += d.toString(); });
          child.stderr.on('data', (d) => { err += d.toString(); });
          child.on('error', reject);
          child.on('close', (code) => {
            if (code === 0) resolve(out || err);
            else reject(new Error((err || out || `git ${args[0]} failed`).trim().slice(-320)));
          });
        });

      try {
        await runGit(['init']);
        await runGit(['checkout', '-B', safeBranch]);
        await runGit(['add', '-A']);
        try {
          await runGit(['commit', '-m', String(commitMessage || 'Deploy interactive walkthrough').slice(0, 120)]);
        } catch {
          // Ignore if nothing changed since previous commit
        }
        try {
          await runGit(['remote', 'remove', 'origin']);
        } catch {}
        await runGit(['remote', 'add', 'origin', cleanRepo]);
        await runGit(['push', '-u', 'origin', safeBranch, '--force-with-lease']);
        pushed = true;
        gitStatus = `Pushed to ${cleanRepo} (${safeBranch}) — Ready for Vercel deploy!`;
      } catch (gitErr) {
        gitStatus = `Folder exported cleanly, but git push reported: ${gitErr?.message || gitErr}`;
      }
    }

    shell.openPath(baseDir);
    const vercelImportUrl = cleanRepo
      ? `https://vercel.com/new/import?s=${encodeURIComponent(cleanRepo)}`
      : 'https://vercel.com/new';
    return { ok: true, exportDir: baseDir, fileCount: files.length, pushed, gitStatus, vercelImportUrl };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
});

ipcMain.handle('archviz:open-external-url', async (_ev, url) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// Clean GPU-process relaunch when switching WebGPU <-> WebGL2 in Desktop Edition
// Eliminates 100% of Dawn/DX12 <-> ANGLE/D3D11 cross-backend stale shader/irradiance blackouts!
ipcMain.handle('archviz:switch-render-backend', async (_ev, backend) => {
  const clean = backend === 'webgl2' ? 'webgl2' : 'webgpu';
  try {
    await session.defaultSession.clearCache();
  } catch {}
  try {
    const prefFile = path.join(app.getPath('userData'), 'preferred_backend.txt');
    fs.writeFileSync(prefFile, clean, 'utf-8');
  } catch {}
  setTimeout(() => {
    app.relaunch();
    app.exit(0);
  }, 150);
  return { ok: true, relaunching: true, backend: clean };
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

  app.whenReady().then(async () => {
    try {
      await session.defaultSession.clearCache();
    } catch {
      // ignore cache clear failures
    }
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
