import {
  Scene,
  AbstractMesh,
  Mesh,
  MeshBuilder,
  TransformNode,
  VertexData,
  Vector3,
  Color3,
  StandardMaterial,
  PBRMaterial,
  Texture,
  LinesMesh,
  PointerEventTypes,
  Observer,
  PointerInfo,
  Camera,
} from '@babylonjs/core';
import {
  SuperDuperMaterialSystem,
  SuperDuperSleeperParams,
  SuperDuperSoilParams,
} from './SuperDuperMaterialSystem';

export interface BezierSplineNode {
  x: number;
  z: number;
  inX: number;
  inZ: number;
  outX: number;
  outZ: number;
}

export interface FlowerBedParams {
  sleeperPreset: SuperDuperSleeperParams['variation'];
  soilPreset: SuperDuperSoilParams['variation'];
  borderHeightCm: number;   // 20..80 cm (maps to 1..4 stacked courses)
  sleeperDepthM: number;    // 0.14..0.34 m (wall thickness)
  sleeperLengthM: number;   // 0.45..1.50 m (chord length per sleeper)
  sleeperEdgeRoundness: number; // 0.0..1.0 (sharp sawn timber -> smooth rounded weathered sleeper edges!)
  curveRoundness: number;   // 0.0..1.0 (Bezier handle tension)
  soilFillFrac: number;     // 0.45..0.96 (soil level relative to top lip)
  soilCrownM: number;       // 0.0..0.18 m (gentle smooth center dome, zero sharp peaks)
  soilPomDepth: number;     // 0.0..0.055 (smooth 3D POM heightmap depth on soil)
  soilMoisture: number;     // 0.0..1.0 (soil dampness & sheen)
  soilBumpDepth: number;    // 0.0..2.0 (soil normal map strength)
  sleeperPomDepth: number;  // 0.0..0.08 (3D POM crack depth on weathered sleepers)
  sleeperBumpDepth: number; // 0.0..2.2 (sleeper normal map strength)
  organicJitter: number;    // 0.0..1.0 (hand-laid natural timber variation)
}

export interface SerializedFlowerBed {
  id: string;
  pos: [number, number, number];
  rotY: number;
  nodes: BezierSplineNode[];
  params: FlowerBedParams;
}

interface FlowerBedInstance {
  id: string;
  root: TransformNode;
  sleeperMesh: Mesh | null;
  soilMesh: Mesh | null;
  sleeperMatRes: { mat: PBRMaterial; dynTex: Texture; normTex: Texture; roughTex?: Texture } | null;
  soilMatRes: { mat: PBRMaterial; dynTex: Texture; normTex: Texture; roughTex?: Texture } | null;
  splineRibbon: Mesh | null;
  handleMeshes: Mesh[];
  handleLines: LinesMesh[];
  nodes: BezierSplineNode[];
  params: FlowerBedParams;
  showHandles: boolean;
}

export type FlowerBedShapePreset =
  | 'square'
  | 'rectangle_wide'
  | 'rectangle_long'
  | 'rounded_rect'
  | 'l_courtyard'
  | 's_curve'
  | 'kidney';

/**
 * Super Duper Flower Bed Producer — Triple-AAA Parametric Bezier Spline & Stacked Railway Sleeper System:
 * - Interactive Cubic Bezier spline with draggable 3D anchor nodes & tangent handles (glowing cyan spline guide)
 * - Procedural running-bond stacked chamfered Wooden Railway Sleepers with grain-aligned UVs & Super Duper Sleeper PBR
 * - Concave-safe ear-clipped triangulated Rich Dark Soil interior bed with organic crown mounding
 * - Click-to-Draw custom shapes on ground OR spawn S-Curve / Kidney / Courtyard L / Rounded Rect presets
 * - Full Right-Hand Inspector + Draggable Zero-Blur Pie Menu + Move/Rotate/Delete + .archviz Save/Restore
 */
export class SuperDuperFlowerBedSystem {
  private scene: Scene;
  private superDuperMats: SuperDuperMaterialSystem;
  private beds = new Map<string, FlowerBedInstance>();
  private selectedBedId: string | null = null;
  private pieEl: HTMLDivElement | null = null;
  private piePos = { x: 0, y: 0, initialized: false };

  // Interactive 3D handle dragging & Click-to-Draw state
  private pointerObs: Observer<PointerInfo> | null = null;
  private draggingHandle: {
    bedId: string;
    nodeIdx: number;
    kind: 'anchor' | 'in' | 'out';
  } | null = null;

  public drawModeActive = false;
  public gameModeActive = false;
  private drawPoints: Array<{ x: number; z: number; y: number }> = [];
  private drawPreviewMeshes: AbstractMesh[] = [];
  private drawHudEl: HTMLDivElement | null = null;
  private placePresetShape: FlowerBedShapePreset | null = null;
  private placePresetYaw = 0;
  private placeGhostMesh: Mesh | null = null;

  private getGroundY?: (x: number, z: number) => number;
  private onCameraLock?: (locked: boolean) => void;
  public onChanged?: () => void;
  public onSelectBedMesh?: (mesh: AbstractMesh) => void;
  public onStatusToast?: (msg: string) => void;

  constructor(
    scene: Scene,
    superDuperMats: SuperDuperMaterialSystem,
    opts?: {
      getGroundY?: (x: number, z: number) => number;
      onCameraLock?: (locked: boolean) => void;
    }
  ) {
    this.scene = scene;
    this.superDuperMats = superDuperMats;
    this.getGroundY = opts?.getGroundY;
    this.onCameraLock = opts?.onCameraLock;
    this.installPointerInteractions();
  }

  // ── 1. SHAPE PRESETS (SQUARE, RECTANGULAR & ORGANIC BEDS!) ─────────────────
  public static buildPresetNodes(shape: FlowerBedShapePreset): BezierSplineNode[] {
    const rawPts: Array<[number, number]> =
      shape === 'square'
        ? [
            [-1.35, -1.35],
            [1.35, -1.35],
            [1.35, 1.35],
            [-1.35, 1.35],
          ]
        : shape === 'rectangle_wide'
        ? [
            [-2.4, -1.0],
            [2.4, -1.0],
            [2.4, 1.0],
            [-2.4, 1.0],
          ]
        : shape === 'rectangle_long'
        ? [
            [-1.0, -2.4],
            [1.0, -2.4],
            [1.0, 2.4],
            [-1.0, 2.4],
          ]
        : shape === 's_curve'
        ? [
            [-2.4, -1.6],
            [-0.4, -2.0],
            [1.6, -1.4],
            [2.4, -0.1],
            [1.3, 0.9],
            [0.2, 0.3],
            [-0.9, 1.3],
            [-2.3, 1.6],
            [-2.9, 0.2],
          ]
        : shape === 'kidney'
        ? [
            [-2.4, -1.0],
            [-0.5, -1.6],
            [1.8, -1.3],
            [2.6, 0.2],
            [1.6, 1.4],
            [-0.2, 0.7],
            [-1.8, 1.3],
            [-2.8, 0.3],
          ]
        : shape === 'l_courtyard'
        ? [
            [-2.5, -2.0],
            [2.5, -2.0],
            [2.5, -0.4],
            [-0.7, -0.4],
            [-0.7, 2.2],
            [-2.5, 2.2],
          ]
        : [
            [-2.4, -1.4],
            [2.4, -1.4],
            [2.4, 1.4],
            [-2.4, 1.4],
          ];
    return SuperDuperFlowerBedSystem.computeAutoSmoothNodes(rawPts, 0.34);
  }

  public static computeAutoSmoothNodes(pts: Array<[number, number]>, tension = 0.32): BezierSplineNode[] {
    const n = pts.length;
    const out: BezierSplineNode[] = [];
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const tx = (next[0] - prev[0]) * tension;
      const tz = (next[1] - prev[1]) * tension;
      out.push({
        x: curr[0],
        z: curr[1],
        inX: -tx,
        inZ: -tz,
        outX: tx,
        outZ: tz,
      });
    }
    return out;
  }

  public static defaultParams(): FlowerBedParams {
    return {
      sleeperPreset: 'weathered_oak',
      soilPreset: 'rich_dark_loam',
      borderHeightCm: 40,
      sleeperDepthM: 0.22,
      sleeperLengthM: 0.85,
      sleeperEdgeRoundness: 0.45,
      curveRoundness: 0.8,
      soilFillFrac: 0.84,
      soilCrownM: 0.0,
      soilPomDepth: 0.022,
      soilMoisture: 0.28,
      soilBumpDepth: 0.82,
      sleeperPomDepth: 0.025,
      sleeperBumpDepth: 1.25,
      organicJitter: 0.45,
    };
  }

  public setGameMode(active: boolean): void {
    this.gameModeActive = active;
    if (active) {
      this.stopDrawMode();
      this.closePie();
      this.draggingHandle = null;
      this.selectedBedId = null;
      for (const bed of this.beds.values()) {
        this.setBedHandlesVisible(bed, false);
      }
    }
  }

  // ── 2. SPAWN, SELECT, DELETE, SERIALIZE ────────────────────────────────────
  public spawnFlowerBed(
    x: number,
    z: number,
    shape: FlowerBedShapePreset = 's_curve',
    customNodes?: BezierSplineNode[],
    customParams?: Partial<FlowerBedParams>,
    customId?: string,
    rotY = 0
  ): Mesh {
    const id = customId || `sd_flowerbed_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const groundY = this.getGroundY ? this.getGroundY(x, z) : 0;
    const root = new TransformNode(`FlowerBed_Root_${id}`, this.scene);
    root.position.set(x, groundY, z);
    root.rotation.y = rotY;
    root.metadata = { archType: 'superDuperFlowerBed', flowerBedId: id };

    const nodes = customNodes
      ? customNodes.map((n) => ({ ...n }))
      : SuperDuperFlowerBedSystem.buildPresetNodes(shape);
    const isSharpRect = shape === 'square' || shape === 'rectangle_wide' || shape === 'rectangle_long';
    const params: FlowerBedParams = {
      ...SuperDuperFlowerBedSystem.defaultParams(),
      ...(isSharpRect ? { curveRoundness: 0.0 } : {}),
      ...(customParams || {}),
    };

    const bed: FlowerBedInstance = {
      id,
      root,
      sleeperMesh: null,
      soilMesh: null,
      sleeperMatRes: null,
      soilMatRes: null,
      splineRibbon: null,
      handleMeshes: [],
      handleLines: [],
      nodes,
      params,
      showHandles: true,
    };
    this.beds.set(id, bed);
    this.rebuildBedGeometry(bed, true);
    this.setSelectedBed(id);
    this.onChanged?.();
    return bed.sleeperMesh!;
  }

  public getBedIdFromMesh(mesh: AbstractMesh | null): string | null {
    if (!mesh) return null;
    if (mesh.metadata?.flowerBedId) return String(mesh.metadata.flowerBedId);
    let cur = mesh.parent;
    while (cur) {
      if (cur.metadata?.flowerBedId) return String(cur.metadata.flowerBedId);
      cur = cur.parent;
    }
    return null;
  }

  public getBedRoot(bedId: string): TransformNode | null {
    return this.beds.get(bedId)?.root || null;
  }

  /** Returns world-space AABB collision boxes for every active Flower Bed so 3rd-Person Player collides cleanly! */
  public getCollisionBoxes(): Array<{ minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }> {
    const out: Array<{ minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }> = [];
    for (const bed of this.beds.values()) {
      if (!bed.sleeperMesh || bed.sleeperMesh.isDisposed()) continue;
      bed.sleeperMesh.computeWorldMatrix(true);
      const bb = bed.sleeperMesh.getBoundingInfo().boundingBox;
      const min = bb.minimumWorld;
      const max = bb.maximumWorld;
      if (!Number.isFinite(min.x) || !Number.isFinite(max.x)) continue;
      out.push({
        minX: min.x,
        maxX: max.x,
        minY: min.y,
        maxY: max.y + 0.12,
        minZ: min.z,
        maxZ: max.z,
      });
    }
    return out;
  }

  public setSelectedBed(bedId: string | null): void {
    this.selectedBedId = this.gameModeActive ? null : bedId;
    for (const [id, bed] of this.beds.entries()) {
      const show = !this.gameModeActive && id === this.selectedBedId && bed.showHandles;
      this.setBedHandlesVisible(bed, show);
    }
  }

  public deleteFlowerBed(bedId: string): void {
    const bed = this.beds.get(bedId);
    if (!bed) return;
    if (this.selectedBedId === bedId) {
      this.selectedBedId = null;
      this.closePie();
    }
    this.disposeBedVisuals(bed, true);
    bed.root.dispose();
    this.beds.delete(bedId);
    this.onChanged?.();
  }

  public clearAll(): void {
    for (const id of Array.from(this.beds.keys())) {
      this.deleteFlowerBed(id);
    }
    this.stopDrawMode();
  }

  public exportAll(): SerializedFlowerBed[] {
    const out: SerializedFlowerBed[] = [];
    for (const bed of this.beds.values()) {
      out.push({
        id: bed.id,
        pos: [bed.root.position.x, bed.root.position.y, bed.root.position.z],
        rotY: bed.root.rotation.y,
        nodes: bed.nodes.map((n) => ({ ...n })),
        params: { ...bed.params },
      });
    }
    return out;
  }

  public restoreAll(list?: SerializedFlowerBed[]): void {
    this.clearAll();
    if (!list || !Array.isArray(list)) return;
    for (const item of list) {
      const mesh = this.spawnFlowerBed(
        item.pos[0],
        item.pos[2],
        's_curve',
        item.nodes,
        item.params,
        item.id,
        item.rotY || 0
      );
      const bed = this.beds.get(item.id);
      if (bed) {
        bed.root.position.y = item.pos[1];
        bed.showHandles = false;
        this.setBedHandlesVisible(bed, false);
      }
      void mesh;
    }
    this.selectedBedId = null;
  }

  // ── 3. CUBIC BEZIER SAMPLING & POLYGON EAR-CLIPPING TRIANGULATION ──────────
  private sampleClosedBezier(nodes: BezierSplineNode[], roundness: number, stepsPerSeg = 18): Array<{ x: number; z: number }> {
    const n = nodes.length;
    if (n < 3) return [];
    const pts: Array<{ x: number; z: number }> = [];
    const r = Math.max(0, Math.min(1, roundness));
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % n];
      const p0x = a.x, p0z = a.z;
      const p1x = a.x + a.outX * r, p1z = a.z + a.outZ * r;
      const p2x = b.x + b.inX * r, p2z = b.z + b.inZ * r;
      const p3x = b.x, p3z = b.z;
      for (let s = 0; s < stepsPerSeg; s++) {
        const t = s / stepsPerSeg;
        const u = 1 - t;
        const b0 = u * u * u;
        const b1 = 3 * u * u * t;
        const b2 = 3 * u * t * t;
        const b3 = t * t * t;
        pts.push({
          x: b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x,
          z: b0 * p0z + b1 * p1z + b2 * p2z + b3 * p3z,
        });
      }
    }
    return pts;
  }

  /** Ensures polygon winding is counter-clockwise (positive signed area in XZ) for consistent inward normals! */
  private ensureCCW(pts: Array<{ x: number; z: number }>): Array<{ x: number; z: number }> {
    let area2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      area2 += a.x * b.z - b.x * a.z;
    }
    return area2 < 0 ? [...pts].reverse() : pts;
  }

  /** Samples a closed polyline at uniform arc-length intervals, with optional arc-length phase offset for running-bond stagger! */
  private resampleByArcLength(
    poly: Array<{ x: number; z: number }>,
    segLen: number,
    offsetLen = 0
  ): Array<{ x: number; z: number; tx: number; tz: number; len: number }> {
    const n = poly.length;
    if (n < 3) return [];
    const cum: number[] = [0];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      total += Math.hypot(b.x - a.x, b.z - a.z);
      cum.push(total);
    }
    if (total < 0.5) return [];
    const count = Math.max(4, Math.round(total / Math.max(0.32, segLen)));
    const step = total / count;

    const sampleAt = (dist: number): { x: number; z: number } => {
      const d = ((dist % total) + total) % total;
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid + 1] < d) lo = mid + 1;
        else hi = mid;
      }
      const segD = Math.max(1e-6, cum[lo + 1] - cum[lo]);
      const t = (d - cum[lo]) / segD;
      const a = poly[lo];
      const b = poly[(lo + 1) % n];
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };

    const res: Array<{ x: number; z: number; tx: number; tz: number; len: number }> = [];
    for (let i = 0; i < count; i++) {
      const d0 = offsetLen + i * step;
      const d1 = offsetLen + (i + 1) * step;
      const p0 = sampleAt(d0);
      const p1 = sampleAt(d1);
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const len = Math.max(0.15, Math.hypot(dx, dz));
      res.push({
        x: (p0.x + p1.x) * 0.5,
        z: (p0.z + p1.z) * 0.5,
        tx: dx / len,
        tz: dz / len,
        len,
      });
    }
    return res;
  }

  /** Concave-safe 2D Ear-Clipping Polygon Triangulator (handles S-curves, kidneys, L-shapes cleanly!) */
  private triangulatePolygon2D(pts: Array<{ x: number; z: number }>): number[] {
    const n = pts.length;
    if (n < 3) return [];
    const idxList: number[] = [];
    for (let i = 0; i < n; i++) idxList.push(i);

    const cross = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) =>
      (bx - ax) * (cz - az) - (bz - az) * (cx - ax);

    const pointInTri = (px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => {
      const c1 = cross(ax, az, bx, bz, px, pz);
      const c2 = cross(bx, bz, cx, cz, px, pz);
      const c3 = cross(cx, cz, ax, az, px, pz);
      return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
    };

    const tris: number[] = [];
    let guard = 0;
    while (idxList.length > 3 && guard < n * n + 20) {
      guard++;
      let earFound = false;
      const m = idxList.length;
      for (let i = 0; i < m; i++) {
        const iPrev = idxList[(i - 1 + m) % m];
        const iCurr = idxList[i];
        const iNext = idxList[(i + 1) % m];
        const a = pts[iPrev], b = pts[iCurr], c = pts[iNext];
        if (cross(a.x, a.z, b.x, b.z, c.x, c.z) <= 1e-6) continue;

        let containsOther = false;
        for (let j = 0; j < m; j++) {
          const k = idxList[j];
          if (k === iPrev || k === iCurr || k === iNext) continue;
          const p = pts[k];
          if (pointInTri(p.x, p.z, a.x, a.z, b.x, b.z, c.x, c.z)) {
            containsOther = true;
            break;
          }
        }
        if (!containsOther) {
          tris.push(iPrev, iCurr, iNext);
          idxList.splice(i, 1);
          earFound = true;
          break;
        }
      }
      if (!earFound) break;
    }
    if (idxList.length === 3) {
      tris.push(idxList[0], idxList[1], idxList[2]);
    }
    return tris;
  }

  // ── 4. PROCEDURAL STACKED RAILWAY SLEEPER & CROWNED SOIL GEOMETRY ──────────
  /**
   * Samples curved sleeper segments along a closed polyline, returning 5 curved sub-stations per sleeper
   * so corner & curved sleepers bend smoothly around every rounded corner (zero jagged polygon corners!)
   */
  private sampleCurvedSleeperSegments(
    poly: Array<{ x: number; z: number }>,
    segLen: number,
    offsetLen = 0,
    subSteps = 5
  ): Array<{ stations: Array<{ x: number; z: number; tx: number; tz: number; s: number }>; len: number }> {
    const n = poly.length;
    if (n < 3) return [];
    const cum: number[] = [0];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      total += Math.hypot(b.x - a.x, b.z - a.z);
      cum.push(total);
    }
    if (total < 0.5) return [];
    const count = Math.max(4, Math.round(total / Math.max(0.32, segLen)));
    const step = total / count;

    const sampleAt = (dist: number): { x: number; z: number } => {
      const d = ((dist % total) + total) % total;
      let lo = 0, hi = n - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid + 1] < d) lo = mid + 1;
        else hi = mid;
      }
      const segD = Math.max(1e-6, cum[lo + 1] - cum[lo]);
      const t = (d - cum[lo]) / segD;
      const a = poly[lo];
      const b = poly[(lo + 1) % n];
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    };

    const res: Array<{ stations: Array<{ x: number; z: number; tx: number; tz: number; s: number }>; len: number }> = [];
    const halfGap = Math.min(0.006, step * 0.015);
    const eps = Math.max(0.02, step * 0.05);
    for (let i = 0; i < count; i++) {
      const dStart = offsetLen + i * step + halfGap;
      const dEnd = offsetLen + (i + 1) * step - halfGap;
      const span = Math.max(0.12, dEnd - dStart);
      const stations: Array<{ x: number; z: number; tx: number; tz: number; s: number }> = [];
      for (let k = 0; k <= subSteps; k++) {
        const frac = k / subSteps;
        const d = dStart + frac * span;
        const p = sampleAt(d);
        const pPrev = sampleAt(d - eps);
        const pNext = sampleAt(d + eps);
        const dx = pNext.x - pPrev.x;
        const dz = pNext.z - pPrev.z;
        const tLen = Math.max(1e-6, Math.hypot(dx, dz));
        stations.push({ x: p.x, z: p.z, tx: dx / tLen, tz: dz / tLen, s: frac * span });
      }
      res.push({ stations, len: span });
    }
    return res;
  }

  /** Appends one curved, rounded-edge railway sleeper swept smoothly along spline stations (seamless rounded corners!). */
  private appendCurvedSleeper(
    positions: number[],
    normals: number[],
    uvs: number[],
    indices: number[],
    stations: Array<{ x: number; z: number; tx: number; tz: number; s: number }>,
    cy: number,
    height: number,
    depth: number,
    seed: number,
    jitter: number,
    edgeRoundness = 0.45
  ): void {
    const hRand = (k: number) => {
      const v = Math.sin(seed * 91.7 + k * 37.3) * 43758.5453;
      return (v - Math.floor(v)) - 0.5;
    };
    const halfD = depth * 0.5;
    const halfH = height * 0.5;
    const maxR = Math.min(halfH, halfD) * 0.42;
    const rad = Math.max(0.002, maxR * Math.max(0, Math.min(1, edgeRoundness)));
    const yOff = hRand(1) * 0.006 * jitter;
    const dOff = hRand(2) * 0.008 * jitter;
    const uShift = (seed * 0.37) % 1.0;

    // 16-point rounded-rectangle cross-section profile
    const prof: Array<[number, number, number]> = [];
    const corners: Array<{ cd: number; ch: number; a0: number; a1: number; v0: number; v1: number }> = [
      { cd: halfD - rad, ch: -halfH + rad, a0: -Math.PI * 0.5, a1: 0, v0: 0.96, v1: 0.04 },
      { cd: halfD - rad, ch: halfH - rad, a0: 0, a1: Math.PI * 0.5, v0: 0.46, v1: 0.54 },
      { cd: -halfD + rad, ch: halfH - rad, a0: Math.PI * 0.5, a1: Math.PI, v0: 0.96, v1: 0.46 },
      { cd: -halfD + rad, ch: -halfH + rad, a0: Math.PI, a1: Math.PI * 1.5, v0: 0.04, v1: 0.54 },
    ];
    const arcSteps = edgeRoundness > 0.08 ? 3 : 1;
    for (const c of corners) {
      for (let s = 0; s <= arcSteps; s++) {
        const t = s / arcSteps;
        const ang = c.a0 + (c.a1 - c.a0) * t;
        prof.push([c.cd + Math.cos(ang) * rad, c.ch + Math.sin(ang) * rad, c.v0 + (c.v1 - c.v0) * t]);
      }
    }

    const pCount = prof.length;
    const stCount = stations.length;

    const ptAt = (st: { x: number; z: number; tx: number; tz: number }, d: number, h: number): [number, number, number] => {
      const nx = -st.tz;
      const nz = st.tx;
      return [st.x + nx * (d + dOff), cy + h + yOff, st.z + nz * (d + dOff)];
    };

    // 1. Swept longitudinal curved faces across all spline stations
    for (let k = 0; k < stCount - 1; k++) {
      const st0 = stations[k];
      const st1 = stations[k + 1];
      const u0 = uShift + st0.s * 0.85;
      const u1 = uShift + st1.s * 0.85;
      const nxMid = -(st0.tz + st1.tz) * 0.5;
      const nzMid = (st0.tx + st1.tx) * 0.5;
      const nLen = Math.max(1e-6, Math.hypot(nxMid, nzMid));
      const nx = nxMid / nLen;
      const nz = nzMid / nLen;

      for (let i = 0; i < pCount; i++) {
        const a = prof[i];
        const b = prof[(i + 1) % pCount];
        const v0 = ptAt(st0, a[0], a[1]);
        const v1 = ptAt(st1, a[0], a[1]);
        const v2 = ptAt(st1, b[0], b[1]);
        const v3 = ptAt(st0, b[0], b[1]);

        const ed = b[0] - a[0];
        const eh = b[1] - a[1];
        const elen = Math.max(1e-6, Math.hypot(ed, eh));
        const fnD = eh / elen;
        const fnH = -ed / elen;
        const wnx = nx * fnD;
        const wny = fnH;
        const wnz = nz * fnD;

        const baseIdx = positions.length / 3;
        positions.push(...v0, ...v1, ...v2, ...v3);
        normals.push(wnx, wny, wnz, wnx, wny, wnz, wnx, wny, wnz, wnx, wny, wnz);
        uvs.push(u0, a[2], u1, a[2], u1, b[2], u0, b[2]);
        indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
      }
    }

    // 2. End-grain caps at start (stations[0]) and end (stations[stCount - 1])
    for (const isEnd of [false, true]) {
      const st = isEnd ? stations[stCount - 1] : stations[0];
      const side = isEnd ? 1 : -1;
      const center = ptAt(st, 0, 0);
      const cIdx = positions.length / 3;
      positions.push(...center);
      normals.push(st.tx * side, 0, st.tz * side);
      uvs.push(0.5, 0.5);
      for (let i = 0; i < pCount; i++) {
        const pt = prof[i];
        const w = ptAt(st, pt[0], pt[1]);
        positions.push(...w);
        normals.push(st.tx * side, 0, st.tz * side);
        uvs.push(0.5 + pt[0] * 1.4, 0.5 + pt[1] * 1.4);
      }
      for (let i = 0; i < pCount; i++) {
        const nIdx = (i + 1) % pCount;
        if (side > 0) indices.push(cIdx, cIdx + 1 + i, cIdx + 1 + nIdx);
        else indices.push(cIdx, cIdx + 1 + nIdx, cIdx + 1 + i);
      }
    }
  }

  /** Appends one chamfered/beveled heavy wooden railway sleeper block with grain-aligned world UVs! */
  private appendChamferedSleeper(
    positions: number[],
    normals: number[],
    uvs: number[],
    indices: number[],
    cx: number,
    cy: number,
    cz: number,
    tx: number,
    tz: number,
    len: number,
    height: number,
    depth: number,
    seed: number,
    jitter: number,
    edgeRoundness = 0.45
  ): void {
    // Subtle natural hand-laid variation (never sterile CG!)
    const hRand = (k: number) => {
      const v = Math.sin(seed * 91.7 + k * 37.3) * 43758.5453;
      return (v - Math.floor(v)) - 0.5;
    };
    const nx = -tz;
    const nz = tx;
    const halfL = len * 0.5 + 0.012; // tiny overlap at curves so there are never daylight gaps!
    const halfD = depth * 0.5;
    const halfH = height * 0.5;
    // Rounded-edge corner radius driven by sleeperEdgeRoundness (0 = sharp sawn timber, 1 = heavily rounded weathered sleeper!)
    const maxR = Math.min(halfH, halfD) * 0.42;
    const rad = Math.max(0.002, maxR * Math.max(0, Math.min(1, edgeRoundness)));
    const yOff = hRand(1) * 0.007 * jitter;
    const dOff = hRand(2) * 0.009 * jitter;
    const uShift = (seed * 0.37) % 1.0;

    // Smooth 16-point rounded-rectangle cross-section profile (4 arc corners x 4 pts each!)
    // Top/Bottom faces map cleanly to Top Plank half (v: 0.52..0.98); Side faces map to Side Plank half (v: 0.02..0.48)!
    const prof: Array<[number, number, number]> = [];
    const corners: Array<{ cd: number; ch: number; a0: number; a1: number; v0: number; v1: number }> = [
      { cd: halfD - rad, ch: -halfH + rad, a0: -Math.PI * 0.5, a1: 0, v0: 0.96, v1: 0.04 },
      { cd: halfD - rad, ch: halfH - rad, a0: 0, a1: Math.PI * 0.5, v0: 0.46, v1: 0.54 },
      { cd: -halfD + rad, ch: halfH - rad, a0: Math.PI * 0.5, a1: Math.PI, v0: 0.96, v1: 0.46 },
      { cd: -halfD + rad, ch: -halfH + rad, a0: Math.PI, a1: Math.PI * 1.5, v0: 0.04, v1: 0.54 },
    ];
    const arcSteps = edgeRoundness > 0.08 ? 3 : 1;
    for (const c of corners) {
      for (let s = 0; s <= arcSteps; s++) {
        const t = s / arcSteps;
        const ang = c.a0 + (c.a1 - c.a0) * t;
        const pd = c.cd + Math.cos(ang) * rad;
        const ph = c.ch + Math.sin(ang) * rad;
        const pv = c.v0 + (c.v1 - c.v0) * t;
        prof.push([pd, ph, pv]);
      }
    }

    const toWorld = (l: number, d: number, h: number): [number, number, number] => [
      cx + tx * l + nx * (d + dOff),
      cy + h + yOff,
      cz + tz * l + nz * (d + dOff),
    ];

    // 1. Longitudinal beveled faces (grain runs strictly along sleeper length!)
    const pCount = prof.length;
    for (let i = 0; i < pCount; i++) {
      const a = prof[i];
      const b = prof[(i + 1) % pCount];
      const v0 = toWorld(-halfL, a[0], a[1]);
      const v1 = toWorld(halfL, a[0], a[1]);
      const v2 = toWorld(halfL, b[0], b[1]);
      const v3 = toWorld(-halfL, b[0], b[1]);

      // Outward face normal from cross-section edge
      const ed = b[0] - a[0];
      const eh = b[1] - a[1];
      const elen = Math.max(1e-6, Math.hypot(ed, eh));
      const fnD = eh / elen;
      const fnH = -ed / elen;
      const wnx = nx * fnD;
      const wny = fnH;
      const wnz = nz * fnD;

      const baseIdx = positions.length / 3;
      positions.push(...v0, ...v1, ...v2, ...v3);
      normals.push(wnx, wny, wnz, wnx, wny, wnz, wnx, wny, wnz, wnx, wny, wnz);
      const uLen = len * 0.85;
      uvs.push(uShift, a[2], uShift + uLen, a[2], uShift + uLen, b[2], uShift, b[2]);
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
    }

    // 2. End-grain caps (-halfL and +halfL)
    for (const side of [-1, 1]) {
      const center = toWorld(side * halfL, 0, 0);
      const cIdx = positions.length / 3;
      positions.push(...center);
      normals.push(tx * side, 0, tz * side);
      uvs.push(0.5, 0.5);
      for (let i = 0; i < pCount; i++) {
        const pt = prof[i];
        const w = toWorld(side * halfL, pt[0], pt[1]);
        positions.push(...w);
        normals.push(tx * side, 0, tz * side);
        uvs.push(0.5 + pt[0] * 1.4, 0.5 + pt[1] * 1.4);
      }
      for (let i = 0; i < pCount; i++) {
        const nIdx = (i + 1) % pCount;
        if (side > 0) {
          indices.push(cIdx, cIdx + 1 + i, cIdx + 1 + nIdx);
        } else {
          indices.push(cIdx, cIdx + 1 + nIdx, cIdx + 1 + i);
        }
      }
    }
  }

  private disposeBedVisuals(bed: FlowerBedInstance, disposeMats: boolean): void {
    if (bed.sleeperMesh) { bed.sleeperMesh.dispose(); bed.sleeperMesh = null; }
    if (bed.soilMesh) { bed.soilMesh.dispose(); bed.soilMesh = null; }
    if (bed.splineRibbon) { bed.splineRibbon.dispose(); bed.splineRibbon = null; }
    for (const m of bed.handleMeshes) m.dispose();
    bed.handleMeshes = [];
    for (const l of bed.handleLines) l.dispose();
    bed.handleLines = [];
    if (disposeMats) {
      if (bed.sleeperMatRes) {
        bed.sleeperMatRes.dynTex.dispose();
        bed.sleeperMatRes.normTex.dispose();
        bed.sleeperMatRes.roughTex?.dispose();
        bed.sleeperMatRes.mat.dispose();
        bed.sleeperMatRes = null;
      }
      if (bed.soilMatRes) {
        bed.soilMatRes.dynTex.dispose();
        bed.soilMatRes.normTex.dispose();
        bed.soilMatRes.roughTex?.dispose();
        bed.soilMatRes.mat.dispose();
        bed.soilMatRes = null;
      }
    }
  }

  public rebuildBedGeometry(bed: FlowerBedInstance, rebuildMaterials = false): void {
    this.disposeBedVisuals(bed, rebuildMaterials);
    const p = bed.params;

    // 1. Ensure Photographic PBR + POM Materials (from SuperDuperMaterialSystem!)
    if (!bed.sleeperMatRes) {
      bed.sleeperMatRes = this.superDuperMats.createStandaloneSleeperMaterial(p.sleeperPreset, {
        uvScale: 1.0,
        pomDepth: p.sleeperPomDepth ?? 0.045,
        bumpDepth: p.sleeperBumpDepth ?? 1.45,
      });
    }
    if (!bed.soilMatRes) {
      bed.soilMatRes = this.superDuperMats.createStandaloneSoilMaterial(p.soilPreset, {
        uvScale: 1.0,
        pomDepth: p.soilPomDepth ?? 0.075,
        moisture: p.soilMoisture ?? 0.28,
        bumpDepth: p.soilBumpDepth ?? 1.45,
      });
    }

    // 2. Sample smooth closed Cubic Bezier spline
    const rawPoly = this.sampleClosedBezier(bed.nodes, p.curveRoundness, 16);
    const poly = this.ensureCCW(rawPoly);
    if (poly.length < 3) return;

    // 3. Build Stacked Running-Bond Chamfered Wooden Railway Sleeper Border (1 single merged mesh!)
    const totalH = Math.max(0.16, p.borderHeightCm / 100);
    const tiers = Math.max(1, Math.min(4, Math.round(totalH / 0.19)));
    const tierH = totalH / tiers;

    const sPos: number[] = [];
    const sNorm: number[] = [];
    const sUv: number[] = [];
    const sIdx: number[] = [];

    for (let t = 0; t < tiers; t++) {
      const cy = tierH * (t + 0.5);
      const stagger = t % 2 === 1 ? p.sleeperLengthM * 0.5 : 0;
      const curvedSegs = this.sampleCurvedSleeperSegments(poly, p.sleeperLengthM, stagger, 5);
      for (let i = 0; i < curvedSegs.length; i++) {
        this.appendCurvedSleeper(
          sPos, sNorm, sUv, sIdx,
          curvedSegs[i].stations,
          cy, tierH * 0.985, p.sleeperDepthM,
          t * 101 + i * 7 + 1,
          p.organicJitter,
          p.sleeperEdgeRoundness ?? 0.45
        );
      }
    }

    const sleeperMesh = new Mesh(`Sleeper_Border_${bed.id}`, this.scene);
    const sVd = new VertexData();
    sVd.positions = sPos;
    sVd.normals = sNorm;
    sVd.uvs = sUv;
    sVd.indices = sIdx;
    sVd.applyToMesh(sleeperMesh, false);
    sleeperMesh.parent = bed.root;
    sleeperMesh.material = bed.sleeperMatRes.mat;
    sleeperMesh.receiveShadows = true;
    sleeperMesh.isPickable = true;
    sleeperMesh.checkCollisions = true;
    sleeperMesh.metadata = {
      archType: 'superDuperFlowerBed',
      flowerBedId: bed.id,
      part: 'sleepers',
      label: 'Super Duper Flower Bed (Railway Sleepers)',
    };
    bed.sleeperMesh = sleeperMesh;

    // 4. Build Inset Triangulated Rich Dark Soil Bed Mesh (concave-safe + subtle center crown!)
    const soilPoly = this.resampleByArcLength(poly, 0.35, 0).map((seg) => {
      // Inward normal for CCW polygon in XZ: (-tz, tx) points right/outward or left/inward depending on Y-up handedness;
      // Let's verify: for CCW in (x,z), edge (dx,dz) has left-inward normal (-dz, dx).
      const inX = -seg.tz;
      const inZ = seg.tx;
      const inset = p.sleeperDepthM * 0.38;
      return { x: seg.x + inX * inset, z: seg.z + inZ * inset };
    });

    const soilBaseY = Math.max(0.06, totalH * p.soilFillFrac);
    const soilTris = this.triangulatePolygon2D(soilPoly);
    if (soilTris.length >= 3) {
      // Compute polygon centroid for gentle organic soil mounding!
      let cx = 0, cz = 0;
      for (const pt of soilPoly) { cx += pt.x; cz += pt.z; }
      cx /= soilPoly.length;
      cz /= soilPoly.length;
      let maxR = 0.5;
      for (const pt of soilPoly) maxR = Math.max(maxR, Math.hypot(pt.x - cx, pt.z - cz));

      // Smooth flat/gently-mounded soil surface (ZERO sharp per-triangle pyramid spikes!)
      const gPos: number[] = [];
      const gNorm: number[] = [];
      const gUv: number[] = [];
      const gIdx: number[] = [];

      const smoothY = (px: number, pz: number) => {
        if (p.soilCrownM <= 0.001) return soilBaseY;
        const dFrac = Math.max(0, 1 - Math.hypot(px - cx, pz - cz) / maxR);
        return soilBaseY + p.soilCrownM * dFrac * dFrac;
      };

      for (const pt of soilPoly) {
        gPos.push(pt.x, soilBaseY, pt.z);
        gNorm.push(0, 1, 0);
        gUv.push(pt.x / 1.35, pt.z / 1.35);
      }
      if (p.soilCrownM > 0.004) {
        // Gentle smooth radial dome using shared midpoint vertices (zero faceted spikes!)
        const edgeCache = new Map<string, number>();
        const getMid = (i0: number, i1: number): number => {
          const key = i0 < i1 ? `${i0}_${i1}` : `${i1}_${i0}`;
          const existing = edgeCache.get(key);
          if (existing !== undefined) return existing;
          const ax = gPos[i0 * 3], az = gPos[i0 * 3 + 2];
          const bx = gPos[i1 * 3], bz = gPos[i1 * 3 + 2];
          const mx = (ax + bx) * 0.5;
          const mz = (az + bz) * 0.5;
          const idx = gPos.length / 3;
          gPos.push(mx, smoothY(mx, mz), mz);
          gNorm.push(0, 1, 0);
          gUv.push(mx / 1.35, mz / 1.35);
          edgeCache.set(key, idx);
          return idx;
        };
        for (let t = 0; t < soilTris.length; t += 3) {
          const i0 = soilTris[t], i1 = soilTris[t + 1], i2 = soilTris[t + 2];
          const m01 = getMid(i0, i1);
          const m12 = getMid(i1, i2);
          const m20 = getMid(i2, i0);
          gIdx.push(
            i0, m20, m01,
            i1, m01, m12,
            i2, m12, m20,
            m01, m20, m12
          );
        }
        VertexData.ComputeNormals(gPos, gIdx, gNorm);
      } else {
        for (let t = 0; t < soilTris.length; t += 3) {
          gIdx.push(soilTris[t], soilTris[t + 2], soilTris[t + 1]);
        }
      }
      const soilMesh = new Mesh(`Soil_PBR_${bed.id}`, this.scene);
      const gVd = new VertexData();
      gVd.positions = gPos;
      gVd.normals = gNorm;
      gVd.uvs = gUv;
      gVd.indices = gIdx;
      gVd.applyToMesh(soilMesh, false);
      soilMesh.parent = bed.root;
      soilMesh.material = bed.soilMatRes.mat;
      soilMesh.receiveShadows = true;
      soilMesh.isPickable = true;
      soilMesh.checkCollisions = true;
      soilMesh.metadata = {
        archType: 'superDuperFlowerBed',
        flowerBedId: bed.id,
        part: 'soil',
        label: 'Super Duper Flower Bed (Rich Soil)',
      };
      bed.soilMesh = soilMesh;
    }

    // 5. Build Glowing Cyan Parametric Spline Ribbon & Draggable Bezier Control Handles!
    this.buildSplineOverlay(bed, poly, totalH + 0.045);
    this.setBedHandlesVisible(bed, !this.gameModeActive && this.selectedBedId === bed.id && bed.showHandles);
  }

  private buildSplineOverlay(bed: FlowerBedInstance, poly: Array<{ x: number; z: number }>, yElev: number): void {
    const ribbonPts = poly.map((pt) => new Vector3(pt.x, yElev, pt.z));
    ribbonPts.push(ribbonPts[0].clone());

    const tube = MeshBuilder.CreateTube(
      `SD_FB_SplineRibbon_${bed.id}`,
      { path: ribbonPts, radius: 0.032, tessellation: 8 },
      this.scene
    );
    const ribMat = new StandardMaterial(`SD_FB_RibMat_${bed.id}`, this.scene);
    ribMat.emissiveColor = Color3.FromHexString('#38bdf8');
    ribMat.diffuseColor = Color3.FromHexString('#7dd3fc');
    ribMat.disableLighting = true;
    tube.material = ribMat;
    tube.parent = bed.root;
    tube.isPickable = false;
    tube.renderingGroupId = 1;
    bed.splineRibbon = tube;

    const anchorMat = new StandardMaterial(`SD_FB_AnchorMat_${bed.id}`, this.scene);
    anchorMat.emissiveColor = Color3.FromHexString('#22d3ee');
    anchorMat.disableLighting = true;

    const handleMat = new StandardMaterial(`SD_FB_HandleMat_${bed.id}`, this.scene);
    handleMat.emissiveColor = Color3.FromHexString('#fbbf24');
    handleMat.disableLighting = true;

    const r = Math.max(0.05, bed.params.curveRoundness);
    for (let i = 0; i < bed.nodes.length; i++) {
      const n = bed.nodes[i];
      const anchor = MeshBuilder.CreateSphere(`SD_FB_Node_${bed.id}_${i}`, { diameter: 0.22, segments: 10 }, this.scene);
      anchor.position.set(n.x, yElev + 0.04, n.z);
      anchor.material = anchorMat;
      anchor.parent = bed.root;
      anchor.isPickable = true;
      anchor.renderingGroupId = 2;
      anchor.metadata = { flowerBedHandle: true, flowerBedId: bed.id, nodeIdx: i, handleKind: 'anchor' };
      bed.handleMeshes.push(anchor);

      // In & Out Bezier Tangent Handles!
      const inPos = new Vector3(n.x + n.inX * r, yElev + 0.04, n.z + n.inZ * r);
      const outPos = new Vector3(n.x + n.outX * r, yElev + 0.04, n.z + n.outZ * r);

      const hIn = MeshBuilder.CreateSphere(`SD_FB_In_${bed.id}_${i}`, { diameter: 0.13, segments: 8 }, this.scene);
      hIn.position.copyFrom(inPos);
      hIn.material = handleMat;
      hIn.parent = bed.root;
      hIn.isPickable = true;
      hIn.renderingGroupId = 2;
      hIn.metadata = { flowerBedHandle: true, flowerBedId: bed.id, nodeIdx: i, handleKind: 'in' };
      bed.handleMeshes.push(hIn);

      const hOut = MeshBuilder.CreateSphere(`SD_FB_Out_${bed.id}_${i}`, { diameter: 0.13, segments: 8 }, this.scene);
      hOut.position.copyFrom(outPos);
      hOut.material = handleMat;
      hOut.parent = bed.root;
      hOut.isPickable = true;
      hOut.renderingGroupId = 2;
      hOut.metadata = { flowerBedHandle: true, flowerBedId: bed.id, nodeIdx: i, handleKind: 'out' };
      bed.handleMeshes.push(hOut);

      const hLine = MeshBuilder.CreateLines(
        `SD_FB_HLine_${bed.id}_${i}`,
        { points: [inPos, anchor.position.clone(), outPos] },
        this.scene
      );
      hLine.color = Color3.FromHexString('#fde68a');
      hLine.parent = bed.root;
      hLine.isPickable = false;
      hLine.renderingGroupId = 2;
      bed.handleLines.push(hLine);
    }
  }

  private setBedHandlesVisible(bed: FlowerBedInstance, visible: boolean): void {
    if (bed.splineRibbon) bed.splineRibbon.isVisible = visible;
    for (const m of bed.handleMeshes) {
      m.isVisible = visible;
      m.isPickable = visible;
    }
    for (const l of bed.handleLines) l.isVisible = visible;
  }

  // ── 5. INTERACTIVE 3D HANDLE DRAGGING & CLICK-TO-DRAW SPLINE MODE ──────────
  private raycastXZPlane(yLevel: number): Vector3 | null {
    const cam: Camera | null = this.scene.activeCamera;
    if (!cam) return null;
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, null, cam);
    if (Math.abs(ray.direction.y) < 1e-5) return null;
    const t = (yLevel - ray.origin.y) / ray.direction.y;
    if (t < 0 || t > 500) return null;
    return ray.origin.add(ray.direction.scale(t));
  }

  private installPointerInteractions(): void {
    this.pointerObs = this.scene.onPointerObservable.add((pi) => {
      // Strictly non-editable in Game Mode!
      if (this.gameModeActive) return;

      // A0. Live Ghost Preset Placement Mode (hover anywhere in 3D & click to place chosen Square/Rect/S-Curve/Kidney!)
      if (this.drawModeActive && this.placePresetShape) {
        const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.isPickable && !m.metadata?.flowerBedHandle && m !== this.placeGhostMesh);
        const pt = pick?.hit && pick.pickedPoint ? pick.pickedPoint.clone() : this.raycastXZPlane(0);
        if (pt && this.placeGhostMesh) {
          this.placeGhostMesh.position.set(pt.x, pt.y + 0.08, pt.z);
          this.placeGhostMesh.rotation.y = this.placePresetYaw;
          this.placeGhostMesh.isVisible = true;
        }
        if (pi.type === PointerEventTypes.POINTERDOWN && pi.event.button === 0 && pt) {
          const shape = this.placePresetShape;
          const yaw = this.placePresetYaw;
          this.stopDrawMode();
          const mesh = this.spawnFlowerBed(pt.x, pt.z, shape, undefined, undefined, undefined, yaw);
          const bedId = this.getBedIdFromMesh(mesh);
          this.onSelectBedMesh?.(mesh);
          if (bedId) this.openDraggablePie(bedId);
          this.onStatusToast?.(`🌺 Placed ${shape.replace('_', ' ')} Flower Bed! Drag any cyan node or gold Bezier handle to customize.`);
        }
        return;
      }

      // A. Interactive Click-to-Draw Custom Flower Bed Spline Mode
      if (this.drawModeActive && pi.type === PointerEventTypes.POINTERDOWN && pi.event.button === 0) {
        const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.isPickable && !m.metadata?.flowerBedHandle);
        let pt: Vector3 | null = null;
        if (pick?.hit && pick.pickedPoint) {
          pt = pick.pickedPoint.clone();
        } else {
          pt = this.raycastXZPlane(0);
        }
        if (!pt) return;

        // If user clicks near first node with >=3 points, auto-close and generate the Flower Bed!
        if (this.drawPoints.length >= 3) {
          const first = this.drawPoints[0];
          if (Math.hypot(pt.x - first.x, pt.z - first.z) < 0.75) {
            this.finishDrawMode();
            return;
          }
        }
        this.drawPoints.push({ x: pt.x, z: pt.z, y: pt.y });
        this.rebuildDrawPreview();
        return;
      }

      // B. Dragging Bezier Control Anchor or Tangent Handle in 3D!
      if (pi.type === PointerEventTypes.POINTERDOWN && pi.event.button === 0) {
        const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => !!m.metadata?.flowerBedHandle);
        if (pick?.hit && pick.pickedMesh?.metadata?.flowerBedHandle) {
          const md = pick.pickedMesh.metadata;
          this.draggingHandle = {
            bedId: String(md.flowerBedId),
            nodeIdx: Number(md.nodeIdx),
            kind: md.handleKind as 'anchor' | 'in' | 'out',
          };
          this.onCameraLock?.(true);
        }
      } else if (pi.type === PointerEventTypes.POINTERMOVE && this.draggingHandle) {
        const bed = this.beds.get(this.draggingHandle.bedId);
        if (!bed) return;
        const hit = this.raycastXZPlane(bed.root.position.y + bed.params.borderHeightCm / 100);
        if (!hit) return;

        // Convert world XZ into bed local XZ (accounting for bed root position & Y rotation!)
        const dx = hit.x - bed.root.position.x;
        const dz = hit.z - bed.root.position.z;
        const c = Math.cos(-bed.root.rotation.y);
        const s = Math.sin(-bed.root.rotation.y);
        const lx = dx * c - dz * s;
        const lz = dx * s + dz * c;

        const node = bed.nodes[this.draggingHandle.nodeIdx];
        if (!node) return;
        const r = Math.max(0.15, bed.params.curveRoundness);
        if (this.draggingHandle.kind === 'anchor') {
          node.x = lx;
          node.z = lz;
        } else if (this.draggingHandle.kind === 'in') {
          node.inX = (lx - node.x) / r;
          node.inZ = (lz - node.z) / r;
          if (!pi.event.shiftKey) {
            node.outX = -node.inX;
            node.outZ = -node.inZ;
          }
        } else {
          node.outX = (lx - node.x) / r;
          node.outZ = (lz - node.z) / r;
          if (!pi.event.shiftKey) {
            node.inX = -node.outX;
            node.inZ = -node.outZ;
          }
        }
        this.rebuildBedGeometry(bed, false);
      } else if (pi.type === PointerEventTypes.POINTERUP && this.draggingHandle) {
        this.draggingHandle = null;
        this.onCameraLock?.(false);
        this.onChanged?.();
      }
    });
  }

  public startDrawMode(quickSpawnCenter?: { x: number; z: number }): void {
    this.stopDrawMode();
    this.drawModeActive = true;
    this.drawPoints = [];
    const hud = document.createElement('div');
    hud.id = 'sdFlowerBedDrawHud';
    hud.style.cssText =
      'position:fixed;top:96px;left:50%;transform:translateX(-50%);z-index:9700;padding:8px 14px;border-radius:10px;background:rgba(15,23,42,0.95);border:1.5px solid #22d3ee;color:#f8fafc;display:flex;align-items:center;gap:8px;font-size:11px;box-shadow:0 8px 24px rgba(0,0,0,0.55);flex-wrap:wrap;';
    hud.innerHTML = `<span style="color:#67e8f9;font-weight:800">🌺 FLOWER BED PRODUCER</span><span>Click points on the ground to draw your Bezier shape (or pick a starter):</span>`;
    const btnDone = document.createElement('button');
    btnDone.type = 'button';
    btnDone.className = 'chip-btn accent-cyan';
    btnDone.textContent = '✓ Generate Bed';
    btnDone.addEventListener('click', () => this.finishDrawMode());
    hud.appendChild(btnDone);

    const startGhostPlacement = (shape: FlowerBedShapePreset) => {
      this.placePresetShape = shape;
      this.placePresetYaw = 0;
      this.drawPoints = [];
      for (const m of this.drawPreviewMeshes) m.dispose();
      this.drawPreviewMeshes = [];
      if (this.placeGhostMesh) { this.placeGhostMesh.dispose(); this.placeGhostMesh = null; }

      const isSharpRect = shape === 'square' || shape === 'rectangle_wide' || shape === 'rectangle_long';
      const nodes = SuperDuperFlowerBedSystem.buildPresetNodes(shape);
      const poly = this.sampleClosedBezier(nodes, isSharpRect ? 0.0 : 0.8, 12);
      const pts3 = poly.map((p) => new Vector3(p.x, 0, p.z));
      if (pts3.length > 0) pts3.push(pts3[0].clone());
      const ghost = MeshBuilder.CreateTube(
        'SD_FB_PlaceGhost',
        { path: pts3, radius: 0.06, tessellation: 8 },
        this.scene
      );
      const gMat = new StandardMaterial('SD_FB_PlaceGhostMat', this.scene);
      gMat.emissiveColor = Color3.FromHexString('#22d3ee');
      gMat.disableLighting = true;
      gMat.alpha = 0.92;
      ghost.material = gMat;
      ghost.isPickable = false;
      ghost.isVisible = false;
      ghost.renderingGroupId = 2;
      this.placeGhostMesh = ghost;
      this.onStatusToast?.(`📍 Move cursor over ground/patio and CLICK to place "${shape.replace('_', ' ')}" Flower Bed! (Click ↻ Rotate 45° to orient)`);
    };
    const mkQuick = (lbl: string, sh: FlowerBedShapePreset) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip-btn'; b.style.fontSize = '10px';
      b.textContent = lbl;
      b.addEventListener('click', () => startGhostPlacement(sh));
      return b;
    };
    hud.appendChild(mkQuick('+ Square', 'square'));
    hud.appendChild(mkQuick('+ Wide Rect', 'rectangle_wide'));
    hud.appendChild(mkQuick('+ Long Rect', 'rectangle_long'));
    hud.appendChild(mkQuick('+ S-Curve', 's_curve'));
    hud.appendChild(mkQuick('+ Kidney', 'kidney'));
    hud.appendChild(mkQuick('+ Rounded', 'rounded_rect'));
    const rotBtn = document.createElement('button');
    rotBtn.type = 'button'; rotBtn.className = 'chip-btn accent-cyan'; rotBtn.style.fontSize = '10px';
    rotBtn.textContent = '↻ 45°';
    rotBtn.title = 'Rotate placement ghost by 45°';
    rotBtn.addEventListener('click', () => {
      this.placePresetYaw += Math.PI * 0.25;
      if (this.placeGhostMesh) this.placeGhostMesh.rotation.y = this.placePresetYaw;
    });
    hud.appendChild(rotBtn);
    void quickSpawnCenter;

    const btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.className = 'chip-btn';
    btnCancel.textContent = '✕ Cancel';
    btnCancel.addEventListener('click', () => this.stopDrawMode());
    hud.appendChild(btnCancel);
    document.body.appendChild(hud);
    this.drawHudEl = hud;
    this.onStatusToast?.('🌺 Flower Bed Producer: Click points on the ground to draw your Bezier spline (nothing is placed until you generate!).');
  }

  private rebuildDrawPreview(): void {
    for (const m of this.drawPreviewMeshes) m.dispose();
    this.drawPreviewMeshes = [];
    if (this.drawPoints.length === 0) return;

    const dotMat = new StandardMaterial(`SD_FB_DrawDotMat_${Date.now()}`, this.scene);
    dotMat.emissiveColor = Color3.FromHexString('#22d3ee');
    dotMat.disableLighting = true;

    const pts3: Vector3[] = [];
    for (let i = 0; i < this.drawPoints.length; i++) {
      const p = this.drawPoints[i];
      const sp = MeshBuilder.CreateSphere(`SD_FB_DrawPt_${i}`, { diameter: i === 0 ? 0.32 : 0.22 }, this.scene);
      sp.position.set(p.x, p.y + 0.14, p.z);
      sp.material = dotMat;
      sp.isPickable = false;
      sp.renderingGroupId = 2;
      this.drawPreviewMeshes.push(sp);
      pts3.push(sp.position.clone());
    }
    if (pts3.length >= 2) {
      const line = MeshBuilder.CreateLines('SD_FB_DrawLine', { points: pts3 }, this.scene);
      line.color = Color3.FromHexString('#38bdf8');
      line.isPickable = false;
      line.renderingGroupId = 2;
      this.drawPreviewMeshes.push(line);
    }
  }

  public finishDrawMode(): void {
    const pts = [...this.drawPoints];
    this.stopDrawMode();
    if (pts.length < 3) {
      this.onStatusToast?.('Need at least 3 points to create a closed Flower Bed spline.');
      return;
    }
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p.x; cz += p.z; }
    cx /= pts.length;
    cz /= pts.length;
    const localPts: Array<[number, number]> = pts.map((p) => [p.x - cx, p.z - cz]);
    const nodes = SuperDuperFlowerBedSystem.computeAutoSmoothNodes(localPts, 0.32);
    const mesh = this.spawnFlowerBed(cx, cz, 's_curve', nodes);
    this.onSelectBedMesh?.(mesh);
    this.onStatusToast?.('🌺 Super Duper Flower Bed generated! Drag any cyan node or gold Bezier handle to sculpt live.');
  }

  public stopDrawMode(): void {
    this.drawModeActive = false;
    this.placePresetShape = null;
    this.placePresetYaw = 0;
    if (this.placeGhostMesh) {
      this.placeGhostMesh.dispose();
      this.placeGhostMesh = null;
    }
    this.drawPoints = [];
    for (const m of this.drawPreviewMeshes) m.dispose();
    this.drawPreviewMeshes = [];
    if (this.drawHudEl) {
      this.drawHudEl.remove();
      this.drawHudEl = null;
    }
  }

  private addNodeToBed(bed: FlowerBedInstance): void {
    // Split the longest edge with a smooth midpoint node
    let bestI = 0;
    let bestD = -1;
    const n = bed.nodes.length;
    for (let i = 0; i < n; i++) {
      const a = bed.nodes[i];
      const b = bed.nodes[(i + 1) % n];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d > bestD) { bestD = d; bestI = i; }
    }
    const a = bed.nodes[bestI];
    const b = bed.nodes[(bestI + 1) % n];
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const tx = (b.x - a.x) * 0.25;
    const tz = (b.z - a.z) * 0.25;
    bed.nodes.splice(bestI + 1, 0, { x: mx, z: mz, inX: -tx, inZ: -tz, outX: tx, outZ: tz });
    this.rebuildBedGeometry(bed, false);
    this.onChanged?.();
  }

  // ── 6. RIGHT-HAND INSPECTOR & DRAGGABLE ZERO-BLUR PIE MENU ─────────────────
  public closePie(): void {
    if (this.pieEl) {
      this.pieEl.remove();
      this.pieEl = null;
    }
  }

  public openDraggablePie(bedId: string): void {
    const bed = this.beds.get(bedId);
    if (!bed) return;
    this.closePie();
    if (!this.piePos.initialized) {
      this.piePos = { x: Math.round(window.innerWidth * 0.52), y: Math.round(window.innerHeight * 0.50), initialized: true };
    }
    const wrap = document.createElement('div');
    wrap.id = 'sdFlowerBedPieMenu';
    wrap.style.cssText = `position:fixed;left:${this.piePos.x}px;top:${this.piePos.y}px;transform:translate(-50%,-50%);width:440px;height:440px;z-index:9660;pointer-events:none;`;

    // Draggable Center Hub (ZERO blur!)
    const hub = document.createElement('div');
    hub.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:142px;height:142px;border-radius:999px;background:rgba(15,23,42,0.95);border:2px solid #22d3ee;color:#f8fafc;cursor:grab;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;';
    hub.innerHTML = `<span style="font-size:9px;color:#22d3ee;font-weight:800;letter-spacing:0.06em">SUPER DUPER</span><span style="font-size:11px;font-weight:700">🌺 FLOWER BED</span><span style="font-size:9px;color:#94a3b8">✥ Drag to Move</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕ Close';
    closeBtn.style.cssText =
      'margin-top:2px;padding:2px 8px;border-radius:99px;border:1px solid rgba(148,163,184,0.45);background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:9px;cursor:pointer;';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); this.closePie(); });
    hub.appendChild(closeBtn);

    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    hub.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      dragging = true; hub.style.cursor = 'grabbing';
      sx = e.clientX; sy = e.clientY; ox = this.piePos.x; oy = this.piePos.y;
      hub.setPointerCapture(e.pointerId);
    });
    hub.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.piePos.x = Math.max(120, Math.min(window.innerWidth - 120, ox + (e.clientX - sx)));
      this.piePos.y = Math.max(120, Math.min(window.innerHeight - 120, oy + (e.clientY - sy)));
      wrap.style.left = `${this.piePos.x}px`; wrap.style.top = `${this.piePos.y}px`;
    });
    hub.addEventListener('pointerup', () => { dragging = false; hub.style.cursor = 'grab'; });
    wrap.appendChild(hub);

    const p = bed.params;
    const sleepers: Array<SuperDuperSleeperParams['variation']> = ['weathered_oak', 'dark_creosote', 'silvered_driftwood', 'warm_jarrah'];
    const soils: Array<SuperDuperSoilParams['variation']> = ['rich_dark_loam', 'damp_peat', 'bark_mulch', 'highveld_clay'];

    type Pod =
      | { kind: 'cycle'; label: string; value: string; onClick: () => void }
      | { kind: 'range'; label: string; min: number; max: number; step: number; val: number; fmt: (v: number) => string; onChange: (v: number) => void };

    const pods: Pod[] = [
      {
        kind: 'cycle',
        label: 'Sleeper Timber',
        value: p.sleeperPreset.replace('_', ' ').toUpperCase(),
        onClick: () => {
          p.sleeperPreset = sleepers[(sleepers.indexOf(p.sleeperPreset) + 1) % sleepers.length];
          this.rebuildBedGeometry(bed, true);
          this.openDraggablePie(bedId);
        },
      },
      {
        kind: 'cycle',
        label: 'Soil Preset',
        value: p.soilPreset.replace('_', ' ').toUpperCase(),
        onClick: () => {
          p.soilPreset = soils[(soils.indexOf(p.soilPreset) + 1) % soils.length];
          this.rebuildBedGeometry(bed, true);
          this.openDraggablePie(bedId);
        },
      },
      { kind: 'range', label: 'Border Height', min: 20, max: 80, step: 10, val: p.borderHeightCm, fmt: (v) => `${v} cm`, onChange: (v) => { p.borderHeightCm = v; this.rebuildBedGeometry(bed, false); } },
      { kind: 'range', label: 'Curve Roundness', min: 0, max: 1, step: 0.05, val: p.curveRoundness, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.curveRoundness = v; this.rebuildBedGeometry(bed, false); } },
      { kind: 'range', label: 'Sleeper Rounded Edge', min: 0, max: 1, step: 0.05, val: p.sleeperEdgeRoundness ?? 0.45, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.sleeperEdgeRoundness = v; this.rebuildBedGeometry(bed, false); } },
      { kind: 'range', label: 'Sleeper Depth', min: 0.14, max: 0.34, step: 0.02, val: p.sleeperDepthM, fmt: (v) => `${Math.round(v * 100)} cm`, onChange: (v) => { p.sleeperDepthM = v; this.rebuildBedGeometry(bed, false); } },
    ];

    const rad = 158;
    pods.forEach((pod, i) => {
      const ang = (i / pods.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 220 + Math.cos(ang) * rad;
      const y = 220 + Math.sin(ang) * rad;
      const card = document.createElement('div');
      card.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:132px;padding:7px 9px;border-radius:11px;background:rgba(15,23,42,0.94);border:1px solid rgba(34,211,238,0.48);color:#f8fafc;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,0.42);font-size:10px;`;
      if (pod.kind === 'cycle') {
        card.style.cursor = 'pointer';
        card.innerHTML = `<div style="color:#94a3b8;font-size:9px">${pod.label}</div><div style="font-weight:700;color:#6ee7b7;margin-top:2px">${pod.value} ↻</div>`;
        card.addEventListener('click', pod.onClick);
      } else {
        const valSpan = document.createElement('span');
        valSpan.style.cssText = 'color:#22d3ee;font-weight:700';
        valSpan.textContent = pod.fmt(pod.val);
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;margin-bottom:3px;font-size:9.5px';
        head.innerHTML = `<span style="color:#cbd5e1">${pod.label}</span>`;
        head.appendChild(valSpan);
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = String(pod.min); inp.max = String(pod.max); inp.step = String(pod.step); inp.value = String(pod.val);
        inp.style.cssText = 'width:100%;accent-color:#22d3ee;cursor:pointer;';
        inp.addEventListener('input', () => {
          const v = Number(inp.value);
          valSpan.textContent = pod.fmt(v);
          pod.onChange(v);
        });
        card.appendChild(head); card.appendChild(inp);
      }
      wrap.appendChild(card);
    });

    document.body.appendChild(wrap);
    this.pieEl = wrap;
  }

  public renderInspectorControls(bedId: string, container: HTMLElement): boolean {
    const bed = this.beds.get(bedId);
    if (!bed) return false;
    const p = bed.params;
    container.innerHTML = '';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    head.innerHTML = `<span style="font-size:10px;font-weight:800;color:#22d3ee;letter-spacing:0.05em">🌺 SUPER DUPER FLOWER BED</span>`;
    const pieBtn = document.createElement('button');
    pieBtn.type = 'button';
    pieBtn.className = 'chip-btn';
    pieBtn.style.cssText = 'padding:2px 7px;font-size:9px;';
    pieBtn.textContent = '🎛️ Pie';
    pieBtn.addEventListener('click', () => this.openDraggablePie(bedId));
    head.appendChild(pieBtn);
    container.appendChild(head);

    // Quick Shape & Spline Node Action Row
    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px;';
    const mkBtn = (txt: string, cls: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.style.cssText = 'font-size:9.5px;padding:3px 5px;';
      b.textContent = txt; b.addEventListener('click', fn); return b;
    };
    btnRow.appendChild(mkBtn(bed.showHandles ? '🔵 Handles: ON' : '⚪ Handles: OFF', 'chip-btn accent-cyan', () => {
      bed.showHandles = !bed.showHandles;
      this.setBedHandlesVisible(bed, bed.showHandles);
      this.renderInspectorControls(bedId, container);
    }));
    btnRow.appendChild(mkBtn('+ Add Spline Node', 'chip-btn', () => this.addNodeToBed(bed)));
    btnRow.appendChild(mkBtn('✏️ Draw New Spline', 'chip-btn accent-cyan', () => this.startDrawMode()));
    btnRow.appendChild(mkBtn('🗑️ Delete Bed', 'chip-btn', () => this.deleteFlowerBed(bedId)));
    container.appendChild(btnRow);

    const addSelect = (label: string, opts: Array<{ id: string; label: string }>, cur: string, onChange: (v: string) => void) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;font-size:10px;';
      row.innerHTML = `<span style="color:#cbd5e1">${label}</span>`;
      const sel = document.createElement('select');
      sel.style.cssText = 'flex:1;max-width:148px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(34,211,238,0.4);border-radius:6px;padding:3px 5px;font-size:10px;';
      for (const o of opts) {
        const op = document.createElement('option');
        op.value = o.id; op.textContent = o.label;
        if (o.id === cur) op.selected = true;
        sel.appendChild(op);
      }
      sel.addEventListener('change', () => onChange(sel.value));
      row.appendChild(sel);
      container.appendChild(row);
    };

    const addSlider = (label: string, min: number, max: number, step: number, val: number, fmt: (v: number) => string, onChange: (v: number) => void) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin-bottom:5px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px;';
      top.innerHTML = `<span style="color:#cbd5e1">${label}</span>`;
      const vEl = document.createElement('span');
      vEl.style.cssText = 'color:#22d3ee;font-weight:700;';
      vEl.textContent = fmt(val);
      top.appendChild(vEl);
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(val);
      inp.style.cssText = 'width:100%;accent-color:#22d3ee;cursor:pointer;';
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        vEl.textContent = fmt(v);
        onChange(v);
      });
      wrap.appendChild(top); wrap.appendChild(inp);
      container.appendChild(wrap);
    };

    addSelect(
      'Shape Preset',
      [
        { id: 'square', label: 'Architectural Square (90°)' },
        { id: 'rectangle_wide', label: 'Wide Rectangle (90°)' },
        { id: 'rectangle_long', label: 'Long Rectangle (90°)' },
        { id: 'rounded_rect', label: 'Rounded Rectangle' },
        { id: 'l_courtyard', label: 'Courtyard L-Shape' },
        { id: 's_curve', label: 'Organic S-Curve' },
        { id: 'kidney', label: 'Garden Kidney' },
      ],
      's_curve',
      (v) => {
        const sh = v as FlowerBedShapePreset;
        bed.nodes = SuperDuperFlowerBedSystem.buildPresetNodes(sh);
        if (sh === 'square' || sh === 'rectangle_wide' || sh === 'rectangle_long') {
          p.curveRoundness = 0.0;
        } else if (p.curveRoundness < 0.2) {
          p.curveRoundness = 0.8;
        }
        this.rebuildBedGeometry(bed, false);
        this.renderInspectorControls(bedId, container);
        this.onChanged?.();
      }
    );

    addSelect(
      'Sleeper Material',
      [
        { id: 'weathered_oak', label: 'Natural Weathered Oak (Photo)' },
        { id: 'dark_creosote', label: 'Dark Creosote Sleeper' },
        { id: 'silvered_driftwood', label: 'Silvered Driftwood' },
        { id: 'warm_jarrah', label: 'Warm Jarrah Hardwood' },
      ],
      p.sleeperPreset,
      (v) => {
        p.sleeperPreset = v as SuperDuperSleeperParams['variation'];
        this.rebuildBedGeometry(bed, true);
        this.onChanged?.();
      }
    );

    const soilPresetMoisture: Record<SuperDuperSoilParams['variation'], number> = {
      rich_dark_loam: 0.28,
      damp_peat: 0.78,
      bark_mulch: 0.12,
      highveld_clay: 0.04,
    };
    addSelect(
      'Soil Preset',
      [
        { id: 'rich_dark_loam', label: 'Rich Dark Garden Loam' },
        { id: 'damp_peat', label: 'Deep Black Wet Peat' },
        { id: 'bark_mulch', label: 'Warm Reddish Bark Mulch' },
        { id: 'highveld_clay', label: 'Sun-Baked Terracotta Clay' },
      ],
      p.soilPreset,
      (v) => {
        const k = v as SuperDuperSoilParams['variation'];
        p.soilPreset = k;
        p.soilMoisture = soilPresetMoisture[k];
        this.rebuildBedGeometry(bed, true);
        this.renderInspectorControls(bedId, container);
        this.onChanged?.();
      }
    );

    addSlider('Curve Roundness', 0, 1, 0.05, p.curveRoundness, (v) => `${Math.round(v * 100)}%`, (v) => {
      p.curveRoundness = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Sleeper Rounded Edges', 0, 1, 0.05, p.sleeperEdgeRoundness ?? 0.45, (v) => `${Math.round(v * 100)}%`, (v) => {
      p.sleeperEdgeRoundness = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Border Height', 20, 80, 5, p.borderHeightCm, (v) => `${Math.round(v)} cm`, (v) => {
      p.borderHeightCm = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Sleeper Depth', 0.14, 0.34, 0.02, p.sleeperDepthM, (v) => `${Math.round(v * 100)} cm`, (v) => {
      p.sleeperDepthM = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Sleeper Length', 0.45, 1.5, 0.05, p.sleeperLengthM, (v) => `${v.toFixed(2)} m`, (v) => {
      p.sleeperLengthM = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Soil Fill Level', 0.45, 0.96, 0.02, p.soilFillFrac, (v) => `${Math.round(v * 100)}%`, (v) => {
      p.soilFillFrac = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Soil Gentle Mound', 0, 0.16, 0.01, p.soilCrownM, (v) => `${Math.round(v * 100)} cm`, (v) => {
      p.soilCrownM = v; this.rebuildBedGeometry(bed, false);
    });
    addSlider('Soil POM 3D Depth', 0, 0.055, 0.002, p.soilPomDepth ?? 0.022, (v) => v.toFixed(3), (v) => {
      p.soilPomDepth = v;
      if (bed.soilMatRes) {
        bed.soilMatRes.mat.useParallax = v > 0.001;
        bed.soilMatRes.mat.useParallaxOcclusion = v > 0.001;
        bed.soilMatRes.mat.parallaxScaleBias = v;
      }
    });
    addSlider('Soil Moisture / Wet', 0, 1, 0.05, p.soilMoisture ?? 0.28, (v) => `${Math.round(v * 100)}%`, (v) => {
      p.soilMoisture = v;
      this.rebuildBedGeometry(bed, true);
    });
    addSlider('Soil Normal Strength', 0, 2.0, 0.05, p.soilBumpDepth ?? 0.82, (v) => v.toFixed(2), (v) => {
      p.soilBumpDepth = v;
      if (bed.soilMatRes?.mat.bumpTexture) bed.soilMatRes.mat.bumpTexture.level = v;
    });
    addSlider('Sleeper POM Crack Depth', 0, 0.06, 0.002, p.sleeperPomDepth ?? 0.025, (v) => v.toFixed(3), (v) => {
      p.sleeperPomDepth = v;
      if (bed.sleeperMatRes) {
        bed.sleeperMatRes.mat.useParallax = v > 0.001;
        bed.sleeperMatRes.mat.useParallaxOcclusion = v > 0.001;
        bed.sleeperMatRes.mat.parallaxScaleBias = v;
      }
    });
    addSlider('Sleeper Normal Strength', 0, 2.2, 0.05, p.sleeperBumpDepth ?? 1.25, (v) => v.toFixed(2), (v) => {
      p.sleeperBumpDepth = v;
      if (bed.sleeperMatRes?.mat.bumpTexture) bed.sleeperMatRes.mat.bumpTexture.level = v;
    });
    addSlider('Hand-Laid Variation', 0, 1, 0.05, p.organicJitter, (v) => `${Math.round(v * 100)}%`, (v) => {
      p.organicJitter = v; this.rebuildBedGeometry(bed, false);
    });

    const tip = document.createElement('div');
    tip.style.cssText = 'font-size:9.5px;color:#94a3b8;line-height:1.35;margin-top:4px;';
    tip.textContent = 'Tip: Drag any glowing cyan node or gold Bezier handle in 3D to sculpt the spline live. Hold Shift while dragging a handle to create sharp corners!';
    container.appendChild(tip);

    return true;
  }

  public dispose(): void {
    this.clearAll();
    if (this.pointerObs) {
      this.scene.onPointerObservable.remove(this.pointerObs);
      this.pointerObs = null;
    }
  }
}
