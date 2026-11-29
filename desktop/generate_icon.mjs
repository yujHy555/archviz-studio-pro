/**
 * Generates crisp 256x256 icon.png and Windows icon.ico (PNG-in-ICO format supported on all modern Windows)
 * for Archviz Studio Pro Desktop Edition using zero external dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const W = 256;
const H = 256;

// Create RGBA pixel buffer: dark slate studio tile with glowing cyan/gold architectural wireframe villa icon
const rgba = new Uint8Array(W * H * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const idx = (y * W + x) * 4;
  const alpha = a / 255;
  const inv = 1 - alpha;
  rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
}

function drawRoundedRect(r0, g0, b0, r1, g1, b1) {
  const rad = 46;
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const cr = r0 + (r1 - r0) * t;
    const cg = g0 + (g1 - g0) * t;
    const cb = b0 + (b1 - b0) * t;
    for (let x = 0; x < W; x++) {
      const dx = Math.max(rad - x, 0, x - (W - 1 - rad));
      const dy = Math.max(rad - y, 0, y - (H - 1 - rad));
      const dist = Math.hypot(dx, dy);
      if (dist <= rad + 0.5) {
        const edge = Math.max(0, Math.min(1, rad + 0.5 - dist));
        // Subtle radial glow from top-center
        const gx = (x - W * 0.5) / (W * 0.55);
        const gy = (y - H * 0.32) / (H * 0.55);
        const glow = Math.max(0, 1 - Math.hypot(gx, gy)) * 28;
        setPixel(
          x,
          y,
          Math.min(255, cr + glow * 0.35),
          Math.min(255, cg + glow * 0.85),
          Math.min(255, cb + glow * 1.15),
          Math.round(edge * 255)
        );
      }
    }
  }
}

function drawLine(x0, y0, x1, y1, thickness, r, g, b, a = 255) {
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - thickness - 2));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + thickness + 2));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - thickness - 2));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1) + thickness + 2));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / lenSq));
      const px = x0 + t * dx;
      const py = y0 + t * dy;
      const d = Math.hypot(x - px, y - py);
      if (d <= thickness + 1.2) {
        const cov = Math.max(0, Math.min(1, thickness + 1.0 - d));
        setPixel(x, y, r, g, b, Math.round(cov * a));
      }
    }
  }
}

function fillQuad(pts, r, g, b, a) {
  const minX = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0]))));
  const maxX = Math.min(W - 1, Math.ceil(Math.max(...pts.map((p) => p[0]))));
  const minY = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1]))));
  const maxY = Math.min(H - 1, Math.ceil(Math.max(...pts.map((p) => p[1]))));
  const pointInPoly = (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (pointInPoly(x + 0.5, y + 0.5)) setPixel(x, y, r, g, b, a);
    }
  }
}

// 1. Sleek dark architectural rounded background
drawRoundedRect(16, 26, 44, 8, 13, 24);

// Subtle cyan border highlight
drawLine(50, 12, 206, 12, 2.2, 56, 189, 248, 120);
drawLine(50, 244, 206, 244, 2.2, 14, 165, 233, 90);

// 2. Modern isometric architectural luxury pavilion (two interlocking slabs + glazing)
// Ground plinth
fillQuad([[46, 166], [128, 204], [210, 166], [128, 128]], 30, 58, 86, 210);
// Left sunlit facade
fillQuad([[56, 108], [128, 142], [128, 194], [56, 160]], 20, 44, 72, 235);
// Right glowing warm glass facade
fillQuad([[128, 142], [200, 108], [200, 160], [128, 194]], 245, 185, 92, 195);
// Cantilever upper roof plate
fillQuad([[44, 102], [128, 62], [212, 102], [128, 142]], 56, 189, 248, 215);
// Inner roof recess
fillQuad([[66, 102], [128, 73], [190, 102], [128, 131]], 14, 28, 46, 200);

// Crisp architectural CAD wireframe edges
const cyan = [125, 211, 252];
const gold = [253, 224, 132];
drawLine(44, 102, 128, 62, 4.2, ...cyan, 255);
drawLine(128, 62, 212, 102, 4.2, ...cyan, 255);
drawLine(212, 102, 128, 142, 4.2, ...cyan, 255);
drawLine(128, 142, 44, 102, 4.2, ...cyan, 255);

drawLine(56, 108, 56, 160, 3.8, ...cyan, 235);
drawLine(128, 142, 128, 194, 4.2, ...gold, 255);
drawLine(200, 108, 200, 160, 3.8, ...gold, 240);
drawLine(56, 160, 128, 194, 3.8, ...cyan, 235);
drawLine(128, 194, 200, 160, 3.8, ...gold, 240);

// Window mullions on right facade
drawLine(152, 131, 152, 182, 2.4, 255, 250, 235, 210);
drawLine(176, 120, 176, 171, 2.4, 255, 250, 235, 210);
// Glowing sun disc top-right
for (let y = 34; y <= 72; y++) {
  for (let x = 180; x <= 218; x++) {
    const d = Math.hypot(x - 199, y - 53);
    if (d <= 16) {
      const t = 1 - d / 16;
      setPixel(x, y, 255, 220, 120, Math.round(t * t * 220));
    }
  }
}

// Encode valid PNG
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

const rawRows = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  rawRows[y * (1 + W * 4)] = 0;
  Buffer.from(rgba.buffer, y * W * 4, W * 4).copy(rawRows, y * (1 + W * 4) + 1);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const pngBuf = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', zlib.deflateSync(rawRows, { level: 9 })),
  pngChunk('IEND', Buffer.alloc(0)),
]);

fs.writeFileSync(path.join(__dirname, 'icon.png'), pngBuf);

// Wrap 256x256 PNG into valid Windows .ICO container
const icoHeader = Buffer.alloc(22);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type = ICO
icoHeader.writeUInt16LE(1, 4); // count = 1 image
icoHeader[6] = 0; // 0 = 256px width
icoHeader[7] = 0; // 0 = 256px height
icoHeader[8] = 0; // palette
icoHeader[9] = 0;
icoHeader.writeUInt16LE(1, 10); // planes
icoHeader.writeUInt16LE(32, 12); // bpp
icoHeader.writeUInt32LE(pngBuf.length, 14); // bytes
icoHeader.writeUInt32LE(22, 18); // offset
fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([icoHeader, pngBuf]));

console.log('Generated desktop/icon.png and desktop/icon.ico (256x256 RGBA)');
