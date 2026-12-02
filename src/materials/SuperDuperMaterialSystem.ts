import {
  Scene,
  AbstractMesh,
  PBRMaterial,
  DynamicTexture,
  Texture,
  HDRCubeTexture,
  MirrorTexture,
  Plane,
  Color3,
} from '@babylonjs/core';
import { createUE5ArchitecturalGlassMaterial, UE5ThinGlassPlugin } from './UE5ThinGlassPlugin';

export type SuperDuperMaterialKind = 'mown_grass' | 'arch_concrete' | 'arch_concrete_2' | 'pro_wood' | 'pro_glass' | 'pro_metal' | 'pro_water' | 'pro_soil' | 'pro_sleeper';

export interface SuperDuperSleeperParams {
  variation: 'weathered_oak' | 'dark_creosote' | 'silvered_driftwood' | 'warm_jarrah';
  grainDepth: number;       // 0..1 (deep longitudinal wood fibers)
  crackWeathering: number;  // 0..1 (drying checks, splits & aged edge patina)
  bumpDepth: number;        // 0..2.2
  uvScale: number;          // 0.25..40
  roughness: number;        // 0.45..0.98
  tint: string;             // hex
}

export interface SuperDuperSoilParams {
  variation: 'rich_dark_loam' | 'damp_peat' | 'bark_mulch' | 'highveld_clay';
  moisture: number;         // 0..1 (darkens soil & lowers roughness for realistic dampness!)
  clodDetail: number;       // 0..1 (organic granules, pebbles & mulch fibers)
  bumpDepth: number;        // 0..2.0
  uvScale: number;          // 0.25..40
  roughness: number;        // 0.35..0.98
  tint: string;             // hex
}

export interface SuperDuperMetalParams {
  finish: 'brushed_steel' | 'anodized_black' | 'champagne_brass' | 'arch_bronze' | 'mirror_chrome';
  pattern: 'fine_brushed' | 'arch_panels' | 'ribbed_cladding' | 'smooth_satin';
  metallic: number;         // 0.50..1.00
  roughness: number;        // 0.04..0.75
  brushStrength: number;    // 0.0..1.0
  clearcoat: number;        // 0.0..1.0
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
  uvScale: number;         // 0.25..40
  roughness: number;       // 0.18..0.98
  tint: string;            // hex
}

export interface SuperDuperGlassParams {
  fakeReflection: number;  // 0..1.8
  fakeRefraction: number;  // 0..1.0 (thermal bow + refraction distortion)
  fresnelPower: number;    // 1.0..5.0
  baseOpacity: number;     // 0.05..0.65
  ior: number;             // 1.1..2.2
  roughness: number;       // 0.01..0.42
  tint: string;            // hex
}

interface SuperDuperInstance {
  kind: SuperDuperMaterialKind;
  material: PBRMaterial;
  dynTex?: DynamicTexture;
  normTex?: DynamicTexture;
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

  public getMeshSuperDuperKind(mesh: AbstractMesh | null): SuperDuperMaterialKind | null {
    if (!mesh) return null;
    return this.instances.get(mesh)?.kind ?? null;
  }

  public applyToMesh(mesh: AbstractMesh, kind: SuperDuperMaterialKind, openPie = true): void {
    let inst = this.instances.get(mesh);
    if (!inst || inst.kind !== kind) {
      if (kind === 'mown_grass') {
        const dynTex = new DynamicTexture(`SD_MownGrass_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_MownGrassMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.metallic = 0.0;
        mat.roughness = 0.88;
        mat.environmentIntensity = 0.85;
        mat.directIntensity = 1.05;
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
            uvScale: 6.0,
            roughness: 0.88,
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
        const dynTex = new DynamicTexture(`SD_SoilDiff_${mesh.name}_${Date.now()}`, { width: 1024, height: 1024 }, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const normTex = new DynamicTexture(`SD_SoilNorm_${mesh.name}_${Date.now()}`, { width: 512, height: 512 }, this.scene, true);
        normTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_ProSoilMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.bumpTexture = normTex;
        mat.metallic = 0.0;
        mat.roughness = 0.82;
        mat.environmentIntensity = 0.75;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          normTex,
          soil: {
            variation: 'rich_dark_loam',
            moisture: 0.45,
            clodDetail: 0.72,
            bumpDepth: 1.15,
            uvScale: 4.0,
            roughness: 0.82,
            tint: '#2e2117',
          },
        };
        this.instances.set(mesh, inst);
        this.renderSoilTexture(inst);
      } else if (kind === 'pro_sleeper') {
        const dynTex = new DynamicTexture(`SD_Sleeper_${Date.now()}`, 1024, this.scene, true);
        dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
        dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
        dynTex.anisotropicFilteringLevel = 8;
        const normTex = new DynamicTexture(`SD_SleeperNorm_${Date.now()}`, 512, this.scene, true);
        normTex.wrapU = Texture.WRAP_ADDRESSMODE;
        normTex.wrapV = Texture.WRAP_ADDRESSMODE;
        normTex.anisotropicFilteringLevel = 8;
        const mat = new PBRMaterial(`SD_SleeperMat_${Date.now()}`, this.scene);
        mat.albedoTexture = dynTex;
        mat.bumpTexture = normTex;
        mat.roughness = 0.86;
        mat.metallic = 0.0;
        mat.environmentIntensity = 0.78;
        mat.backFaceCulling = false;
        mesh.material = mat;
        inst = {
          kind,
          material: mat,
          dynTex,
          normTex,
          sleeper: {
            variation: 'weathered_oak',
            grainDepth: 0.78,
            crackWeathering: 0.72,
            bumpDepth: 1.35,
            uvScale: 1.0,
            roughness: 0.86,
            tint: '#6e5945',
          },
        };
        this.instances.set(mesh, inst);
        this.renderSleeperTexture(inst);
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
    if (inst) this.instanceByMeshName.set(mesh.name, inst);
    if (openPie) this.openDraggablePie(mesh, inst);
  }

  public exportOverrides(): Record<string, { kind: string; params: Record<string, unknown> }> {
    const out: Record<string, { kind: string; params: Record<string, unknown> }> = {};
    for (const [meshName, inst] of this.instanceByMeshName.entries()) {
      const p = inst.grass || inst.concrete || inst.wood || inst.glass || inst.metal || inst.water || inst.soil || inst.sleeper;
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

    inst.material.metallic = p.metallic;
    inst.material.roughness = p.roughness;
    inst.material.clearCoat.isEnabled = p.clearcoat > 0.02;
    inst.material.clearCoat.intensity = p.clearcoat;
    inst.material.clearCoat.roughness = Math.max(0.04, p.roughness * 0.45);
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
   * Generates a photorealistic 1024x1024 rich dark organic soil diffuse + 512x512 clod/pebble normal map!
   */
  private renderSoilTexture(inst: SuperDuperInstance): void {
    if (!inst.dynTex || !inst.normTex || !inst.soil) return;
    const p = inst.soil;
    const S = 1024;
    const dctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;

    const base = Color3.FromHexString(p.tint);
    const moistDark = 1.0 - p.moisture * 0.42;
    const br = Math.round(base.r * 255 * moistDark);
    const bg = Math.round(base.g * 255 * moistDark);
    const bb = Math.round(base.b * 255 * moistDark);
    dctx.fillStyle = `rgb(${br},${bg},${bb})`;
    dctx.fillRect(0, 0, S, S);

    // 1. Macro organic moisture & humus tonal patches (zero tiling feel!)
    const hash = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    for (let i = 0; i < 65; i++) {
      const cx = hash(i * 3.1) * S;
      const cy = hash(i * 5.7) * S;
      const rad = 55 + hash(i * 7.3) * 140;
      const dark = i % 2 === 0;
      const g = dctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
      const a = 0.14 + p.moisture * 0.16;
      g.addColorStop(0, dark ? `rgba(10, 7, 4, ${a})` : `rgba(${Math.min(255, br + 28)}, ${Math.min(255, bg + 22)}, ${Math.min(255, bb + 15)}, ${a * 0.85})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = g;
      dctx.fillRect(0, 0, S, S);
    }

    // 2. Dense organic soil clods, humus crumbs & fine mineral grains
    const clodCount = Math.round(1200 + p.clodDetail * 2600);
    for (let i = 0; i < clodCount; i++) {
      const x = hash(i * 11.3 + 1) * S;
      const y = hash(i * 17.9 + 2) * S;
      const r = 1.5 + Math.pow(hash(i * 23.1 + 3), 2.2) * (5 + p.clodDetail * 9);
      const v = (hash(i * 29.7) - 0.45) * 44;
      const cr = Math.max(0, Math.min(255, Math.round(br + v)));
      const cg = Math.max(0, Math.min(255, Math.round(bg + v * 0.85)));
      const cb = Math.max(0, Math.min(255, Math.round(bb + v * 0.7)));
      dctx.fillStyle = `rgba(${cr},${cg},${cb},0.82)`;
      dctx.beginPath();
      dctx.ellipse(x, y, r, r * (0.65 + hash(i * 31.3) * 0.5), hash(i * 37.1) * Math.PI, 0, Math.PI * 2);
      dctx.fill();
    }

    // 3. Subtle mineral grit / tiny pebbles & organic mulch twigs/fibers
    const pebbleCount = Math.round(90 + p.clodDetail * 260);
    for (let i = 0; i < pebbleCount; i++) {
      const x = hash(i * 41.7 + 19) * S;
      const y = hash(i * 53.3 + 23) * S;
      if (p.variation === 'bark_mulch' && i % 2 === 0) {
        dctx.save();
        dctx.translate(x, y);
        dctx.rotate(hash(i * 61.1) * Math.PI);
        dctx.fillStyle = i % 4 === 0 ? 'rgba(84, 54, 34, 0.88)' : 'rgba(48, 30, 18, 0.88)';
        dctx.fillRect(-10, -2.5, 20, 5);
        dctx.restore();
      } else {
        const pr = 1.2 + hash(i * 67.7) * 3.2;
        const tone = 82 + Math.round(hash(i * 71.3) * 58);
        dctx.fillStyle = `rgba(${tone},${tone - 6},${tone - 14},0.52)`;
        dctx.beginPath();
        dctx.arc(x, y, pr, 0, Math.PI * 2);
        dctx.fill();
      }
    }

    // 4. Matching 512x512 organic clod/granule heightfield → Sobel Normal Map
    const N = 512;
    const nctx = inst.normTex.getContext() as unknown as CanvasRenderingContext2D;
    const img = nctx.createImageData(N, N);
    const hBuf = new Float32Array(N * N);
    const hash2 = (ix: number, iy: number, per: number, sd: number) => {
      const wx = ((ix % per) + per) % per;
      const wy = ((iy % per) + per) % per;
      const q = Math.sin(wx * 127.1 + wy * 311.7 + sd * 59.3) * 43758.5453;
      return q - Math.floor(q);
    };
    const vN = (u: number, v: number, per: number, sd: number) => {
      const x = u * per, y = v * per;
      const ix = Math.floor(x), iy = Math.floor(y);
      const fx = x - ix, fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      const a = hash2(ix, iy, per, sd), b = hash2(ix + 1, iy, per, sd);
      const c = hash2(ix, iy + 1, per, sd), d = hash2(ix + 1, iy + 1, per, sd);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    for (let y = 0; y < N; y++) {
      const v = y / N;
      for (let x = 0; x < N; x++) {
        const u = x / N;
        hBuf[y * N + x] =
          vN(u, v, 8, 1) * 0.45 +
          vN(u, v, 24, 2) * 0.35 +
          vN(u, v, 64, 3) * (0.20 + p.clodDetail * 0.25);
      }
    }
    const slope = 2.8 + p.clodDetail * 3.4;
    for (let y = 0; y < N; y++) {
      const ym = (y - 1 + N) % N, yp = (y + 1) % N;
      for (let x = 0; x < N; x++) {
        const xm = (x - 1 + N) % N, xp = (x + 1) % N;
        const dx = (hBuf[y * N + xp] - hBuf[y * N + xm]) * slope;
        const dy = (hBuf[yp * N + x] - hBuf[ym * N + x]) * slope;
        const len = Math.hypot(-dx, -dy, 1.0);
        const idx = (y * N + x) * 4;
        img.data[idx] = Math.max(0, Math.min(255, Math.round(((-dx / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(((-dy / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(((1.0 / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 3] = 255;
      }
    }
    nctx.putImageData(img, 0, 0);

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    inst.normTex.uScale = p.uvScale;
    inst.normTex.vScale = p.uvScale;
    inst.normTex.level = p.bumpDepth;
    inst.normTex.update(true);

    // Wet soil gets lower roughness + subtle specular damp sheen
    inst.material.roughness = Math.max(0.28, p.roughness - p.moisture * 0.32);
    inst.material.clearCoat.isEnabled = p.moisture > 0.45;
    inst.material.clearCoat.intensity = Math.max(0, (p.moisture - 0.45) * 0.55);
    inst.material.clearCoat.roughness = 0.28;
  }

  /**
   * Generates a photorealistic 1024x1024 weathered heavy timber Railway Sleeper diffuse + 512x512 deep grain & split normal map!
   */
  private renderSleeperTexture(inst: SuperDuperInstance): void {
    if (!inst.dynTex || !inst.normTex || !inst.sleeper) return;
    const p = inst.sleeper;
    const S = 1024;
    const dctx = inst.dynTex.getContext() as unknown as CanvasRenderingContext2D;

    const base = Color3.FromHexString(p.tint);
    const br = Math.round(base.r * 255);
    const bg = Math.round(base.g * 255);
    const bb = Math.round(base.b * 255);
    dctx.fillStyle = `rgb(${br},${bg},${bb})`;
    dctx.fillRect(0, 0, S, S);

    const hash = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };

    // 1. Heavy weathered timber longitudinal streaks & sun-bleached tonal variation
    const streakCount = Math.round(160 + p.grainDepth * 220);
    for (let i = 0; i < streakCount; i++) {
      const y = hash(i * 5.1) * S;
      const h = 2 + hash(i * 7.3) * 14;
      const v = (hash(i * 11.7) - 0.48) * (42 + p.grainDepth * 44);
      const r = Math.max(0, Math.min(255, Math.round(br + v)));
      const g = Math.max(0, Math.min(255, Math.round(bg + v * 0.92)));
      const b = Math.max(0, Math.min(255, Math.round(bb + v * 0.82)));
      dctx.fillStyle = `rgba(${r},${g},${b},0.46)`;
      dctx.fillRect(0, y, S, h);
    }

    // 2. Wavy organic wood grain fibers + subtle weathered knots
    dctx.lineWidth = 1.6;
    for (let i = 0; i < 140; i++) {
      const y0 = (i / 140) * S;
      const dark = i % 2 === 0;
      const alpha = (0.14 + p.grainDepth * 0.24) * (0.5 + hash(i * 13.3) * 0.5);
      dctx.strokeStyle = dark ? `rgba(18,12,8,${alpha})` : `rgba(215,198,175,${alpha * 0.55})`;
      dctx.beginPath();
      const freq = 0.008 + hash(i * 17.1) * 0.01;
      const amp = 3 + hash(i * 19.7) * 10;
      const ph = hash(i * 23.3) * Math.PI * 2;
      for (let x = 0; x <= S; x += 32) {
        const yy = y0 + Math.sin(x * freq + ph) * amp;
        if (x === 0) dctx.moveTo(x, yy);
        else dctx.lineTo(x, yy);
      }
      dctx.stroke();
    }

    // 3. Deep aged drying splits / cracks & creosote patina
    const crackCount = Math.round(8 + p.crackWeathering * 26);
    for (let i = 0; i < crackCount; i++) {
      const x0 = hash(i * 29.1) * S;
      const y0 = hash(i * 31.7) * S;
      const len = 90 + hash(i * 37.3) * 420;
      const w = 1.5 + hash(i * 41.9) * (3.5 + p.crackWeathering * 4.0);
      dctx.strokeStyle = `rgba(12, 8, 5, ${0.58 + p.crackWeathering * 0.34})`;
      dctx.lineWidth = w;
      dctx.beginPath();
      let cx = x0;
      let cy = y0;
      dctx.moveTo(cx, cy);
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        cx += len / steps;
        cy += (hash(i * 53 + s * 7) - 0.5) * 6;
        dctx.lineTo(cx, cy);
      }
      dctx.stroke();
      // Subtle sun-bleached highlight lip along crack
      dctx.strokeStyle = `rgba(210, 195, 172, ${0.14 * p.crackWeathering})`;
      dctx.lineWidth = 1.2;
      dctx.beginPath();
      dctx.moveTo(x0, y0 - w * 0.65);
      dctx.lineTo(cx, cy - w * 0.65);
      dctx.stroke();
    }

    // 4. Aged weathered edge darkening (authentic rough-hewn sleeper feel!)
    const topGrad = dctx.createLinearGradient(0, 0, 0, 88);
    topGrad.addColorStop(0, `rgba(16,11,7,${0.32 * p.crackWeathering})`);
    topGrad.addColorStop(1, 'rgba(0,0,0,0)');
    dctx.fillStyle = topGrad;
    dctx.fillRect(0, 0, S, 88);
    const botGrad = dctx.createLinearGradient(0, S - 88, 0, S);
    botGrad.addColorStop(0, 'rgba(0,0,0,0)');
    botGrad.addColorStop(1, `rgba(16,11,7,${0.35 * p.crackWeathering})`);
    dctx.fillStyle = botGrad;
    dctx.fillRect(0, S - 88, S, 88);

    // 5. Matching 512x512 anisotropic wood-fiber + deep split Sobel Normal Map!
    const N = 512;
    const nctx = inst.normTex.getContext() as unknown as CanvasRenderingContext2D;
    const img = nctx.createImageData(N, N);
    const hBuf = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      const v = y / N;
      for (let x = 0; x < N; x++) {
        const u = x / N;
        const grain =
          Math.sin(v * Math.PI * 52 + Math.sin(u * Math.PI * 4) * 2.4) * 0.42 +
          Math.sin(v * Math.PI * 138 + Math.cos(u * Math.PI * 6) * 1.8) * 0.28 +
          (hash(Math.floor(u * 24) * 37 + Math.floor(v * 180) * 17) - 0.5) * 0.30;
        const crackBand = Math.pow(Math.abs(Math.sin(v * Math.PI * 9 + Math.sin(u * Math.PI * 2) * 0.6)), 24);
        hBuf[y * N + x] = grain * (0.45 + p.grainDepth * 0.55) - crackBand * (0.45 + p.crackWeathering * 0.75);
      }
    }
    const slope = 2.6 + p.grainDepth * 2.4;
    for (let y = 0; y < N; y++) {
      const ym = (y - 1 + N) % N, yp = (y + 1) % N;
      for (let x = 0; x < N; x++) {
        const xm = (x - 1 + N) % N, xp = (x + 1) % N;
        const dx = (hBuf[y * N + xp] - hBuf[y * N + xm]) * slope * 0.35;
        const dy = (hBuf[yp * N + x] - hBuf[ym * N + x]) * slope;
        const len = Math.hypot(-dx, -dy, 1.0);
        const idx = (y * N + x) * 4;
        img.data[idx] = Math.max(0, Math.min(255, Math.round(((-dx / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(((-dy / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(((1.0 / len) * 0.5 + 0.5) * 255)));
        img.data[idx + 3] = 255;
      }
    }
    nctx.putImageData(img, 0, 0);

    inst.dynTex.uScale = p.uvScale;
    inst.dynTex.vScale = p.uvScale;
    inst.dynTex.update(true);
    inst.normTex.uScale = p.uvScale;
    inst.normTex.vScale = p.uvScale;
    inst.normTex.level = p.bumpDepth;
    inst.normTex.update(true);
    inst.material.roughness = p.roughness;
    inst.material.metallic = 0.0;
  }

  /**
   * Public helper for procedural systems (e.g. Super Duper Flower Bed Producer) to generate
   * a standalone Railway Sleeper PBR material matching the exact Super Duper Sleeper presets!
   */
  public createStandaloneSleeperMaterial(
    variation: SuperDuperSleeperParams['variation'],
    uvScale = 1.0
  ): { mat: PBRMaterial; dynTex: DynamicTexture; normTex: DynamicTexture } {
    const tintMap: Record<SuperDuperSleeperParams['variation'], string> = {
      weathered_oak: '#6e5945',
      dark_creosote: '#3a2d24',
      silvered_driftwood: '#7b756d',
      warm_jarrah: '#5d3826',
    };
    const dynTex = new DynamicTexture(`SD_FB_Sleeper_${Date.now()}`, 1024, this.scene, true);
    dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
    dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
    dynTex.anisotropicFilteringLevel = 8;
    const normTex = new DynamicTexture(`SD_FB_SleeperN_${Date.now()}`, 512, this.scene, true);
    normTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normTex.wrapV = Texture.WRAP_ADDRESSMODE;
    normTex.anisotropicFilteringLevel = 8;
    const mat = new PBRMaterial(`SD_FB_SleeperMat_${Date.now()}`, this.scene);
    mat.albedoTexture = dynTex;
    mat.bumpTexture = normTex;
    mat.roughness = 0.86;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.78;
    mat.backFaceCulling = false;
    const tempInst: SuperDuperInstance = {
      kind: 'pro_sleeper',
      material: mat,
      dynTex,
      normTex,
      sleeper: {
        variation,
        grainDepth: 0.82,
        crackWeathering: 0.76,
        bumpDepth: 1.4,
        uvScale,
        roughness: 0.86,
        tint: tintMap[variation] || '#6e5945',
      },
    };
    this.renderSleeperTexture(tempInst);
    return { mat, dynTex, normTex };
  }

  /**
   * Public helper for procedural systems (e.g. Super Duper Flower Bed Producer) to generate
   * a standalone Rich Dark Soil PBR material matching the exact Super Duper Soil presets!
   */
  public createStandaloneSoilMaterial(
    variation: SuperDuperSoilParams['variation'],
    uvScale = 1.0
  ): { mat: PBRMaterial; dynTex: DynamicTexture; normTex: DynamicTexture } {
    const tintMap: Record<SuperDuperSoilParams['variation'], string> = {
      rich_dark_loam: '#2a1d14',
      damp_peat: '#1c140e',
      bark_mulch: '#3b2618',
      highveld_clay: '#4a2b1c',
    };
    const dynTex = new DynamicTexture(`SD_FB_Soil_${Date.now()}`, 1024, this.scene, true);
    dynTex.wrapU = Texture.WRAP_ADDRESSMODE;
    dynTex.wrapV = Texture.WRAP_ADDRESSMODE;
    dynTex.anisotropicFilteringLevel = 8;
    const normTex = new DynamicTexture(`SD_FB_SoilN_${Date.now()}`, 512, this.scene, true);
    normTex.wrapU = Texture.WRAP_ADDRESSMODE;
    normTex.wrapV = Texture.WRAP_ADDRESSMODE;
    normTex.anisotropicFilteringLevel = 8;
    const mat = new PBRMaterial(`SD_FB_SoilMat_${Date.now()}`, this.scene);
    mat.albedoTexture = dynTex;
    mat.bumpTexture = normTex;
    mat.roughness = 0.84;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.75;
    mat.backFaceCulling = false;
    const tempInst: SuperDuperInstance = {
      kind: 'pro_soil',
      material: mat,
      dynTex,
      normTex,
      soil: {
        variation,
        moisture: variation === 'damp_peat' ? 0.65 : 0.45,
        clodDetail: 0.78,
        bumpDepth: 1.25,
        uvScale,
        roughness: 0.84,
        tint: tintMap[variation] || '#2a1d14',
      },
    };
    this.renderSoilTexture(tempInst);
    return { mat, dynTex, normTex };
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
    inst.material.roughness = p.roughness;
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
    inst.material.roughness = p.roughness;
    inst.material.albedoColor = Color3.FromHexString(p.tint);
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

  private applyGlassParams(inst: SuperDuperInstance): void {
    if (!inst.glass || !inst.glassPlugin) return;
    const g = inst.glass;
    const hdr = this.getCanaryWharfFakeReflHdri();
    inst.material.reflectionTexture = hdr;
    hdr.level = Math.max(0.05, g.fakeReflection * 1.45);
    inst.material.environmentIntensity = Math.max(0.15, g.fakeReflection * 1.65);
    inst.material.clearCoat.isEnabled = g.fakeReflection > 0.05;
    inst.material.clearCoat.intensity = Math.min(1.0, g.fakeReflection * 0.85);
    inst.glassPlugin.fakeReflectionStrength = g.fakeReflection;
    inst.glassPlugin.fresnelPower = g.fresnelPower;
    inst.glassPlugin.baseOpacity = g.baseOpacity;
    inst.glassPlugin.edgeOpacity = Math.min(0.95, g.baseOpacity + 0.58);
    const tc = Color3.FromHexString(g.tint);
    inst.glassPlugin.edgeTint = tc.scale(0.45);
    inst.material.indexOfRefraction = g.ior;
    inst.material.roughness = g.roughness;
    inst.material.alpha = g.baseOpacity;
    if (inst.material.bumpTexture) {
      inst.material.bumpTexture.level = g.fakeRefraction * 0.065;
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
    const activeInst = inst || this.instances.get(mesh);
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
      const vars: Array<{ id: SuperDuperSoilParams['variation']; label: string; tint: string }> = [
        { id: 'rich_dark_loam', label: 'RICH DARK LOAM', tint: '#2e2117' },
        { id: 'damp_peat', label: 'DAMP PEAT', tint: '#1e1610' },
        { id: 'bark_mulch', label: 'BARK MULCH', tint: '#3b2618' },
        { id: 'highveld_clay', label: 'HIGHVELD CLAY', tint: '#4a2b1c' },
      ];
      const curV = vars.find((v) => v.id === s.variation) || vars[0];
      pods.push(
        {
          kind: 'cycle',
          label: 'Soil Type',
          value: curV.label,
          onClick: () => {
            const nxt = vars[(vars.indexOf(curV) + 1) % vars.length];
            s.variation = nxt.id; s.tint = nxt.tint;
            this.renderSoilTexture(activeInst);
            this.openDraggablePie(mesh, activeInst);
          },
        },
        { kind: 'range', label: 'Moisture / Wet', min: 0, max: 1, step: 0.05, val: s.moisture, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { s.moisture = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'Clod & Pebbles', min: 0, max: 1, step: 0.05, val: s.clodDetail, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { s.clodDetail = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'Normal Depth', min: 0, max: 2.0, step: 0.05, val: s.bumpDepth, fmt: (v) => v.toFixed(2), onChange: (v) => { s.bumpDepth = v; this.renderSoilTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: s.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { s.uvScale = v; this.renderSoilTexture(activeInst); } },
        { kind: 'color', label: 'Soil Tint', val: s.tint, onChange: (hex) => { s.tint = hex; this.renderSoilTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_sleeper' && activeInst.sleeper) {
      const sl = activeInst.sleeper;
      const vars: Array<{ id: SuperDuperSleeperParams['variation']; label: string; tint: string }> = [
        { id: 'weathered_oak', label: 'WEATHERED OAK', tint: '#6e5945' },
        { id: 'dark_creosote', label: 'DARK CREOSOTE', tint: '#3a2d24' },
        { id: 'silvered_driftwood', label: 'SILVERED DRIFT', tint: '#7b756d' },
        { id: 'warm_jarrah', label: 'WARM JARRAH', tint: '#5d3826' },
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
        { kind: 'range', label: 'Grain Depth', min: 0, max: 1, step: 0.05, val: sl.grainDepth, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { sl.grainDepth = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'Splits & Cracks', min: 0, max: 1, step: 0.05, val: sl.crackWeathering, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { sl.crackWeathering = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'Normal Depth', min: 0, max: 2.2, step: 0.05, val: sl.bumpDepth, fmt: (v) => v.toFixed(2), onChange: (v) => { sl.bumpDepth = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'range', label: 'UV Scale', min: 0.25, max: 40, step: 0.25, val: sl.uvScale, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { sl.uvScale = v; this.renderSleeperTexture(activeInst); } },
        { kind: 'color', label: 'Timber Tint', val: sl.tint, onChange: (hex) => { sl.tint = hex; this.renderSleeperTexture(activeInst); } }
      );
    } else if (activeInst.kind === 'pro_glass' && activeInst.glass) {
      const g = activeInst.glass;
      pods.push(
        { kind: 'range', label: 'Fake Reflect', min: 0, max: 1.8, step: 0.05, val: g.fakeReflection, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.fakeReflection = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Fake Refract', min: 0, max: 1.0, step: 0.05, val: g.fakeRefraction, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.fakeRefraction = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Fresnel Power', min: 1.0, max: 5.0, step: 0.1, val: g.fresnelPower, fmt: (v) => v.toFixed(1), onChange: (v) => { g.fresnelPower = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'Base Opacity', min: 0.04, max: 0.65, step: 0.02, val: g.baseOpacity, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { g.baseOpacity = v; this.applyGlassParams(activeInst); } },
        { kind: 'range', label: 'IOR', min: 1.1, max: 2.2, step: 0.02, val: g.ior, fmt: (v) => v.toFixed(2), onChange: (v) => { g.ior = v; this.applyGlassParams(activeInst); } },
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
    const activeInst = this.instances.get(mesh) || this.instanceByMeshName.get(mesh.name);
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
      addSlider('UV Scale', 0.25, 40, 0.25, g.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { g.uvScale = v; void this.renderGrassTexture(activeInst); });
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
      const soilPresets: Record<SuperDuperSoilParams['variation'], string> = {
        rich_dark_loam: '#2e2117',
        damp_peat: '#1e1610',
        bark_mulch: '#3b2618',
        highveld_clay: '#4a2b1c',
      };
      addSelect(
        'Soil Variation',
        [
          { id: 'rich_dark_loam', label: 'Rich Dark Garden Loam' },
          { id: 'damp_peat', label: 'Damp Organic Peat' },
          { id: 'bark_mulch', label: 'Garden Bark & Humus Mulch' },
          { id: 'highveld_clay', label: 'Warm Highveld Clay Soil' },
        ],
        s.variation,
        (v) => {
          const k = v as SuperDuperSoilParams['variation'];
          s.variation = k; s.tint = soilPresets[k];
          this.renderSoilTexture(activeInst);
          this.renderInspectorControls(mesh, container);
        }
      );
      addSlider('Moisture / Wetness', 0, 1, 0.05, s.moisture, (v) => `${Math.round(v * 100)}%`, (v) => { s.moisture = v; this.renderSoilTexture(activeInst); });
      addSlider('Clod & Pebble Detail', 0, 1, 0.05, s.clodDetail, (v) => `${Math.round(v * 100)}%`, (v) => { s.clodDetail = v; this.renderSoilTexture(activeInst); });
      addSlider('Normal / Bump Depth', 0, 2.0, 0.05, s.bumpDepth, (v) => v.toFixed(2), (v) => { s.bumpDepth = v; this.renderSoilTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, s.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { s.uvScale = v; this.renderSoilTexture(activeInst); });
      addSlider('Roughness', 0.35, 0.98, 0.02, s.roughness, (v) => v.toFixed(2), (v) => { s.roughness = v; this.renderSoilTexture(activeInst); });
      addColor('Custom Soil Tint', s.tint, (hex) => { s.tint = hex; this.renderSoilTexture(activeInst); });
    } else if (activeInst.kind === 'pro_sleeper' && activeInst.sleeper) {
      const sl = activeInst.sleeper;
      const sleeperPresets: Record<SuperDuperSleeperParams['variation'], string> = {
        weathered_oak: '#6e5945',
        dark_creosote: '#3a2d24',
        silvered_driftwood: '#7b756d',
        warm_jarrah: '#5d3826',
      };
      addSelect(
        'Sleeper Timber',
        [
          { id: 'weathered_oak', label: 'Weathered Oak (PBR)' },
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
      addSlider('Timber Grain Depth', 0, 1, 0.05, sl.grainDepth, (v) => `${Math.round(v * 100)}%`, (v) => { sl.grainDepth = v; this.renderSleeperTexture(activeInst); });
      addSlider('Splits & Weathering', 0, 1, 0.05, sl.crackWeathering, (v) => `${Math.round(v * 100)}%`, (v) => { sl.crackWeathering = v; this.renderSleeperTexture(activeInst); });
      addSlider('Normal / Bump Depth', 0, 2.2, 0.05, sl.bumpDepth, (v) => v.toFixed(2), (v) => { sl.bumpDepth = v; this.renderSleeperTexture(activeInst); });
      addSlider('UV Scale', 0.25, 40, 0.25, sl.uvScale, (v) => `${v.toFixed(2)}×`, (v) => { sl.uvScale = v; this.renderSleeperTexture(activeInst); });
      addSlider('Roughness', 0.45, 0.98, 0.02, sl.roughness, (v) => v.toFixed(2), (v) => { sl.roughness = v; this.renderSleeperTexture(activeInst); });
      addColor('Timber Stain Tint', sl.tint, (hex) => { sl.tint = hex; this.renderSleeperTexture(activeInst); });
    } else if (activeInst.kind === 'pro_glass' && activeInst.glass) {
      const g = activeInst.glass;
      addSlider('HDRI Fake Reflection', 0, 1.8, 0.05, g.fakeReflection, (v) => `${Math.round(v * 100)}%`, (v) => { g.fakeReflection = v; this.applyGlassParams(activeInst); });
      addSlider('Fake Refraction Bow', 0, 1.0, 0.05, g.fakeRefraction, (v) => `${Math.round(v * 100)}%`, (v) => { g.fakeRefraction = v; this.applyGlassParams(activeInst); });
      addSlider('Fresnel Power', 1.0, 5.0, 0.1, g.fresnelPower, (v) => v.toFixed(1), (v) => { g.fresnelPower = v; this.applyGlassParams(activeInst); });
      addSlider('Base Opacity', 0.04, 0.65, 0.02, g.baseOpacity, (v) => `${Math.round(v * 100)}%`, (v) => { g.baseOpacity = v; this.applyGlassParams(activeInst); });
      addSlider('Refractive Index (IOR)', 1.1, 2.2, 0.02, g.ior, (v) => v.toFixed(2), (v) => { g.ior = v; this.applyGlassParams(activeInst); });
      addSlider('Glass Roughness', 0.01, 0.42, 0.01, g.roughness, (v) => v.toFixed(2), (v) => { g.roughness = v; this.applyGlassParams(activeInst); });
      addColor('Architectural Tint', g.tint, (hex) => { g.tint = hex; this.applyGlassParams(activeInst); });
    }

    return true;
  }
}
