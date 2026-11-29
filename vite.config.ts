import { defineConfig, Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface BridgePayload {
  id: string;
  mode: 'building' | 'mesh';
  name: string;
  url: string;
  timestamp: number;
  sizeBytes: number;
}

/**
 * Archviz Studio Pro — Live Blender Bridge Middleware
 * Receives .GLB buildings or selected meshes pushed directly from the Blender Add-on
 * and streams instant Server-Sent Events (SSE) to the live 3D studio viewport!
 */
function archvizBlenderBridgePlugin(): Plugin {
  const sseClients = new Set<ServerResponse>();
  let latestEvent: BridgePayload | null = null;

  return {
    name: 'archviz-blender-bridge',
    configureServer(server) {
      const importDir = path.resolve(process.cwd(), 'public/assets/blender_imports');
      fs.mkdirSync(importDir, { recursive: true });

      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/blender-bridge')) {
          return next();
        }

        // Allow requests from Blender Python urllib & localhost tools
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        const parsed = new URL(rawUrl, 'http://localhost:5182');

        if (parsed.pathname === '/api/blender-bridge/ping') {
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              ok: true,
              app: 'Archviz Studio Pro',
              clients: sseClients.size,
              latest: latestEvent,
            })
          );
          return;
        }

        if (parsed.pathname === '/api/blender-bridge/events') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(`data: ${JSON.stringify({ type: 'connected', app: 'Archviz Studio Pro' })}\n\n`);
          sseClients.add(res);
          const keepAlive = setInterval(() => {
            res.write(': ping\n\n');
          }, 15000);
          req.on('close', () => {
            clearInterval(keepAlive);
            sseClients.delete(res);
          });
          return;
        }

        if (parsed.pathname === '/api/blender-bridge/upload' && req.method === 'POST') {
          const modeParam = parsed.searchParams.get('mode') === 'mesh' ? 'mesh' : 'building';
          const rawName = (parsed.searchParams.get('name') || 'BlenderAsset').replace(/[^a-zA-Z0-9_-]/g, '_');
          const chunks: Buffer[] = [];
          req.on('data', (chunk: Buffer) => chunks.push(chunk));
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

            const payload: BridgePayload = {
              id,
              mode: modeParam,
              name: rawName.replace(/_/g, ' '),
              url: `/assets/blender_imports/${fileName}`,
              timestamp: Date.now(),
              sizeBytes: body.length,
            };
            latestEvent = payload;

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

        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [archvizBlenderBridgePlugin()],
  server: {
    port: 5182,
    open: false,
    watch: {
      ignored: ['**/reference/**', '**/public/assets/**', '**/models_add_rm/**', '**/desktop/**'],
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
  },
});
