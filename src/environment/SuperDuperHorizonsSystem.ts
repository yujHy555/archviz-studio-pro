import {
  Scene,
  ArcRotateCamera,
  Viewport,
  TransformNode,
  Mesh,
  MeshBuilder,
  LinesMesh,
  PBRMaterial,
  Material,
  ImageProcessingConfiguration,
  Texture,
  Color3,
  Vector3,
} from '@babylonjs/core';
import { HorizonBackdropSystem, HorizonBackdropPreset } from './HorizonBackdropSystem';

export interface HorizonBillboardCard {
  id: string;
  name: string;
  imageUrl: string;
  angleDeg: number;     // 0..360° position along its concentric ring
  elevationY: number;   // vertical up/down offset (stays locked on ring!)
  widthM: number;       // rectangular billboard width
  heightM: number;      // rectangular billboard height
  baseWidthM: number;   // base width for uniform scale slider
  baseHeightM: number;  // base height for uniform scale slider
  uniformScale: number; // 0.15..3.0x uniform multiplier
  lockAspect: boolean;  // uniform vs non-uniform scaling toggle
  opacity: number;      // 0.05..1.0
  mesh: Mesh;
  mat: PBRMaterial;
  tex: Texture;
}

export interface HorizonConcentricRing {
  id: string;
  name: string;
  radiusM: number;      // concentric radius moving inwards from Master 1150m ring
  rotationDeg: number;  // vertical axis rotation (Blender Z / Babylon Y) ONLY!
  colorHex: string;
  root: TransformNode;
  guideLine: LinesMesh;
  cards: HorizonBillboardCard[];
}

const GUIDE_ONLY_LAYER_MASK = 0x01000000;
const CAMERA_RENDER_LAYER_MASK = 0x00FFFFFF;
const OVERVIEW_EDITOR_LAYER_MASK = 0x0FFFFFFF;

const RING_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399', '#fb7185', '#22d3ee'];

/**
 * Super Duper Horizons — Planetary Concentric Ring & Parallax Billboard Staging Studio:
 * - Master Outer Ring (1150m) mapped to the 360° Horizon Panorama (Mountains / Forest / City / Custom Transparent .PNG)
 * - Concentric planetary rings moving inwards, rotating strictly around vertical axis (Blender Z)
 * - Rectangular transparent .PNG billboard cards attached to rings, movable UP/DOWN & around their ring
 * - Visual guide rings strictly hidden in Rendered View, Game View, Exports & Live Camera Box (layerMask isolated!)
 * - Real-time Picture-in-Picture Live Camera Box showing the exact rendered camera framing as you adjust horizons!
 */
export class SuperDuperHorizonsSystem {
  private scene: Scene;
  private horizonBackdrop: HorizonBackdropSystem;
  private orbitCam: ArcRotateCamera;
  private masterGuideLine: LinesMesh | null = null;
  private pipCam: ArcRotateCamera | null = null;
  private pipFrameEl: HTMLDivElement | null = null;
  private pipCollapsed = false;
  private savedCamState: {
    alpha: number;
    beta: number;
    radius: number;
    target: Vector3;
    upperRadiusLimit: number | null;
    maxZ: number;
  } | null = null;

  public active = false;
  public rings: HorizonConcentricRing[] = [];
  public masterRotationDeg = 0;
  public masterTileRepeat = 2;

  public onSelectHdriId?: (id: string) => void;
  public onUploadCustomHdri?: (file: File) => void;
  public getHdriList?: () => Array<{ id: string; name: string }>;
  public getActiveHdriId?: () => string;

  constructor(scene: Scene, horizonBackdrop: HorizonBackdropSystem, orbitCam: ArcRotateCamera) {
    this.scene = scene;
    this.horizonBackdrop = horizonBackdrop;
    this.orbitCam = orbitCam;
    this.ensureMasterGuideRing();
    this.setGuidesVisible(false);
  }

  private createCircleGuideLine(name: string, radius: number, colorHex: string): LinesMesh {
    const segs = 128;
    const pts: Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new Vector3(Math.cos(a) * radius, 3.5, Math.sin(a) * radius));
    }
    const line = MeshBuilder.CreateLines(name, { points: pts }, this.scene);
    line.color = Color3.FromHexString(colorHex);
    line.isPickable = false;
    // STRICTLY visible ONLY to the Super Duper Horizons overview camera — NEVER in Camera Box, Game View, or Renders!
    line.layerMask = GUIDE_ONLY_LAYER_MASK;
    line.renderingGroupId = 1;
    return line;
  }

  private ensureMasterGuideRing(): void {
    if (this.masterGuideLine && !this.masterGuideLine.isDisposed()) return;
    this.masterGuideLine = this.createCircleGuideLine('SDHorizon_MasterGuide_1150m', 1150, '#22d3ee');
  }

  private setGuidesVisible(visible: boolean): void {
    if (this.masterGuideLine && !this.masterGuideLine.isDisposed()) {
      this.masterGuideLine.isVisible = visible;
    }
    for (const r of this.rings) {
      if (r.guideLine && !r.guideLine.isDisposed()) {
        r.guideLine.isVisible = visible;
      }
    }
  }

  /** Cleanly hides/restores all concentric horizon rings & PNG billboard cards when switching between Villa & Shop Fitter templates! */
  public setAllRingsVisible(visible: boolean): void {
    for (const r of this.rings) {
      if (r.root && !r.root.isDisposed()) r.root.setEnabled(visible);
      for (const c of r.cards) {
        if (c.mesh && !c.mesh.isDisposed()) {
          c.mesh.setEnabled(visible);
          c.mesh.isVisible = visible;
        }
      }
    }
    if (!visible) this.setGuidesVisible(false);
  }

  public openWorkspace(panelBodyEl: HTMLElement): void {
    if (!this.active) {
      this.active = true;
      // Save current camera view to drive the Live Camera Preview Box AND restore cleanly on exit!
      this.savedCamState = {
        alpha: this.orbitCam.alpha,
        beta: this.orbitCam.beta,
        radius: this.orbitCam.radius,
        target: this.orbitCam.target.clone(),
        upperRadiusLimit: this.orbitCam.upperRadiusLimit,
        maxZ: this.orbitCam.maxZ,
      };

      // Create the Live Camera View Box camera (cloned from user's exact active camera framing!)
      this.disposePipCamera();
      const pip = new ArcRotateCamera(
        'SDHorizon_LiveCameraBox',
        this.savedCamState.alpha,
        this.savedCamState.beta,
        this.savedCamState.radius,
        this.savedCamState.target.clone(),
        this.scene
      );
      pip.minZ = 0.2;
      pip.maxZ = 16000;
      pip.fov = this.orbitCam.fov;
      // Exclude GUIDE_ONLY_LAYER_MASK so concentric planetary rings NEVER appear inside the Live Camera Box!
      pip.layerMask = CAMERA_RENDER_LAYER_MASK;
      pip.viewport = new Viewport(0.665, 0.04, 0.32, 0.34);
      this.pipCam = pip;

      // Frame the Main 3D Overview Camera with generous far-plane (16000m) so ZERO visual clipping occurs at any orbit angle!
      this.orbitCam.layerMask = OVERVIEW_EDITOR_LAYER_MASK;
      this.orbitCam.upperRadiusLimit = 3600;
      this.orbitCam.maxZ = 16000;
      this.orbitCam.setTarget(new Vector3(0, 0, 0));
      this.orbitCam.alpha = -Math.PI * 0.35;
      this.orbitCam.beta = 0.72;
      this.orbitCam.radius = 1620;
      this.orbitCam.viewport = new Viewport(0, 0, 1, 1);

      this.scene.activeCameras = this.pipCollapsed ? [this.orbitCam] : [this.orbitCam, pip];
      this.setGuidesVisible(true);
      this.mountPipHudOverlay();
    }
    this.renderWorkspaceUI(panelBodyEl);
  }

  public closeWorkspace(): void {
    if (!this.active) return;
    this.active = false;
    this.setGuidesVisible(false);
    this.disposePipCamera();
    if (this.pipFrameEl) {
      this.pipFrameEl.remove();
      this.pipFrameEl = null;
    }

    // Restore single-camera editor mode & exact prior camera framing (with guide rings hidden!)
    this.scene.activeCameras = [];
    this.scene.activeCamera = this.orbitCam;
    this.orbitCam.layerMask = CAMERA_RENDER_LAYER_MASK;
    this.orbitCam.viewport = new Viewport(0, 0, 1, 1);
    if (this.savedCamState) {
      this.orbitCam.upperRadiusLimit = this.savedCamState.upperRadiusLimit;
      this.orbitCam.maxZ = this.savedCamState.maxZ;
      this.orbitCam.setTarget(this.savedCamState.target);
      this.orbitCam.alpha = this.savedCamState.alpha;
      this.orbitCam.beta = this.savedCamState.beta;
      this.orbitCam.radius = this.savedCamState.radius;
      this.savedCamState = null;
    }
  }

  private disposePipCamera(): void {
    if (this.pipCam) {
      this.pipCam.dispose();
      this.pipCam = null;
    }
  }

  private applyPipCollapsedState(): void {
    if (!this.pipFrameEl) return;
    if (this.pipCollapsed) {
      this.pipFrameEl.style.width = '226px';
      this.pipFrameEl.style.height = '28px';
      this.pipFrameEl.style.background = 'rgba(15,23,42,0.92)';
      this.scene.activeCameras = [this.orbitCam];
    } else {
      this.pipFrameEl.style.width = '32%';
      this.pipFrameEl.style.height = '34%';
      this.pipFrameEl.style.background = 'transparent';
      if (this.pipCam) {
        this.scene.activeCameras = [this.orbitCam, this.pipCam];
      }
    }
  }

  private mountPipHudOverlay(): void {
    if (this.pipFrameEl) this.pipFrameEl.remove();
    // Mount strictly inside #viewportStage (the exact 3D renderCanvas container) so it NEVER overflows over the Right Inspector Dock!
    const canvasWrap = document.getElementById('viewportStage') || document.body;
    const box = document.createElement('div');
    box.id = 'sdHorizonPipOverlay';
    box.style.cssText =
      'position:absolute;right:1.5%;bottom:4%;width:32%;height:34%;border:2px solid #22d3ee;border-radius:10px;box-shadow:0 10px 32px rgba(0,0,0,0.65);pointer-events:none;z-index:260;display:flex;flex-direction:column;justify-content:space-between;overflow:hidden;';

    const topBar = document.createElement('div');
    topBar.style.cssText =
      'background:rgba(15,23,42,0.90);padding:4px 8px;display:flex;justify-content:space-between;align-items:center;gap:4px;pointer-events:auto;border-bottom:1px solid rgba(34,211,238,0.4);min-height:26px;';
    const titleEl = document.createElement('span');
    titleEl.style.cssText = 'font-size:9.5px;font-weight:800;color:#67e8f9;letter-spacing:0.04em;white-space:nowrap;';
    titleEl.textContent = '🎥 LIVE CAMERA VIEW';
    topBar.appendChild(titleEl);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;gap:3px;align-items:center;';
    const mkBtn = (txt: string, title: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = txt;
      b.title = title;
      b.style.cssText =
        'padding:2px 5px;font-size:9px;border-radius:5px;border:1px solid rgba(56,189,248,0.45);background:rgba(30,41,59,0.92);color:#e2e8f0;cursor:pointer;white-space:nowrap;';
      b.addEventListener('click', onClick);
      return b;
    };
    const panL = mkBtn('⟲ -30°', 'Rotate Live Camera preview left 30°', () => {
      if (this.pipCam) this.pipCam.alpha -= Math.PI / 6;
    });
    const panR = mkBtn('⟳ +30°', 'Rotate Live Camera preview right 30°', () => {
      if (this.pipCam) this.pipCam.alpha += Math.PI / 6;
    });
    const heroBtn = mkBtn('🏠 Hero', 'Reset Live Camera preview to Hero Exterior view', () => {
      if (this.pipCam) {
        this.pipCam.setTarget(new Vector3(0, 2.2, 0));
        this.pipCam.alpha = -Math.PI * 0.34;
        this.pipCam.beta = 1.44;
        this.pipCam.radius = 22;
      }
    });
    const collapseBtn = mkBtn(this.pipCollapsed ? '▴ Expand' : '▾ Collapse', 'Collapse or expand Live Camera View box', () => {
      this.pipCollapsed = !this.pipCollapsed;
      collapseBtn.textContent = this.pipCollapsed ? '▴ Expand' : '▾ Collapse';
      panL.style.display = this.pipCollapsed ? 'none' : '';
      panR.style.display = this.pipCollapsed ? 'none' : '';
      heroBtn.style.display = this.pipCollapsed ? 'none' : '';
      this.applyPipCollapsedState();
    });
    if (this.pipCollapsed) {
      panL.style.display = 'none';
      panR.style.display = 'none';
      heroBtn.style.display = 'none';
    }
    btnRow.appendChild(panL);
    btnRow.appendChild(panR);
    btnRow.appendChild(heroBtn);
    btnRow.appendChild(collapseBtn);
    topBar.appendChild(btnRow);
    box.appendChild(topBar);
    canvasWrap.appendChild(box);
    this.pipFrameEl = box;
    this.applyPipCollapsedState();
  }

  public addConcentricRing(customRadius?: number): HorizonConcentricRing {
    const idx = this.rings.length;
    const defaultRadii = [520, 340, 210, 130, 82, 54];
    const radiusM = customRadius ?? defaultRadii[idx % defaultRadii.length];
    const colorHex = RING_COLORS[idx % RING_COLORS.length];
    const id = `sd_ring_${Date.now()}_${idx}`;
    const root = new TransformNode(`SDHorizonRing_${id}`, this.scene);
    root.position.set(0, 0, 0);

    const guideLine = this.createCircleGuideLine(`SDHorizonGuide_${id}`, radiusM, colorHex);
    guideLine.parent = root;
    guideLine.isVisible = this.active;

    const ring: HorizonConcentricRing = {
      id,
      name: `Ring ${idx + 1} (${Math.round(radiusM)}m)`,
      radiusM,
      rotationDeg: 0,
      colorHex,
      root,
      guideLine,
      cards: [],
    };
    this.rings.push(ring);
    return ring;
  }

  public setRingRadius(ring: HorizonConcentricRing, radiusM: number): void {
    ring.radiusM = Math.max(35, Math.min(1080, radiusM));
    ring.name = `Ring ${this.rings.indexOf(ring) + 1} (${Math.round(ring.radiusM)}m)`;
    if (ring.guideLine && !ring.guideLine.isDisposed()) ring.guideLine.dispose();
    ring.guideLine = this.createCircleGuideLine(`SDHorizonGuide_${ring.id}`, ring.radiusM, ring.colorHex);
    ring.guideLine.parent = ring.root;
    ring.guideLine.isVisible = this.active;
    for (const card of ring.cards) {
      this.positionCardOnRing(ring, card);
    }
  }

  public setRingRotationDeg(ring: HorizonConcentricRing, deg: number): void {
    ring.rotationDeg = deg;
    // Rotate strictly around vertical axis (Blender Z / Babylon Y)!
    ring.root.rotation.set(0, (deg * Math.PI) / 180, 0);
  }

  public deleteRing(ring: HorizonConcentricRing): void {
    for (const card of ring.cards) {
      card.mesh.dispose();
      card.mat.dispose();
      card.tex.dispose();
    }
    ring.guideLine.dispose();
    ring.root.dispose();
    this.rings = this.rings.filter((r) => r.id !== ring.id);
  }

  private positionCardOnRing(ring: HorizonConcentricRing, card: HorizonBillboardCard): void {
    const rad = (card.angleDeg * Math.PI) / 180;
    const x = Math.cos(rad) * ring.radiusM;
    const z = Math.sin(rad) * ring.radiusM;
    card.mesh.position.set(x, card.elevationY + card.heightM * 0.5, z);
    // Always face cleanly inward toward the villa center (0, y, 0)!
    card.mesh.rotation.set(0, Math.atan2(x, z), 0);
    card.mesh.scaling.set(card.widthM, card.heightM, 1);
    // Guarantee mathematically exact painter's order: inner rings ALWAYS render IN FRONT of outer rings & the Master 1150m Mountain Range (-1000)!
    card.mesh.alphaIndex = Math.round(1200 - ring.radiusM);
  }

  public addBillboardCardToRing(
    ring: HorizonConcentricRing,
    imageUrl: string,
    name: string,
    opts?: Partial<{ angleDeg: number; elevationY: number; widthM: number; heightM: number; opacity: number }>
  ): HorizonBillboardCard {
    const id = `sd_card_${Date.now()}_${ring.cards.length}`;
    const mesh = MeshBuilder.CreatePlane(`SDHorizonCard_${id}`, { width: 1, height: 1 }, this.scene);
    mesh.parent = ring.root;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.renderingGroupId = 0;

    const tex = new Texture(imageUrl, this.scene, false, true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 8;

    // Unlit PBRMaterial with ImageProcessing DISABLED preserves 100% raw natural PNG colors (zero tone-map/fog/lighting tinting!)
    const mat = new PBRMaterial(`SDHorizonCardMat_${id}`, this.scene);
    mat.unlit = true;
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.albedoColor = Color3.White();
    mat.transparencyMode = Material.MATERIAL_ALPHABLEND;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    mat.imageProcessingConfiguration = new ImageProcessingConfiguration();
    mat.imageProcessingConfiguration.isEnabled = false;
    mat.alpha = opts?.opacity ?? 1.0;
    mesh.material = mat;

    const autoW = Math.round(Math.max(36, ring.radiusM * 0.42));
    const autoH = Math.round(autoW * 0.36);
    const initW = opts?.widthM ?? autoW;
    const initH = opts?.heightM ?? autoH;
    const card: HorizonBillboardCard = {
      id,
      name,
      imageUrl,
      angleDeg: opts?.angleDeg ?? (ring.cards.length * 60) % 360,
      elevationY: opts?.elevationY ?? -4,
      widthM: initW,
      heightM: initH,
      baseWidthM: initW,
      baseHeightM: initH,
      uniformScale: 1.0,
      lockAspect: true,
      opacity: opts?.opacity ?? 1.0,
      mesh,
      mat,
      tex,
    };
    this.positionCardOnRing(ring, card);
    ring.cards.push(card);
    return card;
  }

  public updateCardImage(card: HorizonBillboardCard, imageUrl: string, name?: string): void {
    const prevTex = card.tex;
    const tex = new Texture(imageUrl, this.scene, false, true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 8;
    card.tex = tex;
    card.imageUrl = imageUrl;
    if (name) card.name = name;
    card.mat.albedoTexture = tex;
    prevTex.dispose();
  }

  public deleteCard(ring: HorizonConcentricRing, card: HorizonBillboardCard): void {
    card.mesh.dispose();
    card.mat.dispose();
    card.tex.dispose();
    ring.cards = ring.cards.filter((c) => c.id !== card.id);
  }

  /**
   * Renders the complete Super Duper Horizons Studio Workspace UI!
   */
  public renderWorkspaceUI(bodyEl: HTMLElement): void {
    bodyEl.innerHTML = '';

    // 1. Recommended Image Size & Format Specs Banner
    const specBox = document.createElement('div');
    specBox.style.cssText =
      'padding:8px 10px;border-radius:8px;background:rgba(14,116,144,0.16);border:1px solid rgba(34,211,238,0.35);margin-bottom:10px;font-size:10px;line-height:1.45;color:#cbd5e1;';
    specBox.innerHTML = `
      <div style="font-weight:800;color:#67e8f9;margin-bottom:3px">📐 RECOMMENDED IMAGE SPECS</div>
      <div>• <strong>Master 360° Horizon (.PNG):</strong> 4096×1024 (4:1) or 8192×2048, transparent sky, seamless L/R edges</div>
      <div>• <strong>Billboard Cards (.PNG):</strong> 2048×1024 or 1024×1024, transparent background</div>
      <div>• <strong>Sky HDRI (.HDR):</strong> 2048×1024 (2K) or 4096×2048 (4K) equirectangular</div>
    `;
    bodyEl.appendChild(specBox);

    // 2. Sky HDRI Swapper
    const hdriSec = document.createElement('div');
    hdriSec.style.cssText = 'padding:8px;border-radius:8px;background:rgba(15,23,42,0.75);border:1px solid rgba(148,163,184,0.22);margin-bottom:10px;';
    hdriSec.innerHTML = `<div style="font-size:10px;font-weight:800;color:#38bdf8;margin-bottom:6px">🌅 ENVIRONMENT HDRI SKY</div>`;
    const hdriList = this.getHdriList?.() || [];
    const activeHdri = this.getActiveHdriId?.() || '';
    if (hdriList.length > 0) {
      const sel = document.createElement('select');
      sel.className = 'studio-select';
      sel.style.marginBottom = '6px';
      for (const h of hdriList) {
        const opt = document.createElement('option');
        opt.value = h.id;
        opt.textContent = h.name;
        if (h.id === activeHdri) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => this.onSelectHdriId?.(sel.value));
      hdriSec.appendChild(sel);
    }
    const hdriUpLbl = document.createElement('label');
    hdriUpLbl.className = 'chip-btn accent-cyan full-w';
    hdriUpLbl.style.cssText = 'display:flex;justify-content:center;cursor:pointer;';
    hdriUpLbl.textContent = '+ Upload Custom 2K/4K .HDR Sky';
    const hdriInp = document.createElement('input');
    hdriInp.type = 'file';
    hdriInp.accept = '.hdr,.env';
    hdriInp.style.display = 'none';
    hdriInp.addEventListener('change', () => {
      const f = hdriInp.files?.[0];
      if (f) this.onUploadCustomHdri?.(f);
      hdriInp.value = '';
    });
    hdriUpLbl.appendChild(hdriInp);
    hdriSec.appendChild(hdriUpLbl);
    bodyEl.appendChild(hdriSec);

    // 3. Master Outer Circle (1150m Furthest Horizon Ring)
    const masterSec = document.createElement('div');
    masterSec.style.cssText = 'padding:8px;border-radius:8px;background:rgba(15,23,42,0.75);border:1px solid rgba(34,211,238,0.4);margin-bottom:10px;';
    masterSec.innerHTML = `<div style="font-size:10px;font-weight:800;color:#22d3ee;margin-bottom:6px">🪐 MASTER OUTER CIRCLE (1150m HORIZON)</div>`;

    const presetSel = document.createElement('select');
    presetSel.className = 'studio-select';
    presetSel.style.marginBottom = '6px';
    const presets: Array<{ id: HorizonBackdropPreset; label: string }> = [
      { id: 'mountains', label: 'Distant Mountain Range (4K PNG)' },
      { id: 'treeline', label: 'Forest Treeline (4K PNG)' },
      { id: 'city', label: 'City Skyline (4K PNG)' },
      { id: 'off', label: 'Off (HDRI Sky Only)' },
    ];
    for (const pr of presets) {
      const o = document.createElement('option');
      o.value = pr.id; o.textContent = pr.label;
      if (pr.id === this.horizonBackdrop.currentPreset) o.selected = true;
      presetSel.appendChild(o);
    }
    presetSel.addEventListener('change', () => {
      this.horizonBackdrop.setBackdropPreset(presetSel.value as HorizonBackdropPreset);
      this.horizonBackdrop.setMasterRotationDeg(this.masterRotationDeg);
    });
    masterSec.appendChild(presetSel);

    const pngLbl = document.createElement('label');
    pngLbl.className = 'chip-btn full-w';
    pngLbl.style.cssText = 'display:flex;justify-content:center;cursor:pointer;margin-bottom:6px;';
    pngLbl.textContent = '+ Upload Custom Transparent .PNG Horizon';
    const pngInp = document.createElement('input');
    pngInp.type = 'file';
    pngInp.accept = '.png,.webp';
    pngInp.style.display = 'none';
    pngInp.addEventListener('change', () => {
      const f = pngInp.files?.[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      this.horizonBackdrop.setCustomBackdropImageUrl(url);
      this.horizonBackdrop.setMasterRotationDeg(this.masterRotationDeg);
      pngInp.value = '';
    });
    pngLbl.appendChild(pngInp);
    masterSec.appendChild(pngLbl);

    const addSlider = (parent: HTMLElement, label: string, min: number, max: number, step: number, val: number, fmt: (v: number) => string, onChange: (v: number) => void, color = '#38bdf8') => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin-bottom:5px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px;';
      top.innerHTML = `<span style="color:#cbd5e1">${label}</span>`;
      const vSpan = document.createElement('span');
      vSpan.style.cssText = `color:${color};font-weight:700;`;
      vSpan.textContent = fmt(val);
      top.appendChild(vSpan);
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(val);
      inp.style.cssText = `width:100%;accent-color:${color};cursor:pointer;`;
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        vSpan.textContent = fmt(v);
        onChange(v);
      });
      wrap.appendChild(top); wrap.appendChild(inp);
      parent.appendChild(wrap);
    };

    addSlider(masterSec, 'Rotate Master Circle (Z)', 0, 360, 1, this.masterRotationDeg, (v) => `${Math.round(v)}°`, (v) => {
      this.masterRotationDeg = v;
      this.horizonBackdrop.setMasterRotationDeg(v);
    }, '#22d3ee');
    addSlider(masterSec, 'Master Elevation (Up/Down)', -60, 360, 2, this.horizonBackdrop.getMasterElevation(), (v) => `${Math.round(v)}m`, (v) => {
      this.horizonBackdrop.setMasterElevation(v);
    }, '#22d3ee');
    addSlider(masterSec, '360° Seamless Repeats', 1, 5, 1, this.masterTileRepeat, (v) => `${Math.round(v)}×`, (v) => {
      this.masterTileRepeat = v;
      this.horizonBackdrop.setMasterTileRepeat(v);
    }, '#22d3ee');
    bodyEl.appendChild(masterSec);

    // 4. Concentric Planetary Billboard Rings Section
    const ringsHead = document.createElement('div');
    ringsHead.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    ringsHead.innerHTML = `<span style="font-size:10px;font-weight:800;color:#fbbf24;letter-spacing:0.05em">🛸 CONCENTRIC BILLBOARD RINGS (${this.rings.length})</span>`;
    const addRingBtn = document.createElement('button');
    addRingBtn.type = 'button';
    addRingBtn.className = 'chip-btn accent-cyan';
    addRingBtn.style.cssText = 'padding:3px 8px;font-size:10px;';
    addRingBtn.textContent = '+ Add Inner Circle';
    addRingBtn.addEventListener('click', () => {
      this.addConcentricRing();
      this.renderWorkspaceUI(bodyEl);
    });
    ringsHead.appendChild(addRingBtn);
    bodyEl.appendChild(ringsHead);

    if (this.rings.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'font-size:10.5px;color:#94a3b8;padding:8px;border:1px dashed rgba(148,163,184,0.3);border-radius:8px;text-align:center;';
      empty.textContent = 'Click "+ Add Inner Circle" to create concentric planetary rings and attach transparent .PNG billboard cards!';
      bodyEl.appendChild(empty);
      return;
    }

    for (const ring of this.rings) {
      const rBox = document.createElement('div');
      rBox.style.cssText = `padding:8px;border-radius:8px;background:rgba(15,23,42,0.82);border:1px solid ${ring.colorHex}66;margin-bottom:8px;`;

      const rTop = document.createElement('div');
      rTop.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
      rTop.innerHTML = `<span style="font-size:10.5px;font-weight:800;color:${ring.colorHex}">● ${ring.name}</span>`;
      const delRingBtn = document.createElement('button');
      delRingBtn.type = 'button';
      delRingBtn.textContent = '🗑️';
      delRingBtn.title = 'Delete this concentric circle & its billboards';
      delRingBtn.style.cssText = 'background:transparent;border:none;color:#f87171;cursor:pointer;font-size:11px;';
      delRingBtn.addEventListener('click', () => {
        this.deleteRing(ring);
        this.renderWorkspaceUI(bodyEl);
      });
      rTop.appendChild(delRingBtn);
      rBox.appendChild(rTop);

      addSlider(rBox, 'Rotate Circle (Z Axis)', 0, 360, 1, ring.rotationDeg, (v) => `${Math.round(v)}°`, (v) => {
        this.setRingRotationDeg(ring, v);
      }, ring.colorHex);
      addSlider(rBox, 'Concentric Radius', 35, 1050, 5, ring.radiusM, (v) => `${Math.round(v)}m`, (v) => {
        this.setRingRadius(ring, v);
      }, ring.colorHex);

      // Add Billboard Card row (Upload PNG OR Quick Starter Card!)
      const cardBtns = document.createElement('div');
      cardBtns.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:6px 0;';

      const upCardLbl = document.createElement('label');
      upCardLbl.className = 'chip-btn accent-cyan';
      upCardLbl.style.cssText = 'display:flex;justify-content:center;font-size:9.5px;cursor:pointer;';
      upCardLbl.textContent = '+ Upload .PNG Card';
      const upCardInp = document.createElement('input');
      upCardInp.type = 'file';
      upCardInp.accept = '.png,.webp';
      upCardInp.style.display = 'none';
      upCardInp.addEventListener('change', () => {
        const f = upCardInp.files?.[0];
        if (!f) return;
        const url = URL.createObjectURL(f);
        this.addBillboardCardToRing(ring, url, f.name.replace(/\.[^.]+$/, ''));
        this.renderWorkspaceUI(bodyEl);
      });
      upCardLbl.appendChild(upCardInp);
      cardBtns.appendChild(upCardLbl);

      const quickBtn = document.createElement('button');
      quickBtn.type = 'button';
      quickBtn.className = 'chip-btn';
      quickBtn.style.cssText = 'font-size:9.5px;';
      quickBtn.textContent = '+ Treeline Card';
      quickBtn.addEventListener('click', () => {
        this.addBillboardCardToRing(ring, '/assets/backdrops/horizon_treeline.png', `Treeline Card ${ring.cards.length + 1}`);
        this.renderWorkspaceUI(bodyEl);
      });
      cardBtns.appendChild(quickBtn);
      rBox.appendChild(cardBtns);

      // List all Billboard Cards attached to this ring
      for (const card of ring.cards) {
        const cBox = document.createElement('div');
        cBox.style.cssText = 'padding:6px;border-radius:6px;background:rgba(30,41,59,0.65);border:1px solid rgba(148,163,184,0.2);margin-top:5px;';
        const cTop = document.createElement('div');
        cTop.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:10px;';
        cTop.innerHTML = `<span style="color:#e2e8f0;font-weight:700">🖼️ ${card.name}</span>`;
        const cDel = document.createElement('button');
        cDel.type = 'button';
        cDel.textContent = '✕';
        cDel.style.cssText = 'background:transparent;border:none;color:#fca5a5;cursor:pointer;font-size:11px;';
        cDel.addEventListener('click', () => {
          this.deleteCard(ring, card);
          this.renderWorkspaceUI(bodyEl);
        });
        cTop.appendChild(cDel);
        cBox.appendChild(cTop);

        addSlider(cBox, 'Angle on Ring', 0, 360, 1, card.angleDeg, (v) => `${Math.round(v)}°`, (v) => {
          card.angleDeg = v;
          this.positionCardOnRing(ring, card);
        }, '#67e8f9');
        addSlider(cBox, 'Move Up / Down', -40, 180, 1, card.elevationY, (v) => `${v >= 0 ? '+' : ''}${Math.round(v)}m`, (v) => {
          card.elevationY = v;
          this.positionCardOnRing(ring, card);
        }, '#67e8f9');

        // Uniform vs Non-Uniform Scaling Controls
        const scaleModeRow = document.createElement('div');
        scaleModeRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin:4px 0;font-size:10px;color:#a5f3fc;';
        scaleModeRow.innerHTML = `<span style="font-weight:700">📐 Scaling Mode</span>`;
        const lockLbl = document.createElement('label');
        lockLbl.style.cssText = 'display:flex;align-items:center;gap:4px;cursor:pointer;color:#cbd5e1;';
        const lockChk = document.createElement('input');
        lockChk.type = 'checkbox';
        lockChk.checked = card.lockAspect;
        lockChk.addEventListener('change', () => {
          card.lockAspect = lockChk.checked;
          if (card.lockAspect) {
            card.baseWidthM = card.widthM / Math.max(0.1, card.uniformScale);
            card.baseHeightM = card.heightM / Math.max(0.1, card.uniformScale);
          }
        });
        lockLbl.appendChild(lockChk);
        lockLbl.appendChild(document.createTextNode('Uniform (Lock Aspect)'));
        scaleModeRow.appendChild(lockLbl);
        cBox.appendChild(scaleModeRow);

        let wInpRef: HTMLInputElement | null = null;
        let wValRef: HTMLSpanElement | null = null;
        let hInpRef: HTMLInputElement | null = null;
        let hValRef: HTMLSpanElement | null = null;

        addSlider(cBox, 'Uniform Scale', 0.15, 3.0, 0.05, card.uniformScale, (v) => `${v.toFixed(2)}×`, (v) => {
          card.uniformScale = v;
          card.widthM = Math.max(10, Math.min(600, card.baseWidthM * v));
          card.heightM = Math.max(8, Math.min(350, card.baseHeightM * v));
          if (wInpRef) wInpRef.value = String(Math.round(card.widthM));
          if (wValRef) wValRef.textContent = `${Math.round(card.widthM)}m`;
          if (hInpRef) hInpRef.value = String(Math.round(card.heightM));
          if (hValRef) hValRef.textContent = `${Math.round(card.heightM)}m`;
          this.positionCardOnRing(ring, card);
        }, '#38bdf8');

        // Width (Non-Uniform or Aspect-Locked)
        const addTrackedSlider = (
          label: string,
          min: number,
          max: number,
          val: number,
          onChange: (v: number) => void
        ): { inp: HTMLInputElement; vSpan: HTMLSpanElement } => {
          const wrap = document.createElement('div');
          wrap.style.cssText = 'margin-bottom:5px;';
          const top = document.createElement('div');
          top.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px;';
          top.innerHTML = `<span style="color:#cbd5e1">${label}</span>`;
          const vSpan = document.createElement('span');
          vSpan.style.cssText = 'color:#67e8f9;font-weight:700;';
          vSpan.textContent = `${Math.round(val)}m`;
          top.appendChild(vSpan);
          const inp = document.createElement('input');
          inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = '2'; inp.value = String(Math.round(val));
          inp.style.cssText = 'width:100%;accent-color:#67e8f9;cursor:pointer;';
          inp.addEventListener('input', () => {
            const v = Number(inp.value);
            vSpan.textContent = `${Math.round(v)}m`;
            onChange(v);
          });
          wrap.appendChild(top); wrap.appendChild(inp);
          cBox.appendChild(wrap);
          return { inp, vSpan };
        };

        const wSlider = addTrackedSlider('Card Width (Non-Uniform)', 10, 600, card.widthM, (v) => {
          const ratio = card.heightM / Math.max(1, card.widthM);
          card.widthM = v;
          if (card.lockAspect) {
            card.heightM = Math.max(8, Math.min(350, v * ratio));
            if (hInpRef) hInpRef.value = String(Math.round(card.heightM));
            if (hValRef) hValRef.textContent = `${Math.round(card.heightM)}m`;
          }
          card.baseWidthM = card.widthM / Math.max(0.1, card.uniformScale);
          card.baseHeightM = card.heightM / Math.max(0.1, card.uniformScale);
          this.positionCardOnRing(ring, card);
        });
        wInpRef = wSlider.inp; wValRef = wSlider.vSpan;

        const hSlider = addTrackedSlider('Card Height (Non-Uniform)', 8, 350, card.heightM, (v) => {
          const ratio = card.widthM / Math.max(1, card.heightM);
          card.heightM = v;
          if (card.lockAspect) {
            card.widthM = Math.max(10, Math.min(600, v * ratio));
            if (wInpRef) wInpRef.value = String(Math.round(card.widthM));
            if (wValRef) wValRef.textContent = `${Math.round(card.widthM)}m`;
          }
          card.baseWidthM = card.widthM / Math.max(0.1, card.uniformScale);
          card.baseHeightM = card.heightM / Math.max(0.1, card.uniformScale);
          this.positionCardOnRing(ring, card);
        });
        hInpRef = hSlider.inp; hValRef = hSlider.vSpan;

        addSlider(cBox, 'Opacity', 0.05, 1.0, 0.05, card.opacity, (v) => `${Math.round(v * 100)}%`, (v) => {
          card.opacity = v;
          card.mat.alpha = v;
        }, '#67e8f9');

        rBox.appendChild(cBox);
      }

      bodyEl.appendChild(rBox);
    }
  }
}
