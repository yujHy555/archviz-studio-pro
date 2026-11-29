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
  Mesh,
  PBRMaterial,
  ShaderMaterial,
  Effect,
  DynamicTexture,
  FresnelParameters,
  StandardMaterial,
  SceneLoader,
  TransformNode,
  AnimationGroup,
  AnimationPropertiesOverride,
  AbstractMesh,
  PointLight,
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
  private hologramOverlays: AbstractMesh[] = [];
  private hologramMat: StandardMaterial | null = null;
  private holoBeamCone: Mesh | null = null;
  private holoBeamShader: ShaderMaterial | null = null;
  private holoEmitterLens: Mesh | null = null;
  private holoEmitterMat: StandardMaterial | null = null;
  private holoProjectorLight: PointLight | null = null;
  private holoBurstRemaining = 0; // Immediate 1.4s George Lucas holo materialization on character switch!
  private domeShader: ShaderMaterial | null = null;
  private domePulseLight: PointLight | null = null;
  private fxCycleTime = 28.2; // Fires initial 30s studio showcase ~1.8s after opening, then every 30.0s!
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private resizeObs: ResizeObserver | null = null;

  private visible = false;
  private loadGeneration = 0;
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
        <div class="char-avatar-badge">${c.badge || '🧑'}</div>
        <div class="char-card-info">
          <strong>${c.name}</strong>
          <span>${c.subtitle}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedChar = c;
        this.renderRoster();
        this.holoBurstRemaining = 1.4; // Crisp 1.4s George Lucas hologram materialization on character swap!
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
    key.intensity = 2.05;
    key.diffuse = new Color3(1.0, 0.96, 0.9);
    // Lock shadow frustum & biases strictly so ZERO shadow-line flashing ever occurs while walking!
    key.autoCalcShadowZBounds = false;
    key.shadowMinZ = 1.2;
    key.shadowMaxZ = 13.5;
    key.shadowOrthoScale = 0.08;

    const rim = new DirectionalLight('charStudioRim', new Vector3(0.55, -0.35, -0.75).normalize(), scene);
    rim.position = new Vector3(-3.0, 3.2, 4.0);
    rim.intensity = 1.0;
    rim.diffuse = new Color3(0.55, 0.84, 1.0);

    this.shadowGen = new ShadowGenerator(1024, key);
    this.shadowGen.usePercentageCloserFiltering = true;
    this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadowGen.bias = 0.0009;
    this.shadowGen.normalBias = 0.028;
    this.shadowGen.setDarkness(0.34);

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
      { diameter: 1.74, thickness: 0.0085, tessellation: 72 },
      scene
    );
    ring.position.y = 0.002;
    ring.parent = ttRoot;
    const ringMat = new PBRMaterial('turntableRimMat', scene);
    ringMat.albedoColor = Color3.FromHexString('#38bdf8');
    ringMat.emissiveColor = Color3.FromHexString('#22d3ee');
    ringMat.emissiveIntensity = 0.95;
    ringMat.roughness = 0.2;
    ring.material = ringMat;

    // George Lucas / Star Wars Center Optical Holoprojector Lens + Volumetric Light Beam Cone!
    const emitter = MeshBuilder.CreateDisc('holoEmitterLens', { radius: 0.14, tessellation: 32 }, scene);
    emitter.rotation.x = Math.PI * 0.5;
    emitter.position.y = 0.004;
    emitter.parent = ttRoot;
    emitter.isPickable = false;
    emitter.isVisible = false;
    const emitterMat = new StandardMaterial('holoEmitterLensMat', scene);
    emitterMat.emissiveColor = new Color3(0.72, 0.96, 1.0);
    emitterMat.diffuseColor = Color3.Black();
    emitterMat.specularColor = Color3.Black();
    emitterMat.disableLighting = true;
    emitterMat.disableDepthWrite = true;
    emitterMat.alphaMode = Engine.ALPHA_ADD;
    emitterMat.alpha = 0;
    emitter.material = emitterMat;
    this.holoEmitterLens = emitter;
    this.holoEmitterMat = emitterMat;

    this.registerHoloBeamShader();
    const beamCone = MeshBuilder.CreateCylinder(
      'holoProjectorBeamCone',
      {
        diameterBottom: 0.14,
        diameterTop: 1.92,
        height: 1.66,
        tessellation: 48,
        enclose: false,
        cap: Mesh.NO_CAP,
      },
      scene
    );
    beamCone.position.y = 0.835;
    beamCone.parent = ttRoot;
    beamCone.isPickable = false;
    beamCone.isVisible = false;
    const beamMat = new ShaderMaterial(
      'charHoloBeamMat',
      scene,
      { vertex: 'charHoloBeam', fragment: 'charHoloBeam' },
      {
        attributes: ['position', 'normal', 'uv'],
        uniforms: ['world', 'worldViewProjection', 'uCamPos', 'uIntensity', 'uTime'],
        needAlphaBlending: true,
      }
    );
    beamMat.backFaceCulling = false;
    beamMat.disableDepthWrite = true;
    beamMat.alphaMode = Engine.ALPHA_ADD;
    beamMat.setFloat('uIntensity', 0);
    beamMat.setFloat('uTime', 0);
    beamMat.setVector3('uCamPos', cam.position);
    beamCone.material = beamMat;
    this.holoBeamCone = beamCone;
    this.holoBeamShader = beamMat;

    const projLight = new PointLight('charHoloProjectorLight', new Vector3(0, 0.36, 0), scene);
    projLight.diffuse = new Color3(0.28, 0.88, 1.0);
    projLight.specular = new Color3(0.55, 0.96, 1.0);
    projLight.intensity = 0;
    projLight.range = 4.2;
    this.holoProjectorLight = projLight;

    // Awesome Architectural Yellow PBR Floor with Exact 1m × 1m Calibration Measurement Squares!
    const floor = MeshBuilder.CreateGround(
      'studioBackdropFloor',
      { width: 14, height: 14, subdivisions: 2 },
      scene
    );
    floor.position.y = -0.121;
    floor.receiveShadows = true;
    const gridTex = this.createMetricStudioGridTexture(scene, 14);
    const floorMat = new PBRMaterial('studioFloorMat', scene);
    floorMat.albedoTexture = gridTex;
    floorMat.albedoColor = Color3.White();
    floorMat.roughness = 0.36;
    floorMat.metallic = 0.06;
    floorMat.clearCoat.isEnabled = true;
    floorMat.clearCoat.intensity = 0.28;
    floorMat.clearCoat.roughness = 0.24;
    floor.material = floorMat;

    // Invisible Enclosing Studio Dome with Concentric Cyan Emission Rings (triggers every 30 seconds!)
    this.registerStudioDomeShader();
    const fxDome = MeshBuilder.CreateSphere(
      'studioPizazzDome',
      { diameter: 14.5, segments: 32, sideOrientation: Mesh.BACKSIDE },
      scene
    );
    fxDome.position.y = -0.12;
    fxDome.isPickable = false;
    const domeMat = new ShaderMaterial(
      'studioDomeRingsMat',
      scene,
      { vertex: 'charStudioDome', fragment: 'charStudioDome' },
      {
        attributes: ['position'],
        uniforms: ['worldViewProjection', 'uRingPhase', 'uRingIntensity', 'uTime'],
        needAlphaBlending: true,
      }
    );
    domeMat.backFaceCulling = false;
    domeMat.disableDepthWrite = true;
    domeMat.setFloat('uRingPhase', 0);
    domeMat.setFloat('uRingIntensity', 0);
    domeMat.setFloat('uTime', 0);
    fxDome.material = domeMat;
    this.domeShader = domeMat;

    // Subtle synced cyan studio pulse light driven by the invisible dome emission rings
    const pulseLight = new PointLight('charDomePulseLight', new Vector3(0, 3.2, -1.2), scene);
    pulseLight.diffuse = new Color3(0.22, 0.78, 1.0);
    pulseLight.specular = new Color3(0.35, 0.88, 1.0);
    pulseLight.intensity = 0;
    pulseLight.range = 12;
    this.domePulseLight = pulseLight;

    // George Lucas / Star Wars Translucent Ice-Cyan Hologram Material (1.4s bursts!)
    const holoLineTex = this.createBlueprintHologramTexture(scene);
    const holoMat = new StandardMaterial('charBlueHologramDrapeMat', scene);
    holoMat.diffuseColor = new Color3(0.06, 0.28, 0.42);
    holoMat.emissiveTexture = holoLineTex;
    holoMat.emissiveColor = new Color3(0.38, 0.9, 1.0);
    holoMat.opacityTexture = holoLineTex;
    holoMat.specularColor = Color3.Black();
    holoMat.alpha = 0;
    holoMat.backFaceCulling = true;
    holoMat.disableDepthWrite = true;
    holoMat.alphaMode = Engine.ALPHA_ADD;
    holoMat.emissiveFresnelParameters = new FresnelParameters();
    holoMat.emissiveFresnelParameters.bias = 0.14;
    holoMat.emissiveFresnelParameters.power = 2.6; // Iconic bright ice-cyan Star Wars silhouette rim!
    holoMat.emissiveFresnelParameters.leftColor = new Color3(0.76, 0.98, 1.0);
    holoMat.emissiveFresnelParameters.rightColor = new Color3(0.14, 0.52, 0.72);
    holoMat.opacityFresnelParameters = new FresnelParameters();
    holoMat.opacityFresnelParameters.bias = 0.22;
    holoMat.opacityFresnelParameters.power = 2.2;
    holoMat.opacityFresnelParameters.leftColor = Color3.White();
    holoMat.opacityFresnelParameters.rightColor = new Color3(0.45, 0.45, 0.45);
    this.hologramMat = holoMat;

    let elapsed = 0;
    this.engine.runRenderLoop(() => {
      if (!this.visible || !this.scene) return;
      if (this.stageWrap && this.stageWrap.clientWidth < 20) return;
      const dt = Math.min(0.05, this.engine!.getDeltaTime() / 1000);
      elapsed += dt;
      if (this.spinning && this.turntableRoot) {
        this.turntableRoot.rotation.y += dt * 0.34;
      }

      // 30-Second Continuous Studio Pizazz Loop:
      // [0.0s..2.8s]: Ultra-thin hairline concentric cyan emission rings sweep cleanly down the invisible dome
      // [0.8s..2.2s]: Authentic 1.4-SECOND George Lucas / Star Wars Hologram Projection (beam cone + flickering ice-cyan holo!)
      const PERIOD = 30.0;
      const HOLO_START = 0.8;
      const HOLO_DURATION = 1.4;
      this.fxCycleTime = (this.fxCycleTime + dt) % PERIOD;
      const t = this.fxCycleTime;

      let ringPhase = 0;
      let ringInt = 0;
      if (t >= 0 && t <= 2.8) {
        const u = t / 2.8;
        ringPhase = u;
        ringInt = Math.sin(u * Math.PI);
      }
      if (this.domeShader) {
        this.domeShader.setFloat('uRingPhase', ringPhase);
        this.domeShader.setFloat('uRingIntensity', ringInt);
        this.domeShader.setFloat('uTime', elapsed);
      }
      if (this.domePulseLight) {
        this.domePulseLight.intensity = ringInt * 0.55;
      }

      // Evaluate 1.4s George Lucas Hologram envelope (either 30s cycle OR 1.4s character-switch materialization burst!)
      let holoEnv = 0;
      if (this.holoBurstRemaining > 0) {
        this.holoBurstRemaining = Math.max(0, this.holoBurstRemaining - dt);
        const u = 1 - this.holoBurstRemaining / HOLO_DURATION;
        // Snappy 0.14s projector ignition -> crisp steady plateau -> snappy 0.18s resolve to solid!
        holoEnv = u < 0.1 ? u / 0.1 : u > 0.87 ? (1 - u) / 0.13 : 1.0;
      } else if (t >= HOLO_START && t <= HOLO_START + HOLO_DURATION) {
        const u = (t - HOLO_START) / HOLO_DURATION;
        holoEnv = u < 0.1 ? u / 0.1 : u > 0.87 ? (1 - u) / 0.13 : 1.0;
      }

      // Vintage George Lucas analog holoprojector micro-flicker & subtle transmission flutter!
      const flicker =
        holoEnv > 0.01
          ? 0.84 + 0.12 * Math.sin(elapsed * 54.0) + 0.06 * Math.cos(elapsed * 113.0)
          : 0;
      const holoStrength = Math.max(0, Math.min(1, holoEnv * flicker));

      if (this.hologramMat) {
        this.hologramMat.alpha = holoStrength * 0.72;
        if (holoStrength > 0.01 && this.hologramMat.emissiveTexture instanceof DynamicTexture) {
          this.hologramMat.emissiveTexture.vOffset = (elapsed * 0.65) % 1;
        }
      }
      const showHolo = holoStrength > 0.01;
      for (const hm of this.hologramOverlays) {
        hm.isVisible = showHolo;
      }
      // Briefly turn the real character semi-translucent during the 1.4s hologram so they look genuinely projected!
      const bodyVis = showHolo ? 1.0 - holoEnv * 0.58 : 1.0;
      for (const m of this.loadedMeshes) {
        if (!m.isDisposed()) m.visibility = bodyVis;
      }
      if (this.holoBeamCone && this.holoBeamShader && this.camera) {
        this.holoBeamCone.isVisible = showHolo;
        this.holoBeamShader.setFloat('uIntensity', holoStrength);
        this.holoBeamShader.setFloat('uTime', elapsed);
        this.holoBeamShader.setVector3('uCamPos', this.camera.position);
      }
      if (this.holoEmitterLens && this.holoEmitterMat) {
        this.holoEmitterLens.isVisible = showHolo;
        this.holoEmitterMat.alpha = holoStrength * 0.95;
      }
      if (this.holoProjectorLight) {
        this.holoProjectorLight.intensity = holoStrength * 2.2;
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

  private createBlueprintHologramTexture(scene: Scene): DynamicTexture {
    const size = 256;
    const tex = new DynamicTexture('charBlueprintHoloScanTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, size, size);

    // Classic George Lucas / Star Wars translucent ice-cyan transmission scanlines!
    ctx.fillStyle = 'rgba(56, 200, 245, 0.34)';
    ctx.fillRect(0, 0, size, size);

    // Crisp fine horizontal holographic CRT scanlines
    ctx.fillStyle = 'rgba(195, 246, 255, 0.92)';
    for (let y = 0; y < size; y += 6) {
      ctx.fillRect(0, y, size, 1.2);
    }
    // Subtle dark scanline troughs for authentic Lucasfilm optical transmission contrast
    ctx.fillStyle = 'rgba(4, 24, 42, 0.35)';
    for (let y = 3; y < size; y += 6) {
      ctx.fillRect(0, y, size, 1.4);
    }
    // Bright intermittent horizontal transmission sync pulse band
    const band = ctx.createLinearGradient(0, 96, 0, 128);
    band.addColorStop(0, 'rgba(180, 248, 255, 0)');
    band.addColorStop(0.5, 'rgba(224, 252, 255, 0.55)');
    band.addColorStop(1, 'rgba(180, 248, 255, 0)');
    ctx.fillStyle = band;
    ctx.fillRect(0, 96, size, 32);

    tex.hasAlpha = true;
    tex.uScale = 2;
    tex.vScale = 6;
    tex.update(true);
    return tex;
  }

  private registerHoloBeamShader(): void {
    if (Effect.ShadersStore['charHoloBeamVertexShader']) return;

    Effect.ShadersStore['charHoloBeamVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec3 normal;
      attribute vec2 uv;
      uniform mat4 world;
      uniform mat4 worldViewProjection;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      void main() {
        vec4 wp = world * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(world) * normal);
        vUv = uv;
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;

    Effect.ShadersStore['charHoloBeamFragmentShader'] = `
      precision highp float;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying vec2 vUv;
      uniform vec3 uCamPos;
      uniform float uIntensity;
      uniform float uTime;

      void main() {
        if (uIntensity <= 0.005) discard;
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(uCamPos - vWorldPos);
        // Soft volumetric edge falloff so cone edges feather cleanly like a real optical projector!
        float edgeSoft = pow(abs(dot(N, V)), 1.55);

        // Bright concentrated beam at turntable emitter lens (vUv.y = 0) fading smoothly upward (vUv.y = 1)
        float h = clamp(vUv.y, 0.0, 1.0);
        float verticalFade = pow(1.0 - h, 1.55) * smoothstep(0.0, 0.04, h);

        // Delicate volumetric light rays + fine upward scrolling scanlines
        float angle = vUv.x * 6.2831853;
        float rays = 0.72 + 0.28 * sin(angle * 7.0 + uTime * 1.4) * cos(angle * 11.0 - uTime * 0.9);
        float scan = 0.88 + 0.12 * sin((h * 68.0 - uTime * 14.0) * 3.14159);

        float alpha = edgeSoft * verticalFade * rays * scan * uIntensity * 0.56;
        if (alpha < 0.004) discard;

        // Hot white-cyan core at lens transitioning to iconic Lucasfilm cyan-blue upward!
        vec3 col = mix(vec3(0.24, 0.78, 0.98), vec3(0.86, 0.98, 1.0), pow(1.0 - h, 3.2));
        gl_FragColor = vec4(col, alpha);
      }
    `;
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

  private registerStudioDomeShader(): void {
    if (Effect.ShadersStore['charStudioDomeVertexShader']) return;

    Effect.ShadersStore['charStudioDomeVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;

    Effect.ShadersStore['charStudioDomeFragmentShader'] = `
      precision mediump float;
      varying vec3 vDir;
      uniform float uRingPhase;
      uniform float uRingIntensity;
      uniform float uTime;

      void main() {
        if (uRingIntensity <= 0.004) discard;
        vec3 d = normalize(vDir);
        if (d.y < -0.02) discard;

        float elev = clamp(d.y, 0.0, 1.0);

        // Ultra-thin razor hairline concentric emission circles sweeping cleanly down the invisible dome!
        float sweep = 1.02 - uRingPhase * 1.12;
        float r1 = exp(-pow((elev - (sweep + 0.16)) * 290.0, 2.0));
        float r2 = exp(-pow((elev - (sweep + 0.04)) * 340.0, 2.0)) * 0.8;
        float r3 = exp(-pow((elev - (sweep - 0.08)) * 390.0, 2.0)) * 0.6;
        float r4 = exp(-pow((elev - (sweep - 0.20)) * 440.0, 2.0)) * 0.38;

        // Ultra-fine hairline architectural meridian ticks (only near active ring wave!)
        float azim = atan(d.z, d.x);
        float meridian = pow(max(0.0, cos(azim * 12.0)), 220.0) * 0.24;
        float waveMask = exp(-pow((elev - sweep) * 6.5, 2.0));

        float lines = r1 + r2 + r3 + r4 + meridian * waveMask;
        float horizonFade = smoothstep(-0.02, 0.10, elev);
        float alpha = clamp(lines * uRingIntensity * 0.48 * horizonFade, 0.0, 0.56);
        if (alpha < 0.005) discard;

        vec3 col = mix(vec3(0.18, 0.72, 1.0), vec3(0.8, 0.98, 1.0), clamp(r1 + r2 * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `;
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

    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    for (const m of this.hologramOverlays) m.dispose();
    this.hologramOverlays = [];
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
        `${spec.fileName}?v=3`,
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
        m.receiveShadows = true;
        if (m.getTotalVertices() > 0) {
          m.alwaysSelectAsActiveMesh = true;
          this.shadowGen?.addShadowCaster(m, false);
        }
        this.loadedMeshes.push(m);

        // Create a thin cloned electric-blue Fresnel hologram drape sharing the EXACT live skeleton!
        if (this.hologramMat && m instanceof Mesh && m.getTotalVertices() > 0) {
          const holoClone = m.clone(`${m.name}_holoDrape`, m.parent, true);
          if (holoClone) {
            holoClone.skeleton = m.skeleton;
            holoClone.material = this.hologramMat;
            holoClone.scaling.scaleInPlace(1.008); // Razor-thin 0.8% halo shell draped cleanly over character!
            holoClone.isPickable = false;
            holoClone.receiveShadows = false;
            holoClone.isVisible = false;
            this.hologramOverlays.push(holoClone);
          }
        }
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
