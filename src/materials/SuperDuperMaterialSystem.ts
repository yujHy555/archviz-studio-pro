import {
  Scene,
  AbstractMesh,
  PBRMaterial,
  DynamicTexture,
  Texture,
  HDRCubeTexture,
  Color3,
} from '@babylonjs/core';
import { createUE5ArchitecturalGlassMaterial, UE5ThinGlassPlugin } from './UE5ThinGlassPlugin';

export type SuperDuperMaterialKind = 'mown_grass' | 'arch_concrete' | 'pro_wood' | 'pro_glass';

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
  glassPlugin?: UE5ThinGlassPlugin;
  grass?: SuperDuperGrassParams;
  concrete?: SuperDuperConcreteParams;
  wood?: SuperDuperWoodParams;
  glass?: SuperDuperGlassParams;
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
      const p = inst.grass || inst.concrete || inst.wood || inst.glass;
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
      } else if (kind === 'arch_concrete' && inst.concrete) {
        Object.assign(inst.concrete, entry.params);
        void this.renderConcreteTexture(inst);
      } else if (kind === 'pro_wood' && inst.wood) {
        Object.assign(inst.wood, entry.params);
        void this.renderWoodTexture(inst);
      } else if (kind === 'pro_glass' && inst.glass) {
        Object.assign(inst.glass, entry.params);
        this.applyGlassParams(inst);
      }
    }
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

    const pbrImg = await this.preloadPbrImage('/assets/textures/arch_concrete/diffuse.jpg');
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
        : activeInst.kind === 'pro_wood'
        ? '🪵 PRO WOOD'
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
    } else if (activeInst.kind === 'arch_concrete' && activeInst.concrete) {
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
        : activeInst.kind === 'pro_wood'
        ? '🪵 SUPER DUPER PRO WOOD'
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
    } else if (activeInst.kind === 'arch_concrete' && activeInst.concrete) {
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
