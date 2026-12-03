import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  DynamicTexture,
  BaseTexture,
  Texture,
  MirrorTexture,
  Plane,
  Color3,
  Vector3,
  AbstractMesh,
  PointLight,
} from '@babylonjs/core';
import { AssetMaterialManager } from '../library/AssetMaterialManager';

export interface SuperDuperPoolParams {
  widthM: number;           // 3..18
  lengthM: number;          // 4..24
  depthM: number;           // 1.0..2.8
  copingWidthM: number;     // 0.35..1.4
  copingMatId: string;
  basinStyle:
    | 'deep_sapphire'
    | 'teal_mosaic'
    | 'resort_slate'
    | 'turquoise_sand'
    | 'simple_large_tile_blue'
    | 'simple_large_tile_grey'
    | 'plain_white'
    | 'plain_black';
  waterOpacity: number;     // 0.10..0.98 (direct water alpha opacity!)
  waterClarity: number;     // 0.25..0.85 (legacy alias kept in sync)
  basinBumpDepth: number;   // 0.0..1.5 (bump/normal depth on basin & waterline tiles)
  rippleSpeed: number;      // 0.2..2.2
  rippleStrength: number;   // 0.02..0.45
  rippleScale: number;      // 5..22 (meters — large non-repeating macro swell)
  reflectionStrength: number; // 0.15..1.5 (planar mirror reflection intensity)
  causticIntensity: number; // 0.0..0.55
  waterTintHex: string;     // custom optical water tint override
  nightLedsOn: boolean;
}

export interface PlacedSuperDuperPool {
  id: string;
  root: TransformNode;
  params: SuperDuperPoolParams;
  meshes: AbstractMesh[];
  ownedMats: (PBRMaterial | StandardMaterial)[];
  ownedTex: BaseTexture[];
  waterMesh: Mesh | null;
  waterMat: PBRMaterial | null;
  waterMirrorTex: MirrorTexture | null;
  waterNormTex: DynamicTexture | null;
  waterDetailTex: DynamicTexture | null;
  causticTex: DynamicTexture | null;
  basinMat: PBRMaterial | null;
  floorMat: PBRMaterial | null;
  waterlineMat: PBRMaterial | null;
  ledLight: PointLight | null;
  groundY: number;
}

/**
 * Super Duper Parametric Swimming Pool System (AAA Archviz V3):
 * - True downward ground excavation on both flat estate lawns & sculpted terrains
 * - Mathematically zero Z-fighting across coping corners, walls, waterline band, steps & floor
 * - World-space tri-planar UV projection on every single face (zero stretched textures ever)
 * - Triple-AAA Optical Water:
 *     • Real-time Planar MirrorTexture reflecting the live 3D villa, glass, trees & sky
 *     • Zero-tiling 512x512 organic multi-octave gradient-fBm wind-ripple normal map (large 11.5m macro swell)
 *       paired with an irrational-ratio (4.13m) 37°-rotated counter-scrolling capillary detail normal map
 *     • Subtle non-repeating Voronoi underwater caustics + Beer-Lambert depth absorption
 * - Exposes ALL advanced parameters in BOTH the right-hand Inspector AND Draggable Zero-Blur Pie Menu
 */
export class SuperDuperPoolSystem {
  private scene: Scene;
  private matMgr: AssetMaterialManager;
  public pools: PlacedSuperDuperPool[] = [];
  private groundVoidSlabs: Mesh[] = [];
  private hiddenOriginalLawn: AbstractMesh | null = null;
  private pieEl: HTMLDivElement | null = null;
  private piePos = { x: 0, y: 0, initialized: false };
  private time = 0;
  private mirrorRefreshAcc = 0;

  public onCarveTerrain?: (cx: number, cz: number, widthM: number, lengthM: number, depthM: number, surfaceY: number, copingWidthM?: number) => void;
  public onParamsChanged?: (pool: PlacedSuperDuperPool) => void;
  public onDeletePool?: (pool: PlacedSuperDuperPool) => void;

  constructor(scene: Scene, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.matMgr = matMgr;
  }

  public spawnPoolAt(pos: Vector3, partial?: Partial<SuperDuperPoolParams>): PlacedSuperDuperPool {
    const id = `sd_pool_${Date.now()}_${this.pools.length}`;
    const root = new TransformNode(`SuperDuper_Pool_${id}`, this.scene);
    root.position.set(pos.x, pos.y, pos.z);
    root.metadata = { isSuperDuperPool: true, poolId: id, label: 'Super Duper Parametric Pool' };

    const rawStyle = (partial?.basinStyle as string | undefined) || 'deep_sapphire';
    const validStyles: SuperDuperPoolParams['basinStyle'][] = [
      'deep_sapphire', 'teal_mosaic', 'resort_slate', 'turquoise_sand',
      'simple_large_tile_blue', 'simple_large_tile_grey', 'plain_white', 'plain_black',
    ];
    const basinStyle: SuperDuperPoolParams['basinStyle'] =
      rawStyle === 'cobalt_med'
        ? 'deep_sapphire'
        : validStyles.includes(rawStyle as SuperDuperPoolParams['basinStyle'])
        ? (rawStyle as SuperDuperPoolParams['basinStyle'])
        : 'deep_sapphire';

    const defaultTint = this.getBasinPalette(basinStyle).waterTint;
    const initClarity = partial?.waterClarity ?? 0.62;
    const initOpacity = partial?.waterOpacity ?? Math.max(0.10, Math.min(0.98, 0.94 - initClarity * 0.64));
    const params: SuperDuperPoolParams = {
      widthM: partial?.widthM ?? 5.5,
      lengthM: partial?.lengthM ?? 11.0,
      depthM: partial?.depthM ?? 1.65,
      copingWidthM: partial?.copingWidthM ?? 0.75,
      copingMatId: partial?.copingMatId ?? 'honed_limestone_pro',
      basinStyle,
      waterOpacity: initOpacity,
      waterClarity: initClarity,
      basinBumpDepth: partial?.basinBumpDepth ?? 0.45,
      rippleSpeed: partial?.rippleSpeed ?? 0.85,
      rippleStrength: partial?.rippleStrength ?? 0.15,
      rippleScale: partial?.rippleScale ?? 11.5,
      reflectionStrength: partial?.reflectionStrength ?? 0.95,
      causticIntensity: partial?.causticIntensity ?? 0.18,
      waterTintHex: partial?.waterTintHex ?? defaultTint,
      nightLedsOn: partial?.nightLedsOn ?? true,
    };

    const pool: PlacedSuperDuperPool = {
      id,
      root,
      params,
      meshes: [],
      ownedMats: [],
      ownedTex: [],
      waterMesh: null,
      waterMat: null,
      waterMirrorTex: null,
      waterNormTex: null,
      waterDetailTex: null,
      causticTex: null,
      basinMat: null,
      floorMat: null,
      waterlineMat: null,
      ledLight: null,
      groundY: pos.y,
    };
    this.pools.push(pool);
    this.rebuildPoolGeometry(pool);
    this.openDraggablePie(pool);
    return pool;
  }

  public getPoolByMesh(mesh: AbstractMesh | TransformNode | null): PlacedSuperDuperPool | null {
    if (!mesh) return null;
    let cur: TransformNode | AbstractMesh | null = mesh;
    while (cur) {
      if (cur.metadata?.isSuperDuperPool && cur.metadata?.poolId) {
        return this.pools.find((p) => p.id === cur!.metadata.poolId) || null;
      }
      cur = cur.parent as TransformNode | null;
    }
    return null;
  }

  /**
   * Returns true if world point (x, z) falls anywhere inside a pool's basin or coping footprint (+ optional margin).
   * Used by the Real Grass Painter & Scatter tools so grass can NEVER be drawn on any pool surface!
   */
  public isPointInsideAnyPool(x: number, z: number, marginM = 0.10): boolean {
    for (const pool of this.pools) {
      const dx = x - pool.root.position.x;
      const dz = z - pool.root.position.z;
      const rotY = pool.root.rotation.y || 0;
      const cos = Math.cos(-rotY);
      const sin = Math.sin(-rotY);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      const halfW = pool.params.widthM * 0.5 + pool.params.copingWidthM + marginM;
      const halfL = pool.params.lengthM * 0.5 + pool.params.copingWidthM + marginM;
      if (Math.abs(lx) <= halfW && Math.abs(lz) <= halfL) {
        return true;
      }
    }
    return false;
  }

  /**
   * True world-space / pool-local tri-planar box UVs on every vertex so tile & stone sizes
   * are 100% uniform on every face (top, bottom, N/S, E/W) with ZERO stretching!
   */
  private applyWorldBoxUVs(mesh: Mesh, tileSizeM: number): void {
    const pos = mesh.getVerticesData('position');
    const norm = mesh.getVerticesData('normal');
    const uvs = mesh.getVerticesData('uv');
    if (!pos || !norm || !uvs) return;

    const px = mesh.position.x;
    const py = mesh.position.y;
    const pz = mesh.position.z;
    const inv = 1 / Math.max(0.05, tileSizeM);
    const count = pos.length / 3;

    for (let i = 0; i < count; i++) {
      const wx = pos[i * 3] + px;
      const wy = pos[i * 3 + 1] + py;
      const wz = pos[i * 3 + 2] + pz;
      const nx = Math.abs(norm[i * 3]);
      const ny = Math.abs(norm[i * 3 + 1]);
      const nz = Math.abs(norm[i * 3 + 2]);

      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = wx * inv;
        uvs[i * 2 + 1] = wz * inv;
      } else if (nz >= nx) {
        uvs[i * 2] = wx * inv;
        uvs[i * 2 + 1] = wy * inv;
      } else {
        uvs[i * 2] = wz * inv;
        uvs[i * 2 + 1] = wy * inv;
      }
    }
    mesh.setVerticesData('uv', uvs, true);
  }

  private cutFlatGroundVoid(cx: number, cz: number, holeW: number, holeL: number, groundY: number): void {
    for (const s of this.groundVoidSlabs) s.dispose();
    this.groundVoidSlabs = [];

    // When Unified 3-Plane Terrain (MapNG_RealWorld_Terrain) exists, onCarveTerrain already excavates the pit cleanly downward —
    // NEVER spawn legacy PoolCut_Lawn_N/S/E/W slabs on top (which cut the terrain into separate pieces & caused Z-fighting)!
    const activeTerrain = this.scene.getMeshByName('MapNG_RealWorld_Terrain');
    if (activeTerrain && !activeTerrain.isDisposed()) {
      return;
    }

    const orig = this.hiddenOriginalLawn || this.scene.getMeshByName('Site_AAA_Estate_Lawn');
    if (!orig || orig.isDisposed() || !orig.isEnabled()) return;
    this.hiddenOriginalLawn = orig;
    orig.computeWorldMatrix(true);
    const bb = orig.getBoundingInfo().boundingBox;
    const gMinX = bb.minimumWorld.x;
    const gMaxX = bb.maximumWorld.x;
    const gMinZ = bb.minimumWorld.z;
    const gMaxZ = bb.maximumWorld.z;
    const gY = Math.max(bb.maximumWorld.y, groundY);
    const mat = orig.material;

    const hMinX = Math.max(gMinX + 0.5, cx - holeW * 0.5);
    const hMaxX = Math.min(gMaxX - 0.5, cx + holeW * 0.5);
    const hMinZ = Math.max(gMinZ + 0.5, cz - holeL * 0.5);
    const hMaxZ = Math.min(gMaxZ - 0.5, cz + holeL * 0.5);
    if (hMaxX <= hMinX || hMaxZ <= hMinZ) return;

    orig.isVisible = false;
    orig.isPickable = false;

    const makeStrip = (name: string, x0: number, x1: number, z0: number, z1: number) => {
      const w = x1 - x0;
      const d = z1 - z0;
      if (w < 0.05 || d < 0.05) return;
      const g = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 2 }, this.scene);
      g.position.set((x0 + x1) * 0.5, gY, (z0 + z1) * 0.5);
      const uvs = g.getVerticesData('uv');
      const pos = g.getVerticesData('position');
      if (uvs && pos) {
        for (let i = 0; i < pos.length / 3; i++) {
          const wx = pos[i * 3] + g.position.x;
          const wz = pos[i * 3 + 2] + g.position.z;
          uvs[i * 2] = wx / 4.2;
          uvs[i * 2 + 1] = wz / 4.2;
        }
        g.setVerticesData('uv', uvs);
      }
      g.material = mat;
      g.receiveShadows = true;
      g.isPickable = true;
      g.freezeWorldMatrix();
      this.groundVoidSlabs.push(g);
    };

    makeStrip('PoolCut_Lawn_N', gMinX, gMaxX, hMaxZ, gMaxZ);
    makeStrip('PoolCut_Lawn_S', gMinX, gMaxX, gMinZ, hMinZ);
    makeStrip('PoolCut_Lawn_W', gMinX, hMinX, hMinZ, hMaxZ);
    makeStrip('PoolCut_Lawn_E', hMaxX, gMaxX, hMinZ, hMaxZ);
  }

  /**
   * Generates a 512x512 seamless organic multi-octave tileable gradient-fBm wind-ripple Normal Map.
   * Unlike periodic sine grids, value/gradient fBm has ZERO diagonal waffle/checkerboard artifacts!
   */
  private createOrganicFbmWaterNormalMap(name: string, seed: number, baseFreq: number, slopeStrength: number): DynamicTexture {
    const S = 512;
    const tex = new DynamicTexture(name, { width: S, height: S }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const img = ctx.createImageData(S, S);

    const hash2 = (ix: number, iy: number, p: number, s: number): number => {
      const wx = ((ix % p) + p) % p;
      const wy = ((iy % p) + p) % p;
      const h = Math.sin(wx * 127.1 + wy * 311.7 + s * 74.7) * 43758.5453123;
      return h - Math.floor(h);
    };

    const valueNoise2D = (u: number, v: number, period: number, s: number): number => {
      const x = u * period;
      const y = v * period;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      // Quintic smoothstep for C2-continuous silky water ripples
      const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const a = hash2(ix, iy, period, s);
      const b = hash2(ix + 1, iy, period, s);
      const c = hash2(ix, iy + 1, period, s);
      const d = hash2(ix + 1, iy + 1, period, s);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };

    // Build 5-octave organic fBm heightfield (slightly wind-stretched along X for natural breeze look)
    const heights = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        let h = 0;
        let amp = 0.5;
        let freq = baseFreq;
        for (let oct = 0; oct < 5; oct++) {
          h += valueNoise2D(u, v, freq, seed + oct * 19.3) * amp;
          freq *= 2;
          amp *= 0.48;
        }
        heights[y * S + x] = h;
      }
    }

    // Central-difference Sobel gradient → crisp tangent-space normal map
    for (let y = 0; y < S; y++) {
      const ym = (y - 1 + S) % S;
      const yp = (y + 1) % S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const dx = (heights[y * S + xp] - heights[y * S + xm]) * slopeStrength;
        const dy = (heights[yp * S + x] - heights[ym * S + x]) * slopeStrength;
        const nx = -dx;
        const ny = -dy;
        const nz = 1.0;
        const len = Math.hypot(nx, ny, nz);
        const idx = (y * S + x) * 4;
        img.data[idx] = Math.max(0, Math.min(255, Math.round(((nx / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(((ny / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(((nz / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 8;
    tex.update(true);
    return tex;
  }

  /**
   * Subtle, non-obvious seamless multi-scale Voronoi caustic map for underwater floor/steps.
   */
  private createSeamlessCausticsMap(name: string): DynamicTexture {
    const S = 256;
    const tex = new DynamicTexture(name, { width: S, height: S }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const img = ctx.createImageData(S, S);

    const pts: Array<[number, number]> = [];
    const N = 34;
    for (let i = 0; i < N; i++) {
      const fx = ((Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1 + 1) % 1;
      const fy = ((Math.sin(i * 269.5 + 183.3) * 43758.5453) % 1 + 1) % 1;
      pts.push([fx, fy]);
    }

    for (let y = 0; y < S; y++) {
      const py = y / S;
      for (let x = 0; x < S; x++) {
        const px = x / S;
        let d1 = 999;
        let d2 = 999;
        for (let i = 0; i < N; i++) {
          let dx = Math.abs(px - pts[i][0]);
          let dy = Math.abs(py - pts[i][1]);
          if (dx > 0.5) dx = 1.0 - dx;
          if (dy > 0.5) dy = 1.0 - dy;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
        const edge = Math.max(0, 1.0 - (d2 - d1) / 0.042);
        const glow = Math.pow(edge, 2.5);
        const idx = (y * S + x) * 4;
        img.data[idx] = Math.round(glow * 125);
        img.data[idx + 1] = Math.round(glow * 225);
        img.data[idx + 2] = Math.round(glow * 255);
        img.data[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    // Large 5.4m world repeat (0.72 / 0.133 ≈ 5.4m) so caustics feel organic and never polka-dotted!
    tex.uScale = 0.14;
    tex.vScale = 0.14;
    tex.update(true);
    return tex;
  }

  /**
   * Populates the planar MirrorTexture renderList with all visible scene architecture, trees,
   * horizon & dynamic sky dome — excluding the pool's own underwater/water meshes & helper gizmos.
   */
  private syncMirrorRenderList(pool: PlacedSuperDuperPool): void {
    const mirror = pool.waterMirrorTex;
    if (!mirror || !mirror.renderList) return;
    mirror.renderList.length = 0;
    const poolMeshSet = new Set<AbstractMesh>(pool.meshes);
    for (const m of this.scene.meshes) {
      if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled()) continue;
      if (poolMeshSet.has(m)) continue;
      if (m.name.startsWith('SDPoolDrag') || m.name.startsWith('PoolCut_Lawn_') || m.name === 'Site_AAA_Estate_Lawn') continue;
      if (m.name.includes('Gizmo') || m.name.includes('Cursor') || m.name.includes('BrushRing') || m.name.includes('SnapGuide')) continue;
      mirror.renderList.push(m);
    }
  }

  private buildHonedLimestoneCopingMat(pool: PlacedSuperDuperPool): PBRMaterial {
    const S = 1024;
    const diff = new DynamicTexture(`${pool.id}_LimestoneDiff`, { width: S, height: S }, this.scene, true);
    const dctx = diff.getContext() as unknown as CanvasRenderingContext2D;
    const norm = new DynamicTexture(`${pool.id}_LimestoneNorm`, { width: S, height: S }, this.scene, true);
    const nctx = norm.getContext() as unknown as CanvasRenderingContext2D;

    dctx.fillStyle = '#e7e2d8';
    dctx.fillRect(0, 0, S, S);
    nctx.fillStyle = 'rgb(128,128,255)';
    nctx.fillRect(0, 0, S, S);

    for (let y = 0; y < S; y += 2) {
      const v = Math.sin(y * 0.055) * 4 + Math.sin(y * 0.19) * 2.5;
      const tone = Math.max(210, Math.min(242, Math.round(230 + v)));
      dctx.fillStyle = `rgba(${tone}, ${tone - 5}, ${tone - 13}, 0.28)`;
      dctx.fillRect(0, y, S, 2);
    }

    const rows = 4;
    const cols = 2;
    const rowH = S / rows;
    const colW = S / cols;
    for (let r = 0; r < rows; r++) {
      const offsetX = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x0 = Math.round(c * colW + offsetX);
        const y0 = Math.round(r * rowH);
        const shade = ((r * 7 + c * 13) % 5 - 2) * 3.5;
        const rr = Math.round(233 + shade);
        const gg = Math.round(228 + shade);
        const bb = Math.round(219 + shade);
        dctx.fillStyle = `rgba(${rr},${gg},${bb},0.55)`;
        dctx.fillRect(x0 + 3, y0 + 3, colW - 6, rowH - 6);
      }
      const yLine = Math.round(r * rowH);
      dctx.fillStyle = 'rgba(135, 130, 122, 0.72)';
      dctx.fillRect(0, yLine, S, 4);
      nctx.fillStyle = 'rgb(128, 72, 235)';
      nctx.fillRect(0, yLine, S, 2);
      nctx.fillStyle = 'rgb(128, 184, 235)';
      nctx.fillRect(0, yLine + 2, S, 2);

      for (let c = 0; c < cols; c++) {
        const xLine = Math.round((c * colW + offsetX) % S);
        dctx.fillStyle = 'rgba(135, 130, 122, 0.72)';
        dctx.fillRect(xLine, yLine, 4, rowH);
        nctx.fillStyle = 'rgb(72, 128, 235)';
        nctx.fillRect(xLine, yLine, 2, rowH);
        nctx.fillStyle = 'rgb(184, 128, 235)';
        nctx.fillRect(xLine + 2, yLine, 2, rowH);
      }
    }

    diff.wrapU = Texture.WRAP_ADDRESSMODE;
    diff.wrapV = Texture.WRAP_ADDRESSMODE;
    diff.anisotropicFilteringLevel = 8;
    diff.update(true);

    norm.wrapU = Texture.WRAP_ADDRESSMODE;
    norm.wrapV = Texture.WRAP_ADDRESSMODE;
    norm.level = 0.55;
    norm.anisotropicFilteringLevel = 8;
    norm.update(true);

    const mat = new PBRMaterial(`${pool.id}_HonedLimestoneMat`, this.scene);
    mat.albedoTexture = diff;
    mat.bumpTexture = norm;
    mat.roughness = 0.52;
    mat.metallic = 0.02;
    mat.environmentIntensity = 0.95;

    pool.ownedTex.push(diff, norm);
    pool.ownedMats.push(mat);
    return mat;
  }

  private buildMosaicMaterial(
    pool: PlacedSuperDuperPool,
    name: string,
    palette: [number, number, number][],
    groutHex: string,
    roughness: number,
    causticTex?: DynamicTexture | null,
    depthDarken = 1.0,
    grid = 16,
    isPlain = false
  ): PBRMaterial {
    const S = 512;
    const diff = new DynamicTexture(`${pool.id}_${name}_Diff`, { width: S, height: S }, this.scene, true);
    const dctx = diff.getContext() as unknown as CanvasRenderingContext2D;
    const norm = new DynamicTexture(`${pool.id}_${name}_Norm`, { width: S, height: S }, this.scene, true);
    const nctx = norm.getContext() as unknown as CanvasRenderingContext2D;

    if (isPlain) {
      // Smooth architectural marbelite / plaster finish (Plain White or Plain Black) with subtle trowel micro-texture!
      const base = palette[0];
      const br = Math.max(0, Math.min(255, Math.round(base[0] * depthDarken)));
      const bg = Math.max(0, Math.min(255, Math.round(base[1] * depthDarken)));
      const bb = Math.max(0, Math.min(255, Math.round(base[2] * depthDarken)));
      dctx.fillStyle = `rgb(${br},${bg},${bb})`;
      dctx.fillRect(0, 0, S, S);
      nctx.fillStyle = 'rgb(128,128,255)';
      nctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 160; i++) {
        const px = ((Math.sin(i * 91.3) * 43758.5) % 1 + 1) % 1 * S;
        const py = ((Math.sin(i * 157.7) * 43758.5) % 1 + 1) % 1 * S;
        const rad = 18 + (i % 5) * 14;
        const delta = i % 2 === 0 ? 5 : -5;
        dctx.fillStyle = `rgba(${Math.max(0, Math.min(255, br + delta))},${Math.max(0, Math.min(255, bg + delta))},${Math.max(0, Math.min(255, bb + delta))},0.16)`;
        dctx.beginPath();
        dctx.arc(px, py, rad, 0, Math.PI * 2);
        dctx.fill();
      }
    } else {
      const cell = S / grid;
      const groutPx = grid <= 4 ? 3 : 2;
      dctx.fillStyle = groutHex;
      dctx.fillRect(0, 0, S, S);
      nctx.fillStyle = 'rgb(128,128,255)';
      nctx.fillRect(0, 0, S, S);

      for (let gy = 0; gy < grid; gy++) {
        for (let gx = 0; gx < grid; gx++) {
          const hash = Math.abs(Math.sin(gx * 41.3 + gy * 97.7) * 43758.5453);
          const col = palette[Math.floor(hash * palette.length) % palette.length];
          const jitter = ((hash * 17) % 1 - 0.5) * (grid <= 4 ? 7 : 14);
          const r = Math.max(0, Math.min(255, Math.round((col[0] + jitter) * depthDarken)));
          const g = Math.max(0, Math.min(255, Math.round((col[1] + jitter) * depthDarken)));
          const b = Math.max(0, Math.min(255, Math.round((col[2] + jitter) * depthDarken)));
          const x0 = Math.round(gx * cell);
          const y0 = Math.round(gy * cell);

          dctx.fillStyle = `rgb(${r},${g},${b})`;
          dctx.fillRect(x0 + groutPx, y0 + groutPx, cell - groutPx * 2, cell - groutPx * 2);
          dctx.fillStyle = 'rgba(255,255,255,0.07)';
          dctx.fillRect(x0 + groutPx + 1, y0 + groutPx + 1, cell - groutPx * 2 - 2, 3);

          nctx.fillStyle = 'rgb(128, 76, 235)';
          nctx.fillRect(x0, y0, cell, groutPx);
          nctx.fillStyle = 'rgb(128, 180, 235)';
          nctx.fillRect(x0, y0 + cell - groutPx, cell, groutPx);
          nctx.fillStyle = 'rgb(76, 128, 235)';
          nctx.fillRect(x0, y0, groutPx, cell);
          nctx.fillStyle = 'rgb(180, 128, 235)';
          nctx.fillRect(x0 + cell - groutPx, y0, groutPx, cell);
        }
      }
    }

    diff.wrapU = Texture.WRAP_ADDRESSMODE;
    diff.wrapV = Texture.WRAP_ADDRESSMODE;
    diff.anisotropicFilteringLevel = 8;
    diff.update(true);

    norm.wrapU = Texture.WRAP_ADDRESSMODE;
    norm.wrapV = Texture.WRAP_ADDRESSMODE;
    norm.level = pool.params.basinBumpDepth;
    norm.anisotropicFilteringLevel = 8;
    norm.update(true);

    const mat = new PBRMaterial(`${pool.id}_${name}_Mat`, this.scene);
    mat.albedoTexture = diff;
    mat.bumpTexture = norm;
    mat.roughness = roughness;
    mat.metallic = 0.04;
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = isPlain ? 0.25 : 0.45;
    mat.clearCoat.roughness = 0.14;
    if (causticTex) {
      mat.emissiveTexture = causticTex;
      mat.emissiveColor = Color3.FromHexString('#1e5c6b');
      mat.emissiveIntensity = pool.params.causticIntensity;
    }

    pool.ownedTex.push(diff, norm);
    pool.ownedMats.push(mat);
    return mat;
  }

  private getCopingMaterial(pool: PlacedSuperDuperPool, copingMatId: string): PBRMaterial {
    if (copingMatId === 'honed_limestone_pro') {
      return this.buildHonedLimestoneCopingMat(pool);
    }
    const base = this.matMgr.getMaterial(copingMatId);
    const cloned = base.clone(`${pool.id}_Coping_${copingMatId}`);
    const cloneNormTex = (t: BaseTexture | null): BaseTexture | null => {
      if (!t) return null;
      const c = t.clone();
      if (c && 'uScale' in c && 'vScale' in c) {
        (c as Texture).uScale = 1.0;
        (c as Texture).vScale = 1.0;
      }
      if (c) pool.ownedTex.push(c);
      return c;
    };
    if (cloned.albedoTexture) cloned.albedoTexture = cloneNormTex(cloned.albedoTexture);
    if (cloned.bumpTexture) cloned.bumpTexture = cloneNormTex(cloned.bumpTexture);
    if (cloned.metallicTexture) cloned.metallicTexture = cloneNormTex(cloned.metallicTexture);
    pool.ownedMats.push(cloned);
    return cloned;
  }

  private getBasinPalette(style: SuperDuperPoolParams['basinStyle']): {
    tiles: [number, number, number][];
    grout: string;
    waterTint: string;
    grid: number;
    tileSizeM: number;
    isPlain: boolean;
  } {
    switch (style) {
      case 'simple_large_tile_blue':
        return {
          tiles: [[24, 108, 146], [28, 114, 152], [20, 102, 140]],
          grout: '#155878',
          waterTint: '#0b7094',
          grid: 4,
          tileSizeM: 1.2,
          isPlain: false,
        };
      case 'simple_large_tile_grey':
        return {
          tiles: [[116, 126, 134], [122, 132, 140], [110, 120, 128]],
          grout: '#525b64',
          waterTint: '#146e82',
          grid: 4,
          tileSizeM: 1.2,
          isPlain: false,
        };
      case 'plain_white':
        return {
          tiles: [[236, 242, 246]],
          grout: '#dce4ea',
          waterTint: '#1cb4cc',
          grid: 1,
          tileSizeM: 2.0,
          isPlain: true,
        };
      case 'plain_black':
        return {
          tiles: [[22, 28, 34]],
          grout: '#101418',
          waterTint: '#072c3d',
          grid: 1,
          tileSizeM: 2.0,
          isPlain: true,
        };
      case 'teal_mosaic':
        return {
          tiles: [
            [18, 128, 152],
            [24, 146, 168],
            [14, 110, 136],
            [32, 162, 180],
          ],
          grout: '#0d4e5e',
          waterTint: '#0b7a94',
          grid: 16,
          tileSizeM: 0.72,
          isPlain: false,
        };
      case 'resort_slate':
        return {
          tiles: [
            [34, 54, 66],
            [42, 66, 78],
            [28, 46, 56],
            [48, 74, 88],
          ],
          grout: '#182630',
          waterTint: '#094558',
          grid: 16,
          tileSizeM: 0.72,
          isPlain: false,
        };
      case 'turquoise_sand':
        return {
          tiles: [
            [42, 164, 168],
            [56, 182, 182],
            [32, 146, 154],
            [68, 192, 188],
          ],
          grout: '#1c7880',
          waterTint: '#1196a8',
          grid: 16,
          tileSizeM: 0.72,
          isPlain: false,
        };
      case 'deep_sapphire':
      default:
        return {
          tiles: [
            [16, 78, 108],
            [22, 94, 126],
            [12, 64, 92],
            [28, 108, 138],
          ],
          grout: '#0b3248',
          waterTint: '#074e6c',
          grid: 16,
          tileSizeM: 0.72,
          isPlain: false,
        };
    }
  }

  /**
   * Live-updates water optical & basin bump parameters without rebuilding geometry (60 FPS smooth sliders!)
   */
  public applyWaterParamsLive(pool: PlacedSuperDuperPool): void {
    const p = pool.params;
    if (pool.waterMat) {
      pool.waterMat.albedoColor = Color3.FromHexString(p.waterTintHex);
      pool.waterMat.alpha = Math.max(0.10, Math.min(0.98, p.waterOpacity));
      pool.waterMat.detailMap.bumpLevel = p.rippleStrength * 0.62;
      pool.waterMat.environmentIntensity = 1.15 + p.reflectionStrength * 0.9;
    }
    if (pool.waterNormTex) {
      pool.waterNormTex.level = p.rippleStrength;
    }
    if (pool.waterMirrorTex) {
      pool.waterMirrorTex.level = Math.max(0.05, Math.min(1.35, p.reflectionStrength));
    }
    if (pool.waterMesh) {
      const wUvs = pool.waterMesh.getVerticesData('uv');
      const wPos = pool.waterMesh.getVerticesData('position');
      if (wUvs && wPos) {
        const inv = 1 / Math.max(2.0, p.rippleScale);
        for (let i = 0; i < wPos.length / 3; i++) {
          wUvs[i * 2] = wPos[i * 3] * inv;
          wUvs[i * 2 + 1] = wPos[i * 3 + 2] * inv;
        }
        pool.waterMesh.setVerticesData('uv', wUvs, true);
      }
    }
    if (pool.basinMat) {
      pool.basinMat.emissiveIntensity = p.causticIntensity;
      if (pool.basinMat.bumpTexture) pool.basinMat.bumpTexture.level = p.basinBumpDepth;
    }
    if (pool.floorMat) {
      pool.floorMat.emissiveIntensity = p.causticIntensity * 0.85;
      if (pool.floorMat.bumpTexture) pool.floorMat.bumpTexture.level = p.basinBumpDepth;
    }
    if (pool.waterlineMat?.bumpTexture) {
      pool.waterlineMat.bumpTexture.level = p.basinBumpDepth;
    }
  }

  public rebuildPoolGeometry(pool: PlacedSuperDuperPool): void {
    for (const m of pool.meshes) m.dispose();
    pool.meshes = [];
    for (const mat of pool.ownedMats) mat.dispose();
    pool.ownedMats = [];
    for (const tex of pool.ownedTex) tex.dispose();
    pool.ownedTex = [];
    pool.waterMesh = null;
    pool.basinMat = null;
    pool.floorMat = null;
    pool.waterlineMat = null;
    if (pool.waterMat) { pool.waterMat.dispose(); pool.waterMat = null; }
    if (pool.waterMirrorTex) { pool.waterMirrorTex.dispose(); pool.waterMirrorTex = null; }
    if (pool.waterNormTex) { pool.waterNormTex.dispose(); pool.waterNormTex = null; }
    if (pool.waterDetailTex) { pool.waterDetailTex.dispose(); pool.waterDetailTex = null; }
    if (pool.causticTex) { pool.causticTex.dispose(); pool.causticTex = null; }
    if (pool.ledLight) { pool.ledLight.dispose(); pool.ledLight = null; }

    const p = pool.params;
    const W = p.widthM;
    const L = p.lengthM;
    const D = p.depthM;
    const C = p.copingWidthM;

    // 1. CAD-EXACT FLUSH DOWNWARD EXCAVATION (outer terrain ring stays 100% flush under coping!)
    this.onCarveTerrain?.(pool.root.position.x, pool.root.position.z, W, L, D + 0.25, pool.root.position.y, C);
    this.cutFlatGroundVoid(pool.root.position.x, pool.root.position.z, W + 0.06, L + 0.06, pool.root.position.y);

    const copingMat = this.getCopingMaterial(pool, p.copingMatId);
    const palette = this.getBasinPalette(p.basinStyle);
    const causticTex = this.createSeamlessCausticsMap(`${pool.id}_Caustics`);
    pool.causticTex = causticTex;

    const basinMat = this.buildMosaicMaterial(pool, 'BasinMosaic', palette.tiles, palette.grout, palette.isPlain ? 0.34 : 0.22, causticTex, 1.0, palette.grid, palette.isPlain);
    // Beer-Lambert depth absorption: deep floor is naturally richer & darker than sunlit shallow steps!
    const floorMat = this.buildMosaicMaterial(pool, 'FloorMosaic', palette.tiles, palette.grout, palette.isPlain ? 0.36 : 0.24, causticTex, 0.78, palette.grid, palette.isPlain);
    pool.basinMat = basinMat;
    pool.floorMat = floorMat;

    const waterlineMat = this.buildMosaicMaterial(
      pool,
      'WaterlineMosaic',
      [
        [24, 38, 48],
        [30, 48, 60],
        [20, 32, 42],
        [36, 56, 68],
      ],
      '#101920',
      0.16,
      null,
      1.0,
      16,
      false
    );
    pool.waterlineMat = waterlineMat;
    const nosingMat = new PBRMaterial(`${pool.id}_StepNosing`, this.scene);
    nosingMat.albedoColor = Color3.FromHexString('#172530');
    nosingMat.roughness = 0.28;
    nosingMat.metallic = 0.08;
    pool.ownedMats.push(nosingMat);

    const meta = { isSuperDuperPool: true, poolId: pool.id, label: `Super Duper Pool (${W.toFixed(1)}m × ${L.toFixed(1)}m)` };

    const addBox = (
      name: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial | StandardMaterial,
      uvTileSizeM: number
    ) => {
      if (w <= 0.004 || h <= 0.004 || d <= 0.004) return null;
      const b = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
      b.position.set(x, y, z);
      this.applyWorldBoxUVs(b, uvTileSizeM);
      b.material = mat;
      b.parent = pool.root;
      b.receiveShadows = true;
      b.metadata = meta;
      pool.meshes.push(b);
      return b;
    };

    // 2. FLUSH ARCHITECTURAL COPING SURROUND — Sleek 2.6cm flush reveal above lawn + solid outer ground apron (ZERO gap!)
    const copTopY = 0.026;
    const copBottomY = -0.024;
    const copH = copTopY - copBottomY;
    const copY = (copTopY + copBottomY) * 0.5;
    const ov = 0.03;
    const copSpanZ = C + ov;
    const copSpanX = C + ov;
    const copCenterZ = L * 0.5 - ov + copSpanZ * 0.5;
    const copCenterX = W * 0.5 - ov + copSpanX * 0.5;
    const copTileM = 1.45;

    addBox(`${pool.id}_CopN`, W + C * 2, copH, copSpanZ, 0, copY, copCenterZ, copingMat, copTileM);
    addBox(`${pool.id}_CopS`, W + C * 2, copH, copSpanZ, 0, copY, -copCenterZ, copingMat, copTileM);
    addBox(`${pool.id}_CopW`, copSpanX, copH, L - ov * 2 - 0.004, -copCenterX, copY, 0, copingMat, copTileM);
    addBox(`${pool.id}_CopE`, copSpanX, copH, L - ov * 2 - 0.004, copCenterX, copY, 0, copingMat, copTileM);

    // Outer perimeter retaining skirt (strictly outside the basin walls, embedded 24cm into ground so ZERO gap can ever appear!)
    const skirtT = Math.min(0.14, C * 0.45);
    const skirtH = 0.24;
    const skirtY = copBottomY - skirtH * 0.5 + 0.002;
    const skirtOutZ = L * 0.5 + C - skirtT * 0.5;
    const skirtOutX = W * 0.5 + C - skirtT * 0.5;
    addBox(`${pool.id}_CopSkirtN`, W + C * 2, skirtH, skirtT, 0, skirtY, skirtOutZ, copingMat, copTileM);
    addBox(`${pool.id}_CopSkirtS`, W + C * 2, skirtH, skirtT, 0, skirtY, -skirtOutZ, copingMat, copTileM);
    addBox(`${pool.id}_CopSkirtW`, skirtT, skirtH, L + (C - skirtT) * 2 - 0.004, -skirtOutX, skirtY, 0, copingMat, copTileM);
    addBox(`${pool.id}_CopSkirtE`, skirtT, skirtH, L + (C - skirtT) * 2 - 0.004, skirtOutX, skirtY, 0, copingMat, copTileM);

    // 3. RECESSED STRUCTURAL BASIN WALLS
    const wallT = 0.14;
    const wallTopY = 0.001;
    const wallBotY = -D + 0.002;
    const wallH = wallTopY - wallBotY;
    const wallY = (wallTopY + wallBotY) * 0.5;
    const mosaicTileM = palette.tileSizeM;

    addBox(`${pool.id}_WallN`, W + wallT * 2, wallH, wallT, 0, wallY, L * 0.5 + wallT * 0.5, basinMat, mosaicTileM);
    addBox(`${pool.id}_WallS`, W + wallT * 2, wallH, wallT, 0, wallY, -L * 0.5 - wallT * 0.5, basinMat, mosaicTileM);
    addBox(`${pool.id}_WallW`, wallT, wallH, L - 0.004, -W * 0.5 - wallT * 0.5, wallY, 0, basinMat, mosaicTileM);
    addBox(`${pool.id}_WallE`, wallT, wallH, L - 0.004, W * 0.5 + wallT * 0.5, wallY, 0, basinMat, mosaicTileM);

    // 4. DARK ARCHITECTURAL WATERLINE GLASS MOSAIC BAND
    const bandH = 0.20;
    const bandT = 0.012;
    const bandY = -bandH * 0.5;
    const bandGap = 0.004;
    const bandTileM = 0.44;
    const innerZ = L * 0.5 - bandGap - bandT * 0.5;
    const innerX = W * 0.5 - bandGap - bandT * 0.5;
    const bandLenX = W - bandGap * 2;
    const bandLenZ = L - bandGap * 2 - bandT * 2 - 0.004;

    addBox(`${pool.id}_BandN`, bandLenX, bandH, bandT, 0, bandY, innerZ, waterlineMat, bandTileM);
    addBox(`${pool.id}_BandS`, bandLenX, bandH, bandT, 0, bandY, -innerZ, waterlineMat, bandTileM);
    addBox(`${pool.id}_BandW`, bandT, bandH, bandLenZ, -innerX, bandY, 0, waterlineMat, bandTileM);
    addBox(`${pool.id}_BandE`, bandT, bandH, bandLenZ, innerX, bandY, 0, waterlineMat, bandTileM);

    // 5. RECESSED BASIN FLOOR (Beer-Lambert depth-darkened mosaic!)
    const floorT = 0.14;
    addBox(`${pool.id}_FloorDeep`, W + wallT * 2, floorT, L + wallT * 2, 0, -D - floorT * 0.5, 0, floorMat, mosaicTileM);

    // 6. ARCHITECTURAL BAJA SUN-SHELF & 3 CRISP UNDERWATER ENTRY STEPS
    const inset = 0.022;
    const stepW = W - inset * 2;
    const shelfD = Math.min(1.45, L * 0.18);
    const stepD = 0.36;
    const stepGap = 0.004;
    const baseBotY = -D + 0.004;

    const addStepWithNosing = (sName: string, sw: number, topY: number, sd: number, sx: number, sz: number) => {
      const sh = topY - baseBotY;
      if (sh < 0.08) return;
      addBox(sName, sw, sh, sd, sx, baseBotY + sh * 0.5, sz, basinMat, mosaicTileM);
      addBox(`${sName}_Nosing`, sw - 0.008, 0.014, 0.045, sx, topY + 0.009, sz - sd * 0.5 + 0.020, nosingMat, 0.5);
    };

    const shelfZ = L * 0.5 - inset - shelfD * 0.5;
    addStepWithNosing(`${pool.id}_SunShelf`, stepW, -0.28, shelfD, 0, shelfZ);

    const stairW = Math.min(stepW, Math.max(2.0, W * 0.52));
    const stairX = -(stepW - stairW) * 0.5;
    let curFrontZ = L * 0.5 - inset - shelfD;
    const stepTops = [-0.54, -0.80, -1.06];
    stepTops.forEach((topY, idx) => {
      if (topY > -D + 0.14) {
        const cz = curFrontZ - stepGap - stepD * 0.5;
        addStepWithNosing(`${pool.id}_Step${idx + 1}`, stairW, topY, stepD, stairX, cz);
        curFrontZ = curFrontZ - stepGap - stepD;
      }
    });

    // 7. TRIPLE-AAA NEXT-GEN ARCHVIZ WATER (Zero-Tiling Organic fBm + Irrational Rotated Micro-Ripples + Live Planar Mirror!)
    const normMain = this.createOrganicFbmWaterNormalMap(`${pool.id}_WaterFbmMain`, 1.3, 4, 2.2);
    const normDetail = this.createOrganicFbmWaterNormalMap(`${pool.id}_WaterFbmMicro`, 7.9, 8, 1.8);
    normMain.level = p.rippleStrength;
    // Irrational scale ratio + 37° rotation eliminates ANY visual repetition across even 50m pools!
    normDetail.uScale = 2.783;
    normDetail.vScale = 2.783;
    normDetail.wAng = 0.646;

    const waterWorldY = pool.root.position.y - 0.075;
    const mirror = new MirrorTexture(`${pool.id}_PlanarMirror`, 512, this.scene, true);
    mirror.mirrorPlane = new Plane(0, -1, 0, waterWorldY);
    mirror.level = p.reflectionStrength;
    mirror.adaptiveBlurKernel = 6;

    const waterMat = new PBRMaterial(`${pool.id}_WaterPBR`, this.scene);
    waterMat.albedoColor = Color3.FromHexString(p.waterTintHex);
    waterMat.bumpTexture = normMain;
    waterMat.reflectionTexture = mirror;
    waterMat.detailMap.isEnabled = true;
    waterMat.detailMap.texture = normDetail;
    waterMat.detailMap.bumpLevel = p.rippleStrength * 0.62;
    waterMat.detailMap.roughnessBlendLevel = 0.0;
    waterMat.detailMap.normalBlendMethod = 0;

    waterMat.metallic = 0.04;
    waterMat.roughness = 0.018;
    waterMat.indexOfRefraction = 1.333;
    waterMat.alpha = Math.max(0.10, Math.min(0.98, p.waterOpacity));
    waterMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    waterMat.useRadianceOverAlpha = true;
    waterMat.useSpecularOverAlpha = true;
    waterMat.clearCoat.isEnabled = true;
    waterMat.clearCoat.intensity = 1.0;
    waterMat.clearCoat.roughness = 0.012;
    waterMat.environmentIntensity = 1.15 + p.reflectionStrength * 0.9;
    waterMat.backFaceCulling = false;

    const waterW = W - inset * 2 + 0.004;
    const waterL = L - inset * 2 + 0.004;
    const water = MeshBuilder.CreateGround(`${pool.id}_Water`, { width: waterW, height: waterL, subdivisions: 6 }, this.scene);
    water.position.set(0, -0.075, 0);
    const wUvs = water.getVerticesData('uv');
    const wPos = water.getVerticesData('position');
    if (wUvs && wPos) {
      const inv = 1 / Math.max(2.0, p.rippleScale);
      for (let i = 0; i < wPos.length / 3; i++) {
        wUvs[i * 2] = wPos[i * 3] * inv;
        wUvs[i * 2 + 1] = wPos[i * 3 + 2] * inv;
      }
      water.setVerticesData('uv', wUvs, true);
    }
    water.material = waterMat;
    water.parent = pool.root;
    water.alphaIndex = 12;
    water.metadata = meta;
    pool.meshes.push(water);
    pool.waterMesh = water;
    pool.waterMat = waterMat;
    pool.waterMirrorTex = mirror;
    pool.waterNormTex = normMain;
    pool.waterDetailTex = normDetail;

    this.syncMirrorRenderList(pool);

    // 8. Optional Underwater Night Aqua LED Glow
    if (p.nightLedsOn) {
      const led = new PointLight(`${pool.id}_AquaLED`, new Vector3(0, -0.45, 0), this.scene);
      led.diffuse = Color3.FromHexString('#38e8ff');
      led.intensity = 1.45;
      led.range = Math.max(W, L) * 1.15;
      led.parent = pool.root;
      pool.ledLight = led;
    }
  }

  public update(dt: number, _sunDir: Vector3, _sunColor: Color3, timeHour: number): void {
    if (this.pools.length === 0) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    this.time += clampedDt;
    this.mirrorRefreshAcc += clampedDt;
    const refreshMirrors = this.mirrorRefreshAcc >= 1.5;
    if (refreshMirrors) this.mirrorRefreshAcc = 0;

    const isNight = timeHour >= 18.2 || timeHour <= 6.2 ? 1.0 : 0.0;
    for (const pool of this.pools) {
      const spd = pool.params.rippleSpeed;
      if (pool.waterNormTex) {
        pool.waterNormTex.uOffset = (this.time * 0.012 * spd) % 1;
        pool.waterNormTex.vOffset = (this.time * 0.008 * spd) % 1;
      }
      if (pool.waterDetailTex) {
        pool.waterDetailTex.uOffset = (-this.time * 0.022 * spd) % 1;
        pool.waterDetailTex.vOffset = (this.time * 0.017 * spd) % 1;
      }
      if (pool.causticTex) {
        pool.causticTex.uOffset = (this.time * 0.014 * spd) % 1;
        pool.causticTex.vOffset = (-this.time * 0.011 * spd) % 1;
      }
      if (refreshMirrors && pool.waterMirrorTex) {
        pool.waterMirrorTex.mirrorPlane = new Plane(0, -1, 0, pool.root.position.y - 0.075);
        this.syncMirrorRenderList(pool);
      }
      if (pool.waterMat) {
        pool.waterMat.emissiveColor =
          pool.params.nightLedsOn && isNight > 0.2
            ? Color3.FromHexString('#0b4c64')
            : Color3.Black();
      }
      if (pool.ledLight) {
        pool.ledLight.setEnabled(pool.params.nightLedsOn && isNight > 0.2);
      }
    }
  }

  /**
   * Renders ALL advanced Super Duper Pool & AAA Water parameters right inside the Right-Hand Inspector Panel!
   */
  public renderInspectorControls(pool: PlacedSuperDuperPool, container: HTMLElement): void {
    container.innerHTML = '';
    const p = pool.params;

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    head.innerHTML = `<span style="font-size:10px;font-weight:800;color:#22d3ee;letter-spacing:0.05em">🏊 SUPER DUPER POOL & AAA WATER</span>`;
    const pieBtn = document.createElement('button');
    pieBtn.type = 'button';
    pieBtn.className = 'chip-btn';
    pieBtn.style.cssText = 'padding:2px 7px;font-size:9px;';
    pieBtn.textContent = '🎛️ Pie';
    pieBtn.addEventListener('click', () => this.openDraggablePie(pool));
    head.appendChild(pieBtn);
    container.appendChild(head);

    const addSelect = (label: string, options: Array<{ id: string; label: string }>, cur: string, onChange: (v: string) => void) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;font-size:10.5px;';
      const lbl = document.createElement('span');
      lbl.style.color = '#cbd5e1';
      lbl.textContent = label;
      const sel = document.createElement('select');
      sel.style.cssText = 'flex:1;max-width:145px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(56,189,248,0.35);border-radius:6px;padding:3px 5px;font-size:10px;';
      for (const o of options) {
        const opt = document.createElement('option');
        opt.value = o.id;
        opt.textContent = o.label;
        if (o.id === cur) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => onChange(sel.value));
      row.appendChild(lbl);
      row.appendChild(sel);
      container.appendChild(row);
    };

    const addSlider = (label: string, min: number, max: number, step: number, val: number, fmt: (v: number) => string, onChange: (v: number) => void) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin-bottom:5px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px;';
      const lbl = document.createElement('span');
      lbl.style.color = '#cbd5e1';
      lbl.textContent = label;
      const vEl = document.createElement('span');
      vEl.style.cssText = 'color:#38bdf8;font-weight:700;';
      vEl.textContent = fmt(val);
      top.appendChild(lbl);
      top.appendChild(vEl);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(val);
      inp.style.cssText = 'width:100%;accent-color:#22d3ee;cursor:pointer;';
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        vEl.textContent = fmt(v);
        onChange(v);
      });
      wrap.appendChild(top);
      wrap.appendChild(inp);
      container.appendChild(wrap);
    };

    const addColor = (label: string, val: string, onChange: (hex: string) => void) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:10.5px;';
      const lbl = document.createElement('span');
      lbl.style.color = '#cbd5e1';
      lbl.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.value = val;
      inp.className = 'color-swatch';
      inp.addEventListener('input', () => onChange(inp.value));
      row.appendChild(lbl);
      row.appendChild(inp);
      container.appendChild(row);
    };

    const addToggle = (label: string, val: boolean, onChange: (b: boolean) => void) => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:10.5px;color:#cbd5e1;cursor:pointer;';
      const sp = document.createElement('span');
      sp.textContent = label;
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = val;
      chk.addEventListener('change', () => onChange(chk.checked));
      row.appendChild(sp);
      row.appendChild(chk);
      container.appendChild(row);
    };

    addSelect(
      'Coping Material',
      [
        { id: 'honed_limestone_pro', label: 'Honed Limestone' },
        { id: 'travertine_paver_2k', label: 'Travertine 2K' },
        { id: 'arch_concrete', label: 'Arch Concrete' },
        { id: 'cedar_slats_2k', label: 'Cedar Deck' },
        { id: 'charcoal_slate', label: 'Charcoal Slate' },
      ],
      p.copingMatId,
      (v) => { p.copingMatId = v; this.rebuildPoolGeometry(pool); this.onParamsChanged?.(pool); }
    );
    addSelect(
      'Basin Surface',
      [
        { id: 'deep_sapphire', label: 'Deep Sapphire Mosaic' },
        { id: 'teal_mosaic', label: 'Teal Glass Mosaic' },
        { id: 'resort_slate', label: 'Resort Slate Mosaic' },
        { id: 'turquoise_sand', label: 'Turquoise Sand Mosaic' },
        { id: 'simple_large_tile_blue', label: 'Simple Large Tile (Blue)' },
        { id: 'simple_large_tile_grey', label: 'Simple Large Tile (Grey)' },
        { id: 'plain_white', label: 'Plain White Marbelite' },
        { id: 'plain_black', label: 'Plain Black Obsidian' },
      ],
      p.basinStyle,
      (v) => {
        p.basinStyle = v as SuperDuperPoolParams['basinStyle'];
        p.waterTintHex = this.getBasinPalette(p.basinStyle).waterTint;
        this.rebuildPoolGeometry(pool);
        this.renderInspectorControls(pool, container);
        this.onParamsChanged?.(pool);
      }
    );

    addSlider('Pool Width', 3, 18, 0.25, p.widthM, (v) => `${v.toFixed(2)}m`, (v) => { p.widthM = v; this.rebuildPoolGeometry(pool); });
    addSlider('Pool Length', 4, 24, 0.25, p.lengthM, (v) => `${v.toFixed(2)}m`, (v) => { p.lengthM = v; this.rebuildPoolGeometry(pool); });
    addSlider('Basin Depth', 1.0, 2.8, 0.05, p.depthM, (v) => `${v.toFixed(2)}m`, (v) => { p.depthM = v; this.rebuildPoolGeometry(pool); });
    addSlider('Coping Width', 0.35, 1.4, 0.05, p.copingWidthM, (v) => `${v.toFixed(2)}m`, (v) => { p.copingWidthM = v; this.rebuildPoolGeometry(pool); });

    addColor('Water Optical Tint', p.waterTintHex, (hex) => { p.waterTintHex = hex; this.applyWaterParamsLive(pool); });
    addSlider('Water Opacity', 0.10, 0.98, 0.02, p.waterOpacity, (v) => `${Math.round(v * 100)}%`, (v) => { p.waterOpacity = v; this.applyWaterParamsLive(pool); });
    addSlider('Basin Bump / Normal', 0.0, 1.5, 0.05, p.basinBumpDepth, (v) => v.toFixed(2), (v) => { p.basinBumpDepth = v; this.applyWaterParamsLive(pool); });
    addSlider('Planar Reflection', 0.15, 1.5, 0.05, p.reflectionStrength, (v) => `${Math.round(v * 100)}%`, (v) => { p.reflectionStrength = v; this.applyWaterParamsLive(pool); });
    addSlider('Ripple Bump / Height', 0.02, 0.45, 0.01, p.rippleStrength, (v) => v.toFixed(2), (v) => { p.rippleStrength = v; this.applyWaterParamsLive(pool); });
    addSlider('Wave Scale (Zero Tile)', 5, 22, 0.5, p.rippleScale, (v) => `${v.toFixed(1)}m`, (v) => { p.rippleScale = v; this.applyWaterParamsLive(pool); });
    addSlider('Ripple Speed', 0.1, 2.2, 0.05, p.rippleSpeed, (v) => `${v.toFixed(2)}×`, (v) => { p.rippleSpeed = v; });
    addSlider('Underwater Caustics', 0.0, 0.55, 0.02, p.causticIntensity, (v) => `${Math.round(v * 100)}%`, (v) => { p.causticIntensity = v; this.applyWaterParamsLive(pool); });
    addToggle('Night Aqua LEDs', p.nightLedsOn, (b) => { p.nightLedsOn = b; this.rebuildPoolGeometry(pool); });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'chip-btn';
    delBtn.style.cssText = 'width:100%;margin-top:6px;background:rgba(220,38,38,0.22);border:1px solid rgba(248,113,113,0.55);color:#fca5a5;font-weight:700;';
    delBtn.textContent = '🗑️ Delete Super Duper Pool';
    delBtn.addEventListener('click', () => {
      if (this.onDeletePool) this.onDeletePool(pool);
      else this.deletePool(pool);
    });
    container.appendChild(delBtn);
  }

  /**
   * Syncs ground excavation cutout & planar MirrorTexture plane whenever the pool is moved/dragged as a whole object!
   */
  public recarveAllPools(): void {
    for (const pool of this.pools) {
      const p = pool.params;
      this.onCarveTerrain?.(
        pool.root.position.x,
        pool.root.position.z,
        p.widthM,
        p.lengthM,
        p.depthM,
        pool.root.position.y,
        p.copingWidthM
      );
    }
  }

  public syncPoolPosition(pool: PlacedSuperDuperPool): void {
    const p = pool.params;
    this.onCarveTerrain?.(
      pool.root.position.x,
      pool.root.position.z,
      p.widthM,
      p.lengthM,
      p.depthM,
      pool.root.position.y,
      p.copingWidthM
    );
    this.cutFlatGroundVoid(pool.root.position.x, pool.root.position.z, p.widthM + 0.06, p.lengthM + 0.06, pool.root.position.y);
    if (pool.waterMirrorTex) {
      pool.waterMirrorTex.mirrorPlane = new Plane(0, -1, 0, pool.root.position.y - 0.075);
      this.syncMirrorRenderList(pool);
    }
  }

  /**
   * Cleanly deletes a single Super Duper Pool and restores the flat lawn if no pools remain.
   */
  public deletePool(pool: PlacedSuperDuperPool): void {
    this.closePie();
    for (const m of pool.meshes) m.dispose();
    for (const mat of pool.ownedMats) mat.dispose();
    for (const tex of pool.ownedTex) tex.dispose();
    if (pool.waterMat) pool.waterMat.dispose();
    if (pool.waterMirrorTex) pool.waterMirrorTex.dispose();
    if (pool.waterNormTex) pool.waterNormTex.dispose();
    if (pool.waterDetailTex) pool.waterDetailTex.dispose();
    if (pool.causticTex) pool.causticTex.dispose();
    if (pool.ledLight) pool.ledLight.dispose();
    pool.root.dispose();
    this.pools = this.pools.filter((x) => x.id !== pool.id);

    if (this.pools.length === 0) {
      for (const s of this.groundVoidSlabs) s.dispose();
      this.groundVoidSlabs = [];
      if (this.hiddenOriginalLawn && !this.hiddenOriginalLawn.isDisposed()) {
        this.hiddenOriginalLawn.isVisible = true;
        this.hiddenOriginalLawn.isPickable = true;
      }
      this.hiddenOriginalLawn = null;
    } else {
      const last = this.pools[this.pools.length - 1];
      this.syncPoolPosition(last);
    }
  }

  public closePie(): void {
    if (this.pieEl) {
      this.pieEl.remove();
      this.pieEl = null;
    }
  }

  public openDraggablePie(pool: PlacedSuperDuperPool): void {
    this.closePie();
    if (!this.piePos.initialized) {
      this.piePos = { x: Math.round(window.innerWidth * 0.52), y: Math.round(window.innerHeight * 0.50), initialized: true };
    }

    const wrap = document.createElement('div');
    wrap.id = 'superDuperPoolPie';
    wrap.style.cssText = `position:fixed;left:${this.piePos.x}px;top:${this.piePos.y}px;transform:translate(-50%,-50%);width:470px;height:470px;z-index:9660;pointer-events:none;`;

    const hub = document.createElement('div');
    hub.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:138px;height:138px;border-radius:999px;background:rgba(15,23,42,0.95);border:2px solid #22d3ee;color:#f8fafc;cursor:grab;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;';
    hub.innerHTML = `<span style="font-size:9px;color:#22d3ee;font-weight:800;letter-spacing:0.06em">SUPER DUPER</span><span style="font-size:11px;font-weight:700">🏊 AAA POOL</span><span style="font-size:9px;color:#94a3b8">✥ Drag to Move</span>`;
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

    const p = pool.params;
    const copingOpts = [
      { id: 'honed_limestone_pro', label: 'HONED LIMESTONE' },
      { id: 'travertine_paver_2k', label: 'TRAVERTINE 2K' },
      { id: 'arch_concrete', label: 'ARCH CONCRETE' },
      { id: 'cedar_slats_2k', label: 'CEDAR DECK' },
      { id: 'charcoal_slate', label: 'CHARCOAL SLATE' },
    ];
    const basinOpts: Array<{ id: SuperDuperPoolParams['basinStyle']; label: string }> = [
      { id: 'deep_sapphire', label: 'DEEP SAPPHIRE' },
      { id: 'teal_mosaic', label: 'TEAL MOSAIC' },
      { id: 'resort_slate', label: 'RESORT SLATE' },
      { id: 'turquoise_sand', label: 'TURQUOISE SAND' },
      { id: 'simple_large_tile_blue', label: 'LARGE TILE BLUE' },
      { id: 'simple_large_tile_grey', label: 'LARGE TILE GREY' },
      { id: 'plain_white', label: 'PLAIN WHITE' },
      { id: 'plain_black', label: 'PLAIN BLACK' },
    ];

    type Pod =
      | { kind: 'range'; label: string; min: number; max: number; step: number; val: number; fmt: (v: number) => string; onChange: (v: number) => void }
      | { kind: 'cycle'; label: string; val: string; onClick: () => void };

    const curCop = copingOpts.find((c) => c.id === p.copingMatId) || copingOpts[0];
    const curBasin = basinOpts.find((b) => b.id === p.basinStyle) || basinOpts[0];

    const pods: Pod[] = [
      { kind: 'range', label: 'Width (m)', min: 3, max: 18, step: 0.25, val: p.widthM, fmt: (v) => `${v.toFixed(2)}m`, onChange: (v) => { p.widthM = v; this.rebuildPoolGeometry(pool); this.onParamsChanged?.(pool); } },
      { kind: 'range', label: 'Length (m)', min: 4, max: 24, step: 0.25, val: p.lengthM, fmt: (v) => `${v.toFixed(2)}m`, onChange: (v) => { p.lengthM = v; this.rebuildPoolGeometry(pool); this.onParamsChanged?.(pool); } },
      { kind: 'range', label: 'Depth (m)', min: 1.0, max: 2.8, step: 0.1, val: p.depthM, fmt: (v) => `${v.toFixed(1)}m`, onChange: (v) => { p.depthM = v; this.rebuildPoolGeometry(pool); this.onParamsChanged?.(pool); } },
      {
        kind: 'cycle',
        label: 'Coping Material',
        val: curCop.label,
        onClick: () => {
          p.copingMatId = copingOpts[(copingOpts.indexOf(curCop) + 1) % copingOpts.length].id;
          this.rebuildPoolGeometry(pool);
          this.onParamsChanged?.(pool);
          this.openDraggablePie(pool);
        },
      },
      {
        kind: 'cycle',
        label: 'Basin Surface',
        val: curBasin.label,
        onClick: () => {
          p.basinStyle = basinOpts[(basinOpts.indexOf(curBasin) + 1) % basinOpts.length].id;
          p.waterTintHex = this.getBasinPalette(p.basinStyle).waterTint;
          this.rebuildPoolGeometry(pool);
          this.onParamsChanged?.(pool);
          this.openDraggablePie(pool);
        },
      },
      { kind: 'range', label: 'Water Opacity', min: 0.10, max: 0.98, step: 0.02, val: p.waterOpacity, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.waterOpacity = v; this.applyWaterParamsLive(pool); this.onParamsChanged?.(pool); } },
      { kind: 'range', label: 'Mirror Reflect', min: 0.15, max: 1.5, step: 0.05, val: p.reflectionStrength, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.reflectionStrength = v; this.applyWaterParamsLive(pool); this.onParamsChanged?.(pool); } },
      { kind: 'range', label: 'Bump / Ripple', min: 0.02, max: 0.45, step: 0.01, val: p.rippleStrength, fmt: (v) => v.toFixed(2), onChange: (v) => { p.rippleStrength = v; this.applyWaterParamsLive(pool); this.onParamsChanged?.(pool); } },
    ];

    const rad = 170;
    pods.forEach((pod, i) => {
      const ang = (i / pods.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 235 + Math.cos(ang) * rad;
      const y = 235 + Math.sin(ang) * rad;
      const card = document.createElement('div');
      card.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:128px;padding:7px 9px;border-radius:11px;background:rgba(15,23,42,0.94);border:1px solid rgba(34,211,238,0.45);color:#f8fafc;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,0.45);font-size:10px;`;
      if (pod.kind === 'cycle') {
        card.style.cursor = 'pointer';
        card.innerHTML = `<div style="color:#94a3b8;font-size:9px">${pod.label}</div><div style="font-weight:700;color:#67e8f9;margin-top:2px">${pod.val} ↻</div>`;
        card.addEventListener('click', pod.onClick);
      } else {
        const valSpan = document.createElement('span');
        valSpan.style.cssText = 'color:#22d3ee;font-weight:700';
        valSpan.textContent = pod.fmt(pod.val);
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:9.5px';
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

  public exportAll(): Array<{ pos: [number, number, number]; params: Record<string, unknown> }> {
    return this.pools
      .filter((p) => p.root.isEnabled())
      .map((p) => ({
        pos: [
          Math.round(p.root.position.x * 1000) / 1000,
          Math.round(p.root.position.y * 1000) / 1000,
          Math.round(p.root.position.z * 1000) / 1000,
        ],
        params: { ...(p.params as unknown as Record<string, unknown>) },
      }));
  }

  public restoreAll(saved?: Array<{ pos: [number, number, number]; params: Record<string, unknown> }>): void {
    this.clearAll();
    if (!saved || saved.length === 0) return;
    for (const item of saved) {
      const p = this.spawnPoolAt(
        new Vector3(item.pos[0], item.pos[1], item.pos[2]),
        item.params as Partial<SuperDuperPoolParams>
      );
      if (p) this.closePie();
    }
  }

  public clearAll(): void {
    this.closePie();
    for (const s of this.groundVoidSlabs) s.dispose();
    this.groundVoidSlabs = [];
    if (this.hiddenOriginalLawn && !this.hiddenOriginalLawn.isDisposed()) {
      this.hiddenOriginalLawn.isVisible = true;
      this.hiddenOriginalLawn.isPickable = true;
    }
    this.hiddenOriginalLawn = null;
    for (const pool of this.pools) {
      for (const m of pool.meshes) m.dispose();
      for (const mat of pool.ownedMats) mat.dispose();
      for (const tex of pool.ownedTex) tex.dispose();
      if (pool.waterMat) pool.waterMat.dispose();
      if (pool.waterMirrorTex) pool.waterMirrorTex.dispose();
      if (pool.waterNormTex) pool.waterNormTex.dispose();
      if (pool.waterDetailTex) pool.waterDetailTex.dispose();
      if (pool.causticTex) pool.causticTex.dispose();
      if (pool.ledLight) pool.ledLight.dispose();
      pool.root.dispose();
    }
    this.pools = [];
  }
}
