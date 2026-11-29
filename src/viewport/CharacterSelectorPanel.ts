import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  MeshBuilder,
  PBRMaterial,
  SceneLoader,
  TransformNode,
  AnimationGroup,
  AnimationPropertiesOverride,
  AbstractMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { BlenderNavGizmo } from './BlenderNavGizmo';

export interface CharacterSpec {
  id: string;
  name: string;
  subtitle: string;
  rootUrl: string;
  fileName: string;
  heightM: number;
  facingOffsetRad?: number;
}

export const CHARACTER_ROSTER: CharacterSpec[] = [
  {
    id: 'man_01',
    name: 'Alex — Casual Archviz',
    subtitle: 'Mixamo Rig • 65 Bones • Idle & In-Place Walk • 2K Diffuse',
    rootUrl: '/assets/characters/',
    fileName: 'man_01.glb',
    heightM: 1.82,
    facingOffsetRad: 0,
  },
];

/**
 * Interactive 3D Character Selector Studio Tab:
 * - Adaptive HiDPI 3D Studio Turntable with ResizeObserver (adapts cleanly to any window/split size!)
 * - Embedded Blender-style 3D Navigation Gizmo inside the Character Selector viewport
 * - Smooth weighted Idle <-> In-Place Walk crossfade transitions (via UI buttons, Walk Speed slider, OR holding [W]/[↑]!)
 * - 1-click "Spawn & Play in 3D Scene (3rd-Person)" handoff to the AAA Character Controller
 */
export class CharacterSelectorPanel {
  private container: HTMLElement;
  private stageWrap: HTMLElement;
  private canvas: HTMLCanvasElement;
  private gizmoCanvas: HTMLCanvasElement;
  private rosterEl: HTMLElement;
  private statusEl: HTMLElement;
  private useBtn: HTMLButtonElement;
  private idleBtn: HTMLButtonElement;
  private walkBtn: HTMLButtonElement;
  private spinToggleBtn: HTMLButtonElement;
  private speedSlider: HTMLInputElement | null;
  private speedValEl: HTMLElement | null;

  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private navGizmo: BlenderNavGizmo | null = null;
  private shadowGen: ShadowGenerator | null = null;
  private turntableRoot: TransformNode | null = null;
  private loadedCharRoot: TransformNode | null = null;
  private loadedMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private resizeObs: ResizeObserver | null = null;

  private visible = false;
  private paneFocused = false;
  private spinning = false;
  private lockedWalkMode = false;
  private holdWalkKey = false;
  private currentClip: 'Idle' | 'Walk' = 'Idle';
  private walkSpeedRatio = 1.0;

  public selectedChar: CharacterSpec = CHARACTER_ROSTER[0];
  public playerTourActive = false;

  public onUsePlayerForTour?: (spec: CharacterSpec, active: boolean) => void;

  public hasKeyboardFocus(): boolean {
    return this.visible && this.paneFocused;
  }

  public clearKeyboardFocus(): void {
    this.paneFocused = false;
    if (this.holdWalkKey) {
      this.holdWalkKey = false;
      this.syncAnimButtons();
    }
  }

  constructor(container: HTMLElement) {
    this.container = container;
    this.stageWrap = container.querySelector('.char-stage-wrap') as HTMLElement;
    this.canvas = container.querySelector('#charTurntableCanvas') as HTMLCanvasElement;
    this.gizmoCanvas = container.querySelector('#charNavGizmo') as HTMLCanvasElement;
    this.rosterEl = container.querySelector('#charRosterList') as HTMLElement;
    this.statusEl = container.querySelector('#charPreviewStatus') as HTMLElement;
    this.useBtn = container.querySelector('#btnUsePlayerForTour') as HTMLButtonElement;
    this.idleBtn = container.querySelector('#btnCharIdleMode') as HTMLButtonElement;
    this.walkBtn = container.querySelector('#btnCharWalkMode') as HTMLButtonElement;
    this.spinToggleBtn = container.querySelector('#btnCharSpinToggle') as HTMLButtonElement;
    this.speedSlider = container.querySelector('#slCharWalkSpeed') as HTMLInputElement | null;
    this.speedValEl = container.querySelector('#valCharWalkSpeed') as HTMLElement | null;

    this.renderRoster();

    this.useBtn?.addEventListener('click', () => {
      this.playerTourActive = !this.playerTourActive;
      this.syncUseButtonUI();
      this.onUsePlayerForTour?.(this.selectedChar, this.playerTourActive);
    });

    this.idleBtn?.addEventListener('click', () => {
      this.lockedWalkMode = false;
      this.holdWalkKey = false;
      this.syncAnimButtons();
      this.switchClip('Idle');
    });

    this.walkBtn?.addEventListener('click', () => {
      this.lockedWalkMode = true;
      this.syncAnimButtons();
      this.switchClip('Walk');
    });

    this.spinToggleBtn?.classList.remove('active');
    if (this.spinToggleBtn) this.spinToggleBtn.textContent = '⟳ Spin: OFF';

    this.spinToggleBtn?.addEventListener('click', () => {
      this.spinning = !this.spinning;
      this.spinToggleBtn.classList.toggle('active', this.spinning);
      this.spinToggleBtn.textContent = this.spinning ? '⟳ Spin: ON' : '⟳ Spin: OFF';
    });

    // Track pointer/click focus inside Character Selector so [W] walks THIS turntable character instead of the 3D scene!
    this.container.addEventListener('pointerenter', () => {
      if (this.visible) this.paneFocused = true;
    });
    this.container.addEventListener('pointerdown', () => {
      if (this.visible) this.paneFocused = true;
    });
    this.container.addEventListener('pointerleave', () => {
      this.paneFocused = false;
      if (this.holdWalkKey) {
        this.holdWalkKey = false;
        this.syncAnimButtons();
      }
    });

    // Ensure dragging on the turntable canvas rotates the character freely without parent interference!
    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.paneFocused = true;
      if (this.spinning) {
        this.spinning = false;
        this.spinToggleBtn?.classList.remove('active');
        if (this.spinToggleBtn) this.spinToggleBtn.textContent = '⟳ Spin: OFF';
      }
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.speedSlider?.addEventListener('input', () => {
      this.walkSpeedRatio = parseFloat(this.speedSlider!.value) || 1.0;
      if (this.speedValEl) this.speedValEl.textContent = `${this.walkSpeedRatio.toFixed(1)}×`;
    });

    // Interactive Hold [W]/[↑] while hovering/focused in Character Selector -> walk smoothly in place, release -> Idle!
    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      if (!this.paneFocused && this.playerTourActive) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') {
        this.holdWalkKey = true;
        this.syncAnimButtons();
      }
    });
    window.addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || k === 'arrowup') {
        this.holdWalkKey = false;
        this.syncAnimButtons();
      }
    });

    // Adaptive Resolution ResizeObserver: stays crisp whenever window or split-divider resizes!
    if (typeof ResizeObserver !== 'undefined' && this.stageWrap) {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(this.stageWrap);
    }
    void this.container;
  }

  private syncAnimButtons(): void {
    const walking = this.lockedWalkMode || this.holdWalkKey;
    this.idleBtn?.classList.toggle('active', !walking);
    this.walkBtn?.classList.toggle('active', walking);
  }

  public setPlayerTourActive(active: boolean): void {
    this.playerTourActive = active;
    this.syncUseButtonUI();
  }

  private syncUseButtonUI(): void {
    if (!this.useBtn) return;
    this.useBtn.classList.toggle('active-player', this.playerTourActive);
    this.useBtn.textContent = this.playerTourActive
      ? '✓ Active in 3D Walkthrough (Click to Exit)'
      : '🎮 Spawn & Play in 3D Scene (3rd-Person)';
  }

  private renderRoster(): void {
    if (!this.rosterEl) return;
    this.rosterEl.innerHTML = '';
    for (const c of CHARACTER_ROSTER) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `char-card ${c.id === this.selectedChar.id ? 'active' : ''}`;
      card.innerHTML = `
        <div class="char-avatar-badge">🧑</div>
        <div class="char-card-info">
          <strong>${c.name}</strong>
          <span>${c.subtitle}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedChar = c;
        this.renderRoster();
        void this.loadCharacterOnTurntable(c);
        if (this.playerTourActive) {
          this.onUsePlayerForTour?.(c, true);
        }
      });
      this.rosterEl.appendChild(card);
    }
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    if (v) {
      this.ensureInitialized();
      requestAnimationFrame(() => this.resize());
      setTimeout(() => this.resize(), 80);
    }
  }

  public resize(): void {
    if (!this.visible || !this.engine || !this.stageWrap) return;
    const rect = this.stageWrap.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.engine.setHardwareScalingLevel(1 / dpr);
    this.engine.resize(true);
  }

  private ensureInitialized(): void {
    if (this.engine && this.scene) return;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.engine.setHardwareScalingLevel(1 / dpr);

    const scene = new Scene(this.engine);
    scene.clearColor = new Color4(0.055, 0.08, 0.125, 1.0);
    // Native GPU skeletal crossfade blending — smoothly transitions Idle <-> Walk with ZERO arm twisting!
    const blendOverride = new AnimationPropertiesOverride();
    blendOverride.enableBlending = true;
    blendOverride.blendingSpeed = 0.08;
    blendOverride.loopMode = 1;
    scene.animationPropertiesOverride = blendOverride;
    this.scene = scene;

    const cam = new ArcRotateCamera(
      'charStudioCam',
      -Math.PI * 0.5,
      Math.PI * 0.46,
      3.1,
      new Vector3(0, 0.96, 0),
      scene
    );
    cam.attachControl(this.canvas, false);
    cam.angularSensibilityX = 420;
    cam.angularSensibilityY = 420;
    cam.lowerRadiusLimit = 1.25;
    cam.upperRadiusLimit = 6.5;
    cam.lowerBetaLimit = 0.12;
    cam.upperBetaLimit = Math.PI * 0.49;
    cam.wheelDeltaPercentage = 0.05;
    cam.inertia = 0.78;
    cam.minZ = 0.08;
    this.camera = cam;

    // Embedded Blender-style 3D Navigation Gizmo inside the Character Selector viewport!
    if (this.gizmoCanvas) {
      this.navGizmo = new BlenderNavGizmo(this.gizmoCanvas, cam);
    }

    // 3-Point Architectural Character Studio Lighting
    const hemi = new HemisphericLight('charStudioHemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.95;
    hemi.diffuse = new Color3(0.95, 0.97, 1.0);
    hemi.groundColor = new Color3(0.22, 0.26, 0.34);

    const key = new DirectionalLight('charStudioKey', new Vector3(-0.45, -0.78, 0.42).normalize(), scene);
    key.position = new Vector3(3.5, 5.2, -3.2);
    key.intensity = 2.1;
    key.diffuse = new Color3(1.0, 0.96, 0.9);

    const rim = new DirectionalLight('charStudioRim', new Vector3(0.55, -0.35, -0.75).normalize(), scene);
    rim.position = new Vector3(-3.0, 3.2, 4.0);
    rim.intensity = 1.05;
    rim.diffuse = new Color3(0.55, 0.84, 1.0);

    this.shadowGen = new ShadowGenerator(1024, key);
    this.shadowGen.usePercentageCloserFiltering = true;
    this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadowGen.setDarkness(0.32);

    // Sleek Turntable Plinth + Glowing Cyan Accent Ring
    const ttRoot = new TransformNode('charTurntableRoot', scene);
    this.turntableRoot = ttRoot;

    const plinth = MeshBuilder.CreateCylinder(
      'turntablePlinth',
      { diameter: 1.72, height: 0.12, tessellation: 48 },
      scene
    );
    plinth.position.y = -0.06;
    plinth.parent = ttRoot;
    plinth.receiveShadows = true;
    const plinthMat = new PBRMaterial('turntablePlinthMat', scene);
    plinthMat.albedoColor = Color3.FromHexString('#182232');
    plinthMat.roughness = 0.38;
    plinthMat.metallic = 0.25;
    plinth.material = plinthMat;

    const ring = MeshBuilder.CreateTorus(
      'turntableRim',
      { diameter: 1.74, thickness: 0.022, tessellation: 64 },
      scene
    );
    ring.position.y = 0.002;
    ring.parent = ttRoot;
    const ringMat = new PBRMaterial('turntableRimMat', scene);
    ringMat.albedoColor = Color3.FromHexString('#38bdf8');
    ringMat.emissiveColor = Color3.FromHexString('#0ea5e9');
    ringMat.emissiveIntensity = 1.35;
    ringMat.roughness = 0.2;
    ring.material = ringMat;

    const floor = MeshBuilder.CreateDisc('studioBackdropFloor', { radius: 8, tessellation: 48 }, scene);
    floor.rotation.x = Math.PI * 0.5;
    floor.position.y = -0.121;
    floor.receiveShadows = true;
    const floorMat = new PBRMaterial('studioFloorMat', scene);
    floorMat.albedoColor = Color3.FromHexString('#0c1320');
    floorMat.roughness = 0.72;
    floorMat.metallic = 0.1;
    floor.material = floorMat;

    this.engine.runRenderLoop(() => {
      if (!this.visible || !this.scene) return;
      const dt = Math.min(0.05, this.engine!.getDeltaTime() / 1000);
      if (this.spinning && this.turntableRoot) {
        this.turntableRoot.rotation.y += dt * 0.34;
      }

      // Smooth GPU skeletal crossfade between Idle and In-Place Walk (never runs both clips simultaneously!)
      const wantWalk = this.lockedWalkMode || this.holdWalkKey;
      const desiredClip: 'Idle' | 'Walk' = wantWalk && this.walkAnim ? 'Walk' : 'Idle';
      if (desiredClip !== this.currentClip) {
        this.switchClip(desiredClip);
      }
      if (this.currentClip === 'Walk' && this.walkAnim) {
        this.walkAnim.speedRatio = this.walkSpeedRatio;
      }

      this.scene.render();
      this.navGizmo?.render();
    });

    void this.loadCharacterOnTurntable(this.selectedChar);
  }

  private switchClip(target: 'Idle' | 'Walk'): void {
    this.currentClip = target;
    if (target === 'Walk' && this.walkAnim) {
      this.idleAnim?.stop();
      this.walkAnim.reset();
      this.walkAnim.start(true, this.walkSpeedRatio, this.walkAnim.from, this.walkAnim.to, false);
    } else if (this.idleAnim) {
      this.walkAnim?.stop();
      this.idleAnim.reset();
      this.idleAnim.start(true, 1.0, this.idleAnim.from, this.idleAnim.to, false);
    }
  }

  private async loadCharacterOnTurntable(spec: CharacterSpec): Promise<void> {
    if (!this.scene || !this.turntableRoot) return;
    if (this.statusEl) this.statusEl.textContent = `Loading ${spec.name}...`;

    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    for (const m of this.loadedMeshes) m.dispose();
    this.loadedMeshes = [];
    if (this.loadedCharRoot) {
      this.loadedCharRoot.dispose();
      this.loadedCharRoot = null;
    }

    try {
      const result = await SceneLoader.ImportMeshAsync(
        '',
        spec.rootUrl,
        `${spec.fileName}?v=2`,
        this.scene,
        undefined,
        '.glb'
      );
      const holder = new TransformNode(`preview_${spec.id}`, this.scene);
      holder.parent = this.turntableRoot;
      this.loadedCharRoot = holder;

      for (const m of result.meshes) {
        if (!m.parent) m.parent = holder;
        m.receiveShadows = true;
        this.shadowGen?.addShadowCaster(m, true);
        this.loadedMeshes.push(m);
      }

      holder.computeWorldMatrix(true);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const m of result.meshes) {
        if (m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bb.minimumWorld.y);
        maxY = Math.max(maxY, bb.maximumWorld.y);
      }
      if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY - minY > 0.1) {
        const span = maxY - minY;
        const sc = spec.heightM / span;
        holder.scaling.setAll(sc);
        holder.position.y = -minY * sc;
      }

      this.animGroups = result.animationGroups || [];
      for (const ag of this.animGroups) ag.stop();

      this.idleAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('idle')) || this.animGroups[0] || null;
      this.walkAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('walk')) || this.animGroups[1] || null;

      this.currentClip = this.lockedWalkMode && this.walkAnim ? 'Walk' : 'Idle';
      this.switchClip(this.currentClip);

      const animNames = this.animGroups.map((a) => a.name).join(' • ') || 'Static';
      if (this.statusEl) {
        this.statusEl.textContent = `${spec.name} • Drag to rotate 360° • Clips: ${animNames}`;
      }
    } catch (err) {
      console.warn('[CharacterSelectorPanel] Failed to load character:', err);
      if (this.statusEl) this.statusEl.textContent = `Could not load ${spec.fileName}`;
    }
  }
}
