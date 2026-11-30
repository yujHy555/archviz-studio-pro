import { LibreDwg, Dwg_File_Type } from '@mlightcad/libredwg-web';
import { BlueprintDesign, WallSegmentSpec } from './BlueprintSchema';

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

type WallOpening = NonNullable<WallSegmentSpec['openings']>[number];

let cachedLibreDwg: Awaited<ReturnType<typeof LibreDwg.create>> | null = null;

async function getLibreDwgInstance() {
  if (cachedLibreDwg) return cachedLibreDwg;
  cachedLibreDwg = await LibreDwg.create('/wasm/');
  return cachedLibreDwg;
}

/** Maps AutoCAD $INSUNITS integer code to meters-per-drawing-unit. */
function insunitsToMeters(insunits?: number): number | null {
  switch (insunits) {
    case 1: return 0.0254; // Inches
    case 2: return 0.3048; // Feet
    case 4: return 0.001;  // Millimeters
    case 5: return 0.01;   // Centimeters
    case 6: return 1.0;    // Meters
    default: return null;
  }
}

/**
 * Spatial island clustering: separates real floorplan clusters from far-away Paper-Space titleblocks,
 * dimension legends, or side-by-side upper-floor/elevation drawings.
 */
function extractPrimaryFloorplanCluster(
  segments: RawCadSegment[]
): { primary: RawCadSegment[]; storeyCount: number } {
  if (segments.length <= 24) return { primary: segments, storeyCount: 1 };

  // Compute robust quantile bounds (5th..95th percentile) to ignore distant titleblock/frame outliers!
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of segments) {
    xs.push(s.x1, s.x2);
    ys.push(s.y1, s.y2);
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q05x = xs[Math.floor(xs.length * 0.02)];
  const q95x = xs[Math.floor(xs.length * 0.98)];
  const q05y = ys[Math.floor(ys.length * 0.02)];
  const q95y = ys[Math.floor(ys.length * 0.98)];
  const spanX = Math.max(1e-3, q95x - q05x);
  const spanY = Math.max(1e-3, q95y - q05y);
  const padX = spanX * 0.12;
  const padY = spanY * 0.12;

  const coreSegs = segments.filter((s) => {
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    return mx >= q05x - padX && mx <= q95x + padX && my >= q05y - padY && my <= q95y + padY;
  });
  const working = coreSegs.length >= 8 ? coreSegs : segments;

  // Grid-based connected component clustering (32x32 grid over core bounds)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of working) {
    minX = Math.min(minX, s.x1, s.x2);
    maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }
  const gw = Math.max(1e-3, maxX - minX);
  const gh = Math.max(1e-3, maxY - minY);
  const N = 36;
  const cellSegs = new Map<number, number[]>();
  for (let i = 0; i < working.length; i++) {
    const s = working[i];
    const mx = (s.x1 + s.x2) * 0.5;
    const my = (s.y1 + s.y2) * 0.5;
    const gx = Math.min(N - 1, Math.max(0, Math.floor(((mx - minX) / gw) * N)));
    const gy = Math.min(N - 1, Math.max(0, Math.floor(((my - minY) / gh) * N)));
    const key = gy * N + gx;
    const arr = cellSegs.get(key);
    if (arr) arr.push(i);
    else cellSegs.set(key, [i]);
  }

  // BFS over occupied grid cells (8-connected)
  const visited = new Set<number>();
  const clusters: number[][] = [];
  for (const key of cellSegs.keys()) {
    if (visited.has(key)) continue;
    const queue = [key];
    visited.add(key);
    const segIdxList: number[] = [];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const items = cellSegs.get(cur);
      if (items) segIdxList.push(...items);
      const cx = cur % N;
      const cy = Math.floor(cur / N);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
          const nk = ny * N + nx;
          if (cellSegs.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            queue.push(nk);
          }
        }
      }
    }
    clusters.push(segIdxList);
  }

  clusters.sort((a, b) => b.length - a.length);
  const primaryCluster = clusters[0] ? clusters[0].map((i) => working[i]) : working;
  // Detect if a second substantial floorplan sits side-by-side (e.g. Ground Floor + Upper Floor!)
  const hasSecondPlan =
    clusters.length >= 2 &&
    clusters[1].length >= Math.max(25, Math.floor(clusters[0].length * 0.25));

  return { primary: primaryCluster, storeyCount: hasSecondPlan ? 2 : 1 };
}

/**
 * Smart architectural scale resolver: cross-checks $INSUNITS against actual door-swing arc radii
 * (standard architectural doors are 0.70m–1.10m) and building footprint span so misconfigured
 * AutoCAD headers (e.g., $INSUNITS=6 Meters when drawn in Centimeters or Millimeters!) NEVER
 * blow up a house to 200m × 200m.
 */
function inferArchitecturalScale(
  rawSpan: number,
  rawArcsInCluster: RawCadArc[],
  insunits?: number
): number {
  const headerScale = insunitsToMeters(insunits);

  // 1. Check door-swing ARC radii (90-degree architectural door swings are ~0.75m–1.05m!)
  const radii = rawArcsInCluster
    .map((a) => a.radius)
    .filter((r) => Number.isFinite(r) && r > 0.01)
    .sort((a, b) => a - b);

  if (radii.length >= 6) {
    // Architectural door swings sit in the upper percentiles (small radii are plumbing/furniture curves)
    const p92 = radii[Math.floor(radii.length * 0.92)];
    if (p92 >= 550 && p92 <= 1400 && rawSpan * 0.001 >= 4 && rawSpan * 0.001 <= 90) {
      return 0.001; // Millimeters
    }
    if (p92 >= 55 && p92 <= 140 && rawSpan * 0.01 >= 4 && rawSpan * 0.01 <= 90) {
      return 0.01; // Centimeters
    }
    if (p92 >= 24 && p92 <= 46 && rawSpan * 0.0254 >= 4 && rawSpan * 0.0254 <= 90) {
      return 0.0254; // Inches
    }
    if (p92 >= 2.2 && p92 <= 4.2 && rawSpan * 0.3048 >= 4 && rawSpan * 0.3048 <= 90) {
      return 0.3048; // Feet
    }
    if (p92 >= 0.6 && p92 <= 1.35 && rawSpan >= 4 && rawSpan <= 90) {
      return 1.0; // Meters
    }
  }

  // 2. Validate headerScale against sane architectural span (5m..85m)
  if (headerScale !== null) {
    const testSpan = rawSpan * headerScale;
    if (testSpan >= 5.0 && testSpan <= 85.0) return headerScale;
  }

  // 3. Fallback span-based inference
  if (rawSpan > 5500) return 0.001; // Millimeters
  if (rawSpan > 350) return 0.01;   // Centimeters
  if (rawSpan > 90) return 0.3048;  // Feet
  return 1.0;                       // Meters
}

/**
 * Converts extracted raw CAD segments & door-swing arcs (from either .DXF or .DWG) into a
 * pristine Triple-AAA 1:1 metric architectural shell on a proportionally sized designated land parcel:
 * - Accurate structural wall centerline reconstruction (merges double-line walls, drops tiny furniture hatches)
 * - Allocated PBR materials (stucco plaster, sandstone cladding, porcelain floors, bronze frames, UE5 glass)
 * - Working interactive doors (main entry, patio glass slider & interior room doors)
 * - Correctly sized architectural window fittings along exterior walls
 * - ZERO extra props, furniture, elevators or office accessories!
 */
function buildArchitecturalShellFromCad(
  rawSegments: RawCadSegment[],
  rawArcs: RawCadArc[],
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

  // Separate explicit door/window hint segments from wall segments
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

  // Isolate the primary floorplan cluster (ignoring distant Paper Space frames & separating multi-floor sheets)
  const { primary: activeWalls, storeyCount } = extractPrimaryFloorplanCluster(activeWallsAll);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const s of activeWalls) {
    minX = Math.min(minX, s.x1, s.x2);
    maxX = Math.max(maxX, s.x1, s.x2);
    minY = Math.min(minY, s.y1, s.y2);
    maxY = Math.max(maxY, s.y1, s.y2);
  }

  const rawSpan = Math.max(maxX - minX, maxY - minY);
  const arcsInCluster = rawArcs.filter(
    (a) => a.cx >= minX - rawSpan * 0.05 && a.cx <= maxX + rawSpan * 0.05 && a.cy >= minY - rawSpan * 0.05 && a.cy <= maxY + rawSpan * 0.05
  );
  const scale = inferArchitecturalScale(rawSpan, arcsInCluster, insunits);

  // Also check filename hint for multi-storey plans (e.g., "two-floors", "2-storey", "double-storey")
  const lowerName = fileName.toLowerCase();
  const detectedStoreys =
    storeyCount >= 2 ||
    lowerName.includes('two-floor') ||
    lowerName.includes('two_floor') ||
    lowerName.includes('2-floor') ||
    lowerName.includes('2-storey') ||
    lowerName.includes('double-storey')
      ? 2
      : 1;

  // Convert raw cluster segments to meters & filter out tiny furniture/fixture/hatch lines (< 0.55m!)
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const metricSegs: Array<{ x1: number; z1: number; x2: number; z2: number; len: number; horiz: boolean; vert: boolean }> = [];
  for (const s of activeWalls) {
    const x1 = (s.x1 - cx) * scale;
    const z1 = (s.y1 - cy) * scale;
    const x2 = (s.x2 - cx) * scale;
    const z2 = (s.y2 - cy) * scale;
    const dx = Math.abs(x2 - x1);
    const dz = Math.abs(z2 - z1);
    const len = Math.hypot(dx, dz);
    if (len < 0.55) continue;
    const horiz = dz < 0.08 * len;
    const vert = dx < 0.08 * len;
    // Prefer orthogonal architectural walls & substantial angled walls (> 1.4m)
    if (!horiz && !vert && len < 1.4) continue;
    metricSegs.push({ x1, z1, x2, z2, len, horiz, vert });
  }

  // Recompute tight architectural wall bounding box from surviving structural walls
  let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
  for (const s of metricSegs) {
    wMinX = Math.min(wMinX, s.x1, s.x2);
    wMaxX = Math.max(wMaxX, s.x1, s.x2);
    wMinZ = Math.min(wMinZ, s.z1, s.z2);
    wMaxZ = Math.max(wMaxZ, s.z1, s.z2);
  }
  const hasRealWalls = metricSegs.length >= 4 && Number.isFinite(wMinX);
  const shiftX = hasRealWalls ? (wMinX + wMaxX) * 0.5 : 0;
  const shiftZ = hasRealWalls ? (wMinZ + wMaxZ) * 0.5 : 0;
  for (const s of metricSegs) {
    s.x1 -= shiftX; s.x2 -= shiftX;
    s.z1 -= shiftZ; s.z2 -= shiftZ;
  }

  const widthM = Math.max(
    6.0,
    Math.min(68.0, +(hasRealWalls ? Math.max(4.0, wMaxX - wMinX) : Math.max(6.0, (maxX - minX) * scale)).toFixed(2))
  );
  const depthM = Math.max(
    6.0,
    Math.min(68.0, +(hasRealWalls ? Math.max(4.0, wMaxZ - wMinZ) : Math.max(6.0, (maxY - minY) * scale)).toFixed(2))
  );
  const hw = widthM * 0.5;
  const hd = depthM * 0.5;

  // Convert door-swing arcs (radius 0.55m..1.35m) into doorway hint points (in recentered meters!)
  const doorHintsM: Array<{ x: number; z: number }> = [];
  for (const pt of doorHintPts) {
    doorHintsM.push({ x: (pt.x - cx) * scale - shiftX, z: (pt.y - cy) * scale - shiftZ });
  }
  for (const arc of arcsInCluster) {
    const rM = arc.radius * scale;
    if (rM >= 0.55 && rM <= 1.35) {
      doorHintsM.push({ x: (arc.cx - cx) * scale - shiftX, z: (arc.cy - cy) * scale - shiftZ });
    }
  }
  const winHintsM = winHintPts.map((pt) => ({
    x: (pt.x - cx) * scale - shiftX,
    z: (pt.y - cy) * scale - shiftZ,
  }));

  // Collapse parallel double-line walls (0.06m..0.38m apart) & collinear overlaps into crisp centerlines!
  metricSegs.sort((a, b) => b.len - a.len);
  const mergedWalls: Array<{ x1: number; z1: number; x2: number; z2: number; len: number; isExterior: boolean }> = [];

  for (const s of metricSegs) {
    const dirX = (s.x2 - s.x1) / s.len;
    const dirZ = (s.z2 - s.z1) / s.len;
    const mx = (s.x1 + s.x2) * 0.5;
    const mz = (s.z1 + s.z2) * 0.5;

    let merged = false;
    for (const e of mergedWalls) {
      const eDirX = (e.x2 - e.x1) / e.len;
      const eDirZ = (e.z2 - e.z1) / e.len;
      const parallel = Math.abs(dirX * eDirX + dirZ * eDirZ) > 0.96;
      if (!parallel) continue;

      // Perpendicular distance from s's midpoint to e's infinite line
      const vx = mx - e.x1;
      const vz = mz - e.z1;
      const perp = Math.abs(vx * -eDirZ + vz * eDirX);
      if (perp > 0.36) continue;

      // Check longitudinal projection overlap along e
      const p1 = (s.x1 - e.x1) * eDirX + (s.z1 - e.z1) * eDirZ;
      const p2 = (s.x2 - e.x1) * eDirX + (s.z2 - e.z1) * eDirZ;
      const sMin = Math.min(p1, p2);
      const sMax = Math.max(p1, p2);
      if (sMax >= -0.25 && sMin <= e.len + 0.25) {
        // Extend existing wall if this segment lengthens it, otherwise treat as double-line sibling & skip!
        const newMin = Math.min(0, sMin);
        const newMax = Math.max(e.len, sMax);
        if (newMax - newMin > e.len + 0.12 && perp < 0.14) {
          e.x1 = e.x1 + eDirX * newMin;
          e.z1 = e.z1 + eDirZ * newMin;
          e.x2 = e.x1 + eDirX * (newMax - newMin);
          e.z2 = e.z1 + eDirZ * (newMax - newMin);
          e.len = newMax - newMin;
        }
        merged = true;
        break;
      }
    }
    if (merged) continue;

    // Classify exterior vs interior using tight proximity to outer building perimeter
    const onOuterX =
      (Math.abs(Math.abs(s.x1) - hw) < 0.65 && Math.abs(Math.abs(s.x2) - hw) < 0.65);
    const onOuterZ =
      (Math.abs(Math.abs(s.z1) - hd) < 0.65 && Math.abs(Math.abs(s.z2) - hd) < 0.65);
    const isExterior = onOuterX || onOuterZ;

    // Snap nearly-axis-aligned walls cleanly so corners are razor sharp
    let x1 = s.x1, z1 = s.z1, x2 = s.x2, z2 = s.z2;
    if (s.horiz) {
      const avgZ = (z1 + z2) * 0.5;
      z1 = avgZ; z2 = avgZ;
    } else if (s.vert) {
      const avgX = (x1 + x2) * 0.5;
      x1 = avgX; x2 = avgX;
    }
    mergedWalls.push({ x1, z1, x2, z2, len: Math.hypot(x2 - x1, z2 - z1), isExterior });
    if (mergedWalls.length >= 68) break;
  }

  // Guarantee a watertight outer architectural shell if the CAD lacked outer perimeter lines
  const extCount = mergedWalls.filter((w) => w.isExterior).length;
  if (extCount < 4) {
    mergedWalls.unshift(
      { x1: -hw, z1: -hd, x2: hw, z2: -hd, len: widthM, isExterior: true },
      { x1: hw, z1: -hd, x2: hw, z2: hd, len: depthM, isExterior: true },
      { x1: hw, z1: hd, x2: -hw, z2: hd, len: widthM, isExterior: true },
      { x1: -hw, z1: hd, x2: -hw, z2: -hd, len: depthM, isExterior: true }
    );
  }

  // Helper: distance from 2D point to wall segment + normalized position t along wall
  const projectPointToWall = (px: number, pz: number, w: { x1: number; z1: number; x2: number; z2: number; len: number }) => {
    const dx = w.x2 - w.x1;
    const dz = w.z2 - w.z1;
    const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (pz - w.z1) * dz) / (w.len * w.len)));
    const projX = w.x1 + dx * t;
    const projZ = w.z1 + dz * t;
    return { dist: Math.hypot(px - projX, pz - projZ), t };
  };

  // Convert merged walls into WallSegmentSpecs with interactive Doors & correctly sized Architectural Windows!
  const finalWalls: WallSegmentSpec[] = [];
  let hasMainDoor = false;
  let hasPatioSlider = false;
  let interiorDoorCount = 0;

  for (let i = 0; i < mergedWalls.length; i++) {
    const w = mergedWalls[i];
    const openings: WallOpening[] = [];
    const marginT = Math.min(0.24, 0.72 / Math.max(1.5, w.len));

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
      if (tStart < 0.05 || tEnd > 0.95 || tEnd - tStart < 0.04) return false;
      const padT = 0.25 / Math.max(1.0, w.len);
      if (openings.some((op) => !(tEnd + padT < op.tStart || tStart - padT > op.tEnd))) return false;
      openings.push({ tStart, tEnd, sillM, topM, kind });
      return true;
    };

    // 1. Place detected CAD doors along this wall (from DOOR layer or door-swing ARCs)
    for (const pt of doorHintsM) {
      if (w.len < 1.55) break;
      const proj = projectPointToWall(pt.x, pt.z, w);
      if (proj.dist < 1.05 && proj.t > marginT && proj.t < 1 - marginT) {
        const doorW = w.isExterior ? 1.15 : 0.92;
        if (tryAddOpening(proj.t, doorW, 0, 2.25, 'door')) {
          if (w.isExterior) hasMainDoor = true;
          else interiorDoorCount++;
        }
      }
      if (openings.length >= 2) break;
    }

    // 2. Ensure main exterior entrance door & patio glass slider exist for immediate walkthrough
    if (w.isExterior && w.len >= 3.2) {
      const isSouthOrFront = Math.abs(w.z1 + hd) < 0.75 && Math.abs(w.z2 + hd) < 0.75;
      const isNorthOrGarden = Math.abs(w.z1 - hd) < 0.75 && Math.abs(w.z2 - hd) < 0.75;
      if (!hasMainDoor && isSouthOrFront && tryAddOpening(0.5, 1.25, 0, 2.35, 'door')) {
        hasMainDoor = true;
      } else if (!hasPatioSlider && isNorthOrGarden && w.len >= 4.2) {
        const sliderW = +Math.min(3.4, Math.max(2.2, w.len * 0.3)).toFixed(2);
        if (tryAddOpening(0.5, sliderW, 0, 2.55, 'glass_slider')) hasPatioSlider = true;
      }
    }

    // 3. Ensure long interior partition walls have a working interactive doorway
    if (!w.isExterior && w.len >= 3.0 && openings.length === 0 && interiorDoorCount < 10) {
      if (tryAddOpening(0.5, 0.92, 0, 2.2, 'door')) interiorDoorCount++;
    }

    // 4. Correctly sized architectural window fittings along exterior walls
    if (w.isExterior && w.len >= 2.6) {
      for (const pt of winHintsM) {
        const proj = projectPointToWall(pt.x, pt.z, w);
        if (proj.dist < 0.85 && proj.t > marginT && proj.t < 1 - marginT) {
          const winW = +Math.min(2.4, Math.max(1.1, w.len * 0.22)).toFixed(2);
          tryAddOpening(proj.t, winW, 0.85, 2.65, 'window');
        }
      }
      const bayCount = Math.max(1, Math.min(4, Math.floor(w.len / 3.8)));
      for (let b = 0; b < bayCount; b++) {
        const tPos = +((b + 0.5) / bayCount).toFixed(3);
        if (tPos <= marginT || tPos >= 1 - marginT) continue;
        const idealWinW = +Math.min(2.2, Math.max(1.15, (w.len / bayCount) * 0.44)).toFixed(2);
        tryAddOpening(tPos, idealWinW, 0.85, 2.65, 'window');
      }
    }

    openings.sort((a, b) => a.tStart - b.tStart);
    finalWalls.push({
      id: `cad-w-${i}`,
      storey: 0,
      x1: +w.x1.toFixed(3),
      z1: +w.z1.toFixed(3),
      x2: +w.x2.toFixed(3),
      z2: +w.z2.toFixed(3),
      thicknessM: w.isExterior ? 0.26 : 0.15,
      heightM: 3.1,
      isExterior: w.isExterior,
      material: w.isExterior ? 'stucco_plaster' : 'interior_plaster',
      openings: openings.length > 0 ? openings : undefined,
    });
  }

  // Fallback main entry door if none placed yet
  if (!hasMainDoor) {
    const longestExt = finalWalls.filter((w) => w.isExterior).sort((a, b) =>
      Math.hypot(b.x2 - b.x1, b.z2 - b.z1) - Math.hypot(a.x2 - a.x1, a.z2 - a.z1)
    )[0];
    if (longestExt) {
      const len = Math.max(2, Math.hypot(longestExt.x2 - longestExt.x1, longestExt.z2 - longestExt.z1));
      const halfT = Math.min(0.2, 0.62 / len);
      longestExt.openings = [{ tStart: +(0.5 - halfT).toFixed(3), tEnd: +(0.5 + halfT).toFixed(3), sillM: 0, topM: 2.35, kind: 'door' }];
    }
  }

  // Replicate clean exterior + partition shell onto Level 1 when a 2-storey plan is detected!
  if (detectedStoreys >= 2) {
    const l0Walls = finalWalls.slice();
    for (let i = 0; i < l0Walls.length; i++) {
      const w = l0Walls[i];
      finalWalls.push({
        ...w,
        id: `cad-l1-w-${i}`,
        storey: 1,
        openings: w.isExterior
          ? w.openings?.filter((o) => o.kind === 'window')
          : w.openings,
      });
    }
  }

  // Allocate designated land parcel size cleanly proportional to building footprint
  const setbackM = Math.max(6.5, Math.min(18, Math.round(Math.max(widthM, depthM) * 0.45)));
  const plotWidthM = Math.max(24, Math.ceil((widthM + setbackM * 2) / 2) * 2);
  const plotDepthM = Math.max(24, Math.ceil((depthM + setbackM * 2) / 2) * 2);

  const cleanTitle = fileName.replace(/\.(dxf|dwg)$/i, '').replace(/[_-]+/g, ' ').trim() || 'CAD Import';
  const totalDoors = finalWalls.reduce((acc, w) => acc + (w.openings?.filter((o) => o.kind === 'door' || o.kind === 'glass_slider').length || 0), 0);
  const totalWindows = finalWalls.reduce((acc, w) => acc + (w.openings?.filter((o) => o.kind === 'window').length || 0), 0);

  const rooms: BlueprintDesign['rooms'] = [
    {
      id: 'cad-l0-plate',
      name: 'GROUND FLOOR ARCHITECTURAL PLATE',
      storey: 0,
      x: 0,
      z: 0,
      w: widthM,
      d: depthM,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 3.1,
    },
  ];
  if (detectedStoreys >= 2) {
    rooms.push({
      id: 'cad-l1-plate',
      name: 'UPPER FLOOR ARCHITECTURAL PLATE',
      storey: 1,
      x: 0,
      z: 0,
      w: widthM,
      d: depthM,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.1,
    });
  }

  return {
    id: `cad-${formatLabel.toLowerCase()}-${Date.now()}`,
    name: `${cleanTitle} (${formatLabel})`,
    subtitle: `${formatLabel} ${detectedStoreys}-Storey Base Shell • ${widthM.toFixed(1)}m × ${depthM.toFixed(1)}m (${Math.round(widthM * depthM * detectedStoreys)} m²) on ${plotWidthM}m × ${plotDepthM}m Plot • ${totalDoors} Doors • ${totalWindows} Windows`,
    category: 'residential',
    totalAreaSqm: Math.round(widthM * depthM * detectedStoreys),
    widthM,
    depthM,
    storeyCount: detectedStoreys,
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
        pos: [0, 1.7, -hd - 7.5],
        look: [0, detectedStoreys > 1 ? 3.0 : 1.7, 0],
      },
      {
        name: 'Interior Shell Center',
        storey: 0,
        pos: [0, 1.65, 0],
        look: [hw * 0.5, 1.65, hd * 0.5],
      },
    ],
  };
}

/**
 * Parses a standard ASCII AutoCAD .DXF file (LINE, LWPOLYLINE, ARC + $INSUNITS + layer names).
 */
export function parseDxfFloorplan(dxfText: string, fileName: string): BlueprintDesign {
  const lines = dxfText.split(/\r?\n/);
  const rawSegments: RawCadSegment[] = [];
  const rawArcs: RawCadArc[] = [];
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

    i += 2;
  }

  return buildArchitecturalShellFromCad(rawSegments, rawArcs, fileName, 'DXF', insunits);
}

/**
 * Decodes native binary AutoCAD .DWG (R13–2024) 100% offline via bundled LibreDWG WebAssembly,
 * including recursive INSERT block expansion for non-furniture architectural blocks!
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
  const insunits: number | undefined = typeof db?.header?.INSUNITS === 'number' ? db.header.INSUNITS : undefined;

  // Index block definitions for safe architectural INSERT expansion (skipping titleblocks/furniture!)
  const blockMap = new Map<string, any[]>();
  const blockEntries: any[] = Array.isArray(db?.tables?.BLOCK_RECORD?.entries) ? db.tables.BLOCK_RECORD.entries : [];
  for (const b of blockEntries) {
    if (b?.name && Array.isArray(b.entities)) {
      blockMap.set(b.name, b.entities);
    }
  }
  const isIgnoredBlockName = (name: string) => {
    const n = name.toLowerCase();
    return (
      n.includes('marco') ||
      n.includes('tarjeta') ||
      n.includes('logo') ||
      n.includes('title') ||
      n.includes('cama') ||
      n.includes('bed') ||
      n.includes('sofa') ||
      n.includes('chair') ||
      n.includes('estufa') ||
      n.includes('refr') ||
      n.includes('freg') ||
      n.includes('mob') ||
      n.includes('lampara') ||
      n.includes('tree') ||
      n.includes('plant') ||
      n.includes('car')
    );
  };

  const extractEntities = (
    entities: any[],
    tx = 0,
    ty = 0,
    sx = 1,
    sy = 1,
    rot = 0,
    depth = 0
  ) => {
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

  return buildArchitecturalShellFromCad(rawSegments, rawArcs, fileName, 'DWG', insunits);
}

/**
 * Unified CAD entry point for both .DXF and .DWG files.
 */
export async function parseCadFloorplanFile(file: File): Promise<BlueprintDesign> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.dwg')) {
    const buffer = await file.arrayBuffer();
    return parseDwgFloorplan(buffer, file.name);
  }
  const text = await file.text();
  return parseDxfFloorplan(text, file.name);
}

/**
 * Builds a clean metric Architectural BlueprintDesign wrapper around an imported SketchUp (.GLB/.OBJ) building shell.
 */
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
