import {
  Scene,
  AbstractMesh,
  PBRMaterial,
  DynamicTexture,
  Texture,
  HDRCubeTexture,
  MirrorTexture,
  RenderTargetTexture,
  Plane,
  Color3,
  Matrix,
} from '@babylonjs/core';
import { createUE5ArchitecturalGlassMaterial, UE5ThinGlassPlugin } from './UE5ThinGlassPlugin';

export type SuperDuperMaterialKind =
  | 'mown_grass'
  | 'arch_concrete'
  | 'arch_concrete_2'
  | 'pro_wood'
  | 'pro_glass'
  | 'pro_metal'
  | 'pro_water'
  | 'pro_soil'
  | 'pro_sleeper'
  | 'pro_floor_tiles'
  | 'pro_street'
  | 'pro_plastic'
  | 'pro_lacquer';

export interface SuperDuperPlasticParams {
  finish: 'glossy_abs' | 'polycarbonate' | 'soft_touch_matte' | 'frosted_acrylic';
  color: string;
  roughness: number;        // 0.04..0.85
  clearcoat: number;        // 0..1.0
  clearcoatRough: number;   // 0.02..0.40
  specularF0: number;       // 0.3..1.5
  envRefl: number;          // 0.5..2.4
  microGrain: number;       // 0..1.0 (subtle molded ABS surface grain)
}

export interface SuperDuperLacquerParams {
  finish: 'piano_black' | 'studio_crimson' | 'pearl_white' | 'satin_auto' | 'metallic_flake';
  color: string;
  clearcoat: number;        // 0.4..1.0
  clearcoatRough: number;   // 0.01..0.25
  metallicFlake: number;    // 0..0.95
  roughness: number;        // 0.02..0.45
  envRefl: number;          // 0.8..2.8
  ior: number;              // 1.4..2.0
}

export interface SuperDuperFloorTilesParams {
  pattern: 'grid' | 'brick' | 'checker' | 'herringbone' | 'block_mosaic';
  scheme: 'terrazzo_grey' | 'warm_travertine' | 'classic_bw' | 'terracotta_cream' | 'retail_brand' | 'emerald_marble' | 'custom';
  color1: string;
  color2: string;
  color3: string;
  groutColor: string;
  tileCount: number;        // 2..16 tiles per repeat
  groutWidth: number;       // 0.005..0.08
  bevelDepth: number;       // 0..2.0 (normal map strength)
  roughness: number;        // 0.05..0.95
  clearcoat: number;        // 0..1.0 (ceramic/porcelain glaze)
  variation: number;        // 0..1.0 (per-tile tone variation)
  speckle: number;          // 0..1.0 (stone/terrazzo micro-grain)
  uvScale: number;          // 0.25..40
}

export interface SuperDuperStreetParams {
  condition: 'dry_asphalt' | 'fresh_tarmac' | 'wet_rain' | 'sun_faded';
  wetness: number;          // 0..1.0 (darkens road + boosts glossy wet clearcoat!)
  roughness: number;        // 0.10..1.0
  bumpDepth: number;        // 0..2.5
  uvScale: number;          // 0.25..40
  tint: string;             // hex
}

export interface SuperDuperSleeperParams {
  variation: 'weathered_oak' | 'dark_creosote' | 'silvered_driftwood' | 'warm_jarrah';
  pomEnabled: boolean;      // True 3D Parallax Occlusion Mapping on deep timber splits & grain!
  pomDepth: number;         // 0..0.12 (parallaxScaleBias)
  bumpDepth: number;        // 0..2.5 (normal map strength)
  uvScale: number;          // 0.25..40
  roughness: number;        // 0.35..1.0
  tint: string;             // hex (#ffffff = untouched natural photo)
  // Legacy optional fields kept for backward-compat with saved projects
  grainDepth?: number;
  crackWeathering?: number;
}

export interface SuperDuperSoilParams {
  variation: 'rich_dark_loam' | 'damp_peat' | 'bark_mulch' | 'highveld_clay';
  pomEnabled: boolean;      // True 3D Parallax Occlusion Mapping from real heightmap!
  pomDepth: number;         // 0..0.14 (parallaxScaleBias)
  moisture: number;         // 0..1 (darkens soil, lowers roughness & activates damp sheen)
  bumpDepth: number;        // 0..2.5 (normal map strength)
  uvScale: number;          // 0.25..40
  roughness: number;        // 0.25..1.0
  tint: string;             // hex (#ffffff = untouched natural photo)
  // Legacy optional field kept for backward-compat
  clodDetail?: number;
}

export interface SuperDuperMetalParams {
  finish: 'brushed_steel' | 'anodized_black' | 'champagne_brass' | 'arch_bronze' | 'mirror_chrome';
  pattern: 'fine_brushed' | 'arch_panels' | 'ribbed_cladding' | 'smooth_satin';
  metallic: number;         // 0.50..1.00
  roughness: number;        // 0.04..0.75
  brushStrength: number;    // 0.0..1.0
  clearcoat: number;        // 0.0..1.0
  anisotropy?: number;      // 0.0..1.0 (Anisotropic GGX directional brushed highlight!)
  anisotropyAngle?: number; // 0..180 deg
  uvScale: number;          // 0.25..40
  tint: string;             // hex
}

export interface SuperDuperWaterParams {
  opacity: number;          // 0.10..0.98
  reflectionStrength: number; // 0.15..1.50
  rippleStrength: number;   // 0.02..0.55 (normal/bump depth)
  rippleScale: number;      // 3..24 (world/UV scale)
  rippleSpeed: number;      // 0.0..2.2
  roughness: number;        // 0.01..0.25
  tint: string;             // hex
}

export interface SuperDuperWoodParams {
  style: 'vertical_slats' | 'wide_planks' | 'herringbone' | 'fluted_acoustic';
  slatCount: number;       // 4..28
  grooveContrast: number;  // 0..1
  pbrShowThrough: number;  // 0..1
  uvScale: number;         // 0.25..40
  roughness: number;       // 0.18..0.92
  stainTint: string;       // hex
}

export interface SuperDuperGrassParams {
  style: 'stripes' | 'boxes' | 'diagonal' | 'organic';
  patternSize: number;     // 2..20 repeats across tile
  mowContrast: number;     // 0..1
  pbrShowThrough: number;  // 0..1 (amount of real 2K PBR grass texture shown through)
  uvScale: number;         // 0.25..40
  roughness: number;       // 0.55..1.0
  lushTint: string;        // hex
}

export interface SuperDuperConcreteParams {
  style: 'board_formed' | 'cast_panels' | 'polished_trowel' | 'brutalist';
  panelSize: number;       // 2..16
  seamContrast: number;    // 0..1
  pbrShowThrough: number;  // 0..1
  bumpDepth?: number;      // 0..2.0 (for Concrete 2 real 2K normal map!)
  sheen?: number;          // 0..1.0 (Velvety stucco / plaster GGX Micro-Sheen!)
  uvScale: number;         // 0.25..40
  roughness: number;       // 0.18..0.98
  tint: string;            // hex
}

export interface SuperDuperGlassParams {
  fakeReflection: number;     // 0..1.8
  reflectionUvScale?: number; // 0.25..6.0 (scales Canary Wharf reflection & surface wave)
  reflectionRotate?: number;  // 0..360 deg
  fakeRefraction: number;     // 0..1.0 (thermal bow + refraction distortion)
  fresnelPower: number;       // 1.0..5.0
  baseOpacity: number;        // 0.05..0.65
  ior: number;                // 1.1..2.2
  roughness: number;          // 0.01..0.42
  tint: string;               // hex
}

interface SuperDuperInstance {
  kind: SuperDuperMaterialKind;
  material: PBRMaterial;
  dynTex?: DynamicTexture;
  normTex?: DynamicTexture;
  roughTex?: DynamicTexture;
  detailTex?: DynamicTexture;
  mirrorTex?: MirrorTexture;
  glassPlugin?: UE5ThinGlassPlugin;
  grass?: SuperDuperGrassParams;
  concrete?: SuperDuperConcreteParams;
  wood?: SuperDuperWoodParams;
  glass?: SuperDuperGlassParams;
  metal?: SuperDuperMetalParams;
  water?: SuperDuperWaterParams;
  soil?: SuperDuperSoilParams;
  sleeper?: SuperDuperSleeperParams;
  floorTiles?: SuperDuperFloorTilesParams;
  street?: SuperDuperStreetParams;
  plastic?: SuperDuperPlasticParams;
  lacquer?: SuperDuperLacquerParams;
}

/**
 * Super Duper Materials Engine + Draggable Zero-Blur Radial Pie Menu:
 * - Hybrid Real 2K PBR + Live Procedural Architectural Shaders for:
 *     1) 🌿 Super Duper Mown Grass (Stripes / Boxes / Diagonal / Organic + Real PBR Show-Through)
 *     2) 🧱 Super Duper Architectural Concrete (Grey Tones / Cast Panels / Board-Formed / Trowel / Brutalist + Real PBR)
 *     3) 🪵 Super Duper Architectural Wood (Vertical Slats / Wide Planks / Herringbone / Fluted + Real 2K PBR)
 *     4) 🪟 Super Duper Pro Glass (Canary Wharf 2K HDRI Fake Reflections, Fake Refraction/Distortion, Fresnel, IOR)
 * - ZERO background blur & fully draggable center hub so you observe the live 3D view completely unobstructed!
 */
export class SuperDuperMaterialSystem {
  private scene: Scene;
  private instances = new WeakMap<AbstractMesh, SuperDuperInstance>();
  private instanceByMeshName = new Map<string, SuperDuperInstance>();
  private pbrImgCache = new Map<string, HTMLImageElement>();
  private glassFakeHdri: HDRCubeTexture | null = null;
  private pieEl: HTMLDivElement | null = null;
  private piePos = { x: 0, y: 0, initialized: false };

  constructor(scene: Scene) {
    this.scene = scene;
    this.preloadPbrImage('/assets/textures/garden_lawn_pbr/diffuse.jpg');
    this.preloadPbrImage('/assets/textures/arch_concrete/diffuse.jpg');
    this.preloadPbrImage('/assets/textures/plastered_concrete_2/diffuse.jpg');
    this.preloadPbrImage('/assets/textures/natural_oak/diffuse.jpg');
  }

  private getCanaryWharfFakeReflHdri(): HDRCubeTexture {
    if (!this.glassFakeHdri) {
      this.glassFakeHdri = new HDRCubeTexture('/assets/hdri/canary_wharf_2k.hdr', this.scene, 512, false, true, false, true);
      this.glassFakeHdri.anisotropicFilteringLevel = 8;
    }
    return this.glassFakeHdri;
  }

  private preloadPbrImage(url: string): Promise<HTMLImageElement | null> {
    const existing = this.pbrImgCache.get(url);
    if (existing && existing.complete && existing.naturalWidth > 0) return Promise.resolve(existing);
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.pbrImgCache.set(url, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  private isMaterialAlive(mat: PBRMaterial | null | undefined): boolean {
    return Boolean(mat && this.scene.materials.includes(mat));
  }

  public getMeshSuperDuperKind(mesh: AbstractMesh | null): SuperDuperMaterialKind | null {
    if (!mesh) return null;
    const inst = this.instances.get(mesh) || this.instanceByMeshName.get(mesh.name);
    if (!inst) return null;
    if (mesh.material !== inst.material || !this.isMaterialAlive(inst.material)) {
      this.unregisterMesh(mesh);
      return null;
    }
    return inst.kind;
  }

  public getMeshInstance(mesh: AbstractMesh | null): SuperDuperInstance | null {
    if (!mesh) return null;
    const inst = this.instances.get(mesh) || this.instanceByMeshName.get(mesh.name);
    if (!inst) return null;
    if (mesh.material !== inst.material || !this.isMaterialAlive(inst.material)) {
      this.unregisterMesh(mesh);
      return null;
    }
    return inst;
  }

  /**
   * Cleanly detaches any Super Duper Material tracking from a mesh (e.g. when replaced by a regular PBR
   * material, Blank Material, or another Super Duper Material) and pauses unused MirrorTexture updates.
   */
  public unregisterMesh(mesh: AbstractMesh | null): void {
    if (!mesh) return;
    const prev = this.instances.get(mesh) || this.instanceByMeshName.get(mesh.name);
    if (prev?.mirrorTex) {
      try {
        prev.mirrorTex.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      } catch {}
    }
    this.instances.delete(mesh);
    this.instanceByMeshName.delete(mesh.name);
  }

  /**
   * Restores a previously detached Super Duper Material instance onto a mesh (used by Undo / Redo).
   */
  public restoreMeshInstance(mesh: AbstractMesh, inst: SuperDuperInstance | null): void {
    if (!inst || !this.isMaterialAlive(inst.material)) {
      this.unregisterMesh(mesh);
      return;
    }
    this.instances.set(mesh, inst);
    this.instanceByMeshName.set(mesh.name, inst);
    mesh.material = inst.material;
    if (inst.mirrorTex) {
      try {
        inst.mirrorTex.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
      } catch {}
    }
  }

  /**
   * Ensures any building mesh (including imported GLB primitives with missing/collapsed UVs)
   * has clean world-space tri-planar UVs so Super Duper Wood, Concrete, Metal & Glass Imperfections
   * always display crisp detail and bake cleanly!
   */
  private ensureValidMeshUVs(mesh: AbstractMesh): void {
    const pos = mesh.getVerticesData('position');
    if (!pos || pos.length < 9) return;
    const uvs = mesh.getVerticesData('uv');
    let needsGen = !uvs || uvs.length < 2;
    if (!needsGen && uvs) {
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (let i = 0; i < uvs.length; i += 2) {
        const u = uvs[i];
        const v = uvs[i + 1];
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
      if (!Number.isFinite(minU) || (maxU - minU < 0.005 && maxV - minV < 0.005)) {
        needsGen = true;
      }
    }
    if (!needsGen) return;

    const norms = mesh.getVerticesData('normal');
    const count = pos.length / 3;
    const gen = new Float32Array(count * 2);
    const invTile = 1 / 2.2;
    for (let i = 0; i < count; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];
      const nx = norms ? Math.abs(norms[i * 3]) : 0;
      const ny = norms ? Math.abs(norms[i * 3 + 1]) : 1;
      const nz = norms ? Math.abs(norms[i * 3 + 2]) : 0;
      if (ny >= nx && ny >= nz) {
        gen[i * 2] = x * invTile;
        gen[i * 2 + 1] = z * invTile;
      } else if (nz >= nx) {
        gen[i * 2] = x * invTile;
        gen[i * 2 + 1] = y * invTile;
      } else {
        gen[i * 2] = z * invTile;
        gen[i * 2 + 1] = y * invTile;
      }
    }
    mesh.setVerticesData('uv', gen, true);
  }

  public applyToMesh(mesh: AbstractMesh, kind: SuperDuperMaterialKind, openPie = true): void {
    this.ensureValidMeshUVs(mesh);
    let inst = this.instances.get(mesh) || this.instanceByMeshName.get(mesh.name);
    // ALWAYS cleanly replace the mesh's current material whenever:
    // 1) switching from one Super Duper Material to another Super Duper Material (inst.kind !== kind), OR
    // 2) the mesh's current material was replaced externally (mesh.material !== inst.material) or disposed.
    if (inst && (inst.kind !== kind || mesh.material !== inst.material || !this.isMaterialAlive(inst.material))) {
      if (inst.mirrorTex) {
        try {
          inst.mirrorTex.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
        } catch {}
      }
      this.instances.delete(mesh);
      this.instanceByMeshName.delete(mesh.name);
      inst = undefined;
    }
    if (!inst) {
      if (kind === 'mown_grass') {
        const isWorldUvGround = mesh.metadata?.groundZone === 'outer_collar' || mesh.metadata?.groundZone === 'horizon_ring';
        const dynTex = new DynamicTexture(`SD_MownGrass_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_MownGrassMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.metallic = 0.0;
        mat.roughness = 0.97;
        mat.metallicF0Factor = 0.02;
        mat.specularIntensity = 0.0;
        mat.clearCoat.isEnabled = false;
        mat.environmentIntensity = 0.78;
        mat.directIntensity = 1.0;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          grass: {
            style: 'stripes',
            patternSize: 6,
            mowContrast: 0.42,
            pbrShowThrough: 0.85,
            uvScale: isWorldUvGround ? 0.35 : 6.0,
            roughness: 0.97,
            lushTint: '#7ab03d',
          },
        };
        this.instances.set(mesh, inst);
        void this.renderGrassTexture(inst);
      } else if (kind === 'arch_concrete') {
        const dynTex = new DynamicTexture(`SD_Concrete_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_ConcreteMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.metallic = 0.0;
        mat.roughness = 0.68;
        mat.environmentIntensity = 0.9;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          concrete: {
            style: 'cast_panels',
            panelSize: 4,
            seamContrast: 0.55,
            pbrShowThrough: 0.82,
            uvScale: 3.0,
            roughness: 0.68,
            tint: '#d6d4cf',
          },
        };
        this.instances.set(mesh, inst);
        void this.renderConcreteTexture(inst);
      } else if (kind === 'arch_concrete_2') {
        const dynTex = new DynamicTexture(`SD_Concrete2_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const pbrNorm = new Texture('/assets/textures/plastered_concrete_2/normal.jpg', this.scene);
        pbrNorm.wrapU = Texture.WRAP_ADDRESSMODE;
        pbrNorm.wrapV = Texture.WRAP_ADDRESSMODE;
        pbrNorm.anisotropicFilteringLevel = 8;
        pbrNorm.level = 0.85;
        const pbrRough = new Texture('/assets/textures/plastered_concrete_2/roughness.jpg', this.scene);
        pbrRough.wrapU = Texture.WRAP_ADDRESSMODE;
        pbrRough.wrapV = Texture.WRAP_ADDRESSMODE;
        pbrRough.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_Concrete2Mat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.bumpTexture = pbrNorm;
        mat.metallicTexture = pbrRough;
        mat.useRoughnessFromMetallicTextureGreen = true;
        mat.useRoughnessFromMetallicTextureAlpha = false;
        mat.metallic = 0.0;
        mat.roughness = 0.78;
        mat.environmentIntensity = 0.92;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          concrete: {
            style: 'cast_panels',
            panelSize: 4,
            seamContrast: 0.45,
            pbrShowThrough: 0.88,
            bumpDepth: 0.85,
            uvScale: 2.5,
            roughness: 0.78,
            tint: '#e4e0d8',
          },
        };
        this.instances.set(mesh, inst);
        void this.renderConcreteTexture(inst);
      } else if (kind === 'pro_wood') {
        const dynTex = new DynamicTexture(`SD_Wood_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_WoodMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.metallic = 0.0;
        mat.roughness = 0.56;
        mat.environmentIntensity = 0.92;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          wood: {
            style: 'vertical_slats',
            slatCount: 14,
            grooveContrast: 0.65,
            pbrShowThrough: 0.85,
            uvScale: 2.5,
            roughness: 0.56,
            stainTint: '#b87a44',
          },
        };
        this.instances.set(mesh, inst);
        void this.renderWoodTexture(inst);
      } else if (kind === 'pro_metal') {
        const dynTex = new DynamicTexture(`SD_MetalDiff_${mesh.name}_${Date.now()}`, { width: 512, height: 512 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const normTex = new DynamicTexture(`SD_MetalNorm_${mesh.name}_${Date.now()}`, { width: 512, height: 512 }, this.scene, true);
        normTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_ProMetalMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.bumpTexture = normTex;
        mat.metallic = 0.94;
        mat.roughness = 0.24;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.35;
        mat.clearCoat.roughness = 0.14;
        mat.environmentIntensity = 1.35;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          normTex,
          metal: {
            finish: 'brushed_steel',
            pattern: 'fine_brushed',
            metallic: 0.94,
            roughness: 0.24,
            brushStrength: 0.55,
            clearcoat: 0.35,
            uvScale: 2.5,
            tint: '#c8cdd4',
          },
        };
        this.instances.set(mesh, inst);
        this.renderMetalTexture(inst);
      } else if (kind === 'pro_water') {
        const normTex = this.createOrganicWaterNormal(`SD_WaterFbmMain_${mesh.name}_${Date.now()}`, 1.7, 4, 2.2);
        const detailTex = this.createOrganicWaterNormal(`SD_WaterFbmMicro_${mesh.name}_${Date.now()}`, 8.3, 8, 1.8);
        detailTex.uScale = 2.783;
        detailTex.vScale = 2.783;
        detailTex.wAng = 0.646;

        mesh.computeWorldMatrix(true);
        const waterY = mesh.getBoundingInfo().boundingBox.maximumWorld.y;
        const mirrorTex = new MirrorTexture(`SD_WaterMirror_${mesh.name}_${Date.now()}`, 512, this.scene, true);
        mirrorTex.mirrorPlane = new Plane(0, -1, 0, waterY);
        mirrorTex.level = 0.95;
        mirrorTex.adaptiveBlurKernel = 6;
        if (mirrorTex.renderList) {
          for (const m of this.scene.meshes) {
            if (!m || m.isDisposed() || !m.isVisible || m === mesh) continue;
            if (m.name.includes('Gizmo') || m.name.includes('SnapGuide') || m.name.includes('BrushRing')) continue;
            mirrorTex.renderList.push(m);
          }
        }

        const mat = new PBRMaterial(`SD_ProWaterMat_${Date.now()}`, this.scene);
        mat.albedoColor = Color3.FromHexString('#074e6c');
        mat.bumpTexture = normTex;
        mat.reflectionTexture = mirrorTex;
        mat.detailMap.isEnabled = true;
        mat.detailMap.texture = detailTex;
        mat.detailMap.bumpLevel = 0.095;
        mat.detailMap.roughnessBlendLevel = 0.0;
        mat.metallic = 0.04;
        mat.roughness = 0.02;
        mat.indexOfRefraction = 1.333;
        mat.alpha = 0.58;
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        mat.useRadianceOverAlpha = true;
        mat.useSpecularOverAlpha = true;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.012;
        mat.environmentIntensity = 1.85;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          normTex,
          detailTex,
          mirrorTex,
          water: {
            opacity: 0.58,
            reflectionStrength: 0.95,
            rippleStrength: 0.15,
            rippleScale: 11.5,
            rippleSpeed: 0.85,
            roughness: 0.02,
            tint: '#074e6c',
          },
        };
        this.instances.set(mesh, inst);
        this.applyWaterParams(inst);
      } else if (kind === 'pro_soil') {
        const diffTex = new Texture('/assets/textures/pbr/soil_pbr_diff.jpg', this.scene, false, true);
        diffTex.wrapU = Texture.WRAP_ADDRESSMODE;
        diffTex.wrapV = Texture.WRAP_ADDRESSMODE;
        diffTex.anisotropicFilteringLevel = 8;
        const normPomTex = new Texture('/assets/textures/pbr/soil_pbr_normal_pom.png', this.scene, false, true);
        normPomTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normPomTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normPomTex.anisotropicFilteringLevel = 8;
        const roughTex = new Texture('/assets/textures/pbr/soil_pbr_rough.jpg', this.scene, false, true);
        roughTex.wrapU = Texture.WRAP_ADDRESSMODE;
        roughTex.wrapV = Texture.WRAP_ADDRESSMODE;
        roughTex.anisotropicFilteringLevel = 8;

        const mat = new PBRMaterial(`SD_ProSoilMat_${Date.now()}`, this.scene);
        mat.albedoTexture = diffTex;
        mat.bumpTexture = normPomTex;
        mat.metallicTexture = roughTex;
        mat.useRoughnessFromMetallicTextureAlpha = false;
        mat.useRoughnessFromMetallicTextureGreen = true;
        mat.useMetallnessFromMetallicTextureBlue = false;
        mat.metallic = 0.0;
        mat.roughness = 0.90;
        mat.useParallax = true;
        mat.useParallaxOcclusion = true;
        mat.parallaxScaleBias = 0.022;
        mat.environmentIntensity = 0.78;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          soil: {
            variation: 'rich_dark_loam',
            pomEnabled: true,
            pomDepth: 0.022,
            moisture: 0.28,
            bumpDepth: 0.82,
            uvScale: 3.0,
            roughness: 0.90,
            tint: '#c8b4a0',
          },
        };
        this.instances.set(mesh, inst);
        this.renderSoilTexture(inst);
      } else if (kind === 'pro_sleeper') {
        const diffTex = new Texture('/assets/textures/pbr/sleeper_timber_diff.jpg', this.scene, false, true);
        diffTex.wrapU = Texture.WRAP_ADDRESSMODE;
        diffTex.wrapV = Texture.WRAP_ADDRESSMODE;
        diffTex.anisotropicFilteringLevel = 8;
        const normPomTex = new Texture('/assets/textures/pbr/sleeper_timber_normal_pom.png', this.scene, false, true);
        normPomTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normPomTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normPomTex.anisotropicFilteringLevel = 8;

        const mat = new PBRMaterial(`SD_SleeperMat_${Date.now()}`, this.scene);
        mat.albedoTexture = diffTex;
        mat.bumpTexture = normPomTex;
        mat.roughness = 0.86;
        mat.metallic = 0.0;
        mat.useParallax = true;
        mat.useParallaxOcclusion = true;
        mat.parallaxScaleBias = 0.045;
        mat.environmentIntensity = 0.80;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          sleeper: {
            variation: 'weathered_oak',
            pomEnabled: true,
            pomDepth: 0.045,
            bumpDepth: 1.45,
            uvScale: 1.0,
            roughness: 0.86,
            tint: '#ffffff',
          },
        };
        this.instances.set(mesh, inst);
        this.renderSleeperTexture(inst);
      } else if (kind === 'pro_floor_tiles') {
        const dynTex = new DynamicTexture(`SD_FloorTilesDiff_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const normTex = new DynamicTexture(`SD_FloorTilesNorm_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        normTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normTex.anisotropicFilteringLevel = 8;

        const mat = new PBRMaterial(`SD_FloorTilesMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.bumpTexture = normTex;
        mat.roughness = 0.22;
        mat.metallic = 0.02;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.55;
        mat.clearCoat.roughness = 0.12;
        mat.environmentIntensity = 1.25;
        mat.enableSpecularAntiAliasing = true;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          normTex,
          floorTiles: {
            pattern: 'grid',
            scheme: 'terrazzo_grey',
            color1: '#d4d7dc',
            color2: '#b8bec7',
            color3: '#8f97a3',
            groutColor: '#68707c',
            tileCount: 6,
            groutWidth: 0.022,
            bevelDepth: 1.15,
            roughness: 0.22,
            clearcoat: 0.55,
            variation: 0.28,
            speckle: 0.35,
            uvScale: 2.0,
          },
        };
        this.instances.set(mesh, inst);
        this.renderFloorTilesTexture(inst);
      } else if (kind === 'pro_street') {
        const diffTex = new Texture('/assets/textures/super_duper_street/street_color_2k.jpg', this.scene, false, true);
        diffTex.wrapU = Texture.WRAP_ADDRESSMODE;
        diffTex.wrapV = Texture.WRAP_ADDRESSMODE;
        diffTex.anisotropicFilteringLevel = 8;
        const normTex = new Texture('/assets/textures/super_duper_street/street_normal_2k.jpg', this.scene, false, true);
        normTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normTex.anisotropicFilteringLevel = 8;
        const roughTex = new Texture('/assets/textures/super_duper_street/street_roughness_2k.jpg', this.scene, false, true);
        roughTex.wrapU = Texture.WRAP_ADDRESSMODE;
        roughTex.wrapV = Texture.WRAP_ADDRESSMODE;
        roughTex.anisotropicFilteringLevel = 8;

        const mat = new PBRMaterial(`SD_StreetMat_${Date.now()}`, this.scene);
        mat.albedoTexture = diffTex;
        mat.bumpTexture = normTex;
        mat.metallicTexture = roughTex;
        mat.useRoughnessFromMetallicTextureAlpha = false;
        mat.useRoughnessFromMetallicTextureGreen = true;
        mat.useMetallnessFromMetallicTextureBlue = false;
        mat.roughness = 0.78;
        mat.metallic = 0.0;
        mat.environmentIntensity = 1.05;
        mat.enableSpecularAntiAliasing = true;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          street: {
            condition: 'dry_asphalt',
            wetness: 0.0,
            roughness: 0.78,
            bumpDepth: 1.35,
            uvScale: 2.0,
            tint: '#ffffff',
          },
        };
        this.instances.set(mesh, inst);
        this.renderStreetTexture(inst);
      } else if (kind === 'pro_plastic') {
        const mat = new PBRMaterial(`SD_PlasticMat_${Date.now()}`, this.scene);
        const existingCol =
          mesh.material instanceof PBRMaterial && mesh.material.albedoColor
            ? mesh.material.albedoColor.toHexString()
            : '#f97316';
        mat.albedoColor = Color3.FromHexString(existingCol);
        mat.metallic = 0.0;
        mat.roughness = 0.14;
        mat.metallicF0Factor = 1.15;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.92;
        mat.clearCoat.roughness = 0.06;
        mat.clearCoat.indexOfRefraction = 1.52;
        mat.environmentIntensity = 1.65;
        mat.enableSpecularAntiAliasing = true;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          plastic: {
            finish: 'glossy_abs',
            color: existingCol,
            roughness: 0.14,
            clearcoat: 0.92,
            clearcoatRough: 0.06,
            specularF0: 1.15,
            envRefl: 1.65,
            microGrain: 0.0,
          },
        };
        this.instances.set(mesh, inst);
        this.applyPlasticParams(inst);
      } else if (kind === 'pro_lacquer') {
        const mat = new PBRMaterial(`SD_LacquerMat_${Date.now()}`, this.scene);
        const existingCol =
          mesh.material instanceof PBRMaterial && mesh.material.albedoColor
            ? mesh.material.albedoColor.toHexString()
            : '#111827';
        mat.albedoColor = Color3.FromHexString(existingCol);
        mat.metallic = 0.18;
        mat.roughness = 0.05;
        mat.metallicF0Factor = 1.45;
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 1.0;
        mat.clearCoat.roughness = 0.02;
        mat.clearCoat.indexOfRefraction = 1.65;
        mat.environmentIntensity = 2.25;
        mat.enableSpecularAntiAliasing = true;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          lacquer: {
            finish: 'piano_black',
            color: existingCol,
            clearcoat: 1.0,
            clearcoatRough: 0.02,
            metallicFlake: 0.18,
            roughness: 0.05,
            envRefl: 2.25,
            ior: 1.65,
          },
        };
        this.instances.set(mesh, inst);
        this.applyLacquerParams(inst);
      } else {
        const created = createUE5ArchitecturalGlassMaterial(this.scene, `SD_ProGlass_${Date.now()}`, 'clear');
        created.material.backFaceCulling = false;
        created.material.reflectionTexture = this.getCanaryWharfFakeReflHdri();
        created.material.clearCoat.isEnabled = true;
        created.material.clearCoat.roughness = 0.02;
        created.material.clearCoat.indexOfRefraction = 1.54;
        mesh.material = created.material;
        inst = {
          kind,
          material: created.material,
          glassPlugin: created.plugin,
          glass: {
            fakeReflection: 1.35,
            reflectionUvScale: 1.0,
            reflectionRotate: 0,
            fakeRefraction: 0.35,
            fresnelPower: 2.0,
            baseOpacity: 0.22,
            ior: 1.52,
            roughness: 0.02,
            tint: '#c8e4ea',
          },
        };
        this.instances.set(mesh, inst);
        this.applyGlassParams(inst);
      }
    }
    if (inst) {
      // Ensure every Super Duper Material is upgraded with modern AAA PBR flags and actively replaces mesh.material
      inst.material.enableSpecularAntiAliasing = true;
      inst.material.maxSimultaneousLights = 5;
      if (mesh.material !== inst.material) mesh.material = inst.material;
      this.instances.set(mesh, inst);
      this.instanceByMeshName.set(mesh.name, inst);
    }
    if (openPie) this.openDraggablePie(mesh, inst);
  }

  public exportOverrides(): Record<string, { kind: string; params: Record<string, unknown> }> {
    const out: Record<string, { kind: string; params: Record<string, unknown> }> = {};
    for (const [meshName, inst] of this.instanceByMeshName.entries()) {
      const m = this.scene.getMeshByName(meshName);
      if (m && !m.isDisposed() && m.material !== inst.material) continue;
      const p =
        inst.grass ||
        inst.concrete ||
        inst.wood ||
        inst.glass ||
        inst.metal ||
        inst.water ||
        inst.soil ||
        inst.sleeper ||
        inst.floorTiles ||
        inst.street ||
        inst.plastic ||
        inst.lacquer;
      if (p) {
        out[meshName] = { kind: inst.kind, params: { ...(p as unknown as Record<string, unknown>) } };
      }
    }
    return out;
  }

  public restoreOverrides(overrides?: Record<string, { kind: string; params: Record<string, unknown> }>): void {
    if (!overrides) return;
    for (const [meshName, entry] of Object.entries(overrides)) {
      const mesh = this.scene.getMeshByName(meshName);
      if (!mesh) continue;
      const kind = entry.kind as SuperDuperMaterialKind;
      this.applyToMesh(mesh, kind, false);
      const inst = this.instances.get(mesh);
      if (!inst || !entry.params) continue;
      if (kind === 'mown_grass' && inst.grass) {
        Object.assign(inst.grass, entry.params);
        void this.renderGrassTexture(inst);
      } else if ((kind === 'arch_concrete' || kind === 'arch_concrete_2') && inst.concrete) {
        Object.assign(inst.concrete, entry.params);
        void this.renderConcreteTexture(inst);
      } else if (kind === 'pro_wood' && inst.wood) {
        Object.assign(inst.wood, entry.params);
        void this.renderWoodTexture(inst);
      } else if (kind === 'pro_glass' && inst.glass) {
        Object.assign(inst.glass, entry.params);
        this.applyGlassParams(inst);
      } else if (kind === 'pro_metal' && inst.metal) {
        Object.assign(inst.metal, entry.params);
        this.renderMetalTexture(inst);
      } else if (kind === 'pro_water' && inst.water) {
        Object.assign(inst.water, entry.params);
        this.applyWaterParams(inst);
      } else if (kind === 'pro_soil' && inst.soil) {
        Object.assign(inst.soil, entry.params);
        this.renderSoilTexture(inst);
      } else if (kind === 'pro_sleeper' && inst.sleeper) {
        Object.assign(inst.sleeper, entry.params);
        this.renderSleeperTexture(inst);
      } else if (kind === 'pro_floor_tiles' && inst.floorTiles) {
        Object.assign(inst.floorTiles, entry.params);
        this.renderFloorTilesTexture(inst);
      } else if (kind === 'pro_street' && inst.street) {
        Object.assign(inst.street, entry.params);
        this.renderStreetTexture(inst);
      } else if (kind === 'pro_plastic' && inst.plastic) {
        Object.assign(inst.plastic, entry.params);
        this.applyPlasticParams(inst);
      } else if (kind === 'pro_lacquer' && inst.lacquer) {
        Object.assign(inst.lacquer, entry.params);
        this.applyLacquerParams(inst);
      }
    }
  }

  private waterAnimTime = 0;

  /**
   * Animates all active Super Duper AAA Water surfaces smoothly every frame!
   */
  public update(dt: number): void {
    this.waterAnimTime += Math.min(0.05, Math.max(0.001, dt));
    for (const inst of this.instanceByMeshName.values()) {
      if (inst.kind !== 'pro_water' || !inst.water) continue;
      const spd = inst.water.rippleSpeed;
      if (inst.normTex) {
        inst.normTex.uOffset = (this.waterAnimTime * 0.012 * spd) % 1;
        inst.normTex.vOffset = (this.waterAnimTime * 0.008 * spd) % 1;
      }
      if (inst.detailTex) {
        inst.detailTex.uOffset = (-this.waterAnimTime * 0.022 * spd) % 1;
        inst.detailTex.vOffset = (this.waterAnimTime * 0.017 * spd) % 1;
      }
    }
  }

  private createOrganicWaterNormal(name: string, seed: number, baseFreq: number, slopeStrength: number): DynamicTexture {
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
    const vNoise = (u: number, v: number, period: number, s: number): number => {
      const x = u * period;
      const y = v * period;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
      const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const a = hash2(ix, iy, period, s);
      const b = hash2(ix + 1, iy, period, s);
      const c = hash2(ix, iy + 1, period, s);
      const d = hash2(ix + 1, iy + 1, period, s);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    const heights = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const v = y / S;
      for (let x = 0; x < S; x++) {
        const u = x / S;
        let h = 0;
        let amp = 0.5;
        let freq = baseFreq;
        for (let oct = 0; oct < 5; oct++) {
          h += vNoise(u, v, freq, seed + oct * 19.3) * amp;
          freq *= 2;
          amp *= 0.48;
        }
        heights[y * S + x] = h;
      }
    }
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

  private renderMetalTexture(inst: SuperDuperInstance): void {
    if (!inst.dynTex || !inst.normTex || !inst.metal) return;
    const p = inst.metal;
    const S = 512;
    const dctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;
    const nctx = inst.normTex.getContext() as unknown as CanvasRenderingContext2D;

    const base = Color3.FromHexString(p.tint);
    const br = Math.round(base.r * 255);
    const bg = Math.round(base.g * 255);
    const bb = Math.round(base.b * 255);
    dctx.fillStyle = `rgb(${br},${bg},${bb})`;
    dctx.fillRect(0, 0, S, S);
    nctx.fillStyle = 'rgb(128,128,255)';
    nctx.fillRect(0, 0, S, S);

    // Fine anisotropic brushed metal streaks
    if (p.pattern !== 'smooth_satin' && p.brushStrength > 0.02) {
      const alpha = p.brushStrength * 0.18;
      for (let y = 0; y < S; y++) {
        const h = Math.sin(y * 12.9898) * 43758.5453;
        const f = h - Math.floor(h);
        const delta = (f - 0.5) * 34 * p.brushStrength;
        dctx.fillStyle = `rgba(${Math.max(0, Math.min(255, Math.round(br + delta)))},${Math.max(0, Math.min(255, Math.round(bg + delta)))},${Math.max(0, Math.min(255, Math.round(bb + delta)))},${alpha + 0.35})`;
        dctx.fillRect(0, y, S, 1);
        const ny = Math.max(96, Math.min(160, Math.round(128 + (f - 0.5) * 28 * p.brushStrength)));
        nctx.fillStyle = `rgb(128,${ny},255)`;
        nctx.fillRect(0, y, S, 1);
      }
    }

    if (p.pattern === 'arch_panels') {
      const panels = 2;
      const step = S / panels;
      for (let i = 0; i < panels; i++) {
        const pos = Math.round(i * step);
        dctx.fillStyle = 'rgba(0,0,0,0.45)';
        dctx.fillRect(pos, 0, 3, S);
        dctx.fillRect(0, pos, S, 3);
        nctx.fillStyle = 'rgb(70,128,235)';
        nctx.fillRect(pos, 0, 2, S);
        nctx.fillStyle = 'rgb(128,70,235)';
        nctx.fillRect(0, pos, S, 2);
      }
    } else if (p.pattern === 'ribbed_cladding') {
      const ribs = 16;
      const w = S / ribs;
      for (let i = 0; i < ribs; i++) {
        const x0 = Math.round(i * w);
        dctx.fillStyle = 'rgba(0,0,0,0.28)';
        dctx.fillRect(x0, 0, Math.round(w * 0.25), S);
        dctx.fillStyle = 'rgba(255,255,255,0.14)';
        dctx.fillRect(x0 + Math.round(w * 0.25), 0, Math.round(w * 0.22), S);
        nctx.fillStyle = 'rgb(75,128,235)';
        nctx.fillRect(x0, 0, Math.round(w * 0.25), S);
        nctx.fillStyle = 'rgb(180,128,235)';
        nctx.fillRect(x0 + Math.round(w * 0.25), 0, Math.round(w * 0.25), S);
      }
    }

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    inst.normTex.uScale = p.uvScale;
    inst.normTex.vScale = p.uvScale;
    inst.normTex.level = Math.max(0.05, p.brushStrength * 0.85);
    inst.normTex.update(true);

    inst.material.enableSpecularAntiAliasing = true;
    inst.material.metallic = p.metallic;
    inst.material.roughness = p.roughness;
    inst.material.clearCoat.isEnabled = p.clearcoat > 0.02;
    inst.material.clearCoat.intensity = p.clearcoat;
    inst.material.clearCoat.roughness = Math.max(0.04, p.roughness * 0.45);
    // Anisotropic GGX directional specular stretch for brushed steel / champagne brass / bronze!
    const aniso = p.anisotropy ?? (p.pattern === 'smooth_satin' || p.finish === 'mirror_chrome' ? 0.0 : 0.72);
    inst.material.anisotropy.isEnabled = aniso > 0.02;
    inst.material.anisotropy.intensity = aniso;
    const angRad = ((p.anisotropyAngle ?? 0) * Math.PI) / 180;
    inst.material.anisotropy.direction.set(Math.cos(angRad), Math.sin(angRad));
    inst.material.environmentIntensity = p.finish === 'mirror_chrome' ? 1.85 : 1.35;
  }

  private applyWaterParams(inst: SuperDuperInstance): void {
    if (!inst.water) return;
    const p = inst.water;
    inst.material.albedoColor = Color3.FromHexString(p.tint);
    inst.material.alpha = Math.max(0.10, Math.min(0.98, p.opacity));
    inst.material.roughness = p.roughness;
    inst.material.environmentIntensity = 1.15 + p.reflectionStrength * 0.9;
    inst.material.detailMap.bumpLevel = p.rippleStrength * 0.62;
    if (inst.normTex) {
      inst.normTex.level = p.rippleStrength;
      const sc = 11.5 / Math.max(2.0, p.rippleScale);
      inst.normTex.uScale = sc;
      inst.normTex.vScale = sc;
    }
    if (inst.detailTex) {
      const sc = (11.5 / Math.max(2.0, p.rippleScale)) * 2.783;
      inst.detailTex.uScale = sc;
      inst.detailTex.vScale = sc;
    }
    if (inst.mirrorTex) {
      inst.mirrorTex.level = Math.max(0.05, Math.min(1.5, p.reflectionStrength));
    }
  }

  /**
   * Real-time GPU parameter update for Photographic 2.8K Soil PBR + True 3D Parallax Occlusion Mapping (POM)!
   */
  private renderSoilTexture(inst: SuperDuperInstance): void {
    if (!inst.soil) return;
    const p = inst.soil;
    const mat = inst.material;
    const base = Color3.FromHexString(p.tint || '#ffffff');
    // Moisture darkens albedo organically and adds subtle wet clearcoat sheen
    const moistDark = 1.0 - p.moisture * 0.45;
    mat.albedoColor = new Color3(base.r * moistDark, base.g * moistDark, base.b * moistDark);

    const applyUv = (t: unknown) => {
      if (t instanceof Texture) {
        t.uScale = p.uvScale;
        t.vScale = p.uvScale;
      }
    };
    applyUv(mat.albedoTexture);
    applyUv(mat.bumpTexture);
    applyUv(mat.metallicTexture);
    if (mat.bumpTexture) {
      mat.bumpTexture.level = p.bumpDepth;
    }

    // Native Babylon.js Parallax Occlusion Mapping (reads heightmap from Alpha channel of soil_pbr_normal_pom.png!)
    mat.useParallax = Boolean(p.pomEnabled && p.pomDepth > 0.001);
    mat.useParallaxOcclusion = Boolean(p.pomEnabled && p.pomDepth > 0.001);
    mat.parallaxScaleBias = p.pomDepth;

    mat.metallic = 0.0;
    mat.roughness = Math.max(0.22, p.roughness - p.moisture * 0.36);
    mat.clearCoat.isEnabled = p.moisture > 0.42;
    mat.clearCoat.intensity = Math.max(0, (p.moisture - 0.42) * 0.62);
    mat.clearCoat.roughness = 0.24;
  }

  /**
   * Real-time GPU parameter update for Photographic Weathered Railway Sleeper PBR + POM!
   */
  /**
   * Super Duper Floor Tiles (1024px Procedural Albedo + Beveled Grout Normal Map + Glaze Clearcoat):
   * Supports Square Grid, Running Bond Brick, Checkerboard, Herringbone & Color-Block Mosaic
   * with curated block color schemes, custom 3-color pickers, grout width/color, bevel depth & terrazzo speckle!
   */
  private renderFloorTilesTexture(inst: SuperDuperInstance): void {
    const p = inst.floorTiles;
    if (!p || !inst.dynTex || !inst.normTex) return;

    const S = 1024;
    const dCtx = inst.dynTex.getContext();
    const nCtx = inst.normTex.getContext();

    const hexToRgb = (hex: string): [number, number, number] => {
      const clean = (hex || '#cccccc').replace('#', '');
      const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16) || 0xcccccc;
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const palette = [hexToRgb(p.color1), hexToRgb(p.color2), hexToRgb(p.color3)];
    const groutRgb = hexToRgb(p.groutColor);

    // Fill background with grout color + flat neutral normal (128,128,255)
    dCtx.fillStyle = `rgb(${groutRgb[0]},${groutRgb[1]},${groutRgb[2]})`;
    dCtx.fillRect(0, 0, S, S);
    nCtx.fillStyle = 'rgb(128,128,255)';
    nCtx.fillRect(0, 0, S, S);

    const hash2 = (x: number, y: number): number => {
      const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
      return h - Math.floor(h);
    };

    const drawTileRect = (x: number, y: number, w: number, h: number, colIdx: number, seedX: number, seedY: number) => {
      const gPx = Math.max(1.5, Math.min(w, h) * p.groutWidth);
      const tx = x + gPx * 0.5;
      const ty = y + gPx * 0.5;
      const tw = Math.max(2, w - gPx);
      const th = Math.max(2, h - gPx);

      const base = palette[((colIdx % 3) + 3) % 3];
      const v = (hash2(seedX, seedY) - 0.5) * 2.0 * p.variation * 36;
      const r = Math.max(0, Math.min(255, Math.round(base[0] + v)));
      const g = Math.max(0, Math.min(255, Math.round(base[1] + v)));
      const b = Math.max(0, Math.min(255, Math.round(base[2] + v)));

      dCtx.fillStyle = `rgb(${r},${g},${b})`;
      dCtx.fillRect(tx, ty, tw, th);

      // Subtle architectural micro-speckle / stone terrazzo grain
      if (p.speckle > 0.02) {
        const specks = Math.round(Math.min(42, (tw * th) / 650 * p.speckle));
        for (let i = 0; i < specks; i++) {
          const sx = tx + hash2(seedX * 13 + i, seedY * 7 + 1) * tw;
          const sy = ty + hash2(seedX * 5 + 3, seedY * 17 + i) * th;
          const sr = 1 + hash2(i, seedX + seedY) * 2.8;
          const dark = hash2(i * 3, seedY) > 0.48;
          dCtx.fillStyle = dark ? `rgba(28,32,38,${0.14 * p.speckle})` : `rgba(255,255,255,${0.18 * p.speckle})`;
          dCtx.fillRect(sx, sy, sr, sr);
        }
      }

      // Crisp 4-edge beveled grout normal map (gives realistic 3D recessed grout lines under studio lights!)
      const bev = Math.max(2, Math.min(8, gPx * 1.1));
      nCtx.fillStyle = 'rgb(128,185,245)'; // top bevel
      nCtx.fillRect(tx, ty, tw, bev);
      nCtx.fillStyle = 'rgb(128,70,245)';  // bottom bevel
      nCtx.fillRect(tx, ty + th - bev, tw, bev);
      nCtx.fillStyle = 'rgb(70,128,245)';  // left bevel
      nCtx.fillRect(tx, ty, bev, th);
      nCtx.fillStyle = 'rgb(185,128,245)'; // right bevel
      nCtx.fillRect(tx + tw - bev, ty, bev, th);
    };

    const N = Math.max(2, Math.min(16, Math.round(p.tileCount)));
    const cell = S / N;

    if (p.pattern === 'herringbone') {
      const cols = N * 2;
      const step = S / cols;
      for (let r = -2; r < cols + 2; r++) {
        for (let c = -2; c < cols + 2; c++) {
          const horiz = (r + c) % 2 === 0;
          const colIdx = Math.abs(r * 3 + c) % 3;
          if (horiz) {
            drawTileRect(c * step, r * step, step * 2, step, colIdx, c, r);
          } else {
            drawTileRect(c * step, r * step, step, step * 2, colIdx, c, r);
          }
        }
      }
    } else if (p.pattern === 'brick') {
      const rows = N * 2;
      const ch = S / rows;
      const cw = S / N;
      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= N; c++) {
          const colIdx = Math.floor(hash2(c + 10, r + 10) * 3);
          drawTileRect(c * cw + offset, r * ch, cw, ch, colIdx, c, r);
        }
      }
    } else if (p.pattern === 'checker') {
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const colIdx = (r + c) % 2;
          drawTileRect(c * cell, r * cell, cell, cell, colIdx, c, r);
        }
      }
    } else if (p.pattern === 'block_mosaic') {
      // Architectural 2x1 & 1x1 color-block mosaic
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const blk = Math.floor(r / 2) * 3 + Math.floor(c / 2);
          const colIdx = ((blk % 3) + ((r + c) % 2 === 0 ? 0 : 1)) % 3;
          drawTileRect(c * cell, r * cell, cell, cell, colIdx, c, r);
        }
      }
    } else {
      // Square Grid
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          const h = hash2(c + 3, r + 7);
          const colIdx = h < 0.55 ? 0 : h < 0.85 ? 1 : 2;
          drawTileRect(c * cell, r * cell, cell, cell, colIdx, c, r);
        }
      }
    }

    inst.dynTex.update(false);
    inst.normTex.update(false);

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.normTex.uScale = p.uvScale;
    inst.normTex.vScale = p.uvScale;
    inst.material.roughness = p.roughness;
    inst.material.bumpTexture = inst.normTex;
    if (inst.material.bumpTexture) inst.material.bumpTexture.level = p.bevelDepth;
    inst.material.clearCoat.isEnabled = p.clearcoat > 0.01;
    inst.material.clearCoat.intensity = p.clearcoat;
    inst.material.clearCoat.roughness = Math.max(0.03, p.roughness * 0.45);
    inst.material.clearCoat.indexOfRefraction = 1.52;
    inst.material.environmentIntensity = 1.0 + p.clearcoat * 0.6;
  }

  /**
   * Super Duper Pro Street / Road (Real 2K Road001 PBR Color + Normal + Roughness + Wetness Clearcoat!)
   */
  private renderStreetTexture(inst: SuperDuperInstance): void {
    const p = inst.street;
    if (!p) return;
    const mat = inst.material;
    const baseTint = Color3.FromHexString(p.tint || '#ffffff');
    // Wetness physically darkens porous asphalt & drops surface roughness while boosting specular clearcoat reflections!
    const darkFactor = 1.0 - p.wetness * 0.48;
    mat.albedoColor = new Color3(baseTint.r * darkFactor, baseTint.g * darkFactor, baseTint.b * darkFactor);
    mat.roughness = Math.max(0.08, p.roughness * (1.0 - p.wetness * 0.72));
    mat.clearCoat.isEnabled = p.wetness > 0.05;
    mat.clearCoat.intensity = Math.min(1.0, p.wetness * 1.15);
    mat.clearCoat.roughness = Math.max(0.02, 0.24 - p.wetness * 0.20);
    mat.clearCoat.indexOfRefraction = 1.333; // Water IOR for rain-slick street!
    mat.environmentIntensity = 0.95 + p.wetness * 0.95;
    if (mat.bumpTexture) mat.bumpTexture.level = p.bumpDepth;
    for (const t of [mat.albedoTexture, mat.bumpTexture, mat.metallicTexture]) {
      if (t instanceof Texture) {
        t.uScale = p.uvScale;
        t.vScale = p.uvScale;
      }
    }
  }

  private renderSleeperTexture(inst: SuperDuperInstance): void {
    if (!inst.sleeper) return;
    const p = inst.sleeper;
    const mat = inst.material;
    mat.albedoColor = Color3.FromHexString(p.tint || '#ffffff');

    const applyUv = (t: unknown) => {
      if (t instanceof Texture) {
        t.uScale = p.uvScale;
        t.vScale = p.uvScale;
      }
    };
    applyUv(mat.albedoTexture);
    applyUv(mat.bumpTexture);
    if (mat.bumpTexture) {
      mat.bumpTexture.level = p.bumpDepth;
    }

    // True 3D Parallax Occlusion Mapping on deep timber splits & grain!
    mat.useParallax = Boolean(p.pomEnabled && p.pomDepth > 0.001);
    mat.useParallaxOcclusion = Boolean(p.pomEnabled && p.pomDepth > 0.001);
    mat.parallaxScaleBias = p.pomDepth;
    mat.roughness = p.roughness;
    mat.metallic = 0.0;
  }

  /**
   * Public helper for procedural systems (e.g. Super Duper Flower Bed Producer) to generate
   * a standalone Photographic Railway Sleeper PBR + POM material!
   */
  public createStandaloneSleeperMaterial(
    variation: SuperDuperSleeperParams['variation'],
    opts?: Partial<{ uvScale: number; pomDepth: number; bumpDepth: number; roughness: number }>
  ): { mat: PBRMaterial; dynTex: Texture; normTex: Texture; roughTex?: Texture } {
    const tintMap: Record<SuperDuperSleeperParams['variation'], string> = {
      weathered_oak: '#ffffff',
      dark_creosote: '#463428',
      silvered_driftwood: '#d8dce2',
      warm_jarrah: '#c46c44',
    };
    const diffTex = new Texture('/assets/textures/pbr/sleeper_timber_diff.jpg', this.scene, false, true);
    diffTex.wrapU = Texture.WRAP_ADDRESSMODE;
    diffTex.wrapV = Texture.WRAP_ADDRESSMODE;
    diffTex.anisotropicFilteringLevel = 8;
    const normPomTex = new Texture('/assets/textures/pbr/sleeper_timber_normal_pom.png', this.scene, false, true);
    normPomTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normPomTex.wrapV = Texture.WRAP_ADDRESSMODE;
    normPomTex.anisotropicFilteringLevel = 8;
    const mat = new PBRMaterial(`SD_FB_SleeperMat_${Date.now()}`, this.scene);
    mat.albedoTexture = diffTex;
    mat.bumpTexture = normPomTex;
    mat.roughness = opts?.roughness ?? 0.86;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.80;
    mat.enableSpecularAntiAliasing = true;
    mat.maxSimultaneousLights = 5;
    mat.backFaceCulling = false;
    const pomD = opts?.pomDepth ?? 0.025;
    const tempInst: SuperDuperInstance = {
      kind: 'pro_sleeper',
      material: mat,
      sleeper: {
        variation,
        pomEnabled: pomD > 0.001,
        pomDepth: pomD,
        bumpDepth: opts?.bumpDepth ?? 1.25,
        uvScale: opts?.uvScale ?? 1.0,
        roughness: opts?.roughness ?? 0.86,
        tint: tintMap[variation] || '#ffffff',
      },
    };
    this.renderSleeperTexture(tempInst);
    return { mat, dynTex: diffTex, normTex: normPomTex };
  }

  /**
   * Public helper for procedural systems (e.g. Super Duper Flower Bed Producer) to generate
   * a standalone Photographic 2.8K Soil PBR + POM material with genuinely distinct preset profiles!
   */
  public createStandaloneSoilMaterial(
    variation: SuperDuperSoilParams['variation'],
    opts?: Partial<{ uvScale: number; pomDepth: number; bumpDepth: number; moisture: number; roughness: number }>
  ): { mat: PBRMaterial; dynTex: Texture; normTex: Texture; roughTex?: Texture } {
    const presetProfiles: Record<
      SuperDuperSoilParams['variation'],
      { tint: string; moisture: number; roughness: number; uvScale: number }
    > = {
      rich_dark_loam: { tint: '#c8b4a0', moisture: 0.28, roughness: 0.90, uvScale: 1.0 },
      damp_peat: { tint: '#483c34', moisture: 0.78, roughness: 0.52, uvScale: 1.25 },
      bark_mulch: { tint: '#e89660', moisture: 0.12, roughness: 0.95, uvScale: 0.65 },
      highveld_clay: { tint: '#f29e66', moisture: 0.04, roughness: 0.97, uvScale: 1.5 },
    };
    const pr = presetProfiles[variation] || presetProfiles.rich_dark_loam;
    const diffTex = new Texture('/assets/textures/pbr/soil_pbr_diff.jpg', this.scene, false, true);
    diffTex.wrapU = Texture.WRAP_ADDRESSMODE;
    diffTex.wrapV = Texture.WRAP_ADDRESSMODE;
    diffTex.anisotropicFilteringLevel = 8;
    const normPomTex = new Texture('/assets/textures/pbr/soil_pbr_normal_pom.png', this.scene, false, true);
    normPomTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normPomTex.wrapV = Texture.WRAP_ADDRESSMODE;
    normPomTex.anisotropicFilteringLevel = 8;
    const roughTex = new Texture('/assets/textures/pbr/soil_pbr_rough.jpg', this.scene, false, true);
    roughTex.wrapU = Texture.WRAP_ADDRESSMODE;
    roughTex.wrapV = Texture.WRAP_ADDRESSMODE;
    roughTex.anisotropicFilteringLevel = 8;

    const mat = new PBRMaterial(`SD_FB_SoilMat_${Date.now()}`, this.scene);
    mat.albedoTexture = diffTex;
    mat.bumpTexture = normPomTex;
    mat.metallicTexture = roughTex;
    mat.useRoughnessFromMetallicTextureAlpha = false;
    mat.useRoughnessFromMetallicTextureGreen = true;
    mat.useMetallnessFromMetallicTextureBlue = false;
    mat.roughness = opts?.roughness ?? pr.roughness;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.78;
    mat.enableSpecularAntiAliasing = true;
    mat.maxSimultaneousLights = 5;
    mat.backFaceCulling = false;
    const pomD = opts?.pomDepth ?? 0.022;
    const tempInst: SuperDuperInstance = {
      kind: 'pro_soil',
      material: mat,
      soil: {
        variation,
        pomEnabled: pomD > 0.001,
        pomDepth: pomD,
        moisture: opts?.moisture ?? pr.moisture,
        bumpDepth: opts?.bumpDepth ?? 0.82,
        uvScale: opts?.uvScale ?? pr.uvScale,
        roughness: opts?.roughness ?? pr.roughness,
        tint: pr.tint,
      },
    };
    this.renderSoilTexture(tempInst);
    return { mat, dynTex: diffTex, normTex: normPomTex, roughTex };
  }

  private async renderGrassTexture(inst: SuperDuperInstance): Promise<void> {
    if (!inst.dynTex || !inst.grass) return;
    const p = inst.grass;
    const ctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;
    const S = 1024;

    // 1. Base procedural vibrant meadow ground
    ctx.fillStyle = p.lushTint;
    ctx.fillRect(0, 0, S, S);

    // 2. Blend Real 2K PBR Grass Texture according to pbrShowThrough (0..1)
    const pbrImg = await this.preloadPbrImage('/assets/textures/garden_lawn_pbr/diffuse.jpg');
    if (pbrImg && p.pbrShowThrough > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.pbrShowThrough));
      ctx.drawImage(pbrImg, 0, 0, S, S);
      ctx.restore();
    }

    // 3. Procedural Mowing Pattern Overlay (Stripes / Boxes / Diagonal / Organic)
    const bands = Math.max(2, Math.round(p.patternSize));
    const step = S / bands;
    const c = Math.max(0, Math.min(1, p.mowContrast));

    ctx.save();
    if (p.style === 'stripes') {
      for (let i = 0; i < bands; i++) {
        ctx.fillStyle = i % 2 === 0 ? `rgba(215, 255, 130, ${c * 0.24})` : `rgba(18, 45, 10, ${c * 0.26})`;
        ctx.fillRect(i * step, 0, step, S);
      }
    } else if (p.style === 'boxes') {
      for (let y = 0; y < bands; y++) {
        for (let x = 0; x < bands; x++) {
          const light = (x + y) % 2 === 0;
          ctx.fillStyle = light ? `rgba(215, 255, 130, ${c * 0.24})` : `rgba(18, 45, 10, ${c * 0.26})`;
          ctx.fillRect(x * step, y * step, step, step);
        }
      }
    } else if (p.style === 'diagonal') {
      ctx.translate(S * 0.5, S * 0.5);
      ctx.rotate(Math.PI * 0.25);
      for (let i = -bands; i <= bands * 2; i++) {
        ctx.fillStyle = Math.abs(i) % 2 === 0 ? `rgba(215, 255, 130, ${c * 0.22})` : `rgba(18, 45, 10, ${c * 0.24})`;
        ctx.fillRect(i * step - S, -S * 1.5, step, S * 3);
      }
    } else {
      // Organic Twinmotion-style sunlit clover & meadow tonal patches
      for (let i = 0; i < bands * 7; i++) {
        const rx = ((i * 397) % S);
        const ry = ((i * 613) % S);
        const rad = 55 + ((i * 71) % 130);
        const g = ctx.createRadialGradient(rx, ry, 4, rx, ry, rad);
        const warm = i % 2 === 0;
        g.addColorStop(0, warm ? `rgba(198, 240, 105, ${c * 0.22})` : `rgba(24, 58, 14, ${c * 0.22})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, S, S);
      }
    }
    ctx.restore();

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    inst.material.metallic = 0.0;
    inst.material.roughness = p.roughness;
    inst.material.metallicF0Factor = 0.02;
    inst.material.specularIntensity = 0.0;
    inst.material.clearCoat.isEnabled = false;
    inst.material.enableSpecularAntiAliasing = true;
    inst.material.albedoColor = Color3.FromHexString(p.lushTint).scale(0.32).add(new Color3(0.68, 0.68, 0.68));
  }

  private async renderConcreteTexture(inst: SuperDuperInstance): Promise<void> {
    if (!inst.dynTex || !inst.concrete) return;
    const p = inst.concrete;
    const ctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;
    const S = 1024;

    ctx.fillStyle = p.tint;
    ctx.fillRect(0, 0, S, S);

    const baseUrl = inst.kind === 'arch_concrete_2'
      ? '/assets/textures/plastered_concrete_2/diffuse.jpg'
      : '/assets/textures/arch_concrete/diffuse.jpg';
    const pbrImg = await this.preloadPbrImage(baseUrl);
    if (pbrImg && p.pbrShowThrough > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.pbrShowThrough));
      ctx.drawImage(pbrImg, 0, 0, S, S);
      ctx.restore();
    }

    const panels = Math.max(2, Math.round(p.panelSize));
    const step = S / panels;
    const c = Math.max(0, Math.min(1, p.seamContrast));

    ctx.save();
    if (p.style === 'board_formed') {
      const planks = panels * 3;
      const ph = S / planks;
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 === 0 ? `rgba(255,255,255,${c * 0.07})` : `rgba(15,18,24,${c * 0.09})`;
        ctx.fillRect(0, i * ph, S, ph);
        ctx.fillStyle = `rgba(20,24,30,${c * 0.42})`;
        ctx.fillRect(0, i * ph, S, 2.5);
      }
    } else if (p.style === 'cast_panels') {
      ctx.strokeStyle = `rgba(18, 22, 28, ${c * 0.55})`;
      ctx.lineWidth = 4;
      for (let y = 0; y < panels; y++) {
        for (let x = 0; x < panels; x++) {
          ctx.strokeRect(x * step, y * step, step, step);
          // Architectural tie-rod cone holes!
          ctx.fillStyle = `rgba(22, 26, 32, ${c * 0.55})`;
          for (const [ox, oy] of [[0.18, 0.22], [0.82, 0.22], [0.18, 0.78], [0.82, 0.78]]) {
            ctx.beginPath();
            ctx.arc(x * step + step * ox, y * step + step * oy, 6, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else if (p.style === 'polished_trowel') {
      for (let i = 0; i < 42; i++) {
        const rx = (i * 251) % S;
        const ry = (i * 419) % S;
        const rad = 80 + ((i * 53) % 140);
        const g = ctx.createRadialGradient(rx, ry, 5, rx, ry, rad);
        g.addColorStop(0, i % 2 === 0 ? `rgba(255,255,255,${c * 0.14})` : `rgba(30,34,40,${c * 0.12})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, S, S);
      }
      // Subtle expansion control joints so Panel Size slider works visibly in Polished Trowel mode too!
      if (c > 0.04) {
        ctx.strokeStyle = `rgba(18, 22, 28, ${c * 0.38})`;
        ctx.lineWidth = 2.0;
        for (let i = 0; i < panels; i++) {
          ctx.beginPath();
          ctx.moveTo(i * step, 0); ctx.lineTo(i * step, S);
          ctx.moveTo(0, i * step); ctx.lineTo(S, i * step);
          ctx.stroke();
        }
      }
    } else {
      // Raw Brutalist horizontal pour lifts + subtle aggregate speckles
      for (let i = 0; i < panels; i++) {
        ctx.fillStyle = `rgba(15, 18, 22, ${c * 0.36})`;
        ctx.fillRect(0, i * step, S, 5);
        ctx.fillStyle = `rgba(255, 255, 255, ${c * 0.08})`;
        ctx.fillRect(0, i * step + 5, S, 3);
      }
    }
    ctx.restore();

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    if (inst.material.bumpTexture instanceof Texture) {
      inst.material.bumpTexture.uScale = p.uvScale;
      inst.material.bumpTexture.vScale = p.uvScale;
      if (typeof p.bumpDepth === 'number') inst.material.bumpTexture.level = p.bumpDepth;
    }
    if (inst.material.metallicTexture instanceof Texture) {
      inst.material.metallicTexture.uScale = p.uvScale;
      inst.material.metallicTexture.vScale = p.uvScale;
    }
    inst.material.enableSpecularAntiAliasing = true;
    inst.material.roughness = p.roughness;
    inst.material.albedoColor = Color3.FromHexString(p.tint);
    // Velvety GGX Micro-Sheen for plastered concrete & architectural stucco
    const sheenVal = p.sheen ?? (inst.kind === 'arch_concrete_2' ? 0.22 : 0.08);
    inst.material.sheen.isEnabled = sheenVal > 0.01;
    inst.material.sheen.intensity = sheenVal;
    inst.material.sheen.roughness = 0.64;
    inst.material.sheen.albedoScaling = true;
  }

  private async renderWoodTexture(inst: SuperDuperInstance): Promise<void> {
    if (!inst.dynTex || !inst.wood) return;
    const p = inst.wood;
    const ctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;
    const S = 1024;

    ctx.fillStyle = p.stainTint;
    ctx.fillRect(0, 0, S, S);

    const pbrImg = await this.preloadPbrImage('/assets/textures/natural_oak/diffuse.jpg');
    if (pbrImg && p.pbrShowThrough > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.pbrShowThrough));
      ctx.drawImage(pbrImg, 0, 0, S, S);
      ctx.restore();
    }

    const slats = Math.max(4, Math.round(p.slatCount));
    const step = S / slats;
    const c = Math.max(0, Math.min(1, p.grooveContrast));

    ctx.save();
    if (p.style === 'vertical_slats') {
      for (let i = 0; i < slats; i++) {
        const shade = ((i * 37) % 10) / 10 - 0.5;
        ctx.fillStyle = shade > 0 ? `rgba(255,230,195,${Math.abs(shade) * c * 0.24})` : `rgba(28,16,8,${Math.abs(shade) * c * 0.28})`;
        ctx.fillRect(i * step, 0, step, S);
        ctx.fillStyle = `rgba(14,8,4,${c * 0.72})`;
        ctx.fillRect(i * step, 0, Math.max(2, step * 0.07), S);
      }
    } else if (p.style === 'wide_planks') {
      for (let i = 0; i < slats; i++) {
        const shade = ((i * 53) % 10) / 10 - 0.5;
        ctx.fillStyle = shade > 0 ? `rgba(255,235,205,${Math.abs(shade) * c * 0.22})` : `rgba(24,14,6,${Math.abs(shade) * c * 0.24})`;
        ctx.fillRect(0, i * step, S, step);
        ctx.fillStyle = `rgba(18,10,5,${c * 0.62})`;
        ctx.fillRect(0, i * step, S, 3);
        const buttX = ((i * 347) % S);
        ctx.fillRect(buttX, i * step, 3, step);
      }
    } else if (p.style === 'herringbone') {
      ctx.strokeStyle = `rgba(20,11,5,${c * 0.58})`;
      ctx.lineWidth = 3;
      for (let y = -S; y < S * 2; y += step) {
        for (let x = -S; x < S * 2; x += step * 2) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + step, y + step);
          ctx.lineTo(x + step * 2, y);
          ctx.stroke();
        }
      }
    } else {
      // Fluted Acoustic Wood Slats (deep dark felt backing between warm timber ribs!)
      for (let i = 0; i < slats * 1.5; i++) {
        const fw = S / (slats * 1.5);
        ctx.fillStyle = `rgba(12,12,14,${c * 0.88})`;
        ctx.fillRect(i * fw, 0, fw * 0.34, S);
        ctx.fillStyle = `rgba(255,235,210,${c * 0.16})`;
        ctx.fillRect(i * fw + fw * 0.34, 0, fw * 0.14, S);
      }
    }
    ctx.restore();

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    inst.material.roughness = p.roughness;
    inst.material.albedoColor = Color3.FromHexString(p.stainTint).scale(0.45).add(new Color3(0.55, 0.55, 0.55));
  }


  private applyPlasticParams(inst: SuperDuperInstance): void {
    const p = inst.plastic;
    if (!p) return;
    const mat = inst.material;
    mat.albedoColor = Color3.FromHexString(p.color || '#f97316');
    mat.metallic = 0.0;
    mat.roughness = p.roughness;
    mat.metallicF0Factor = p.specularF0;
    mat.directIntensity = Math.max(0.85, Math.min(1.6, 0.9 + p.specularF0 * 0.32));
    mat.environmentIntensity = p.envRefl;
    mat.clearCoat.isEnabled = p.clearcoat > 0.01;
    mat.clearCoat.intensity = p.clearcoat;
    mat.clearCoat.roughness = p.clearcoatRough;
    mat.clearCoat.indexOfRefraction = 1.52;
    mat.enableSpecularAntiAliasing = true;
    if (p.finish === 'frosted_acrylic') {
      mat.alpha = 0.78;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    } else {
      mat.alpha = 1.0;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
    }
    if (p.microGrain > 0.02) {
      if (!inst.normTex) {
        const dt = new DynamicTexture(`SD_PlasticGrain_${Date.now()}`, { width: 256, height: 256 }, this.scene, true);
        const ctx = dt.getContext() as unknown as CanvasRenderingContext2D;
        const img = ctx.createImageData(256, 256);
        for (let i = 0; i < 256 * 256; i++) {
          const r = (Math.sin(i * 12.9898) * 43758.5453) % 1;
          const g = (Math.sin(i * 78.233) * 43758.5453) % 1;
          img.data[i * 4] = Math.round(128 + (r - 0.5) * 46);
          img.data[i * 4 + 1] = Math.round(128 + (g - 0.5) * 46);
          img.data[i * 4 + 2] = 250;
          img.data[i * 4 + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        dt.update(false);
        dt.wrapU = Texture.WRAP_ADDRESSMODE;
        dt.wrapV = Texture.WRAP_ADDRESSMODE;
        dt.uScale = 14;
        dt.vScale = 14;
        inst.normTex = dt;
      }
      mat.bumpTexture = inst.normTex;
      mat.bumpTexture.level = p.microGrain * 0.45;
    } else {
      mat.bumpTexture = null;
    }
  }

  private applyLacquerParams(inst: SuperDuperInstance): void {
    const l = inst.lacquer;
    if (!l) return;
    const mat = inst.material;
    mat.albedoColor = Color3.FromHexString(l.color || '#111827');
    mat.metallic = l.metallicFlake;
    mat.roughness = l.roughness;
    mat.metallicF0Factor = 1.45;
    mat.directIntensity = 1.25;
    mat.environmentIntensity = l.envRefl;
    mat.clearCoat.isEnabled = l.clearcoat > 0.01;
    mat.clearCoat.intensity = l.clearcoat;
    mat.clearCoat.roughness = l.clearcoatRough;
    mat.clearCoat.indexOfRefraction = l.ior;
    mat.enableSpecularAntiAliasing = true;
    mat.alpha = 1.0;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  }

  private applyGlassParams(inst: SuperDuperInstance): void {
    if (!inst.glass || !inst.glassPlugin) return;
    const g = inst.glass;
    const hdr = this.getCanaryWharfFakeReflHdri();
    inst.material.reflectionTexture = hdr;
    // Scale & rotate Canary Wharf reflection cleanly via reflection matrix + rotationY!
    const reflScale = Math.max(0.25, Math.min(6.0, g.reflectionUvScale ?? 1.0));
    const reflRotRad = ((g.reflectionRotate ?? 0) * Math.PI) / 180;
    hdr.rotationY = reflRotRad;
    hdr.setReflectionTextureMatrix(Matrix.Scaling(reflScale, reflScale, 1.0).multiply(Matrix.RotationY(reflRotRad)));
    // Vivid, crisp Canary Wharf architectural skyline reflections even at straight-on angles when slider is turned up!
    hdr.level = Math.max(0.12, g.fakeReflection * 2.35);
    inst.material.environmentIntensity = Math.max(0.25, g.fakeReflection * 2.45);
    inst.material.metallic = Math.min(0.84, Math.max(0.0, (g.fakeReflection - 0.20) * 0.56));
    inst.material.metallicF0Factor = Math.min(1.0, 0.32 + g.fakeReflection * 0.48);
    inst.material.clearCoat.isEnabled = g.fakeReflection > 0.05;
    inst.material.clearCoat.intensity = Math.min(1.0, 0.25 + g.fakeReflection * 0.65);
    inst.material.clearCoat.roughness = Math.max(0.01, g.roughness * 0.4);
    inst.glassPlugin.fakeReflectionStrength = g.fakeReflection;
    inst.glassPlugin.fresnelPower = g.fresnelPower;
    // Decouple Opacity completely from Canary Wharf Reflection so low-opacity glass can still have vivid reflections!
    inst.glassPlugin.baseOpacity = g.baseOpacity;
    inst.glassPlugin.edgeOpacity = Math.min(0.95, g.baseOpacity + Math.min(0.42, g.baseOpacity * 1.6 + 0.12));
    const tc = Color3.FromHexString(g.tint);
    inst.material.albedoColor = tc;
    inst.material.subSurface.tintColor = tc;
    inst.glassPlugin.edgeTint = tc.scale(0.55);
    inst.material.indexOfRefraction = g.ior;
    inst.material.roughness = g.roughness;
    inst.material.alpha = g.baseOpacity;
    inst.material.useRadianceOverAlpha = true;
    inst.material.useSpecularOverAlpha = true;
    inst.material.detailMap.isEnabled = false;
    inst.material.detailMap.texture = null;
    if (inst.material.bumpTexture instanceof Texture) {
      inst.material.bumpTexture.level = g.fakeRefraction * 0.065;
      inst.material.bumpTexture.uScale = reflScale;
      inst.material.bumpTexture.vScale = reflScale;
    }
  }

  public closePie(): void {
    if (this.pieEl) {
      this.pieEl.remove();
      this.pieEl = null;
    }
  }

  /**
   * Draggable, ZERO-BLUR Radial Super Duper Material Pie Menu!
   * - No dark overlay, no backdrop-filter blur — you see the live 3D viewport crystal clear while adjusting!
   * - Drag the center hub anywhere on screen so your view of the object is NEVER obstructed!
   */
  public openDraggablePie(mesh: AbstractMesh, inst?: SuperDuperInstance): void {
    const activeInst = inst || this.getMeshInstance(mesh);
    if (!activeInst) return;
    this.closePie();

    if (!this.piePos.initialized) {
      this.piePos = { x: Math.round(window.innerWidth * 0.52), y: Math.round(window.innerHeight * 0.50), initialized: true };
    }

    const wrap = document.createElement('div');
    wrap.id = 'superDuperPieMenu';
    wrap.style.cssText = `position:fixed;left:${this.piePos.x}px;top:${this.piePos.y}px;transform:translate(-50%,-50%);width:430px;height:430px;z-index:9650;pointer-events:none;`;

    // Draggable Center Hub (ZERO blur!)
    const hub = document.createElement('div');
    hub.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:136px;height:136px;border-radius:999px;background:rgba(15,23,42,0.94);border:2px solid #38bdf8;color:#f8fafc;cursor:grab;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;';
    const titleLabel =
      activeInst.kind === 'mown_grass'
        ? '🌿 MOWN GRASS'
        : activeInst.kind === 'arch_concrete'
        ? '🧱 PRO CONCRETE'
        : activeInst.kind === 'arch_concrete_2'
        ? '🧱 CONCRETE 2 (PLASTER 2K)'
        : activeInst.kind === 'pro_wood'
        ? '🪵 PRO WOOD'
        : activeInst.kind === 'pro_metal'
        ? '⚙️ PRO METAL'
        : activeInst.kind === 'pro_water'
        ? '🌊 AAA WATER'
        : activeInst.kind === 'pro_soil'
        ? '🌱 RICH DARK SOIL'
        : activeInst.kind === 'pro_sleeper'
        ? '🪵 RAILWAY SLEEPER'
        : activeInst.kind === 'pro_floor_tiles'
        ? '🔲 FLOOR TILES'
        : activeInst.kind === 'pro_street'
        ? '🛣️ PRO STREET (2K)'
        : activeInst.kind === 'pro_plastic'
        ? '🧴 PRO PLASTIC'
        : activeInst.kind === 'pro_lacquer'
        ? '💎 PRO LACQUER'
        : '🪟 PRO GLASS (HDRI)';
    hub.innerHTML = `<span style="font-size:9px;color:#38bdf8;font-weight:800;letter-spacing:0.06em">SUPER DUPER</span><span style="font-size:11px;font-weight:700">${titleLabel}</span><span style="font-size:9px;color:#94a3b8">✥ Drag to Move</span>`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕ Close';
    closeBtn.style.cssText =
      'margin-top:2px;padding:2px 8px;border-radius:99px;border:1px solid rgba(148,163,184,0.45);background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:9px;cursor:pointer;';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); this.closePie(); });
    hub.appendChild(closeBtn);

    // Smooth drag-anywhere handler on the center hub
    let dragging = false;
    let startX = 0, startY = 0, origX = 0, origY = 0;
    hub.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      dragging = true;
      hub.style.cursor = 'grabbing';
      startX = e.clientX; startY = e.clientY;
      origX = this.piePos.x; origY = this.piePos.y;
      hub.setPointerCapture(e.pointerId);
    });
    hub.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.piePos.x = Math.max(120, Math.min(window.innerWidth - 120, origX + (e.clientX - startX)));
      this.piePos.y = Math.max(120, Math.min(window.innerHeight - 120, origY + (e.clientY - startY)));
      wrap.style.left = `${this.piePos.x}px`;
      wrap.style.top = `${this.piePos.y}px`;
    });
    hub.addEventListener('pointerup', () => { dragging = false; hub.style.cursor = 'grab'; });
    wrap.appendChild(hub);

    // Helper to build radial interactive slider/cycle pods around the hub
    type PodSpec =
      | { kind: 'cycle'; label: string; value: string; onClick: () => void }
      | { kind: 'range'; label: string; min: number; max: number; step: number; val: number; fmt: (v: number) => string; onChange: (v: number) => void }
      | { kind: 'color'; label: string; val: string; onChange: (hex: string) => void };

    const pods: PodSpec[] = [];
    if (activeInst.kind === 'mown_grass' && activeInst.grass) {
      const g = activeInst.grass;
      const styles: Array<SuperDuperGrassParams['style']> = ['stripes', 'boxes', 'diagonal', 'organic'];
      pods.push(
        {
          kind: 'cycle',
          label: 'Mow Style',
          value: g.style.toUpperCase(),
          onClick: () => {
            g.style = styles[(styles.indexOf(g.style) + 1) % styles.length];
            void this.renderGrassTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Pattern Size', min: 2, max: 20, step: 1, val: g.patternSize, fmt: (v) => `${v}×`, onChange: (v) => { g.patternSize = v; void this.renderGrassTexture(activeInst); } },
        { kind: 'range', label: 'Mow Contrast', min: 0, max: 1, step: 0.05, val: g.mowContrast, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.mowContrast = v; void this.renderGrassTexture(activeInst); } },
        { kind: 'range', label: 'Real PBR Grass', min: 0, max: 1, step: 0.05, val: g.pbrShowThrough, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.pbrShowThrough = v; void this.renderGrassTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: g.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { g.uvScale = v; void this.renderGrassTexture(activeInst); } },
        { kind: 'color', label: 'Lush Tint', val: g.lushTint, onChange: (hex) => { g.lushTint = hex; void this.renderGrassTexture(activeInst); } }
      );
    } else if ((activeInst.kind === 'arch_concrete' || activeInst.kind === 'arch_concrete_2') && activeInst.concrete) {
      const c = activeInst.concrete;
      const styles: Array<SuperDuperConcreteParams['style']> = ['cast_panels', 'board_formed', 'polished_trowel', 'brutalist'];
      const greyPresets: Array<{ label: string; hex: string }> = [
        { label: 'LIGHT GREY', hex: '#d4d8dc' },
        { label: 'MID GREY', hex: '#9ca3ab' },
        { label: 'CHARCOAL GREY', hex: '#525860' },
        { label: 'WARM GREIGE', hex: '#c8c2b8' },
      ];
      const curGrey = greyPresets.find((g) => g.hex.toLowerCase() === c.tint.toLowerCase()) || greyPresets[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Concrete Style',
          value: c.style.replace('_', ' ').toUpperCase(),
          onClick: () => {
            c.style = styles[(styles.indexOf(c.style) + 1) % styles.length];
            void this.renderConcreteTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        {
          kind: 'cycle',
          label: 'Grey Tone',
          value: curGrey.label,
          onClick: () => {
            const idx = greyPresets.indexOf(curGrey);
            c.tint = greyPresets[(idx + 1) % greyPresets.length].hex;
            void this.renderConcreteTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Panel Size', min: 2, max: 16, step: 1, val: c.panelSize, fmt: (v) => `${v}×`, onChange: (v) => { c.panelSize = v; void this.renderConcreteTexture(activeInst); } },
        { kind: 'range', label: 'Seam Contrast', min: 0, max: 1, step: 0.05, val: c.seamContrast, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { c.seamContrast = v; void this.renderConcreteTexture(activeInst); } },
        { kind: 'range', label: 'Real PBR Show', min: 0, max: 1, step: 0.05, val: c.pbrShowThrough, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { c.pbrShowThrough = v; void this.renderConcreteTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: c.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { c.uvScale = v; void this.renderConcreteTexture(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.15, max: 0.98, step: 0.03, val: c.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { c.roughness = v; void this.renderConcreteTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_wood' && activeInst.wood) {
      const w = activeInst.wood;
      const styles: Array<SuperDuperWoodParams['style']> = ['vertical_slats', 'wide_planks', 'herringbone', 'fluted_acoustic'];
      pods.push(
        {
          kind: 'cycle',
          label: 'Wood Pattern',
          value: w.style.replace('_', ' ').toUpperCase(),
          onClick: () => {
            w.style = styles[(styles.indexOf(w.style) + 1) % styles.length];
            void this.renderWoodTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Slat / Plank', min: 4, max: 28, step: 1, val: w.slatCount, fmt: (v) => `${v}×`, onChange: (v) => { w.slatCount = v; void this.renderWoodTexture(activeInst); } },
        { kind: 'range', label: 'Groove Depth', min: 0, max: 1, step: 0.05, val: w.grooveContrast, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { w.grooveContrast = v; void this.renderWoodTexture(activeInst); } },
        { kind: 'range', label: 'Real PBR Oak', min: 0, max: 1, step: 0.05, val: w.pbrShowThrough, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { w.pbrShowThrough = v; void this.renderWoodTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: w.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { w.uvScale = v; void this.renderWoodTexture(activeInst); } },
        { kind: 'range', label: 'Varnish Rough', min: 0.14, max: 0.92, step: 0.03, val: w.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { w.roughness = v; void this.renderWoodTexture(activeInst); } },
        { kind: 'color', label: 'Wood Stain', val: w.stainTint, onChange: (hex) => { w.stainTint = hex; void this.renderWoodTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_metal' && activeInst.metal) {
      const m = activeInst.metal;
      const finishes: Array<{ id: SuperDuperMetalParams['finish']; label: string; tint: string; rough: number; metal: number }> = [
        { id: 'brushed_steel', label: 'BRUSHED STEEL', tint: '#c8cdd4', rough: 0.24, metal: 0.94 },
        { id: 'anodized_black', label: 'ANODIZED BLACK', tint: '#23272e', rough: 0.34, metal: 0.88 },
        { id: 'champagne_brass', label: 'CHAMPAGNE BRASS', tint: '#d4b886', rough: 0.22, metal: 0.96 },
        { id: 'arch_bronze', label: 'ARCH BRONZE', tint: '#6e523d', rough: 0.32, metal: 0.90 },
        { id: 'mirror_chrome', label: 'MIRROR CHROME', tint: '#e4e8ee', rough: 0.05, metal: 1.0 },
      ];
      const patterns: Array<SuperDuperMetalParams['pattern']> = ['fine_brushed', 'arch_panels', 'ribbed_cladding', 'smooth_satin'];
      const curFin = finishes.find((f) => f.id === m.finish) || finishes[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Metal Finish',
          value: curFin.label,
          onClick: () => {
            const next = finishes[(finishes.indexOf(curFin) + 1) % finishes.length];
            m.finish = next.id; m.tint = next.tint; m.roughness = next.rough; m.metallic = next.metal;
            this.renderMetalTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        {
          kind: 'cycle',
          label: 'Surface Pattern',
          value: m.pattern.replace('_', ' ').toUpperCase(),
          onClick: () => {
            m.pattern = patterns[(patterns.indexOf(m.pattern) + 1) % patterns.length];
            this.renderMetalTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Metallic', min: 0.5, max: 1.0, step: 0.02, val: m.metallic, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { m.metallic = v; this.renderMetalTexture(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.04, max: 0.75, step: 0.02, val: m.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { m.roughness = v; this.renderMetalTexture(activeInst); } },
        { kind: 'range', label: 'Aniso GGX', min: 0, max: 1.0, step: 0.05, val: m.anisotropy ?? 0.72, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { m.anisotropy = v; this.renderMetalTexture(activeInst); } },
        { kind: 'range', label: 'Brush / Normal', min: 0, max: 1.0, step: 0.05, val: m.brushStrength, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { m.brushStrength = v; this.renderMetalTexture(activeInst); } },
        { kind: 'range', label: 'Clearcoat', min: 0, max: 1.0, step: 0.05, val: m.clearcoat, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { m.clearcoat = v; this.renderMetalTexture(activeInst); } },
        { kind: 'color', label: 'Alloy Tint', val: m.tint, onChange: (hex) => { m.tint = hex; this.renderMetalTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_water' && activeInst.water) {
      const w = activeInst.water;
      pods.push(
        { kind: 'range', label: 'Water Opacity', min: 0.10, max: 0.98, step: 0.02, val: w.opacity, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { w.opacity = v; this.applyWaterParams(activeInst); } },
        { kind: 'range', label: 'Planar Mirror', min: 0.15, max: 1.5, step: 0.05, val: w.reflectionStrength, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { w.reflectionStrength = v; this.applyWaterParams(activeInst); } },
        { kind: 'range', label: 'Ripple Bump', min: 0.02, max: 0.55, step: 0.01, val: w.rippleStrength, fmt: (v) => v.toFixed(2), onChange: (v) => { w.rippleStrength = v; this.applyWaterParams(activeInst); } },
        { kind: 'range', label: 'Wave Scale', min: 3, max: 24, step: 0.5, val: w.rippleScale, fmt: (v) => `${v.toFixed(1)}m`, onChange: (v) => { w.rippleScale = v; this.applyWaterParams(activeInst); } },
        { kind: 'range', label: 'Ripple Speed', min: 0, max: 2.2, step: 0.05, val: w.rippleSpeed, fmt: (v) => `${v.toFixed(2)}×`, onChange: (v) => { w.rippleSpeed = v; } },
        { kind: 'color', label: 'Water Tint', val: w.tint, onChange: (hex) => { w.tint = hex; this.applyWaterParams(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_soil' && activeInst.soil) {
      const s = activeInst.soil;
      const vars: Array<{ id: SuperDuperSoilParams['variation']; label: string; tint: string; moisture: number; roughness: number; uvScale: number }> = [
        { id: 'rich_dark_loam', label: 'RICH DARK LOAM', tint: '#c8b4a0', moisture: 0.28, roughness: 0.90, uvScale: 3.0 },
        { id: 'damp_peat', label: 'BLACK WET PEAT', tint: '#483c34', moisture: 0.78, roughness: 0.52, uvScale: 3.8 },
        { id: 'bark_mulch', label: 'RED BARK MULCH', tint: '#e89660', moisture: 0.12, roughness: 0.95, uvScale: 1.6 },
        { id: 'highveld_clay', label: 'TERRACOTTA CLAY', tint: '#f29e66', moisture: 0.04, roughness: 0.97, uvScale: 4.5 },
      ];
      const curV = vars.find((v) => v.id === s.variation) || vars[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Soil Preset',
          value: curV.label,
          onClick: () => {
            const nxt = vars[(vars.indexOf(curV) + 1) % vars.length];
            s.variation = nxt.id; s.tint = nxt.tint; s.moisture = nxt.moisture; s.roughness = nxt.roughness; s.uvScale = nxt.uvScale;
            this.renderSoilTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'POM 3D Depth', min: 0, max: 0.055, step: 0.002, val: s.pomDepth ?? 0.022, fmt: (v) => v.toFixed(3), onChange: (v) => { s.pomEnabled = v > 0.001; s.pomDepth = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'Moisture / Wet', min: 0, max: 1, step: 0.05, val: s.moisture, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { s.moisture = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'Normal Depth', min: 0, max: 2.0, step: 0.05, val: s.bumpDepth, fmt: (v) => v.toFixed(2), onChange: (v) => { s.bumpDepth = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: s.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { s.uvScale = v; this.renderSoilTexture(activeInst); } },
        { kind: 'color', label: 'Soil Tint', val: s.tint, onChange: (hex) => { s.tint = hex; this.renderSoilTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_sleeper' && activeInst.sleeper) {
      const sl = activeInst.sleeper;
      const vars: Array<{ id: SuperDuperSleeperParams['variation']; label: string; tint: string }> = [
        { id: 'weathered_oak', label: 'WEATHERED OAK', tint: '#ffffff' },
        { id: 'dark_creosote', label: 'DARK CREOSOTE', tint: '#463428' },
        { id: 'silvered_driftwood', label: 'SILVERED DRIFT', tint: '#d8dce2' },
        { id: 'warm_jarrah', label: 'WARM JARRAH', tint: '#c46c44' },
      ];
      const curV = vars.find((v) => v.id === sl.variation) || vars[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Sleeper Wood',
          value: curV.label,
          onClick: () => {
            const nxt = vars[(vars.indexOf(curV) + 1) % vars.length];
            sl.variation = nxt.id; sl.tint = nxt.tint;
            this.renderSleeperTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'POM Crack Depth', min: 0, max: 0.12, step: 0.005, val: sl.pomDepth ?? 0.045, fmt: (v) => v.toFixed(3), onChange: (v) => { sl.pomEnabled = v > 0.001; sl.pomDepth = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'Normal Depth', min: 0, max: 2.5, step: 0.05, val: sl.bumpDepth, fmt: (v) => v.toFixed(2), onChange: (v) => { sl.bumpDepth = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.35, max: 1.0, step: 0.02, val: sl.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { sl.roughness = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: sl.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { sl.uvScale = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'color', label: 'Timber Tint', val: sl.tint, onChange: (hex) => { sl.tint = hex; this.renderSleeperTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_floor_tiles' && activeInst.floorTiles) {
      const ft = activeInst.floorTiles;
      const pats: Array<{ id: SuperDuperFloorTilesParams['pattern']; label: string }> = [
        { id: 'grid', label: 'SQUARE GRID' },
        { id: 'brick', label: 'RUNNING BOND' },
        { id: 'checker', label: 'CHECKERBOARD' },
        { id: 'herringbone', label: 'HERRINGBONE' },
        { id: 'block_mosaic', label: 'BLOCK MOSAIC' },
      ];
      const curP = pats.find((x) => x.id === ft.pattern) || pats[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Tile Pattern',
          value: curP.label,
          onClick: () => {
            const nxt = pats[(pats.indexOf(curP) + 1) % pats.length];
            ft.pattern = nxt.id;
            this.renderFloorTilesTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Tile Count', min: 2, max: 16, step: 1, val: ft.tileCount, fmt: (v) => `${Math.round(v)}×${Math.round(v)}`, onChange: (v) => { ft.tileCount = v; this.renderFloorTilesTexture(activeInst); } },
        { kind: 'range', label: 'Grout Width', min: 0.005, max: 0.08, step: 0.003, val: ft.groutWidth, fmt: (v) => `${(v * 100).toFixed(1)}%`, onChange: (v) => { ft.groutWidth = v; this.renderFloorTilesTexture(activeInst); } },
        { kind: 'range', label: 'Glaze Clearcoat', min: 0, max: 1, step: 0.05, val: ft.clearcoat, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { ft.clearcoat = v; this.renderFloorTilesTexture(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.05, max: 0.95, step: 0.02, val: ft.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { ft.roughness = v; this.renderFloorTilesTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: ft.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { ft.uvScale = v; this.renderFloorTilesTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_street' && activeInst.street) {
      const st = activeInst.street;
      const conds: Array<{ id: SuperDuperStreetParams['condition']; label: string; wet: number; rough: number; tint: string }> = [
        { id: 'dry_asphalt', label: 'DRY ASPHALT', wet: 0.0, rough: 0.78, tint: '#ffffff' },
        { id: 'fresh_tarmac', label: 'FRESH TARMAC', wet: 0.12, rough: 0.62, tint: '#8e949c' },
        { id: 'wet_rain', label: 'WET RAIN', wet: 0.85, rough: 0.22, tint: '#d4dce6' },
        { id: 'sun_faded', label: 'SUN FADED', wet: 0.0, rough: 0.90, tint: '#e4dfd6' },
      ];
      const curC = conds.find((c) => c.id === st.condition) || conds[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Street Surface',
          value: curC.label,
          onClick: () => {
            const nxt = conds[(conds.indexOf(curC) + 1) % conds.length];
            st.condition = nxt.id; st.wetness = nxt.wet; st.roughness = nxt.rough; st.tint = nxt.tint;
            this.renderStreetTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Rain Wetness', min: 0, max: 1, step: 0.05, val: st.wetness, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { st.wetness = v; this.renderStreetTexture(activeInst); } },
        { kind: 'range', label: 'Asphalt Grain', min: 0, max: 2.5, step: 0.05, val: st.bumpDepth, fmt: (v) => v.toFixed(2), onChange: (v) => { st.bumpDepth = v; this.renderStreetTexture(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.10, max: 1.0, step: 0.02, val: st.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { st.roughness = v; this.renderStreetTexture(activeInst); } },
        { kind: 'range', label: 'Road UV Scale', min: 0.25, max: 40, step: 0.25, val: st.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { st.uvScale = v; this.renderStreetTexture(activeInst); } },
        { kind: 'color', label: 'Asphalt Tint', val: st.tint, onChange: (hex) => { st.tint = hex; this.renderStreetTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_plastic' && activeInst.plastic) {
      const pl = activeInst.plastic;
      const fins: Array<{ id: SuperDuperPlasticParams['finish']; label: string; r: number; cc: number; ccr: number; gr: number }> = [
        { id: 'glossy_abs', label: 'GLOSSY ABS', r: 0.14, cc: 0.92, ccr: 0.06, gr: 0.0 },
        { id: 'polycarbonate', label: 'POLYCARB', r: 0.08, cc: 1.0, ccr: 0.03, gr: 0.0 },
        { id: 'soft_touch_matte', label: 'SOFT MATTE', r: 0.58, cc: 0.12, ccr: 0.32, gr: 0.45 },
        { id: 'frosted_acrylic', label: 'ACRYLIC', r: 0.24, cc: 0.80, ccr: 0.08, gr: 0.2 },
      ];
      const curF = fins.find((f) => f.id === pl.finish) || fins[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Plastic Type',
          value: curF.label,
          onClick: () => {
            const nxt = fins[(fins.indexOf(curF) + 1) % fins.length];
            pl.finish = nxt.id; pl.roughness = nxt.r; pl.clearcoat = nxt.cc; pl.clearcoatRough = nxt.ccr; pl.microGrain = nxt.gr;
            this.applyPlasticParams(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Clearcoat Gloss', min: 0, max: 1, step: 0.05, val: pl.clearcoat, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { pl.clearcoat = v; this.applyPlasticParams(activeInst); } },
        { kind: 'range', label: 'Roughness', min: 0.04, max: 0.85, step: 0.02, val: pl.roughness, fmt: (v) => v.toFixed(2), onChange: (v) => { pl.roughness = v; this.applyPlasticParams(activeInst); } },
        { kind: 'range', label: 'Env Reflect', min: 0.5, max: 2.4, step: 0.05, val: pl.envRefl, fmt: (v) => `${v.toFixed(2)}×`, onChange: (v) => { pl.envRefl = v; this.applyPlasticParams(activeInst); } },
        { kind: 'range', label: 'Micro Grain', min: 0, max: 1, step: 0.05, val: pl.microGrain, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { pl.microGrain = v; this.applyPlasticParams(activeInst); } },
        { kind: 'color', label: 'Plastic Color', val: pl.color, onChange: (hex) => { pl.color = hex; this.applyPlasticParams(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_lacquer' && activeInst.lacquer) {
      const lq = activeInst.lacquer;
      const fins: Array<{ id: SuperDuperLacquerParams['finish']; label: string; col: string; r: number; cc: number; ccr: number; flk: number }> = [
        { id: 'piano_black', label: 'PIANO BLACK', col: '#0f131a', r: 0.04, cc: 1.0, ccr: 0.015, flk: 0.12 },
        { id: 'studio_crimson', label: 'FERRARI GLOSS', col: '#dc2626', r: 0.05, cc: 1.0, ccr: 0.02, flk: 0.25 },
        { id: 'pearl_white', label: 'PEARL WHITE', col: '#f8fafc', r: 0.06, cc: 1.0, ccr: 0.025, flk: 0.18 },
        { id: 'satin_auto', label: 'SATIN AUTO', col: '#334155', r: 0.22, cc: 0.85, ccr: 0.14, flk: 0.35 },
        { id: 'metallic_flake', label: 'METAL FLAKE', col: '#f97316', r: 0.08, cc: 1.0, ccr: 0.02, flk: 0.72 },
      ];
      const curF = fins.find((f) => f.id === lq.finish) || fins[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Lacquer Coat',
          value: curF.label,
          onClick: () => {
            const nxt = fins[(fins.indexOf(curF) + 1) % fins.length];
            lq.finish = nxt.id; lq.color = nxt.col; lq.roughness = nxt.r; lq.clearcoat = nxt.cc; lq.clearcoatRough = nxt.ccr; lq.metallicFlake = nxt.flk;
            this.applyLacquerParams(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Clearcoat Depth', min: 0.4, max: 1, step: 0.05, val: lq.clearcoat, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { lq.clearcoat = v; this.applyLacquerParams(activeInst); } },
        { kind: 'range', label: 'Metallic Flake', min: 0, max: 0.95, step: 0.05, val: lq.metallicFlake, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { lq.metallicFlake = v; this.applyLacquerParams(activeInst); } },
        { kind: 'range', label: 'Coat Sharpness', min: 0.01, max: 0.25, step: 0.01, val: lq.clearcoatRough, fmt: (v) => v.toFixed(2), onChange: (v) => { lq.clearcoatRough = v; this.applyLacquerParams(activeInst); } },
        { kind: 'range', label: 'Env Reflect', min: 0.8, max: 2.8, step: 0.05, val: lq.envRefl, fmt: (v) => `${v.toFixed(2)}×`, onChange: (v) => { lq.envRefl = v; this.applyLacquerParams(activeInst); } },
        { kind: 'color', label: 'Lacquer Color', val: lq.color, onChange: (hex) => { lq.color = hex; this.applyLacquerParams(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_glass' && activeInst.glass) {
      const g = activeInst.glass;
      pods.push(
        { kind: 'range', label: 'Canary Reflect', min: 0, max: 1.8, step: 0.05, val: g.fakeReflection, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.fakeReflection = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Refl UV Scale', min: 0.25, max: 6.0, step: 0.1, val: g.reflectionUvScale ?? 1.0, fmt: (v) => `${v.toFixed(2)}×`, onChange: (v) => { g.reflectionUvScale = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Base Opacity', min: 0.04, max: 0.65, step: 0.02, val: g.baseOpacity, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.baseOpacity = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Glass Wave Bow', min: 0, max: 1.0, step: 0.05, val: g.fakeRefraction, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.fakeRefraction = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Fresnel Power', min: 1.0, max: 5.0, step: 0.1, val: g.fresnelPower, fmt: (v) => v.toFixed(1), onChange: (v) => { g.fresnelPower = v; this.applyGlassParams(activeInst); } },
        { kind: 'color', label: 'Glass Tint', val: g.tint, onChange: (hex) => { g.tint = hex; this.applyGlassParams(activeInst); } }
      );
    }

    const rad = 154;
    pods.forEach((pod, i) => {
      const ang = (i / pods.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 215 + Math.cos(ang) * rad;
      const y = 215 + Math.sin(ang) * rad;
      const card = document.createElement('div');
      card.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:128px;padding:7px 9px;border-radius:11px;background:rgba(15,23,42,0.93);border:1px solid rgba(56,189,248,0.45);color:#f8fafc;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,0.42);font-size:10px;`;
      if (pod.kind === 'cycle') {
        card.style.cursor = 'pointer';
        card.innerHTML = `<div style="color:#94a3b8;font-size:9px">${pod.label}</div><div style="font-weight:700;color:#6ee7b7;margin-top:2px">${pod.value} ↻</div>`;
        card.addEventListener('click', pod.onClick);
      } else if (pod.kind === 'range') {
        const valSpan = document.createElement('span');
        valSpan.style.cssText = 'color:#38bdf8;font-weight:700';
        valSpan.textContent = pod.fmt(pod.val);
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:9.5px';
        head.innerHTML = `<span style="color:#cbd5e1">${pod.label}</span>`;
        head.appendChild(valSpan);
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = String(pod.min);
        inp.max = String(pod.max);
        inp.step = String(pod.step);
        inp.value = String(pod.val);
        inp.style.cssText = 'width:100%;accent-color:#38bdf8;cursor:pointer;';
        inp.addEventListener('input', () => {
          const v = Number(inp.value);
          valSpan.textContent = pod.fmt(v);
          pod.onChange(v);
        });
        card.appendChild(head);
        card.appendChild(inp);
      } else {
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;font-size:9.5px';
        head.innerHTML = `<span style="color:#cbd5e1">${pod.label}</span>`;
        const inp = document.createElement('input');
        inp.type = 'color';
        inp.value = pod.val;
        inp.style.cssText = 'width:34px;height:20px;border:none;background:transparent;cursor:pointer;';
        inp.addEventListener('input', () => pod.onChange(inp.value));
        head.appendChild(inp);
        card.appendChild(head);
      }
      wrap.appendChild(card);
    });

    document.body.appendChild(wrap);
    this.pieEl = wrap;
  }

  /**
   * Renders ALL advanced Super Duper Material controls right inside the Right-Hand Inspector Panel
   * whenever a surface/object with a Super Duper Material is selected!
   */
  public renderInspectorControls(mesh: AbstractMesh, container: HTMLElement): boolean {
    const activeInst = this.getMeshInstance(mesh);
    if (!activeInst) return false;
    container.innerHTML = '';

    const titleLabel =
      activeInst.kind === 'mown_grass'
        ? '🌿 SUPER DUPER MOWN GRASS'
        : activeInst.kind === 'arch_concrete'
        ? '🧱 SUPER DUPER CONCRETE'
        : activeInst.kind === 'arch_concrete_2'
        ? '🧱 SUPER DUPER CONCRETE 2 (2K)'
        : activeInst.kind === 'pro_wood'
        ? '🪵 SUPER DUPER PRO WOOD'
        : activeInst.kind === 'pro_metal'
        ? '⚙️ SUPER DUPER PRO METAL'
        : activeInst.kind === 'pro_water'
        ? '🌊 SUPER DUPER AAA WATER'
        : activeInst.kind === 'pro_soil'
        ? '🌱 SUPER DUPER RICH SOIL'
        : activeInst.kind === 'pro_sleeper'
        ? '🪵 SUPER DUPER RAILWAY SLEEPER'
        : activeInst.kind === 'pro_floor_tiles'
        ? '🔲 SUPER DUPER FLOOR TILES'
        : activeInst.kind === 'pro_street'
        ? '🛣️ SUPER DUPER PRO STREET (2K)'
        : activeInst.kind === 'pro_plastic'
        ? '🧴 SUPER DUPER PRO PLASTIC'
        : activeInst.kind === 'pro_lacquer'
        ? '💎 SUPER DUPER PRO LACQUER'
        : '🪟 SUPER DUPER PRO GLASS (HDRI)';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    head.innerHTML = `<span style="font-size:10px;font-weight:800;color:#38bdf8;letter-spacing:0.05em">${titleLabel}</span>`;
    const pieBtn = document.createElement('button');
    pieBtn.type = 'button';
    pieBtn.className = 'chip-btn';
    pieBtn.style.cssText = 'padding:2px 7px;font-size:9px;';
    pieBtn.textContent = '🎛️ Pie';
    pieBtn.addEventListener('click', () => this.openDraggablePie(mesh, activeInst));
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
      inp.style.cssText = 'width:100%;accent-color:#38bdf8;cursor:pointer;';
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

    if (activeInst.kind === 'mown_grass' && activeInst.grass) {
      const g = activeInst.grass;
      addSelect(
        'Mow Pattern',
        [
          { id: 'stripes', label: 'Stripes' },
          { id: 'boxes', label: 'Checkerboard Boxes' },
          { id: 'diagonal', label: 'Diagonal Stripes' },
          { id: 'organic', label: 'Organic Estate' },
        ],
        g.style,
        (v) => { g.style = v as SuperDuperGrassParams['style']; void this.renderGrassTexture(activeInst); }
      );
      addSlider('Pattern Size', 2, 20, 1, g.patternSize, (v) => `${v}×`, (v) => { g.patternSize = v; void this.renderGrassTexture(activeInst); });
      addSlider('Mow Contrast', 0, 1, 0.05, g.mowContrast, (v) => `${Math.round(v * 100)}%`, (v) => { g.mowContrast = v; void this.renderGrassTexture(activeInst); });
      addSlider('Real 2K PBR Grass', 0, 1, 0.05, g.pbrShowThrough, (v) => `${Math.round(v * 100)}%`, (v) => { g.pbrShowThrough = v; void this.renderGrassTexture(activeInst); });
      addSlider('UV Scale', 0.05, 40, 0.05, g.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { g.uvScale = v; void this.renderGrassTexture(activeInst); });
      addSlider('Roughness', 0.55, 1.0, 0.02, g.roughness, (v) => v.toFixed(2), (v) => { g.roughness = v; void this.renderGrassTexture(activeInst); });
      addColor('Lush Grass Tint', g.lushTint, (hex) => { g.lushTint = hex; void this.renderGrassTexture(activeInst); });
    } else if ((activeInst.kind === 'arch_concrete' || activeInst.kind === 'arch_concrete_2') && activeInst.concrete) {
      const c = activeInst.concrete;
      addSelect(
        'Concrete Style',
        [
          { id: 'cast_panels', label: 'Cast Panels' },
          { id: 'board_formed', label: 'Board-Formed' },
          { id: 'polished_trowel', label: 'Polished Trowel' },
          { id: 'brutalist', label: 'Brutalist Raw' },
        ],
        c.style,
        (v) => { c.style = v as SuperDuperConcreteParams['style']; void this.renderConcreteTexture(activeInst); }
      );
      addSelect(
        'Grey Tone Preset',
        [
          { id: '#d4d8dc', label: 'Light Architectural Grey' },
          { id: '#9ca3ab', label: 'Mid Neutral Grey' },
          { id: '#525860', label: 'Charcoal Concrete' },
          { id: '#c8c2b8', label: 'Warm Greige' },
        ],
        c.tint.toLowerCase(),
        (v) => { c.tint = v; void this.renderConcreteTexture(activeInst); }
      );
      addSlider('Panel Size', 2, 16, 1, c.panelSize, (v) => `${v}×`, (v) => { c.panelSize = v; void this.renderConcreteTexture(activeInst); });
      addSlider('Seam Contrast', 0, 1, 0.05, c.seamContrast, (v) => `${Math.round(v * 100)}%`, (v) => { c.seamContrast = v; void this.renderConcreteTexture(activeInst); });
      addSlider('Real 2K PBR Show', 0, 1, 0.05, c.pbrShowThrough, (v) => `${Math.round(v * 100)}%`, (v) => { c.pbrShowThrough = v; void this.renderConcreteTexture(activeInst); });
      if (activeInst.kind === 'arch_concrete_2') {
        addSlider('2K Normal / Bump', 0, 2.0, 0.05, c.bumpDepth ?? 0.85, (v) => v.toFixed(2), (v) => { c.bumpDepth = v; void this.renderConcreteTexture(activeInst); });
      }
      addSlider('UV Scale', 0.25, 40, 0.25, c.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { c.uvScale = v; void this.renderConcreteTexture(activeInst); });
      addSlider('Roughness', 0.15, 0.98, 0.03, c.roughness, (v) => v.toFixed(2), (v) => { c.roughness = v; void this.renderConcreteTexture(activeInst); });
      addSlider('Stucco Micro-Sheen', 0.0, 1.0, 0.04, c.sheen ?? (activeInst.kind === 'arch_concrete_2' ? 0.22 : 0.08), (v) => `${Math.round(v * 100)}%`, (v) => { c.sheen = v; void this.renderConcreteTexture(activeInst); });
      addColor('Custom Concrete Tint', c.tint, (hex) => { c.tint = hex; void this.renderConcreteTexture(activeInst); });
    } else if (activeInst.kind === 'pro_wood' && activeInst.wood) {
      const w = activeInst.wood;
      addSelect(
        'Wood Pattern',
        [
          { id: 'vertical_slats', label: 'Vertical Architectural Slats' },
          { id: 'wide_planks', label: 'Wide Planks' },
          { id: 'herringbone', label: 'Herringbone Parquet' },
          { id: 'fluted_acoustic', label: 'Fluted Acoustic' },
        ],
        w.style,
        (v) => { w.style = v as SuperDuperWoodParams['style']; void this.renderWoodTexture(activeInst); }
      );
      addSlider('Slat / Plank Count', 4, 28, 1, w.slatCount, (v) => `${v}×`, (v) => { w.slatCount = v; void this.renderWoodTexture(activeInst); });
      addSlider('Groove Depth', 0, 1, 0.05, w.grooveContrast, (v) => `${Math.round(v * 100)}%`, (v) => { w.grooveContrast = v; void this.renderWoodTexture(activeInst); });
      addSlider('Real 2K PBR Oak', 0, 1, 0.05, w.pbrShowThrough, (v) => `${Math.round(v * 100)}%`, (v) => { w.pbrShowThrough = v; void this.renderWoodTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, w.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { w.uvScale = v; void this.renderWoodTexture(activeInst); });
      addSlider('Varnish Roughness', 0.14, 0.92, 0.03, w.roughness, (v) => v.toFixed(2), (v) => { w.roughness = v; void this.renderWoodTexture(activeInst); });
      addColor('Wood Stain Tint', w.stainTint, (hex) => { w.stainTint = hex; void this.renderWoodTexture(activeInst); });
    } else if (activeInst.kind === 'pro_metal' && activeInst.metal) {
      const m = activeInst.metal;
      const presetMap: Record<SuperDuperMetalParams['finish'], { tint: string; rough: number; metal: number }> = {
        brushed_steel: { tint: '#c8cdd4', rough: 0.24, metal: 0.94 },
        anodized_black: { tint: '#23272e', rough: 0.34, metal: 0.88 },
        champagne_brass: { tint: '#d4b886', rough: 0.22, metal: 0.96 },
        arch_bronze: { tint: '#6e523d', rough: 0.32, metal: 0.90 },
        mirror_chrome: { tint: '#e4e8ee', rough: 0.05, metal: 1.0 },
      };
      addSelect(
        'Metal Finish',
        [
          { id: 'brushed_steel', label: 'Brushed Stainless Steel' },
          { id: 'anodized_black', label: 'Anodized Architectural Black' },
          { id: 'champagne_brass', label: 'Champagne Brushed Brass' },
          { id: 'arch_bronze', label: 'Architectural Bronze' },
          { id: 'mirror_chrome', label: 'Mirror Chrome' },
        ],
        m.finish,
        (v) => {
          const fin = v as SuperDuperMetalParams['finish'];
          const pr = presetMap[fin];
          m.finish = fin; m.tint = pr.tint; m.roughness = pr.rough; m.metallic = pr.metal;
          this.renderMetalTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addSelect(
        'Surface Pattern',
        [
          { id: 'fine_brushed', label: 'Fine Anisotropic Brushed' },
          { id: 'arch_panels', label: 'Architectural Cladding Panels' },
          { id: 'ribbed_cladding', label: 'Ribbed Metal Cladding' },
          { id: 'smooth_satin', label: 'Smooth Satin Alloy' },
        ],
        m.pattern,
        (v) => { m.pattern = v as SuperDuperMetalParams['pattern']; this.renderMetalTexture(activeInst); }
      );
      addSlider('Metallic', 0.5, 1.0, 0.02, m.metallic, (v) => `${Math.round(v * 100)}%`, (v) => { m.metallic = v; this.renderMetalTexture(activeInst); });
      addSlider('Roughness', 0.04, 0.75, 0.02, m.roughness, (v) => v.toFixed(2), (v) => { m.roughness = v; this.renderMetalTexture(activeInst); });
      addSlider('Anisotropic GGX', 0.0, 1.0, 0.05, m.anisotropy ?? 0.72, (v) => `${Math.round(v * 100)}%`, (v) => { m.anisotropy = v; this.renderMetalTexture(activeInst); });
      addSlider('Anisotropy Angle', 0, 180, 5, m.anisotropyAngle ?? 0, (v) => `${Math.round(v)}°`, (v) => { m.anisotropyAngle = v; this.renderMetalTexture(activeInst); });
      addSlider('Brush / Normal Depth', 0.0, 1.0, 0.05, m.brushStrength, (v) => `${Math.round(v * 100)}%`, (v) => { m.brushStrength = v; this.renderMetalTexture(activeInst); });
      addSlider('Clearcoat Polish', 0.0, 1.0, 0.05, m.clearcoat, (v) => `${Math.round(v * 100)}%`, (v) => { m.clearcoat = v; this.renderMetalTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, m.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { m.uvScale = v; this.renderMetalTexture(activeInst); });
      addColor('Custom Alloy Tint', m.tint, (hex) => { m.tint = hex; this.renderMetalTexture(activeInst); });
    } else if (activeInst.kind === 'pro_water' && activeInst.water) {
      const w = activeInst.water;
      addColor('Water Optical Tint', w.tint, (hex) => { w.tint = hex; this.applyWaterParams(activeInst); });
      addSlider('Water Opacity', 0.10, 0.98, 0.02, w.opacity, (v) => `${Math.round(v * 100)}%`, (v) => { w.opacity = v; this.applyWaterParams(activeInst); });
      addSlider('Planar Mirror Reflect', 0.15, 1.5, 0.05, w.reflectionStrength, (v) => `${Math.round(v * 100)}%`, (v) => { w.reflectionStrength = v; this.applyWaterParams(activeInst); });
      addSlider('Ripple Bump / Normal', 0.02, 0.55, 0.01, w.rippleStrength, (v) => v.toFixed(2), (v) => { w.rippleStrength = v; this.applyWaterParams(activeInst); });
      addSlider('Wave Scale (Zero Tile)', 3, 24, 0.5, w.rippleScale, (v) => `${v.toFixed(1)}m`, (v) => { w.rippleScale = v; this.applyWaterParams(activeInst); });
      addSlider('Ripple Speed', 0.0, 2.2, 0.05, w.rippleSpeed, (v) => `${v.toFixed(2)}×`, (v) => { w.rippleSpeed = v; });
      addSlider('Surface Roughness', 0.01, 0.25, 0.01, w.roughness, (v) => v.toFixed(2), (v) => { w.roughness = v; this.applyWaterParams(activeInst); });
    } else if (activeInst.kind === 'pro_soil' && activeInst.soil) {
      const s = activeInst.soil;
      const soilPresets: Record<SuperDuperSoilParams['variation'], { tint: string; moisture: number; roughness: number; uvScale: number }> = {
        rich_dark_loam: { tint: '#c8b4a0', moisture: 0.28, roughness: 0.90, uvScale: 3.0 },
        damp_peat: { tint: '#483c34', moisture: 0.78, roughness: 0.52, uvScale: 3.8 },
        bark_mulch: { tint: '#e89660', moisture: 0.12, roughness: 0.95, uvScale: 1.6 },
        highveld_clay: { tint: '#f29e66', moisture: 0.04, roughness: 0.97, uvScale: 4.5 },
      };
      addSelect(
        'Soil PBR Preset',
        [
          { id: 'rich_dark_loam', label: 'Rich Dark Garden Loam' },
          { id: 'damp_peat', label: 'Deep Black Wet Peat' },
          { id: 'bark_mulch', label: 'Warm Reddish Bark Mulch' },
          { id: 'highveld_clay', label: 'Sun-Baked Terracotta Clay' },
        ],
        s.variation,
        (v) => {
          const k = v as SuperDuperSoilParams['variation'];
          const pr = soilPresets[k];
          s.variation = k; s.tint = pr.tint; s.moisture = pr.moisture; s.roughness = pr.roughness; s.uvScale = pr.uvScale;
          this.renderSoilTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addSlider('POM 3D Depth (Smooth)', 0, 0.055, 0.002, s.pomDepth ?? 0.022, (v) => v.toFixed(3), (v) => { s.pomEnabled = v > 0.001; s.pomDepth = v; this.renderSoilTexture(activeInst); });
      addSlider('Moisture / Wetness', 0, 1, 0.05, s.moisture, (v) => `${Math.round(v * 100)}%`, (v) => { s.moisture = v; this.renderSoilTexture(activeInst); });
      addSlider('Normal / Bump Strength', 0, 2.0, 0.05, s.bumpDepth, (v) => v.toFixed(2), (v) => { s.bumpDepth = v; this.renderSoilTexture(activeInst); });
      addSlider('Roughness Multiplier', 0.25, 1.0, 0.02, s.roughness, (v) => v.toFixed(2), (v) => { s.roughness = v; this.renderSoilTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, s.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { s.uvScale = v; this.renderSoilTexture(activeInst); });
      addColor('Custom Soil Tint', s.tint, (hex) => { s.tint = hex; this.renderSoilTexture(activeInst); });
    } else if (activeInst.kind === 'pro_sleeper' && activeInst.sleeper) {
      const sl = activeInst.sleeper;
      const sleeperPresets: Record<SuperDuperSleeperParams['variation'], string> = {
        weathered_oak: '#ffffff',
        dark_creosote: '#463428',
        silvered_driftwood: '#d8dce2',
        warm_jarrah: '#c46c44',
      };
      addSelect(
        'Sleeper Timber PBR',
        [
          { id: 'weathered_oak', label: 'Natural Weathered Oak (Photo)' },
          { id: 'dark_creosote', label: 'Dark Creosote Sleeper' },
          { id: 'silvered_driftwood', label: 'Silvered Aged Driftwood' },
          { id: 'warm_jarrah', label: 'Warm Jarrah Hardwood' },
        ],
        sl.variation,
        (v) => {
          const k = v as SuperDuperSleeperParams['variation'];
          sl.variation = k; sl.tint = sleeperPresets[k];
          this.renderSleeperTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addSlider('POM 3D Crack Depth', 0, 0.12, 0.005, sl.pomDepth ?? 0.045, (v) => v.toFixed(3), (v) => { sl.pomEnabled = v > 0.001; sl.pomDepth = v; this.renderSleeperTexture(activeInst); });
      addSlider('Normal / Bump Depth', 0, 2.5, 0.05, sl.bumpDepth, (v) => v.toFixed(2), (v) => { sl.bumpDepth = v; this.renderSleeperTexture(activeInst); });
      addSlider('Roughness', 0.35, 1.0, 0.02, sl.roughness, (v) => v.toFixed(2), (v) => { sl.roughness = v; this.renderSleeperTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, sl.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { sl.uvScale = v; this.renderSleeperTexture(activeInst); });
      addColor('Timber Stain Tint', sl.tint, (hex) => { sl.tint = hex; this.renderSleeperTexture(activeInst); });
    } else if (activeInst.kind === 'pro_floor_tiles' && activeInst.floorTiles) {
      const ft = activeInst.floorTiles;
      const schemes: Record<SuperDuperFloorTilesParams['scheme'], { c1: string; c2: string; c3: string; g: string }> = {
        terrazzo_grey:    { c1: '#d4d7dc', c2: '#b8bec7', c3: '#8f97a3', g: '#68707c' },
        warm_travertine:  { c1: '#e8dcc8', c2: '#d6c3a5', c3: '#c2aa88', g: '#9c876c' },
        classic_bw:       { c1: '#f4f5f7', c2: '#1f242c', c3: '#d8dce2', g: '#7d8590' },
        terracotta_cream: { c1: '#c96a48', c2: '#eadbc8', c3: '#a64d32', g: '#7a5e4d' },
        retail_brand:     { c1: '#f97316', c2: '#f8fafc', c3: '#334155', g: '#475569' },
        emerald_marble:   { c1: '#1e5a47', c2: '#eef2f0', c3: '#2e7d63', g: '#94a3b8' },
        custom:           { c1: ft.color1, c2: ft.color2, c3: ft.color3, g: ft.groutColor },
      };
      addSelect(
        'Tile Layout Pattern',
        [
          { id: 'grid', label: 'Square Architectural Grid' },
          { id: 'brick', label: 'Running Bond (50% Stagger)' },
          { id: 'checker', label: 'Classic Checkerboard' },
          { id: 'herringbone', label: 'Herringbone Parquet Tile' },
          { id: 'block_mosaic', label: 'Color-Block Mosaic' },
        ],
        ft.pattern,
        (v) => { ft.pattern = v as SuperDuperFloorTilesParams['pattern']; this.renderFloorTilesTexture(activeInst); }
      );
      addSelect(
        'Block Color Scheme',
        [
          { id: 'terrazzo_grey', label: 'Modern Terrazzo Grey' },
          { id: 'warm_travertine', label: 'Warm Travertine Stone' },
          { id: 'classic_bw', label: 'Classic Black & White' },
          { id: 'terracotta_cream', label: 'Boutique Terracotta & Cream' },
          { id: 'retail_brand', label: 'Retail Block (Orange / White / Slate)' },
          { id: 'emerald_marble', label: 'Emerald & Carrara Marble' },
          { id: 'custom', label: 'Custom 3-Color Block' },
        ],
        ft.scheme,
        (v) => {
          const k = v as SuperDuperFloorTilesParams['scheme'];
          ft.scheme = k;
          if (k !== 'custom') {
            ft.color1 = schemes[k].c1;
            ft.color2 = schemes[k].c2;
            ft.color3 = schemes[k].c3;
            ft.groutColor = schemes[k].g;
          }
          this.renderFloorTilesTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addColor('Block Color 1', ft.color1, (hex) => { ft.scheme = 'custom'; ft.color1 = hex; this.renderFloorTilesTexture(activeInst); });
      addColor('Block Color 2', ft.color2, (hex) => { ft.scheme = 'custom'; ft.color2 = hex; this.renderFloorTilesTexture(activeInst); });
      addColor('Block Color 3', ft.color3, (hex) => { ft.scheme = 'custom'; ft.color3 = hex; this.renderFloorTilesTexture(activeInst); });
      addColor('Grout Color', ft.groutColor, (hex) => { ft.groutColor = hex; this.renderFloorTilesTexture(activeInst); });
      addSlider('Tiles Per Repeat', 2, 16, 1, ft.tileCount, (v) => `${Math.round(v)}×${Math.round(v)}`, (v) => { ft.tileCount = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Grout Width', 0.005, 0.08, 0.003, ft.groutWidth, (v) => `${(v * 100).toFixed(1)}%`, (v) => { ft.groutWidth = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Tile Bevel / Grout Depth', 0, 2.0, 0.05, ft.bevelDepth, (v) => v.toFixed(2), (v) => { ft.bevelDepth = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Porcelain Glaze (Clearcoat)', 0, 1.0, 0.05, ft.clearcoat, (v) => `${Math.round(v * 100)}%`, (v) => { ft.clearcoat = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Surface Roughness', 0.05, 0.95, 0.02, ft.roughness, (v) => v.toFixed(2), (v) => { ft.roughness = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Per-Tile Tone Variation', 0, 1.0, 0.05, ft.variation, (v) => `${Math.round(v * 100)}%`, (v) => { ft.variation = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('Stone / Terrazzo Speckle', 0, 1.0, 0.05, ft.speckle, (v) => `${Math.round(v * 100)}%`, (v) => { ft.speckle = v; this.renderFloorTilesTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, ft.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { ft.uvScale = v; this.renderFloorTilesTexture(activeInst); });
    } else if (activeInst.kind === 'pro_street' && activeInst.street) {
      const st = activeInst.street;
      const conds: Record<SuperDuperStreetParams['condition'], { wet: number; rough: number; tint: string }> = {
        dry_asphalt:  { wet: 0.0, rough: 0.78, tint: '#ffffff' },
        fresh_tarmac: { wet: 0.12, rough: 0.62, tint: '#8e949c' },
        wet_rain:     { wet: 0.85, rough: 0.22, tint: '#d4dce6' },
        sun_faded:    { wet: 0.0, rough: 0.90, tint: '#e4dfd6' },
      };
      addSelect(
        'Street Condition Preset',
        [
          { id: 'dry_asphalt', label: 'Dry Urban Asphalt (2K Road001)' },
          { id: 'fresh_tarmac', label: 'Fresh Dark Tarmac' },
          { id: 'wet_rain', label: 'Rain-Slick Wet Street (Glossy)' },
          { id: 'sun_faded', label: 'Sun-Faded Weathered Road' },
        ],
        st.condition,
        (v) => {
          const k = v as SuperDuperStreetParams['condition'];
          st.condition = k; st.wetness = conds[k].wet; st.roughness = conds[k].rough; st.tint = conds[k].tint;
          this.renderStreetTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addSlider('Rain Wetness / Puddle Gloss', 0, 1.0, 0.05, st.wetness, (v) => `${Math.round(v * 100)}%`, (v) => { st.wetness = v; this.renderStreetTexture(activeInst); });
      addSlider('Asphalt Grain / Normal Depth', 0, 2.5, 0.05, st.bumpDepth, (v) => v.toFixed(2), (v) => { st.bumpDepth = v; this.renderStreetTexture(activeInst); });
      addSlider('Surface Roughness', 0.10, 1.0, 0.02, st.roughness, (v) => v.toFixed(2), (v) => { st.roughness = v; this.renderStreetTexture(activeInst); });
      addSlider('Road UV Scale', 0.25, 40, 0.25, st.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { st.uvScale = v; this.renderStreetTexture(activeInst); });
      addColor('Asphalt Tint', st.tint, (hex) => { st.tint = hex; this.renderStreetTexture(activeInst); });
    } else if (activeInst.kind === 'pro_plastic' && activeInst.plastic) {
      const pl = activeInst.plastic;
      const presets: Record<SuperDuperPlasticParams['finish'], { r: number; cc: number; ccr: number; f0: number; env: number; gr: number }> = {
        glossy_abs:       { r: 0.14, cc: 0.92, ccr: 0.06, f0: 1.15, env: 1.65, gr: 0.0 },
        polycarbonate:    { r: 0.08, cc: 1.0,  ccr: 0.03, f0: 1.30, env: 1.90, gr: 0.0 },
        soft_touch_matte: { r: 0.58, cc: 0.12, ccr: 0.32, f0: 0.55, env: 0.90, gr: 0.45 },
        frosted_acrylic:  { r: 0.24, cc: 0.80, ccr: 0.08, f0: 1.10, env: 1.50, gr: 0.20 },
      };
      addSelect(
        'Plastic Finish Preset',
        [
          { id: 'glossy_abs', label: 'Glossy Molded ABS (Chairs / Fixtures)' },
          { id: 'polycarbonate', label: 'High-Shine Polycarbonate' },
          { id: 'soft_touch_matte', label: 'Soft-Touch Matte Polymer' },
          { id: 'frosted_acrylic', label: 'Translucent Frosted Acrylic' },
        ],
        pl.finish,
        (v) => {
          const k = v as SuperDuperPlasticParams['finish'];
          pl.finish = k;
          const pr = presets[k];
          pl.roughness = pr.r; pl.clearcoat = pr.cc; pl.clearcoatRough = pr.ccr; pl.specularF0 = pr.f0; pl.envRefl = pr.env; pl.microGrain = pr.gr;
          this.applyPlasticParams(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addColor('Plastic Color', pl.color, (hex) => { pl.color = hex; this.applyPlasticParams(activeInst); });
      addSlider('Clearcoat Gloss', 0, 1.0, 0.02, pl.clearcoat, (v) => `${Math.round(v * 100)}%`, (v) => { pl.clearcoat = v; this.applyPlasticParams(activeInst); });
      addSlider('Clearcoat Sharpness', 0.02, 0.40, 0.01, pl.clearcoatRough, (v) => v.toFixed(2), (v) => { pl.clearcoatRough = v; this.applyPlasticParams(activeInst); });
      addSlider('Base Roughness', 0.04, 0.85, 0.02, pl.roughness, (v) => v.toFixed(2), (v) => { pl.roughness = v; this.applyPlasticParams(activeInst); });
      addSlider('Specular F0', 0.3, 1.5, 0.05, pl.specularF0, (v) => v.toFixed(2), (v) => { pl.specularF0 = v; this.applyPlasticParams(activeInst); });
      addSlider('Env Reflection', 0.5, 2.4, 0.05, pl.envRefl, (v) => `${v.toFixed(2)}×`, (v) => { pl.envRefl = v; this.applyPlasticParams(activeInst); });
      addSlider('Molded Micro-Grain', 0, 1.0, 0.05, pl.microGrain, (v) => `${Math.round(v * 100)}%`, (v) => { pl.microGrain = v; this.applyPlasticParams(activeInst); });
    } else if (activeInst.kind === 'pro_lacquer' && activeInst.lacquer) {
      const lq = activeInst.lacquer;
      const presets: Record<SuperDuperLacquerParams['finish'], { col: string; r: number; cc: number; ccr: number; flk: number; env: number; ior: number }> = {
        piano_black:    { col: '#0f131a', r: 0.04, cc: 1.0,  ccr: 0.015, flk: 0.12, env: 2.35, ior: 1.65 },
        studio_crimson: { col: '#dc2626', r: 0.05, cc: 1.0,  ccr: 0.02,  flk: 0.25, env: 2.25, ior: 1.68 },
        pearl_white:    { col: '#f8fafc', r: 0.06, cc: 1.0,  ccr: 0.025, flk: 0.18, env: 2.05, ior: 1.60 },
        satin_auto:     { col: '#334155', r: 0.22, cc: 0.85, ccr: 0.14,  flk: 0.35, env: 1.75, ior: 1.55 },
        metallic_flake: { col: '#f97316', r: 0.08, cc: 1.0,  ccr: 0.02,  flk: 0.72, env: 2.50, ior: 1.75 },
      };
      addSelect(
        'Lacquer Coat Preset',
        [
          { id: 'piano_black', label: 'Piano Black Mirror Lacquer' },
          { id: 'studio_crimson', label: 'High-Gloss Automotive Red' },
          { id: 'pearl_white', label: 'Pearl White Cabinetry Lacquer' },
          { id: 'satin_auto', label: 'Satin Automotive Coat' },
          { id: 'metallic_flake', label: 'Metallic Flake Showroom Lacquer' },
        ],
        lq.finish,
        (v) => {
          const k = v as SuperDuperLacquerParams['finish'];
          lq.finish = k;
          const pr = presets[k];
          lq.color = pr.col; lq.roughness = pr.r; lq.clearcoat = pr.cc; lq.clearcoatRough = pr.ccr; lq.metallicFlake = pr.flk; lq.envRefl = pr.env; lq.ior = pr.ior;
          this.applyLacquerParams(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addColor('Lacquer Base Color', lq.color, (hex) => { lq.color = hex; this.applyLacquerParams(activeInst); });
      addSlider('Clearcoat Depth', 0.4, 1.0, 0.02, lq.clearcoat, (v) => `${Math.round(v * 100)}%`, (v) => { lq.clearcoat = v; this.applyLacquerParams(activeInst); });
      addSlider('Clearcoat Sharpness', 0.01, 0.25, 0.01, lq.clearcoatRough, (v) => v.toFixed(2), (v) => { lq.clearcoatRough = v; this.applyLacquerParams(activeInst); });
      addSlider('Metallic Flake', 0, 0.95, 0.05, lq.metallicFlake, (v) => `${Math.round(v * 100)}%`, (v) => { lq.metallicFlake = v; this.applyLacquerParams(activeInst); });
      addSlider('Base Roughness', 0.02, 0.45, 0.01, lq.roughness, (v) => v.toFixed(2), (v) => { lq.roughness = v; this.applyLacquerParams(activeInst); });
      addSlider('Env Reflection Boost', 0.8, 2.8, 0.05, lq.envRefl, (v) => `${v.toFixed(2)}×`, (v) => { lq.envRefl = v; this.applyLacquerParams(activeInst); });
      addSlider('Clearcoat IOR', 1.4, 2.0, 0.02, lq.ior, (v) => v.toFixed(2), (v) => { lq.ior = v; this.applyLacquerParams(activeInst); });
    } else if (activeInst.kind === 'pro_glass' && activeInst.glass) {
      const g = activeInst.glass;
      addSlider('Canary Wharf Reflection', 0, 1.8, 0.05, g.fakeReflection, (v) => `${Math.round(v * 100)}%`, (v) => { g.fakeReflection = v; this.applyGlassParams(activeInst); });
      addSlider('Reflection UV Scale', 0.25, 6.0, 0.1, g.reflectionUvScale ?? 1.0, (v) => `${v.toFixed(2)}×`, (v) => { g.reflectionUvScale = v; this.applyGlassParams(activeInst); });
      addSlider('Reflection Rotation', 0, 360, 5, g.reflectionRotate ?? 0, (v) => `${Math.round(v)}°`, (v) => { g.reflectionRotate = v; this.applyGlassParams(activeInst); });
      addSlider('Glass Surface Wave (Bow)', 0, 1.0, 0.05, g.fakeRefraction, (v) => `${Math.round(v * 100)}%`, (v) => { g.fakeRefraction = v; this.applyGlassParams(activeInst); });
      addSlider('Fresnel Power', 1.0, 5.0, 0.1, g.fresnelPower, (v) => v.toFixed(1), (v) => { g.fresnelPower = v; this.applyGlassParams(activeInst); });
      addSlider('Base Opacity', 0.04, 0.65, 0.02, g.baseOpacity, (v) => `${Math.round(v * 100)}%`, (v) => { g.baseOpacity = v; this.applyGlassParams(activeInst); });
      addSlider('Refractive Index (IOR)', 1.1, 2.2, 0.02, g.ior, (v) => v.toFixed(2), (v) => { g.ior = v; this.applyGlassParams(activeInst); });
      addSlider('Glass Roughness', 0.01, 0.42, 0.01, g.roughness, (v) => v.toFixed(2), (v) => { g.roughness = v; this.applyGlassParams(activeInst); });
      addColor('Architectural Tint', g.tint, (hex) => { g.tint = hex; this.applyGlassParams(activeInst); });
    }

    return true;
  }
}
