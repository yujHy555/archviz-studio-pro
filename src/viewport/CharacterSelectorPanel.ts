import {
  Engine,
  Scene,
  ArcRotateCamera,
  Camera,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  BackgroundMaterial,
  Texture,
  VertexBuffer,
  DynamicTexture,
  HDRCubeTexture,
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
  badge?: string;
  rootUrl: string;
  fileName: string;
  heightM: number;
  facingOffsetRad?: number;
  groundOffsetM?: number;
  matteSpecular?: boolean;
}

export const CHARACTER_ROSTER: CharacterSpec[] = [
  {
    id: 'man_01',
    name: 'Alex — Casual Archviz',
    subtitle: 'Mixamo Rig • 65 Bones • Idle & In-Place Walk • 2K Diffuse',
    badge: '🧑',
    rootUrl: '/assets/characters/',
    fileName: 'man_01.glb',
    heightM: 1.82,
    facingOffsetRad: 0,
    groundOffsetM: 0,
    matteSpecular: true,
  },
  {
    id: 'carla_01',
    name: 'Carla — Executive Archviz',
    subtitle: 'Mixamo Rig • 33 Bones • Idle & In-Place Walk • 2K Diffuse',
    badge: '👩',
    rootUrl: '/assets/characters/',
    fileName: 'carla_01.glb',
    heightM: 1.72,
    facingOffsetRad: 0,
    groundOffsetM: 0.002,
    matteSpecular: true,
  },
  {
    id: 'trooper_01',
    name: 'Super Trooper — Next-Gen Sprint',
    subtitle: 'Mixamo A-Pose Rig • Idle, Walk & Run (Shift / Gamepad L3) • AAA Slope IK',
    badge: '🪖',
    rootUrl: '/assets/characters/',
    fileName: 'trooper_01.glb',
    heightM: 1.84,
    facingOffsetRad: 0,
    groundOffsetM: 0,
    matteSpecular: false,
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
  private spinCheckbox: HTMLInputElement | null;
  private nightCheckbox: HTMLInputElement | null;
  private speedSlider: HTMLInputElement | null;
  private speedValEl: HTMLElement | null;

  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private navGizmo: BlenderNavGizmo | null = null;
  private shadowGen: ShadowGenerator | null = null;
  private hemiLight: HemisphericLight | null = null;
  private keyLight: DirectionalLight | null = null;
  private skyboxMesh: AbstractMesh | null = null;
  private dayHdrTex: HDRCubeTexture | null = null;
  private nightHdrTex: HDRCubeTexture | null = null;
  private isNightMode = false;
  private turntableRoot: TransformNode | null = null;
  private loadedCharRoot: TransformNode | null = null;
  private loadedMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private resizeObs: ResizeObserver | null = null;

  private visible = false;
  private loadGeneration = 0;
  private paneFocused = false;
  private spinning = true; // Slow turntable rotation ON by default!
  private draggingCanvas = false;
  private lockedWalkMode = false;
  private holdWalkKey = false;
  private currentClip: 'Idle' | 'Walk' = 'Idle';
  private walkSpeedRatio = 1.0;

  public selectedChar: CharacterSpec = CHARACTER_ROSTER[0];
  public playerTourActive = false;

  public onUsePlayerForTour?: (spec: CharacterSpec, active: boolean) => void;
  public onCharacterChanged?: (spec: CharacterSpec) => void;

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
    this.spinCheckbox = container.querySelector('#chkCharAutoRotate') as HTMLInputElement | null;
    this.nightCheckbox = container.querySelector('#chkCharNightMode') as HTMLInputElement | null;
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

    if (this.spinCheckbox) {
      this.spinCheckbox.checked = this.spinning;
      this.spinCheckbox.addEventListener('change', () => {
        this.spinning = Boolean(this.spinCheckbox?.checked);
      });
    }

    if (this.nightCheckbox) {
      this.nightCheckbox.checked = this.isNightMode;
      this.nightCheckbox.addEventListener('change', () => {
        this.applyStudioHdriMode(Boolean(this.nightCheckbox?.checked));
      });
    }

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

    // Ensure dragging on the turntable canvas rotates the camera freely without fighting turntable auto-spin!
    this.canvas.style.touchAction = 'none';
    this.canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.paneFocused = true;
      this.draggingCanvas = true;
    });
    window.addEventListener('pointerup', () => {
      this.draggingCanvas = false;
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
        <div class="char-avatar-badge">${c.badge || '🧑'}</div>
        <div class="char-card-info">
          <strong>${c.name}</strong>
          <span>${c.subtitle}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedChar = c;
        this.renderRoster();
        void this.loadCharacterOnTurntable(c);
        this.onCharacterChanged?.(c);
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
      Math.PI * 0.5,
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

    // Embedded Blender-style 3D Navigation Gizmo + Persp/Ortho toggle (keeps HDRI dome visible & un-zoomed in ALL views!)
    const orthoBtn = this.container.querySelector('#btnCharToggleOrtho') as HTMLButtonElement | null;
    const syncCharProjection = (isOrtho: boolean) => {
      cam.mode = isOrtho ? Camera.ORTHOGRAPHIC_CAMERA : Camera.PERSPECTIVE_CAMERA;
      cam.minZ = isOrtho ? -12 : 0.08;
      cam.maxZ = 240;
      if (isOrtho) {
        const aspect = Math.max(0.4, this.canvas.width / Math.max(1, this.canvas.height));
        const halfH = Math.max(0.95, cam.radius * 0.42);
        cam.orthoTop = halfH;
        cam.orthoBottom = -halfH;
        cam.orthoLeft = -halfH * aspect;
        cam.orthoRight = halfH * aspect;
      }
      // Scale dome inward in Orthographic mode so the parallel ortho rays span ~40° of the HDRI instead of zooming into 4°!
      if (this.skyboxMesh) {
        this.skyboxMesh.scaling.setAll(isOrtho ? 0.14 : 1.0);
        this.skyboxMesh.position.set(0, isOrtho ? 0.96 : -0.12 + 1.65, 0);
      }
      if (orthoBtn) {
        orthoBtn.textContent = isOrtho ? 'Ortho → Persp' : 'Persp';
        orthoBtn.classList.toggle('active', isOrtho);
        orthoBtn.classList.toggle('is-ortho', isOrtho);
      }
    };

    if (this.gizmoCanvas) {
      this.navGizmo = new BlenderNavGizmo(this.gizmoCanvas, cam);
      this.navGizmo.onSnapView = (_view, isOrtho) => {
        syncCharProjection(isOrtho);
      };
    }

    orthoBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const currentlyOrtho = cam.mode === Camera.ORTHOGRAPHIC_CAMERA;
      syncCharProjection(!currentlyOrtho);
      if (currentlyOrtho) {
        // Restore flattering 3/4 studio perspective angle when switching back from Ortho
        cam.beta = Math.PI * 0.46;
      }
    });

    // Tone-mapped ACES Filmic studio pipeline
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = 1; // ACES Filmic
    scene.imageProcessingConfiguration.contrast = 1.08;

    // Subtle natural fill + crisp sun/streetlamp key shadow caster synced to active Day / Night HDRI!
    const hemi = new HemisphericLight('charStudioHemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.42;
    hemi.diffuse = new Color3(0.94, 0.97, 1.0);
    hemi.groundColor = new Color3(0.28, 0.30, 0.34);
    this.hemiLight = hemi;

    const key = new DirectionalLight('charStudioKey', new Vector3(-0.48, -0.76, 0.44).normalize(), scene);
    key.position = new Vector3(3.5, 5.2, -3.2);
    key.intensity = 1.45;
    key.diffuse = new Color3(1.0, 0.97, 0.92);
    key.autoCalcShadowZBounds = false;
    key.shadowMinZ = 1.2;
    key.shadowMaxZ = 13.5;
    key.shadowOrthoScale = 0.08;
    this.keyLight = key;

    // Apply default Day HDRI (rostock_laage_airport_2k.hdr) or Night HDRI (hansaplatz_2k.hdr)
    this.applyStudioHdriMode(this.isNightMode);

    this.shadowGen = new ShadowGenerator(1024, key);
    this.shadowGen.usePercentageCloserFiltering = true;
    this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadowGen.bias = 0.0009;
    this.shadowGen.normalBias = 0.028;
    this.shadowGen.setDarkness(0.36);

    // Sleek Turntable Plinth: Concrete Sidewalk Curbstone PBR side + Real Asphalt Road/Tarmac PBR top!
    const ttRoot = new TransformNode('charTurntableRoot', scene);
    this.turntableRoot = ttRoot;

    const plinth = MeshBuilder.CreateCylinder(
      'turntablePlinth',
      { diameter: 1.72, height: 0.12, tessellation: 64 },
      scene
    );
    plinth.position.y = -0.06;
    plinth.parent = ttRoot;
    plinth.receiveShadows = true;
    const curbTex = this.createSidewalkCurbTexture(scene);
    const plinthMat = new PBRMaterial('turntableSidewalkCurbMat', scene);
    plinthMat.albedoTexture = curbTex;
    plinthMat.albedoColor = Color3.White();
    plinthMat.roughness = 0.88;
    plinthMat.metallic = 0.0;
    plinthMat.metallicF0Factor = 0.08;
    plinth.material = plinthMat;

    // Real Asphalt Road / Tarmac PBR Top Surface on Turntable!
    const tarmacTop = MeshBuilder.CreateDisc('turntableTarmacTop', { radius: 0.855, tessellation: 64 }, scene);
    tarmacTop.rotation.x = Math.PI * 0.5;
    tarmacTop.position.y = 0.0015;
    tarmacTop.parent = ttRoot;
    tarmacTop.receiveShadows = true;
    const tarmacTex = this.createRoadTarmacTexture(scene);
    const tarmacMat = new PBRMaterial('turntableTarmacMat', scene);
    tarmacMat.albedoTexture = tarmacTex;
    tarmacMat.albedoColor = Color3.White();
    tarmacMat.roughness = 0.92;
    tarmacMat.metallic = 0.0;
    tarmacMat.metallicF0Factor = 0.06;
    tarmacTop.material = tarmacMat;

    const ring = MeshBuilder.CreateTorus(
      'turntableRim',
      { diameter: 1.73, thickness: 0.009, tessellation: 72 },
      scene
    );
    ring.position.y = 0.003;
    ring.parent = ttRoot;
    const ringMat = new PBRMaterial('turntableRimMat', scene);
    ringMat.albedoColor = Color3.FromHexString('#94a3b8');
    ringMat.metallic = 0.55;
    ringMat.roughness = 0.42;
    ring.material = ringMat;

    this.engine.runRenderLoop(() => {
      if (!this.visible || !this.scene) return;
      if (this.stageWrap && this.stageWrap.clientWidth < 20) return;
      const dt = Math.min(0.05, this.engine!.getDeltaTime() / 1000);
      if (this.spinning && !this.draggingCanvas && this.turntableRoot) {
        this.turntableRoot.rotation.y += dt * 0.24;
      }

      // Smooth GPU skeletal crossfade between Idle and In-Place Walk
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

  /** Switches Character Selector lighting + ultra-crisp 1024-cubemap Archviz HDRI skybox (Sunlit Archviz Day <-> Luxury Blue Hour Dusk)! */
  public applyStudioHdriMode(isNight: boolean): void {
    this.isNightMode = isNight;
    if (!this.scene) return;
    const scene = this.scene;

    if (isNight) {
      if (!this.nightHdrTex) {
        this.nightHdrTex = new HDRCubeTexture('/assets/hdri/hansaplatz_2k.hdr', scene, 1024, false, true, false, true);
        this.nightHdrTex.anisotropicFilteringLevel = 16;
      }
      scene.environmentTexture = this.nightHdrTex;
      scene.environmentIntensity = 0.96;
      scene.imageProcessingConfiguration.exposure = 1.18;
      if (this.hemiLight) {
        this.hemiLight.intensity = 0.34;
        this.hemiLight.diffuse = new Color3(0.72, 0.82, 1.0);
        this.hemiLight.groundColor = new Color3(0.20, 0.18, 0.16);
      }
      if (this.keyLight) {
        this.keyLight.intensity = 0.96;
        this.keyLight.diffuse = new Color3(1.0, 0.86, 0.68);
      }
    } else {
      if (!this.dayHdrTex) {
        this.dayHdrTex = new HDRCubeTexture('/assets/hdri/rostock_laage_airport_2k.hdr', scene, 1024, false, true, false, true);
        this.dayHdrTex.anisotropicFilteringLevel = 16;
      }
      scene.environmentTexture = this.dayHdrTex;
      scene.environmentIntensity = 0.92;
      scene.imageProcessingConfiguration.exposure = 1.06;
      if (this.hemiLight) {
        this.hemiLight.intensity = 0.48;
        this.hemiLight.diffuse = new Color3(0.95, 0.98, 1.0);
        this.hemiLight.groundColor = new Color3(0.30, 0.32, 0.36);
      }
      if (this.keyLight) {
        this.keyLight.intensity = 1.42;
        this.keyLight.diffuse = new Color3(1.0, 0.97, 0.92);
      }
    }

    if (this.skyboxMesh) {
      this.skyboxMesh.dispose();
      this.skyboxMesh = null;
    }
    const activeHdr = isNight ? this.nightHdrTex! : this.dayHdrTex!;
    activeHdr.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
    const sky = this.createGroundProjectedHdriDome(scene, activeHdr, -0.12, 1.65, 32);
    this.skyboxMesh = sky;
  }

  /**
   * Builds a true AAA Ground-Projected HDRI Skybox Dome:
   * - Flattens the lower hemisphere cleanly onto worldY = groundY (-0.12m, flush with the turntable cylinder bottom!)
   * - Projects HDRI floor rays from virtual camera height (+1.65m) so the real Airport tarmac / Hansaplatz plaza
   *   renders as a flat, solid physical ground level with true 3D perspective parallax!
   */
  private createGroundProjectedHdriDome(
    scene: Scene,
    hdrTex: HDRCubeTexture,
    groundY = -0.12,
    camHeight = 1.65,
    radius = 32
  ): AbstractMesh {
    const dome = MeshBuilder.CreateSphere(
      'charGroundProjectedHdriDome',
      { diameter: radius * 2, segments: 48, sideOrientation: 1 }, // BACKSIDE (inside visible!)
      scene
    );
    const pos = dome.getVerticesData(VertexBuffer.PositionKind);
    if (pos) {
      for (let i = 0; i < pos.length; i += 3) {
        const vx = pos[i];
        const vy = pos[i + 1];
        const vz = pos[i + 2];
        // Local origin (0,0,0) = HDRI capture camera at +camHeight above flat ground plane (localY = -camHeight).
        // Flatten any downward ray onto the physical ground plane y = -camHeight while keeping its exact cubemap ray direction!
        if (vy < -0.02) {
          const t = -camHeight / vy;
          const dist = Math.hypot(vx * t, vz * t);
          if (dist < radius) {
            pos[i] = vx * t;
            pos[i + 1] = -camHeight;
            pos[i + 2] = vz * t;
          } else {
            // Smoothly curve outer horizon into the dome wall
            const scale = radius / Math.max(0.001, dist);
            pos[i] = vx * t * scale;
            pos[i + 1] = Math.max(-camHeight, vy * scale);
            pos[i + 2] = vz * t * scale;
          }
        }
      }
      dome.updateVerticesData(VertexBuffer.PositionKind, pos);
    }
    // Position local origin at +camHeight above world groundY so flat floor sits strictly at worldY = -0.12m!
    dome.position.set(0, groundY + camHeight, 0);
    dome.isPickable = false;
    dome.receiveShadows = false;
    dome.alwaysSelectAsActiveMesh = true; // Keeps HDRI background 100% visible in BOTH Perspective & Orthographic views!

    const bgMat = new BackgroundMaterial(`charGroundProjMat_${this.isNightMode ? 'night' : 'day'}`, scene);
    const skyTex = hdrTex.clone();
    skyTex.coordinatesMode = Texture.SKYBOX_MODE;
    bgMat.reflectionTexture = skyTex;
    bgMat.reflectionBlur = 0.025; // Smooth anti-aliased HDRI sky & ground with zero pixelation
    bgMat.enableNoise = false;
    bgMat.shadowLevel = 0;
    // CRITICAL: dome already uses BACKSIDE orientation — keep backFaceCulling=true + disableDepthWrite=true
    // so in Orthographic views the far wall ALWAYS renders BEHIND the character & turntable!
    bgMat.backFaceCulling = true;
    bgMat.disableDepthWrite = true;
    dome.renderingGroupId = 0;
    dome.material = bgMat;
    if (this.camera && this.camera.mode === Camera.ORTHOGRAPHIC_CAMERA) {
      dome.scaling.setAll(0.14);
      dome.position.set(0, 0.96, 0);
    }

    // Grounded Contact Shadow Disc right under the turntable cylinder at Y = -0.118m!
    if (!scene.getMeshByName('turntableGroundContactShadow')) {
      const shadowDisc = MeshBuilder.CreateDisc('turntableGroundContactShadow', { radius: 1.45, tessellation: 48 }, scene);
      shadowDisc.rotation.x = Math.PI * 0.5;
      shadowDisc.position.y = groundY + 0.002;
      shadowDisc.isPickable = false;
      shadowDisc.receiveShadows = false;
      const st = new DynamicTexture('turntableGroundShadowTex', { width: 256, height: 256 }, scene, false);
      const sctx = st.getContext() as unknown as CanvasRenderingContext2D;
      const grad = sctx.createRadialGradient(128, 128, 52, 128, 128, 124);
      grad.addColorStop(0.0, 'rgba(4, 6, 10, 0.72)');
      grad.addColorStop(0.62, 'rgba(4, 6, 10, 0.42)');
      grad.addColorStop(1.0, 'rgba(4, 6, 10, 0.0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 256, 256);
      st.hasAlpha = true;
      st.update(false);
      const sm = new StandardMaterial('turntableGroundShadowMat', scene);
      sm.diffuseTexture = st;
      sm.opacityTexture = st;
      sm.emissiveColor = Color3.Black();
      sm.specularColor = Color3.Black();
      sm.disableLighting = true;
      sm.disableDepthWrite = true;
      shadowDisc.material = sm;
    }

    return dome;
  }

  /** Procedural high-detail Road Asphalt / Tarmac PBR Albedo for the turntable top! */
  private createRoadTarmacTexture(scene: Scene): DynamicTexture {
    const size = 512;
    const tex = new DynamicTexture('turntableRoadTarmacTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#2d3034';
    ctx.fillRect(0, 0, size, size);

    // Organic asphalt aggregate speckles & worn tire-track micro-grain
    let seed = 8821;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 42000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = Math.floor(26 + rand() * 58);
      const r = 0.6 + rand() * 1.4;
      ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
      ctx.fillRect(x, y, r, r);
    }
    // Subtle road mineral aggregate highlights + fine hairline surface cracks
    for (let i = 0; i < 2400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = Math.floor(88 + rand() * 52);
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.55)`;
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    ctx.strokeStyle = 'rgba(18, 20, 22, 0.35)';
    ctx.lineWidth = 1;
    for (let c = 0; c < 6; c++) {
      let cx = rand() * size;
      let cy = rand() * size;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 10; s++) {
        cx += (rand() - 0.5) * 26;
        cy += (rand() - 0.5) * 26;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }
    // Subtle worn dashed road-center lane marking across the tarmac disc!
    ctx.fillStyle = 'rgba(225, 222, 210, 0.32)';
    ctx.fillRect(size * 0.485, size * 0.08, size * 0.03, size * 0.16);
    ctx.fillRect(size * 0.485, size * 0.76, size * 0.03, size * 0.16);

    tex.anisotropicFilteringLevel = 16;
    tex.update(true);
    return tex;
  }

  /** Procedural Concrete Sidewalk Curbstone PBR Albedo for the turntable cylinder side! */
  private createSidewalkCurbTexture(scene: Scene): DynamicTexture {
    const w = 512;
    const h = 128;
    const tex = new DynamicTexture('turntableSidewalkCurbTex', { width: w, height: h }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#c2bfb6');
    g.addColorStop(0.55, '#ada99f');
    g.addColorStop(1, '#7c7870');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Concrete broom-finish sand grit & weathered curb joints
    let seed = 4129;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < 8500; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const v = Math.floor(125 + rand() * 75);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.42)`;
      ctx.fillRect(x, y, 1.5, 1.2);
    }
    // Authentic sidewalk concrete curb expansion joints around the cylinder!
    for (let x = 0; x < w; x += 64) {
      ctx.fillStyle = 'rgba(42, 40, 36, 0.55)';
      ctx.fillRect(x, 0, 2, h);
      ctx.fillStyle = 'rgba(235, 232, 224, 0.35)';
      ctx.fillRect(x + 2, 0, 1.5, h);
    }
    tex.anisotropicFilteringLevel = 16;
    tex.update(true);
    return tex;
  }

  private createMetricStudioGridTexture(scene: Scene, spanMeters: number): DynamicTexture {
    const size = 1024;
    const tex = new DynamicTexture('charStudioMetricGridTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const pxPerM = size / spanMeters;

    // Rich Architectural Calibration Yellow PBR Epoxy/Concrete Studio Floor (alternating subtle 1m × 1m squares!)
    const bg = ctx.createRadialGradient(cx, cy, pxPerM * 0.4, cx, cy, size * 0.54);
    bg.addColorStop(0, '#ecc12b');
    bg.addColorStop(0.55, '#d6a419');
    bg.addColorStop(0.85, '#8f6c12');
    bg.addColorStop(1, '#181510');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Subtle alternating tonal 1m × 1m calibration tiles for unmistakable metric block depth!
    const halfSpan = Math.floor(spanMeters * 0.5);
    for (let gx = -halfSpan; gx < halfSpan; gx++) {
      for (let gz = -halfSpan; gz < halfSpan; gz++) {
        if ((gx + gz) % 2 === 0) {
          ctx.fillStyle = 'rgba(255, 250, 215, 0.08)';
        } else {
          ctx.fillStyle = 'rgba(24, 18, 6, 0.06)';
        }
        ctx.fillRect(cx + gx * pxPerM, cy + gz * pxPerM, pxPerM, pxPerM);
      }
    }

    // 0.25m subtle sub-grid ticks
    ctx.strokeStyle = 'rgba(24, 20, 12, 0.14)';
    ctx.lineWidth = 1;
    for (let m = -spanMeters * 0.5; m <= spanMeters * 0.5; m += 0.25) {
      const p = cx + m * pxPerM;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // Crisp 1.0m × 1.0m dark architectural measurement square lines + crisp white highlight hairlines
    for (let m = -halfSpan; m <= halfSpan; m += 1) {
      const p = cx + m * pxPerM;
      ctx.strokeStyle = 'rgba(20, 18, 12, 0.58)';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 252, 235, 0.35)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(p + 1.5, 0);
      ctx.lineTo(p + 1.5, size);
      ctx.moveTo(0, p + 1.5);
      ctx.lineTo(size, p + 1.5);
      ctx.stroke();
    }

    // Precision corner cross-ticks & "1m × 1m" architectural square badges around central studio blocks!
    ctx.font = 'bold 13px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    for (let gx = -3; gx <= 2; gx++) {
      for (let gz = -3; gz <= 2; gz++) {
        const bx = cx + gx * pxPerM;
        const bz = cy + gz * pxPerM;
        // Corner registration "+" crosshairs
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx - 7, bz);
        ctx.lineTo(bx + 7, bz);
        ctx.moveTo(bx, bz - 7);
        ctx.lineTo(bx, bz + 7);
        ctx.stroke();

        // Crisp "1m × 1m" label in measurement squares surrounding the turntable
        if (Math.abs(gx + 0.5) > 0.7 || Math.abs(gz + 0.5) > 0.7) {
          ctx.fillStyle = 'rgba(20, 18, 12, 0.72)';
          ctx.fillText('1m × 1m', bx + pxPerM * 0.5, bz + pxPerM * 0.54);
        }
      }
    }

    // Crisp hairline concentric radius calibration circles (1.0m, 2.0m, 3.0m)
    for (let rM = 1; rM <= 3; rM++) {
      const rPx = rM * pxPerM;
      ctx.strokeStyle = rM === 1 ? 'rgba(15, 23, 42, 0.78)' : 'rgba(15, 23, 42, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(cx, cy, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Soft outer vignette so the yellow studio floor blends seamlessly into the dark studio backdrop!
    const vig = ctx.createRadialGradient(cx, cy, size * 0.30, cx, cy, size * 0.5);
    vig.addColorStop(0, 'rgba(14, 20, 32, 0)');
    vig.addColorStop(0.75, 'rgba(14, 20, 32, 0.55)');
    vig.addColorStop(1, 'rgba(14, 20, 32, 0.99)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);

    tex.anisotropicFilteringLevel = 16;
    tex.update(true);
    return tex;
  }

  private switchClip(target: 'Idle' | 'Walk'): void {
    this.currentClip = target;
    if (target === 'Walk' && this.walkAnim) {
      this.idleAnim?.stop();
      this.walkAnim.start(true, this.walkSpeedRatio, this.walkAnim.from, this.walkAnim.to, false);
    } else if (this.idleAnim) {
      this.walkAnim?.stop();
      this.idleAnim.start(true, 1.0, this.idleAnim.from, this.idleAnim.to, false);
    }
  }

  private async loadCharacterOnTurntable(spec: CharacterSpec): Promise<void> {
    if (!this.scene || !this.turntableRoot) return;
    const myGen = ++this.loadGeneration;
    if (this.statusEl) this.statusEl.textContent = `Loading ${spec.name}...`;

    // Show clean studio preloader overlay so HDRI + Character GLB reveal together with ZERO staggered pop-in!
    let preloader = this.stageWrap.querySelector<HTMLDivElement>('#charStagePreloader');
    if (!preloader) {
      preloader = document.createElement('div');
      preloader.id = 'charStagePreloader';
      preloader.style.cssText =
        'position:absolute;inset:0;z-index:25;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:#0b1120;color:#e2e8f0;font-size:12px;font-weight:600;transition:opacity 0.25s ease;';
      this.stageWrap.appendChild(preloader);
    }
    preloader.innerHTML = `<div style="width:28px;height:28px;border:3px solid rgba(56,189,248,0.25);border-top-color:#38bdf8;border-radius:999px;animation:spin 0.8s linear infinite"></div><div>Preparing ${spec.name} &amp; Archviz Studio HDRI...</div>`;
    preloader.style.display = 'flex';
    preloader.style.opacity = '1';

    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    for (const m of this.loadedMeshes) {
      this.shadowGen?.removeShadowCaster(m, true);
      m.dispose();
    }
    this.loadedMeshes = [];
    if (this.loadedCharRoot) {
      this.loadedCharRoot.dispose();
      this.loadedCharRoot = null;
    }

    try {
      const result = await SceneLoader.ImportMeshAsync(
        '',
        spec.rootUrl,
        `${spec.fileName}?v=4`,
        this.scene,
        undefined,
        '.glb'
      );
      if (myGen !== this.loadGeneration) {
        for (const ag of result.animationGroups) ag.dispose();
        for (const m of result.meshes) m.dispose();
        return;
      }
      const holder = new TransformNode(`preview_${spec.id}`, this.scene);
      holder.parent = this.turntableRoot;
      this.loadedCharRoot = holder;

      for (const m of result.meshes) {
        if (!m.parent) m.parent = holder;
        // Disable self-shadowing on character face/skin so ZERO shadow-acne artifacts appear, while still casting crisp floor shadows!
        m.receiveShadows = false;
        if (m.getTotalVertices() > 0) {
          m.alwaysSelectAsActiveMesh = true;
          this.shadowGen?.addShadowCaster(m, false);
        }
        // Strictly matte 0-specular calibration for BOTH Alex & Carla (eliminates face shine & skin artifacts!)
        if (m.material instanceof PBRMaterial) {
          m.material.roughness = 1.0;
          m.material.metallic = 0.0;
          m.material.metallicF0Factor = 0.0;
          m.material.environmentIntensity = 0.3;
          m.material.directIntensity = 0.9;
          m.material.specularIntensity = 0.0;
        }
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
        holder.position.y = -minY * sc + (spec.groundOffsetM || 0);
      }

      this.animGroups = result.animationGroups || [];
      for (const ag of this.animGroups) ag.stop();

      this.idleAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('idle')) || this.animGroups[0] || null;
      this.walkAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('walk')) || this.animGroups[1] || null;

      this.currentClip = this.lockedWalkMode && this.walkAnim ? 'Walk' : 'Idle';
      this.switchClip(this.currentClip);

      // Wait for active HDRI cubemap to finish uploading (up to 1.8s max) so background & character reveal together cleanly!
      const activeHdr = this.isNightMode ? this.nightHdrTex : this.dayHdrTex;
      if (activeHdr && !activeHdr.isReady()) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => { if (!done) { done = true; resolve(); } };
          activeHdr.onLoadObservable.addOnce(finish);
          setTimeout(finish, 1800);
        });
      }
      // Render 2 clean frames before dismissing preloader
      this.scene?.render();
      this.scene?.render();
      if (preloader && myGen === this.loadGeneration) {
        preloader.style.opacity = '0';
        setTimeout(() => {
          if (preloader && preloader.style.opacity === '0') preloader.style.display = 'none';
        }, 260);
      }

      const animNames = this.animGroups.map((a) => a.name).join(' • ') || 'Static';
      if (this.statusEl) {
        this.statusEl.textContent = `${spec.name} • Drag to rotate 360° • Clips: ${animNames}`;
      }
    } catch (err) {
      console.warn('[CharacterSelectorPanel] Failed to load character:', err);
      if (this.statusEl) this.statusEl.textContent = `Could not load ${spec.fileName}`;
      if (preloader) preloader.style.display = 'none';
    }
  }
}
