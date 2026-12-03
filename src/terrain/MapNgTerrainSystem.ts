import {
  Scene,
  Mesh,
  VertexData,
  VertexBuffer,
  Vector3,
  PBRMaterial,
  DynamicTexture,
  Color3,
  MeshBuilder,
  ShadowGenerator,
  Texture,
  StandardMaterial,
} from '@babylonjs/core';

export type TerrainSculptMode = 'off' | 'raise' | 'lower' | 'flatten' | 'smooth';
export type TerrainPaintMaterialId = 'grass' | 'soil' | 'gravel' | 'rock' | 'sand';

export interface MapNgTerrainConfig {
  widthM: number;
  depthM: number;
  minElevationM: number;
  maxElevationM: number;
  heightmapImg?: HTMLImageElement | null;
  satelliteImg?: HTMLImageElement | null;
  resolution?: number;
}

interface PaintLayerSource {
  id: TerrainPaintMaterialId;
  label: string;
  textureUrl: string;
  fallbackBase: [number, number, number];
  fallbackAccent: [number, number, number];
}

const PAINT_SOURCES: Record<TerrainPaintMaterialId, PaintLayerSource> = {
  grass: {
    id: 'grass',
    label: 'Emerald Grass (2K PBR)',
    textureUrl: '/assets/textures/garden_lawn_pbr/diffuse.jpg',
    fallbackBase: [78, 118, 56],
    fallbackAccent: [56, 92, 42],
  },
  soil: {
    id: 'soil',
    label: 'Ground Soil & Grass (2K PBR)',
    textureUrl: '/assets/textures/exterior_grass_ground/diffuse.jpg',
    fallbackBase: [112, 86, 60],
    fallbackAccent: [78, 58, 40],
  },
  gravel: {
    id: 'gravel',
    label: 'Stone Pavers / Gravel (2K PBR)',
    textureUrl: '/assets/textures/exterior_stone_paver/diffuse.jpg',
    fallbackBase: [152, 146, 134],
    fallbackAccent: [114, 108, 98],
  },
  rock: {
    id: 'rock',
    label: 'Fair-Faced Rock / Concrete (2K PBR)',
    textureUrl: '/assets/textures/arch_concrete/diffuse.jpg',
    fallbackBase: [134, 128, 120],
    fallbackAccent: [92, 88, 82],
  },
  sand: {
    id: 'sand',
    label: 'Honed Sandstone / Sand (2K PBR)',
    textureUrl: '/assets/textures/sandstone_cladding/diffuse.jpg',
    fallbackBase: [198, 180, 144],
    fallbackAccent: [172, 152, 116],
  },
};

/**
 * High-Resolution Real-World MapNG Terrain + 100% Flat Sculptable Canvas +
 * 1024×1024 Real 2K PBR Texture Splat Painting (Separate UV Scale A & B + Soft Height Blend + POM).
 */
export class MapNgTerrainSystem {
  private scene: Scene;
  public terrainMesh: Mesh | null = null;
  private terrainMat: PBRMaterial | null = null;
  private albedoTex: DynamicTexture | null = null;
  private bumpTex: DynamicTexture | null = null;
  public pomEnabled = false;
  public pomScaleBias = 0.045;
  private brushRing: Mesh | null = null;

  public isActive = false;
  public widthM = 160;
  public depthM = 160;
  public minElevationM = -3;
  public maxElevationM = 14;
  private res = 128;

  private heights: Float32Array = new Float32Array(0);
  private positions: Float32Array = new Float32Array(0);
  private normals: Float32Array = new Float32Array(0);

  // High-resolution 1024x1024 2-Material Real PBR Splat Painting (zero blockiness!)
  private readonly texSize = 2048;
  private readonly tileSize = 256;
  private splatWeights: Float32Array = new Float32Array(2048 * 2048);
  private crispBaseMat: PBRMaterial | null = null;
  private outerCollarMeshes: Mesh[] = [];
  private outerCollarMat: PBRMaterial | null = null;
  private strokeStartHeights: Float32Array | null = null;
  private strokeStartSplat: Float32Array | null = null;
  public onStrokeUndoReady?: (action: { label: string; undo: () => void; redo: () => void }) => void;
  private layerA: TerrainPaintMaterialId = 'grass';
  private layerB: TerrainPaintMaterialId = 'soil';
  public uvScaleA = 14.0;
  public uvScaleB = 14.0;
  public blendSoftness = 0.35; // 0.08 = crisp organic edge, 0.85 = ultra-smooth gradient
  private satellitePixels: Uint8ClampedArray | null = null;
  private loadedTiles = new Map<TerrainPaintMaterialId, Uint8ClampedArray>();
  private noiseField: Float32Array = new Float32Array(256 * 256);

  // Active Sculpt / Paint tool state
  public activeTool: 'none' | 'sculpt' | 'paint' = 'none';
  public sculptMode: TerrainSculptMode = 'raise';
  public paintTargetLayer: 0 | 1 = 1;
  public brushRadiusM = 6.5;
  public brushStrength = 0.55;
  public brushFalloff = 0.65; // 0.05 = crisp hard brush edge, 1.0 = ultra-soft feathered falloff
  private flattenTargetY: number | null = null;

  public onTerrainChanged?: () => void;

  constructor(scene: Scene, _shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.buildNoiseField();
    this.createBrushCursor();
    this.preloadPbrTileTextures();
  }

  private buildNoiseField(): void {
    const N = 256;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const n1 = Math.sin(x * 0.12 + Math.cos(y * 0.1) * 2.0) * 0.5 + 0.5;
        const n2 = Math.sin(x * 0.37 - y * 0.31) * 0.5 + 0.5;
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const grain = hash - Math.floor(hash);
        this.noiseField[y * N + x] = n1 * 0.5 + n2 * 0.32 + grain * 0.18;
      }
    }
  }

  /** Preloads real 2K PBR diffuse textures into fast 256x256 tileable pixel buffers for crisp 60fps painting! */
  private preloadPbrTileTextures(): void {
    for (const src of Object.values(PAINT_SOURCES)) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = this.tileSize;
        c.height = this.tileSize;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, this.tileSize, this.tileSize);
        this.loadedTiles.set(src.id, ctx.getImageData(0, 0, this.tileSize, this.tileSize).data);
        if (this.isActive && (src.id === this.layerA || src.id === this.layerB)) {
          this.redrawSplatRect(0, 0, this.texSize - 1, this.texSize - 1);
        }
      };
      img.src = src.textureUrl;
    }
  }

  private createBrushCursor(): void {
    const ring = MeshBuilder.CreateTorus(
      'Terrain_Brush_Cursor',
      { diameter: 2, thickness: 0.14, tessellation: 44 },
      this.scene
    );
    const mat = new StandardMaterial('TerrainBrushCursorMat', this.scene);
    mat.emissiveColor = new Color3(0.22, 0.85, 1.0);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.alpha = 0.85;
    mat.disableLighting = true;
    ring.material = mat;
    ring.isPickable = false;
    ring.isVisible = false;
    ring.renderingGroupId = 1;
    this.brushRing = ring;
  }

  public captureHeightSnapshot(): { heights: Float32Array; positions: Float32Array; uvs: Float32Array | null } {
    const curUvs = this.terrainMesh?.getVerticesData(VertexBuffer.UVKind);
    return {
      heights: new Float32Array(this.heights),
      positions: new Float32Array(this.positions),
      uvs: curUvs ? new Float32Array(curUvs) : null,
    };
  }

  public restoreHeightSnapshot(snap: Float32Array | { heights: Float32Array; positions: Float32Array; uvs: Float32Array | null }): void {
    if (!this.isActive || !this.terrainMesh) return;
    if (snap instanceof Float32Array) {
      if (snap.length !== this.heights.length) return;
      this.heights.set(snap);
      for (let i = 0; i < this.heights.length; i++) {
        this.positions[i * 3 + 1] = this.heights[i];
      }
    } else {
      if (snap.heights.length !== this.heights.length) return;
      this.heights.set(snap.heights);
      if (snap.positions.length === this.positions.length) {
        this.positions.set(snap.positions);
      }
      if (snap.uvs) {
        this.terrainMesh.updateVerticesData(VertexBuffer.UVKind, new Float32Array(snap.uvs));
      }
    }
    this.recomputeNormalsRegion(0, this.res, 0, this.res);
    this.terrainMesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
    this.terrainMesh.updateVerticesData(VertexBuffer.NormalKind, this.normals);
    this.terrainMesh.refreshBoundingInfo();
    this.onTerrainChanged?.();
  }

  /**
   * CAD-Exact Flush Terrain Excavation:
   * Snaps the terrain grid perimeter ring horizontally UNDER the pool's coping slab so:
   *  - Outside the coping: ground stays 100% dead-flat flush at surfaceY (ZERO gap or dip!)
   *  - Under the coping: terrain drops straight down from surfaceY to surfaceY - depthM
   *  - Inside the basin: every terrain triangle sits strictly below the basin floor (ZERO grass inside pool!)
   */
  public carvedPoolRects: Array<{ cx: number; cz: number; hw: number; hl: number }> = [];

  public carveRectPit(cx: number, cz: number, widthM: number, lengthM: number, depthM: number, surfaceY = 0, copingWidthM = 0.42): void {
    if (!this.isActive || !this.terrainMesh) return;
    // Record protected pool footprint so Sculpt brushes NEVER overwrite or raise grass through the pool!
    const hw = widthM * 0.5 + copingWidthM * 0.65;
    const hl = lengthM * 0.5 + copingWidthM * 0.65;
    const existing = this.carvedPoolRects.find((r) => Math.abs(r.cx - cx) < 0.25 && Math.abs(r.cz - cz) < 0.25);
    if (existing) {
      existing.hw = hw;
      existing.hl = hl;
    } else {
      this.carvedPoolRects.push({ cx, cz, hw, hl });
    }
    const gridW = this.res + 1;
    const cellX = this.widthM / this.res;
    const cellZ = this.depthM / this.res;

    // Inner pit walls sit tucked 4cm inside the structural basin wall (wallT = 14cm)
    const pitMinX = cx - widthM * 0.5 - 0.04;
    const pitMaxX = cx + widthM * 0.5 + 0.04;
    const pitMinZ = cz - lengthM * 0.5 - 0.04;
    const pitMaxZ = cz + lengthM * 0.5 + 0.04;

    // Outer lip sits tucked 5cm INSIDE the outer edge of the coping so the ground outside is 100% flush!
    const copTuck = Math.max(0.20, copingWidthM - 0.05);
    const copMinX = cx - widthM * 0.5 - copTuck;
    const copMaxX = cx + widthM * 0.5 + copTuck;
    const copMinZ = cz - lengthM * 0.5 - copTuck;
    const copMaxZ = cz + lengthM * 0.5 + copTuck;

    // Exact grid indices straddling the pit boundaries
    const iLeft = Math.max(1, Math.min(this.res - 3, Math.floor((pitMinX / this.widthM + 0.5) * this.res)));
    const iRight = Math.max(iLeft + 3, Math.min(this.res - 1, Math.ceil((pitMaxX / this.widthM + 0.5) * this.res)));
    const jBottom = Math.max(1, Math.min(this.res - 3, Math.floor((pitMinZ / this.depthM + 0.5) * this.res)));
    const jTop = Math.max(jBottom + 3, Math.min(this.res - 1, Math.ceil((pitMaxZ / this.depthM + 0.5) * this.res)));

    const targetY = surfaceY - depthM;
    const uvsData = this.terrainMesh.getVerticesData(VertexBuffer.UVKind);
    const uvs = uvsData ? new Float32Array(uvsData) : null;
    let changed = false;

    const setVert = (i: number, j: number, x: number, y: number, z: number) => {
      const idx = j * gridW + i;
      this.positions[idx * 3] = x;
      this.positions[idx * 3 + 1] = y;
      this.positions[idx * 3 + 2] = z;
      this.heights[idx] = y;
      if (uvs) {
        uvs[idx * 2] = x / this.widthM + 0.5;
        uvs[idx * 2 + 1] = z / this.depthM + 0.5;
      }
      changed = true;
    };

    for (let j = jBottom; j <= jTop; j++) {
      const baseZ = (j / this.res - 0.5) * this.depthM;
      for (let i = iLeft; i <= iRight; i++) {
        const baseX = (i / this.res - 0.5) * this.widthM;
        const idx = j * gridW + i;
        let x = this.positions[idx * 3];
        let y = this.heights[idx];
        let z = this.positions[idx * 3 + 2];

        const onOuterRing = i === iLeft || i === iRight || j === jBottom || j === jTop;
        if (onOuterRing) {
          // Outer lip stays 100% flush at ground surfaceY, snapped horizontally under the coping overhang!
          if (i === iLeft) x = Math.max(baseX, Math.min(copMinX, pitMinX - 0.06));
          else if (i === iRight) x = Math.min(baseX, Math.max(copMaxX, pitMaxX + 0.06));
          if (j === jBottom) z = Math.max(baseZ, Math.min(copMinZ, pitMinZ - 0.06));
          else if (j === jTop) z = Math.min(baseZ, Math.max(copMaxZ, pitMaxZ + 0.06));
          // Prevent any vertex from crossing its uncarved neighbor
          if (i === iLeft) x = Math.min(x, pitMinX - 0.06);
          if (i === iRight) x = Math.max(x, pitMaxX + 0.06);
          if (j === jBottom) z = Math.min(z, pitMinZ - 0.06);
          if (j === jTop) z = Math.max(z, pitMaxZ + 0.06);
          y = surfaceY;
          setVert(i, j, x, y, z);
        } else {
          // Inside pit: drop strictly to targetY and snap the inner wall ring cleanly to pitMin/pitMax!
          if (i === iLeft + 1) x = pitMinX;
          else if (i === iRight - 1) x = pitMaxX;
          else x = Math.max(pitMinX + cellX * 0.05, Math.min(pitMaxX - cellX * 0.05, baseX));

          if (j === jBottom + 1) z = pitMinZ;
          else if (j === jTop - 1) z = pitMaxZ;
          else z = Math.max(pitMinZ + cellZ * 0.05, Math.min(pitMaxZ - cellZ * 0.05, baseZ));

          y = Math.min(y, targetY);
          setVert(i, j, x, y, z);
        }
      }
    }

    if (changed) {
      this.recomputeNormalsRegion(0, this.res, 0, this.res);
      this.terrainMesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
      this.terrainMesh.updateVerticesData(VertexBuffer.NormalKind, this.normals);
      if (uvs) this.terrainMesh.updateVerticesData(VertexBuffer.UVKind, uvs);
      this.terrainMesh.refreshBoundingInfo();
      this.onTerrainChanged?.();
    }
  }

  public disposeTerrain(): void {
    this.carvedPoolRects = [];
    if (this.terrainMesh) { this.terrainMesh.dispose(); this.terrainMesh = null; }
    for (const c of this.outerCollarMeshes) c.dispose();
    this.outerCollarMeshes = [];
    if (this.outerCollarMat) { this.outerCollarMat.dispose(); this.outerCollarMat = null; }
    if (this.crispBaseMat) { this.crispBaseMat.dispose(); this.crispBaseMat = null; }
    if (this.albedoTex) { this.albedoTex.dispose(); this.albedoTex = null; }
    if (this.bumpTex) { this.bumpTex.dispose(); this.bumpTex = null; }
    if (this.terrainMat) { this.terrainMat.dispose(); this.terrainMat = null; }
    this.isActive = false;
    this.satellitePixels = null;
    if (this.brushRing) this.brushRing.isVisible = false;
  }

  public getOuterCollarMeshes(): Mesh[] {
    return this.outerCollarMeshes;
  }

  public applyMaterialToOuterCollar(mat: PBRMaterial): void {
    for (const c of this.outerCollarMeshes) {
      if (!c.isDisposed()) c.material = mat;
    }
  }

  private sharedLawnDiff: Texture | null = null;
  private sharedLawnNorm: Texture | null = null;

  /**
   * Builds a razor-sharp 2K tiled PBR material for the inner sculptable plot (488px/m vs 27px/m!)
   * aligned mathematically to exact 4.2m/tile world-space UVs so Plane 1, Plane 2 & Plane 3 blend seamlessly!
   * Shares a single decoded GPU InternalTexture via .clone() so all ground planes load instantaneously with zero black frames!
   */
  private buildCrispWorldPbrMat(name: string, uvTileScaleX: number, uvTileScaleY: number, uOff = 0, vOff = 0): PBRMaterial {
    const m = new PBRMaterial(name, this.scene);
    if (!this.sharedLawnDiff) {
      this.sharedLawnDiff = new Texture('/assets/textures/garden_lawn_pbr/diffuse.jpg', this.scene);
    }
    if (!this.sharedLawnNorm) {
      this.sharedLawnNorm = new Texture('/assets/textures/garden_lawn_pbr/normal.jpg', this.scene);
    }
    const diff = this.sharedLawnDiff.clone();
    diff.wrapU = Texture.WRAP_ADDRESSMODE;
    diff.wrapV = Texture.WRAP_ADDRESSMODE;
    diff.uScale = uvTileScaleX;
    diff.vScale = uvTileScaleY;
    diff.uOffset = uOff;
    diff.vOffset = vOff;
    diff.anisotropicFilteringLevel = 16;

    const norm = this.sharedLawnNorm.clone();
    norm.wrapU = Texture.WRAP_ADDRESSMODE;
    norm.wrapV = Texture.WRAP_ADDRESSMODE;
    norm.uScale = uvTileScaleX;
    norm.vScale = uvTileScaleY;
    norm.uOffset = uOff;
    norm.vOffset = vOff;
    norm.level = 0.65;
    norm.anisotropicFilteringLevel = 8;

    m.albedoTexture = diff;
    m.bumpTexture = norm;
    m.albedoColor = Color3.White();
    m.roughness = 0.97;
    m.metallic = 0.0;
    m.metallicF0Factor = 0.02;
    m.environmentIntensity = 0.78;
    m.directIntensity = 1.0;
    m.specularIntensity = 0.0;
    m.clearCoat.isEnabled = false;
    m.enableSpecularAntiAliasing = true;
    m.maxSimultaneousLights = 5;
    m.backFaceCulling = false;
    return m;
  }

  /**
   * Builds 4 watertight outer grass collar strips from the sculpted terrain perimeter (±widthM/2, ±depthM/2)
   * out to ±125m (overlapping the 104m hollow horizon ring!) — selectable as Ground Plane 2!
   */
  private buildOuterSculptCollar(): void {
    for (const c of this.outerCollarMeshes) c.dispose();
    this.outerCollarMeshes = [];
    if (this.outerCollarMat) { this.outerCollarMat.dispose(); this.outerCollarMat = null; }

    const hw = this.widthM * 0.5;
    const hd = this.depthM * 0.5;
    const outer = Math.max(125, Math.max(hw, hd) + 60);
    if (outer <= hw + 0.5) return;

    this.outerCollarMat = this.buildCrispWorldPbrMat('TerrainOuterCollarMat', 1.0, 1.0, 0, 0);
    const collarMat = this.outerCollarMat;

    const tempStrips: Mesh[] = [];
    const makeStrip = (name: string, x0: number, x1: number, z0: number, z1: number) => {
      const w = x1 - x0;
      const d = z1 - z0;
      if (w < 0.1 || d < 0.1) return;
      const g = MeshBuilder.CreateGround(name, { width: w, height: d, subdivisions: 2 }, this.scene);
      g.position.set((x0 + x1) * 0.5, -0.005, (z0 + z1) * 0.5);
      const uvs = g.getVerticesData('uv');
      const pos = g.getVerticesData('position');
      if (uvs && pos) {
        for (let i = 0; i < pos.length / 3; i++) {
          uvs[i * 2] = (pos[i * 3] + g.position.x) / 4.2;
          uvs[i * 2 + 1] = (pos[i * 3 + 2] + g.position.z) / 4.2;
        }
        g.setVerticesData('uv', uvs);
      }
      g.material = collarMat;
      tempStrips.push(g);
    };

    // Build 4 exact non-overlapping strips & merge into ONE single seamless hollow-frame mesh (zero sub-pieces!)
    makeStrip('TerrainOuterCollar_N', -outer, outer, hd, outer);
    makeStrip('TerrainOuterCollar_S', -outer, outer, -outer, -hd);
    makeStrip('TerrainOuterCollar_W', -outer, -hw, -hd, hd);
    makeStrip('TerrainOuterCollar_E', hw, outer, -hd, hd);

    if (tempStrips.length > 0) {
      const merged = Mesh.MergeMeshes(tempStrips, true, true, undefined, false, false);
      if (merged) {
        merged.name = 'GroundPlane2_OuterEstateCollar';
        merged.material = collarMat;
        merged.receiveShadows = true;
        merged.isPickable = true;
        merged.metadata = {
          archType: 'groundPlane',
          groundZone: 'outer_collar',
          label: 'Ground Plane 2 — Outer Estate Collar',
        };
        merged.freezeWorldMatrix();
        this.outerCollarMeshes.push(merged);
      }
    }
  }

  /**
   * Builds a 1:1 metric terrain:
   * - If heightmapImg is uploaded: uses exact MapNG elevation data (minElevationM..maxElevationM)
   * - Otherwise: starts 100% FLAT (Y = 0.000m) as a clean sculpting & PBR painting canvas!
   */
  public createTerrain(config: MapNgTerrainConfig): Mesh {
    this.disposeTerrain();

    this.widthM = Math.max(20, Math.min(10000, config.widthM || 160));
    this.depthM = Math.max(20, Math.min(10000, config.depthM || 160));
    this.minElevationM = Number.isFinite(config.minElevationM) ? config.minElevationM : -3;
    this.maxElevationM = Number.isFinite(config.maxElevationM) ? config.maxElevationM : 14;
    this.res = Math.max(64, Math.min(192, config.resolution || 128));
    this.brushRadiusM = Math.max(3, Math.min(120, +(Math.max(this.widthM, this.depthM) * 0.04).toFixed(1)));
    // Auto-scale sensible default UV repeats for crisp real-world texel density
    const autoUv = Math.max(4, Math.min(36, Math.round(Math.max(this.widthM, this.depthM) / 5.5)));
    this.uvScaleA = autoUv;
    this.uvScaleB = autoUv;

    const gridW = this.res + 1;
    const totalVerts = gridW * gridW;
    this.heights = new Float32Array(totalVerts);
    this.positions = new Float32Array(totalVerts * 3);
    this.normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);

    let hmData: Uint8ClampedArray | null = null;
    let hmW = 0, hmH = 0;
    if (config.heightmapImg) {
      const c = document.createElement('canvas');
      hmW = Math.min(1024, config.heightmapImg.naturalWidth || config.heightmapImg.width || 512);
      hmH = Math.min(1024, config.heightmapImg.naturalHeight || config.heightmapImg.height || 512);
      c.width = hmW; c.height = hmH;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(config.heightmapImg, 0, 0, hmW, hmH);
        hmData = ctx.getImageData(0, 0, hmW, hmH).data;
      }
    }

    this.satellitePixels = null;
    if (config.satelliteImg) {
      const sc = document.createElement('canvas');
      sc.width = this.texSize; sc.height = this.texSize;
      const sctx = sc.getContext('2d');
      if (sctx) {
        sctx.drawImage(config.satelliteImg, 0, 0, this.texSize, this.texSize);
        this.satellitePixels = sctx.getImageData(0, 0, this.texSize, this.texSize).data;
      }
    }

    const elevRange = this.maxElevationM - this.minElevationM;

    for (let gz = 0; gz < gridW; gz++) {
      const vz = gz / this.res;
      const worldZ = (vz - 0.5) * this.depthM;
      for (let gx = 0; gx < gridW; gx++) {
        const ux = gx / this.res;
        const worldX = (ux - 0.5) * this.widthM;
        const idx = gz * gridW + gx;

        let h = 0; // Strictly FLAT (0.0m) unless user uploaded a MapNG heightmap!
        if (hmData && hmW > 0 && hmH > 0) {
          const px = Math.min(hmW - 1, Math.max(0, Math.round(ux * (hmW - 1))));
          const py = Math.min(hmH - 1, Math.max(0, Math.round((1 - vz) * (hmH - 1))));
          const pIdx = (py * hmW + px) * 4;
          const lum = (hmData[pIdx] * 0.299 + hmData[pIdx + 1] * 0.587 + hmData[pIdx + 2] * 0.114) / 255;
          h = this.minElevationM + lum * elevRange;
        }

        this.heights[idx] = h;
        const p3 = idx * 3;
        this.positions[p3] = worldX;
        this.positions[p3 + 1] = h;
        this.positions[p3 + 2] = worldZ;

        const u2 = idx * 2;
        uvs[u2] = ux;
        uvs[u2 + 1] = 1 - vz;
      }
    }

    const indices = new Uint32Array(this.res * this.res * 6);
    let ptr = 0;
    for (let gz = 0; gz < this.res; gz++) {
      for (let gx = 0; gx < this.res; gx++) {
        const tl = gz * gridW + gx;
        const tr = tl + 1;
        const bl = (gz + 1) * gridW + gx;
        const br = bl + 1;
        indices[ptr++] = tl; indices[ptr++] = bl; indices[ptr++] = tr;
        indices[ptr++] = tr; indices[ptr++] = bl; indices[ptr++] = br;
      }
    }

    this.recomputeNormalsRegion(0, this.res, 0, this.res);

    const mesh = new Mesh('MapNG_RealWorld_Terrain', this.scene);
    const vd = new VertexData();
    vd.positions = this.positions;
    vd.indices = indices;
    vd.normals = this.normals;
    vd.uvs = uvs;
    vd.applyToMesh(mesh, true);

    this.splatWeights.fill(0);
    this.albedoTex = new DynamicTexture('MapNG_Splat_Albedo', { width: this.texSize, height: this.texSize }, this.scene, true);
    this.albedoTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.albedoTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.albedoTex.anisotropicFilteringLevel = 16;

    this.bumpTex = new DynamicTexture('MapNG_Splat_BumpHeight', { width: this.texSize, height: this.texSize }, this.scene, true);
    this.bumpTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.bumpTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.bumpTex.anisotropicFilteringLevel = 8;
    this.redrawSplatRect(0, 0, this.texSize - 1, this.texSize - 1);

    const mat = new PBRMaterial('MapNG_Terrain_PBR', this.scene);
    mat.albedoTexture = this.albedoTex;
    mat.bumpTexture = this.bumpTex;
    mat.bumpTexture.level = 0.72;
    mat.useParallax = this.pomEnabled;
    mat.useParallaxOcclusion = this.pomEnabled;
    mat.parallaxScaleBias = this.pomScaleBias;
    mat.metallic = 0.0;
    mat.roughness = 0.97;
    mat.metallicF0Factor = 0.02;
    mat.environmentIntensity = 0.78;
    mat.specularIntensity = 0.0;
    mat.clearCoat.isEnabled = false;
    mat.enableSpecularAntiAliasing = true;
    mat.maxSimultaneousLights = 5;
    mat.backFaceCulling = false;
    this.terrainMat = mat;

    // Use ultra-crisp 2K world-space tiled PBR (2.4m/tile -> ~850px/m up close!) so 3rd-person grass looks razor-sharp!
    if (!this.satellitePixels) {
      const uScale = this.widthM / 2.4;
      const vScale = this.depthM / 2.4;
      this.crispBaseMat = this.buildCrispWorldPbrMat(
        'MapNG_CrispGrass_PBR',
        uScale,
        -vScale,
        -0.5 * uScale,
        0.5 * vScale
      );
      mesh.material = this.crispBaseMat;
    } else {
      mesh.material = mat;
    }
    mesh.sideOrientation = Mesh.DOUBLESIDE;
    mesh.receiveShadows = true;
    mesh.checkCollisions = true;
    mesh.isPickable = true;
    mesh.isVisible = true;
    mesh.setEnabled(true);
    mesh.refreshBoundingInfo(true);
    mesh.metadata = {
      archType: 'groundPlane',
      groundZone: 'inner_sculpt',
      label: hmData ? `Ground Plane 1 — MapNG Terrain (${this.widthM}m × ${this.depthM}m)` : `Ground Plane 1 — Inner Sculptable Plot (${this.widthM}m × ${this.depthM}m)`,
      bakeable: false,
    };

    this.terrainMesh = mesh;
    this.buildOuterSculptCollar();
    this.isActive = true;
    this.onTerrainChanged?.();
    return mesh;
  }

  public getHeightAt(worldX: number, worldZ: number): number | null {
    if (!this.isActive || this.heights.length === 0) return null;
    const ux = (worldX / this.widthM + 0.5) * this.res;
    const vz = (worldZ / this.depthM + 0.5) * this.res;
    if (ux < 0 || ux > this.res || vz < 0 || vz > this.res) return null;

    const x0 = Math.min(this.res - 1, Math.max(0, Math.floor(ux)));
    const z0 = Math.min(this.res - 1, Math.max(0, Math.floor(vz)));
    const fx = ux - x0;
    const fz = vz - z0;
    const gridW = this.res + 1;

    const h00 = this.heights[z0 * gridW + x0];
    const h10 = this.heights[z0 * gridW + x0 + 1];
    const h01 = this.heights[(z0 + 1) * gridW + x0];
    const h11 = this.heights[(z0 + 1) * gridW + x0 + 1];

    return (h00 + (h10 - h00) * fx) * (1 - fz) + (h01 + (h11 - h01) * fx) * fz;
  }

  public getNormalAt(worldX: number, worldZ: number): Vector3 {
    const eps = Math.max(0.25, this.widthM / this.res);
    const hL = this.getHeightAt(worldX - eps, worldZ);
    const hR = this.getHeightAt(worldX + eps, worldZ);
    const hD = this.getHeightAt(worldX, worldZ - eps);
    const hU = this.getHeightAt(worldX, worldZ + eps);
    if (hL === null || hR === null || hD === null || hU === null) return Vector3.Up();
    return new Vector3(hL - hR, 2 * eps, hD - hU).normalize();
  }

  public getSlopeDegreesAt(worldX: number, worldZ: number): number {
    const n = this.getNormalAt(worldX, worldZ);
    return (Math.acos(Math.max(-1, Math.min(1, n.y))) * 180) / Math.PI;
  }

  public updateBrushCursor(worldPos: Vector3 | null): void {
    if (!this.brushRing) return;
    if (!this.isActive || this.activeTool === 'none' || !worldPos) {
      this.brushRing.isVisible = false;
      return;
    }
    const y = this.getHeightAt(worldPos.x, worldPos.z);
    if (y === null) { this.brushRing.isVisible = false; return; }
    this.brushRing.isVisible = true;
    this.brushRing.position.set(worldPos.x, y + 0.12, worldPos.z);
    this.brushRing.scaling.set(this.brushRadiusM, 1, this.brushRadiusM);

    const mat = this.brushRing.material as StandardMaterial;
    if (this.activeTool === 'paint') {
      mat.emissiveColor = this.paintTargetLayer === 1 ? new Color3(0.95, 0.65, 0.22) : new Color3(0.25, 0.9, 0.45);
    } else if (this.sculptMode === 'lower') mat.emissiveColor = new Color3(0.98, 0.35, 0.35);
    else if (this.sculptMode === 'flatten') mat.emissiveColor = new Color3(0.95, 0.85, 0.25);
    else if (this.sculptMode === 'smooth') mat.emissiveColor = new Color3(0.75, 0.45, 1.0);
    else mat.emissiveColor = new Color3(0.22, 0.85, 1.0);
  }

  public beginStroke(worldPos: Vector3): void {
    this.flattenTargetY = this.getHeightAt(worldPos.x, worldPos.z);
    if (this.activeTool === 'sculpt' && this.heights.length > 0) {
      this.strokeStartHeights = new Float32Array(this.heights);
      this.strokeStartSplat = null;
    } else if (this.activeTool === 'paint' && this.splatWeights.length > 0) {
      this.strokeStartSplat = new Float32Array(this.splatWeights);
      this.strokeStartHeights = null;
    }
  }

  public endStroke(): void {
    this.flattenTargetY = null;
    if (this.terrainMesh) this.terrainMesh.refreshBoundingInfo(true);

    if (this.strokeStartHeights && this.terrainMesh) {
      const before = this.strokeStartHeights;
      const after = new Float32Array(this.heights);
      let changed = false;
      for (let i = 0; i < before.length; i++) {
        if (Math.abs(before[i] - after[i]) > 1e-4) { changed = true; break; }
      }
      if (changed) {
        const applyHeights = (arr: Float32Array) => {
          if (!this.terrainMesh) return;
          this.heights.set(arr);
          for (let i = 0; i < arr.length; i++) this.positions[i * 3 + 1] = arr[i];
          this.recomputeNormalsRegion(0, this.res, 0, this.res);
          this.terrainMesh.updateVerticesData(VertexBuffer.PositionKind, this.positions);
          this.terrainMesh.updateVerticesData(VertexBuffer.NormalKind, this.normals);
          this.terrainMesh.refreshBoundingInfo(true);
          this.onTerrainChanged?.();
        };
        this.onStrokeUndoReady?.({
          label: `Terrain Sculpt (${this.sculptMode})`,
          undo: () => applyHeights(before),
          redo: () => applyHeights(after),
        });
      }
      this.strokeStartHeights = null;
    } else if (this.strokeStartSplat && this.albedoTex) {
      const before = this.strokeStartSplat;
      const after = new Float32Array(this.splatWeights);
      let changed = false;
      for (let i = 0; i < before.length; i += 8) {
        if (Math.abs(before[i] - after[i]) > 1e-3) { changed = true; break; }
      }
      if (changed) {
        const applySplat = (arr: Float32Array) => {
          this.splatWeights.set(arr);
          this.redrawSplatRect(0, 0, this.texSize - 1, this.texSize - 1);
          this.onTerrainChanged?.();
        };
        this.onStrokeUndoReady?.({
          label: 'Terrain Paint',
          undo: () => applySplat(before),
          redo: () => applySplat(after),
        });
      }
      this.strokeStartSplat = null;
    }

    this.onTerrainChanged?.();
  }

  public sculptAt(worldPos: Vector3, dtSec = 0.016): void {
    if (!this.isActive || !this.terrainMesh || this.sculptMode === 'off') return;
    const gridW = this.res + 1;
    const cellX = this.widthM / this.res;
    const cellZ = this.depthM / this.res;

    const cx = (worldPos.x / this.widthM + 0.5) * this.res;
    const cz = (worldPos.z / this.depthM + 0.5) * this.res;
    const radCellsX = Math.ceil(this.brushRadiusM / cellX);
    const radCellsZ = Math.ceil(this.brushRadiusM / cellZ);

    const minX = Math.max(0, Math.floor(cx - radCellsX));
    const maxX = Math.min(this.res, Math.ceil(cx + radCellsX));
    const minZ = Math.max(0, Math.floor(cz - radCellsZ));
    const maxZ = Math.min(this.res, Math.ceil(cz + radCellsZ));

    const targetFlat = this.flattenTargetY ?? (this.getHeightAt(worldPos.x, worldPos.z) ?? 0);
    const rate = this.brushStrength * Math.max(0.012, Math.min(0.06, dtSec)) * 7.5;
    const snap = this.sculptMode === 'smooth' ? new Float32Array(this.heights) : null;

    for (let gz = minZ; gz <= maxZ; gz++) {
      const wz = (gz / this.res - 0.5) * this.depthM;
      for (let gx = minX; gx <= maxX; gx++) {
        const wx = (gx / this.res - 0.5) * this.widthM;
        // Protect carved Super Duper Pool basins so sculpting around a pool never buries or breaks the pool!
        if (this.carvedPoolRects.length > 0) {
          let insidePool = false;
          for (const pr of this.carvedPoolRects) {
            if (Math.abs(wx - pr.cx) <= pr.hw && Math.abs(wz - pr.cz) <= pr.hl) {
              insidePool = true;
              break;
            }
          }
          if (insidePool) continue;
        }
        const dist = Math.hypot(wx - worldPos.x, wz - worldPos.z);
        if (dist >= this.brushRadiusM) continue;
        const falloff = 0.5 * (1 + Math.cos((dist / this.brushRadiusM) * Math.PI));
        const idx = gz * gridW + gx;
        let h = this.heights[idx];

        if (this.sculptMode === 'raise') h += falloff * rate;
        else if (this.sculptMode === 'lower') h -= falloff * rate;
        else if (this.sculptMode === 'flatten') h += (targetFlat - h) * Math.min(1, falloff * this.brushStrength * 0.45);
        else if (this.sculptMode === 'smooth' && snap) {
          let sum = snap[idx] * 2, cnt = 2;
          if (gx > 0) { sum += snap[idx - 1]; cnt++; }
          if (gx < this.res) { sum += snap[idx + 1]; cnt++; }
          if (gz > 0) { sum += snap[idx - gridW]; cnt++; }
          if (gz < this.res) { sum += snap[idx + gridW]; cnt++; }
          h += (sum / cnt - h) * Math.min(1, falloff * this.brushStrength * 0.75);
        }

        this.heights[idx] = h;
        this.positions[idx * 3 + 1] = h;
      }
    }

    this.recomputeNormalsRegion(Math.max(0, minX - 1), Math.min(this.res, maxX + 1), Math.max(0, minZ - 1), Math.min(this.res, maxZ + 1));
    this.terrainMesh.updateVerticesData('position', this.positions, false, false);
    this.terrainMesh.updateVerticesData('normal', this.normals, false, false);
    this.terrainMesh.refreshBoundingInfo(true);
  }

  public setPaintMaterials(layerA: TerrainPaintMaterialId, layerB: TerrainPaintMaterialId): void {
    this.layerA = layerA;
    this.layerB = layerB;
    if (this.isActive && this.albedoTex) {
      this.redrawSplatRect(0, 0, this.texSize - 1, this.texSize - 1);
    }
  }

  public getPaintMaterials(): { layerA: TerrainPaintMaterialId; layerB: TerrainPaintMaterialId } {
    return { layerA: this.layerA, layerB: this.layerB };
  }

  public setPomEnabled(enabled: boolean, scaleBias?: number): void {
    this.pomEnabled = enabled;
    if (typeof scaleBias === 'number') this.pomScaleBias = Math.max(0.005, Math.min(0.12, scaleBias));
    if (this.terrainMat) {
      this.terrainMat.useParallax = this.pomEnabled;
      this.terrainMat.useParallaxOcclusion = this.pomEnabled;
      this.terrainMat.parallaxScaleBias = this.pomScaleBias;
      if (this.terrainMat.bumpTexture) this.terrainMat.bumpTexture.level = this.pomEnabled ? 1.1 : 0.72;
    }
  }

  public setLayerUvScales(scaleA: number, scaleB: number, blendSoftness?: number): void {
    this.uvScaleA = Math.max(0.25, Math.min(160, scaleA || 14));
    this.uvScaleB = Math.max(0.25, Math.min(160, scaleB || 14));
    if (typeof blendSoftness === 'number') this.blendSoftness = Math.max(0.06, Math.min(0.95, blendSoftness));
    if (this.isActive && this.albedoTex) {
      this.redrawSplatRect(0, 0, this.texSize - 1, this.texSize - 1);
    }
  }

  public paintAt(worldPos: Vector3): void {
    if (!this.isActive || !this.albedoTex) return;
    if (this.terrainMesh && this.terrainMat && this.terrainMesh.material !== this.terrainMat) {
      this.terrainMesh.material = this.terrainMat;
    }
    const ux = worldPos.x / this.widthM + 0.5;
    const vz = worldPos.z / this.depthM + 0.5;
    if (ux < 0 || ux > 1 || vz < 0 || vz > 1) return;

    const cx = ux * (this.texSize - 1);
    const cy = (1 - vz) * (this.texSize - 1);
    const radPxX = Math.max(3, (this.brushRadiusM / this.widthM) * this.texSize);
    const radPxY = Math.max(3, (this.brushRadiusM / this.depthM) * this.texSize);

    const minX = Math.max(0, Math.floor(cx - radPxX));
    const maxX = Math.min(this.texSize - 1, Math.ceil(cx + radPxX));
    const minY = Math.max(0, Math.floor(cy - radPxY));
    const maxY = Math.min(this.texSize - 1, Math.ceil(cy + radPxY));

    const targetW = this.paintTargetLayer === 1 ? 1.0 : 0.0;
    const alpha = Math.max(0.06, Math.min(0.85, this.brushStrength * 0.45));
    const soft = Math.max(0.04, Math.min(1.0, this.brushFalloff));
    const innerR = 1.0 - soft;

    for (let py = minY; py <= maxY; py++) {
      const dy = (py - cy) / radPxY;
      for (let px = minX; px <= maxX; px++) {
        const dx = (px - cx) / radPxX;
        const d = Math.hypot(dx, dy);
        if (d >= 1.0) continue;
        const t = d <= innerR ? 0 : (d - innerR) / soft;
        const falloff = 0.5 * (1 + Math.cos(t * Math.PI));
        const idx = py * this.texSize + px;
        this.splatWeights[idx] += (targetW - this.splatWeights[idx]) * falloff * alpha;
      }
    }

    this.redrawSplatRect(minX, minY, maxX, maxY);
  }

  private redrawSplatRect(minX: number, minY: number, maxX: number, maxY: number): void {
    if (!this.albedoTex) return;
    const ctx = this.albedoTex.getContext() as unknown as CanvasRenderingContext2D;
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    if (w <= 0 || h <= 0) return;

    const imgData = ctx.createImageData(w, h);
    const data = imgData.data;
    const bCtx = this.bumpTex ? (this.bumpTex.getContext() as unknown as CanvasRenderingContext2D) : null;
    const bumpImg = bCtx ? bCtx.createImageData(w, h) : null;
    const bData = bumpImg ? bumpImg.data : null;

    const tileA = this.loadedTiles.get(this.layerA);
    const tileB = this.loadedTiles.get(this.layerB);
    const srcA = PAINT_SOURCES[this.layerA];
    const srcB = PAINT_SOURCES[this.layerB];
    const T = this.tileSize;
    const invTex = 1 / this.texSize;
    const contrast = 1 / Math.max(0.08, this.blendSoftness);

    for (let row = 0; row < h; row++) {
      const py = minY + row;
      const vNorm = py * invTex;
      const tyA = Math.floor((vNorm * this.uvScaleA * T) % T);
      const tyB = Math.floor((vNorm * this.uvScaleB * T) % T);
      const ny = py & 255;

      for (let col = 0; col < w; col++) {
        const px = minX + col;
        const uNorm = px * invTex;
        const txA = Math.floor((uNorm * this.uvScaleA * T) % T);
        const txB = Math.floor((uNorm * this.uvScaleB * T) % T);
        const idx = py * this.texSize + px;
        const n = this.noiseField[(ny << 8) | (px & 255)];

        let rA: number, gA: number, bA: number;
        if (this.satellitePixels) {
          const sp = idx * 4;
          rA = this.satellitePixels[sp]; gA = this.satellitePixels[sp + 1]; bA = this.satellitePixels[sp + 2];
        } else if (tileA) {
          const tp = (tyA * T + txA) * 4;
          rA = tileA[tp]; gA = tileA[tp + 1]; bA = tileA[tp + 2];
        } else {
          rA = srcA.fallbackAccent[0] + (srcA.fallbackBase[0] - srcA.fallbackAccent[0]) * n;
          gA = srcA.fallbackAccent[1] + (srcA.fallbackBase[1] - srcA.fallbackAccent[1]) * n;
          bA = srcA.fallbackAccent[2] + (srcA.fallbackBase[2] - srcA.fallbackAccent[2]) * n;
        }

        let rB: number, gB: number, bB: number;
        if (tileB) {
          const tp = (tyB * T + txB) * 4;
          rB = tileB[tp]; gB = tileB[tp + 1]; bB = tileB[tp + 2];
        } else {
          rB = srcB.fallbackAccent[0] + (srcB.fallbackBase[0] - srcB.fallbackAccent[0]) * n;
          gB = srcB.fallbackAccent[1] + (srcB.fallbackBase[1] - srcB.fallbackAccent[1]) * n;
          bB = srcB.fallbackAccent[2] + (srcB.fallbackBase[2] - srcB.fallbackAccent[2]) * n;
        }

        const rawW = this.splatWeights[idx];
        const heightMod = ((rB * 0.3 + gB * 0.59 + bB * 0.11) / 255 - 0.5) * 0.28 + (n - 0.5) * 0.16;
        const blend = rawW <= 0.002 ? 0 : rawW >= 0.998 ? 1 : Math.max(0, Math.min(1, (rawW - 0.5 + heightMod) * contrast + 0.5));

        const out = (row * w + col) * 4;
        const rOut = Math.round(rA + (rB - rA) * blend);
        const gOut = Math.round(gA + (gB - gA) * blend);
        const bOut = Math.round(bA + (bB - bA) * blend);
        data[out] = rOut;
        data[out + 1] = gOut;
        data[out + 2] = bOut;
        data[out + 3] = 255;

        if (bData) {
          const lum = (rOut * 0.299 + gOut * 0.587 + bOut * 0.114) / 255;
          bData[out] = 128;
          bData[out + 1] = 128;
          bData[out + 2] = 255;
          bData[out + 3] = Math.round(lum * 255);
        }
      }
    }

    ctx.putImageData(imgData, minX, minY);
    this.albedoTex.update(false);
    if (bCtx && bumpImg && this.bumpTex) {
      bCtx.putImageData(bumpImg, minX, minY);
      this.bumpTex.update(false);
    }
  }

  private recomputeNormalsRegion(minX: number, maxX: number, minZ: number, maxZ: number): void {
    const gridW = this.res + 1;
    const cellX = this.widthM / this.res;
    const cellZ = this.depthM / this.res;
    for (let gz = minZ; gz <= maxZ; gz++) {
      const zPrev = Math.max(0, gz - 1);
      const zNext = Math.min(this.res, gz + 1);
      for (let gx = minX; gx <= maxX; gx++) {
        const xPrev = Math.max(0, gx - 1);
        const xNext = Math.min(this.res, gx + 1);
        const hL = this.heights[gz * gridW + xPrev];
        const hR = this.heights[gz * gridW + xNext];
        const hD = this.heights[zPrev * gridW + gx];
        const hU = this.heights[zNext * gridW + gx];
        const nx = (hL - hR) / ((xNext - xPrev) * cellX || 1);
        const nz = (hD - hU) / ((zNext - zPrev) * cellZ || 1);
        const inv = 1 / Math.hypot(nx, 1.0, nz);
        const p3 = (gz * gridW + gx) * 3;
        this.normals[p3] = nx * inv;
        this.normals[p3 + 1] = inv;
        this.normals[p3 + 2] = nz * inv;
      }
    }
  }
}
