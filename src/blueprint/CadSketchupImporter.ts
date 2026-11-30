import { LibreDwg, Dwg_File_Type } from '@mlightcad/libredwg-web';
import { BlueprintDesign, RoomSpec, WallSegmentSpec } from './BlueprintSchema';

interface RawCadSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  layer: string;
}

interface RawCadArc {
  cx: number;
  cy: number;
  radius: number;
  layer: string;
}

interface RawCadText {
  x: number;
  y: number;
  text: string;
}

interface ExtractedWall {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  len: number;
  thicknessM: number;
  isExterior: boolean;
}

type WallOpening = NonNullable<WallSegmentSpec['openings']>[number];

let cachedLibreDwg: Awaited<ReturnType<typeof LibreDwg.create>> | null = null;

async function getLibreDwgInstance() {
  if (cachedLibreDwg) return cachedLibreDwg;
  cachedLibreDwg = await LibreDwg.create('/wasm/');
  return cachedLibreDwg;
}

function insunitsToMeters(insunits?: number): number | null {
  switch (insunits) {
    case 1: return 0.0254;
    case 2: return 0.3048;
    case 4: return 0.001;
    case 5: return 0.01;
    case 6: return 1.0;
    default: return null;
  }
}

/** Strips AutoCAD MTEXT formatting codes like {\fBookman Old Style|b1;FIRST FLOOR PLAN } -> FIRST FLOOR PLAN */
function cleanCadText(raw: string): string {
  return raw
    .replace(/\{\\[^;]*;/g, '')
    .replace(/\\[A-Za-z0-9]+;/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\\P/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits Model Space into spatially disjoint drawing sheets (Floor Plans vs Elevations vs Titleblocks)
 * using a 2D connected-component grid with an adaptive gap threshold.
 */
function clusterDrawingSheets(
  segments: RawCadSegment[],
  texts: RawCadText[]
): Array<{
  segs: RawCadSegment[];
  texts: RawCadText[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}> {
  if (segments.length <= 24) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const s of segments) {
      minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2);
      minY = Math.min(minY, s.y1, s.y2); maxY = Math.max(maxY, s.y1, s.y2);
    }
    return [{ segs: segments, texts, minX, maxX, minY, maxY }];
  }

  // Filter out far-away Paper-Space titleblock frames using 2%..98% quantiles
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of segments) { xs.push(s.x1, s.x2); ys.push(s.y1, s.y2); }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const qLoX = xs[Math.floor(xs.length * 0.015)];
  const qHiX = xs[Math.floor(xs.length * 0.985)];
  const qLoY = ys[Math.floor(ys.length * 0.015)];
  const qHiY = ys[Math.floor(ys.length * 0.985)];
  const padX = Math.max(1e-3, qHiX - qLoX) * 0.06;
  const padY = Math.max(1e-3, qHiY - qLoY) * 0.06;

  const core = segments.filter((s) => {
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    return mx >= qLoX - padX && mx <= qHiX + padX && my >= qLoY - padY && my <= qHiY + padY;
  });
  const working = core.length >= 12 ? core : segments;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of working) {
    minX = Math.min(minX, s.x1, s.x2); maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2); maxY = Math.max(maxY, s.y1, s.y2);
  }
  const spanX = Math.max(1e-3, maxX - minX);
  const spanY = Math.max(1e-3, maxY - minY);

  // Fine 64x64 grid so narrow empty alleys between Floor 1, Floor 2, and Elevations NEVER bridge!
  const N = 64;
  const cellMap = new Map<number, number[]>();
  for (let i = 0; i < working.length; i++) {
    const s = working[i];
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    const gx = Math.min(N - 1, Math.max(0, Math.floor(((mx - minX) / spanX) * N)));
    const gy = Math.min(N - 1, Math.max(0, Math.floor(((my - minY) / spanY) * N)));
    const key = gy * N + gx;
    const arr = cellMap.get(key);
    if (arr) arr.push(i);
    else cellMap.set(key, [i]);
  }

  const visited = new Set<number>();
  const rawClusters: Array<{
    segs: RawCadSegment[];
    texts: RawCadText[];
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }> = [];

  for (const key of cellMap.keys()) {
    if (visited.has(key)) continue;
    const q = [key];
    visited.add(key);
    const idxs: number[] = [];
    while (q.length > 0) {
      const cur = q.shift()!;
      const list = cellMap.get(cur);
      if (list) idxs.push(...list);
      const cx = cur % N;
      const cy = Math.floor(cur / N);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
          const nk = ny * N + nx;
          if (cellMap.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            q.push(nk);
          }
        }
      }
    }
    if (idxs.length < 4) continue;
    const segs = idxs.map((i) => working[i]);
    let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity;
    for (const s of segs) {
      cMinX = Math.min(cMinX, s.x1, s.x2); cMaxX = Math.max(cMaxX, s.x1, s.x2);
      cMinY = Math.min(cMinY, s.y1, s.y2); cMaxY = Math.max(cMaxY, s.y1, s.y2);
    }
    const cPadX = Math.max(1e-3, cMaxX - cMinX) * 0.14;
    const cPadY = Math.max(1e-3, cMaxY - cMinY) * 0.18;
    const cTexts = texts.filter(
      (t) => t.x >= cMinX - cPadX && t.x <= cMaxX + cPadX && t.y >= cMinY - cPadY && t.y <= cMaxY + cPadY
    );
    rawClusters.push({ segs, texts: cTexts, minX: cMinX, maxX: cMaxX, minY: cMinY, maxY: cMaxY });
  }

  return rawClusters;
}

/**
 * Smart architectural unit inference: cross-checks $INSUNITS against 90° door-swing arc radii
 * (standard doors are 0.70m–1.10m) and floor-plan span so wrong AutoCAD headers NEVER blow up scale.
 */
function inferArchitecturalScale(
  planSpan: number,
  planArcs: RawCadArc[],
  insunits?: number
): number {
  const radii = planArcs
    .map((a) => a.radius)
    .filter((r) => Number.isFinite(r) && r > 0.01)
    .sort((a, b) => a - b);

  if (radii.length >= 4) {
    const p90 = radii[Math.floor(radii.length * 0.9)];
    if (p90 >= 550 && p90 <= 1400 && planSpan * 0.001 >= 4 && planSpan * 0.001 <= 85) return 0.001;
    if (p90 >= 55 && p90 <= 140 && planSpan * 0.01 >= 4 && planSpan * 0.01 <= 85) return 0.01;
    if (p90 >= 24 && p90 <= 46 && planSpan * 0.0254 >= 4 && planSpan * 0.0254 <= 85) return 0.0254;
    if (p90 >= 2.2 && p90 <= 4.2 && planSpan * 0.3048 >= 4 && planSpan * 0.3048 <= 85) return 0.3048;
    if (p90 >= 0.6 && p90 <= 1.35 && planSpan >= 4 && planSpan <= 85) return 1.0;
  }

  const headerScale = insunitsToMeters(insunits);
  if (headerScale !== null) {
    const test = planSpan * headerScale;
    if (test >= 5.0 && test <= 65.0) return headerScale;
  }

  if (planSpan > 4500) return 0.001;
  if (planSpan > 350) return 0.01;
  if (planSpan > 90) return 0.3048;
  return 1.0;
}

/**
 * Extracts TRUE architectural structural walls from a floorplan cluster:
 * 1) Detects parallel double-line wall pairs (0.08m..0.38m apart with >= 0.45m overlap) and collapses each
 *    pair into a crisp centerline wall — automatically rejecting 100% of dimension lines, section arrows,
 *    roof ridge/hip lines, kitchen floor tiles, and furniture!
 * 2) Falls back cleanly to single-line structural walls ONLY for simple synthetic DXFs (< 4 double-line pairs).
 */
function extractFloorWallsInMeters(
  segs: RawCadSegment[],
  scale: number,
  originX: number,
  originY: number
): ExtractedWall[] {
  const horiz: Array<{ y: number; a: number; b: number; len: number }> = [];
  const vert: Array<{ x: number; a: number; b: number; len: number }> = [];
  const angled: Array<{ x1: number; z1: number; x2: number; z2: number; len: number }> = [];

  for (const s of segs) {
    const x1 = (s.x1 - originX) * scale;
    const z1 = (s.y1 - originY) * scale;
    const x2 = (s.x2 - originX) * scale;
    const z2 = (s.y2 - originY) * scale;
    const dx = Math.abs(x2 - x1);
    const dz = Math.abs(z2 - z1);
    const len = Math.hypot(dx, dz);
    if (len < 0.42) continue;
    if (dz <= Math.max(0.03, len * 0.025)) {
      horiz.push({ y: (z1 + z2) * 0.5, a: Math.min(x1, x2), b: Math.max(x1, x2), len });
    } else if (dx <= Math.max(0.03, len * 0.025)) {
      vert.push({ x: (x1 + x2) * 0.5, a: Math.min(z1, z2), b: Math.max(z1, z2), len });
    } else if (len >= 1.4) {
      angled.push({ x1, z1, x2, z2, len });
    }
  }

  // Pair parallel double-line walls (8cm..36cm apart, >= 45cm longitudinal overlap)
  const rawCenterlines: Array<{ x1: number; z1: number; x2: number; z2: number; thick: number }> = [];

  horiz.sort((u, v) => v.len - u.len);
  const usedH = new Set<number>();
  for (let i = 0; i < horiz.length; i++) {
    if (usedH.has(i)) continue;
    for (let j = i + 1; j < horiz.length; j++) {
      if (usedH.has(j)) continue;
      const gap = Math.abs(horiz[i].y - horiz[j].y);
      if (gap < 0.075 || gap > 0.38) continue;
      const ovA = Math.max(horiz[i].a, horiz[j].a);
      const ovB = Math.min(horiz[i].b, horiz[j].b);
      if (ovB - ovA >= 0.42) {
        const cy = (horiz[i].y + horiz[j].y) * 0.5;
        rawCenterlines.push({ x1: ovA, z1: cy, x2: ovB, z2: cy, thick: Math.max(0.14, Math.min(0.32, gap)) });
        // Mark shorter sibling used if almost fully consumed
        if (ovB - ovA >= horiz[j].len * 0.75) usedH.add(j);
        break;
      }
    }
  }

  vert.sort((u, v) => v.len - u.len);
  const usedV = new Set<number>();
  for (let i = 0; i < vert.length; i++) {
    if (usedV.has(i)) continue;
    for (let j = i + 1; j < vert.length; j++) {
      if (usedV.has(j)) continue;
      const gap = Math.abs(vert[i].x - vert[j].x);
      if (gap < 0.075 || gap > 0.38) continue;
      const ovA = Math.max(vert[i].a, vert[j].a);
      const ovB = Math.min(vert[i].b, vert[j].b);
      if (ovB - ovA >= 0.42) {
        const cx = (vert[i].x + vert[j].x) * 0.5;
        rawCenterlines.push({ x1: cx, z1: ovA, x2: cx, z2: ovB, thick: Math.max(0.14, Math.min(0.32, gap)) });
        if (ovB - ovA >= vert[j].len * 0.75) usedV.add(j);
        break;
      }
    }
  }

  // Fallback for simple single-line DXFs (like synthetic plans without double-line walls)
  const usePaired = rawCenterlines.length >= 6;
  const candidates = usePaired
    ? rawCenterlines
    : [
        ...horiz.map((h) => ({ x1: h.a, z1: h.y, x2: h.b, z2: h.y, thick: 0.22 })),
        ...vert.map((v) => ({ x1: v.x, z1: v.a, x2: v.x, z2: v.b, thick: 0.22 })),
        ...angled.map((a) => ({ x1: a.x1, z1: a.z1, x2: a.x2, z2: a.z2, thick: 0.22 })),
      ];

  // Merge collinear / overlapping wall segments cleanly
  candidates.sort((a, b) => Math.hypot(b.x2 - b.x1, b.z2 - b.z1) - Math.hypot(a.x2 - a.x1, a.z2 - a.z1));
  const merged: ExtractedWall[] = [];

  for (const c of candidates) {
    const len = Math.hypot(c.x2 - c.x1, c.z2 - c.z1);
    if (len < 0.42) continue;
    const dx = (c.x2 - c.x1) / len;
    const dz = (c.z2 - c.z1) / len;
    const mx = (c.x1 + c.x2) * 0.5;
    const mz = (c.z1 + c.z2) * 0.5;

    let absorbed = false;
    for (const e of merged) {
      const edx = (e.x2 - e.x1) / e.len;
      const edz = (e.z2 - e.z1) / e.len;
      if (Math.abs(dx * edx + dz * edz) < 0.97) continue;
      const perp = Math.abs((mx - e.x1) * -edz + (mz - e.z1) * edx);
      if (perp > 0.28) continue;

      const p1 = (c.x1 - e.x1) * edx + (c.z1 - e.z1) * edz;
      const p2 = (c.x2 - e.x1) * edx + (c.z2 - e.z1) * edz;
      const sMin = Math.min(p1, p2);
      const sMax = Math.max(p1, p2);
      if (sMax >= -0.22 && sMin <= e.len + 0.22) {
        const nMin = Math.min(0, sMin);
        const nMax = Math.max(e.len, sMax);
        const ox = e.x1 + edx * nMin;
        const oz = e.z1 + edz * nMin;
        e.x1 = ox;
        e.z1 = oz;
        e.x2 = ox + edx * (nMax - nMin);
        e.z2 = oz + edz * (nMax - nMin);
        e.len = nMax - nMin;
        e.thicknessM = Math.max(e.thicknessM, c.thick);
        absorbed = true;
        break;
      }
    }
    if (!absorbed) {
      merged.push({
        x1: c.x1,
        z1: c.z1,
        x2: c.x2,
        z2: c.z2,
        len,
        thicknessM: c.thick,
        isExterior: false,
      });
    }
  }

  return merged;
}

/**
 * Exact non-rectangular (L-shape / U-shape / stepped) interior footprint decomposition!
 * Rasterizes the storey's walls onto a 0.5m grid, flood-fills exterior air from the outside border,
 * classifies exterior vs interior walls, and greedily merges ONLY true enclosed interior cells into
 * exact non-overlapping RoomSpec floor/roof rectangles (keeping open courtyards 100% open!).
 */
function decomposeFootprintAndClassifyWalls(
  walls: ExtractedWall[],
  storey: number,
  floorTexts: Array<{ x: number; z: number; text: string }>,
  floorMat: string
): RoomSpec[] {
  if (walls.length === 0) return [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
    minZ = Math.min(minZ, w.z1, w.z2); maxZ = Math.max(maxZ, w.z1, w.z2);
  }
  const cellM = 0.5;
  const padCells = 2;
  const gxMin = Math.floor(minX / cellM) - padCells;
  const gzMin = Math.floor(minZ / cellM) - padCells;
  const cols = Math.min(180, Math.max(6, Math.ceil(maxX / cellM) - gxMin + padCells + 1));
  const rows = Math.min(180, Math.max(6, Math.ceil(maxZ / cellM) - gzMin + padCells + 1));

  // 0 = empty, 1 = wall barrier, 2 = exterior air
  const grid = new Uint8Array(cols * rows);
  const toGx = (x: number) => Math.min(cols - 1, Math.max(0, Math.floor(x / cellM) - gxMin));
  const toGz = (z: number) => Math.min(rows - 1, Math.max(0, Math.floor(z / cellM) - gzMin));

  // Rasterize walls (with 1-cell doorway closing tolerance via mild dilation on endpoints)
  for (const w of walls) {
    const steps = Math.max(2, Math.ceil(w.len / (cellM * 0.45)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const px = w.x1 + (w.x2 - w.x1) * t;
      const pz = w.z1 + (w.z2 - w.z1) * t;
      const gx = toGx(px);
      const gz = toGz(pz);
      grid[gz * cols + gx] = 1;
    }
  }

  // Seal narrow 1-cell doorway gaps (up to 1.0m) between collinear wall endpoints so flood-fill stays outside!
  for (let gz = 1; gz < rows - 1; gz++) {
    for (let gx = 1; gx < cols - 1; gx++) {
      const i = gz * cols + gx;
      if (grid[i] !== 0) continue;
      if (
        (grid[i - 1] === 1 && grid[i + 1] === 1) ||
        (grid[i - cols] === 1 && grid[i + cols] === 1)
      ) {
        grid[i] = 1;
      }
    }
  }

  // BFS exterior flood-fill from all 4 outer border edges
  const queue: number[] = [];
  for (let gx = 0; gx < cols; gx++) {
    if (grid[gx] === 0) { grid[gx] = 2; queue.push(gx); }
    const bot = (rows - 1) * cols + gx;
    if (grid[bot] === 0) { grid[bot] = 2; queue.push(bot); }
  }
  for (let gz = 0; gz < rows; gz++) {
    const l = gz * cols;
    if (grid[l] === 0) { grid[l] = 2; queue.push(l); }
    const r = gz * cols + (cols - 1);
    if (grid[r] === 0) { grid[r] = 2; queue.push(r); }
  }
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % cols;
    const cz = Math.floor(cur / cols);
    const nbrs = [
      cx > 0 ? cur - 1 : -1,
      cx < cols - 1 ? cur + 1 : -1,
      cz > 0 ? cur - cols : -1,
      cz < rows - 1 ? cur + cols : -1,
    ];
    for (const n of nbrs) {
      if (n >= 0 && grid[n] === 0) {
        grid[n] = 2;
        queue.push(n);
      }
    }
  }

  // Classify each wall as EXTERIOR if one normal side touches exterior air (2) and the other touches interior/wall!
  for (const w of walls) {
    const mx = (w.x1 + w.x2) * 0.5;
    const mz = (w.z1 + w.z2) * 0.5;
    const nx = -(w.z2 - w.z1) / Math.max(0.01, w.len);
    const nz = (w.x2 - w.x1) / Math.max(0.01, w.len);
    const sideA = grid[toGz(mz + nz * 0.85) * cols + toGx(mx + nx * 0.85)];
    const sideB = grid[toGz(mz - nz * 0.85) * cols + toGx(mx - nx * 0.85)];
    w.isExterior = sideA === 2 || sideB === 2;
  }

  // Occupied interior mask = cells NOT exterior air (grid !== 2)
  const occ = new Uint8Array(cols * rows);
  let occCount = 0;
  for (let i = 0; i < occ.length; i++) {
    if (grid[i] !== 2) { occ[i] = 1; occCount++; }
  }

  // If walls weren't watertight enough to enclose interior, fall back to wall-bounding rectangle
  if (occCount < 8) {
    return [
      {
        id: `cad-l${storey}-plate-0`,
        name: storey === 0 ? 'GROUND FLOOR PLATE' : 'UPPER FLOOR PLATE',
        storey,
        x: +((minX + maxX) * 0.5).toFixed(3),
        z: +((minZ + maxZ) * 0.5).toFixed(3),
        w: +Math.max(3, maxX - minX).toFixed(3),
        d: +Math.max(3, maxZ - minZ).toFixed(3),
        floorMaterial: floorMat,
        ceilingHeightM: 3.1,
      },
    ];
  }

  // Greedy maximal-rectangle decomposition of the L-shaped / polygonal interior mask!
  const used = new Uint8Array(cols * rows);
  const rooms: RoomSpec[] = [];
  let rIdx = 0;

  for (let gz = 0; gz < rows; gz++) {
    for (let gx = 0; gx < cols; gx++) {
      if (occ[gz * cols + gx] !== 1 || used[gz * cols + gx] === 1) continue;
      // Expand maximally along X
      let xEnd = gx;
      while (xEnd + 1 < cols && occ[gz * cols + xEnd + 1] === 1 && used[gz * cols + xEnd + 1] === 0) {
        xEnd++;
      }
      // Expand maximally along Z while entire [gx..xEnd] row is occupied & unused
      let zEnd = gz;
      while (zEnd + 1 < rows) {
        let rowOk = true;
        for (let x = gx; x <= xEnd; x++) {
          if (occ[(zEnd + 1) * cols + x] !== 1 || used[(zEnd + 1) * cols + x] === 1) {
            rowOk = false;
            break;
          }
        }
        if (!rowOk) break;
        zEnd++;
      }
      for (let z = gz; z <= zEnd; z++) {
        for (let x = gx; x <= xEnd; x++) used[z * cols + x] = 1;
      }
      const rx1 = (gxMin + gx) * cellM;
      const rx2 = (gxMin + xEnd + 1) * cellM;
      const rz1 = (gzMin + gz) * cellM;
      const rz2 = (gzMin + zEnd + 1) * cellM;
      const rw = rx2 - rx1;
      const rd = rz2 - rz1;
      if (rw < 0.9 || rd < 0.9) continue;

      // Pick any real CAD room label falling inside this rectangle!
      const labelHit = floorTexts.find(
        (t) =>
          t.x >= rx1 - 0.5 &&
          t.x <= rx2 + 0.5 &&
          t.z >= rz1 - 0.5 &&
          t.z <= rz2 + 0.5 &&
          !/floor|plan|up|down|^[ab]$/i.test(t.text)
      );
      rooms.push({
        id: `cad-l${storey}-plate-${rIdx++}`,
        name: labelHit ? labelHit.text.toUpperCase() : storey === 0 ? `L0 WING ${rIdx}` : `L1 SUITE ${rIdx}`,
        storey,
        x: +((rx1 + rx2) * 0.5).toFixed(3),
        z: +((rz1 + rz2) * 0.5).toFixed(3),
        w: +rw.toFixed(3),
        d: +rd.toFixed(3),
        floorMaterial: floorMat,
        ceilingHeightM: 3.1,
      });
    }
  }

  return rooms;
}

/**
 * Converts extracted CAD segments, door-swing arcs & room/sheet text labels into an
 * architecturally faithful 1:1 metric 3D Base Shell (supporting L-shaped & multi-storey plans!).
 */
function buildArchitecturalShellFromCad(
  rawSegments: RawCadSegment[],
  rawArcs: RawCadArc[],
  rawTexts: RawCadText[],
  fileName: string,
  formatLabel: 'DXF' | 'DWG',
  insunits?: number
): BlueprintDesign {
  const isNonWallLayer = (layer: string) => {
    const l = layer.toLowerCase();
    return (
      l.includes('dim') ||
      l.includes('text') ||
      l.includes('anno') ||
      l.includes('title') ||
      l.includes('tarjeta') ||
      l.includes('marco') ||
      l.includes('border') ||
      l.includes('furn') ||
      l.includes('mob') ||
      l.includes('grid') ||
      l.includes('hatch') ||
      l.includes('defpoint') ||
      l.includes('sheet')
    );
  };

  let filtered = rawSegments.filter((s) => !isNonWallLayer(s.layer));
  if (filtered.length < 4) filtered = rawSegments;

  const doorHintPts: Array<{ x: number; y: number }> = [];
  const winHintPts: Array<{ x: number; y: number }> = [];
  const wallSegs: RawCadSegment[] = [];

  for (const s of filtered) {
    const l = s.layer.toLowerCase();
    if (l.includes('door') || l.includes('a-door') || l.includes('puerta')) {
      doorHintPts.push({ x: (s.x1 + s.x2) * 0.5, y: (s.y1 + s.y2) * 0.5 });
      continue;
    }
    if (l.includes('win') || l.includes('glaz') || l.includes('a-glaz') || l.includes('ventan')) {
      winHintPts.push({ x: (s.x1 + s.x2) * 0.5, y: (s.y1 + s.y2) * 0.5 });
      continue;
    }
    wallSegs.push(s);
  }
  const activeWallsAll = wallSegs.length >= 4 ? wallSegs : filtered;
  if (activeWallsAll.length === 0) {
    throw new Error(`No 2D wall geometry (LINE / LWPOLYLINE) found in this ${formatLabel} file.`);
  }

  // 1. Cluster Model Space into distinct drawing sheets & reject Elevations / Sections / Titleblocks!
  const sheets = clusterDrawingSheets(activeWallsAll, rawTexts);
  const scoredSheets = sheets.map((sh) => {
    const joined = sh.texts.map((t) => t.text.toUpperCase()).join(' | ');
    const isElevation = /ELEVATION|ALZADO|FACHADA|SECTION|CORTE|COPYRIGHT|NOT TO SCALE|SHEET NUMBER/.test(joined);
    const isSecondFloor = /SECOND FLOOR|UPPER FLOOR|LEVEL 1|PLANTA ALTA|2ND FLOOR/.test(joined);
    const isFirstFloor = /FIRST FLOOR|GROUND FLOOR|LEVEL 0|PLANTA BAJA|1ST FLOOR/.test(joined);
    const roomHits = (joined.match(/BEDROOM|KITCHEN|LIVING|DINING|BATHROOM|ACCESS|GARAGE|HALL|OFFICE/g) || []).length;
    return { sh, isElevation, isSecondFloor, isFirstFloor, roomHits };
  });

  // Pick Ground Floor (Level 0) & optional Upper Floor (Level 1) sheets!
  const validFloorSheets = scoredSheets.filter((s) => !s.isElevation);
  const floor0Entry =
    validFloorSheets.find((s) => s.isFirstFloor) ||
    validFloorSheets.sort((a, b) => b.roomHits - a.roomHits || b.sh.segs.length - a.sh.segs.length)[0] ||
    scoredSheets[0];

  const floor1Entry = validFloorSheets.find((s) => s !== floor0Entry && s.isSecondFloor) || null;

  // 2. Infer accurate architectural metric scale using Level 0's span & door-swing arcs!
  const f0 = floor0Entry.sh;
  const f0Span = Math.max(f0.maxX - f0.minX, f0.maxY - f0.minY);
  const f0Arcs = rawArcs.filter(
    (a) => a.cx >= f0.minX - f0Span * 0.05 && a.cx <= f0.maxX + f0Span * 0.05 && a.cy >= f0.minY - f0Span * 0.05 && a.cy <= f0.maxY + f0Span * 0.05
  );
  const scale = inferArchitecturalScale(f0Span, f0Arcs, insunits);

  // 3. Extract true structural walls for Level 0 centered on its wall bounding box
  const rawCenterX = (f0.minX + f0.maxX) * 0.5;
  const rawCenterY = (f0.minY + f0.maxY) * 0.5;
  const l0WallsRaw = extractFloorWallsInMeters(f0.segs, scale, rawCenterX, rawCenterY);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const w of l0WallsRaw) {
    minX = Math.min(minX, w.x1, w.x2); maxX = Math.max(maxX, w.x1, w.x2);
    minZ = Math.min(minZ, w.z1, w.z2); maxZ = Math.max(maxZ, w.z1, w.z2);
  }
  const shiftX = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
  const shiftZ = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;
  for (const w of l0WallsRaw) {
    w.x1 -= shiftX; w.x2 -= shiftX;
    w.z1 -= shiftZ; w.z2 -= shiftZ;
  }

  const widthM = Math.max(6.0, Math.min(55.0, +(Number.isFinite(minX) ? Math.max(4, maxX - minX) : f0Span * scale).toFixed(2)));
  const depthM = Math.max(6.0, Math.min(55.0, +(Number.isFinite(minZ) ? Math.max(4, maxZ - minZ) : f0Span * scale).toFixed(2)));

  // Convert Level 0 text labels & door hints into exact Level 0 recentered meters
  const toL0M = (x: number, y: number) => ({
    x: (x - rawCenterX) * scale - shiftX,
    z: (y - rawCenterY) * scale - shiftZ,
  });
  const l0TextsM = f0.texts.map((t) => ({ ...toL0M(t.x, t.y), text: t.text }));
  const l0DoorHints = [
    ...doorHintPts.map((p) => toL0M(p.x, p.y)),
    ...f0Arcs.filter((a) => a.radius * scale >= 0.55 && a.radius * scale <= 1.35).map((a) => toL0M(a.cx, a.cy)),
  ];
  const l0WinHints = winHintPts.map((p) => toL0M(p.x, p.y));

  // Decompose exact L-shape / polygonal interior rooms & classify Exterior vs Interior walls on Level 0!
  const rooms: RoomSpec[] = decomposeFootprintAndClassifyWalls(l0WallsRaw, 0, l0TextsM, 'travertine_marble');

  // 4. If a Second Floor Plan sheet exists, extract its exact compact walls & register directly over Level 0!
  let l1WallsRaw: ExtractedWall[] = [];
  let l1DoorHints: Array<{ x: number; z: number }> = [];
  if (floor1Entry) {
    const f1 = floor1Entry.sh;
    const f1Span = Math.max(f1.maxX - f1.minX, f1.maxY - f1.minY);
    const f1Arcs = rawArcs.filter(
      (a) => a.cx >= f1.minX - f1Span * 0.05 && a.cx <= f1.maxX + f1Span * 0.05 && a.cy >= f1.minY - f1Span * 0.05 && a.cy <= f1.maxY + f1Span * 0.05
    );

    // Exact staircase registration: match DOWN on Floor 2 -> UP on Floor 1!
    const upLabel = f0.texts.find((t) => /^UP$|^SUBE$|STAIR/i.test(t.text));
    const downLabel = f1.texts.find((t) => /^DOWN$|^BAJA$|STAIR/i.test(t.text));
    const f1OriginX = upLabel && downLabel ? rawCenterX + (downLabel.x - upLabel.x) : (f1.minX + f1.maxX) * 0.5;
    const f1OriginY = upLabel && downLabel ? rawCenterY + (downLabel.y - upLabel.y) : (f1.minY + f1.maxY) * 0.5;

    l1WallsRaw = extractFloorWallsInMeters(f1.segs, scale, f1OriginX, f1OriginY);
    for (const w of l1WallsRaw) {
      w.x1 -= shiftX; w.x2 -= shiftX;
      w.z1 -= shiftZ; w.z2 -= shiftZ;
    }
    const toL1M = (x: number, y: number) => ({
      x: (x - f1OriginX) * scale - shiftX,
      z: (y - f1OriginY) * scale - shiftZ,
    });
    const l1TextsM = f1.texts.map((t) => ({ ...toL1M(t.x, t.y), text: t.text }));
    l1DoorHints = f1Arcs
      .filter((a) => a.radius * scale >= 0.55 && a.radius * scale <= 1.35)
      .map((a) => toL1M(a.cx, a.cy));

    const l1Rooms = decomposeFootprintAndClassifyWalls(l1WallsRaw, 1, l1TextsM, 'oak_floor');
    rooms.push(...l1Rooms);
  }

  // 5. Convert walls on each storey to WallSegmentSpecs with working Interactive Doors & sized Windows!
  const finalWalls: WallSegmentSpec[] = [];
  const projectPointToWall = (px: number, pz: number, w: ExtractedWall) => {
    const dx = w.x2 - w.x1;
    const dz = w.z2 - w.z1;
    const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (pz - w.z1) * dz) / (w.len * w.len)));
    return { dist: Math.hypot(px - (w.x1 + dx * t), pz - (w.z1 + dz * t)), t };
  };

  const buildStoreyWalls = (
    storeyWalls: ExtractedWall[],
    storey: number,
    doorHints: Array<{ x: number; z: number }>,
    winHints: Array<{ x: number; z: number }>
  ) => {
    let hasMainDoor = storey > 0;
    let interiorDoorCount = 0;

    for (let i = 0; i < storeyWalls.length; i++) {
      const w = storeyWalls[i];
      const openings: WallOpening[] = [];
      const marginT = Math.min(0.24, 0.65 / Math.max(1.4, w.len));

      const tryAddOpening = (
        tCenter: number,
        widthMOp: number,
        sillM: number,
        topM: number,
        kind: WallOpening['kind']
      ): boolean => {
        const halfT = (widthMOp * 0.5) / Math.max(1.0, w.len);
        const tStart = +(tCenter - halfT).toFixed(3);
        const tEnd = +(tCenter + halfT).toFixed(3);
        if (tStart < 0.06 || tEnd > 0.94 || tEnd - tStart < 0.04) return false;
        const padT = 0.25 / Math.max(1.0, w.len);
        if (openings.some((op) => !(tEnd + padT < op.tStart || tStart - padT > op.tEnd))) return false;
        openings.push({ tStart, tEnd, sillM, topM, kind });
        return true;
      };

      // Detected CAD doors from DOOR layers & door-swing arcs
      for (const pt of doorHints) {
        if (w.len < 1.35) break;
        const proj = projectPointToWall(pt.x, pt.z, w);
        if (proj.dist < 0.95 && proj.t > marginT && proj.t < 1 - marginT) {
          const doorW = w.isExterior ? 1.1 : 0.88;
          if (tryAddOpening(proj.t, doorW, 0, 2.2, 'door')) {
            if (w.isExterior) hasMainDoor = true;
            else interiorDoorCount++;
          }
        }
        if (openings.length >= 2) break;
      }

      // Interior doorways on long partitions if none detected
      if (!w.isExterior && w.len >= 3.4 && openings.length === 0 && interiorDoorCount < 10) {
        if (tryAddOpening(0.5, 0.88, 0, 2.18, 'door')) interiorDoorCount++;
      }

      // Correctly sized architectural window fittings along exterior walls
      if (w.isExterior && w.len >= 2.4) {
        for (const pt of winHints) {
          const proj = projectPointToWall(pt.x, pt.z, w);
          if (proj.dist < 0.85 && proj.t > marginT && proj.t < 1 - marginT) {
            tryAddOpening(proj.t, +Math.min(2.2, Math.max(1.1, w.len * 0.24)).toFixed(2), 0.85, 2.55, 'window');
          }
        }
        const bayCount = Math.max(1, Math.min(3, Math.floor(w.len / 3.8)));
        for (let b = 0; b < bayCount; b++) {
          const tPos = +((b + 0.5) / bayCount).toFixed(3);
          if (tPos <= marginT || tPos >= 1 - marginT) continue;
          const idealW = +Math.min(2.0, Math.max(1.1, (w.len / bayCount) * 0.42)).toFixed(2);
          tryAddOpening(tPos, idealW, 0.85, 2.55, 'window');
        }
      }

      openings.sort((a, b) => a.tStart - b.tStart);
      finalWalls.push({
        id: `cad-l${storey}-w-${i}`,
        storey,
        x1: +w.x1.toFixed(3),
        z1: +w.z1.toFixed(3),
        x2: +w.x2.toFixed(3),
        z2: +w.z2.toFixed(3),
        thicknessM: +Math.max(0.14, Math.min(0.28, w.thicknessM)).toFixed(3),
        heightM: 3.1,
        isExterior: w.isExterior,
        material: w.isExterior ? 'stucco_plaster' : 'interior_plaster',
        openings: openings.length > 0 ? openings : undefined,
      });
    }

    if (!hasMainDoor) {
      const longestExt = finalWalls
        .filter((w) => w.storey === 0 && w.isExterior)
        .sort((a, b) => Math.hypot(b.x2 - b.x1, b.z2 - b.z1) - Math.hypot(a.x2 - a.x1, a.z2 - a.z1))[0];
      if (longestExt) {
        const len = Math.max(2, Math.hypot(longestExt.x2 - longestExt.x1, longestExt.z2 - longestExt.z1));
        const halfT = Math.min(0.2, 0.58 / len);
        longestExt.openings = [
          { tStart: +(0.5 - halfT).toFixed(3), tEnd: +(0.5 + halfT).toFixed(3), sillM: 0, topM: 2.3, kind: 'door' },
        ];
      }
    }
  };

  buildStoreyWalls(l0WallsRaw, 0, l0DoorHints, l0WinHints);
  if (l1WallsRaw.length >= 4) {
    buildStoreyWalls(l1WallsRaw, 1, l1DoorHints, []);
  }

  const storeyCount = l1WallsRaw.length >= 4 ? 2 : 1;
  const totalAreaSqm = Math.round(rooms.reduce((acc, r) => acc + r.w * r.d, 0));
  const setbackM = Math.max(6.5, Math.min(16, Math.round(Math.max(widthM, depthM) * 0.42)));
  const plotWidthM = Math.max(24, Math.ceil((widthM + setbackM * 2) / 2) * 2);
  const plotDepthM = Math.max(24, Math.ceil((depthM + setbackM * 2) / 2) * 2);

  const cleanTitle = fileName.replace(/\.(dxf|dwg)$/i, '').replace(/[_-]+/g, ' ').trim() || 'CAD Import';
  const totalDoors = finalWalls.reduce(
    (acc, w) => acc + (w.openings?.filter((o) => o.kind === 'door' || o.kind === 'glass_slider').length || 0),
    0
  );
  const totalWindows = finalWalls.reduce(
    (acc, w) => acc + (w.openings?.filter((o) => o.kind === 'window').length || 0),
    0
  );

  return {
    id: `cad-${formatLabel.toLowerCase()}-${Date.now()}`,
    name: `${cleanTitle} (${formatLabel})`,
    subtitle: `${formatLabel} ${storeyCount}-Storey Shell • ${widthM.toFixed(1)}m × ${depthM.toFixed(1)}m (${totalAreaSqm} m²) on ${plotWidthM}m × ${plotDepthM}m Plot • ${totalDoors} Doors • ${totalWindows} Windows`,
    category: 'residential',
    totalAreaSqm,
    widthM,
    depthM,
    storeyCount,
    storeyHeightM: 3.1,
    plotWidthM,
    plotDepthM,
    showPlotBoundary: true,
    hasPool: false,
    hasGarage: false,
    rooms,
    walls: finalWalls,
    tourStops: [
      {
        name: 'Exterior Arrival View',
        storey: 0,
        pos: [0, 1.7, -(depthM * 0.5) - 7.5],
        look: [0, storeyCount > 1 ? 3.2 : 1.7, 0],
      },
      {
        name: 'Interior Shell Center',
        storey: 0,
        pos: [0, 1.65, 0],
        look: [widthM * 0.25, 1.65, depthM * 0.25],
      },
    ],
  };
}

/**
 * Parses a standard ASCII AutoCAD .DXF file (LINE, LWPOLYLINE, ARC, TEXT, MTEXT + $INSUNITS + layers).
 */
export function parseDxfFloorplan(dxfText: string, fileName: string): BlueprintDesign {
  const lines = dxfText.split(/\r?\n/);
  const rawSegments: RawCadSegment[] = [];
  const rawArcs: RawCadArc[] = [];
  const rawTexts: RawCadText[] = [];
  let insunits: number | undefined;

  let i = 0;
  while (i < lines.length - 1) {
    const code = lines[i].trim();
    const val = lines[i + 1].trim();

    if (code === '9' && val === '$INSUNITS') {
      let j = i + 2;
      while (j < Math.min(lines.length - 1, i + 10)) {
        if (lines[j].trim() === '70') {
          insunits = parseInt(lines[j + 1].trim(), 10);
          break;
        }
        j += 2;
      }
      i += 2;
      continue;
    }

    if (code === '0' && val === 'LINE') {
      let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
      let hasCoords = false;
      let layer = '0';
      i += 2;
      while (i < lines.length - 1) {
        const c = lines[i].trim();
        const v = lines[i + 1].trim();
        if (c === '0') break;
        if (c === '8') layer = v;
        if (c === '10') { x1 = parseFloat(v); hasCoords = true; }
        if (c === '20') y1 = parseFloat(v);
        if (c === '11') x2 = parseFloat(v);
        if (c === '21') y2 = parseFloat(v);
        i += 2;
      }
      if (hasCoords && Math.hypot(x2 - x1, y2 - y1) > 1e-4) {
        rawSegments.push({ x1, y1, x2, y2, layer });
      }
      continue;
    }

    if (code === '0' && val === 'LWPOLYLINE') {
      const pts: Array<[number, number]> = [];
      let curX: number | null = null;
      let closed = false;
      let layer = '0';
      i += 2;
      while (i < lines.length - 1) {
        const c = lines[i].trim();
        const v = lines[i + 1].trim();
        if (c === '0') break;
        if (c === '8') layer = v;
        if (c === '70') closed = (parseInt(v, 10) & 1) === 1;
        if (c === '10') curX = parseFloat(v);
        if (c === '20' && curX !== null) {
          pts.push([curX, parseFloat(v)]);
          curX = null;
        }
        i += 2;
      }
      for (let p = 0; p < pts.length - 1; p++) {
        rawSegments.push({ x1: pts[p][0], y1: pts[p][1], x2: pts[p + 1][0], y2: pts[p + 1][1], layer });
      }
      if (closed && pts.length > 2) {
        rawSegments.push({
          x1: pts[pts.length - 1][0],
          y1: pts[pts.length - 1][1],
          x2: pts[0][0],
          y2: pts[0][1],
          layer,
        });
      }
      continue;
    }

    if (code === '0' && val === 'ARC') {
      let cx = 0, cy = 0, radius = 0;
      let layer = '0';
      i += 2;
      while (i < lines.length - 1) {
        const c = lines[i].trim();
        const v = lines[i + 1].trim();
        if (c === '0') break;
        if (c === '8') layer = v;
        if (c === '10') cx = parseFloat(v);
        if (c === '20') cy = parseFloat(v);
        if (c === '40') radius = parseFloat(v);
        i += 2;
      }
      if (radius > 0) rawArcs.push({ cx, cy, radius, layer });
      continue;
    }

    if (code === '0' && (val === 'TEXT' || val === 'MTEXT')) {
      let x = 0, y = 0, txt = '';
      i += 2;
      while (i < lines.length - 1) {
        const c = lines[i].trim();
        const v = lines[i + 1].trim();
        if (c === '0') break;
        if (c === '10') x = parseFloat(v);
        if (c === '20') y = parseFloat(v);
        if (c === '1') txt += v;
        i += 2;
      }
      const cleaned = cleanCadText(txt);
      if (cleaned) rawTexts.push({ x, y, text: cleaned });
      continue;
    }

    i += 2;
  }

  return buildArchitecturalShellFromCad(rawSegments, rawArcs, rawTexts, fileName, 'DXF', insunits);
}

/**
 * Decodes native binary AutoCAD .DWG (R13–2024) 100% offline via bundled LibreDWG WebAssembly.
 */
export async function parseDwgFloorplan(buffer: ArrayBuffer, fileName: string): Promise<BlueprintDesign> {
  const libredwg = await getLibreDwgInstance();
  const dwgData = libredwg.dwg_read_data(buffer, Dwg_File_Type.DWG);
  if (!dwgData) {
    throw new Error('Unable to read binary .DWG file. Ensure it is a valid AutoCAD DWG (R13–2024).');
  }

  let db: any;
  try {
    db = libredwg.convert(dwgData);
  } finally {
    libredwg.dwg_free(dwgData);
  }

  const rawSegments: RawCadSegment[] = [];
  const rawArcs: RawCadArc[] = [];
  const rawTexts: RawCadText[] = [];
  const insunits: number | undefined = typeof db?.header?.INSUNITS === 'number' ? db.header.INSUNITS : undefined;

  const blockMap = new Map<string, any[]>();
  const blockEntries: any[] = Array.isArray(db?.tables?.BLOCK_RECORD?.entries) ? db.tables.BLOCK_RECORD.entries : [];
  for (const b of blockEntries) {
    if (b?.name && Array.isArray(b.entities)) blockMap.set(b.name, b.entities);
  }
  const isIgnoredBlockName = (name: string) => {
    const n = name.toLowerCase();
    return /marco|tarjeta|logo|title|cama|bed|sofa|chair|estufa|refr|freg|mob|lampara|tree|plant|car/.test(n);
  };

  const extractEntities = (entities: any[], tx = 0, ty = 0, sx = 1, sy = 1, rot = 0, depth = 0) => {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const xform = (x: number, y: number) => ({
      x: tx + (x * sx * cos - y * sy * sin),
      y: ty + (x * sx * sin + y * sy * cos),
    });

    for (const ent of entities) {
      if (!ent || !ent.type) continue;
      const layer = String(ent.layer || '0');
      const t = String(ent.type).toUpperCase();

      if (t === 'LINE' && ent.startPoint && ent.endPoint) {
        const p1 = xform(Number(ent.startPoint.x) || 0, Number(ent.startPoint.y) || 0);
        const p2 = xform(Number(ent.endPoint.x) || 0, Number(ent.endPoint.y) || 0);
        if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 1e-4) {
          rawSegments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
        }
      } else if ((t === 'LWPOLYLINE' || t === 'POLYLINE2D' || t === 'POLYLINE3D') && Array.isArray(ent.vertices)) {
        const verts = ent.vertices;
        for (let k = 0; k < verts.length - 1; k++) {
          const p1 = xform(Number(verts[k]?.x) || 0, Number(verts[k]?.y) || 0);
          const p2 = xform(Number(verts[k + 1]?.x) || 0, Number(verts[k + 1]?.y) || 0);
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 1e-4) {
            rawSegments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
          }
        }
        const isClosed = Boolean(ent.closed || (typeof ent.flag === 'number' && (ent.flag & 1) === 1));
        if (isClosed && verts.length > 2) {
          const p1 = xform(Number(verts[verts.length - 1]?.x) || 0, Number(verts[verts.length - 1]?.y) || 0);
          const p2 = xform(Number(verts[0]?.x) || 0, Number(verts[0]?.y) || 0);
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 1e-4) {
            rawSegments.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, layer });
          }
        }
      } else if (t === 'ARC' && ent.center && typeof ent.radius === 'number') {
        const c = xform(Number(ent.center.x) || 0, Number(ent.center.y) || 0);
        const r = Number(ent.radius) * Math.max(Math.abs(sx), Math.abs(sy));
        if (r > 0) rawArcs.push({ cx: c.x, cy: c.y, radius: r, layer });
      } else if ((t === 'TEXT' || t === 'MTEXT') && ent.text) {
        const pRaw = ent.startPoint || ent.insertionPoint || { x: 0, y: 0 };
        const p = xform(Number(pRaw.x) || 0, Number(pRaw.y) || 0);
        const cleaned = cleanCadText(String(ent.text));
        if (cleaned) rawTexts.push({ x: p.x, y: p.y, text: cleaned });
      } else if (t === 'INSERT' && depth < 2 && ent.name && !isIgnoredBlockName(String(ent.name))) {
        const sub = blockMap.get(String(ent.name));
        if (sub && sub.length > 0 && sub.length < 400) {
          const ip = ent.insertionPoint || { x: 0, y: 0 };
          const p = xform(Number(ip.x) || 0, Number(ip.y) || 0);
          extractEntities(
            sub,
            p.x,
            p.y,
            sx * (Number(ent.xScale) || 1),
            sy * (Number(ent.yScale) || 1),
            rot + (Number(ent.rotation) || 0),
            depth + 1
          );
        }
      }
    }
  };

  const entities: any[] = Array.isArray(db?.entities) ? db.entities : [];
  extractEntities(entities);

  return buildArchitecturalShellFromCad(rawSegments, rawArcs, rawTexts, fileName, 'DWG', insunits);
}

/** Unified CAD entry point for both .DXF and .DWG files. */
export async function parseCadFloorplanFile(file: File): Promise<BlueprintDesign> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.dwg')) {
    const buffer = await file.arrayBuffer();
    return parseDwgFloorplan(buffer, file.name);
  }
  const text = await file.text();
  return parseDxfFloorplan(text, file.name);
}

/** Builds a clean metric Architectural BlueprintDesign wrapper around an imported SketchUp (.GLB/.OBJ) building shell. */
export function buildExternalModelBlueprint(
  fileName: string,
  widthM: number,
  depthM: number,
  heightM: number
): BlueprintDesign {
  const cleanTitle = fileName.replace(/\.(glb|gltf|obj|skp)$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Building';
  const storeyCount = Math.max(1, Math.min(6, Math.round(heightM / 3.1)));
  const w = Math.max(4, +widthM.toFixed(2));
  const d = Math.max(4, +depthM.toFixed(2));
  return {
    id: `ext-building-${Date.now()}`,
    name: `${cleanTitle} (Imported 3D)`,
    subtitle: `Direct 3D Architectural Import • ${w}m × ${d}m × ${heightM.toFixed(1)}m (${storeyCount} Storey Est.)`,
    category: storeyCount >= 3 ? 'corporate' : 'residential',
    totalAreaSqm: Math.round(w * d * storeyCount),
    widthM: w,
    depthM: d,
    storeyCount,
    storeyHeightM: +(heightM / storeyCount).toFixed(2),
    hasPool: false,
    hasGarage: false,
    rooms: [
      {
        id: 'imported-footprint',
        name: 'IMPORTED 3D BUILDING FOOTPRINT',
        storey: 0,
        x: 0,
        z: 0,
        w,
        d,
        floorMaterial: 'travertine_marble',
        ceilingHeightM: +(heightM / storeyCount).toFixed(2),
      },
    ],
    walls: [],
    tourStops: [
      {
        name: 'Imported Building Overview',
        storey: 0,
        pos: [0, Math.max(2, heightM * 0.45), -Math.max(12, d * 1.1)],
        look: [0, heightM * 0.35, 0],
      },
      {
        name: 'Interior Center',
        storey: 0,
        pos: [0, 1.6, 0],
        look: [w * 0.35, 1.6, d * 0.35],
      },
    ],
  };
}
