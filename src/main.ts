import './style.css';
import {
  AbstractEngine,
  Scene,
  ArcRotateCamera,
  ArcRotateCameraPointersInput,
  FreeCamera,
  Vector3,
  Matrix,
  Ray,
  PointerEventTypes,
  MeshBuilder,
  LinesMesh,
  Color3,
  PointLight,
  SpotLight,
  HemisphericLight,
  Light,
  GizmoManager,
  Node,
  AbstractMesh,
  Mesh,
  TransformNode,
  HighlightLayer,
  PBRMaterial,
  StandardMaterial,
  Material,
  Texture,
  DynamicTexture,
  RenderTargetTexture,
  Tools,
  SceneLoader,
} from '@babylonjs/core';
import {
  BlueprintDesign,
  RESIDENTIAL_3BED_BLUEPRINT,
  RESIDENTIAL_4BED_DOUBLE_BLUEPRINT,
  CORPORATE_4STOREY_TOWER_BLUEPRINT,
  BLUEPRINT_PRESETS,
  createEmptyPlotBlueprint,
} from './blueprint/BlueprintSchema';
import { BlueprintGenerator, GeneratedArchResult } from './blueprint/BlueprintGenerator';
import { parseCadFloorplanFile } from './blueprint/CadSketchupImporter';
import {
  CadVectorUnderlayStudio,
  CadUnitOverride,
  CadTraceToolMode,
} from './blueprint/CadVectorUnderlayStudio';
import { AssetMaterialManager, PlacedFurnitureItem } from './library/AssetMaterialManager';
import { importColladaFile } from './library/ColladaImporter';
import { HdriSunRig, LightingPresetId, GiMethodId, ViewportShadingMode, CinemaLookId } from './lighting/HdriSunRig';
import { IesLightSystem, IES_LIGHT_LIBRARY, PlacedIesLight } from './lighting/IesLightSystem';
import { ExteriorFoliageSystem } from './environment/ExteriorFoliageSystem';
import { DynamicSkyCloudsSystem, CloudPresetId, SkyVisibilityMode } from './environment/DynamicSkyCloudsSystem';
import { CloudNineWeatherSystem, WeatherModeId, RoofExclusionZone } from './environment/CloudNineWeatherSystem';
import {
  MapNgTerrainSystem,
  TerrainSculptMode,
  TerrainPaintMaterialId,
} from './terrain/MapNgTerrainSystem';
import { HorizonBackdropSystem, HorizonBackdropPreset } from './environment/HorizonBackdropSystem';
import { SuperDuperHorizonsSystem } from './environment/SuperDuperHorizonsSystem';
import { AerialHeroCloudSystem } from './environment/AerialHeroCloudSystem';
import { ArchInkPostProcessSystem, ArchInkMode } from './rendering/ArchInkPostProcess';
import { Lush3DGrassSystem, GrassExclusionRect } from './environment/Lush3DGrassSystem';
import { SuperDuperGrassPainterSystem } from './environment/SuperDuperGrassPainterSystem';
import { AmbientBirdsSystem, BirdBehaviorPreset, BirdAnimationPreset } from './environment/AmbientBirdsSystem';
import { SuperDuperMaterialSystem, SuperDuperMaterialKind } from './materials/SuperDuperMaterialSystem';
import { SuperDuperPoolSystem } from './materials/SuperDuperPoolSystem';
import { SuperDuperFlowerBedSystem, SerializedFlowerBed } from './materials/SuperDuperFlowerBedSystem';
import { SuperDuperSmartEdgeSystem, SuperDuperSmartEdgeParams } from './materials/SuperDuperSmartEdgeSystem';
import { ScatterBrushSystem } from './viewport/ScatterBrushSystem';
import { GuidedBakingEngine } from './baking/GuidedBakingEngine';
import { BakingRoomUvEditor, UvBackdropMode } from './baking/BakingRoomUvEditor';
import { exportSelectedModelAsZip, ModelExportFormatId } from './export/ModelExportPieZip';
import {
  ExportStudioConfig,
  ExportWalkthroughPayload,
  collectScopedSceneMeshes,
  buildPlayableVercelGameFiles,
  downloadPlayableGameZip,
  exportFullScene3D,
  uint8ToBase64,
} from './export/ExportStudioBuilder';
import { BlueprintOverlayRenderer } from './viewport/BlueprintOverlayRenderer';
import { BlenderNavGizmo, OrthoSnapView } from './viewport/BlenderNavGizmo';
import { InteractiveSurfacePlacer } from './viewport/InteractiveSurfacePlacer';
import { TourMinimap } from './viewport/TourMinimap';
import { CharacterSelectorPanel, CharacterSpec, CHARACTER_ROSTER } from './viewport/CharacterSelectorPanel';
import { ThirdPersonCharacterController } from './viewport/ThirdPersonCharacterController';
import { CameraDirectorSystem } from './viewport/CameraDirectorSystem';
import { PlayerSpawnAndNpcSystem, NpcSplinePresetId } from './viewport/PlayerSpawnAndNpcSystem';
import { InteractiveElevatorController, ElevatorHudSnapshot } from './viewport/InteractiveElevatorController';
import { ProjectHistoryManager, ProjectSnapshot } from './project/ProjectHistoryManager';
import { CubeGridTool, CubeGridHudState } from './modeling/CubeGridTool';
import {
  createStudioEngine,
  StudioEngineResult,
  GraphicsBackendId,
  setPreferredGraphicsBackend,
} from './engine/StudioEngineFactory';

type GizmoMode = 'select' | 'move' | 'rotate' | 'scale';

interface ArchvizDesktopBridge {
  isDesktop?: boolean;
  platform?: string;
  reportBootProgress?: (pct: number, status: string) => void;
  notifyStudioReady?: () => void;
  getGpuInfo?: () => Promise<{ ok: boolean; bridgeUrl?: string }>;
  openCustomModelsFolder?: () => Promise<boolean>;
  listCustomModels?: () => Promise<Array<{ id: string; name: string; rootUrl: string; fileName: string; skpPath?: string }>>;
  saveProjectFile?: (opts: {
    json: string;
    suggestedName: string;
    existingPath?: string | null;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  openProjectFile?: () => Promise<{ canceled: boolean; filePath?: string; json?: string }>;
  saveBinaryFile?: (opts: {
    base64: string;
    defaultName: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  revealInExplorer?: (filePath: string) => Promise<boolean>;
  openExternalUrl?: (url: string) => Promise<boolean>;
  switchRenderBackend?: (backend: GraphicsBackendId) => Promise<{ ok: boolean; relaunching?: boolean }>;
  exportGithubVercelProject?: (opts: {
    slug: string;
    files: Array<{ path: string; base64: string }>;
    githubRepoUrl?: string;
    branch?: string;
    commitMessage?: string;
    autoPush?: boolean;
  }) => Promise<{ ok: boolean; exportDir?: string; fileCount?: number; pushed?: boolean; gitStatus?: string; vercelImportUrl?: string; error?: string }>;
  getPathForFile?: (file: File) => string;
  importSketchupFile?: (
    skpPath: string,
    mode?: 'building' | 'mesh' | 'library'
  ) => Promise<{ ok: boolean; glbUrl?: string; rootUrl?: string; fileName?: string; name?: string; sizeBytes?: number; error?: string }>;
  onMenuAction?: (cb: (action: string) => void) => void;
}

class ArchvizStudioProApp {
  private engine: AbstractEngine;
  private graphicsBackend: GraphicsBackendId;
  private gpuDisplayName: string;
  private scene: Scene;
  private canvas: HTMLCanvasElement;
  private orbitCam: ArcRotateCamera;
  private walkCam: FreeCamera;

  private sunRig: HdriSunRig;
  private iesSystem: IesLightSystem;
  private foliageSystem: ExteriorFoliageSystem;
  private skyClouds: DynamicSkyCloudsSystem;
  private cloudNineWeather!: CloudNineWeatherSystem;
  private cloudNineSplashShown = false;
  private lastAutoNightLights: boolean | null = null;
  private lastVercelDeployUrl = 'https://vercel.com/new';
  private resizeRafId = 0;
  private resizeCommitTimer: number | null = null;
  private lastAppliedCanvasW = 0;
  private superResPreset: 'off' | 'low' | 'medium' | 'balanced' | 'high' | 'ultra' = 'off';
  private superResSharpness = 0.50;
  private lastAppliedCanvasH = 0;
  private matMgr: AssetMaterialManager;
  private bpGen: BlueprintGenerator;
  private bakingEngine: GuidedBakingEngine;
  private uvEditor!: BakingRoomUvEditor;
  private bakingSplashShown = false;
  private exportPieOpen = false;
  private rmbDownPos: { x: number; y: number } | null = null;
  private bpOverlay: BlueprintOverlayRenderer;
  private navGizmo: BlenderNavGizmo;
  private surfacePlacer: InteractiveSurfacePlacer;
  private lastPlacementHudHtml: string | null = null;
  private placementHoverRaf = 0;
  private pendingHoverPick: { x: number; y: number; shift: boolean; mode: 'place' | 'drag' } | null = null;
  private lastHoverPickPos = { x: -999, y: -999 };
  private cubeGrid: CubeGridTool;
  private tourMinimap: TourMinimap;
  private charSelector!: CharacterSelectorPanel;
  private charController!: ThirdPersonCharacterController;
  private spawnNpcSys!: PlayerSpawnAndNpcSystem;
  private spawnPlotMode: 'none' | 'playerSpawn' | 'npcPath' = 'none';
  private camDirector!: CameraDirectorSystem;
  private elevatorCtrl!: InteractiveElevatorController;
  private usePlayerInTour = false;
  private gameViewActive = false;
  private camDirPlotMode: 'none' | 'waypoint' | 'zone' = 'none';
  private loadGeneration = 0;
  private gizmoMgr: GizmoManager;
  private minimapVisible = false;
  private dragActiveName = '';
  private pendingDragPayload: {
    type: 'material' | 'model' | 'ies';
    id: string;
    name: string;
    thumb?: string;
    category?: string;
  } | null = null;
  private cadModelCategory = 'All';
  private progressHideTimer: number | null = null;
  private readonly defaultCollapsedOutliner = [
    'IES Photometric Lights',
    'Furniture, Plants & Tech',
    'Storey Floors & Slabs',
    'Architectural Shell & Exterior',
  ];
  private collapsedOutlinerGroups = new Set<string>([
    'IES Photometric Lights',
    'Furniture, Plants & Tech',
    'Storey Floors & Slabs',
    'Architectural Shell & Exterior',
  ]);
  private highlightLayer: HighlightLayer;
  private groundPlaneSelectionBorder: LinesMesh | null = null;
  private historyMgr: ProjectHistoryManager;

  private activeResult: GeneratedArchResult | null = null;
  private activeDesign: BlueprintDesign = RESIDENTIAL_4BED_DOUBLE_BLUEPRINT;
  private activeStorey: number | 'all' = 'all';
  private explodedStoreys = false;

  private selectedFurniture: PlacedFurnitureItem | null = null;
  private selectedIesLight: PlacedIesLight | null = null;
  private selectedNode: Node | null = null;
  private lockedMeshIds = new Set<number>();
  private meshMaterialOverrides: Record<string, string> = {};
  private hiddenArchMeshNames = new Set<string>();
  private archDefaultMaterials = new Map<string, Material | null>();
  private isRestoringSnapshot = false;
  private undoInProgress = false;
  private quickUndoStack: Array<{ label: string; undo: () => void; redo: () => void }> = [];
  private quickRedoStack: Array<{ label: string; undo: () => void; redo: () => void }> = [];

  private camGlide: {
    startPos: Vector3;
    endPos: Vector3;
    startLook: Vector3;
    endLook: Vector3;
    t: number;
    dur: number;
  } | null = null;
  private orbitGlide: {
    startTarget: Vector3;
    endTarget: Vector3;
    startRadius: number;
    endRadius: number;
    t: number;
    dur: number;
  } | null = null;
  private activeRoomStopIdx = -1;
  private treeWindTime = 0;
  private pointerDownPos: { x: number; y: number } | null = null;
  private customPanning = false;
  private customPanMoved = false;
  private customPanStart = { x: 0, y: 0 };
  private lastPanPos = { x: 0, y: 0 };

  private gizmoMode: GizmoMode = 'select';
  private snapEnabled = true;
  private snapMode: 'both' | 'grid' | 'vertices' | 'none' = 'both';
  private snapGridM = 0.25;
  private multiSelectedNodes: (AbstractMesh | TransformNode)[] = [];
  private activeModelCategory = 'All';

  private splitPct = 42;
  private dollhouseActive = false;
  private measureMode = false;
  private measureStart: Vector3 | null = null;
  private measureLine: LinesMesh | null = null;
  private autoTourPlaying = false;
  private tourTime = 0;
  private activeProjectFilePath: string | null = null;
  private isRecordingTour = false;
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private timeCycleIndex = 0;
  private initialBootComplete = false;
  private lastInteriorShadowStorey = 0;
  private lastFpsDomUpdate = 0;
  private lastDoorPillHtml = '';
  private lastTvPillHtml = '';
  private globalAudioMuted = false;
  private floorPieOpen = false;
  private activeFloorPieMatId = 'travertine_marble';
  private cubeGridSelectMode = false;
  private cubeGridDoorIds: string[] = [];
  private solidObstacleCache: Array<{ minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }> = [];
  private solidObstacleCacheTime = 0;
  private terrainSystem!: MapNgTerrainSystem;
  private horizonBackdrop!: HorizonBackdropSystem;
  private superDuperHorizons!: SuperDuperHorizonsSystem;
  private lushGrass!: Lush3DGrassSystem;
  private realGrassPainter!: SuperDuperGrassPainterSystem;
  private aerialHeroClouds!: AerialHeroCloudSystem;
  private archInkPostProcess!: ArchInkPostProcessSystem;
  private shopStudioLights: Light[] = [];
  private isShopFitterScene = false;
  private activeTemplateId: 'villa_solis' | 'shop_fitter' = 'villa_solis';
  private activeShopLightingMood: 'daylight' | 'boutique' | 'commercial' | 'showcase' | 'gallery' | 'luxury' = 'daylight';
  private lightPortalMeshNames = new Set<string>();
  private emissiveLightEntries = new Map<string, { hex: string; intensity: number; range: number; fakeOnly: boolean; lights: PointLight[] }>();
  private texPreviewCache = new WeakMap<Texture, string>();
  private shopInteriorBounds = { minX: -7.6, maxX: 7.4, minY: 0.45, maxY: 2.95, minZ: -4.4, maxZ: 5.6 };
  private savedExteriorState: {
    horizonPreset: HorizonBackdropPreset;
    infiniteHorizon: boolean;
    skyCloudsEnabled: boolean;
    heroCloudsEnabled: boolean;
    envIntensity: number;
  } | null = null;
  private macroAntiTileTex: DynamicTexture | null = null;
  private ambientBirds!: AmbientBirdsSystem;
  private superDuperMats!: SuperDuperMaterialSystem;
  private superDuperPools!: SuperDuperPoolSystem;
  private superDuperFlowerBeds!: SuperDuperFlowerBedSystem;
  private superDuperSmartEdge!: SuperDuperSmartEdgeSystem;
  private poolPlaceMode = false;
  private scatterBrush!: ScatterBrushSystem;
  private cadUnderlay!: CadVectorUnderlayStudio;
  private newPlotMode: 'flat' | 'mapng' = 'flat';
  private terrainBrushDragging = false;
  private white1mGridMesh: LinesMesh | null = null;
  private white1mGridVisible = false;

  private getDesktopBridge(): ArchvizDesktopBridge | undefined {
    return (window as unknown as { archvizDesktop?: ArchvizDesktopBridge }).archvizDesktop;
  }

  constructor(engineRes: StudioEngineResult) {
    this.canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
    this.engine = engineRes.engine;
    this.graphicsBackend = engineRes.backend;
    this.gpuDisplayName = engineRes.gpuName;

    // Crisp adaptive HiDPI resolution across 1080p, 1440p, 4K & ultrawide displays!
    this.applyAdaptiveResolution();
    this.scene = new Scene(this.engine);
    (window as unknown as Record<string, unknown>).__archvizScene = this.scene;
    (window as unknown as Record<string, unknown>).__archvizBackend = this.graphicsBackend;
    // High-FPS optimization: skip per-pixel pointer-move scene raypicking when not dragging!
    this.scene.skipPointerMovePicking = true;
    this.scene.skipPointerDownPicking = true;
    this.scene.skipPointerUpPicking = true;

    // Update live Graphics Engine API badge in header & Right Dock selector
    const backendPill = document.getElementById('engineBackendBadge');
    if (backendPill) {
      backendPill.textContent = this.graphicsBackend === 'webgpu' ? '⚡ WEBGPU' : 'WEBGL2';
      backendPill.style.color = this.graphicsBackend === 'webgpu' ? '#6ee7b7' : '#93c5fd';
      backendPill.title = `Active Graphics Engine: ${this.gpuDisplayName}`;
    }
    const selApi = document.getElementById('selGraphicsApi') as HTMLSelectElement | null;
    if (selApi) {
      selApi.value = this.graphicsBackend;
      selApi.addEventListener('change', () => {
        const next = selApi.value === 'webgl2' ? 'webgl2' : 'webgpu';
        if (next === this.graphicsBackend) return;
        setPreferredGraphicsBackend(next);
        this.toast(
          `Switching Render Engine to ${next === 'webgpu' ? '⚡ WebGPU (DirectX 12 / Vulkan)' : 'WebGL2 (Compatibility)'}...`
        );
        // In Standalone Desktop Edition, perform a clean 1s GPU-process relaunch so Dawn (WebGPU DX12)
        // and ANGLE (WebGL2 D3D11) NEVER share stale irradiance/texture state (0% black-building bug!)
        const deskBridge = this.getDesktopBridge();
        if (deskBridge?.switchRenderBackend) {
          setTimeout(() => {
            try {
              this.engine.stopRenderLoop();
              this.scene.dispose();
              this.engine.dispose();
            } catch {}
            void deskBridge.switchRenderBackend!(next);
          }, 120);
          return;
        }
        // Web browser fallback: cleanly shut down swapchain before cache-busted reload
        setTimeout(() => {
          try {
            this.engine.stopRenderLoop();
            this.scene.dispose();
            this.engine.dispose();
          } catch {
            // ignore disposal errors during teardown
          }
          const url = new URL(window.location.href);
          url.searchParams.set('api', next);
          url.searchParams.set('t', String(Date.now()));
          window.location.replace(url.toString());
        }, 120);
      });
    }

    // Wire Super Resolution (FSR Upscaling + RCAS Sharpening) Low -> High Presets
    const selSuperRes = document.getElementById('selSuperResPreset') as HTMLSelectElement | null;
    const slSuperResSharp = document.getElementById('slSuperResSharp') as HTMLInputElement | null;
    const valSuperResSharp = document.getElementById('valSuperResSharp');
    try {
      const savedPreset = localStorage.getItem('archviz_super_res_preset');
      if (savedPreset && ['off', 'low', 'medium', 'balanced', 'high', 'ultra'].includes(savedPreset)) {
        this.superResPreset = savedPreset as typeof this.superResPreset;
      }
      const savedSharp = Number(localStorage.getItem('archviz_super_res_sharpness'));
      if (Number.isFinite(savedSharp) && savedSharp >= 0 && savedSharp <= 1) {
        this.superResSharpness = savedSharp;
      }
    } catch {}
    if (selSuperRes) {
      selSuperRes.value = this.superResPreset;
      selSuperRes.addEventListener('change', () => {
        const v = selSuperRes.value as typeof this.superResPreset;
        this.superResPreset = v;
        try { localStorage.setItem('archviz_super_res_preset', v); } catch {}
        this.applySuperResolution(true);
        const prof = this.getSuperResProfile(v);
        this.toast(`⚡ Super Resolution: ${prof.label}`);
      });
    }
    if (slSuperResSharp) {
      slSuperResSharp.value = String(Math.round(this.superResSharpness * 100));
      if (valSuperResSharp) valSuperResSharp.textContent = `${Math.round(this.superResSharpness * 100)}%`;
      slSuperResSharp.addEventListener('input', () => {
        const pct = Number(slSuperResSharp.value);
        this.superResSharpness = Math.max(0, Math.min(1, pct / 100));
        if (valSuperResSharp) valSuperResSharp.textContent = `${pct}%`;
        try { localStorage.setItem('archviz_super_res_sharpness', String(this.superResSharpness)); } catch {}
        this.applySuperResolution(false);
      });
    }
    setTimeout(() => this.applySuperResolution(true), 300);

    // Surface discrete GPU badge when running inside the Standalone Desktop App
    const desktopBridge = (window as unknown as {
      archvizDesktop?: {
        isDesktop?: boolean;
        platform?: string;
        getGpuInfo?: () => Promise<{ bridgeUrl?: string; renderer?: string }>;
      };
    }).archvizDesktop;
    if (desktopBridge?.isDesktop) {
      const sub = document.getElementById('projectSubtitle');
      const badge = document.createElement('span');
      badge.className = 'desktop-gpu-badge';
      badge.textContent = this.graphicsBackend === 'webgpu' ? '⚡ DESKTOP WEBGPU' : '⚡ DESKTOP GPU';
      badge.title = `Standalone Desktop Mode • ${this.gpuDisplayName}`;
      badge.style.cssText =
        'margin-left:8px;padding:2px 7px;border-radius:4px;font-size:10px;font-weight:700;letter-spacing:0.06em;background:rgba(16,185,129,0.18);border:1px solid rgba(52,211,153,0.5);color:#6ee7b7;vertical-align:middle;';
      sub?.parentElement?.appendChild(badge);
    }

    this.orbitCam = new ArcRotateCamera(
      'studioOrbitCam',
      -Math.PI * 0.32,
      Math.PI * 0.36,
      28,
      new Vector3(0, 2.4, 0),
      this.scene
    );
    // Industry-standard 3D navigation: LMB = Orbit, RMB = Pan, Ctrl+LMB = Pan, Wheel = Zoom (+ MMB/Shift+LMB Pan below!)
    this.orbitCam.attachControl(false, true, 2);
    this.orbitCam.lowerRadiusLimit = 0.55;
    this.orbitCam.upperRadiusLimit = 120;
    this.orbitCam.lowerBetaLimit = 0.06;
    this.orbitCam.upperBetaLimit = Math.PI * 0.485;
    this.orbitCam.wheelDeltaPercentage = 0.045;
    this.orbitCam.useNaturalPinchZoom = true;
    this.orbitCam.inertia = 0.78;
    this.orbitCam.panningInertia = 0.65;
    this.orbitCam.panningSensibility = 65;
    this.orbitCam.angularSensibilityX = 520;
    this.orbitCam.angularSensibilityY = 520;
    this.orbitCam.minZ = 0.14;
    this.orbitCam.maxZ = 4800;

    // Prevent browser context menu on right-click pan & bind industry-standard MMB / Shift+LMB pan
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.bindIndustryMouseNavigation();

    this.walkCam = new FreeCamera('studioWalkCam', new Vector3(-6.4, 1.68, 1.0), this.scene);
    this.walkCam.speed = 0.25;
    this.walkCam.inertia = 0.72;
    this.walkCam.angularSensibility = 2600;
    this.walkCam.minZ = 0.22;
    this.walkCam.maxZ = 4800;
    this.walkCam.keysUp = [87, 38];
    this.walkCam.keysDown = [83, 40];
    this.walkCam.keysLeft = [65, 37];
    this.walkCam.keysRight = [68, 39];

    this.scene.activeCamera = this.orbitCam;

    // Vivid Bubblegum Pink Architectural Selection Outline Layer (bold outer + inner rim glow on all objects!)
    this.highlightLayer = new HighlightLayer('archvizBlueSelectionOutline', this.scene, {
      blurHorizontalSize: 1.55,
      blurVerticalSize: 1.55,
      mainTextureRatio: 1.0,
    });
    this.highlightLayer.innerGlow = true;
    this.highlightLayer.outerGlow = true;

    this.charController = new ThirdPersonCharacterController(this.scene, this.canvas, {
      onRegisterShadows: (meshes) => {
        // Persist character shadow casters across BOTH Sun (outdoor) & Active Interior Key (all storeys)!
        this.sunRig.setPlayerShadowMeshes(meshes);
      },
      onApplyActiveShading: (meshes) => {
        this.sunRig.applyActiveShadingToMeshes(meshes);
      },
      onInteractDoor: (pos) => {
        const nearest = this.bpGen.getNearestDoor(pos, 5.5);
        if (nearest) {
          const opened = this.bpGen.toggleDoor(nearest);
          this.toast(`🚪 ${opened ? 'Opened' : 'Closed'} ${nearest.label}`);
        } else {
          this.toast('Walk closer to any interior or sliding glass door to open/close it');
        }
      },
      onInteractTv: (pos) => {
        const nearTv = this.matMgr.getNearestTv(pos, 5.5);
        if (nearTv) {
          const isOn = this.matMgr.toggleTv(nearTv);
          this.charController.getAudioEngine().playTvPowerSound(isOn);
          this.toast(`📺 ${nearTv.label}: Turned ${isOn ? 'ON' : 'OFF'}`);
        } else {
          this.toast('Walk closer to any OLED TV or Boardroom Screen and press [E] / [X] to toggle it');
        }
      },
      onToggleLights: () => this.toggleWalkthroughLights(),
      onCycleTime: () => this.cycleWalkthroughTimeOfDay(),
      onToggleMinimap: () => this.setMinimapVisible(!this.minimapVisible),
      onGamepadChanged: (connected, name) => {
        const gpBadge = document.getElementById('wtGamepadBadge');
        if (gpBadge) {
          gpBadge.classList.toggle('hidden', !connected);
          gpBadge.title = connected ? `Connected: ${name}` : '';
        }
        if (connected) this.toast(`🎮 Gamepad Connected: ${name}`);
      },
      onViewPerspectiveChanged: (isFirstPerson) => {
        const btn = document.getElementById('btnWtViewMode');
        if (btn) btn.textContent = isFirstPerson ? '👁 [V] 1st Person' : '🎥 [V] 3rd Person';
      },
      shouldIgnoreKeyboard: () => this.charSelector?.hasKeyboardFocus() ?? false,
      getSolidObstacles: () => this.getSolidFurnitureObstacles(),
      getDynamicNpcObstacles: () => this.spawnNpcSys?.getNpcCollisionPositions() || [],
      isFloorWheelOpen: () => this.floorPieOpen,
      onToggleFloorWheel: () => this.setFloorPieOpen(!this.floorPieOpen),
      onFloorWheelStep: (dir) => this.stepFloorPieSlice(dir),
      onFloorWheelConfirm: () => this.confirmActiveFloorPieSlice(),
      getTerrainHeightAt: (x, z) => this.terrainSystem?.getHeightAt(x, z) ?? null,
      getTerrainSlopeDegreesAt: (x, z) => this.terrainSystem?.getSlopeDegreesAt(x, z) ?? 0,
    });

    this.canvas.addEventListener('pointerdown', () => {
      this.charSelector?.clearKeyboardFocus();
    });

    this.sunRig = new HdriSunRig(this.scene);
    this.sunRig.initPostProcessing([this.orbitCam, this.walkCam, this.charController.camera]);

    this.iesSystem = new IesLightSystem(this.scene);
    this.foliageSystem = new ExteriorFoliageSystem(this.scene, this.sunRig.shadowGen);
    this.skyClouds = new DynamicSkyCloudsSystem(this.scene);
    this.cloudNineWeather = new CloudNineWeatherSystem(this.scene);
    this.cloudNineWeather.onLightningPulse = (flash) => {
      this.skyClouds.lightningFlash = flash;
    };
    this.cloudNineWeather.onTimeAdvanced = (hr) => {
      this.sunRig.setTimeOfDay(hr);
      const isNightNow = hr >= 18.25 || hr <= 6.25;
      if (this.lastAutoNightLights !== isNightNow) {
        this.lastAutoNightLights = isNightNow;
        this.sunRig.interiorLightsOn = isNightNow;
        for (const l of this.sunRig.interiorLights) l.setEnabled(isNightNow);
        for (const ies of this.iesSystem.placedLights) ies.light.setEnabled(isNightNow);
      }
      const sl = document.getElementById('slC9Time') as HTMLInputElement | null;
      const val = document.getElementById('valC9Time');
      const hh = Math.floor(hr);
      const mm = Math.floor((hr - hh) * 60);
      if (sl) sl.value = hr.toFixed(1);
      if (val) val.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };
    this.matMgr = new AssetMaterialManager(this.scene, this.sunRig.shadowGen);
    this.bpGen = new BlueprintGenerator(this.scene, this.sunRig.shadowGen, this.matMgr);
    this.bpGen.onDoorToggled = (door, opened) => {
      this.charController.playDoorSound(door.kind, opened);
    };
    this.sunRig.onShadowGeneratorRebuilt = (sg) => {
      this.foliageSystem.setShadowGenerator(sg);
      this.matMgr.setShadowGenerator(sg);
      this.bpGen.setShadowGenerator(sg);
      this.spawnNpcSys?.setShadowGenerator(sg);
    };
    this.sunRig.onShadingModeChanged = (mode) => {
      const cloudsChecked = (document.getElementById('togDynamicClouds') as HTMLInputElement | null)?.checked ?? true;
      this.skyClouds.setEnabled(cloudsChecked && (mode === 'rendered' || mode === 'material'));
    };
    this.bakingEngine = new GuidedBakingEngine(this.scene);
    this.uvEditor = new BakingRoomUvEditor(
      document.getElementById('bakingUvCanvas') as HTMLCanvasElement,
      this.scene
    );
    this.uvEditor.onDiagnosticsChanged = (diag) => {
      const bar = document.getElementById('uvDiagBar');
      if (!bar) return;
      if (!diag) {
        bar.textContent = 'Select any 3D wall, floor, or model in the 3D Viewport to inspect & edit its UVs live • Wheel: Zoom • Drag: Pan';
      } else {
        const oobWarn = diag.outOfBoundsPct > 0 ? ` • ⚠ ${diag.outOfBoundsPct}% outside [0..1]` : ' • ✓ Clean [0..1]';
        bar.textContent = `📐 ${diag.meshName} • ${diag.tris.toLocaleString()} tris • Texel: ~${diag.texelDensityPxPerM} px/m • Coverage: ${diag.coveragePct}%${oobWarn}`;
      }
    };
    this.historyMgr = new ProjectHistoryManager();

    this.bpOverlay = new BlueprintOverlayRenderer(
      document.getElementById('blueprintCanvas') as HTMLCanvasElement
    );
    this.navGizmo = new BlenderNavGizmo(
      document.getElementById('blenderNavGizmo') as HTMLCanvasElement,
      this.orbitCam
    );
    this.surfacePlacer = new InteractiveSurfacePlacer(this.scene, this.matMgr);
    this.terrainSystem = new MapNgTerrainSystem(this.scene, this.sunRig.shadowGen);
    this.terrainSystem.onStrokeUndoReady = (act) => {
      this.quickUndoStack.push(act);
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
    };
    this.horizonBackdrop = new HorizonBackdropSystem(this.scene);
    this.superDuperHorizons = new SuperDuperHorizonsSystem(this.scene, this.horizonBackdrop, this.orbitCam);
    this.superDuperHorizons.getHdriList = () => this.sunRig.hdriLibrary.map((h) => ({ id: h.id, name: h.name }));
    this.superDuperHorizons.getActiveHdriId = () => this.sunRig.activeHdriId;
    this.superDuperHorizons.onSelectHdriId = (id) => {
      const h = this.sunRig.selectHdriById(id);
      if (h) this.toast(`🌅 HDRI Sky → ${h.name}`);
    };
    this.superDuperHorizons.onUploadCustomHdri = (file) => {
      this.sunRig.loadCustomHdriFile(file);
      this.toast(`🌅 Loaded custom HDRI Sky: ${file.name}`);
    };
    this.ambientBirds = new AmbientBirdsSystem(this.scene);
    this.superDuperMats = new SuperDuperMaterialSystem(this.scene);
    this.superDuperPools = new SuperDuperPoolSystem(this.scene, this.matMgr);
    this.superDuperFlowerBeds = new SuperDuperFlowerBedSystem(this.scene, this.superDuperMats, {
      getGroundY: (x, z) => {
        const ty = this.terrainSystem?.getHeightAt(x, z);
        if (ty !== null && ty !== undefined) return ty;
        return this.activeDesign?.isEmptyPlot ? 0 : -0.18;
      },
      onCameraLock: (locked) => {
        if (locked) this.orbitCam.detachControl();
        else this.orbitCam.attachControl(this.canvas, true);
      },
    });
    this.superDuperFlowerBeds.onStatusToast = (msg) => this.toast(msg);
    this.superDuperFlowerBeds.onChanged = () => {
      if (this.superDuperFlowerBeds.getBedIdFromMesh(this.selectedNode as AbstractMesh | null)) {
        this.syncSelectedInspectors();
      }
    };
    this.superDuperFlowerBeds.onSelectBedMesh = (mesh) => {
      const bedId = this.superDuperFlowerBeds.getBedIdFromMesh(mesh);
      const bedRoot = bedId ? this.superDuperFlowerBeds.getBedRoot(bedId) : null;
      if (bedId && bedRoot) {
        this.superDuperFlowerBeds.setSelectedBed(bedId);
        this.multiSelectedNodes = [bedRoot];
        this.selectedFurniture = null;
        this.selectedIesLight = null;
        this.selectedNode = bedRoot;
        this.updateSelectionBar();
        this.syncSelectedInspectors();
      }
    };
    this.superDuperSmartEdge = new SuperDuperSmartEdgeSystem(this.scene);
    this.superDuperSmartEdge.onChanged = () => this.syncSelectedInspectors();
    this.superDuperPools.onCarveTerrain = (cx, cz, w, l, d, surfY, copingW) => {
      const cW = copingW ?? 0.42;
      this.terrainSystem?.carveRectPit(cx, cz, w, l, d, surfY, cW);
      this.realGrassPainter?.eraseClumpsInRect(cx, cz, w * 0.5 + cW + 0.14, l * 0.5 + cW + 0.14);
    };
    this.lushGrass = new Lush3DGrassSystem(this.scene);
    this.lushGrass.sampleGroundY = (x, z) => {
      const ty = this.terrainSystem?.getHeightAt(x, z);
      if (ty !== null && ty !== undefined) return ty;
      return this.activeDesign?.isEmptyPlot ? 0 : -0.19;
    };
    this.lushGrass.sampleGroundNormal = (x, z) => this.terrainSystem?.getNormalAt(x, z) ?? Vector3.Up();
    this.realGrassPainter = new SuperDuperGrassPainterSystem(this.scene, this.sunRig.shadowGen);
    this.realGrassPainter.isPointExcluded = (x, z) => this.superDuperPools.isPointInsideAnyPool(x, z, 0.12);
    this.realGrassPainter.onCameraLock = (locked) => {
      if (locked) this.orbitCam.detachControl();
      else this.orbitCam.attachControl(this.canvas, true);
    };
    this.realGrassPainter.onStatusToast = (msg) => this.toast(msg);
    this.realGrassPainter.onActiveChanged = (on) => {
      document.getElementById('btnRealGrassPainter')?.classList.toggle('active', on);
    };
    this.aerialHeroClouds = new AerialHeroCloudSystem(this.scene, this.sunRig.shadowGen);
    this.archInkPostProcess = new ArchInkPostProcessSystem(this.scene, [this.orbitCam, this.walkCam, this.charController.camera], () => {
      return [...this.charController.getPlayerMeshes()];
    });
    this.scatterBrush = new ScatterBrushSystem(this.scene, this.matMgr);
    this.scatterBrush.sampleGroundY = (x, z) => {
      const ty = this.terrainSystem?.getHeightAt(x, z);
      if (ty !== null && ty !== undefined) return ty;
      return this.activeDesign?.isEmptyPlot ? 0 : -0.18;
    };
    this.scatterBrush.sampleGroundNormal = (x, z) => this.terrainSystem?.getNormalAt(x, z) ?? Vector3.Up();
    this.scatterBrush.onItemsScattered = (items) => {
      for (const it of items) {
        this.sunRig.registerInteriorShadowObject(it.meshes, 0);
        this.sunRig.applyActiveShadingToMeshes(it.meshes);
      }
      this.renderOutlinerTree();
      this.syncBlueprintOverlayCanvas();
      this.recordUndoState();
    };
    this.cadUnderlay = new CadVectorUnderlayStudio(this.scene, this.matMgr, this.sunRig.shadowGen);
    this.cadUnderlay.onGeometryChanged = () => {
      this.charController?.refreshArchitectureCache();
      this.renderOutlinerTree();
    };
    this.terrainSystem.onTerrainChanged = () => {
      this.charController?.refreshArchitectureCache();
      this.spawnNpcSys?.refreshAllSplinesToGround();
    };
    this.surfacePlacer.getTerrainHeightAt = (x, z) => this.terrainSystem?.getHeightAt(x, z) ?? null;
    this.surfacePlacer.getTerrainNormalAt = (x, z) => this.terrainSystem?.getNormalAt(x, z) ?? Vector3.Up();

    this.cubeGrid = new CubeGridTool(this.scene, this.matMgr, this.sunRig.shadowGen);
    this.cubeGrid.onStateChanged = (st) => {
      this.syncCubeGridHud(st);
      this.syncUndoRedoButtons();
    };
    this.cubeGrid.onGeometryRebuilt = (meshes) => {
      this.sunRig.applyActiveShadingToMeshes(meshes, true);
      this.charController?.refreshArchitectureCache();
      this.syncWeatherRoofExclusionZones();
      this.renderOutlinerTree();
    };
    this.cubeGrid.onCleared = () => {
      for (const id of this.cubeGridDoorIds) {
        this.bpGen.unregisterExternalInteractiveDoor(id);
      }
      this.cubeGridDoorIds = [];
      this.charController?.refreshArchitectureCache();
    };
    this.tourMinimap = new TourMinimap(document.getElementById('tourMinimapCanvas') as HTMLCanvasElement);
    this.tourMinimap.onNavigate = (hit) => {
      if (hit.kind === 'stop' && hit.stopIdx !== undefined) {
        this.autoTourPlaying = false;
        this.jumpToRoomStop(hit.stopIdx);
      } else {
        this.autoTourPlaying = false;
        this.glideWalkCameraToPoint(hit.worldX, hit.worldZ, hit.storey, hit.label);
      }
    };

    // Built-in App Model Library browser inside the CAD split pane (search + category filters)
    document.getElementById('cadModelSearch')?.addEventListener('input', () => this.renderCadModelLibraryUI());
    document.querySelectorAll<HTMLButtonElement>('#cadModelCatRow .wh-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#cadModelCatRow .wh-cat-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.cadModelCategory = btn.dataset.cadcat || 'All';
        this.renderCadModelLibraryUI();
      });
    });

    // Character Selector Turntable Studio Tab (Mixamo Rigged + Blender 3D Nav Gizmo!)
    this.charSelector = new CharacterSelectorPanel(document.getElementById('cadCharacterPane') as HTMLElement);
    this.charSelector.onUsePlayerForTour = (spec, enabled) => {
      void this.setPlayerTourMode(spec, enabled);
    };
    this.charSelector.onCharacterChanged = (spec) => {
      void this.spawnNpcSys?.setSelectedPlayerCharacter(spec);
    };

    // Player Spawn Point (Live 3rd-Person Character Preview) + Background NPC Spline Loop System!
    this.spawnNpcSys = new PlayerSpawnAndNpcSystem(this.scene, this.sunRig.shadowGen);
    this.spawnNpcSys.sampleGroundY = (x, y, z) => {
      const ray = new Ray(new Vector3(x, y, z), new Vector3(0, -1, 0), 16.0);
      const hit = this.scene.pickWithRay(ray, (m) => {
        if (!m || !m.isVisible || !m.isPickable || m.isDisposed()) return false;
        const ln = m.name.toLowerCase();
        if (
          ln.includes('skybox') ||
          ln.includes('cloud') ||
          ln.includes('gizmo') ||
          ln.includes('spawn') ||
          ln.includes('npc') ||
          ln.includes('camdir') ||
          ln.includes('placement') ||
          ln.includes('holo')
        ) {
          return false;
        }
        return true;
      });
      const rayY = hit && hit.hit && hit.pickedPoint ? hit.pickedPoint.y : null;
      const terrY = this.terrainSystem?.getHeightAt(x, z) ?? null;
      if (rayY !== null && terrY !== null) return Math.max(rayY, terrY);
      return rayY ?? terrY;
    };
    this.spawnNpcSys.onChanged = () => this.renderSpawnAndNpcUI();

    // Camera Director — App & Game Camera Settings + Interactive 3D Spline Path & Zone Plotter!
    this.camDirector = new CameraDirectorSystem(this.scene);
    this.camDirector.onZoneChanged = (zone) => {
      if (zone) {
        this.setArchitecturalLens(zone.lensMm);
        this.charController.followDistance = zone.followDistM;
        this.toast(`🎯 Entered ${zone.label} (${zone.lensMm}mm • ${zone.followDistM.toFixed(1)}m)`);
      }
    };
    this.camDirector.onSplineStateChanged = (playing) => {
      const btn = document.getElementById('btnCamDirPlaySpline');
      if (btn) btn.textContent = playing ? '⏹ Stop Spline Tour' : '▶ Preview Spline in Game View';
      const gvBtn = document.getElementById('btnGameSpline');
      if (gvBtn) gvBtn.classList.toggle('active', playing);
    };

    // Next-Gen Corporate Tower Interactive Luxury Elevator System (Call Zones + Auto-Doors + Muzak + Floor Popup!)
    this.elevatorCtrl = new InteractiveElevatorController(this.charController.getAudioEngine());
    this.elevatorCtrl.onHudChanged = (snap) => this.renderElevatorHud(snap);
    this.elevatorCtrl.onFloorArrived = (storey) => {
      this.lastInteriorShadowStorey = storey;
      this.sunRig.setActiveInteriorShadowStorey(storey);
      this.toast(`🛗 Arrived at Level ${storey}`);
    };
    window.addEventListener('keydown', (e) => {
      if (!this.charController.active) return;
      if (!this.elevatorCtrl.playerInsideCabin && !this.elevatorCtrl.playerInCallZone) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key >= '1' && e.key <= '4') {
        const floorIdx = parseInt(e.key, 10) - 1;
        this.elevatorCtrl.requestFloor(floorIdx);
      }
    });

    this.initWebPasswordGate();
    this.bindTerrainAndFoundationUI();
    this.bindCadUnderlayStudioUI();

    this.gizmoMgr = new GizmoManager(this.scene);
    this.gizmoMgr.usePointerToAttachGizmos = false;
    this.gizmoMgr.clearGizmoOnEmptyPointerEvent = false;
    this.setGizmoMode('select');

    this.bpOverlay.onSelectFurniture = (item) => this.selectFurnitureItem(item);
    this.bpOverlay.onFurnitureMoved = (item) => {
      this.toast(
        `CAD Snapped "${item.name}" → X: ${item.root.position.x.toFixed(2)}m, Z: ${item.root.position.z.toFixed(2)}m`
      );
      this.recordUndoState();
    };
    this.navGizmo.onSnapView = (view, isOrtho) => {
      this.switchToOrbit();
      const btn = document.getElementById('btnToggleOrtho');
      if (btn) {
        btn.textContent = isOrtho ? 'Ortho' : 'Persp';
        btn.classList.toggle('active', isOrtho);
      }
      this.toast(`Snapped to ${view.toUpperCase()} (${isOrtho ? 'Orthographic' : 'Perspective'})`);
    };

    this.bindSideDockResizers();
    this.bindSplitSlider();
    this.applyAdaptiveSplitLayout(this.splitPct);
    this.bindDragAndDrop();
    this.bindViewportPointer();
    this.bindKeyboardShortcuts();
    this.bindUI();
    this.connectBlenderLiveBridge();
    void this.bootStudio();

    this.engine.runRenderLoop(() => {
      this.tickLoop();
      this.scene.render();
      this.navGizmo.render();
    });

    window.addEventListener('resize', () => this.scheduleResponsiveResize(false));
    // Single coalesced ResizeObserver guarantees silky-fast 60-120Hz window & panel resizing with ZERO GPU swapchain stalls!
    if (typeof ResizeObserver !== 'undefined') {
      const vpStage = document.getElementById('viewportStage');
      const splitLayer = document.getElementById('blueprintSplitLayer');
      const ro = new ResizeObserver(() => this.scheduleResponsiveResize(false));
      if (vpStage) ro.observe(vpStage);
      if (splitLayer) ro.observe(splitLayer);
    }
    window.addEventListener('orientationchange', () => {
      setTimeout(() => this.scheduleResponsiveResize(true), 140);
    });
  }

  private bindIndustryMouseNavigation(): void {
    // Support Blender/Maya/Unreal MMB drag pan & Shift+LMB drag pan alongside native LMB Orbit, RMB Pan & Wheel Zoom!
    this.canvas.addEventListener('pointerdown', (e) => {
      this.orbitGlide = null;
      if (this.scene.activeCamera !== this.orbitCam) return;
      if (e.button === 1 || (e.button === 0 && e.shiftKey && !this.surfacePlacer.isPlacing())) {
        e.preventDefault();
        this.customPanning = true;
        this.customPanMoved = false;
        this.customPanStart = { x: e.clientX, y: e.clientY };
        this.lastPanPos = { x: e.clientX, y: e.clientY };
        this.canvas.setPointerCapture(e.pointerId);
      }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.customPanning || this.scene.activeCamera !== this.orbitCam) return;
      if (!this.customPanMoved && Math.hypot(e.clientX - this.customPanStart.x, e.clientY - this.customPanStart.y) < 6) {
        return;
      }
      this.customPanMoved = true;
      const dx = e.clientX - this.lastPanPos.x;
      const dy = e.clientY - this.lastPanPos.y;
      this.lastPanPos = { x: e.clientX, y: e.clientY };

      const speed = Math.max(0.0025, this.orbitCam.radius * 0.00145);
      const forward = this.orbitCam.getTarget().subtract(this.orbitCam.position).normalize();
      const right = Vector3.Cross(Vector3.Up(), forward).normalize();
      const up = Vector3.Cross(forward, right).normalize();

      const delta = right.scale(-dx * speed).add(up.scale(dy * speed));
      this.orbitCam.target.addInPlace(delta);
    });
    const endPan = () => {
      this.customPanning = false;
    };
    this.canvas.addEventListener('pointerup', endPan);
    this.canvas.addEventListener('pointercancel', endPan);
  }

  /** Registers exact covered building, garage & CubeGrid roof boxes so rain & snow NEVER pass through roofs indoors! */
  private syncWeatherRoofExclusionZones(): void {
    const zones: RoofExclusionZone[] = [];
    if (this.activeDesign && !this.activeDesign.isEmptyPlot) {
      const hw = this.activeDesign.widthM * 0.5 + 0.35;
      const hd = this.activeDesign.depthM * 0.5 + 0.35;
      const roofY = this.activeDesign.storeyCount * this.activeDesign.storeyHeightM + 0.35;
      zones.push({ minX: -hw, maxX: hw, minZ: -hd, maxZ: hd, roofY });
      if (this.activeDesign.hasGarage) {
        // Cover adjacent attached garage wing as well
        zones.push({
          minX: -hw - 7.4,
          maxX: -hw + 0.5,
          minZ: -hd,
          maxZ: hd * 0.35,
          roofY: this.activeDesign.storeyHeightM + 0.35,
        });
      }
    }
    // Also exclude rain/snow inside any roofed CubeGrid rooms the user builds!
    const cgBounds = this.cubeGrid?.getStructureWorldBounds();
    if (cgBounds && cgBounds.max.y - cgBounds.min.y > 2.2) {
      zones.push({
        minX: cgBounds.min.x,
        maxX: cgBounds.max.x,
        minZ: cgBounds.min.z,
        maxZ: cgBounds.max.z,
        roofY: cgBounds.max.y + 0.12,
      });
    }
    this.cloudNineWeather?.setRoofExclusionZones(zones);
  }

  private getSolidFurnitureObstacles(): Array<{
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  }> {
    const now = performance.now();
    // Refresh world bounding boxes every 180ms (fast, catches moved/newly-placed furniture cleanly!)
    if (now - this.solidObstacleCacheTime < 180 && this.solidObstacleCache.length > 0) {
      return this.solidObstacleCache;
    }
    this.solidObstacleCacheTime = now;
    const out: Array<{ minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }> = [];
    for (const item of this.matMgr.placedModels) {
      if (!item.visible) continue;
      const lid = item.modelId.toLowerCase();
      // Curtains ARE solid blockers (players cannot walk through curtains); only skip flat rugs & overhead umbrella canopy!
      if (lid.includes('umbrella') || lid.includes('rug') || lid.includes('carpet')) continue;
      item.root.computeWorldMatrix(true);
      const b = item.root.getHierarchyBoundingVectors(true);
      if (!Number.isFinite(b.min.x) || !Number.isFinite(b.max.x)) continue;
      // Ignore very thin flat floor mats (< 14cm tall)
      if (b.max.y - b.min.y < 0.14) continue;
      // Trees & foliage: collide ONLY with the narrow 0.32m trunk core so players can walk freely under branches/canopies!
      if (
        lid.includes('tree') ||
        lid.includes('palm') ||
        lid.includes('jacaranda') ||
        lid.includes('olive') ||
        lid.includes('plant') ||
        lid.includes('bush') ||
        lid.includes('shrub')
      ) {
        const cx = (b.min.x + b.max.x) * 0.5;
        const cz = (b.min.z + b.max.z) * 0.5;
        const trunkR = 0.30;
        out.push({ minX: cx - trunkR, maxX: cx + trunkR, minY: b.min.y, maxY: b.min.y + 2.2, minZ: cz - trunkR, maxZ: cz + trunkR });
        continue;
      }
      // Slight 4cm inward inset so walking around furniture corners feels crisp and generous without clipping!
      const inset = 0.04;
      const minX = b.min.x + inset;
      const maxX = b.max.x - inset;
      const minZ = b.min.z + inset;
      const maxZ = b.max.z - inset;
      if (maxX <= minX || maxZ <= minZ) continue;
      out.push({ minX, maxX, minY: b.min.y, maxY: b.max.y, minZ, maxZ });
    }
    // Include all Super Duper Flower Beds so the 3rd-person player physically collides with railway sleeper borders!
    if (this.superDuperFlowerBeds) {
      for (const fb of this.superDuperFlowerBeds.getCollisionBoxes()) {
        out.push(fb);
      }
    }
    this.solidObstacleCache = out;
    return out;
  }

  /**
   * Coalesced, ultra-responsive window & panel resizer:
   * - Updates lightweight 2D canvases (CAD, UV Editor) smoothly via 1 RAF
   * - Debounces heavy WebGPU swapchain reallocation (engine.resize) by 60ms during live drag so resizing is 100% butter-smooth!
   */
  private scheduleResponsiveResize(immediate = false): void {
    const syncLightweight = () => {
      this.syncBlueprintOverlayCanvas();
      this.charSelector?.resize();
      const uvPane = document.getElementById('cadUvEditorPane');
      if (uvPane && !uvPane.classList.contains('hidden')) {
        this.uvEditor?.render(this.bakingEngine.settings.resolution);
      }
    };

    if (immediate) {
      if (this.resizeCommitTimer !== null) {
        window.clearTimeout(this.resizeCommitTimer);
        this.resizeCommitTimer = null;
      }
      this.applyAdaptiveResolution();
      syncLightweight();
      return;
    }

    if (!this.resizeRafId) {
      this.resizeRafId = requestAnimationFrame(() => {
        this.resizeRafId = 0;
        syncLightweight();
      });
    }
    if (this.resizeCommitTimer !== null) {
      window.clearTimeout(this.resizeCommitTimer);
    }
    this.resizeCommitTimer = window.setTimeout(() => {
      this.resizeCommitTimer = null;
      this.applyAdaptiveResolution();
      syncLightweight();
    }, 65);
  }

  private getSuperResProfile(preset: 'off' | 'low' | 'medium' | 'balanced' | 'high' | 'ultra'): {
    label: string;
    scale: number;
    msaa: number;
    fxaa: boolean;
    baseSharpen: number;
  } {
    switch (preset) {
      case 'low':
        return { label: 'Low — Ultra Perf (50%)', scale: 0.50, msaa: 1, fxaa: true, baseSharpen: 0.78 };
      case 'medium':
        return { label: 'Medium — Perf (67%)', scale: 0.67, msaa: 1, fxaa: true, baseSharpen: 0.64 };
      case 'balanced':
        return { label: 'Balanced (77%)', scale: 0.77, msaa: 2, fxaa: true, baseSharpen: 0.52 };
      case 'high':
        return { label: 'High — Quality (85%)', scale: 0.85, msaa: 2, fxaa: true, baseSharpen: 0.42 };
      case 'ultra':
        return { label: 'Ultra — Native AA (100%)', scale: 1.0, msaa: 4, fxaa: true, baseSharpen: 0.38 };
      case 'off':
      default:
        return { label: 'Off — Native (100%)', scale: 1.0, msaa: 2, fxaa: true, baseSharpen: 0.26 };
    }
  }

  private applySuperResolution(force = false): void {
    const prof = this.getSuperResProfile(this.superResPreset);
    // Blend preset's tuned RCAS base sharpness with user's FSR Sharpness slider (0..1 -> 0.25x..1.65x)
    const sharpMult = this.superResPreset === 'off' ? 1.0 : 0.25 + this.superResSharpness * 1.4;
    const sharpenEdge = this.superResPreset === 'off' ? prof.baseSharpen : Math.min(1.15, prof.baseSharpen * sharpMult);
    this.sunRig?.applySuperResolutionProfile(prof.msaa, prof.fxaa, sharpenEdge);
    this.applyAdaptiveResolution(force);
  }

  private applyAdaptiveResolution(force = false): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w < 4 || h < 4) return;
    const prof = this.getSuperResProfile(this.superResPreset);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = Math.round(w * dpr);
    const displayH = Math.round(h * dpr);
    const internalW = Math.max(320, Math.round(displayW * prof.scale));
    const internalH = Math.max(180, Math.round(displayH * prof.scale));

    const telEl = document.getElementById('superResTelemetry');
    if (telEl) {
      const pixelPct = Math.round(prof.scale * prof.scale * 100);
      if (this.superResPreset === 'off') {
        telEl.textContent = `Native: ${displayW}×${displayH} (100% pixels)`;
        telEl.style.color = '#94a3b8';
      } else if (this.superResPreset === 'ultra') {
        telEl.textContent = `Native AA: ${displayW}×${displayH} · 4× MSAA + FSR RCAS`;
        telEl.style.color = '#38bdf8';
      } else {
        telEl.textContent = `Internal: ${internalW}×${internalH} → ${displayW}×${displayH} (−${100 - pixelPct}% GPU pixels)`;
        telEl.style.color = '#34d399';
      }
    }

    if (!force && internalW === this.lastAppliedCanvasW && internalH === this.lastAppliedCanvasH) return;
    this.lastAppliedCanvasW = internalW;
    this.lastAppliedCanvasH = internalH;
    this.engine.setHardwareScalingLevel(1 / (dpr * prof.scale));
    this.engine.resize(false);
  }

  private toast(msg: string): void {
    const el = document.getElementById('viewportToast');
    if (el) el.textContent = msg;
  }

  private setScenePreloader(pct: number, title: string, sub: string): void {
    const desk = this.getDesktopBridge();
    if (!this.initialBootComplete && desk?.reportBootProgress) {
      desk.reportBootProgress(pct, `${title} — ${sub}`);
      return;
    }
    const overlay = document.getElementById('scenePreloaderOverlay');
    const titleEl = document.getElementById('scenePreloaderTitle');
    const subEl = document.getElementById('scenePreloaderSub');
    const pctEl = document.getElementById('scenePreloaderPct');
    const fillEl = document.getElementById('scenePreloaderFill');
    overlay?.classList.remove('hidden');
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = sub;
    const c = Math.max(5, Math.min(100, Math.round(pct)));
    if (pctEl) pctEl.textContent = `${c}%`;
    if (fillEl) fillEl.style.width = `${c}%`;
  }

  private hideScenePreloader(): void {
    document.getElementById('scenePreloaderOverlay')?.classList.add('hidden');
  }

  /**
   * Actively waits until EVERY active PBR texture, HDRI cubemap & shadow map is uploaded to the GPU
   * (without ever stalling 7s on inactive/disabled background shaders in scene.whenReadyAsync!)
   * then renders 4 real warmup frames so the studio opens 100% crisp, lit & ready with zero pop-in!
   */
  private async waitForGpuSceneReady(timeoutMs = 2400): Promise<void> {
    const start = performance.now();
    await this.sunRig.waitForHdriReady(timeoutMs);

    await new Promise<void>((resolve) => {
      const check = () => {
        const elapsed = performance.now() - start;
        let pendingTex = 0;
        for (const t of this.scene.textures) {
          if (t && !t.isReady() && t.name && !t.name.includes('cloudNine')) {
            pendingTex++;
          }
        }
        if (pendingTex === 0 || elapsed >= timeoutMs) {
          resolve();
          return;
        }
        requestAnimationFrame(check);
      };
      check();
    });

    this.lastAppliedCanvasW = 0;
    this.lastAppliedCanvasH = 0;
    this.applyAdaptiveResolution();
    for (let i = 0; i < 4; i++) {
      this.scene.render();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
  }

  private async bootStudio(): Promise<void> {
    const desk = this.getDesktopBridge();
    this.setScenePreloader(18, 'Loading Studio Libraries', '2K HDRI skies, PBR materials & local model catalogs...');

    // 1. Parallelize manifest, HDRI library, and local custom models scan into ONE concurrent batch!
    await Promise.all([
      this.matMgr.loadManifest(),
      this.sunRig.loadHdriLibrary(),
      this.syncLocalCustomModels(false),
    ]);

    this.setScenePreloader(34, 'Building Studio UI', 'Initializing libraries, inspector & desktop menus...');
    this.renderHdriLibraryUI();
    this.renderMaterialLibraryUI();
    this.renderModelLibraryUI();
    this.renderIesLibraryUI();
    this.populateInspectorMaterialDropdown();

    if (desk?.isDesktop) {
      document.getElementById('btnOpenLocalModelsDir')?.classList.remove('hidden');
      document.getElementById('btnRefreshLocalModels')?.classList.remove('hidden');
      desk.onMenuAction?.((action) => {
        if (action === 'new-project') this.openNewPlotDialog();
        else if (action === 'save-project') void this.saveProjectNative(false);
        else if (action === 'save-project-as') void this.saveProjectNative(true);
        else if (action === 'open-project') void this.openProjectNative();
        else if (action === 'capture-4k') void this.capture4KCinemaStill();
        else if (action === 'record-walkthrough') void this.toggleCinemaWalkthroughRecording();
      });
    }

    // 2. Load the user's new bespoke Villa Solis (.GLB) as the Default Villa + Mixamo characters IN PARALLEL!
    this.setScenePreloader(48, 'Loading Villa Solis & Characters', 'Staging bespoke Villa Solis architecture, 2K HDRI & Mixamo rigs...');
    await Promise.all([
      this.loadBlenderBuildingFromUrl('/assets/buildings/villa_solis_default.glb', 'Villa Solis — Luxury Residence', undefined, true),
      this.charController.preloadCharacters(CHARACTER_ROSTER),
    ]);

    // 2B. Apply Lowpoly Male Standing's saved glossy red reference material (#CF0202, roughness 0.12) by default,
    //     and if the user saved a custom Developer Zone Default Scene, restore it automatically!
    this.applyDefaultLowpolyManStyle();
    await this.tryRestoreDevDefaultScene();
    // Guarantee all 3 unified ground planes (Plane 1 Inner, Plane 2 Outer Collar, Plane 3 Infinite Horizon) are visible & pickable on Villa Solis boot!
    if (!this.isShopFitterScene) {
      this.horizonBackdrop.setInfiniteHorizonEnabled(true);
      for (const m of this.scene.meshes) {
        if (!m || m.isDisposed()) continue;
        if (
          m.name === 'MapNG_RealWorld_Terrain' ||
          m.name === 'GroundPlane2_OuterEstateCollar' ||
          m.name.startsWith('TerrainOuterCollar_') ||
          m.name === 'Horizon_Infinite_Ground_Skirt'
        ) {
          m.setEnabled(true);
          m.isVisible = true;
          m.isPickable = true;
          this.hiddenArchMeshNames.delete(m.name);
        }
      }
      this.renderOutlinerTree();
    }

    // 3. Guarantee EVERY GPU texture, HDRI irradiance map, CAD overlay & 3D frame is 100% rendered BEFORE closing splash!
    this.setScenePreloader(94, 'Warming Up GPU Shaders', 'Finalizing HDRI lighting, shadows & 3D viewport...');
    this.applyAdaptiveSplitLayout(this.splitPct);
    this.syncBlueprintOverlayCanvas();
    await this.waitForGpuSceneReady(2600);

    this.initialBootComplete = true;
    this.hideScenePreloader();
    desk?.notifyStudioReady?.();
  }

  /** Renders the sleek Next-Gen Corporate Elevator Floor Selector Popup whenever player stands on Call Zone or in Cabin! */
  private renderElevatorHud(snap: ElevatorHudSnapshot): void {
    const panel = document.getElementById('elevatorHudPanel');
    if (!panel) return;
    panel.classList.toggle('hidden', !snap.visible);
    if (!snap.visible) return;

    const dirEl = document.getElementById('elevHudDir');
    const lvlEl = document.getElementById('elevHudLevel');
    const stEl = document.getElementById('elevHudStatus');
    const muzakEl = document.getElementById('elevHudMuzak');
    const btnsWrap = document.getElementById('elevHudFloorBtns');

    if (dirEl) dirEl.textContent = snap.direction === 'up' ? '▲' : snap.direction === 'down' ? '▼' : '●';
    if (lvlEl) lvlEl.textContent = snap.currentStorey === 0 ? 'G / L0' : `L${snap.currentStorey}`;
    if (muzakEl) muzakEl.classList.toggle('hidden', !snap.muzakPlaying);

    if (stEl) {
      if (snap.state === 'calling') stEl.textContent = `Summoning lift to L${snap.targetStorey}...`;
      else if (snap.state === 'traveling') stEl.textContent = `Traveling to Level ${snap.targetStorey}...`;
      else if (snap.state === 'doors_opening') stEl.textContent = 'Doors opening — step inside';
      else if (snap.state === 'doors_closing') stEl.textContent = 'Doors closing...';
      else if (snap.inCabin) stEl.textContent = 'Choose destination level';
      else stEl.textContent = 'Lift ready — select a level or board';
    }

    if (btnsWrap) {
      btnsWrap.innerHTML = '';
      // Display highest storey on top (Penthouse L3 down to Ground L0) just like a real luxury elevator panel!
      const ordered = snap.floors.slice().reverse();
      for (const f of ordered) {
        const b = document.createElement('button');
        b.type = 'button';
        const isCurrent = f.storey === snap.currentStorey;
        const isTarget =
          f.storey === snap.targetStorey && (snap.state === 'traveling' || snap.state === 'calling' || snap.state === 'doors_closing');
        b.className = `elev-floor-btn ${isCurrent ? 'current' : ''} ${isTarget ? 'target' : ''}`;
        const shortCode = f.storey === 0 ? 'G' : `${f.storey}`;
        const cleanLabel = f.label.replace(/^L\d+\s*•\s*/, '');
        b.innerHTML = `
          <span class="elev-floor-circle">${shortCode}</span>
          <span>${cleanLabel}</span>
        `;
        b.addEventListener('click', () => {
          this.elevatorCtrl.requestFloor(f.storey);
        });
        btnsWrap.appendChild(b);
      }
    }
  }

  /** Smooth preloaded HDRI / Environment transition (ensures 2K HDRI cubemap & full lighting are 100% ready!) */
  private async applyEnvironmentWithPreloader(title: string, sub: string, action: () => void): Promise<void> {
    this.setScenePreloader(38, title, sub);
    // Let preloader paint cleanly before triggering HDRI GPU upload
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    action();
    this.setScenePreloader(76, title, 'Uploading 2K HDRI cubemap & relighting scene...');
    await this.sunRig.waitForHdriReady(2600);
    this.setScenePreloader(100, title, 'Environment ready!');
    this.hideScenePreloader();
  }

  private async syncLocalCustomModels(notify = true): Promise<void> {
    const desk = this.getDesktopBridge();
    if (!desk?.listCustomModels) return;
    try {
      const files = await desk.listCustomModels();
      const added = this.matMgr.registerLocalCustomModels(files);
      if (added > 0) this.renderModelLibraryUI();
      if (notify) {
        this.toast(
          files.length > 0
            ? `📂 Found ${files.length} custom 3D model(s) in Documents/Archviz Studio Pro/Custom Models`
            : 'Drop any .SKP/.GLB/.GLTF/.OBJ models into Documents/Archviz Studio Pro/Custom Models & click ↻'
        );
      }
    } catch {
      // ignore
    }
  }

  private openNewPlotDialog(): void {
    const modal = document.getElementById('newPlotModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    this.updateNewPlotAreaReadout();
    (document.getElementById('inpPlotName') as HTMLInputElement | null)?.focus();
  }

  private closeNewPlotDialog(): void {
    document.getElementById('newPlotModal')?.classList.add('hidden');
  }

  private updateNewPlotAreaReadout(): void {
    const w = Math.max(8, Math.min(300, Number((document.getElementById('inpPlotWidth') as HTMLInputElement | null)?.value) || 25));
    const d = Math.max(8, Math.min(300, Number((document.getElementById('inpPlotDepth') as HTMLInputElement | null)?.value) || 40));
    const area = Math.round(w * d);
    const ha = area / 10000;
    const areaEl = document.getElementById('valPlotArea');
    const haEl = document.getElementById('valPlotHa');
    if (areaEl) areaEl.textContent = `${area.toLocaleString()} m²`;
    if (haEl) haEl.textContent = `${ha.toFixed(3)} ha`;

    document.querySelectorAll<HTMLButtonElement>('#plotPresetGrid .plot-preset-card').forEach((card) => {
      const cw = Number(card.dataset.w);
      const cd = Number(card.dataset.d);
      card.classList.toggle('active', cw === w && cd === d);
    });
  }

  private loadFileAsImage(file: File): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  private async createNewCleanPlotScene(): Promise<void> {
    const name = ((document.getElementById('inpPlotName') as HTMLInputElement | null)?.value || 'Custom Estate Plot').trim();
    const widthM = Math.max(8, Math.min(10000, Number((document.getElementById('inpPlotWidth') as HTMLInputElement | null)?.value) || (this.newPlotMode === 'mapng' ? 1000 : 25)));
    const depthM = Math.max(8, Math.min(10000, Number((document.getElementById('inpPlotDepth') as HTMLInputElement | null)?.value) || (this.newPlotMode === 'mapng' ? 1000 : 40)));
    const groundMaterial =
      (document.getElementById('selPlotGroundMat') as HTMLSelectElement | null)?.value || 'garden_lawn_pbr';
    const showBoundary =
      (document.getElementById('chkPlotBoundary') as HTMLInputElement | null)?.checked ?? true;

    const plotDesign = createEmptyPlotBlueprint({
      name: this.newPlotMode === 'mapng' ? `${name} (MapNG Terrain)` : name,
      widthM: Math.min(300, widthM),
      depthM: Math.min(300, depthM),
      groundMaterial,
      showBoundary: this.newPlotMode === 'mapng' ? false : showBoundary,
    });

    const isMapNg = this.newPlotMode === 'mapng';
    const hmFile = (document.getElementById('inpMapNgHeightmap') as HTMLInputElement | null)?.files?.[0] || null;
    const satFile = (document.getElementById('inpMapNgSatellite') as HTMLInputElement | null)?.files?.[0] || null;
    const minElev = Number((document.getElementById('inpMapNgMinElev') as HTMLInputElement | null)?.value ?? -3);
    const maxElev = Number((document.getElementById('inpMapNgMaxElev') as HTMLInputElement | null)?.value ?? 14);

    this.closeNewPlotDialog();
    this.activeProjectFilePath = null;
    ['btnLoad3Bed', 'btnLoad4BedDouble', 'btnLoadCorp4'].forEach((id) =>
      document.getElementById(id)?.classList.remove('active')
    );

    if (!isMapNg) {
      this.terrainSystem.disposeTerrain();
    }

    await this.loadBlueprint(plotDesign, false);

    if (isMapNg) {
      const hmImg = hmFile ? await this.loadFileAsImage(hmFile).catch(() => null) : null;
      const satImg = satFile ? await this.loadFileAsImage(satFile).catch(() => null) : null;
      const flatLand = this.scene.getMeshByName('Plot_Land_Surface');
      if (flatLand) flatLand.setEnabled(false);

      this.terrainSystem.createTerrain({
        widthM: Math.max(40, widthM),
        depthM: Math.max(40, depthM),
        minElevationM: minElev,
        maxElevationM: maxElev,
        heightmapImg: hmImg,
        satelliteImg: satImg,
      });
      this.charController?.refreshArchitectureCache();
      this.spawnNpcSys?.refreshAllSplinesToGround();
    }

    this.setSplitView(false);
    // Frame the exact plot cleanly from an elevated 3/4 architectural angle
    const span = Math.max(widthM, depthM);
    const centerY = isMapNg ? (this.terrainSystem.getHeightAt(0, 0) ?? 0) : 0.3;
    this.orbitCam.setTarget(new Vector3(0, centerY, 0));
    this.orbitCam.alpha = -Math.PI * 0.32;
    this.orbitCam.beta = Math.PI * 0.34;
    this.orbitCam.maxZ = Math.max(6000, span * 8);
    this.orbitCam.radius = Math.max(18, Math.min(span * 1.15, span * 0.85));
    this.orbitCam.upperRadiusLimit = Math.max(250, span * 2.5);
    const slRadEl = document.getElementById('slTerrainBrushRadius') as HTMLInputElement | null;
    if (slRadEl && isMapNg) {
      slRadEl.max = String(Math.max(24, Math.min(250, Math.round(span * 0.12))));
      slRadEl.value = String(this.terrainSystem.brushRadiusM);
    }

    this.toast(
      isMapNg
        ? `🗺️ Created Real-World MapNG Terrain (${widthM}m × ${depthM}m, ${minElev}m to +${maxElev}m) — Press Shift+S to Sculpt or Shift+P to Paint!`
        : `🌱 Created clean ${widthM}m × ${depthM}m (${Math.round(widthM * depthM).toLocaleString()} m²) land plot — drag models, trees, or send a building from Blender!`
    );
  }

  private async saveProjectNative(forceDialog = false): Promise<void> {
    const snap = this.captureProjectSnapshot();
    const json = JSON.stringify(snap, null, 2);
    const desk = this.getDesktopBridge();
    if (desk?.saveProjectFile) {
      const res = await desk.saveProjectFile({
        json,
        suggestedName: `${this.activeDesign.id}.archviz`,
        existingPath: forceDialog ? null : this.activeProjectFilePath,
      });
      if (!res.canceled && res.filePath) {
        this.activeProjectFilePath = res.filePath;
        this.toast(`💾 Saved Project → ${res.filePath}`);
      }
      return;
    }
    this.historyMgr.downloadProjectFile(snap, this.activeDesign.id);
    this.toast(`Saved Project "${this.activeDesign.id}.archvizproj.json"`);
  }

  private async openProjectNative(): Promise<void> {
    const desk = this.getDesktopBridge();
    if (desk?.openProjectFile) {
      const res = await desk.openProjectFile();
      if (res.canceled || !res.json) return;
      try {
        const snap = JSON.parse(res.json) as ProjectSnapshot;
        await this.restoreSnapshot(snap);
        this.activeProjectFilePath = res.filePath || null;
        this.recordUndoState();
        this.toast(`📂 Opened Project → ${res.filePath}`);
      } catch (err: any) {
        this.toast(`Project Load Error: ${err?.message || 'Invalid file'}`);
      }
      return;
    }
    (document.getElementById('projOpenInput') as HTMLInputElement | null)?.click();
  }

  /** Renders a supersampled 3840×2160 4K UE5 Cinema Still PNG straight off the GPU to disk! */
  private async capture4KCinemaStill(): Promise<void> {
    const cam = this.scene.activeCamera || this.orbitCam;
    this.toast('📸 Rendering 4K Cinema Still (3840×2160) on GPU...');
    try {
      const dataUrl = await Tools.CreateScreenshotUsingRenderTargetAsync(
        this.engine,
        cam,
        { width: 3840, height: 2160, precision: 2 },
        'image/png'
      );
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `${this.activeDesign.id}_4K_${stamp}.png`;
      const desk = this.getDesktopBridge();
      if (desk?.saveBinaryFile) {
        const res = await desk.saveBinaryFile({
          base64: dataUrl,
          defaultName: fileName,
          filters: [{ name: '4K PNG Cinema Render', extensions: ['png'] }],
        });
        if (!res.canceled && res.filePath) {
          this.toast(`✅ Saved 4K Cinema Render → ${res.filePath}`);
          void desk.revealInExplorer?.(res.filePath);
        } else {
          this.toast('4K Render save cancelled');
        }
      } else {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = fileName;
        a.click();
        this.toast(`✅ Downloaded 4K Cinema Still (${fileName})`);
      }
    } catch (err: any) {
      this.toast(`4K Render Error: ${err?.message || 'GPU render failed'}`);
    }
  }

  /** Records a smooth 60fps Cinema Walkthrough Video (auto-opening doors!) and saves to disk. */
  private async toggleCinemaWalkthroughRecording(): Promise<void> {
    const topBtn = document.getElementById('btnRecordTour');
    const wtBtn = document.getElementById('btnWtRecord');

    if (this.isRecordingTour && this.mediaRecorder) {
      this.isRecordingTour = false;
      this.autoTourPlaying = false;
      topBtn?.classList.remove('recording');
      wtBtn?.classList.remove('recording');
      if (topBtn) topBtn.textContent = '🎥 Record Tour';
      if (wtBtn) wtBtn.textContent = '🎥 Record';
      this.mediaRecorder.stop();
      return;
    }

    if (typeof MediaRecorder === 'undefined' || !this.canvas.captureStream) {
      this.toast('Video recording unavailable on this platform');
      return;
    }

    // Enter full-bleed Walkthrough Mode & start silky cinematic auto-tour
    this.setSplitView(false);
    this.setMinimapVisible(false);
    this.orbitCam.detachControl();
    this.scene.activeCamera = this.walkCam;
    this.walkCam.attachControl(this.canvas, true);
    document.getElementById('walkthroughInteractiveBar')?.classList.remove('hidden');
    this.tourTime = 0;
    this.autoTourPlaying = true;
    const tourBtn = document.getElementById('btnTourPlayPause');
    if (tourBtn) tourBtn.textContent = '⏸ Pause Tour';

    const stream = this.canvas.captureStream(60);
    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

    this.recordedChunks = [];
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 18_000_000 });
    this.mediaRecorder = rec;
    this.isRecordingTour = true;

    topBtn?.classList.add('recording');
    wtBtn?.classList.add('recording');
    if (topBtn) topBtn.textContent = '⏹ Stop Rec';
    if (wtBtn) wtBtn.textContent = '⏹ Stop';

    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
    };

    rec.onstop = async () => {
      const blob = new Blob(this.recordedChunks, { type: mimeType });
      this.recordedChunks = [];
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `${this.activeDesign.id}_Walkthrough_60fps_${stamp}.webm`;
      const desk = this.getDesktopBridge();
      if (desk?.saveBinaryFile) {
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64 = String(reader.result || '');
          const res = await desk.saveBinaryFile!({
            base64,
            defaultName: fileName,
            filters: [{ name: 'WebM 60fps Cinema Video', extensions: ['webm'] }],
          });
          if (!res.canceled && res.filePath) {
            this.toast(`🎬 Saved 60fps Walkthrough Video → ${res.filePath}`);
            void desk.revealInExplorer?.(res.filePath);
          } else {
            this.toast('Walkthrough recording discarded');
          }
        };
        reader.readAsDataURL(blob);
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        this.toast(`🎬 Downloaded 60fps Walkthrough Video (${fileName})`);
      }
    };

    rec.start(250);
    this.toast('🔴 Recording 60fps Cinema Walkthrough — click "⏹ Stop Rec" anytime to save video!');
  }

  private initWebPasswordGate(): void {
    // Standalone Desktop Edition skips the online web password gate & dev banner completely!
    if (this.getDesktopBridge()?.isDesktop) return;

    // Show subtle online development notice banner on browser/Vercel deployments
    document.getElementById('onlineDevBanner')?.classList.remove('hidden');

    const gate = document.getElementById('webPasswordGate');
    const form = document.getElementById('webGateForm') as HTMLFormElement | null;
    const input = document.getElementById('webGatePassword') as HTMLInputElement | null;
    const errEl = document.getElementById('webGateError');
    if (!gate || !form || !input) return;

    if (sessionStorage.getItem('archviz_web_unlocked') === '1') {
      gate.classList.add('hidden');
      return;
    }

    gate.classList.remove('hidden');
    setTimeout(() => input.focus(), 60);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (input.value.trim() === '5') {
        sessionStorage.setItem('archviz_web_unlocked', '1');
        gate.classList.add('hidden');
        errEl?.classList.add('hidden');
        this.engine.resize();
      } else {
        errEl?.classList.remove('hidden');
        input.value = '';
        input.focus();
      }
    });
  }

  /** Computes a scenic arrival spawn point OUTSIDE on the lawn/plaza looking directly onto the property! */
  private getExteriorPlayerSpawn(design: BlueprintDesign): { pos: Vector3; look: Vector3 } {
    if (this.isShopFitterScene) {
      // Spawn cleanly on the wide-open terrazzo floor right in front of the 23mm entrance camera, 2m+ clear of the central cabinet!
      return {
        pos: new Vector3(-4.65, 0.05, 0.95),
        look: new Vector3(1.5, 1.45, 0.95),
      };
    }
    if (design.isEmptyPlot) {
      return {
        pos: new Vector3(0, 1.65, -Math.max(5, design.depthM * 0.42)),
        look: new Vector3(0, 1.3, 0),
      };
    }
    if (design.category === 'corporate') {
      // Standing outside on the sunlit corporate arrival plaza looking right up at the 4-storey glass tower!
      return {
        pos: new Vector3(-7.5, 1.65, 14.5),
        look: new Vector3(0, 5.2, 0),
      };
    }
    // Residential villas: standing outside on the emerald garden lawn looking straight across the pool onto the villa!
    return {
      pos: new Vector3(-3.2, 1.65, 16.5),
      look: new Vector3(0, 2.2, 1.0),
    };
  }

  /**
   * Dedicated Triple-AAA Game View Mode:
   * - Hides ALL editor panels, docks, outliner, gizmos, selection outlines & spline helpers
   * - Disables editor object picking for pure optimized end-user Game & Virtual Tour playback
   * - Automatically previews 3rd-Person Exploration, Auto Tour, Room Tours & Camera Director Splines in full-screen!
   */
  private setGameViewMode(active: boolean): void {
    this.gameViewActive = active;
    document.body.classList.toggle('game-view-mode', active);
    document.getElementById('gameViewTopBar')?.classList.toggle('hidden', !active);
    this.camDirector?.setHelpersVisible(!active);
    this.spawnNpcSys?.setInGameOrPlayerMode(active);
    this.superDuperFlowerBeds?.setGameMode(active);
    this.realGrassPainter?.setGameMode(active);

    if (active) {
      this.clearSelection();
      this.setGizmoMode('select');
      this.camDirPlotMode = 'none';
      this.setSpawnPlotMode('none');
      this.surfacePlacer.cancel();
      this.updatePlacementHud(null);
      this.setSplitView(false);
      this.charSelector.setVisible(false);
      this.scene.skipPointerMovePicking = true;
    this.scene.skipPointerDownPicking = true;
    this.scene.skipPointerUpPicking = true;
      document.querySelectorAll('.wf-tab').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.mode === 'game');
      });
    } else {
      this.camDirector?.stopSpline();
      this.autoTourPlaying = false;
      const tourBtn = document.getElementById('btnTourPlayPause');
      if (tourBtn) tourBtn.textContent = '▶ Auto Tour';
      if (this.charController.active) {
        this.usePlayerInTour = false;
        this.charSelector.setPlayerTourActive(false);
        this.charController.deactivate();
        document.getElementById('btnCamPlayer')?.classList.remove('active');
        document.getElementById('btnWtViewMode')?.classList.add('hidden');
      }
      this.switchToOrbit();
      document.querySelectorAll('.wf-tab').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.mode === (this.splitPct > 5 ? 'split' : 'walkthrough'));
      });
    }

    const syncRes = () => {
      this.applyAdaptiveResolution();
      this.syncBlueprintOverlayCanvas();
    };
    syncRes();
    requestAnimationFrame(syncRes);
    setTimeout(syncRes, 90);
  }

  private async setPlayerTourMode(spec: CharacterSpec, enabled: boolean): Promise<void> {
    this.usePlayerInTour = enabled;
    this.charSelector.setPlayerTourActive(enabled);

    if (!enabled) {
      this.charController.deactivate();
      document.getElementById('btnWtViewMode')?.classList.add('hidden');
      if (this.gameViewActive) {
        this.setGameViewMode(false);
      } else {
        this.switchToOrbit();
      }
      this.toast('Exited 3rd-Person Player Walkthrough Mode');
      return;
    }

    this.autoTourPlaying = false;
    this.camDirector.stopSpline();
    this.camGlide = null;
    // Blur any lingering modal input/select (e.g. New Scene dialog) & focus canvas so WASD moves immediately!
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.charSelector?.clearKeyboardFocus();
    this.canvas.focus?.();
    this.setGameViewMode(true);

    // Spawn at user-defined custom Spawn Point (if set in Player & NPC Spawns tab), otherwise on the sunlit arrival plaza!
    void this.spawnNpcSys.setSelectedPlayerCharacter(spec);
    let spawnPos: Vector3;
    let lookTarget: Vector3;
    if (this.spawnNpcSys.hasCustomSpawn) {
      const custom = this.spawnNpcSys.getSpawnTransform();
      spawnPos = custom.pos.clone();
      lookTarget = custom.lookAt.clone();
    } else {
      const def = this.getExteriorPlayerSpawn(this.activeDesign);
      spawnPos = def.pos.clone();
      lookTarget = def.look.clone();
    }

    // Always adapt Player spawn Y to live sculpted terrain / edited ground surface so player NEVER spawns buried or floating!
    // In Shop Fitter enclosed interior, sample from eye height (Y = 1.6m) so the ray NEVER hits the 3.5m roof!
    const sampleStartY = this.isShopFitterScene ? 1.6 : spawnPos.y + 12;
    const liveSpawnY = this.spawnNpcSys.sampleGroundY?.(spawnPos.x, sampleStartY, spawnPos.z);
    if (liveSpawnY !== null && liveSpawnY !== undefined && Number.isFinite(liveSpawnY)) {
      spawnPos.y = this.isShopFitterScene ? Math.min(liveSpawnY, 0.35) : liveSpawnY;
      lookTarget.y = Math.max(lookTarget.y, spawnPos.y + 1.2);
    }
    this.spawnNpcSys.refreshAllSplinesToGround();

    this.orbitCam.detachControl();
    this.walkCam.detachControl();
    await this.charController.activate(spec, spawnPos, lookTarget, this.activeDesign.storeyHeightM);
    this.scene.activeCamera = this.charController.camera;
    this.archInkPostProcess.setMainCamera(this.charController.camera);
    if (this.archInkPostProcess.settings.mode !== 'world_only') {
      this.scene.activeCameras = null;
    }
    this.sunRig.updateSunAndHdri();
    this.applyAdaptiveResolution(true);

    document.getElementById('btnCamPlayer')?.classList.add('active');
    document.getElementById('btnCamWalk')?.classList.remove('active');
    document.getElementById('btnCamOrbit')?.classList.remove('active');
    document.getElementById('walkthroughInteractiveBar')?.classList.remove('hidden');
    const viewBtn = document.getElementById('btnWtViewMode');
    if (viewBtn) {
      viewBtn.classList.remove('hidden');
      viewBtn.textContent = '🎥 [V] 3rd Person';
    }
    const badge = document.getElementById('wtRoomBadge');
    if (badge) badge.textContent = `🧑 ${spec.name} • 3rd-Person Tour`;
    const initialStorey = this.charController.getCurrentStorey();
    this.lastInteriorShadowStorey = initialStorey;
    this.sunRig.setActiveInteriorShadowStorey(initialStorey);
    this.toast(
      `🎮 ${spec.name} active! WASD/Left-Stick move • Mouse/Right-Stick look • [V] 3rd/1st Person • [Q] Shoulder • [Z]/[A] Doors`
    );
  }

  private setArchitecturalLens(mm: number): void {
    // Convert 35mm full-frame focal length (24mm / 35mm / 50mm) to vertical FOV in radians
    const fovRad = 2 * Math.atan(24 / (2 * Math.max(14, mm)));
    this.orbitCam.fov = fovRad;
    this.walkCam.fov = fovRad;
    this.charController.camera.fov = fovRad;
    this.toast(`📷 Architectural Camera Lens set to ${mm}mm`);
  }

  private toggleWalkthroughLights(): void {
    const on = this.sunRig.toggleInteriorLights();
    for (const ies of this.iesSystem.placedLights) {
      ies.light.setEnabled(on);
    }
    const btn = document.getElementById('btnWtLights');
    if (btn) {
      btn.textContent = on ? '💡 [L] Lights: ON' : '💡 [L] Lights: OFF';
      btn.classList.toggle('active', on);
    }
    this.toast(`💡 Interior Room & IES Lights turned ${on ? 'ON' : 'OFF'} [L]`);
  }

  private cycleWalkthroughTimeOfDay(): void {
    const presets: Array<{ id: LightingPresetId; label: string }> = [
      { id: 'daylight', label: 'Midday Sun' },
      { id: 'golden', label: 'Golden Hour' },
      { id: 'overcast', label: 'Karoo Mountain Sky' },
      { id: 'night', label: 'Blue Hour Twilight' },
    ];
    this.timeCycleIndex = (this.timeCycleIndex + 1) % presets.length;
    const next = presets[this.timeCycleIndex];
    void this.applyEnvironmentWithPreloader(`Switching Sky: ${next.label}`, 'Loading 2K HDRI & recalibrating sun lighting...', () => {
      this.sunRig.applyPreset(next.id);
      this.renderHdriLibraryUI();
    }).then(() => {
      this.toast(`☀ Atmosphere → ${next.label} [T]`);
    });
  }

  private async loadBlueprint(
    design: BlueprintDesign,
    stageFurniture: boolean,
    skipHistory = false,
    opts?: { keepCadUnderlay?: boolean; keepTerrain?: boolean }
  ): Promise<void> {
    const myGen = ++this.loadGeneration;
    const showPreloader = !skipHistory;
    if (showPreloader) {
      this.setScenePreloader(
        this.initialBootComplete ? 18 : 44,
        `Loading ${design.name}`,
        'Generating 1:1 metric architectural geometry...'
      );
    }

    this.activeDesign = design;
    if (!skipHistory) {
      // Cleanly isolate Undo/Redo history per scene so working in a New File NEVER jumps back to the default property!
      this.historyMgr.clear();
      this.quickUndoStack = [];
      this.quickRedoStack = [];
      this.superDuperPools?.clearAll();
    }
    const groundMatId = design.isEmptyPlot ? (design.plotGroundMaterial || 'garden_lawn_pbr') : 'garden_lawn_pbr';
    this.horizonBackdrop?.syncGroundMaterialFromSource(this.matMgr.getMaterial(groundMatId), Boolean(design.isEmptyPlot));
    this.activeStorey = 'all';
    this.explodedStoreys = false;
    // Keep all 4 Outliner main headings cleanly folded closed by default on load for every example & empty scene!
    this.collapsedOutlinerGroups = new Set<string>(this.defaultCollapsedOutliner);
    this.solidObstacleCache = [];
    this.solidObstacleCacheTime = 0;
    this.camDirector.clearAll();
    this.renderCameraDirectorUI();
    this.spawnNpcSys?.resetAll();
    this.setSpawnPlotMode('none');
    this.meshMaterialOverrides = {};
    this.hiddenArchMeshNames.clear();
    this.archDefaultMaterials.clear();
    this.historyMgr.clear();
    this.quickUndoStack = [];
    this.quickRedoStack = [];
    this.superDuperPools?.clearAll();
    // Sync Infinite Horizon Ground Skirt seamlessly to the 2K garden lawn PBR at Y = -0.068m (flush beneath Site_AAA_Estate_Lawn!)
    this.horizonBackdrop?.syncGroundMaterialFromSource(this.matMgr.getMaterial('garden_lawn_pbr'), false, -0.068);
    this.activeRoomStopIdx = -1;
    this.camGlide = null;
    this.clearSelection();
    this.surfacePlacer.cancel();
    this.updatePlacementHud(null);
    if (this.cubeGrid.active) this.setCubeGridMode(false);
    this.cubeGrid.clearAll();
    if (!opts?.keepCadUnderlay) {
      this.cadUnderlay?.disposeAll();
      document.getElementById('cadUnderlayPanel')?.classList.add('hidden');
    }
    if (!opts?.keepTerrain) {
      if (this.terrainSystem) {
        this.terrainSystem.activeTool = 'none';
        this.terrainSystem.disposeTerrain();
      }
      document.getElementById('terrainBrushHud')?.classList.add('hidden');
      document.getElementById('btnToolSculptPie')?.classList.remove('active');
      document.getElementById('btnToolPaintPie')?.classList.remove('active');
    }
    this.matMgr.clearPlacedFurniture();
    this.foliageSystem.clear();
    if (this.measureLine) {
      this.measureLine.dispose();
      this.measureLine = null;
    }
    this.measureStart = null;
    this.bakingEngine.resetSteps();
    this.iesSystem.clear();

    // Reset viewport shading to Rendered cleanly before regenerating meshes
    if (this.sunRig.shadingMode !== 'rendered') {
      this.sunRig.setViewportShadingMode('rendered');
      document.querySelectorAll('.shading-btn').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.shading === 'rendered');
      });
    }

    this.activeResult = this.bpGen.generate(design);
    for (const m of this.activeResult.root.getChildMeshes()) {
      this.archDefaultMaterials.set(m.name, m.material);
    }
    this.sunRig.syncInteriorLightsForBlueprint(design);
    this.bpGen.setDollhouseMode(this.dollhouseActive);
    // Exterior foliage excluded by default so the user can drag trees & ground cover freely (or click + Populate Trees)
    this.foliageSystem.clear();

    const sub = document.getElementById('projectSubtitle');
    if (sub) sub.textContent = `Project: ${design.name} • ${design.subtitle}`;

    if (stageFurniture) {
      if (showPreloader) {
        this.setScenePreloader(
          this.initialBootComplete ? 48 : 62,
          `Loading ${design.name}`,
          'Preloading 3D furniture, appliances, curtains & IES lighting...'
        );
      }
      await this.matMgr.stageForBlueprint(design.id, design.storeyHeightM);
      // Abort cleanly if user switched to another blueprint while models were still loading!
      if (myGen !== this.loadGeneration) return;
      // Place 2 signature IES architectural lights by default so user immediately sees IES photometry!
      this.iesSystem.spawnIesLight('ies_pendant_pool_45', new Vector3(6.0, 2.85, 1.4), 24, 2800, 62);
      this.iesSystem.spawnIesLight('ies_wall_washer_35', new Vector3(-2.5, 3.1, 0.2), 20, 3100, 54);
    } else {
      this.matMgr.clearPlacedFurniture();
    }
    if (myGen !== this.loadGeneration) return;

    // Build real-time per-storey interior floor shadow rigs so ALL interior objects cast crisp floor shadows by default!
    this.syncInteriorFloorShadows();
    this.charController.setSiteBounds(design.widthM, design.depthM);
    this.charController.setStairZones(this.activeResult.stairZones);
    this.charController.setPoolWaterBounds(this.activeResult.poolWaterBounds);
    this.elevatorCtrl.setRig(this.activeResult.interactiveElevator);

    this.renderStoreyControls();
    this.renderRoomQuickButtons();
    this.tourMinimap.setDesign(design);
    this.syncWeatherRoofExclusionZones();
    this.renderMinimapStoreyTabs();
    this.renderOutlinerTree();
    this.refreshGuidedBakingUI();
    this.syncBlueprintOverlayCanvas();

    this.switchToOrbit();
    this.frameSelectionOrScene();

    if (showPreloader) {
      this.setScenePreloader(
        this.initialBootComplete ? 84 : 86,
        `Finalizing ${design.name}`,
        'Compiling UE5 shaders, 2K PBR textures & interior shadows on GPU...'
      );
      await this.waitForGpuSceneReady();
      if (this.initialBootComplete) {
        this.setScenePreloader(100, design.name, 'Scene ready!');
        this.hideScenePreloader();
      }
    }

    if (!skipHistory) {
      this.recordUndoState();
    }
  }

  // ==================== BLENDER LIVE BRIDGE (BUILDING & MESH SYNC) ====================
  private connectBlenderLiveBridge(): void {
    try {
      const es = new EventSource('/api/blender-bridge/events');
      es.onmessage = async (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type: string;
            mode?: 'building' | 'mesh';
            name?: string;
            url?: string;
            category?: string;
            savedToLibrary?: boolean;
          };
          if (msg.type === 'import' && msg.url) {
            const label = msg.name || 'Blender Asset';
            if (msg.mode === 'building') {
              await this.loadBlenderBuildingFromUrl(msg.url, label);
            } else {
              await this.importBlenderMeshFromUrl(msg.url, label, 'Blender', true, msg.category || 'Imported');
            }
          }
        } catch {
          // Ignore keepalive / malformed frames
        }
      };
      es.onerror = () => {
        // Silent when running static Vercel build without local Vite middleware
      };
    } catch {
      // Ignore if EventSource unsupported
    }
  }

  private async loadBlenderBuildingFromUrl(
    url: string,
    displayName: string,
    presetId?: string,
    keepPreloaderOpen = false
  ): Promise<void> {
    // Bump loadGeneration immediately so any in-flight default blueprint furniture/IES spawning cancels cleanly!
    const gen = ++this.loadGeneration;
    this.clearSelection();
    this.surfacePlacer.cancel();
    this.updatePlacementHud(null);
    if (this.cubeGrid.active) this.setCubeGridMode(false);
    this.cubeGrid.clearAll();
    this.cadUnderlay?.disposeAll();
    document.getElementById('cadUnderlayPanel')?.classList.add('hidden');
    if (this.charController.active) {
      this.charController.deactivate();
      this.usePlayerInTour = false;
    }
    this.matMgr.clearPlacedFurniture();
    this.iesSystem.clear();
    this.foliageSystem.clear();
    this.spawnNpcSys?.resetAll();
    this.setSpawnPlotMode('none');
    this.bakingEngine.resetSteps();
    this.meshMaterialOverrides = {};
    this.hiddenArchMeshNames.clear();
    this.archDefaultMaterials.clear();
    this.historyMgr.clear();
    this.quickUndoStack = [];
    this.quickRedoStack = [];
    this.superDuperPools?.clearAll();
    // Sync Infinite Horizon Ground Skirt seamlessly to the 2K garden lawn PBR at Y = -0.068m (flush beneath Site_AAA_Estate_Lawn!)
    this.horizonBackdrop?.syncGroundMaterialFromSource(this.matMgr.getMaterial('garden_lawn_pbr'), false, -0.068);

    this.setScenePreloader(
      28,
      `Loading "${displayName}"`,
      'Adapting SketchUp / Blender PBR materials, reflections & collision surfaces...'
    );
    this.toast(`Loading "${displayName}" with Triple-AAA PBR materials...`);
    try {
      const res = await this.bpGen.loadExternalBuildingGlb(url, displayName, presetId);
      if (gen !== this.loadGeneration) return;
      this.activeResult = res;
      this.activeDesign = res.blueprint;
      this.activeStorey = 'all';
      this.explodedStoreys = false;

      for (const m of res.root.getChildMeshes()) {
        this.archDefaultMaterials.set(m.name, m.material);
      }
      this.syncInteriorFloorShadows();
      this.sunRig.applyActiveShadingToMeshes(res.root.getChildMeshes(), true);
      // Initialize unified 3-plane ground architecture (Inner 2K Sculptable Plot + Outer Collar + Infinite Horizon Ring) from startup!
      this.initUnified3PlaneGround();
      this.sunRig.ensureSceneMaterialsLightLimit(5);
      // Ensure Lowpoly Male Standing is removed before initial Outliner render
      this.applyDefaultLowpolyManStyle();

      // Sync player controller & elevator bounds for seamless 3rd-person walkthrough inside SketchUp/GLB scenes!
      this.charController.setSiteBounds(res.blueprint.widthM, res.blueprint.depthM);
      this.charController.setStairZones(res.stairZones);
      this.charController.setPoolWaterBounds(res.poolWaterBounds);
      this.elevatorCtrl.setRig(res.interactiveElevator);

      const sub = document.getElementById('projectSubtitle');
      if (sub) sub.textContent = `Project: ${res.blueprint.name} • ${res.blueprint.subtitle}`;

      this.renderStoreyControls();
      this.renderRoomQuickButtons();
      this.tourMinimap.setDesign(res.blueprint);
      this.renderMinimapStoreyTabs();
      this.renderOutlinerTree();
      this.refreshGuidedBakingUI();
      this.syncWeatherRoofExclusionZones();
      this.syncBlueprintOverlayCanvas();
      this.setSplitView(false);
      this.switchToOrbit();
      // Hero framing centered right on the building core (avoids distant roads zooming camera way out!)
      const coreSpan = Math.max(res.blueprint.widthM, res.blueprint.depthM);
      this.orbitCam.setTarget(new Vector3(0, Math.min(2.4, res.blueprint.storeyHeightM * 0.55), 0));
      this.orbitCam.alpha = -Math.PI * 0.34;
      this.orbitCam.beta = Math.PI * 0.37;
      this.orbitCam.radius = Math.max(12, Math.min(34, coreSpan * 0.92));
      this.orbitCam.upperRadiusLimit = Math.max(120, coreSpan * 3.5);

      this.setScenePreloader(85, `Finalizing "${displayName}"`, 'Compiling Triple-AAA PBR materials & real-time shadows on GPU...');
      await this.waitForGpuSceneReady();
      this.recordUndoState();
      this.toast(`🏠 Loaded "${displayName}" with Triple-AAA PBR materials & walkthrough collision ready!`);
    } finally {
      if (!keepPreloaderOpen) this.hideScenePreloader();
    }
  }

  /**
   * Starts every scene immediately with the unified 3-plane ground architecture:
   *   1) Ground Plane 1: High-Res 2K Sculptable Inner Plot (MapNG_RealWorld_Terrain, 76m×76m)
   *   2) Ground Plane 2: Watertight Outer Estate Collar (TerrainOuterCollar_N/S/E/W, ±38m → ±125m)
   *   3) Ground Plane 3: Infinite Horizon Ground Ring (Horizon_Infinite_Ground_Skirt, 104m → 1200m)
   * All 3 planes share exact 4.2m/tile world-space UVs & crisp 2K PBR grass for 100% seamless blending!
   */
  private initUnified3PlaneGround(): void {
    for (const m of this.scene.meshes) {
      if (!m || m.isDisposed()) continue;
      if (m.name === 'Site_AAA_Estate_Lawn' || m.name === 'Plot_Land_Surface' || m.name.startsWith('PoolCut_Lawn_')) {
        m.setEnabled(false);
        m.isVisible = false;
        m.isPickable = false;
      }
    }
    const w = Math.max(76, this.activeDesign?.widthM ? Math.round(this.activeDesign.widthM * 2.2) : 76);
    const d = Math.max(76, this.activeDesign?.depthM ? Math.round(this.activeDesign.depthM * 2.2) : 76);
    this.terrainSystem.createTerrain({
      widthM: w,
      depthM: d,
      minElevationM: -4,
      maxElevationM: 12,
      resolution: 128,
    });
    // Keep Plane 3 cleanly at Y = -0.14m (13.5cm below Plane 2) so zero Z-fighting/clipping ever occurs at the outer corners!
    this.horizonBackdrop?.syncGroundMaterialFromSource(this.matMgr.getMaterial('garden_lawn_pbr'), false, -0.14);
    // Re-carve any existing Super Duper Pools cleanly into the newly initialized terrain so pools NEVER disappear!
    this.superDuperPools?.recarveAllPools();
    // Sync the Outliner immediately so all 3 ground planes appear & stay synced with the 3D viewport!
    this.renderOutlinerTree();
  }

  /**
   * Copies the selected ground plane's exact PBR material (textures, tint, roughness, bump, POM, or Super Duper Material)
   * seamlessly across ALL 3 ground planes (Inner Sculptable Plot + Outer Estate Collar + Infinite Horizon Ring)
   * with exact 4.2m/tile world-space UV alignment so transitions between all 3 planes disappear completely!
   */
  private syncMaterialAcrossAll3GroundPlanes(sourceMesh: AbstractMesh): void {
    if (!(sourceMesh.material instanceof PBRMaterial)) return;
    const srcMat = sourceMesh.material;
    const srcZone = sourceMesh.metadata?.groundZone as string | undefined;

    // Determine the base world-space tile multiplier (1.0 = 4.2m/tile) from the source mesh
    let worldMultX = 1.0;
    let worldMultY = 1.0;
    if (srcMat.albedoTexture instanceof Texture) {
      if (srcZone === 'inner_sculpt' && this.terrainSystem.isActive) {
        const refX = this.terrainSystem.widthM / 4.2;
        const refY = this.terrainSystem.depthM / 4.2;
        worldMultX = Math.abs(srcMat.albedoTexture.uScale) / Math.max(1, refX);
        worldMultY = Math.abs(srcMat.albedoTexture.vScale) / Math.max(1, refY);
      } else {
        worldMultX = Math.abs(srcMat.albedoTexture.uScale) || 1.0;
        worldMultY = Math.abs(srcMat.albedoTexture.vScale) || 1.0;
      }
    }

    const cloneScaledForPlane = (name: string, scaleX: number, scaleY: number, offX = 0, offY = 0): PBRMaterial => {
      const c = srcMat.clone(`${name}_${Date.now()}`);
      const fixTex = (t: unknown) => {
        if (t instanceof DynamicTexture) {
          // DynamicTexture.clone() can return null in Babylon.js — copy its live canvas pixels cleanly instead!
          const sz = t.getSize();
          const w = Math.max(64, sz.width || 512);
          const h = Math.max(64, sz.height || 512);
          const copy = new DynamicTexture(`${name}_dyn_${Date.now()}`, { width: w, height: h }, this.scene, true);
          const srcCanvas = (t.getContext() as unknown as CanvasRenderingContext2D)?.canvas;
          const dstCtx = copy.getContext() as unknown as CanvasRenderingContext2D;
          if (srcCanvas && dstCtx) {
            dstCtx.drawImage(srcCanvas, 0, 0, w, h);
          }
          copy.wrapU = Texture.WRAP_ADDRESSMODE;
          copy.wrapV = Texture.WRAP_ADDRESSMODE;
          copy.uScale = scaleX;
          copy.vScale = scaleY;
          copy.uOffset = offX;
          copy.vOffset = offY;
          copy.anisotropicFilteringLevel = 8;
          copy.update(true);
          return copy;
        }
        if (t instanceof Texture) {
          const clonedTex = t.clone() || (t.url ? new Texture(t.url, this.scene) : null);
          if (!clonedTex) return t;
          clonedTex.wrapU = Texture.WRAP_ADDRESSMODE;
          clonedTex.wrapV = Texture.WRAP_ADDRESSMODE;
          clonedTex.uScale = scaleX;
          clonedTex.vScale = scaleY;
          clonedTex.uOffset = offX;
          clonedTex.vOffset = offY;
          return clonedTex;
        }
        return t;
      };
      if (c.albedoTexture) c.albedoTexture = fixTex(c.albedoTexture) as Texture;
      if (c.bumpTexture) c.bumpTexture = fixTex(c.bumpTexture) as Texture;
      if (c.metallicTexture) c.metallicTexture = fixTex(c.metallicTexture) as Texture;
      c.backFaceCulling = false;
      return c;
    };

    // 1. Plane 1: Inner Sculptable Plot (UVs [0..1] across widthM × depthM → world-space scale)
    if (this.terrainSystem.terrainMesh && !this.terrainSystem.terrainMesh.isDisposed()) {
      const uS = (this.terrainSystem.widthM / 4.2) * worldMultX;
      const vS = (this.terrainSystem.depthM / 4.2) * worldMultY;
      this.superDuperMats?.unregisterMesh(this.terrainSystem.terrainMesh);
      this.terrainSystem.terrainMesh.material = cloneScaledForPlane('GroundSync_Inner', uS, -vS, -0.5 * uS, 0.5 * vS);
    }

    // 2. Plane 2: Outer Estate Collar (vertex UVs already wx/4.2, wz/4.2)
    const collarMat = cloneScaledForPlane('GroundSync_Collar', worldMultX, worldMultY, 0, 0);
    for (const cm of this.terrainSystem.getOuterCollarMeshes()) this.superDuperMats?.unregisterMesh(cm);
    this.terrainSystem.applyMaterialToOuterCollar(collarMat);

    // 3. Plane 3: Infinite Horizon Ring (vertex UVs already wx/4.2, wz/4.2)
    const horizonMesh = this.horizonBackdrop?.getInfiniteGroundMesh();
    if (horizonMesh && !horizonMesh.isDisposed()) {
      this.superDuperMats?.unregisterMesh(horizonMesh);
      const horizMat = cloneScaledForPlane('GroundSync_Horizon', worldMultX, worldMultY, 0, 0);
      horizMat.fogEnabled = true;
      horizonMesh.material = horizMat;
    }

    this.syncSelectedInspectors();
    this.toast('🔗 Synced material seamlessly across all 3 ground planes (Inner Plot + Outer Collar + Horizon Ring)!');
  }

  private async importBlenderMeshFromUrl(
    url: string,
    displayName: string,
    badge = 'Blender',
    autoStartPlacement = true,
    category = 'Imported'
  ): Promise<void> {
    const libItem = this.matMgr.registerRemoteBlenderModel(url, displayName, category, badge);
    this.renderModelLibraryUI();
    this.activateLeftTab('models');
    if (autoStartPlacement) {
      await this.beginInteractivePlacement('model', libItem.id, libItem.name);
      this.toast(`🪑 Saved "${libItem.name}" to Model Library (${category}) — click any 3D surface to place! ([R] Rotate • [Esc] Cancel)`);
    } else {
      this.toast(`📦 Saved "${libItem.name}" to Model Library (${category}) — drag or click to place anytime!`);
    }
  }

  /**
   * If a Model Library item is a raw SketchUp (.skp) sitting in Custom Models/,
   * transparently convert & cache it into a Triple-AAA .glb in Custom Models/ on first use.
   */
  private async ensureLibraryModelReady(modelId: string): Promise<boolean> {
    const item = this.matMgr.models.find((m) => m.id === modelId);
    if (!item) return false;
    if (!item.fileName.toLowerCase().endsWith('.skp') && !item.skpPath) return true;

    const desk = this.getDesktopBridge();
    if (!desk?.importSketchupFile || !item.skpPath) {
      this.toast('Converting .SKP library assets requires the Standalone Desktop Edition.');
      return false;
    }

    this.setScenePreloader(
      24,
      `Preparing SketchUp Library Asset "${item.name}"`,
      'Converting .SKP geometry & adapting Triple-AAA PBR materials (cached for instant reuse)...'
    );
    try {
      const conv = await desk.importSketchupFile(item.skpPath, 'library');
      if (!conv.ok || !conv.glbUrl) {
        this.toast(`SketchUp Library Conversion Error: ${conv.error || 'Failed'}`);
        return false;
      }
      item.rootUrl = conv.rootUrl || '/assets/custom_models/';
      item.fileName = conv.fileName || decodeURIComponent(conv.glbUrl.split('/').pop() || '');
      item.skpPath = undefined;
      this.renderModelLibraryUI();
      return true;
    } catch (err: any) {
      this.toast(`SketchUp Library Conversion Error: ${err?.message || 'Failed'}`);
      return false;
    } finally {
      this.hideScenePreloader();
    }
  }

  private async addModelFileToLibrary(file: File, autoStartPlacement = false): Promise<void> {
    const lower = file.name.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Custom Model';

    if (lower.endsWith('.skp')) {
      const desk = this.getDesktopBridge();
      if (!desk?.importSketchupFile) {
        this.toast('Adding .SKP files to the Model Library requires the Standalone Desktop Edition.');
        return;
      }
      const skpPath = desk.getPathForFile?.(file) || '';
      this.setScenePreloader(
        18,
        `Adding SketchUp "${baseName}" to Library`,
        'Converting .SKP & saving Triple-AAA PBR asset to Custom Models Library...'
      );
      try {
        const conv = await desk.importSketchupFile(skpPath, 'library');
        this.hideScenePreloader();
        if (!conv.ok || !conv.glbUrl) {
          this.toast(`SketchUp Library Import Error: ${conv.error || 'Conversion failed'}`);
          return;
        }
        await this.importBlenderMeshFromUrl(conv.glbUrl, conv.name || baseName, 'SketchUp', autoStartPlacement);
      } catch (err: any) {
        this.hideScenePreloader();
        this.toast(`SketchUp Library Import Error: ${err?.message || 'Conversion failed'}`);
      }
      return;
    }

    // Standard .GLB / .GLTF / .OBJ direct add to Model Library
    const blobUrl = URL.createObjectURL(file);
    const ext = lower.endsWith('.obj') ? '.obj' : lower.endsWith('.gltf') ? '.gltf' : '.glb';
    const item = this.matMgr.registerRemoteBlenderModel(blobUrl, baseName, 'Imported', ext.slice(1).toUpperCase());
    item.rootUrl = '';
    item.fileName = blobUrl;
    item.pluginExtension = ext;
    this.renderModelLibraryUI();
    this.activateLeftTab('models');
    if (autoStartPlacement) {
      await this.beginInteractivePlacement('model', item.id, item.name);
    } else {
      this.toast(`📦 Added "${item.name}" to your Model Library (Imported) — drag or click to place!`);
    }
  }

  // ==================== REAL-TIME INTERIOR FLOOR SHADOW SYNC ====================
  private syncInteriorFloorShadows(): void {
    const archMeshes = this.activeResult ? this.activeResult.root.getChildMeshes() : [];
    const placedGroups = this.matMgr.placedModels.map((p) => ({
      storey: p.storey,
      meshes: p.meshes,
    }));
    for (const ies of this.iesSystem.placedLights) {
      const s = Math.max(0, Math.floor(ies.root.position.y / Math.max(1, this.activeDesign.storeyHeightM)));
      placedGroups.push({ storey: s, meshes: ies.fixtureMeshes });
    }
    this.sunRig.syncInteriorShadowRigs(this.activeDesign, archMeshes, placedGroups);
  }

  // ==================== MODEL LOADING PROGRESS & INTERACTIVE 3D SURFACE PLACEMENT ====================
  private showModelDownloadProgress(title: string, pct: number, sub: string): void {
    if (this.progressHideTimer !== null) {
      window.clearTimeout(this.progressHideTimer);
      this.progressHideTimer = null;
    }
    const card = document.getElementById('modelProgressHud');
    const titleEl = document.getElementById('whProgTitle');
    const pctEl = document.getElementById('whProgPct');
    const fillEl = document.getElementById('whProgFill');
    const subEl = document.getElementById('whProgSub');
    card?.classList.remove('hidden');
    if (titleEl) titleEl.textContent = title;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (pctEl) pctEl.textContent = `${clamped}%`;
    if (fillEl) fillEl.style.width = `${clamped}%`;
    if (subEl) subEl.textContent = sub;
  }

  private hideModelDownloadProgress(delayMs = 0): void {
    if (this.progressHideTimer !== null) window.clearTimeout(this.progressHideTimer);
    if (delayMs <= 0) {
      document.getElementById('modelProgressHud')?.classList.add('hidden');
      this.progressHideTimer = null;
    } else {
      this.progressHideTimer = window.setTimeout(() => {
        document.getElementById('modelProgressHud')?.classList.add('hidden');
        this.progressHideTimer = null;
      }, delayMs);
    }
  }

  private async beginInteractivePlacement(
    kind: 'model' | 'ies',
    id: string,
    name: string,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
  ): Promise<void> {
    this.clearSelection();
    if (this.splitPct > 65) this.setSplitView(false);
    this.lastHoverPickPos = { x: -999, y: -999 };
    // Instant (< 1ms!) non-blocking hologram activation BEFORE any model disk/network load — zero hesitation!
    this.surfacePlacer.startPlacement(kind, id, name, this.activeDesign.storeyHeightM, onProgress);
    this.updatePlacementHud(`Placing <strong>${name}</strong> — Move over any 3D surface • <strong>[Click]</strong> Place • <strong>[R]</strong> Rotate 45° • <strong>[Shift+Click]</strong> Multi • <strong>[Esc]</strong> Cancel`);
    const px = this.scene.pointerX > 8 ? this.scene.pointerX : Math.round(this.canvas.clientWidth * 0.5);
    const py = this.scene.pointerY > 8 ? this.scene.pointerY : Math.round(this.canvas.clientHeight * 0.56);
    this.surfacePlacer.updateAtPointer(px, py, this.snapEnabled, this.snapGridM, false);
    if (kind === 'model') {
      void this.ensureLibraryModelReady(id);
    }
  }

  private updatePlacementHud(html: string | null): void {
    if (html === this.lastPlacementHudHtml) return;
    this.lastPlacementHudHtml = html;
    const pill = document.getElementById('placementHudPill');
    if (!pill) return;
    if (!html) {
      pill.classList.add('hidden');
    } else {
      pill.innerHTML = html;
      pill.classList.remove('hidden');
    }
  }

  private scheduleSurfaceHoverPick(x: number, y: number, shift: boolean, mode: 'place' | 'drag'): void {
    if (Math.hypot(x - this.lastHoverPickPos.x, y - this.lastHoverPickPos.y) < 2) return;
    this.pendingHoverPick = { x, y, shift, mode };
    if (this.placementHoverRaf) return;
    this.placementHoverRaf = requestAnimationFrame(() => {
      this.placementHoverRaf = 0;
      const req = this.pendingHoverPick;
      this.pendingHoverPick = null;
      if (!req) return;
      this.lastHoverPickPos.x = req.x;
      this.lastHoverPickPos.y = req.y;

      if (req.mode === 'place') {
        if (!this.surfacePlacer.isPlacing()) return;
        const hit = this.surfacePlacer.updateAtPointer(req.x, req.y, this.snapEnabled, this.snapGridM, req.shift);
        const act = this.surfacePlacer.active;
        if (act && hit) {
          const deg = Math.round(((act.rotationY * 180) / Math.PI + 360) % 360);
          this.updatePlacementHud(
            `<strong>${act.name}</strong> → <strong>${hit.surfaceLabel}</strong> (Y: ${hit.point.y.toFixed(2)}m • ${deg}°) • <strong>[Click]</strong> Place • <strong>[R]</strong> Rotate • <strong>[Shift+Click]</strong> Multi • <strong>[Esc]</strong> Done`
          );
        }
      } else {
        const dropInd = document.getElementById('dropIndicator');
        const hit = this.surfacePlacer.showDragReticleAt(req.x, req.y, this.snapEnabled, this.snapGridM);
        if (hit) {
          dropInd?.classList.add('hidden');
          this.updatePlacementHud(
            `Drop <strong>${this.dragActiveName || 'Asset'}</strong> onto <strong>${hit.surfaceLabel}</strong> (X: ${hit.point.x.toFixed(1)}m, Y: ${hit.point.y.toFixed(2)}m, Z: ${hit.point.z.toFixed(1)}m)`
          );
        } else {
          dropInd?.classList.remove('hidden');
        }
      }
    });
  }

  private async commitInteractivePlacement(keepPlacing: boolean): Promise<void> {
    const active = this.surfacePlacer.active;
    if (!active) return;
    if (!active.lastHitPoint) {
      // Fallback pick at current pointer if user clicked before RAF hover fired
      this.surfacePlacer.updateAtPointer(this.scene.pointerX, this.scene.pointerY, this.snapEnabled, this.snapGridM, false);
    }
    if (!active.lastHitPoint) {
      this.toast('Move cursor over a floor, lawn, wall, or table surface and click to place.');
      return;
    }

    const pt = active.lastHitPoint.clone();
    const rotY = active.rotationY;

    if (active.kind === 'model') {
      const s = Math.max(0, Math.floor(pt.y / Math.max(1, this.activeDesign.storeyHeightM)));
      const placed = await this.matMgr.spawnLibraryModel(
        active.id,
        pt,
        rotY,
        1.0,
        s,
        this.activeDesign.storeyHeightM
      );
      if (placed) {
        this.sunRig.registerInteriorShadowObject(placed.meshes, s);
        this.sunRig.applyActiveShadingToMeshes(placed.meshes);
        this.collapsedOutlinerGroups.delete('Furniture, Plants & Tech');
        this.syncBlueprintOverlayCanvas();
        this.renderOutlinerTree();
        this.recordUndoState();
        this.toast(`Placed "${active.name}" flush on ${active.lastSurfaceLabel}`);
        if (!keepPlacing) {
          this.surfacePlacer.cancel();
          this.updatePlacementHud(null);
          this.setGizmoMode('select'); // Always return tool icon cleanly back to Select [Q]!
          this.selectFurnitureItem(placed);
        }
      }
    } else if (active.kind === 'ies') {
      const spec = IES_LIGHT_LIBRARY.find((x) => x.id === active.id);
      const iesPt = pt.clone();
      if (spec && spec.ringPattern !== 'uplight') iesPt.y += 2.6;
      else iesPt.y += 0.12;
      const placed = this.iesSystem.spawnIesLight(active.id, iesPt);
      if (placed) {
        const iesStorey = Math.max(0, Math.floor(iesPt.y / Math.max(1, this.activeDesign.storeyHeightM)));
        this.sunRig.registerInteriorShadowObject(placed.fixtureMeshes, iesStorey);
        this.sunRig.applyActiveShadingToMeshes(placed.fixtureMeshes);
        this.collapsedOutlinerGroups.delete('IES Photometric Lights');
        this.renderOutlinerTree();
        this.recordUndoState();
        this.toast(`Placed IES Light "${active.name}" at ${active.lastSurfaceLabel}`);
        if (!keepPlacing) {
          this.surfacePlacer.cancel();
          this.updatePlacementHud(null);
          this.setGizmoMode('select'); // Always return tool icon cleanly back to Select [Q]!
          this.selectIesLight(placed);
        }
      }
    }
  }

  // ==================== INTERACTIVE TOUR MINIMAP ====================
  private setMinimapVisible(v: boolean): void {
    this.minimapVisible = v;
    this.tourMinimap.setVisible(v);
    document.getElementById('tourMinimapDock')?.classList.toggle('hidden', !v);
    document.getElementById('btnToggleMinimap')?.classList.toggle('active', v);
  }

  private renderMinimapStoreyTabs(): void {
    const wrap = document.getElementById('minimapStoreyTabs');
    if (!wrap) return;
    wrap.innerHTML = '';
    for (let s = 0; s < Math.max(1, this.activeDesign.storeyCount); s++) {
      const btn = document.createElement('button');
      btn.className = `minimap-storey-btn ${this.tourMinimap.getStorey() === s ? 'active' : ''}`;
      btn.textContent = `L${s}`;
      btn.addEventListener('click', () => {
        this.tourMinimap.setStorey(s);
        this.renderMinimapStoreyTabs();
      });
      wrap.appendChild(btn);
    }
  }

  private glideWalkCameraToPoint(worldX: number, worldZ: number, storey: number, label: string): void {
    const layer = document.getElementById('blueprintSplitLayer');
    if (layer && !layer.classList.contains('hidden') && this.splitPct > 55) {
      this.setSplitView(false);
    }
    if (this.activeStorey !== 'all' && storey > this.activeStorey) {
      this.setActiveStorey('all');
    }

    const eyeY = storey * this.activeDesign.storeyHeightM + 1.65;
    const endPos = new Vector3(worldX, eyeY, worldZ);
    // Aim gently toward the building center so user always faces into the room!
    const lookTarget = new Vector3(0, eyeY - 0.15, 0);
    if (Vector3.Distance(endPos, lookTarget) < 1.2) {
      lookTarget.set(worldX, eyeY - 0.1, worldZ - 4.0);
    }

    if (this.usePlayerInTour) {
      this.orbitCam.detachControl();
      this.walkCam.detachControl();
      void this.charController
        .activate(this.charSelector.selectedChar, endPos, lookTarget, this.activeDesign.storeyHeightM)
        .then(() => {
          this.scene.activeCamera = this.charController.camera;
        });
      this.tourMinimap.setStorey(storey);
      this.renderMinimapStoreyTabs();
      this.lastInteriorShadowStorey = storey;
      this.sunRig.setActiveInteriorShadowStorey(storey);
      document.getElementById('btnCamWalk')?.classList.add('active');
      document.getElementById('btnCamOrbit')?.classList.remove('active');
      document.getElementById('walkthroughInteractiveBar')?.classList.remove('hidden');
      document.getElementById('btnWtViewMode')?.classList.remove('hidden');
      this.toast(`🗺 Player → ${label} (WASD / Gamepad walk • [Z]/[A] Doors)`);
      return;
    }

    const startPos =
      this.scene.activeCamera === this.walkCam
        ? this.walkCam.position.clone()
        : this.orbitCam.position.clone();
    const startLook =
      this.scene.activeCamera === this.walkCam
        ? this.walkCam.getTarget().clone()
        : this.orbitCam.getTarget().clone();

    this.orbitCam.detachControl();
    this.scene.activeCamera = this.walkCam;
    this.walkCam.attachControl(this.canvas, true);
    this.walkCam.position.copyFrom(startPos);
    this.walkCam.setTarget(startLook);

    this.camGlide = { startPos, endPos, startLook, endLook: lookTarget, t: 0, dur: 0.55 };
    this.tourMinimap.setStorey(storey);
    this.renderMinimapStoreyTabs();
    this.lastInteriorShadowStorey = storey;
    this.sunRig.setActiveInteriorShadowStorey(storey);

    document.getElementById('btnCamWalk')?.classList.add('active');
    document.getElementById('btnCamPlayer')?.classList.remove('active');
    document.getElementById('btnCamOrbit')?.classList.remove('active');
    this.toast(`🗺 Minimap → ${label} (WASD walk • [Z] open/close doors)`);
  }

  // ==================== PROJECT FILE SYSTEM & UNDO / REDO ====================
  private captureProjectSnapshot(): ProjectSnapshot {
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      blueprintId: this.activeDesign.id,
      activeStorey: this.activeStorey,
      explodedStoreys: this.explodedStoreys,
      hdriId: this.sunRig.activeHdriId,
      timeHour: this.sunRig.timeHour,
      giMethod: this.sunRig.giMethod,
      furniture: this.matMgr.placedModels.map((f) => ({
        modelId: f.modelId,
        name: f.name,
        pos: ProjectHistoryManager.vecToArr(f.root.position),
        rot: ProjectHistoryManager.vecToArr(f.root.rotation),
        scale: ProjectHistoryManager.vecToArr(f.root.scaling),
        visible: f.visible,
        locked: f.locked,
      })),
      iesLights: this.iesSystem.placedLights.map((l) => ({
        profileId: l.profileId,
        name: l.name,
        pos: ProjectHistoryManager.vecToArr(l.root.position),
        intensity: l.intensity,
        kelvin: l.kelvin,
        angleDeg: l.angleDeg,
      })),
      meshMaterialOverrides: { ...this.meshMaterialOverrides },
      superDuperMaterialOverrides: this.superDuperMats?.exportOverrides() || {},
      meshPbrTweaks: this.captureMeshPbrTweaks(),
      superDuperPools: this.superDuperPools?.exportAll() || [],
      superDuperFlowerBeds: (this.superDuperFlowerBeds?.exportAll() || []) as unknown as ProjectSnapshot['superDuperFlowerBeds'],
      paintedRealGrass: this.realGrassPainter?.exportAll() || [],
      superDuperSmartEdges: (this.superDuperSmartEdge?.exportAll() || {}) as unknown as Record<string, Record<string, unknown>>,
      hiddenArchMeshNames: Array.from(this.hiddenArchMeshNames),
      lightPortalMeshNames: Array.from(this.lightPortalMeshNames),
      emissiveLights: Object.fromEntries(
        Array.from(this.emissiveLightEntries.entries()).map(([name, e]) => [
          name,
          { hex: e.hex, intensity: e.intensity, range: e.range, fakeOnly: e.fakeOnly },
        ])
      ),
      shopStudioLighting: this.isShopFitterScene
        ? {
            mood: this.activeShopLightingMood,
            ambientFill: Number((document.getElementById('slShopAmbientFill') as HTMLInputElement | null)?.value ?? 0.35),
            interiorKey: Number((document.getElementById('slShopInteriorKey') as HTMLInputElement | null)?.value ?? 1.25),
          }
        : undefined,
      archMeshTransforms: this.captureArchMeshTransforms(),
      customPlotSpec: this.activeDesign.isEmptyPlot
        ? {
            name: this.activeDesign.name,
            widthM: this.activeDesign.widthM,
            depthM: this.activeDesign.depthM,
            groundMaterial: this.activeDesign.plotGroundMaterial || 'garden_lawn_pbr',
            showBoundary: this.activeDesign.showPlotBoundary !== false,
          }
        : undefined,
    };
  }

  private captureArchMeshTransforms(): Record<string, { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }> {
    const out: Record<string, { pos: [number, number, number]; rot: [number, number, number]; scale: [number, number, number] }> = {};
    if (!this.activeResult) return out;
    for (const m of this.activeResult.root.getChildMeshes()) {
      const r = m.rotationQuaternion ? m.rotationQuaternion.toEulerAngles() : m.rotation;
      out[m.name] = {
        pos: [m.position.x, m.position.y, m.position.z],
        rot: [r.x, r.y, r.z],
        scale: [m.scaling.x, m.scaling.y, m.scaling.z],
      };
    }
    return out;
  }

  private clearShopStudioLighting(): void {
    for (const l of this.shopStudioLights) {
      try {
        l.dispose();
      } catch {}
    }
    this.shopStudioLights = [];
  }

  /**
   * Dedicated Next-Gen Indoor Shop Fitter Studio Lighting Rig:
   * - Tight 12m High-Res Sun Shadow Frustum (6x sharper raking sunlight shadows through storefront glass!)
   * - 4 Curated Retail Moods: Daylight Storefront, Evening Boutique, Commercial Studio, After-Hours Showcase
   */
  private installShopStudioLighting(mood: 'daylight' | 'boutique' | 'commercial' | 'showcase' | 'gallery' | 'luxury' = this.activeShopLightingMood): void {
    this.activeShopLightingMood = mood;
    this.clearShopStudioLighting();

    const moodCfg = {
      daylight: {
        giInt: 0.12, giSky: new Color3(0.92, 0.96, 1.0), giGnd: new Color3(0.76, 0.70, 0.62),
        spotInt: 1.15, spotCol: new Color3(1.0, 0.96, 0.91), spotCone: Math.PI * 0.54,
        accentInt: 0.85, accentCol: new Color3(1.0, 0.91, 0.78),
        envInt: 0.58, hemiInt: 0.16, keyInt: 1.25, timeHour: 15.2, sunAzimuth: 228,
      },
      boutique: {
        giInt: 0.06, giSky: new Color3(0.76, 0.82, 0.94), giGnd: new Color3(0.55, 0.45, 0.36),
        spotInt: 2.35, spotCol: new Color3(1.0, 0.88, 0.72), spotCone: Math.PI * 0.42,
        accentInt: 2.15, accentCol: new Color3(1.0, 0.82, 0.58),
        envInt: 0.30, hemiInt: 0.08, keyInt: 0.65, timeHour: 19.6, sunAzimuth: 255,
      },
      commercial: {
        giInt: 0.24, giSky: new Color3(0.98, 0.99, 1.0), giGnd: new Color3(0.84, 0.82, 0.80),
        spotInt: 2.10, spotCol: new Color3(0.98, 0.99, 1.0), spotCone: Math.PI * 0.62,
        accentInt: 1.2, accentCol: new Color3(1.0, 0.97, 0.93),
        envInt: 0.92, hemiInt: 0.32, keyInt: 1.55, timeHour: 12.2, sunAzimuth: 215,
      },
      showcase: {
        giInt: 0.04, giSky: new Color3(0.42, 0.54, 0.78), giGnd: new Color3(0.32, 0.28, 0.25),
        spotInt: 1.35, spotCol: new Color3(1.0, 0.85, 0.66), spotCone: Math.PI * 0.36,
        accentInt: 2.5, accentCol: new Color3(1.0, 0.78, 0.48),
        envInt: 0.20, hemiInt: 0.05, keyInt: 0.35, timeHour: 21.0, sunAzimuth: 240,
      },
      gallery: {
        giInt: 0.14, giSky: new Color3(0.95, 0.94, 0.92), giGnd: new Color3(0.70, 0.68, 0.66),
        spotInt: 1.75, spotCol: new Color3(1.0, 0.94, 0.85), spotCone: Math.PI * 0.44,
        accentInt: 1.6, accentCol: new Color3(1.0, 0.90, 0.76),
        envInt: 0.52, hemiInt: 0.18, keyInt: 1.65, timeHour: 13.5, sunAzimuth: 210,
      },
      luxury: {
        giInt: 0.10, giSky: new Color3(0.92, 0.96, 1.0), giGnd: new Color3(0.55, 0.56, 0.60),
        spotInt: 2.05, spotCol: new Color3(0.96, 0.98, 1.0), spotCone: Math.PI * 0.48,
        accentInt: 1.9, accentCol: new Color3(0.98, 0.96, 0.92),
        envInt: 0.68, hemiInt: 0.14, keyInt: 1.95, timeHour: 11.2, sunAzimuth: 195,
      },
    }[mood];

    // Ultra-optimized 2-light gallery studio rig (Front Bay + Rear Bay) — stays strictly inside WebGPU's 5-light budget with Sun + InteriorKey + HemiFill!
    const bayPositions: Array<[number, number, number, number]> = [
      [-3.4, 3.05, 0.4, moodCfg.spotInt * 1.35],
      [ 3.4, 3.05, 0.4, moodCfg.spotInt * 1.35],
    ];
    bayPositions.forEach(([x, y, z, intensity], idx) => {
      const pl = new PointLight(`ShopStudio_GalleryBay_${idx + 1}`, new Vector3(x, y, z), this.scene);
      pl.diffuse = moodCfg.spotCol;
      pl.specular = new Color3(1.0, 0.98, 0.95);
      pl.intensity = intensity;
      pl.range = 14.0;
      pl.falloffType = Light.FALLOFF_PHYSICAL;
      this.shopStudioLights.push(pl);
    });

    // 4. Tighten Sun Shadow Frustum strictly to the 18m shop footprint for 6x sharper raking shadows!
    this.sunRig.timeHour = moodCfg.timeHour;
    this.sunRig.sunLight.autoCalcShadowZBounds = false;
    this.sunRig.sunLight.shadowOrthoScale = 0.08;
    this.sunRig.sunLight.orthoLeft = -12;
    this.sunRig.sunLight.orthoRight = 12;
    this.sunRig.sunLight.orthoTop = 12;
    this.sunRig.sunLight.orthoBottom = -12;
    this.scene.environmentIntensity = moodCfg.envInt;
    this.sunRig.interiorLightsOn = true;
    this.sunRig.updateSunAndHdri();
    // 100+ FPS GPU Optimization: Refresh the 2048px outdoor sun shadow map ONCE per lighting change instead of every frame!
    const sunShadowMap = this.sunRig.shadowGen?.getShadowMap();
    if (sunShadowMap) {
      sunShadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      sunShadowMap.resetRefreshCounter();
    }
    // Render interior shadow map every 4th frame (4x GPU shadow throughput -> ~100 FPS in Shop Fitter!)
    for (const rig of this.sunRig.interiorShadowRigs) {
      const ism = rig.sg.getShadowMap();
      if (ism) {
        ism.refreshRate = 4;
        ism.resetRefreshCounter();
      }
    }
    // Dial down unshadowed hemi fill & balance overhead shadow-casting interior key light for real contrast!
    this.sunRig.hemiLight.intensity = moodCfg.hemiInt;
    for (const rig of this.sunRig.interiorShadowRigs) {
      rig.light.intensity = moodCfg.keyInt;
    }
    const ambSl = document.getElementById('slShopAmbientFill') as HTMLInputElement | null;
    const ambVal = document.getElementById('valShopAmbientFill');
    const ambLevel = Number((moodCfg.hemiInt + moodCfg.giInt).toFixed(2));
    if (ambSl) ambSl.value = String(ambLevel);
    if (ambVal) ambVal.textContent = ambLevel.toFixed(2);
    const keySl = document.getElementById('slShopInteriorKey') as HTMLInputElement | null;
    const keyVal = document.getElementById('valShopInteriorKey');
    if (keySl) keySl.value = String(moodCfg.keyInt);
    if (keyVal) keyVal.textContent = moodCfg.keyInt.toFixed(2);

    // Update Shop Mood button highlights
    const moodBtns: Record<string, string> = {
      daylight: 'btnShopMoodDaylight',
      boutique: 'btnShopMoodBoutique',
      commercial: 'btnShopMoodCommercial',
      showcase: 'btnShopMoodShowcase',
      gallery: 'btnShopMoodGallery',
      luxury: 'btnShopMoodLuxury',
    };
    Object.entries(moodBtns).forEach(([k, id]) => {
      document.getElementById(id)?.classList.toggle('active', k === mood);
    });
  }

  /**
   * Keeps a roof, ceiling, or glass component 100% VISIBLE while allowing directional sunlight & shadows to pass right through it!
   */
  private setMeshLightPortal(mesh: AbstractMesh, enabled: boolean): void {
    const sg = this.sunRig?.shadowGen;
    if (enabled) {
      this.lightPortalMeshNames.add(mesh.name);
      sg?.removeShadowCaster(mesh, false);
    } else {
      this.lightPortalMeshNames.delete(mesh.name);
      if (mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        sg?.addShadowCaster(mesh, false);
      }
    }
    sg?.getShadowMap()?.resetRefreshCounter();
  }

  /**
   * Turns any selected object into either:
   * - Emissive Light (fakeOnly=false): high-HDR bloom glow + evenly distributed real-time room lights
   * - Fake Glow (fakeOnly=true): pure AAA uniform visual glow & HDR bloom with ZERO lights & ZERO FPS cost!
   */
  private applyEmissiveLightToMesh(mesh: AbstractMesh, hex: string, intensity: number, range: number, fakeOnly = false): void {
    const col = Color3.FromHexString(hex);
    let mat = mesh.material;
    if (!mat || !(mat instanceof PBRMaterial)) {
      const pbr = new PBRMaterial(`EmissiveLightMat_${mesh.name}`, this.scene);
      pbr.albedoColor = col.clone();
      pbr.roughness = 0.94;
      pbr.metallic = 0.0;
      pbr.backFaceCulling = false;
      mesh.material = pbr;
      mat = pbr;
    } else if (this.scene.meshes.filter((m) => m.material === mat).length > 1) {
      const cloned = mat.clone(`EmissiveLightMat_${mesh.name}`);
      if (cloned) {
        mesh.material = cloned;
        mat = cloned;
      }
    }
    if (mat instanceof PBRMaterial) {
      // Scale emissive HDR radiance strongly so Bloom produces a vivid, dramatic AAA visual glow!
      const hdrBoost = 1.0 + intensity * 0.42;
      mat.emissiveColor = col.scale(hdrBoost);
      mat.emissiveIntensity = Math.max(1.0, intensity);
      mat.albedoColor = Color3.Lerp(col, Color3.White(), 0.78);
      mat.roughness = 0.95;
      mat.metallic = 0.0;
      mat.clearCoat.isEnabled = false;
      mat.unlit = fakeOnly; // Pure uniform AAA self-glow with zero lighting cost when fakeOnly is true!
    }

    // Keep HDR Bloom crisp so ONLY true HDR emissive lights glow (NEVER blow out white stucco or clouds in Villa Solis!)
    if (this.sunRig.pipeline) {
      this.sunRig.pipeline.bloomEnabled = true;
      const safeThreshold = this.isShopFitterScene ? 1.18 : 1.48;
      this.sunRig.pipeline.bloomThreshold = Math.max(safeThreshold, this.sunRig.pipeline.bloomThreshold);
      if (this.isShopFitterScene) {
        this.sunRig.pipeline.bloomWeight = Math.max(this.sunRig.pipeline.bloomWeight, Math.min(0.42, 0.16 + intensity * 0.014));
      }
    }

    const existing = this.emissiveLightEntries.get(mesh.name);
    if (existing) {
      for (const l of existing.lights) {
        try { l.dispose(); } catch { /* ignore */ }
      }
    }

    if (fakeOnly) {
      this.emissiveLightEntries.set(mesh.name, { hex, intensity, range, fakeOnly: true, lights: [] });
      return;
    }

    mesh.computeWorldMatrix(true);
    const bi = mesh.getBoundingInfo()?.boundingBox;
    const minW = bi ? bi.minimumWorld : mesh.getAbsolutePosition().subtract(new Vector3(0.2, 0.2, 0.2));
    const maxW = bi ? bi.maximumWorld : mesh.getAbsolutePosition().add(new Vector3(0.2, 0.2, 0.2));
    const center = bi ? bi.centerWorld.clone() : mesh.getAbsolutePosition().clone();
    const dx = maxW.x - minW.x;
    const dy = maxW.y - minW.y;
    const dz = maxW.z - minW.z;
    const baseY = center.y > 2.2 ? Math.max(0.4, minW.y - 0.28) : center.y;

    const positions: Vector3[] = [];
    if (dx > 1.6 && dx >= dz && dx >= dy) {
      for (const t of [0.16, 0.5, 0.84]) {
        positions.push(new Vector3(minW.x + dx * t, baseY, center.z));
      }
    } else if (dz > 1.6 && dz >= dx && dz >= dy) {
      for (const t of [0.16, 0.5, 0.84]) {
        positions.push(new Vector3(center.x, baseY, minW.z + dz * t));
      }
    } else if (dy > 1.6 && dy >= dx && dy >= dz) {
      for (const t of [0.2, 0.5, 0.8]) {
        positions.push(new Vector3(center.x, minW.y + dy * t, center.z));
      }
    } else {
      positions.push(new Vector3(center.x, baseY, center.z));
    }

    const perLightInt = (Math.min(8.0, intensity) * 0.95) / Math.pow(positions.length, 0.65);
    const lights: PointLight[] = positions.map((pos, idx) => {
      const pl = new PointLight(`EmissiveObjLight_${mesh.name}_${idx}`, pos, this.scene);
      pl.falloffType = Light.FALLOFF_PHYSICAL;
      pl.diffuse = col.clone();
      pl.specular = Color3.Lerp(col, Color3.White(), 0.35);
      pl.intensity = perLightInt;
      pl.range = range;
      pl.excludedMeshes = [mesh];
      return pl;
    });
    this.emissiveLightEntries.set(mesh.name, { hex, intensity, range, fakeOnly: false, lights });
  }

  private removeEmissiveLightFromMesh(mesh: AbstractMesh): void {
    const entry = this.emissiveLightEntries.get(mesh.name);
    if (entry) {
      for (const l of entry.lights) {
        try { l.dispose(); } catch { /* ignore */ }
      }
      this.emissiveLightEntries.delete(mesh.name);
    }
    if (mesh.material instanceof PBRMaterial) {
      mesh.material.emissiveColor = Color3.Black();
      mesh.material.emissiveIntensity = 1.0;
    }
  }

  private clearAllEmissiveLights(): void {
    for (const entry of this.emissiveLightEntries.values()) {
      for (const l of entry.lights) {
        try { l.dispose(); } catch { /* ignore */ }
      }
    }
    this.emissiveLightEntries.clear();
  }

  /**
   * Toggles Super-Optimized Interior Studio Mode for Shop Fitter:
   * - Removes Horizons, Infinite Ground Ring, Outer Ground Plane 2, Dynamic Sky Clouds & Hero Clouds
   * - Keeps ONLY Ground Plane 1 (centre plane) beneath the shop
   * - Freezes static shop mesh world matrices for maximum FPS
   * - Confines Orbit Camera, Walkthrough Camera & 3rd-Person Player strictly inside the shop interior!
   */
  private applyShopFitterStudioMode(enabled: boolean): void {
    document.body.classList.toggle('mode-shop-fitter', enabled);
    const shopSec = document.getElementById('shopLightingSection');
    shopSec?.classList.toggle('hidden', !enabled);
    // Update Scatter button label to reflect Interior Scatter in Shop Fitter vs Exterior Scatter in Villa Solis
    const scatterBtn = document.getElementById('btnToolScatter');
    if (scatterBtn) {
      scatterBtn.textContent = enabled ? '📦 Interior Scatter [⇧X]' : '🌿 Scatter [⇧X]';
    }
    if (enabled) {
      document.getElementById('shopLightingBody')?.classList.remove('hidden');
      const chev = document.getElementById('shopLightingChevron');
      if (chev) chev.textContent = '▾';
      this.ambientBirds?.setPreset('off');
      // Tailor-made Shop Fitter Post-Processing + 100 FPS fast MSAA/FXAA!
      if (this.sunRig.pipeline) {
        this.sunRig.pipeline.samples = 1;
        this.sunRig.pipeline.fxaaEnabled = true;
        this.sunRig.pipeline.bloomEnabled = true;
        this.sunRig.pipeline.bloomThreshold = 1.22;
        this.sunRig.pipeline.bloomWeight = 0.18;
        this.sunRig.pipeline.imageProcessing.exposure = 1.04;
        this.sunRig.pipeline.imageProcessing.contrast = 1.14;
        this.sunRig.pipeline.imageProcessing.vignetteEnabled = true;
        this.sunRig.pipeline.imageProcessing.vignetteWeight = 1.2;
      }
      // Apply Super Duper Street to the single inner ground plane in Shop Fitter!
      const innerGround = this.scene.getMeshByName('MapNG_RealWorld_Terrain');
      if (innerGround && !innerGround.isDisposed()) {
        innerGround.setEnabled(true);
        innerGround.isVisible = true;
        innerGround.isPickable = true;
        if (!this.meshMaterialOverrides[innerGround.name]) {
          this.superDuperMats?.applyToMesh(innerGround, 'pro_street', false);
        }
      }
    } else {
      this.ambientBirds?.setPreset('thermal_soar');
      // Restore crisp non-blown-out Villa Solis exterior/interior post-processing!
      if (this.sunRig.pipeline) {
        this.sunRig.pipeline.samples = 2;
        this.sunRig.pipeline.bloomEnabled = true;
        this.sunRig.pipeline.bloomThreshold = 1.48;
        this.sunRig.pipeline.bloomWeight = 0.08;
        this.sunRig.pipeline.imageProcessing.exposure = 0.98;
        this.sunRig.pipeline.imageProcessing.contrast = 1.10;
        this.sunRig.pipeline.imageProcessing.vignetteWeight = 1.1;
      }
    }
    if (enabled) {
      if (!this.savedExteriorState) {
        this.savedExteriorState = {
          horizonPreset: this.horizonBackdrop.currentPreset,
          infiniteHorizon: this.horizonBackdrop.infiniteHorizonEnabled,
          skyCloudsEnabled: this.skyClouds.enabled,
          heroCloudsEnabled: this.aerialHeroClouds.enabled,
          envIntensity: this.scene.environmentIntensity,
        };
      }
      // 1. Strip Horizons, Concentric Ring PNGs, Clouds, Hero Clouds & Outer Ground Planes (strict template isolation!)
      this.horizonBackdrop.setInfiniteHorizonEnabled(false);
      this.horizonBackdrop.setBackdropPreset('off');
      this.superDuperHorizons?.closeWorkspace();
      this.superDuperHorizons?.setAllRingsVisible(false);
      this.skyClouds.setEnabled(false);
      this.aerialHeroClouds.setEnabled(false);
      for (const m of this.scene.meshes) {
        if (!m || m.isDisposed()) continue;
        if (
          m.name === 'GroundPlane2_OuterEstateCollar' ||
          m.name.startsWith('TerrainOuterCollar_') ||
          m.name === 'Horizon_Infinite_Ground_Skirt'
        ) {
          m.setEnabled(false);
          m.isVisible = false;
          m.isPickable = false;
        }
      }

      // 2. Compute clean interior bounds from the loaded shop & freeze static matrices for peak FPS
      if (this.activeResult?.root) {
        const meshes = this.activeResult.root.getChildMeshes().filter((m) => !m.isDisposed());
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = 3.4;
        for (const m of meshes) {
          m.computeWorldMatrix(true);
          const bi = m.getBoundingInfo()?.boundingBox;
          if (bi) {
            minX = Math.min(minX, bi.minimumWorld.x);
            maxX = Math.max(maxX, bi.maximumWorld.x);
            minZ = Math.min(minZ, bi.minimumWorld.z);
            maxZ = Math.max(maxZ, bi.maximumWorld.z);
            maxY = Math.max(maxY, bi.maximumWorld.y);
          }
          // Auto-Light-Portal on storefront glass so raking sun shafts stream cleanly through glass doors!
          const mname = (m.name || '').toLowerCase();
          const mat = m.material instanceof PBRMaterial ? m.material : null;
          const matName = (mat?.name || '').toLowerCase();
          if (
            mname.includes('glass') ||
            mname.includes('window') ||
            matName.includes('glass') ||
            matName.includes('window') ||
            (mat && mat.alpha < 0.85)
          ) {
            this.setMeshLightPortal(m, true);
          }
          // Keep maxSimultaneousLights strictly at 5 for WebGPU DX12 sampler-stage safety (prevents blank dark screen!)
          if (mat) {
            mat.maxSimultaneousLights = 5;
          }
          // Calibrate terrazzo/shop floor roughness for realistic studio reflections
          if (m.metadata?.archType === 'floor' && mat) {
            mat.roughness = Math.min(mat.roughness ?? 0.5, 0.28);
            mat.clearCoat.isEnabled = true;
            mat.clearCoat.intensity = 0.28;
            mat.clearCoat.roughness = 0.22;
          }
          // Freeze static shop matrices & prune tiny <0.75m props from the outdoor sun shadow map (~350 fewer shadow draw calls/frame!)
          if (bi) {
            const maxSpan = Math.max(
              bi.maximumWorld.x - bi.minimumWorld.x,
              bi.maximumWorld.y - bi.minimumWorld.y,
              bi.maximumWorld.z - bi.minimumWorld.z
            );
            if (maxSpan < 0.75) {
              this.sunRig.shadowGen?.removeShadowCaster(m, false);
            }
          }
          m.freezeWorldMatrix();
          m.doNotSyncBoundingInfo = true;
        }
        if (Number.isFinite(minX) && Number.isFinite(maxX) && maxX - minX > 4) {
          const pad = 0.65;
          this.shopInteriorBounds = {
            minX: minX + pad,
            maxX: maxX - pad,
            minY: 0.45,
            maxY: Math.max(2.6, Math.min(3.15, maxY - 0.35)),
            minZ: minZ + pad,
            maxZ: maxZ - pad,
          };
        }
      }

      // 3. Confine 3rd-Person Player strictly INSIDE the shop, start Orbit Camera at exact Blender 23mm interior shot
      //    (slightly further back for a cleaner entrance view), and allow full aerial zoom-out (75m) in Editor Orbit view!
      const b = this.shopInteriorBounds;
      this.charController.setStrictInteriorBounds(b.minX, b.maxX, b.minZ, b.maxZ);
      this.orbitCam.fov = 2 * Math.atan(12 / 23); // Exact 23mm full-frame (36x24mm) vertical FOV (~55.1 deg)
      this.orbitCam.lowerRadiusLimit = 0.55;
      this.orbitCam.upperRadiusLimit = 75.0; // Wide aerial zoom-out to inspect from above & place exterior lighting!
      this.orbitCam.lowerBetaLimit = 0.08;   // Full top-down aerial inspection
      this.orbitCam.upperBetaLimit = Math.PI * 0.49;
      // Exact Blender 23mm Camera composition, pulled slightly back to X = -6.37 for clean open-floor framing!
      this.orbitCam.setTarget(new Vector3(-0.72, 1.29, 0.97));
      this.orbitCam.alpha = Math.PI;
      this.orbitCam.beta = 1.522;
      this.orbitCam.radius = 5.65;

      // 4. Install Next-Gen Studio Interior Lighting (Daylight Storefront default)
      this.installShopStudioLighting('daylight');
    } else {
      this.clearShopStudioLighting();
      this.sunRig.hemiLight.intensity = 0.48;
      const sunShadowMap = this.sunRig.shadowGen?.getShadowMap();
      if (sunShadowMap) sunShadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
      for (const rig of this.sunRig.interiorShadowRigs) {
        const ism = rig.sg.getShadowMap();
        if (ism) ism.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONEVERYFRAME;
      }
      this.sunRig.sunLight.autoCalcShadowZBounds = true;
      this.sunRig.sunLight.shadowOrthoScale = 0.18;
      this.sunRig.sunLight.orthoLeft = Number.MIN_VALUE;
      this.sunRig.sunLight.orthoRight = Number.MIN_VALUE;
      this.sunRig.sunLight.orthoTop = Number.MIN_VALUE;
      this.sunRig.sunLight.orthoBottom = Number.MIN_VALUE;
      if (this.savedExteriorState) {
        this.horizonBackdrop.setInfiniteHorizonEnabled(this.savedExteriorState.infiniteHorizon);
        this.horizonBackdrop.setBackdropPreset(this.savedExteriorState.horizonPreset);
        this.skyClouds.setEnabled(this.savedExteriorState.skyCloudsEnabled);
        this.aerialHeroClouds.setEnabled(this.savedExteriorState.heroCloudsEnabled);
        this.scene.environmentIntensity = this.savedExteriorState.envIntensity;
        this.savedExteriorState = null;
      }
      this.superDuperHorizons?.setAllRingsVisible(true);
      for (const m of this.scene.meshes) {
        if (!m || m.isDisposed()) continue;
        if (
          m.name === 'MapNG_RealWorld_Terrain' ||
          m.name === 'GroundPlane2_OuterEstateCollar' ||
          m.name.startsWith('TerrainOuterCollar_') ||
          m.name === 'Horizon_Infinite_Ground_Skirt'
        ) {
          m.setEnabled(true);
          m.isVisible = true;
          m.isPickable = true;
        }
      }
      this.orbitCam.fov = 0.8;
      this.orbitCam.lowerRadiusLimit = 1.2;
      this.orbitCam.upperRadiusLimit = 120;
      this.orbitCam.lowerBetaLimit = 0.08;
      this.orbitCam.upperBetaLimit = Math.PI * 0.495;
    }
  }

  private applyDefaultLowpolyManStyle(): void {
    // User requested removing Lowpoly Male Standing completely from the app
    const toRemove = this.scene.meshes.filter((m) => {
      if (!m || m.isDisposed()) return false;
      const n = (m.name || '').toLowerCase();
      return n.includes('lowpoly male') || n.includes('lowpoly_male');
    });
    for (const m of toRemove) {
      if (this.activeResult?.bakeableMeshes) {
        const idx = this.activeResult.bakeableMeshes.indexOf(m as Mesh);
        if (idx >= 0) this.activeResult.bakeableMeshes.splice(idx, 1);
      }
      m.dispose();
    }
  }

  private getDevDefaultStorageKey(templateId: 'villa_solis' | 'shop_fitter' = this.activeTemplateId): string {
    return templateId === 'shop_fitter'
      ? 'archviz_dev_default_shop_fitter_v1'
      : 'archviz_dev_default_villa_solis_v1';
  }

  private getDevDefaultRaw(templateId: 'villa_solis' | 'shop_fitter' = this.activeTemplateId): string | null {
    const primary = localStorage.getItem(this.getDevDefaultStorageKey(templateId));
    if (primary) return primary;
    if (templateId === 'villa_solis') {
      return localStorage.getItem('archviz_studio_pro_dev_default_v1');
    }
    return null;
  }

  private async tryRestoreDevDefaultScene(templateId: 'villa_solis' | 'shop_fitter' = this.activeTemplateId): Promise<boolean> {
    try {
      let raw = this.getDevDefaultRaw(templateId);
      // Also check permanent disk backup (userData/dev_defaults/<templateId>.json) and pick whichever is newer!
      try {
        const resp = await fetch(`/api/dev-defaults/${templateId}`, { cache: 'no-store' });
        if (resp.ok) {
          const diskRaw = await resp.text();
          if (diskRaw) {
            if (!raw) {
              raw = diskRaw;
            } else {
              const localTs = Date.parse((JSON.parse(raw) as ProjectSnapshot).savedAt || '') || 0;
              const diskTs = Date.parse((JSON.parse(diskRaw) as ProjectSnapshot).savedAt || '') || 0;
              if (diskTs > localTs) raw = diskRaw;
            }
          }
        }
      } catch {
        // Web/offline mode without desktop bridge
      }
      if (!raw) return false;
      const snap = JSON.parse(raw) as ProjectSnapshot;
      if (snap && snap.version) {
        await this.restoreSnapshot(snap);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('[DevZone] Could not restore Dev Default Scene:', err);
      return false;
    }
  }

  private captureMeshPbrTweaks(): NonNullable<ProjectSnapshot['meshPbrTweaks']> {
    const out: NonNullable<ProjectSnapshot['meshPbrTweaks']> = {};
    if (!this.activeResult) return out;
    for (const m of this.activeResult.root.getChildMeshes()) {
      if (!(m.material instanceof PBRMaterial)) continue;
      const mat = m.material;
      const uvScale = mat.albedoTexture instanceof Texture ? mat.albedoTexture.uScale : 1.0;
      out[m.name] = {
        roughness: mat.roughness ?? 0.5,
        metallic: mat.metallic ?? 0.0,
        bumpLevel: mat.bumpTexture ? mat.bumpTexture.level : 0.8,
        uvScale,
        albedoHex: mat.albedoColor ? mat.albedoColor.toHexString() : '#ffffff',
        pomEnabled: Boolean(mat.useParallaxOcclusion),
        pomDepth: mat.parallaxScaleBias ?? 0.045,
        clearCoatIntensity: mat.clearCoat?.isEnabled ? (mat.clearCoat.intensity ?? 0) : 0,
        clearCoatRoughness: mat.clearCoat?.roughness ?? 0.08,
        specF0: mat.metallicF0Factor ?? 0.8,
        envRefl: mat.environmentIntensity ?? 1.0,
      };
    }
    return out;
  }

  private recordUndoState(): void {
    if (this.isRestoringSnapshot) return;
    this.historyMgr.pushSnapshot(this.captureProjectSnapshot());
    this.syncUndoRedoButtons();
  }

  private syncUndoRedoButtons(): void {
    const u = document.getElementById('btnUndo') as HTMLButtonElement | null;
    const r = document.getElementById('btnRedo') as HTMLButtonElement | null;
    if (u) u.disabled = !(this.historyMgr.canUndo() || this.quickUndoStack.length > 0 || (this.cubeGrid?.active && this.cubeGrid?.canUndo()));
    if (r) r.disabled = !(this.historyMgr.canRedo() || this.quickRedoStack.length > 0 || (this.cubeGrid?.active && this.cubeGrid?.canRedo()));
  }

  private async restoreSnapshot(snap: ProjectSnapshot): Promise<void> {
    this.isRestoringSnapshot = true;
    try {
      if (snap.customPlotSpec) {
        const samePlot =
          this.activeDesign.isEmptyPlot &&
          this.activeDesign.widthM === snap.customPlotSpec.widthM &&
          this.activeDesign.depthM === snap.customPlotSpec.depthM &&
          this.activeDesign.plotGroundMaterial === snap.customPlotSpec.groundMaterial &&
          this.activeDesign.showPlotBoundary === snap.customPlotSpec.showBoundary;
        if (!samePlot) {
          const restoredPlot = createEmptyPlotBlueprint(snap.customPlotSpec);
          restoredPlot.id = snap.blueprintId;
          await this.loadBlueprint(restoredPlot, false, true);
        }
      } else if (snap.blueprintId !== this.activeDesign.id) {
        // NEVER fall back to RESIDENTIAL_4BED_DOUBLE_BLUEPRINT when undoing inside an imported Blender Building or New Scene!
        const preset = BLUEPRINT_PRESETS.find((b) => b.id === snap.blueprintId);
        if (preset) {
          await this.loadBlueprint(preset, false, true);
        }
      }

      this.clearSelection();

      // SNAPPY IN-PLACE DIFFING (< 5ms): Reuse existing placed models by modelId without network reloads!
      const poolByModel = new Map<string, PlacedFurnitureItem[]>();
      for (const existing of this.matMgr.placedModels) {
        const arr = poolByModel.get(existing.modelId) || [];
        arr.push(existing);
        poolByModel.set(existing.modelId, arr);
      }

      const nextPlaced: PlacedFurnitureItem[] = [];
      for (const f of snap.furniture) {
        const s = Math.max(0, Math.floor(f.pos[1] / Math.max(1, this.activeDesign.storeyHeightM)));
        const bucket = poolByModel.get(f.modelId);
        let item: PlacedFurnitureItem | null = bucket && bucket.length > 0 ? bucket.shift()! : null;

        if (!item) {
          item = await this.matMgr.spawnLibraryModel(
            f.modelId,
            new Vector3(f.pos[0], f.pos[1], f.pos[2]),
            f.rot[1],
            1.0,
            s,
            this.activeDesign.storeyHeightM
          );
          // spawnLibraryModel pushed to placedModels; we'll replace the array cleanly below
        }

        if (item) {
          item.storey = s;
          item.baseLocalY = f.pos[1] - s * this.activeDesign.storeyHeightM;
          item.root.position.set(f.pos[0], f.pos[1], f.pos[2]);
          item.root.rotation.set(f.rot[0], f.rot[1], f.rot[2]);
          item.root.scaling.set(f.scale[0], f.scale[1], f.scale[2]);
          item.visible = f.visible;
          item.locked = f.locked;
          item.root.setEnabled(f.visible);
          nextPlaced.push(item);
        }
      }

      // Dispose any leftover furniture removed by this Undo/Redo step
      for (const leftovers of poolByModel.values()) {
        for (const oldItem of leftovers) {
          for (const m of oldItem.meshes) m.dispose();
          oldItem.root.dispose();
        }
      }
      this.matMgr.placedModels = nextPlaced;

      // Restore IES lights ONLY if changed (avoids needless WebGPU shadow/light recompilation lag on every Undo!)
      const iesSame =
        this.iesSystem.placedLights.length === snap.iesLights.length &&
        snap.iesLights.every((l, i) => {
          const cur = this.iesSystem.placedLights[i];
          return (
            cur &&
            cur.profileId === l.profileId &&
            Math.abs(cur.root.position.x - l.pos[0]) < 0.002 &&
            Math.abs(cur.root.position.y - l.pos[1]) < 0.002 &&
            Math.abs(cur.root.position.z - l.pos[2]) < 0.002 &&
            Math.abs(cur.intensity - l.intensity) < 0.5 &&
            Math.abs(cur.kelvin - l.kelvin) < 1
          );
        });
      if (!iesSame) {
        this.iesSystem.clear();
        for (const l of snap.iesLights) {
          this.iesSystem.spawnIesLight(
            l.profileId,
            new Vector3(l.pos[0], l.pos[1], l.pos[2]),
            l.intensity,
            l.kelvin,
            l.angleDeg
          );
        }
      }

      // Ensure Unified 3-Plane Ground (or 1-Plane Pro Street in Shop Fitter) is NEVER missing after snapshot restore!
      if (!this.terrainSystem.isActive || !this.terrainSystem.terrainMesh || this.terrainSystem.terrainMesh.isDisposed()) {
        this.initUnified3PlaneGround();
      }
      if (this.isShopFitterScene) {
        for (const sm of this.scene.meshes) {
          if (!sm || sm.isDisposed()) continue;
          if (sm.name === 'GroundPlane2_OuterEstateCollar' || sm.name.startsWith('TerrainOuterCollar_') || sm.name === 'Horizon_Infinite_Ground_Skirt') {
            sm.setEnabled(false);
            sm.isVisible = false;
            sm.isPickable = false;
          }
        }
      }

      // Restore architectural mesh visibility (deleted walls/floors/planes/etc.) across the ENTIRE scene AND material overrides!
      this.hiddenArchMeshNames = new Set(snap.hiddenArchMeshNames || []);
      // Never allow stale saved hidden lists to hide Ground Plane 1, or Ground Planes 2 & 3 in Villa Solis!
      this.hiddenArchMeshNames.delete('MapNG_RealWorld_Terrain');
      if (!this.isShopFitterScene) {
        this.hiddenArchMeshNames.delete('GroundPlane2_OuterEstateCollar');
        this.hiddenArchMeshNames.delete('Horizon_Infinite_Ground_Skirt');
      }
      this.meshMaterialOverrides = { ...snap.meshMaterialOverrides };
      for (const sm of this.scene.meshes) {
        if (!sm || sm.isDisposed()) continue;
        if (this.hiddenArchMeshNames.has(sm.name)) {
          sm.isVisible = false;
          sm.isPickable = false;
        }
      }
      if (this.activeResult) {
        for (const m of this.activeResult.root.getChildMeshes()) {
          // NEVER re-enable retired legacy ground planes (would cover Ground Plane 1 MapNG_RealWorld_Terrain!)
          if (m.name === 'Site_AAA_Estate_Lawn' || m.name === 'Plot_Land_Surface' || m.name.startsWith('PoolCut_Lawn_')) {
            m.setEnabled(false);
            m.isVisible = false;
            m.isPickable = false;
            continue;
          }
          const isHidden = this.hiddenArchMeshNames.has(m.name);
          m.isVisible = !isHidden;
          m.isPickable = !isHidden;
          const matId = this.meshMaterialOverrides[m.name];
          if (matId) {
            this.matMgr.applyMaterialToMesh(m, matId);
          } else if (this.archDefaultMaterials.has(m.name)) {
            m.material = this.archDefaultMaterials.get(m.name) || m.material;
          }
          const tw = snap.meshPbrTweaks?.[m.name];
          if (tw && m.material instanceof PBRMaterial) {
            m.material.roughness = tw.roughness;
            m.material.metallic = tw.metallic;
            if (m.material.bumpTexture) m.material.bumpTexture.level = tw.bumpLevel;
            if (tw.albedoHex) m.material.albedoColor = Color3.FromHexString(tw.albedoHex);
            for (const t of [m.material.albedoTexture, m.material.bumpTexture, m.material.metallicTexture]) {
              if (t instanceof Texture) {
                t.wrapU = Texture.WRAP_ADDRESSMODE;
                t.wrapV = Texture.WRAP_ADDRESSMODE;
                t.uScale = tw.uvScale;
                t.vScale = tw.uvScale;
              }
            }
            if (tw.pomEnabled) this.matMgr.packPomHeightIntoNormal(m.material);
            m.material.useParallax = tw.pomEnabled;
            m.material.useParallaxOcclusion = tw.pomEnabled;
            m.material.parallaxScaleBias = tw.pomDepth;
            if (typeof tw.clearCoatIntensity === 'number') {
              m.material.clearCoat.isEnabled = tw.clearCoatIntensity > 0.01;
              m.material.clearCoat.intensity = tw.clearCoatIntensity;
              if (tw.clearCoatIntensity > 0.01) m.material.clearCoat.indexOfRefraction = 1.52;
            }
            if (typeof tw.clearCoatRoughness === 'number') {
              m.material.clearCoat.roughness = tw.clearCoatRoughness;
            }
            if (typeof tw.specF0 === 'number') {
              m.material.metallicF0Factor = tw.specF0;
            }
            if (typeof tw.envRefl === 'number') {
              m.material.environmentIntensity = tw.envRefl;
            }
          }
        }

        // Restore Light Portals (visible meshes letting sunlight & shadows pass through) across BOTH Villa & Shop Fitter!
        if (snap.lightPortalMeshNames) {
          const portalSet = new Set(snap.lightPortalMeshNames);
          for (const m of this.activeResult.root.getChildMeshes()) {
            if (portalSet.has(m.name)) {
              this.setMeshLightPortal(m, true);
            }
          }
        }

        // Restore Emissive Light Objects (glowing meshes + matched real-time room illumination) across BOTH Villa & Shop Fitter!
        this.clearAllEmissiveLights();
        if (snap.emissiveLights) {
          for (const m of this.activeResult.root.getChildMeshes()) {
            const em = snap.emissiveLights[m.name];
            if (em) {
              this.applyEmissiveLightToMesh(m, em.hex, em.intensity, em.range, Boolean(em.fakeOnly));
            }
          }
        }
      }

      // Restore Shop Fitter Studio Lighting Mood & Ambient/Shadow Key sliders!
      if (snap.shopStudioLighting && this.isShopFitterScene) {
        this.installShopStudioLighting(snap.shopStudioLighting.mood);
        const amb = snap.shopStudioLighting.ambientFill;
        const key = snap.shopStudioLighting.interiorKey;
        this.sunRig.hemiLight.intensity = amb * 0.65;
        this.scene.environmentIntensity = Math.max(0.08, amb * 1.15);
        for (const rig of this.sunRig.interiorShadowRigs) {
          rig.light.intensity = key;
        }
        const ambSl = document.getElementById('slShopAmbientFill') as HTMLInputElement | null;
        const ambVal = document.getElementById('valShopAmbientFill');
        if (ambSl) ambSl.value = String(amb);
        if (ambVal) ambVal.textContent = amb.toFixed(2);
        const keySl = document.getElementById('slShopInteriorKey') as HTMLInputElement | null;
        const keyVal = document.getElementById('valShopInteriorKey');
        if (keySl) keySl.value = String(key);
        if (keyVal) keyVal.textContent = key.toFixed(2);
      }

      // Restore Super Duper Materials (Mown Grass, Concrete, Pro Wood, Pro Glass) & Super Duper Parametric Pools!
      this.superDuperMats?.restoreOverrides(snap.superDuperMaterialOverrides);
      if (snap.superDuperPools) {
        this.superDuperPools?.restoreAll(snap.superDuperPools);
      }
      if (snap.superDuperFlowerBeds) {
        this.superDuperFlowerBeds?.restoreAll(snap.superDuperFlowerBeds as unknown as SerializedFlowerBed[]);
      }
      if (snap.paintedRealGrass) {
        this.realGrassPainter?.restoreAll(snap.paintedRealGrass);
      }
      if (snap.superDuperSmartEdges) {
        this.superDuperSmartEdge?.restoreAll(snap.superDuperSmartEdges as unknown as Record<string, SuperDuperSmartEdgeParams>);
      }
      if (snap.archMeshTransforms && this.activeResult) {
        for (const m of this.activeResult.root.getChildMeshes()) {
          const xf = snap.archMeshTransforms[m.name];
          if (!xf) continue;
          m.position.set(xf.pos[0], xf.pos[1], xf.pos[2]);
          if (m.rotationQuaternion) m.rotationQuaternion = null;
          m.rotation.set(xf.rot[0], xf.rot[1], xf.rot[2]);
          m.scaling.set(xf.scale[0], xf.scale[1], xf.scale[2]);
          m.computeWorldMatrix(true);
        }
      }

      if (Math.abs(this.sunRig.timeHour - snap.timeHour) > 0.01) {
        this.sunRig.timeHour = snap.timeHour;
        this.sunRig.updateSunAndHdri();
      }
      if (snap.hdriId && snap.hdriId !== this.sunRig.activeHdriId) {
        this.sunRig.selectHdriById(snap.hdriId);
        this.renderHdriLibraryUI();
      }
      if (this.activeStorey !== snap.activeStorey) {
        this.setActiveStorey(snap.activeStorey);
      }
      if (this.explodedStoreys !== snap.explodedStoreys) {
        this.explodedStoreys = snap.explodedStoreys;
        this.bpGen.setExplodedView(this.explodedStoreys);
      }
      if (this.sunRig.shadingMode !== 'rendered') {
        this.sunRig.applyActiveShadingToMeshes(this.scene.meshes, true);
      }
      this.solidObstacleCacheTime = 0;
      this.renderOutlinerTree();
      this.syncBlueprintOverlayCanvas();
      this.syncUndoRedoButtons();
    } catch (err) {
      console.warn('[Undo/Redo] Snapshot restore recovered from error:', err);
    } finally {
      this.isRestoringSnapshot = false;
      this.hideScenePreloader();
    }
  }

  private clearGroundPlaneBorder(): void {
    if (this.groundPlaneSelectionBorder) {
      this.groundPlaneSelectionBorder.dispose();
      this.groundPlaneSelectionBorder = null;
    }
  }

  private showGroundPlaneBorder(mesh: AbstractMesh): void {
    this.clearGroundPlaneBorder();
    mesh.computeWorldMatrix(true);
    const bb = mesh.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    const y = Math.max(0.06, max.y + 0.06);
    const pts = [
      new Vector3(min.x, y, min.z),
      new Vector3(max.x, y, min.z),
      new Vector3(max.x, y, max.z),
      new Vector3(min.x, y, max.z),
      new Vector3(min.x, y, min.z),
    ];
    const border = MeshBuilder.CreateLines('GroundPlaneSelectionBorder', { points: pts }, this.scene);
    border.color = Color3.FromHexString('#ff6ec7');
    border.isPickable = false;
    border.renderingGroupId = 2;
    this.groundPlaneSelectionBorder = border;
  }

  // ==================== SELECTION OUTLINE & INSPECTOR ====================
  private applyLightBlueOutline(meshes: AbstractMesh[]): void {
    this.highlightLayer.removeAllMeshes();
    this.clearGroundPlaneBorder();
    const hotPink = Color3.FromHexString('#ff2ea6');
    // Generous stencil-blur outline vertex budget so chairs, cabinets, walls & detailed models highlight boldly!
    let added = 0;
    let totalVerts = 0;
    const MAX_OUTLINE_MESHES = 40;
    const MAX_OUTLINE_VERTS = 80000;
    for (const m of meshes) {
      if (
        m.name === 'MapNG_RealWorld_Terrain' ||
        (m.metadata as { archType?: string } | undefined)?.archType === 'groundPlane' ||
        (m.metadata as { archType?: string } | undefined)?.archType === 'terrain'
      ) {
        // Show a crisp Bubblegum Pink perimeter frame for Ground Planes 1/2/3 instead of washing the whole lawn solid pink!
        this.showGroundPlaneBorder(m);
        continue;
      }
      if (m instanceof Mesh && m.getTotalVertices() > 0) {
        const v = m.getTotalVertices();
        if (added >= MAX_OUTLINE_MESHES || (added > 0 && totalVerts + v > MAX_OUTLINE_VERTS)) continue;
        if (v > MAX_OUTLINE_VERTS && meshes.length > 1) continue;
        this.highlightLayer.addMesh(m, hotPink, true);
        added++;
        totalVerts += v;
      }
    }
  }

  private selectFurnitureItem(item: PlacedFurnitureItem | null): void {
    this.selectedIesLight = null;
    this.selectedFurniture = item;
    this.selectedNode = item ? item.root : null;
    this.bpOverlay.setSelectedUid(item ? item.uid : null);

    if (item) {
      this.applyLightBlueOutline(item.meshes);
      const firstMesh = item.meshes.find((m) => m instanceof Mesh && m.getTotalVertices() > 0) as Mesh | undefined;
      if (firstMesh) {
        this.uvEditor?.setTargetMesh(firstMesh);
        if (this.bakingEngine.isBaked) {
          const { url } = this.bakingEngine.getBakedPreviewDataUrlForMesh(firstMesh);
          if (url) this.uvEditor?.setLightmapPreviewUrl(url);
        }
      }
      if (!item.locked && this.gizmoMode !== 'select') {
        this.gizmoMgr.attachToNode(item.root);
      } else {
        this.gizmoMgr.attachToNode(null);
      }
    } else {
      this.highlightLayer.removeAllMeshes();
      this.gizmoMgr.attachToNode(null);
    }

    this.updateSelectionBar();
    this.syncSelectedInspectors();
    if (this.selectedFurniture) {
      this.collapsedOutlinerGroups.delete('Furniture, Plants & Tech');
    }
    this.renderOutlinerTree();
    if (this.selectedFurniture) {
      requestAnimationFrame(() => {
        const selRow = document.querySelector('#outlinerTree .outliner-row.selected');
        selRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }

  private selectIesLight(light: PlacedIesLight | null): void {
    this.selectedFurniture = null;
    this.selectedIesLight = light;
    this.selectedNode = light ? light.root : null;
    this.bpOverlay.setSelectedUid(null);

    if (light) {
      this.applyLightBlueOutline(light.fixtureMeshes);
      if (this.gizmoMode !== 'select') {
        this.gizmoMgr.attachToNode(light.root);
      } else {
        this.gizmoMgr.attachToNode(null);
      }
    } else {
      this.highlightLayer.removeAllMeshes();
      this.gizmoMgr.attachToNode(null);
    }

    this.updateSelectionBar();
    this.syncSelectedInspectors();
    if (light) {
      this.collapsedOutlinerGroups.delete('IES Photometric Lights');
    }
    this.renderOutlinerTree();
    if (light) {
      requestAnimationFrame(() => {
        const selRow = document.querySelector('#outlinerTree .outliner-row.selected');
        selRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }

  private selectArchMesh(mesh: AbstractMesh | null): void {
    this.selectedFurniture = null;
    this.selectedIesLight = null;
    this.selectedNode = mesh;
    this.bpOverlay.setSelectedUid(null);

    if (mesh) {
      this.applyLightBlueOutline([mesh]);
      if (mesh instanceof Mesh) {
        this.uvEditor?.setTargetMesh(mesh);
        if (this.bakingEngine.isBaked) {
          const { url } = this.bakingEngine.getBakedPreviewDataUrlForMesh(mesh);
          if (url) this.uvEditor?.setLightmapPreviewUrl(url);
        }
      }
      if (!this.lockedMeshIds.has(mesh.uniqueId) && this.gizmoMode !== 'select') {
        this.gizmoMgr.attachToNode(mesh);
      } else {
        this.gizmoMgr.attachToNode(null);
      }
    } else {
      this.highlightLayer.removeAllMeshes();
      this.gizmoMgr.attachToNode(null);
    }

    this.updateSelectionBar();
    this.syncSelectedInspectors();
    if (mesh) {
      // Auto-expand the Outliner group containing this component so viewport <-> outliner selection is always visible!
      const grpName =
        mesh.metadata?.archType === 'floor' ? 'Storey Floors & Slabs' : 'Architectural Shell & Components';
      this.collapsedOutlinerGroups.delete(grpName);
    }
    this.renderOutlinerTree();
    if (mesh) {
      requestAnimationFrame(() => {
        const selRow = document.querySelector('#outlinerTree .outliner-row.selected');
        selRow?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    }
  }

  private clearSelection(): void {
    this.multiSelectedNodes = [];
    this.selectedFurniture = null;
    this.selectedIesLight = null;
    this.selectedNode = null;
    this.gizmoMgr.attachToNode(null);
    this.highlightLayer.removeAllMeshes();
    this.clearGroundPlaneBorder();
    this.superDuperFlowerBeds?.setSelectedBed(null);
    this.bpOverlay.setSelectedUid(null);
    this.updateSelectionBar();
    this.syncSelectedInspectors();
  }

  private refreshMultiSelectHighlights(): void {
    this.highlightLayer.removeAllMeshes();
    const col = Color3.FromHexString('#ff2ea6');
    for (const node of this.multiSelectedNodes) {
      if (node instanceof Mesh) {
        this.highlightLayer.addMesh(node, col, true);
      } else if (node instanceof TransformNode) {
        for (const cm of node.getChildMeshes(false)) {
          if (cm instanceof Mesh) this.highlightLayer.addMesh(cm, col, true);
        }
      }
    }
  }

  private toggleMultiSelectNode(node: AbstractMesh | TransformNode): void {
    // Seed with current primary selection if starting a multi-selection
    if (
      this.multiSelectedNodes.length === 0 &&
      this.selectedNode &&
      this.selectedNode !== node &&
      (this.selectedNode instanceof AbstractMesh || this.selectedNode instanceof TransformNode)
    ) {
      this.multiSelectedNodes.push(this.selectedNode);
    }
    const idx = this.multiSelectedNodes.indexOf(node);
    if (idx >= 0) {
      this.multiSelectedNodes.splice(idx, 1);
      if (this.selectedNode === node) {
        this.selectedNode = this.multiSelectedNodes[this.multiSelectedNodes.length - 1] || null;
      }
    } else {
      this.multiSelectedNodes.push(node);
      this.selectedNode = node;
    }
    this.refreshMultiSelectHighlights();
    if (this.selectedNode && this.gizmoMode !== 'select') {
      this.gizmoMgr.attachToNode(this.selectedNode);
    } else if (!this.selectedNode) {
      this.gizmoMgr.attachToNode(null);
    }
    this.updateSelectionBar();
    this.syncSelectedInspectors();
    if (this.multiSelectedNodes.length > 1) {
      const nameEl = document.getElementById('inspObjName');
      if (nameEl) nameEl.textContent = `Multi-Selected (${this.multiSelectedNodes.length} objects)`;
      this.toast(`✨ Multi-Selected ${this.multiSelectedNodes.length} objects — Move / Rotate / Scale transforms all together!`);
    }
  }

  /**
   * Finds the nearest world-space vertex (or bounding corner) across visible scene objects within maxDistM.
   * Powers Vertex & Grid+Vertex snapping for BOTH object transforms and Super Duper Pool placement!
   */
  private findNearestSceneVertex(
    worldPt: Vector3,
    excludeNodes: Set<AbstractMesh | TransformNode>,
    maxDistM = 0.50
  ): Vector3 | null {
    let bestDistSq = maxDistM * maxDistM;
    let bestPt: Vector3 | null = null;
    const tmp = new Vector3();

    for (const m of this.scene.meshes) {
      if (!m || m.isDisposed() || !m.isVisible || m.getTotalVertices() === 0) continue;
      if (excludeNodes.has(m)) continue;
      let skipParent = false;
      let cur: TransformNode | AbstractMesh | null = m.parent as TransformNode | null;
      while (cur) {
        if (excludeNodes.has(cur)) { skipParent = true; break; }
        cur = cur.parent as TransformNode | null;
      }
      if (skipParent) continue;

      const ln = m.name.toLowerCase();
      if (
        ln.includes('lawn') || ln.includes('horizon') || ln.includes('cloud') || ln.includes('sky') ||
        ln.includes('gizmo') || ln.includes('snapguide') || ln.includes('sdpooldrag') || ln.includes('bird') ||
        ln.includes('grass') || ln.includes('brushring') || ln.includes('measureline')
      ) continue;

      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      // Fast AABB reject with margin
      if (
        worldPt.x < bb.minimumWorld.x - maxDistM || worldPt.x > bb.maximumWorld.x + maxDistM ||
        worldPt.z < bb.minimumWorld.z - maxDistM || worldPt.z > bb.maximumWorld.z + maxDistM ||
        worldPt.y < bb.minimumWorld.y - maxDistM * 2 || worldPt.y > bb.maximumWorld.y + maxDistM * 2
      ) continue;

      const pos = m.getVerticesData('position');
      const wm = m.getWorldMatrix();
      if (pos && pos.length <= 24000) {
        const stride = pos.length > 6000 ? 9 : 3;
        for (let i = 0; i < pos.length; i += stride) {
          Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], wm, tmp);
          const dx = tmp.x - worldPt.x;
          const dz = tmp.z - worldPt.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPt = tmp.clone();
          }
        }
      } else {
        // High-poly mesh fallback: snap to its 8 world bounding box corners
        for (const corner of bb.vectorsWorld) {
          const dx = corner.x - worldPt.x;
          const dz = corner.z - worldPt.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPt = corner.clone();
          }
        }
      }
    }
    return bestPt;
  }

  private getSelectedPrimaryMaterial(): PBRMaterial | null {
    if (this.selectedNode instanceof AbstractMesh) {
      if (this.selectedNode.material instanceof PBRMaterial) {
        if (this.selectedNode.material.albedoTexture) return this.selectedNode.material;
        // Also check child primitive meshes (e.g. GLB multi-primitive poster/laptop) for a textured sub-mesh!
        for (const cm of this.selectedNode.getChildMeshes(false)) {
          if (cm.material instanceof PBRMaterial && cm.material.albedoTexture) return cm.material;
        }
        return this.selectedNode.material;
      }
      // Handle MultiMaterial or TransformNode/empty parent holding textured child primitives!
      const rawMat = this.selectedNode.material as { subMaterials?: Array<Material | null> } | null;
      if (rawMat?.subMaterials) {
        const textured = rawMat.subMaterials.find((sm) => sm instanceof PBRMaterial && Boolean(sm.albedoTexture));
        if (textured instanceof PBRMaterial) return textured;
        const firstPbr = rawMat.subMaterials.find((sm) => sm instanceof PBRMaterial);
        if (firstPbr instanceof PBRMaterial) return firstPbr;
      }
      for (const cm of this.selectedNode.getChildMeshes(false)) {
        if (cm.material instanceof PBRMaterial && cm.material.albedoTexture) return cm.material;
      }
      for (const cm of this.selectedNode.getChildMeshes(false)) {
        if (cm.material instanceof PBRMaterial) return cm.material;
      }
    } else if (this.selectedNode instanceof TransformNode) {
      for (const cm of this.selectedNode.getChildMeshes(false)) {
        if (cm.material instanceof PBRMaterial && cm.material.albedoTexture) return cm.material;
      }
      for (const cm of this.selectedNode.getChildMeshes(false)) {
        if (cm.material instanceof PBRMaterial) return cm.material;
      }
    }
    if (this.selectedFurniture) {
      for (const m of this.selectedFurniture.meshes) {
        if (m.material instanceof PBRMaterial && m.material.albedoTexture) return m.material;
      }
      for (const m of this.selectedFurniture.meshes) {
        if (m.material instanceof PBRMaterial) return m.material;
      }
    }
    return null;
  }

  /** Extracts a browser-renderable / downloadable PNG Data URL from ANY Babylon Texture (including DynamicTexture, embedded GLB & WebGPU textures!). */
  private async extractTextureDataUrl(tex: Texture): Promise<string | null> {
    // 0. Live DynamicTexture (Super Duper procedural materials: Mown Grass, Concrete, Wood, Metal, Floor Tiles) — always read live canvas!
    if (tex instanceof DynamicTexture) {
      try {
        const srcCanvas = (tex.getContext() as unknown as CanvasRenderingContext2D)?.canvas;
        if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) {
          return srcCanvas.toDataURL('image/png');
        }
      } catch {}
    }
    const cached = this.texPreviewCache.get(tex);
    if (cached) return cached;
    const url = tex.url || '';
    // IMPORTANT: Babylon glTF loader names internal embedded textures "data:<file>_0" (NOT a valid image data URI!).
    // Only treat actual "data:image/..." strings as directly renderable!
    if (/^data:image\//i.test(url)) {
      this.texPreviewCache.set(tex, url);
      return url;
    }

    const drawSourceToPng = (img: CanvasImageSource, w: number, h: number): string | null => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const out = canvas.toDataURL('image/png');
        this.texPreviewCache.set(tex, out);
        return out;
      } catch {
        return null;
      }
    };

    const loadBlobUrlToPng = (blobUrl: string): Promise<string | null> =>
      new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(drawSourceToPng(img, img.naturalWidth || 512, img.naturalHeight || 512));
        img.onerror = () => resolve(null);
        img.src = blobUrl;
      });

    // 1. Direct blob/http/local URL (Super Duper & uploaded textures)
    if (/^(blob:|\/|https?:)/i.test(url)) {
      const png = await loadBlobUrlToPng(url);
      if (png) return png;
    }

    // 2. Embedded GLB InternalTexture raw buffer or HTMLImageElement/ImageBitmap (100% WebGPU-safe!)
    const itex = tex.getInternalTexture() as unknown as {
      _buffer?: ArrayBuffer | ArrayBufferView | string | HTMLImageElement | ImageBitmap;
      _source?: HTMLImageElement | ImageBitmap | HTMLCanvasElement;
      url?: string;
    } | null;
    if (itex) {
      if (itex._source) {
        const src = itex._source as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
        const png = drawSourceToPng(itex._source, src.naturalWidth || src.width || 512, src.naturalHeight || src.height || 512);
        if (png) return png;
      }
      const buf = itex._buffer;
      if (typeof buf === 'string' && /^(data:|blob:|\/|https?:)/i.test(buf)) {
        const png = await loadBlobUrlToPng(buf);
        if (png) return png;
      } else if (buf instanceof HTMLImageElement || (typeof ImageBitmap !== 'undefined' && buf instanceof ImageBitmap)) {
        const w = buf instanceof HTMLImageElement ? buf.naturalWidth : buf.width;
        const h = buf instanceof HTMLImageElement ? buf.naturalHeight : buf.height;
        const png = drawSourceToPng(buf, w || 512, h || 512);
        if (png) return png;
      } else if (buf && (buf instanceof ArrayBuffer || ArrayBuffer.isView(buf))) {
        const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const blobUrl = URL.createObjectURL(new Blob([bytes.slice()]));
        const png = await loadBlobUrlToPng(blobUrl);
        URL.revokeObjectURL(blobUrl);
        if (png) return png;
      }
    }

    // 3. GPU readPixels fallback (works for DynamicTexture & procedural textures)
    try {
      const sz = tex.getSize();
      const w = sz.width || 512;
      const h = sz.height || 512;
      const pixels = await tex.readPixels();
      if (!pixels || pixels.byteLength < w * h * 4) return null;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const imgData = ctx.createImageData(w, h);
      const src = new Uint8Array(pixels.buffer, pixels.byteOffset, Math.min(pixels.byteLength, w * h * 4));
      imgData.data.set(src);
      ctx.putImageData(imgData, 0, 0);
      const dataUrl = canvas.toDataURL('image/png');
      this.texPreviewCache.set(tex, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }

  private syncSelectedInspectors(): void {
    const matCard = document.getElementById('selectedMaterialInspector');
    const iesCard = document.getElementById('selectedIesInspector');

    if (this.selectedIesLight) {
      matCard?.classList.add('hidden');
      iesCard?.classList.remove('hidden');
      const l = this.selectedIesLight;
      const nameEl = document.getElementById('inspIesName');
      if (nameEl) nameEl.textContent = l.name;
      (document.getElementById('slIesInt') as HTMLInputElement).value = String(l.intensity);
      (document.getElementById('valIesInt') as HTMLElement).textContent = String(l.intensity);
      (document.getElementById('slIesKelvin') as HTMLInputElement).value = String(l.kelvin);
      (document.getElementById('valIesKelvin') as HTMLElement).textContent = `${l.kelvin}K`;
      (document.getElementById('slIesAngle') as HTMLInputElement).value = String(l.angleDeg);
      (document.getElementById('valIesAngle') as HTMLElement).textContent = `${l.angleDeg}°`;
      return;
    }

    iesCard?.classList.add('hidden');
    const sdParamsEl = document.getElementById('inspSuperDuperParams');
    const selectedPool = this.superDuperPools?.getPoolByMesh(this.selectedNode as AbstractMesh | TransformNode | null) || null;
    const selectedBedId = this.superDuperFlowerBeds?.getBedIdFromMesh(this.selectedNode as AbstractMesh | null) || null;
    const mat = this.getSelectedPrimaryMaterial() || selectedPool?.waterMat || null;
    if (!mat && !selectedPool && !selectedBedId) {
      if (sdParamsEl) { sdParamsEl.style.display = 'none'; sdParamsEl.innerHTML = ''; }
      matCard?.classList.add('hidden');
      return;
    }

    matCard?.classList.remove('hidden');
    const nameEl = document.getElementById('inspObjName');
    if (nameEl) {
      nameEl.textContent = selectedPool
        ? `Super Duper Pool (${selectedPool.params.widthM.toFixed(1)}m × ${selectedPool.params.lengthM.toFixed(1)}m)`
        : selectedBedId
        ? 'Super Duper Flower Bed (Railway Sleepers)'
        : this.getSelectedLabel();
    }

    // Auto-expose ALL Advanced Super Duper Settings in the right-hand Inspector for Pools, Flower Beds, Super Duper Materials & Smart Edge!
    const seParamsEl = document.getElementById('inspSmartEdgeParams');
    // Sync Light Portal & Emissive Light inspector controls for selected mesh(es)
    const lpBtn = document.getElementById('btnInspLightPortal');
    const emBtn = document.getElementById('btnInspEmissiveLight');
    const fgBtn = document.getElementById('btnInspFakeGlow');
    const emBadge = document.getElementById('lblEmissiveModeBadge');
    const emParamsEl = document.getElementById('inspEmissiveParams');
    const primaryMesh = this.selectedNode instanceof AbstractMesh ? this.selectedNode : null;
    if (lpBtn) {
      const isPortal = primaryMesh ? this.lightPortalMeshNames.has(primaryMesh.name) : false;
      lpBtn.classList.toggle('active', isPortal);
      lpBtn.textContent = isPortal ? '☀️ Light Portal: ON' : '☀️ Light Portal';
    }
    if (emBtn && emParamsEl) {
      const emEntry = primaryMesh ? this.emissiveLightEntries.get(primaryMesh.name) : undefined;
      emBtn.classList.toggle('active', Boolean(emEntry && !emEntry.fakeOnly));
      if (fgBtn) fgBtn.classList.toggle('active', Boolean(emEntry && emEntry.fakeOnly));
      emParamsEl.style.display = emEntry ? 'block' : 'none';
      if (emEntry) {
        if (emBadge) {
          emBadge.textContent = emEntry.fakeOnly ? '✨ FAKE GLOW (0 FPS COST)' : '💡 EMISSIVE LIGHT SOURCE';
        }
        const colIn = document.getElementById('inpEmissiveColor') as HTMLInputElement | null;
        const intSl = document.getElementById('slEmissiveIntensity') as HTMLInputElement | null;
        const intVal = document.getElementById('valEmissiveIntensity');
        const rngSl = document.getElementById('slEmissiveRange') as HTMLInputElement | null;
        const rngVal = document.getElementById('valEmissiveRange');
        if (colIn) colIn.value = emEntry.hex;
        if (intSl) intSl.value = String(emEntry.intensity);
        if (intVal) intVal.textContent = emEntry.intensity.toFixed(1);
        if (rngSl) rngSl.value = String(emEntry.range);
        if (rngVal) rngVal.textContent = `${emEntry.range.toFixed(1)}m`;
      }
    }
    if (sdParamsEl) {
      if (selectedPool) {
        this.superDuperPools.renderInspectorControls(selectedPool, sdParamsEl);
        sdParamsEl.style.display = 'block';
      } else if (selectedBedId) {
        this.superDuperFlowerBeds.renderInspectorControls(selectedBedId, sdParamsEl);
        sdParamsEl.style.display = 'block';
      } else {
        const sdMesh =
          this.selectedNode instanceof AbstractMesh
            ? this.selectedNode
            : this.selectedFurniture?.meshes.find((m) => m.getTotalVertices() > 0) || null;
        if (sdMesh && this.superDuperMats?.renderInspectorControls(sdMesh, sdParamsEl)) {
          sdParamsEl.style.display = 'block';
        } else {
          sdParamsEl.style.display = 'none';
          sdParamsEl.innerHTML = '';
        }
      }
    }
    if (seParamsEl) {
      const seMesh =
        this.selectedNode instanceof AbstractMesh
          ? this.selectedNode
          : this.selectedFurniture?.meshes.find((m) => m.getTotalVertices() > 0) || null;
      if (seMesh && this.superDuperSmartEdge?.renderInspectorControls(seMesh, seParamsEl)) {
        seParamsEl.style.display = 'block';
      } else {
        seParamsEl.style.display = 'none';
        seParamsEl.innerHTML = '';
      }
    }
    // Show 1-click "Sync Material Seamlessly to All 3 Ground Planes" button whenever any of the 3 ground planes is selected!
    const btnSyncGround = document.getElementById('btnSyncAllGroundPlanes');
    if (btnSyncGround) {
      const isGroundPlane = Boolean(
        this.selectedNode instanceof AbstractMesh && this.selectedNode.metadata?.archType === 'groundPlane'
      );
      btnSyncGround.style.display = isGroundPlane ? 'block' : 'none';
    }
    if (!mat) return;

    // Show ACTUAL PBR Texture Map Previews (Diffuse / Normal / Roughness)
    const renderTexSlot = (thumbId: string, labelId: string, tex: Texture | null | undefined, fallbackColor?: string) => {
      const thumbEl = document.getElementById(thumbId);
      const lblEl = document.getElementById(labelId);
      if (!thumbEl || !lblEl) return;

      if (tex && tex instanceof Texture) {
        const url = tex.url || '';
        const cached = tex instanceof DynamicTexture ? null : this.texPreviewCache.get(tex);
        const isRenderableUrl = /^(\/|https?:|data:image\/|blob:)/i.test(url);
        if (tex instanceof DynamicTexture) {
          try {
            const srcCanvas = (tex.getContext() as unknown as CanvasRenderingContext2D)?.canvas;
            if (srcCanvas && srcCanvas.width > 0) {
              thumbEl.style.backgroundImage = `url('${srcCanvas.toDataURL('image/png')}')`;
              thumbEl.style.backgroundSize = 'cover';
              thumbEl.textContent = '';
            }
          } catch {}
        } else if (cached) {
          thumbEl.style.backgroundImage = `url('${cached}')`;
          thumbEl.style.backgroundSize = 'cover';
          thumbEl.textContent = '';
        } else if (isRenderableUrl) {
          thumbEl.style.backgroundImage = `url('${url}')`;
          thumbEl.style.backgroundSize = 'cover';
          thumbEl.textContent = '';
        } else {
          // Embedded GLB texture: asynchronously read GPU pixels so the exact image (poster, laptop screen, logo) is visible!
          thumbEl.style.backgroundImage = 'none';
          thumbEl.style.backgroundColor = fallbackColor || '#263244';
          thumbEl.textContent = '…';
          void this.extractTextureDataUrl(tex).then((dataUrl) => {
            if (dataUrl) {
              thumbEl.style.backgroundImage = `url('${dataUrl}')`;
              thumbEl.style.backgroundSize = 'cover';
              thumbEl.textContent = '';
            } else {
              thumbEl.textContent = 'GLB Map';
            }
          });
        }
        const rawName = (url && !url.startsWith('data:') && !url.startsWith('blob:') ? url.split('/').pop() : tex.name) || 'Texture';
        const cleanName = rawName.replace(/\?.*$/, '').split(' ')[0];
        const sz = tex.getSize();
        lblEl.textContent = sz.width > 0 ? `${cleanName} (${sz.width}px)` : cleanName;
        lblEl.title = rawName;
      } else {
        thumbEl.style.backgroundImage = 'none';
        thumbEl.style.backgroundColor = fallbackColor || '#1e293b';
        thumbEl.textContent = 'None';
        lblEl.textContent = 'Click to add';
        lblEl.title = 'No texture assigned';
      }
    };

    renderTexSlot(
      'inspThumbDiffuse',
      'inspNameDiffuse',
      mat.albedoTexture instanceof Texture ? mat.albedoTexture : null,
      mat.albedoColor.toHexString()
    );
    renderTexSlot(
      'inspThumbNormal',
      'inspNameNormal',
      mat.bumpTexture instanceof Texture ? mat.bumpTexture : null,
      '#4f62a8'
    );
    renderTexSlot(
      'inspThumbRough',
      'inspNameRough',
      mat.metallicTexture instanceof Texture ? mat.metallicTexture : null,
      '#3b4252'
    );

    const rough = mat.roughness ?? 0.5;
    const metal = mat.metallic ?? 0.05;
    const bump = mat.bumpTexture ? mat.bumpTexture.level : 0.8;
    const uvScale = mat.albedoTexture instanceof Texture ? mat.albedoTexture.uScale : 1.0;

    (document.getElementById('slInspRough') as HTMLInputElement).value = String(rough);
    (document.getElementById('valInspRough') as HTMLElement).textContent = rough.toFixed(2);
    (document.getElementById('slInspMetal') as HTMLInputElement).value = String(metal);
    (document.getElementById('valInspMetal') as HTMLElement).textContent = metal.toFixed(2);
    const ccInt = mat.clearCoat?.isEnabled ? (mat.clearCoat.intensity ?? 0) : 0;
    const ccRough = mat.clearCoat?.roughness ?? 0.08;
    const specF0 = mat.metallicF0Factor ?? 0.8;
    const envRefl = mat.environmentIntensity ?? 1.0;
    const slCc = document.getElementById('slInspClearcoat') as HTMLInputElement | null;
    const valCc = document.getElementById('valInspClearcoat');
    if (slCc) slCc.value = String(ccInt);
    if (valCc) valCc.textContent = ccInt.toFixed(2);
    const slCcR = document.getElementById('slInspClearcoatRough') as HTMLInputElement | null;
    const valCcR = document.getElementById('valInspClearcoatRough');
    if (slCcR) slCcR.value = String(ccRough);
    if (valCcR) valCcR.textContent = ccRough.toFixed(2);
    const slF0 = document.getElementById('slInspSpecF0') as HTMLInputElement | null;
    const valF0 = document.getElementById('valInspSpecF0');
    if (slF0) slF0.value = String(specF0);
    if (valF0) valF0.textContent = specF0.toFixed(2);
    const slEnv = document.getElementById('slInspEnvRefl') as HTMLInputElement | null;
    const valEnv = document.getElementById('valInspEnvRefl');
    if (slEnv) slEnv.value = String(envRefl);
    if (valEnv) valEnv.textContent = `${envRefl.toFixed(2)}×`;
    (document.getElementById('slInspBump') as HTMLInputElement).value = String(bump);
    (document.getElementById('valInspBump') as HTMLElement).textContent = bump.toFixed(2);
    (document.getElementById('slInspUv') as HTMLInputElement).value = String(uvScale);
    (document.getElementById('valInspUv') as HTMLElement).textContent = `${uvScale.toFixed(2)}×`;
    const slAnti = document.getElementById('slInspAntiTile') as HTMLInputElement | null;
    const valAnti = document.getElementById('valInspAntiTile');
    const antiVal = mat.detailMap?.isEnabled ? Math.min(1, (mat.detailMap.diffuseBlendLevel || 0) / 0.42) : 0;
    if (slAnti) slAnti.value = String(antiVal);
    if (valAnti) valAnti.textContent = `${Math.round(antiVal * 100)}%`;
    (document.getElementById('inspAlbedoColor') as HTMLInputElement).value = mat.albedoColor.toHexString();

    // Sync Per-Object POM Micro-Displacement controls
    const chkInspPom = document.getElementById('chkInspPom') as HTMLInputElement | null;
    const slInspPom = document.getElementById('slInspPomDepth') as HTMLInputElement | null;
    const valInspPom = document.getElementById('valInspPomDepth');
    if (chkInspPom) chkInspPom.checked = Boolean(mat.useParallaxOcclusion);
    const pomD = Number.isFinite(mat.parallaxScaleBias) && mat.parallaxScaleBias > 0 ? mat.parallaxScaleBias : 0.045;
    if (slInspPom) slInspPom.value = String(pomD);
    if (valInspPom) valInspPom.textContent = pomD.toFixed(3);

    // Sync Full Transform Sliders (Move X/Y/Z, Rotate X/Y/Z, Non-Conformal Scale X/Y/Z)
    const node = this.selectedNode as TransformNode | AbstractMesh | null;
    if (node && 'position' in node) {
      const setN = (id: string, v: number) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el) el.value = v.toFixed(2);
      };
      setN('inpInspPosX', node.position.x);
      setN('inpInspPosY', node.position.y);
      setN('inpInspPosZ', node.position.z);
      const deg = 180 / Math.PI;
      setN('inpInspRotX', (node.rotation?.x || 0) * deg);
      setN('inpInspRotY', (node.rotation?.y || 0) * deg);
      setN('inpInspRotZ', (node.rotation?.z || 0) * deg);
      const sx = node.scaling?.x ?? 1;
      const sy = node.scaling?.y ?? 1;
      const sz = node.scaling?.z ?? 1;
      const setS = (id: string, valId: string, v: number) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        const vel = document.getElementById(valId);
        if (el) el.value = String(Math.max(0.1, Math.min(5, v)));
        if (vel) vel.textContent = `${v.toFixed(2)}×`;
      };
      setS('slInspScaleX', 'valInspScaleX', sx);
      setS('slInspScaleY', 'valInspScaleY', sy);
      setS('slInspScaleZ', 'valInspScaleZ', sz);
    }

    // 2-Way Outliner Sync: scroll active selected Outliner row smoothly into view!
    requestAnimationFrame(() => {
      document.querySelector('#outlinerTree .outliner-row.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }

  private populateInspectorMaterialDropdown(): void {
    const sel = document.getElementById('inspMatSwap') as HTMLSelectElement | null;
    if (!sel) return;
    sel.innerHTML = '<option value="">— Swap PBR Material —</option>';
    for (const m of this.matMgr.getVisibleMaterials()) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.name} (${m.category})`;
      sel.appendChild(opt);
    }
  }

  // ==================== MULTI-STOREY VISUALIZER (3D + CAD SYNC) ====================
  private renderStoreyControls(): void {
    const wrap = document.getElementById('storeyButtons');
    if (!wrap) return;
    wrap.innerHTML = '';

    const addBtn = (label: string, val: number | 'all') => {
      const btn = document.createElement('button');
      btn.className = `storey-btn ${this.activeStorey === val ? 'active' : ''}`;
      btn.textContent = label;
      btn.addEventListener('click', () => this.setActiveStorey(val));
      wrap.appendChild(btn);
    };

    addBtn('All', 'all');
    for (let s = this.activeDesign.storeyCount - 1; s >= 0; s--) {
      addBtn(s === 0 ? 'L0 Gnd' : `Level ${s}`, s);
    }
  }

  private setActiveStorey(storey: number | 'all'): void {
    this.activeStorey = storey;
    this.bpGen.setActiveStorey(storey);
    this.bpOverlay.setActiveStorey(storey);
    this.matMgr.syncFurnitureForStoreyFilter(storey, this.explodedStoreys, this.activeDesign.storeyHeightM);
    this.renderStoreyControls();

    const shadowStorey = storey === 'all' ? 0 : storey;
    this.lastInteriorShadowStorey = shadowStorey;
    this.sunRig.setActiveInteriorShadowStorey(shadowStorey);

    if (storey !== 'all') {
      const y = storey * this.activeDesign.storeyHeightM + 1.4;
      this.orbitCam.setTarget(new Vector3(0, y, 0));
      this.toast(`Storey Visualizer: Isolated Level ${storey} in both 3D & Technical CAD Views`);
    } else {
      this.toast('Storey Visualizer: Showing All Levels');
    }
  }

  // ==================== CAMERA FRAME (F) — ORBIT AROUND SELECTED OBJECT PIVOT ====================
  public frameSelectionOrScene(): void {
    this.bpOverlay.frameSelection();
    this.autoTourPlaying = false;
    this.camGlide = null;

    let center = new Vector3(0, this.activeDesign.storeyCount * this.activeDesign.storeyHeightM * 0.45, 0);
    let radius = Math.max(this.activeDesign.widthM, this.activeDesign.depthM) * 1.25 + this.activeDesign.storeyCount * 2.5;
    let hasObject = false;

    if (this.selectedFurniture) {
      this.selectedFurniture.root.computeWorldMatrix(true);
      const b = this.selectedFurniture.root.getHierarchyBoundingVectors(true);
      center = Vector3.Center(b.min, b.max);
      radius = Math.max(1.4, Vector3.Distance(b.min, b.max) * 1.45);
      hasObject = true;
    } else if (this.selectedIesLight) {
      center = this.selectedIesLight.root.position.clone();
      radius = 2.8;
      hasObject = true;
    } else if (this.selectedNode instanceof TransformNode && this.selectedNode.metadata?.playerPuppetKind) {
      center = this.selectedNode.position.add(new Vector3(0, 1.0, 0));
      radius = 4.2;
      hasObject = true;
    } else if (this.selectedNode instanceof AbstractMesh) {
      this.selectedNode.computeWorldMatrix(true);
      const bi = this.selectedNode.getBoundingInfo().boundingBox;
      center = bi.centerWorld.clone();
      radius = Math.max(1.8, bi.extendSizeWorld.length() * 2.3);
      hasObject = true;
    } else if (this.cubeGrid.active) {
      const selBounds = this.cubeGrid.getSelectionWorldBounds() || this.cubeGrid.getStructureWorldBounds();
      if (selBounds) {
        center = selBounds.center.clone();
        radius = Math.max(2.6, Vector3.Distance(selBounds.min, selBounds.max) * 1.35);
        hasObject = true;
      }
    }

    // Always switch cleanly to Orbit camera so dragging LMB immediately rotates around the framed object's Point of Interest!
    if (this.scene.activeCamera !== this.orbitCam) {
      const prevPos = this.walkCam.position.clone();
      this.switchToOrbit();
      // Preserve approximate viewing angle from walkCam while setting pivot to object center
      const offset = prevPos.subtract(center);
      if (offset.length() > 0.2) {
        this.orbitCam.setPosition(prevPos);
      }
    }

    this.orbitCam.lockedTarget = null;
    this.orbitCam.targetScreenOffset.set(0, 0);
    this.orbitCam.inertialAlphaOffset = 0;
    this.orbitCam.inertialBetaOffset = 0;
    this.orbitCam.inertialRadiusOffset = 0;
    this.orbitCam.inertialPanningX = 0;
    this.orbitCam.inertialPanningY = 0;

    if (this.orbitCam.beta < 0.14 || this.orbitCam.beta > Math.PI * 0.48) {
      this.orbitCam.beta = Math.PI * 0.36;
    }

    const clampedRadius = Math.max(this.orbitCam.lowerRadiusLimit || 0.55, Math.min(this.orbitCam.upperRadiusLimit || 120, radius));
    this.orbitGlide = {
      startTarget: this.orbitCam.target.clone(),
      endTarget: center.clone(),
      startRadius: this.orbitCam.radius,
      endRadius: clampedRadius,
      t: 0,
      dur: 0.36,
    };

    if (this.navGizmo.isOrthographic()) {
      this.orbitCam.target.copyFrom(center);
      this.orbitCam.radius = clampedRadius;
      this.orbitGlide = null;
      this.navGizmo.applyCameraProjection();
    }

    this.toast(
      hasObject
        ? `Framed "${this.getSelectedLabel()}" (F) — Drag LMB to orbit around object pivot`
        : `Framed "${this.activeDesign.name}" (F)`
    );
  }

  private getSelectedLabel(): string {
    if (this.selectedFurniture) return this.selectedFurniture.name;
    if (this.selectedIesLight) return this.selectedIesLight.name;
    if (this.selectedNode instanceof AbstractMesh) {
      return (this.selectedNode.metadata?.label as string) || this.selectedNode.name;
    }
    return this.activeDesign.name;
  }

  private setCubeGridMode(active: boolean): void {
    if (active) {
      this.clearSelection();
      this.surfacePlacer.cancel();
      this.updatePlacementHud(null);
      this.measureMode = false;
      this.setGizmoMode('select');
      if (this.scene.activeCamera !== this.orbitCam) {
        this.switchToOrbit();
      }
      this.setSplitView(false);
    }

    this.cubeGridSelectMode = false;
    this.cubeGrid.setActive(active);
    this.scene.skipPointerMovePicking = !active && this.gizmoMode === 'select';

    // While CubeGrid Grid-Drag is active: LMB selects/drags cells, RMB/MMB orbits & pans (just like UE5 Viewport!)
    const ptrInput = this.orbitCam.inputs.attached.pointers as ArcRotateCameraPointersInput | undefined;
    if (ptrInput) {
      ptrInput.buttons = active ? [1, 2] : [0, 1, 2];
    }

    document.getElementById('btnToolCubeGrid')?.classList.toggle('active', active);
    document.getElementById('cubeGridHud')?.classList.toggle('hidden', !active);
    document.getElementById('btnCgModeGrid')?.classList.toggle('active', true);
    document.getElementById('btnCgModeSelect')?.classList.toggle('active', false);

    if (active) {
      this.toast('🧱 UE5 CubeGrid Active — LMB Drag to select cells • [E] Pull • [Q] Push/Carve • RMB Drag to Orbit!');
    }
  }

  private setCubeGridSubMode(selectMode: boolean): void {
    if (!this.cubeGrid.active) return;
    this.cubeGridSelectMode = selectMode;
    this.cubeGrid.handlePointerUp();

    const ptrInput = this.orbitCam.inputs.attached.pointers as ArcRotateCameraPointersInput | undefined;
    if (ptrInput) {
      ptrInput.buttons = selectMode ? [0, 1, 2] : [1, 2];
    }
    this.scene.skipPointerMovePicking = selectMode && this.gizmoMode === 'select';

    document.getElementById('btnCgModeGrid')?.classList.toggle('active', !selectMode);
    document.getElementById('btnCgModeSelect')?.classList.toggle('active', selectMode);

    this.toast(
      selectMode
        ? '🖱 CubeGrid Select Mode — LMB selects objects & orbits freely (click Grid Drag to resume cell extrusion)'
        : '🔲 CubeGrid Grid Drag Mode — LMB drags cells • [E] Pull • [Q] Push/Carve'
    );
  }

  private syncCubeGridHud(st: CubeGridHudState): void {
    const lbl = document.getElementById('cgSelectionLabel');
    if (lbl) lbl.textContent = st.selectionLabel;

    const pullBtn = document.getElementById('btnCgPull');
    if (pullBtn) pullBtn.textContent = `⬆ Pull +${st.pushPullDepthM.toFixed(2).replace(/\.00$/, '')}m [E]`;
    const pushBtn = document.getElementById('btnCgPush');
    if (pushBtn) pushBtn.textContent = `⬇ Push -${st.pushPullDepthM.toFixed(2).replace(/\.00$/, '')}m [Q]`;

    const undoBtn = document.getElementById('btnCgUndo') as HTMLButtonElement | null;
    if (undoBtn) undoBtn.disabled = !st.canUndo;
    const redoBtn = document.getElementById('btnCgRedo') as HTMLButtonElement | null;
    if (redoBtn) redoBtn.disabled = !st.canRedo;

    document.querySelectorAll<HTMLButtonElement>('.cg-grid-chip').forEach((btn) => {
      const v = parseFloat(btn.dataset.cgstep || '0.5');
      btn.classList.toggle('active', Math.abs(v - st.gridSizeM) < 0.01);
    });
    document.querySelectorAll<HTMLButtonElement>('.cg-depth-chip').forEach((btn) => {
      const v = parseFloat(btn.dataset.cgdepth || '0.5');
      btn.classList.toggle('active', Math.abs(v - st.pushPullDepthM) < 0.01);
    });
    const selMat = document.getElementById('selCgMaterial') as HTMLSelectElement | null;
    if (selMat && selMat.value !== st.materialId) {
      selMat.value = st.materialId;
    }
  }

  /**
   * Push-carves the selected CubeGrid wall region (floor-safe, full wall thickness!) and cleanly fits
   * a real 3D SketchUp Window (with UE5 Thin-Walled Glass!) OR a fully functional Interactive Hinged Smart-Lock Door!
   */
  private async carveAndInsertCubeGridOpening(kind: 'window' | 'door', assetId: string): Promise<void> {
    const sel = this.cubeGrid.getSelection();
    if (!sel || sel.axis === 1) {
      this.toast(
        kind === 'window'
          ? 'Drag a rectangle on a vertical CubeGrid WALL face first, then click 🪟 Carve & Insert Window!'
          : 'Drag a doorway rectangle on a vertical CubeGrid WALL face first, then click 🚪 Carve Interactive Door!'
      );
      return;
    }

    const opening = this.cubeGrid.carveWallOpening(8, kind === 'door');
    if (!opening) return;

    const rootUrl = kind === 'window' ? '/assets/models/windows/' : '/assets/models/doors/';
    const fileName = `${assetId}.glb`;
    const uid = `cg_${kind}_${Date.now()}`;

    try {
      const imported = await SceneLoader.ImportMeshAsync('', rootUrl, fileName, this.scene);
      const holder = new TransformNode(uid, this.scene);
      holder.parent = this.cubeGrid.root;

      const inner = new TransformNode(`${uid}_inner`, this.scene);
      inner.parent = holder;

      // Re-parent imported top-level roots into `inner`
      const rootNodes = imported.meshes.filter((m) => !m.parent);
      const rootTns = imported.transformNodes.filter((t) => !t.parent);
      for (const m of rootNodes) m.parent = inner;
      for (const t of rootTns) t.parent = inner;

      // Measure TRUE recursive world bounds (including glTF __root__ & DoorLeaf_Hinge offsets!)
      let bb = AssetMaterialManager.computeAccurateBounds(inner);
      let nativeW = Math.max(0.15, bb.max.x - bb.min.x);
      let nativeH = Math.max(0.25, bb.max.y - bb.min.y);
      let nativeD = Math.max(0.05, bb.max.z - bb.min.z);

      // Auto-normalize width axis: ensure every window/door has its width along X and thickness along Z!
      if (nativeD > nativeW * 1.15) {
        inner.rotation.y = Math.PI * 0.5;
        bb = AssetMaterialManager.computeAccurateBounds(inner);
        nativeW = Math.max(0.15, bb.max.x - bb.min.x);
        nativeH = Math.max(0.25, bb.max.y - bb.min.y);
        nativeD = Math.max(0.05, bb.max.z - bb.min.z);
      }

      const scaleX = opening.widthM / nativeW;
      const scaleY = opening.heightM / nativeH;
      // Fit cleanly inside the wall thickness (never stretch into a chunky protruding block!)
      const scaleZ = Math.min(1.45, Math.max(0.92, (opening.wallDepthM + 0.04) / nativeD));

      inner.scaling.set(scaleX, scaleY, scaleZ);
      inner.position.set(
        -((bb.min.x + bb.max.x) * 0.5) * scaleX,
        -bb.min.y * scaleY,
        -((bb.min.z + bb.max.z) * 0.5) * scaleZ
      );

      holder.position.set(opening.center.x, opening.bottomY, opening.center.z);
      holder.rotation.y = opening.rotationY;

      // Locate door hinge node first so we distinguish static frame jambs from the swinging door leaf
      const hingeNode =
        kind === 'door'
          ? imported.transformNodes.find((t) => t.name.includes('DoorLeaf_Hinge')) ||
            imported.meshes.find((m) => m.name.includes('DoorLeaf_Hinge')) ||
            null
          : null;
      const leafMeshSet = new Set<AbstractMesh>(hingeNode ? hingeNode.getChildMeshes() : []);

      // Upgrade glass materials to UE5 Thin-Walled Architectural Glass + enable shadows & collisions!
      const ue5Glass = this.matMgr.getMaterial('ue5_arch_glass');
      for (const m of imported.meshes) {
        if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
        const mname = ((m.material?.name || '') + ' ' + m.name).toLowerCase();
        const isGlass = mname.includes('glass') || mname.includes('ue5_windowglass') || mname.includes('玻璃');
        if (isGlass) {
          m.material = ue5Glass;
          m.receiveShadows = false;
          m.checkCollisions = true;
          m.metadata = { archType: 'windowGlass', storey: 0, label: 'CubeGrid UE5 Window Glass' };
        } else {
          // Ensure dark grey architectural doors never crush to pitch black under ACES
          if (kind === 'door' && assetId.includes('grey') && m.material instanceof PBRMaterial) {
            const c = m.material.albedoColor;
            if (c && c.r < 0.22 && c.g < 0.22 && c.b < 0.22) {
              m.material.albedoColor = new Color3(0.28, 0.30, 0.34);
              m.material.roughness = Math.min(0.68, m.material.roughness ?? 0.58);
              m.material.environmentIntensity = 1.05;
            }
          }
          const isStaticDoorFrame = kind === 'door' && hingeNode !== null && !leafMeshSet.has(m);
          m.receiveShadows = true;
          m.checkCollisions = !isStaticDoorFrame;
          this.sunRig.shadowGen.addShadowCaster(m, false);
          m.metadata = {
            archType: kind === 'window' ? 'windowFrame' : 'door',
            storey: 0,
            doorOpenClear: isStaticDoorFrame, // Frame trim never snags player capsule when door is open!
            label: kind === 'window' ? 'CubeGrid Architectural Window' : 'CubeGrid Interactive Smart-Lock Door',
          };
        }
      }

      // If this is a Door, register `DoorLeaf_Hinge` as a fully functional Interactive Door ([Z] / Gamepad [A])!
      if (kind === 'door' && hingeNode) {
        if (hingeNode.rotationQuaternion) {
          hingeNode.rotation = hingeNode.rotationQuaternion.toEulerAngles();
          hingeNode.rotationQuaternion = null;
        }
        const doorId = `cg_door_${Date.now()}`;
        const closedY = hingeNode.rotation.y;
        this.bpGen.registerExternalInteractiveDoor({
          id: doorId,
          label: assetId.includes('grey') ? 'Modern Grey Smart-Lock Door' : 'Modern Wooden Smart-Lock Door',
          kind: 'hinged',
          pivot: hingeNode as TransformNode,
          closedValue: closedY,
          openValue: closedY + 1.58, // Swings smoothly ~90° open!
          currentValue: closedY,
          targetValue: closedY,
          isOpen: false,
        });
        this.cubeGridDoorIds.push(doorId);
      }

      this.cubeGrid.insertedNodes.push(holder);
      this.sunRig.applyActiveShadingToMeshes(imported.meshes, true);
      this.charController?.refreshArchitectureCache();
      this.renderOutlinerTree();
      this.toast(
        kind === 'window'
          ? `🪟 Carved ${opening.widthM.toFixed(2)}m × ${opening.heightM.toFixed(2)}m opening & inserted Window with UE5 Glass!`
          : `🚪 Carved ${opening.widthM.toFixed(2)}m × ${opening.heightM.toFixed(2)}m doorway & inserted Interactive Smart-Lock Door — press [Z] near it to Open/Close!`
      );
    } catch (err: any) {
      this.toast(`Could not insert ${kind}: ${err?.message || 'Load failed'}`);
    }
  }

  private setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    this.measureMode = false;
    this.scene.skipPointerMovePicking = mode === 'select';

    this.gizmoMgr.positionGizmoEnabled = mode === 'move';
    this.gizmoMgr.rotationGizmoEnabled = mode === 'rotate';
    this.gizmoMgr.scaleGizmoEnabled = mode === 'scale';
    this.applySnapToGizmos();

    if (this.selectedNode && mode !== 'select') {
      this.gizmoMgr.attachToNode(this.selectedNode);
    } else if (mode === 'select') {
      this.gizmoMgr.attachToNode(null);
    }

    ['Select', 'Move', 'Rotate', 'Scale'].forEach((k) => {
      document.getElementById(`btnGizmo${k}`)?.classList.toggle('active', mode === k.toLowerCase());
    });
    document.getElementById('btnToolMeasure')?.classList.remove('active');
  }

  private applySnapToGizmos(): void {
    const posG = this.gizmoMgr.gizmos.positionGizmo;
    const rotG = this.gizmoMgr.gizmos.rotationGizmo;
    const sclG = this.gizmoMgr.gizmos.scaleGizmo;
    const gridOn = this.snapEnabled && (this.snapMode === 'grid' || this.snapMode === 'both');
    const vertsOn = this.snapEnabled && (this.snapMode === 'vertices' || this.snapMode === 'both');

    const captureAffectedTransforms = (): Array<{
      node: TransformNode | AbstractMesh;
      pos: Vector3;
      rot: Vector3;
      scl: Vector3;
    }> => {
      const nodes = new Set<TransformNode | AbstractMesh>();
      const primary = this.selectedNode as TransformNode | AbstractMesh | null;
      if (primary && 'position' in primary) nodes.add(primary);
      for (const m of this.multiSelectedNodes) {
        if (m && 'position' in m) nodes.add(m);
      }
      const out: Array<{ node: TransformNode | AbstractMesh; pos: Vector3; rot: Vector3; scl: Vector3 }> = [];
      for (const node of nodes) {
        const rot = node.rotationQuaternion ? node.rotationQuaternion.toEulerAngles() : node.rotation.clone();
        out.push({ node, pos: node.position.clone(), rot, scl: node.scaling.clone() });
      }
      return out;
    };

    type TerrainSnap = ReturnType<MapNgTerrainSystem['captureHeightSnapshot']>;
    const pushTransformUndo = (
      label: string,
      before: Array<{ node: TransformNode | AbstractMesh; pos: Vector3; rot: Vector3; scl: Vector3 }>,
      terrainBefore?: TerrainSnap | null
    ) => {
      if (before.length === 0) return;
      const after = before.map((b) => ({
        node: b.node,
        pos: b.node.position.clone(),
        rot: b.node.rotationQuaternion ? b.node.rotationQuaternion.toEulerAngles() : b.node.rotation.clone(),
        scl: b.node.scaling.clone(),
      }));
      const changed = before.some((b, i) =>
        Vector3.DistanceSquared(b.pos, after[i].pos) > 1e-6 ||
        Vector3.DistanceSquared(b.rot, after[i].rot) > 1e-6 ||
        Vector3.DistanceSquared(b.scl, after[i].scl) > 1e-6
      );
      if (!changed) return;
      const terrainAfter = terrainBefore && this.terrainSystem?.isActive ? this.terrainSystem.captureHeightSnapshot() : null;
      const applySet = (list: typeof before, terrainSnap?: TerrainSnap | null) => {
        if (terrainSnap && this.terrainSystem?.isActive) {
          this.terrainSystem.restoreHeightSnapshot(terrainSnap);
        }
        for (const item of list) {
          if (item.node.isDisposed()) continue;
          item.node.position.copyFrom(item.pos);
          item.node.rotationQuaternion = null;
          item.node.rotation.copyFrom(item.rot);
          item.node.scaling.copyFrom(item.scl);
          const p = this.superDuperPools?.getPoolByMesh(item.node);
          if (p) this.superDuperPools.syncPoolPosition(p);
        }
        this.syncSelectedInspectors();
        this.syncBlueprintOverlayCanvas();
      };
      this.quickUndoStack.push({
        label: before.length > 1 ? `${label} (${before.length} objects)` : label,
        undo: () => applySet(before, terrainBefore),
        redo: () => applySet(after, terrainAfter),
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
    };

    if (posG) {
      posG.snapDistance = gridOn ? this.snapGridM : 0;
      posG.onDragStartObservable.clear();
      posG.onDragObservable.clear();
      posG.onDragEndObservable.clear();

      let lastPos: Vector3 | null = null;
      let startSnap: ReturnType<typeof captureAffectedTransforms> = [];
      let startTerrainSnap: TerrainSnap | null = null;
      posG.onDragStartObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        lastPos = n && 'position' in n ? n.position.clone() : null;
        startSnap = captureAffectedTransforms();
        const isPoolDrag = startSnap.some((s) => Boolean(this.superDuperPools?.getPoolByMesh(s.node)));
        startTerrainSnap = isPoolDrag && this.terrainSystem?.isActive ? this.terrainSystem.captureHeightSnapshot() : null;
      });
      posG.onDragObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        if (!n || !('position' in n)) return;
        if (vertsOn) {
          const excl = new Set<AbstractMesh | TransformNode>([n, ...this.multiSelectedNodes]);
          const nearV = this.findNearestSceneVertex(n.position, excl, 0.42);
          if (nearV) {
            n.position.x = nearV.x;
            n.position.z = nearV.z;
          }
        }
        if (lastPos && this.multiSelectedNodes.length > 1) {
          const delta = n.position.subtract(lastPos);
          for (const other of this.multiSelectedNodes) {
            if (other !== n && 'position' in other) {
              other.position.addInPlace(delta);
            }
          }
        }
        const draggedPool = this.superDuperPools?.getPoolByMesh(n);
        if (draggedPool) this.superDuperPools.syncPoolPosition(draggedPool);
        lastPos = n.position.clone();
      });
      posG.onDragEndObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        if (n && 'position' in n) {
          const prevEnd = n.position.clone();
          if (vertsOn) {
            const excl = new Set<AbstractMesh | TransformNode>([n, ...this.multiSelectedNodes]);
            const nearV = this.findNearestSceneVertex(n.position, excl, 0.42);
            if (nearV) {
              n.position.x = nearV.x;
              n.position.z = nearV.z;
            } else if (gridOn) {
              n.position.x = Math.round(n.position.x / this.snapGridM) * this.snapGridM;
              n.position.z = Math.round(n.position.z / this.snapGridM) * this.snapGridM;
            }
          } else if (gridOn) {
            n.position.x = Math.round(n.position.x / this.snapGridM) * this.snapGridM;
            n.position.z = Math.round(n.position.z / this.snapGridM) * this.snapGridM;
          }
          if (this.multiSelectedNodes.length > 1) {
            const snapDelta = n.position.subtract(prevEnd);
            if (snapDelta.lengthSquared() > 1e-8) {
              for (const other of this.multiSelectedNodes) {
                if (other !== n && 'position' in other) other.position.addInPlace(snapDelta);
              }
            }
          }
          const finalPool = this.superDuperPools?.getPoolByMesh(n);
          if (finalPool) {
            if (startTerrainSnap && this.terrainSystem?.isActive) {
              this.terrainSystem.restoreHeightSnapshot(startTerrainSnap);
            }
            this.superDuperPools.syncPoolPosition(finalPool);
          }
        }
        if (this.selectedFurniture) {
          const p = this.selectedFurniture.root.position;
          const s = Math.max(0, Math.floor(p.y / Math.max(1, this.activeDesign.storeyHeightM)));
          this.selectedFurniture.storey = s;
          this.selectedFurniture.baseLocalY = p.y - s * this.activeDesign.storeyHeightM;
        }
        pushTransformUndo('Move', startSnap, startTerrainSnap);
        startSnap = [];
        startTerrainSnap = null;
        lastPos = null;
        this.syncSelectedInspectors();
        this.syncBlueprintOverlayCanvas();
      });
    }
    if (rotG) {
      rotG.snapDistance = gridOn ? Math.PI / 12 : 0;
      rotG.onDragStartObservable.clear();
      rotG.onDragObservable.clear();
      rotG.onDragEndObservable.clear();

      let lastRot: Vector3 | null = null;
      let startSnap: ReturnType<typeof captureAffectedTransforms> = [];
      rotG.onDragStartObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        if (n && 'rotation' in n) {
          if (n.rotationQuaternion) {
            n.rotation = n.rotationQuaternion.toEulerAngles();
            n.rotationQuaternion = null;
          }
          lastRot = n.rotation.clone();
        }
        startSnap = captureAffectedTransforms();
      });
      rotG.onDragObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        if (!n || !('rotation' in n)) return;
        const curRot = n.rotationQuaternion ? n.rotationQuaternion.toEulerAngles() : n.rotation;
        if (lastRot && this.multiSelectedNodes.length > 1) {
          const dRot = curRot.subtract(lastRot);
          for (const other of this.multiSelectedNodes) {
            if (other !== n && 'rotation' in other) {
              if (other.rotationQuaternion) {
                other.rotation = other.rotationQuaternion.toEulerAngles();
                other.rotationQuaternion = null;
              }
              other.rotation.addInPlace(dRot);
            }
          }
        }
        lastRot = curRot.clone();
      });
      rotG.onDragEndObservable.add(() => {
        pushTransformUndo('Rotate', startSnap);
        startSnap = [];
        lastRot = null;
        this.syncSelectedInspectors();
        this.syncBlueprintOverlayCanvas();
      });
    }
    if (sclG) {
      sclG.snapDistance = gridOn ? 0.1 : 0;
      sclG.onDragStartObservable.clear();
      sclG.onDragObservable.clear();
      sclG.onDragEndObservable.clear();

      let lastScl: Vector3 | null = null;
      let startSnap: ReturnType<typeof captureAffectedTransforms> = [];
      sclG.onDragStartObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        lastScl = n && 'scaling' in n ? n.scaling.clone() : null;
        startSnap = captureAffectedTransforms();
      });
      sclG.onDragObservable.add(() => {
        const n = this.selectedNode as TransformNode | AbstractMesh | null;
        if (!n || !('scaling' in n) || !lastScl) return;
        if (this.multiSelectedNodes.length > 1) {
          const rx = Math.abs(lastScl.x) > 1e-4 ? n.scaling.x / lastScl.x : 1;
          const ry = Math.abs(lastScl.y) > 1e-4 ? n.scaling.y / lastScl.y : 1;
          const rz = Math.abs(lastScl.z) > 1e-4 ? n.scaling.z / lastScl.z : 1;
          for (const other of this.multiSelectedNodes) {
            if (other !== n && 'scaling' in other) {
              other.scaling.set(other.scaling.x * rx, other.scaling.y * ry, other.scaling.z * rz);
            }
          }
        }
        lastScl = n.scaling.clone();
      });
      sclG.onDragEndObservable.add(() => {
        pushTransformUndo('Scale', startSnap);
        startSnap = [];
        lastScl = null;
        this.syncSelectedInspectors();
        this.syncBlueprintOverlayCanvas();
      });
    }
    this.bpOverlay.snap = { enabled: gridOn, gridStepM: this.snapGridM };
  }

  // ==================== LIBRARY UI RENDERERS ====================
  private setCamDirPlotMode(mode: 'none' | 'waypoint' | 'zone'): void {
    this.camDirPlotMode = mode;
    document.getElementById('btnCamDirPlotMode')?.classList.toggle('active', mode === 'waypoint');
    document.getElementById('btnCamDirPlotZone')?.classList.toggle('active', mode === 'zone');
    if (mode === 'waypoint') {
      this.toast('📍 Click anywhere on the 3D floor to plot Camera Spline waypoints • Press [Esc] when done');
    } else if (mode === 'zone') {
      this.toast('🎯 Click anywhere on the 3D floor to drop a Camera Trigger Zone • Press [Esc] when done');
    }
  }

  private startSplineTourInGameView(): void {
    if (this.camDirector.waypoints.length < 2) {
      this.toast('Add at least 2 Camera Spline waypoints in 🎬 Camera Director first!');
      return;
    }
    this.autoTourPlaying = false;
    if (this.charController.active) {
      this.usePlayerInTour = false;
      this.charSelector.setPlayerTourActive(false);
      this.charController.deactivate();
    }
    this.setGameViewMode(true);
    this.orbitCam.detachControl();
    this.scene.activeCamera = this.walkCam;
    this.walkCam.detachControl();
    this.camDirector.startSpline();
    this.toast(`🎬 Playing ${this.camDirector.waypoints.length}-point Camera Spline Tour in Game View [Esc to Exit]`);
  }

  private renderCameraDirectorUI(): void {
    const wpList = document.getElementById('camDirWaypointList');
    if (wpList) {
      if (this.camDirector.waypoints.length === 0) {
        wpList.innerHTML =
          '<div class="camdir-empty">No spline waypoints yet — capture views or click-plot points in 3D!</div>';
      } else {
        wpList.innerHTML = '';
        this.camDirector.waypoints.forEach((wp, idx) => {
          const row = document.createElement('div');
          row.className = 'camdir-item';
          row.innerHTML = `
            <div>
              <strong>#${idx + 1} ${wp.label}</strong>
              <div class="camdir-item-meta">${wp.pos.x.toFixed(1)}m, ${wp.pos.y.toFixed(1)}m, ${wp.pos.z.toFixed(1)}m • ${wp.lensMm}mm</div>
            </div>
            <button type="button" class="camdir-del-btn">✕</button>
          `;
          row.querySelector('.camdir-del-btn')?.addEventListener('click', () => {
            this.camDirector.removeWaypoint(wp.id);
            this.renderCameraDirectorUI();
          });
          wpList.appendChild(row);
        });
      }
    }

    const zList = document.getElementById('camDirZoneList');
    if (zList) {
      if (this.camDirector.zones.length === 0) {
        zList.innerHTML =
          '<div class="camdir-empty">Drop zones to auto-switch lens &amp; framing when walking through rooms in Game View.</div>';
      } else {
        zList.innerHTML = '';
        this.camDirector.zones.forEach((z) => {
          const row = document.createElement('div');
          row.className = 'camdir-item';
          row.innerHTML = `
            <div>
              <strong>🎯 ${z.label}</strong>
              <div class="camdir-item-meta">R: ${z.radiusM.toFixed(1)}m • ${z.lensMm}mm • Follow ${z.followDistM.toFixed(1)}m</div>
            </div>
            <button type="button" class="camdir-del-btn">✕</button>
          `;
          row.querySelector('.camdir-del-btn')?.addEventListener('click', () => {
            this.camDirector.removeZone(z.id);
            this.renderCameraDirectorUI();
          });
          zList.appendChild(row);
        });
      }
    }
  }

  private renderHdriLibraryUI(): void {
    const grid = document.getElementById('hdriGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const h of this.sunRig.hdriLibrary) {
      const card = document.createElement('div');
      card.className = `hdri-card ${h.id === this.sunRig.activeHdriId ? 'active' : ''}`;
      card.innerHTML = `
        <div class="hdri-thumb" style="background-image: url('${h.thumb}'); background-color: #1e293b;"></div>
        <div class="hdri-label">${h.name}</div>
      `;
      card.addEventListener('click', () => {
        void this.applyEnvironmentWithPreloader(`Loading 2K HDRI: ${h.name}`, 'Applying panoramic IBL reflections & sky...', () => {
          this.sunRig.selectHdriById(h.id);
          this.renderHdriLibraryUI();
          this.recordUndoState();
        }).then(() => {
          this.toast(`2K HDRI Sky Ready: ${h.name}`);
        });
      });
      grid.appendChild(card);
    }
  }

  private renderIesLibraryUI(): void {
    const wrap = document.getElementById('iesLibraryGrid');
    if (!wrap) return;
    wrap.innerHTML = '';

    for (const spec of IES_LIGHT_LIBRARY) {
      const card = document.createElement('div');
      card.className = 'ies-card';
      card.draggable = true;
      card.innerHTML = `
        <div class="ies-cone-icon"></div>
        <div>
          <div class="ies-info-title">${spec.name}</div>
          <div class="ies-info-sub">${spec.defaultKelvin}K • ${spec.angleDeg}° • ${spec.description}</div>
        </div>
      `;
      card.addEventListener('dragstart', (e) => {
        this.dragActiveName = spec.name;
        const p = { type: 'ies' as const, id: spec.id, name: spec.name };
        this.pendingDragPayload = p;
        const str = JSON.stringify(p);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-archviz', str);
          e.dataTransfer.setData('text/plain', str);
          const blank = document.createElement('canvas');
          blank.width = 1;
          blank.height = 1;
          e.dataTransfer.setDragImage(blank, 0, 0);
        }
      });
      card.addEventListener('dragend', () => {
        this.dragActiveName = '';
        this.surfacePlacer.hideDragReticle();
        this.updatePlacementHud(null);
      });
      card.addEventListener('click', () => {
        void this.beginInteractivePlacement('ies', spec.id, spec.name);
      });
      wrap.appendChild(card);
    }
  }

  private renderMaterialLibraryUI(): void {
    const grid = document.getElementById('materialGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const mat of this.matMgr.getVisibleMaterials()) {
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.draggable = true;
      const bgStyle = mat.diffuse ? `background-image: url('${mat.diffuse}')` : `background-color: ${mat.swatchColor}`;
      card.innerHTML = `
        <div class="asset-thumb" style="${bgStyle}">
          <span class="asset-cat">${mat.category}</span>
          <button type="button" class="asset-del-btn" title="Delete ${mat.name} from Material Library" aria-label="Delete material">✕</button>
        </div>
        <div class="asset-meta"><div class="asset-title">${mat.name}</div></div>
      `;
      const delBtn = card.querySelector<HTMLButtonElement>('.asset-del-btn');
      delBtn?.addEventListener('pointerdown', (e) => e.stopPropagation());
      delBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!window.confirm(`Remove material "${mat.name}" from the Material Library?`)) return;
        if (this.matMgr.deleteLibraryMaterial(mat.id)) {
          this.renderMaterialLibraryUI();
          this.populateInspectorMaterialDropdown();
          this.toast(`Removed "${mat.name}" from Material Library.`);
        }
      });
      card.addEventListener('dragstart', (e) => {
        const p = { type: 'material' as const, id: mat.id, name: mat.name };
        this.pendingDragPayload = p;
        const str = JSON.stringify(p);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-archviz', str);
          e.dataTransfer.setData('text/plain', str);
          const blank = document.createElement('canvas');
          blank.width = 1;
          blank.height = 1;
          e.dataTransfer.setDragImage(blank, 0, 0);
        }
      });
      card.addEventListener('click', () => {
        const targets: AbstractMesh[] = [];
        const addNode = (n: Node | null) => {
          if (!n) return;
          if (n instanceof AbstractMesh && !n.isDisposed() && n.getTotalVertices() > 0) targets.push(n);
          else if (n instanceof TransformNode) {
            for (const cm of n.getChildMeshes(false)) {
              if (!cm.isDisposed() && cm.getTotalVertices() > 0) targets.push(cm);
            }
          }
        };
        if (this.multiSelectedNodes.length > 0) {
          for (const n of this.multiSelectedNodes) addNode(n);
        } else if (this.selectedFurniture) {
          for (const m of this.selectedFurniture.meshes) addNode(m);
        } else {
          addNode(this.selectedNode);
        }
        if (targets.length > 0) {
          for (const m of targets) {
            this.superDuperMats?.unregisterMesh(m);
            this.matMgr.applyMaterialToMesh(m, mat.id);
            this.meshMaterialOverrides[m.name] = mat.id;
            if (m.metadata?.groundZone === 'outer_collar' && m.material instanceof PBRMaterial) {
              this.terrainSystem.applyMaterialToOuterCollar(m.material);
            }
          }
          this.superDuperMats?.closePie();
          this.syncSelectedInspectors();
          this.recordUndoState();
          this.toast(`Applied "${mat.name}" to ${targets.length > 1 ? `${targets.length} meshes` : this.getSelectedLabel()}`);
        } else {
          this.toast(`Drag "${mat.name}" onto any 3D mesh or select a wall/floor first!`);
        }
      });
      grid.appendChild(card);
    }

    const delMatCount = this.matMgr.getDeletedMaterialCount();
    if (delMatCount > 0) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'lib-restore-btn';
      restoreBtn.textContent = `↺ Restore Deleted Materials (${delMatCount})`;
      restoreBtn.addEventListener('click', () => {
        const n = this.matMgr.restoreDeletedMaterials();
        this.renderMaterialLibraryUI();
        this.populateInspectorMaterialDropdown();
        this.toast(`Restored ${n} material${n === 1 ? '' : 's'} to Material Library.`);
      });
      grid.appendChild(restoreBtn);
    }
  }

  private renderModelLibraryUI(): void {
    const grid = document.getElementById('modelGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const visibleModels = this.matMgr.getVisibleModels();
    const filtered = visibleModels.filter(
      (m) => this.activeModelCategory === 'All' || m.category === this.activeModelCategory
    );

    for (const m of filtered) {
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.draggable = true;
      card.innerHTML = `
        <div class="asset-thumb" style="background-image: url('${m.thumb}'); background-color: #202938;">
          <span class="asset-cat">${m.category}</span>
          <button type="button" class="asset-del-btn" title="Delete ${m.name} from Model Library" aria-label="Delete model">✕</button>
        </div>
        <div class="asset-meta"><div class="asset-title">${m.name}</div></div>
      `;
      const delBtn = card.querySelector<HTMLButtonElement>('.asset-del-btn');
      delBtn?.addEventListener('pointerdown', (e) => e.stopPropagation());
      delBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!window.confirm(`Remove "${m.name}" from the Model Library?`)) return;
        if (this.surfacePlacer.active?.id === m.id) {
          this.surfacePlacer.cancel();
          this.updatePlacementHud(null);
        }
        if (this.matMgr.deleteLibraryModel(m.id)) {
          this.renderModelLibraryUI();
          this.toast(`Removed "${m.name}" from Model Library.`);
        }
      });
      card.addEventListener('dragstart', (e) => {
        this.dragActiveName = m.name;
        const p = { type: 'model' as const, id: m.id, name: m.name };
        this.pendingDragPayload = p;
        void this.surfacePlacer.startDragPreview(m.id, m.name, this.activeDesign.storeyHeightM);
        const str = JSON.stringify(p);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-archviz', str);
          e.dataTransfer.setData('text/plain', str);
          const blank = document.createElement('canvas');
          blank.width = 1;
          blank.height = 1;
          e.dataTransfer.setDragImage(blank, 0, 0);
        }
      });
      card.addEventListener('dragend', () => {
        this.dragActiveName = '';
        this.surfacePlacer.hideDragReticle(true);
        this.updatePlacementHud(null);
      });
      card.addEventListener('click', () => {
        void this.beginInteractivePlacement('model', m.id, m.name);
      });
      grid.appendChild(card);
    }

    const delModelCount = this.matMgr.getDeletedModelCount();
    if (delModelCount > 0) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'lib-restore-btn';
      restoreBtn.textContent = `↺ Restore Deleted Models (${delModelCount})`;
      restoreBtn.addEventListener('click', () => {
        const n = this.matMgr.restoreDeletedModels();
        this.renderModelLibraryUI();
        this.toast(`Restored ${n} model${n === 1 ? '' : 's'} to Model Library.`);
      });
      grid.appendChild(restoreBtn);
    }

    // Keep the spacious CAD-pane App Model Library tab in sync too!
    this.renderCadModelLibraryUI();
  }

  private renderCadModelLibraryUI(): void {
    const grid = document.getElementById('cadModelGrid');
    const statusEl = document.getElementById('cadModelStatus');
    const searchEl = document.getElementById('cadModelSearch') as HTMLInputElement | null;
    if (!grid) return;

    const q = (searchEl?.value || '').trim().toLowerCase();
    const cat = this.cadModelCategory;
    const filtered = this.matMgr.getVisibleModels().filter((m) => {
      const catOk = cat === 'All' || m.category === cat;
      if (!catOk) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    });

    if (statusEl) {
      statusEl.textContent = `${filtered.length} App 3D Models • Drag into 3D View or Click to Place!`;
    }

    grid.innerHTML = '';
    for (const m of filtered) {
      const card = document.createElement('div');
      card.className = 'wh-card';
      card.draggable = true;
      card.innerHTML = `
        <div class="wh-thumb" style="background-image: url('${m.thumb}');">
          <span class="asset-cat">${m.category}</span>
          <button type="button" class="asset-del-btn" title="Delete ${m.name} from Model Library" aria-label="Delete model">✕</button>
        </div>
        <div class="wh-meta">
          <div class="wh-title" title="${m.name}">${m.name}</div>
          <span class="wh-add-tag">+ Place</span>
        </div>
      `;

      const delBtn = card.querySelector<HTMLButtonElement>('.asset-del-btn');
      delBtn?.addEventListener('pointerdown', (e) => e.stopPropagation());
      delBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!window.confirm(`Remove "${m.name}" from the Model Library?`)) return;
        if (this.surfacePlacer.active?.id === m.id) {
          this.surfacePlacer.cancel();
          this.updatePlacementHud(null);
        }
        if (this.matMgr.deleteLibraryModel(m.id)) {
          this.renderModelLibraryUI();
          this.toast(`Removed "${m.name}" from Model Library.`);
        }
      });

      card.addEventListener('dragstart', (e) => {
        this.dragActiveName = m.name;
        const p = { type: 'model' as const, id: m.id, name: m.name };
        this.pendingDragPayload = p;
        void this.surfacePlacer.startDragPreview(m.id, m.name, this.activeDesign.storeyHeightM);
        const str = JSON.stringify(p);
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'copy';
          e.dataTransfer.setData('application/x-archviz', str);
          e.dataTransfer.setData('text/plain', str);
          const blank = document.createElement('canvas');
          blank.width = 1;
          blank.height = 1;
          e.dataTransfer.setDragImage(blank, 0, 0);
        }
      });

      card.addEventListener('dragend', () => {
        this.dragActiveName = '';
        this.surfacePlacer.hideDragReticle(true);
        this.updatePlacementHud(null);
      });

      card.addEventListener('click', () => {
        void this.beginInteractivePlacement('model', m.id, m.name);
      });

      grid.appendChild(card);
    }

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="wh-empty">No models matching "${q}" in ${cat}. Try another search or "+ Import Mesh".</div>`;
    }

    const delModelCount = this.matMgr.getDeletedModelCount();
    if (delModelCount > 0) {
      const restoreBtn = document.createElement('button');
      restoreBtn.type = 'button';
      restoreBtn.className = 'lib-restore-btn';
      restoreBtn.textContent = `↺ Restore Deleted Models (${delModelCount})`;
      restoreBtn.addEventListener('click', () => {
        const n = this.matMgr.restoreDeletedModels();
        this.renderModelLibraryUI();
        this.toast(`Restored ${n} model${n === 1 ? '' : 's'} to Model Library.`);
      });
      grid.appendChild(restoreBtn);
    }
  }

  private renderOutlinerTree(): void {
    const tree = document.getElementById('outlinerTree');
    if (!tree) return;
    const filter = ((document.getElementById('outlinerSearch') as HTMLInputElement)?.value || '')
      .trim()
      .toLowerCase();

    tree.innerHTML = '';

    const buildGroup = (
      title: string,
      entries: Array<{
        label: string;
        selected: boolean;
        visible: boolean;
        locked: boolean;
        onSelect: () => void;
        onFrame: () => void;
        onToggleVis: () => void;
        onToggleLock: () => void;
      }>
    ) => {
      const matching = entries.filter((e) => !filter || e.label.toLowerCase().includes(filter));
      if (matching.length === 0 && filter) return;

      const isCollapsed = !filter && this.collapsedOutlinerGroups.has(title);
      const grp = document.createElement('div');
      grp.className = 'outliner-group';
      const head = document.createElement('div');
      head.className = 'outliner-group-head';
      head.innerHTML = `<span>${isCollapsed ? '▸' : '▾'} ${title}</span><span>${matching.length}</span>`;
      head.addEventListener('click', () => {
        if (this.collapsedOutlinerGroups.has(title)) {
          this.collapsedOutlinerGroups.delete(title);
        } else {
          this.collapsedOutlinerGroups.add(title);
        }
        this.renderOutlinerTree();
      });
      grp.appendChild(head);

      const body = document.createElement('div');
      body.className = `outliner-group-items ${isCollapsed ? 'hidden' : ''}`;

      for (const e of matching) {
        const row = document.createElement('div');
        row.className = `outliner-row ${e.selected ? 'selected' : ''}`;
        row.innerHTML = `
          <span class="outliner-label" title="${e.label}">${e.label}</span>
          <div class="outliner-actions">
            <button class="out-act-btn act-frame" title="Frame (F)">🎯</button>
            <button class="out-act-btn act-vis ${e.visible ? '' : 'dim'}" title="Visibility">${e.visible ? '👁' : '◌'}</button>
            <button class="out-act-btn act-lock ${e.locked ? '' : 'dim'}" title="Lock">${e.locked ? '🔒' : '🔓'}</button>
          </div>
        `;
        row.addEventListener('click', () => e.onSelect());
        row.addEventListener('dblclick', () => {
          e.onSelect();
          e.onFrame();
        });
        row.querySelector('.act-frame')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onSelect();
          e.onFrame();
        });
        row.querySelector('.act-vis')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onToggleVis();
        });
        row.querySelector('.act-lock')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onToggleLock();
        });
        body.appendChild(row);
      }

      grp.appendChild(body);
      tree.appendChild(grp);
    };

    // 1. Placed IES Photometric Lights
    buildGroup(
      'IES Photometric Lights',
      this.iesSystem.placedLights.map((l) => ({
        label: `${l.name} (${l.kelvin}K)`,
        selected: this.selectedIesLight?.uid === l.uid,
        visible: l.light.isEnabled(),
        locked: false,
        onSelect: () => this.selectIesLight(l),
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          const en = !l.light.isEnabled();
          l.light.setEnabled(en);
          l.root.setEnabled(en);
          this.renderOutlinerTree();
        },
        onToggleLock: () => {},
      }))
    );

    // 2. Furniture, Plants, Tech Screens & Corporate Assets
    buildGroup(
      'Furniture, Plants & Tech',
      this.matMgr.placedModels.map((item) => ({
        label: `[L${item.storey}] ${item.name}`,
        selected: this.selectedFurniture?.uid === item.uid,
        visible: item.visible,
        locked: item.locked,
        onSelect: () => this.selectFurnitureItem(item),
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          item.visible = !item.visible;
          item.root.setEnabled(item.visible);
          this.syncBlueprintOverlayCanvas();
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          item.locked = !item.locked;
          if (item.locked && this.selectedFurniture?.uid === item.uid) this.gizmoMgr.attachToNode(null);
          this.renderOutlinerTree();
        },
      }))
    );

    // 2B. Unified 3-Plane Ground & Terrain System (3 planes in Villa Solis; strictly 1 Inner Plane in Shop Fitter!)
    const groundPlanes = this.scene.meshes
      .filter(
        (m) =>
          !m.isDisposed() &&
          (this.isShopFitterScene
            ? m.name === 'MapNG_RealWorld_Terrain'
            : m.name === 'MapNG_RealWorld_Terrain' ||
              m.name === 'GroundPlane2_OuterEstateCollar' ||
              m.name === 'Horizon_Infinite_Ground_Skirt')
      )
      .sort((a, b) => {
        const order = (n: string) =>
          n === 'MapNG_RealWorld_Terrain' ? 1 : n === 'GroundPlane2_OuterEstateCollar' ? 2 : 3;
        return order(a.name) - order(b.name);
      });
    buildGroup(
      '🌍 Ground & Terrain Planes',
      groundPlanes.map((m) => ({
        label: (m.metadata?.label as string) || m.name,
        selected: this.selectedNode === m || this.multiSelectedNodes.includes(m),
        visible: m.isEnabled() && m.isVisible,
        locked: this.lockedMeshIds.has(m.uniqueId),
        onSelect: () => {
          if (!m.isEnabled() || !m.isVisible) {
            m.setEnabled(true);
            m.isVisible = true;
            m.isPickable = true;
            this.hiddenArchMeshNames.delete(m.name);
          }
          this.multiSelectedNodes = [];
          this.selectArchMesh(m);
        },
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          const nextVis = !(m.isEnabled() && m.isVisible);
          m.setEnabled(nextVis);
          m.isVisible = nextVis;
          m.isPickable = nextVis;
          if (m.name === 'Horizon_Infinite_Ground_Skirt') {
            this.horizonBackdrop.setInfiniteHorizonEnabled(nextVis);
          }
          if (nextVis) this.hiddenArchMeshNames.delete(m.name);
          else this.hiddenArchMeshNames.add(m.name);
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          if (this.lockedMeshIds.has(m.uniqueId)) this.lockedMeshIds.delete(m.uniqueId);
          else this.lockedMeshIds.add(m.uniqueId);
          this.renderOutlinerTree();
        },
      }))
    );

    // 3. Architectural Floors, Walls & Individual Shop / Villa Components (ALL components individually selectable!)
    const archMeshes = this.activeResult
      ? this.activeResult.root
          .getChildMeshes()
          .filter(
            (m) =>
              !m.isDisposed() &&
              m.getTotalVertices() > 0 &&
              m.name !== 'Site_AAA_Estate_Lawn' &&
              m.name !== 'Plot_Land_Surface' &&
              !m.name.startsWith('PoolCut_Lawn_')
          )
      : [];
    const floors = archMeshes.filter((m) => m.metadata?.archType === 'floor');
    const floorSet = new Set(floors);
    const components = archMeshes.filter((m) => !floorSet.has(m));

    const makeArchEntry = (m: AbstractMesh) => {
      const isSelected =
        this.selectedNode === m || this.multiSelectedNodes.includes(m);
      const isPortal = this.lightPortalMeshNames.has(m.name);
      return {
        label: `${isPortal ? '☀️ ' : ''}${(m.metadata?.label as string) || m.name}`,
        selected: isSelected,
        visible: m.isVisible,
        locked: this.lockedMeshIds.has(m.uniqueId),
        onSelect: () => {
          this.multiSelectedNodes = [];
          this.selectArchMesh(m);
        },
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          const nextVis = !m.isVisible;
          m.isVisible = nextVis;
          m.isPickable = nextVis;
          if (nextVis) this.hiddenArchMeshNames.delete(m.name);
          else this.hiddenArchMeshNames.add(m.name);
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          if (this.lockedMeshIds.has(m.uniqueId)) this.lockedMeshIds.delete(m.uniqueId);
          else this.lockedMeshIds.add(m.uniqueId);
          this.renderOutlinerTree();
        },
      };
    };

    buildGroup('Storey Floors & Slabs', floors.map(makeArchEntry));
    buildGroup('Architectural Shell & Components', components.map(makeArchEntry));

    // 4. Material Groups — Click any group to multi-select ALL components sharing that material for 1-click material assignment!
    const matGroups = new Map<string, AbstractMesh[]>();
    for (const m of archMeshes) {
      const matName = m.material?.name || 'DefaultMaterial';
      const arr = matGroups.get(matName) || [];
      arr.push(m);
      matGroups.set(matName, arr);
    }
    const multiGroupEntries = Array.from(matGroups.entries())
      .filter(([, list]) => list.length > 1)
      .sort((a, b) => b[1].length - a[1].length)
      .map(([matName, list]) => {
        const allVis = list.some((m) => m.isVisible);
        const allSelected = list.length > 0 && list.every((m) => this.multiSelectedNodes.includes(m));
        return {
          label: `🎨 ${matName} (${list.length})`,
          selected: allSelected,
          visible: allVis,
          locked: false,
          onSelect: () => {
            this.selectedFurniture = null;
            this.selectedIesLight = null;
            this.multiSelectedNodes = [...list];
            this.selectedNode = list[0];
            this.refreshMultiSelectHighlights();
            this.updateSelectionBar();
            this.syncSelectedInspectors();
            this.renderOutlinerTree();
            this.toast(`🎨 Selected Material Group "${matName}" (${list.length} components) — assign any material or Emissive Light!`);
          },
          onFrame: () => this.frameSelectionOrScene(),
          onToggleVis: () => {
            const nextVis = !allVis;
            for (const m of list) {
              m.isVisible = nextVis;
              m.isPickable = nextVis;
              if (nextVis) this.hiddenArchMeshNames.delete(m.name);
              else this.hiddenArchMeshNames.add(m.name);
            }
            this.renderOutlinerTree();
          },
          onToggleLock: () => {},
        };
      });
    buildGroup('Material Groups (Select All)', multiGroupEntries);
  }

  private renderRoomQuickButtons(): void {
    const wrap = document.getElementById('roomQuickButtons');
    if (!wrap) return;
    wrap.innerHTML = '';
    this.activeDesign.tourStops.forEach((stop, idx) => {
      const btn = document.createElement('button');
      btn.className = `cam-btn ${this.activeRoomStopIdx === idx ? 'active' : ''}`;
      btn.dataset.stopIdx = String(idx);
      btn.textContent = stop.name;
      btn.addEventListener('click', () => {
        this.autoTourPlaying = false;
        const tourBtn = document.getElementById('btnTourPlayPause');
        if (tourBtn) tourBtn.textContent = '▶ Auto Tour';
        this.jumpToRoomStop(idx);
      });
      wrap.appendChild(btn);
    });
  }

  private jumpToRoomStop(idx: number): void {
    const stop = this.activeDesign.tourStops[idx];
    if (!stop) return;
    this.activeRoomStopIdx = idx;

    // If Technical CAD split is hiding the 3D view, automatically open full 3D view so user sees the room!
    const layer = document.getElementById('blueprintSplitLayer');
    if (layer && !layer.classList.contains('hidden') && this.splitPct > 55) {
      this.setSplitView(false);
      document.querySelectorAll('.wf-tab').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.mode === 'walkthrough');
      });
    }

    // Ensure the target room's storey is visible in 3D!
    const targetStorey = stop.storey ?? 0;
    if (this.activeStorey !== 'all' && targetStorey > this.activeStorey) {
      this.setActiveStorey('all');
    }

    if (this.usePlayerInTour) {
      this.orbitCam.detachControl();
      this.walkCam.detachControl();
      void this.charController
        .activate(
          this.charSelector.selectedChar,
          new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]),
          new Vector3(stop.look[0], stop.look[1], stop.look[2]),
          this.activeDesign.storeyHeightM
        )
        .then(() => {
          this.scene.activeCamera = this.charController.camera;
        });
      document.getElementById('btnCamWalk')?.classList.add('active');
      document.getElementById('btnCamOrbit')?.classList.remove('active');
      document.getElementById('walkthroughInteractiveBar')?.classList.remove('hidden');
      document.getElementById('btnWtViewMode')?.classList.remove('hidden');
      const badge = document.getElementById('wtRoomBadge');
      if (badge) badge.textContent = `🧑 ${stop.name}`;
      this.tourMinimap.setStorey(targetStorey);
      this.tourMinimap.setActiveStop(idx);
      this.renderMinimapStoreyTabs();
      this.lastInteriorShadowStorey = targetStorey;
      this.sunRig.setActiveInteriorShadowStorey(targetStorey);
      this.toast(`🧑 Player → ${stop.name} (WASD/Gamepad • [V] 3rd/1st Person • [Z]/[A] Doors)`);
      return;
    }

    const startPos =
      this.scene.activeCamera === this.walkCam
        ? this.walkCam.position.clone()
        : this.orbitCam.position.clone();
    const startLook =
      this.scene.activeCamera === this.walkCam
        ? this.walkCam.getTarget().clone()
        : this.orbitCam.getTarget().clone();

    this.orbitCam.detachControl();
    this.scene.activeCamera = this.walkCam;
    this.walkCam.attachControl(this.canvas, true);
    this.walkCam.position.copyFrom(startPos);
    this.walkCam.setTarget(startLook);

    this.camGlide = {
      startPos,
      endPos: new Vector3(stop.pos[0], stop.pos[1], stop.pos[2]),
      startLook,
      endLook: new Vector3(stop.look[0], stop.look[1], stop.look[2]),
      t: 0,
      dur: 0.6,
    };

    document.getElementById('btnCamWalk')?.classList.add('active');
    document.getElementById('btnCamPlayer')?.classList.remove('active');
    document.getElementById('btnCamOrbit')?.classList.remove('active');
    document.querySelectorAll<HTMLButtonElement>('#roomQuickButtons .cam-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.stopIdx === String(idx));
    });
    this.tourMinimap.setStorey(targetStorey);
    this.tourMinimap.setActiveStop(idx);
    this.renderMinimapStoreyTabs();
    this.lastInteriorShadowStorey = targetStorey;
    this.sunRig.setActiveInteriorShadowStorey(targetStorey);
    document.getElementById('walkthroughInteractiveBar')?.classList.remove('hidden');
    const badge = document.getElementById('wtRoomBadge');
    if (badge) badge.textContent = `🏠 ${stop.name}`;
    this.toast(`Camera → ${stop.name} (WASD walk • [Z] Door • [L] Lights • [T] Sun • [C] 4K Render!)`);
  }

  private refreshGuidedBakingUI(): void {
    const next = this.bakingEngine.getNextRecommendedStep();
    const doneCount = this.bakingEngine.steps.filter((s) => s.done).length;

    const countEl = document.getElementById('guidedStepCount');
    const titleEl = document.getElementById('guidedNextTitle');
    const descEl = document.getElementById('guidedNextDesc');
    const btnEl = document.getElementById('btnGuidedNextAction');
    const giEl = document.getElementById('giStatusLabel');

    if (countEl) countEl.textContent = `Step ${Math.min(5, doneCount + 1)} / 5`;
    if (titleEl) titleEl.textContent = next.title;
    if (descEl) descEl.textContent = next.detail;
    if (btnEl) {
      btnEl.textContent = doneCount === 5 ? '✓ Ready — Export Again' : `▶ Complete Step ${next.step} Now`;
    }
    if (giEl) {
      giEl.textContent = this.bakingEngine.isBaked ? 'Baked GI + SSAO2' : this.sunRig.giMethod.toUpperCase();
    }

    const list = document.getElementById('bakeStepsList');
    if (!list) return;
    list.innerHTML = '';
    for (const s of this.bakingEngine.steps) {
      const div = document.createElement('div');
      div.className = `bake-step-item ${s.done ? 'done' : ''}`;
      div.innerHTML = `
        <div class="bake-step-row"><span>${s.title}</span><span>${s.done ? '✓' : '○'}</span></div>
        <div class="bake-step-detail">${s.detail}</div>
      `;
      div.addEventListener('click', () => void this.executeBakingStep(s.step));
      list.appendChild(div);
    }
  }

  private async executeBakingStep(stepNum: number): Promise<void> {
    if (!this.activeResult) return;
    const meshes = this.activeResult.bakeableMeshes;
    const progWrap = document.getElementById('bakeProgressWrap');
    const progTxt = document.getElementById('bakeProgressText');
    const progFill = document.getElementById('bakeProgressFill');

    if (stepNum === 1) {
      this.toast(this.bakingEngine.step1VerifyGeometry(meshes, this.activeDesign));
    } else if (stepNum === 2) {
      this.toast(this.bakingEngine.step2PackUv2(meshes));
      this.uvEditor?.render(this.bakingEngine.settings.resolution);
    } else if (stepNum === 3) {
      this.toast(this.bakingEngine.step3CalibrateProbes(meshes));
    } else if (stepNum === 4) {
      progWrap?.classList.remove('hidden');
      const msg = await this.bakingEngine.step4BakeLighting(meshes, this.activeDesign, (pct, lbl) => {
        if (progTxt) progTxt.textContent = lbl;
        if (progFill) progFill.style.width = `${pct}%`;
      });
      setTimeout(() => progWrap?.classList.add('hidden'), 1200);
      this.syncBakedLightmapToUvEditor(true);
      this.toast(msg);
    } else if (stepNum === 5) {
      this.toast('Exporting 1:1 metric .GLB + Steyn City Interactive Walkthrough Package...');
      const spawnXform = this.spawnNpcSys.hasCustomSpawn
        ? this.spawnNpcSys.getSpawnTransform()
        : null;
      const walkthroughPayload = {
        playerSpawn: spawnXform
          ? {
              position: { x: +this.spawnNpcSys.spawnPos.x.toFixed(3), y: +this.spawnNpcSys.spawnPos.y.toFixed(3), z: +this.spawnNpcSys.spawnPos.z.toFixed(3) },
              yawDeg: Math.round(((this.spawnNpcSys.spawnYawRad * 180) / Math.PI + 360) % 360),
              characterId: this.charSelector.selectedChar.id,
              characterName: this.charSelector.selectedChar.name,
            }
          : {
              defaultExterior: true,
              characterId: this.charSelector.selectedChar.id,
              characterName: this.charSelector.selectedChar.name,
            },
        backgroundNpcs: this.spawnNpcSys.npcs.map((rt) => ({
          id: rt.config.id,
          name: rt.config.name,
          characterId: rt.config.characterId,
          closedLoop: rt.config.closedLoop,
          idleWaypointIndex: rt.config.idleWaypointIndex,
          idleDurationSec: rt.config.idleDurationSec,
          walkSpeedMps: rt.config.walkSpeedMps,
          waypoints: rt.config.waypoints.map((w) => ({ x: +w.x.toFixed(3), y: +w.y.toFixed(3), z: +w.z.toFixed(3) })),
        })),
        cameraDirector: {
          waypoints: this.camDirector.waypoints.map((w) => ({
            label: w.label,
            position: { x: +w.pos.x.toFixed(3), y: +w.pos.y.toFixed(3), z: +w.pos.z.toFixed(3) },
            target: { x: +w.look.x.toFixed(3), y: +w.look.y.toFixed(3), z: +w.look.z.toFixed(3) },
            lensMm: w.lensMm,
          })),
          zones: this.camDirector.zones.map((z) => ({
            label: z.label,
            center: { x: +z.center.x.toFixed(3), y: +z.center.y.toFixed(3), z: +z.center.z.toFixed(3) },
            radiusM: z.radiusM,
            lensMm: z.lensMm,
            followDistM: z.followDistM,
          })),
        },
        environment: {
          hdriId: this.sunRig.activeHdriId,
          timeHour: this.sunRig.timeHour,
          giMethod: this.sunRig.giMethod,
          cinemaLook: this.sunRig.cinemaLook,
          cloudNine: {
            skyVisibilityMode: this.skyClouds.skyVisibilityMode,
            weatherMode: this.cloudNineWeather.weatherMode,
            weatherIntensity: this.cloudNineWeather.weatherIntensity,
            fogDensity: this.cloudNineWeather.fogDensity,
            dayNightCycleEnabled: this.cloudNineWeather.dayNightCycleEnabled,
            dayNightSpeedHrsPerMin: this.cloudNineWeather.dayNightSpeedHrsPerMin,
            cloudCoverage: this.skyClouds.coverage,
            cloudDensity: this.skyClouds.density,
            cirrusAmount: this.skyClouds.cirrusAmount,
          },
        },
        interactiveDoorsCount: this.bpGen.interactiveDoors.length,
        cubeGridMeshCount: this.cubeGrid.meshes.length,
      };
      const extraRoots: TransformNode[] = [];
      if (this.cubeGrid.meshes.length > 0) extraRoots.push(this.cubeGrid.root);
      const msg = await this.bakingEngine.step5ExportForSteynCity(
        this.activeResult.root,
        this.matMgr.furnitureParent,
        this.activeDesign,
        extraRoots,
        walkthroughPayload
      );
      this.toast(msg);
    }
    this.refreshGuidedBakingUI();
  }

  private syncBlueprintOverlayCanvas(): void {
    const splitLayer = document.getElementById('blueprintSplitLayer');
    const bpCanvas = document.getElementById('blueprintCanvas') as HTMLCanvasElement | null;
    if (splitLayer && bpCanvas && !splitLayer.classList.contains('hidden')) {
      const w = Math.max(120, splitLayer.clientWidth);
      bpCanvas.style.width = `${w}px`;
      this.bpOverlay.snap = { enabled: this.snapEnabled, gridStepM: this.snapGridM };
      this.bpOverlay.render(this.activeDesign, this.matMgr.placedModels);
    }
  }

  private applyAdaptiveSplitLayout(effectivePct: number): void {
    const clamped = Math.max(0, Math.min(100, effectivePct));
    const rightWidth = Math.max(0, 100 - clamped);
    const hide3d = clamped >= 99;

    // Side-by-side layout: 3D canvas occupies the exact visible right pane so 3D scene & 3rd-person character stay 100% centered!
    this.canvas.style.left = `${clamped}%`;
    this.canvas.style.width = hide3d ? '0%' : `${rightWidth}%`;
    this.canvas.style.visibility = hide3d ? 'hidden' : 'visible';

    // Center floating 3D HUD bars cleanly within the active 3D viewport!
    const center3d = hide3d ? '50%' : `${clamped + rightWidth * 0.5}%`;
    for (const id of [
      'selectionBar',
      'walkthroughInteractiveBar',
      'placementHudPill',
      'doorPromptPill',
      'viewportToast',
    ]) {
      const el = document.getElementById(id);
      if (el) el.style.left = center3d;
    }

    const navDock = document.getElementById('navGizmoDock');
    const shadingBar = document.getElementById('shadingModeBar');
    navDock?.classList.toggle('hidden', hide3d);
    shadingBar?.classList.toggle('hidden', hide3d);

    // Keep Character Selector live & active whenever its pane is actually visible on screen (NEVER freezes/goes inactive!)
    const splitLayer = document.getElementById('blueprintSplitLayer');
    const charPane = document.getElementById('cadCharacterPane');
    const charPaneShown = Boolean(
      splitLayer &&
        charPane &&
        !splitLayer.classList.contains('hidden') &&
        !charPane.classList.contains('hidden') &&
        clamped > 5
    );
    this.charSelector?.setVisible(charPaneShown);

    // Trigger instant crisp adaptive resize NOW + next animation frame (after CSS layout settles across ALL click orders!)
    const runSync = () => {
      if (!hide3d) {
        this.applyAdaptiveResolution();
      }
      this.syncBlueprintOverlayCanvas();
      if (charPaneShown) {
        this.charSelector?.resize();
      }
    };
    runSync();
    requestAnimationFrame(runSync);
  }

  /** Draggable / Expandable Left & Right Side Panels with instantaneous adaptive middle viewport resizing! */
  private bindSideDockResizers(): void {
    const ws = document.getElementById('studioWorkspace') as HTMLElement | null;
    const leftHandle = document.getElementById('leftDockResizer') as HTMLElement | null;
    const rightHandle = document.getElementById('rightDockResizer') as HTMLElement | null;
    if (!ws || !leftHandle || !rightHandle) return;

    const DEFAULT_LEFT = 276;
    const DEFAULT_RIGHT = 264;
    const MIN_DOCK = 196;
    const MIN_CENTER = 340;

    let leftW = DEFAULT_LEFT;
    let rightW = DEFAULT_RIGHT;
    try {
      const savedL = parseInt(localStorage.getItem('archviz_left_dock_w') || '', 10);
      const savedR = parseInt(localStorage.getItem('archviz_right_dock_w') || '', 10);
      if (Number.isFinite(savedL) && savedL >= MIN_DOCK && savedL <= 640) leftW = savedL;
      if (Number.isFinite(savedR) && savedR >= MIN_DOCK && savedR <= 540) rightW = savedR;
    } catch {
      // ignore storage errors
    }

    const syncMiddleAdaptive = (immediate = false) => {
      this.scheduleResponsiveResize(immediate);
    };

    const applyDockWidths = (save = false) => {
      const totalW = Math.max(820, window.innerWidth);
      const maxL = Math.max(MIN_DOCK, Math.min(640, totalW - rightW - MIN_CENTER));
      leftW = Math.max(MIN_DOCK, Math.min(maxL, Math.round(leftW)));
      const maxR = Math.max(MIN_DOCK, Math.min(540, totalW - leftW - MIN_CENTER));
      rightW = Math.max(MIN_DOCK, Math.min(maxR, Math.round(rightW)));
      ws.style.setProperty('--left-dock-w', `${leftW}px`);
      ws.style.setProperty('--right-dock-w', `${rightW}px`);
      if (save) {
        try {
          localStorage.setItem('archviz_left_dock_w', String(leftW));
          localStorage.setItem('archviz_right_dock_w', String(rightW));
        } catch {
          // ignore
        }
      }
      syncMiddleAdaptive();
    };

    applyDockWidths(false);

    let activeSide: 'left' | 'right' | null = null;
    const beginDrag = (side: 'left' | 'right', handle: HTMLElement, e: PointerEvent) => {
      activeSide = side;
      handle.classList.add('dragging');
      handle.setPointerCapture(e.pointerId);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
    };

    leftHandle.addEventListener('pointerdown', (e) => beginDrag('left', leftHandle, e));
    rightHandle.addEventListener('pointerdown', (e) => beginDrag('right', rightHandle, e));

    leftHandle.addEventListener('dblclick', () => {
      leftW = DEFAULT_LEFT;
      applyDockWidths(true);
      this.toast('Reset Left Panel width to default');
    });
    rightHandle.addEventListener('dblclick', () => {
      rightW = DEFAULT_RIGHT;
      applyDockWidths(true);
      this.toast('Reset Right Panel width to default');
    });

    window.addEventListener('pointermove', (e) => {
      if (!activeSide) return;
      const rect = ws.getBoundingClientRect();
      if (activeSide === 'left') {
        leftW = e.clientX - rect.left;
      } else {
        rightW = rect.right - e.clientX;
      }
      applyDockWidths(false);
    });

    const endDrag = () => {
      if (!activeSide) return;
      activeSide = null;
      leftHandle.classList.remove('dragging');
      rightHandle.classList.remove('dragging');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      applyDockWidths(true);
      syncMiddleAdaptive(true);
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    window.addEventListener('resize', () => applyDockWidths(false));
  }

  private bindSplitSlider(): void {
    const stage = document.getElementById('viewportStage') as HTMLElement;
    const divider = document.getElementById('splitDivider') as HTMLElement;
    let dragging = false;

    const applyPct = (pct: number) => {
      // Clamp between 12% and 88% when dragging divider so both views always stay usable & crisp
      this.splitPct = Math.max(12, Math.min(88, pct));
      const layer = document.getElementById('blueprintSplitLayer');
      if (layer) layer.style.width = `${this.splitPct}%`;
      divider.style.left = `${this.splitPct}%`;
      this.applyAdaptiveSplitLayout(this.splitPct);
    };

    divider.addEventListener('pointerdown', (e) => {
      dragging = true;
      divider.setPointerCapture(e.pointerId);
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      applyPct(((e.clientX - rect.left) / rect.width) * 100);
    });
    window.addEventListener('pointerup', () => {
      if (dragging) {
        dragging = false;
        this.applyAdaptiveSplitLayout(this.splitPct);
      }
    });
  }

  private setSplitView(enabled: boolean, pct = 42): void {
    const layer = document.getElementById('blueprintSplitLayer');
    const divider = document.getElementById('splitDivider');
    layer?.classList.toggle('hidden', !enabled);
    divider?.classList.toggle('hidden', !enabled || pct >= 99);

    if (enabled && layer && divider) {
      this.splitPct = pct;
      layer.style.width = `${pct}%`;
      divider.style.left = `${pct}%`;
      this.applyAdaptiveSplitLayout(pct);
    } else if (!enabled) {
      this.splitPct = 0;
      this.applyAdaptiveSplitLayout(0);
    }
  }

  private bindDragAndDrop(): void {
    const stage = document.getElementById('viewportStage') as HTMLElement;
    const dropInd = document.getElementById('dropIndicator') as HTMLElement;

    stage.addEventListener('dragover', (e) => {
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';

      // While pointer is still over the left CAD/Warehouse overlay, hide 3D reticle until cursor enters 3D view!
      const splitLayer = document.getElementById('blueprintSplitLayer');
      if (splitLayer && !splitLayer.classList.contains('hidden')) {
        const sRect = splitLayer.getBoundingClientRect();
        if (e.clientX < sRect.right) {
          this.surfacePlacer.hideDragReticle();
          dropInd.classList.add('hidden');
          this.updatePlacementHud(`➜ Drag <strong>${this.dragActiveName || 'Model'}</strong> right into the 3D Viewport to place on any surface`);
          return;
        }
      }

      const rect = this.canvas.getBoundingClientRect();
      this.scheduleSurfaceHoverPick(e.clientX - rect.left, e.clientY - rect.top, false, 'drag');
    });
    stage.addEventListener('dragleave', (e) => {
      if (!stage.contains(e.relatedTarget as globalThis.Node | null)) {
        dropInd.classList.add('hidden');
        this.surfacePlacer.hideDragReticle();
        this.updatePlacementHud(null);
      }
    });
    stage.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropInd.classList.add('hidden');
      this.surfacePlacer.hideDragReticle(true);
      this.updatePlacementHud(null);
      this.dragActiveName = '';

      // Read payload reliably from custom MIME, text/plain, OR in-memory pendingDragPayload!
      const raw =
        e.dataTransfer?.getData('application/x-archviz') ||
        e.dataTransfer?.getData('text/plain') ||
        '';
      let payload = this.pendingDragPayload;
      this.pendingDragPayload = null;
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.type && parsed.id) payload = parsed;
        } catch {
          // Keep pendingDragPayload fallback
        }
      }
      if (!payload) return;

      // Ignore drops released back inside the left CAD/Model Library panel
      const splitLayer = document.getElementById('blueprintSplitLayer');
      if (splitLayer && !splitLayer.classList.contains('hidden')) {
        const sRect = splitLayer.getBoundingClientRect();
        if (e.clientX < sRect.right) {
          this.toast('Drag across the cyan divider into the 3D Viewport on the right to place!');
          return;
        }
      }

      const rect = this.canvas.getBoundingClientRect();
      const pick = this.surfacePlacer.pickSurface(e.clientX - rect.left, e.clientY - rect.top);

      if (!pick || !pick.hit || !pick.pickedMesh || !pick.pickedPoint) {
        this.toast('Drop directly onto a 3D wall, floor, desk, table, patio, or lawn surface!');
        return;
      }

      if (payload.type === 'material') {
        this.superDuperMats?.unregisterMesh(pick.pickedMesh);
        this.superDuperMats?.closePie();
        this.matMgr.applyMaterialToMesh(pick.pickedMesh, payload.id);
        this.meshMaterialOverrides[pick.pickedMesh.name] = payload.id;
        if (pick.pickedMesh.metadata?.groundZone === 'outer_collar' && pick.pickedMesh.material instanceof PBRMaterial) {
          this.terrainSystem.applyMaterialToOuterCollar(pick.pickedMesh.material);
        }
        this.selectArchMesh(pick.pickedMesh);
        this.recordUndoState();
        this.toast(`Applied PBR "${payload.name}" → ${pick.pickedMesh.metadata?.label || pick.pickedMesh.name}`);
      } else if (payload.type === 'model') {
        const ready = await this.ensureLibraryModelReady(payload.id);
        if (!ready) return;
        const pt = pick.pickedPoint.clone();
        if (this.snapEnabled) {
          pt.x = Math.round(pt.x / this.snapGridM) * this.snapGridM;
          pt.z = Math.round(pt.z / this.snapGridM) * this.snapGridM;
        }
        const s = Math.max(0, Math.floor(pt.y / Math.max(1, this.activeDesign.storeyHeightM)));
        this.showModelDownloadProgress(`Loading "${payload.name}"`, 25, 'Preparing 3D mesh & PBR maps...');
        const placed = await this.matMgr.spawnLibraryModel(
          payload.id,
          pt,
          0,
          1.0,
          s,
          this.activeDesign.storeyHeightM,
          (pct) => this.showModelDownloadProgress(`Loading "${payload.name}"`, Math.max(25, pct), 'Optimizing shadows & materials...')
        );
        if (placed) {
          this.sunRig.registerInteriorShadowObject(placed.meshes, s);
          this.sunRig.applyActiveShadingToMeshes(placed.meshes);
          this.showModelDownloadProgress(`Added "${payload.name}"`, 100, 'Added to Scene & Outliner!');
          this.hideModelDownloadProgress(800);
          this.collapsedOutlinerGroups.delete('Furniture, Plants & Tech');
          this.setGizmoMode('select');
          this.selectFurnitureItem(placed);
          this.syncBlueprintOverlayCanvas();
          this.renderOutlinerTree();
          this.recordUndoState();
          this.toast(`Placed "${payload.name}" on Level ${s}`);
        } else {
          this.hideModelDownloadProgress(0);
        }
      } else if (payload.type === 'ies') {
        const pt = pick.pickedPoint.clone();
        // If dropped on floor, elevate pendant/downlight to ceiling height unless uplight!
        const spec = IES_LIGHT_LIBRARY.find((x) => x.id === payload.id);
        if (spec && spec.ringPattern !== 'uplight') {
          pt.y += 2.6;
        } else {
          pt.y += 0.14;
        }
        const placed = this.iesSystem.spawnIesLight(payload.id, pt);
        if (placed) {
          const iesStorey = Math.max(0, Math.floor(pt.y / Math.max(1, this.activeDesign.storeyHeightM)));
          this.sunRig.registerInteriorShadowObject(placed.fixtureMeshes, iesStorey);
          this.sunRig.applyActiveShadingToMeshes(placed.fixtureMeshes);
          this.collapsedOutlinerGroups.delete('IES Photometric Lights');
          this.setGizmoMode('select');
          this.selectIesLight(placed);
          this.renderOutlinerTree();
          this.recordUndoState();
          this.toast(`Dropped IES Light "${payload.name}" — tune Lumens, Kelvin & Beam Angle on the right!`);
        }
      }
    });
  }

  private bindViewportPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      // Dedicated Game View: completely bypass editor selection & gizmos for pure AAA game responsiveness!
      if (this.gameViewActive) return;

      // UE5 CubeGrid Push/Pull Blockout Mode (LMB Click/Drag selects grid cells when in Grid Drag mode; RMB orbits!)
      if (this.cubeGrid.active && !this.cubeGridSelectMode) {
        if (info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) {
          this.cubeGrid.handlePointerDown(this.scene.pointerX, this.scene.pointerY, info.event.shiftKey);
          return;
        }
        if (info.type === PointerEventTypes.POINTERMOVE) {
          this.cubeGrid.handlePointerMove(this.scene.pointerX, this.scene.pointerY);
          return;
        }
        if (info.type === PointerEventTypes.POINTERUP && info.event.button === 0) {
          this.cubeGrid.handlePointerUp();
          return;
        }
        return;
      }

      // Player Spawn Point & Background NPC Custom Spline Click-Plotting in 3D!
      if (this.spawnPlotMode !== 'none' && info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) {
        const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => {
          if (!m || !m.isVisible || !m.isPickable || m.isDisposed()) return false;
          const ln = m.name.toLowerCase();
          return !ln.includes('skybox') && !ln.includes('cloud') && !ln.includes('gizmo') && !ln.includes('spawn') && !ln.includes('npc');
        });
        if (pick && pick.hit && pick.pickedPoint) {
          const p = pick.pickedPoint;
          if (this.spawnPlotMode === 'playerSpawn') {
            void this.spawnNpcSys.setSelectedPlayerCharacter(this.charSelector.selectedChar);
            void this.spawnNpcSys.setPlayerSpawn(p.clone());
            this.setSpawnPlotMode('none');
            this.toast(
              `📍 Placed ${this.charSelector.selectedChar.name} Spawn at (${p.x.toFixed(1)}m, ${p.y.toFixed(2)}m, ${p.z.toFixed(1)}m)!`
            );
          } else if (this.spawnPlotMode === 'npcPath') {
            this.spawnNpcSys.addDraftWaypoint(p.clone());
            this.toast(
              `🚶 Plotted NPC Waypoint #${this.spawnNpcSys.draftWaypoints.length} — click more points or click "✓ Spawn on Plotted Path"`
            );
          }
          return;
        }
      }

      // Camera Director Click-to-Plot Waypoint or Camera Zone directly on 3D floor/surfaces!
      if (this.camDirPlotMode !== 'none' && info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) {
        const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => m.isVisible && m.isPickable);
        if (pick && pick.hit && pick.pickedPoint) {
          const p = pick.pickedPoint;
          if (this.camDirPlotMode === 'waypoint') {
            const eye = new Vector3(p.x, p.y + 1.68, p.z);
            const look = new Vector3(0, p.y + 1.5, 0);
            if (Vector3.Distance(eye, look) < 1.5) look.set(p.x, p.y + 1.5, p.z - 5);
            const lens = parseInt((document.getElementById('slCamDirLens') as HTMLInputElement | null)?.value || '24', 10);
            const wp = this.camDirector.addWaypoint(eye, look, lens);
            this.renderCameraDirectorUI();
            this.toast(`🛤 Plotted ${wp.label} at (${p.x.toFixed(1)}m, ${p.y.toFixed(1)}m, ${p.z.toFixed(1)}m) — click again or press [Esc]`);
          } else {
            const lens = parseInt((document.getElementById('slCamDirLens') as HTMLInputElement | null)?.value || '24', 10);
            const z = this.camDirector.addZone(p.clone(), 4.5, lens, this.charController.followDistance);
            this.renderCameraDirectorUI();
            this.toast(`🎯 Placed ${z.label} (4.5m radius) — click again or press [Esc]`);
          }
          return;
        }
      }

      // Live 3D Ghost Surface Tracking while in Interactive Placement Mode (RAF-throttled = 0 CPU choke!)
      if (info.type === PointerEventTypes.POINTERMOVE && this.surfacePlacer.isPlacing()) {
        const rect = this.canvas.getBoundingClientRect();
        this.scheduleSurfaceHoverPick(
          info.event.clientX - rect.left,
          info.event.clientY - rect.top,
          info.event.shiftKey,
          'place'
        );
        return;
      }

      if (info.type === PointerEventTypes.POINTERDOWN && this.surfacePlacer.isPlacing()) {
        if (info.event.button === 2) {
          // Right-click while placing rotates preview 45° cleanly!
          this.surfacePlacer.rotateStep(Math.PI * 0.25);
          return;
        }
        if (info.event.button === 0) {
          this.pointerDownPos = { x: info.event.clientX, y: info.event.clientY };
          return;
        }
      }

      if (info.type === PointerEventTypes.POINTERDOWN && info.event.button === 0) {
        this.pointerDownPos = { x: info.event.clientX, y: info.event.clientY };
        return;
      }

      // Track clean Right-Click (RMB click without orbit/pan drag) on a selected 3D model -> Radial Export Pie Menu!
      if (info.type === PointerEventTypes.POINTERDOWN && info.event.button === 2 && !this.surfacePlacer.isPlacing()) {
        this.rmbDownPos = { x: info.event.clientX, y: info.event.clientY };
        return;
      }
      if (info.type === PointerEventTypes.POINTERUP && info.event.button === 2 && this.rmbDownPos) {
        const rdx = info.event.clientX - this.rmbDownPos.x;
        const rdy = info.event.clientY - this.rmbDownPos.y;
        this.rmbDownPos = null;
        if (Math.hypot(rdx, rdy) <= 6 && !this.surfacePlacer.isPlacing() && !(this.cubeGrid.active && !this.cubeGridSelectMode)) {
          const hasSelection = Boolean(this.selectedFurniture || this.selectedNode instanceof AbstractMesh);
          if (hasSelection) {
            this.openExportPieAt(info.event.clientX, info.event.clientY);
          }
        }
        return;
      }

      if (info.type !== PointerEventTypes.POINTERUP || info.event.button !== 0) return;
      if (!this.pointerDownPos) return;

      // Ignore LMB orbit drags using exact clientX/clientY (never stale scene.pointerY!)
      // Use a generous 14px click tolerance in interactive placement mode so slight hand motion still places reliably.
      const dx = info.event.clientX - this.pointerDownPos.x;
      const dy = info.event.clientY - this.pointerDownPos.y;
      this.pointerDownPos = null;
      const clickTol = this.surfacePlacer.isPlacing() ? 14 : 6;
      if (Math.hypot(dx, dy) > clickTol || this.customPanMoved) {
        this.customPanMoved = false;
        return;
      }

      // Commit interactive surface placement on clean left-click!
      if (this.surfacePlacer.isPlacing()) {
        const rect = this.canvas.getBoundingClientRect();
        this.surfacePlacer.updateAtPointer(
          info.event.clientX - rect.left,
          info.event.clientY - rect.top,
          this.snapEnabled,
          this.snapGridM,
          info.event.shiftKey
        );
        void this.commitInteractivePlacement(info.event.shiftKey);
        return;
      }

      const pick = this.scene.pick(
        this.scene.pointerX,
        this.scene.pointerY,
        (m) => m.isVisible && m.isEnabled() && m.isPickable && !m.metadata?.isPreview
      );
      if (!pick || !pick.hit || !pick.pickedPoint || !pick.pickedMesh) {
        this.clearSelection();
        return;
      }

      // Clicking any individual NPC Spline Waypoint sphere in 3D immediately selects that spline & waypoint for editing!
      const npcSplineId = pick.pickedMesh.metadata?.npcSplineId as string | undefined;
      if (npcSplineId) {
        const wpIdx = (pick.pickedMesh.metadata?.npcWpIndex as number) ?? 0;
        this.spawnNpcSys.selectNpc(npcSplineId, wpIdx);
        this.setSplitView(true, 42);
        this.selectCadPaneTab('spawns');
        this.toast(`🎯 Selected Spline Waypoint #${wpIdx + 1} — toggle Motion ↔ Idle or adjust duration in panel!`);
        return;
      }

      // Clicking ANY Player Spawn Character OR Background NPC in 3D selects & makes them transformable with W/E/R Gizmos + opens their properties!
      const puppetKind = pick.pickedMesh.metadata?.playerPuppetKind as 'spawn' | 'npc' | undefined;
      if (puppetKind) {
        const npcId = pick.pickedMesh.metadata?.npcId as string | undefined;
        const info = puppetKind === 'npc' && npcId
          ? this.spawnNpcSys.getNpcInfo(npcId)
          : this.spawnNpcSys.getSpawnPreviewInfo();
        if (info) {
          this.selectedFurniture = null;
          this.selectedIesLight = null;
          this.selectedNode = info.root;
          this.applyLightBlueOutline(info.meshes);
          if (this.gizmoMode === 'select') this.setGizmoMode('move');
          else this.gizmoMgr.attachToNode(info.root);
          if (puppetKind === 'npc' && npcId) {
            this.spawnNpcSys.selectNpc(npcId);
          }
          this.setSplitView(true, 42);
          this.selectCadPaneTab('spawns');
          this.updateSelectionBar();
          this.toast(`🎯 Selected ${info.label} — Move [W] / Rotate [E] / Scale [R] or edit properties in panel!`);
          return;
        }
      }

      // Clicking a door directly in Walk/Tour mode opens/closes it immediately!
      const doorId = pick.pickedMesh.metadata?.doorId as string | undefined;
      if (doorId && this.scene.activeCamera === this.walkCam) {
        const d = this.bpGen.toggleDoorById(doorId);
        if (d) {
          this.toast(`${d.isOpen ? 'Opened' : 'Closed'} ${d.label} ([Z])`);
          return;
        }
      }

      // Clicking directly on an Interactive OLED TV screen toggles it ON/OFF with authentic relay & chime sound!
      const tvUid = pick.pickedMesh.metadata?.interactiveTvUid as string | undefined;
      if (tvUid) {
        const tv = this.matMgr.interactiveTvs.find((t) => t.uid === tvUid);
        if (tv) {
          const isOn = this.matMgr.toggleTv(tv);
          this.charController.getAudioEngine().playTvPowerSound(isOn);
          this.toast(`📺 ${tv.label}: Turned ${isOn ? 'ON' : 'OFF'}`);
          return;
        }
      }

      if (this.measureMode) {
        if (!this.measureStart) {
          this.measureStart = pick.pickedPoint.clone();
          this.toast('Measure: Click second 3D point...');
        } else {
          const dist = Vector3.Distance(this.measureStart, pick.pickedPoint);
          if (this.measureLine) this.measureLine.dispose();
          this.measureLine = MeshBuilder.CreateLines(
            'measureLine',
            { points: [this.measureStart, pick.pickedPoint] },
            this.scene
          );
          this.measureLine.color = new Color3(0.22, 0.78, 1.0);
          this.toast(`Measured Distance: ${dist.toFixed(2)} meters`);
          this.measureStart = null;
        }
        return;
      }

      // Walk up the parent hierarchy so EVERY child mesh of any glTF/OBJ/tree/furniture/IES light is 100% selectable!
      let iesUid: string | undefined;
      let furnUid: string | undefined;
      let cur: Node | null = pick.pickedMesh;
      while (cur) {
        if (!iesUid && cur.metadata?.iesUid) iesUid = cur.metadata.iesUid as string;
        if (!furnUid && cur.metadata?.furnitureUid) furnUid = cur.metadata.furnitureUid as string;
        cur = cur.parent;
      }

      const hadSelection = Boolean(this.selectedIesLight || this.selectedFurniture || this.selectedNode);

      if (iesUid) {
        const l = this.iesSystem.placedLights.find((x) => x.uid === iesUid) || null;
        if (l && this.selectedIesLight === l) {
          this.clearSelection();
          return;
        }
        this.selectIesLight(l);
        return;
      }

      const isShift = Boolean(info.event.shiftKey);
      // Do not hijack clicks when painting Real 3D Grass, dragging a Flower Bed Bezier handle, or drawing a Flower Bed spline!
      if (this.realGrassPainter?.active || this.superDuperFlowerBeds?.drawModeActive || pick.pickedMesh?.metadata?.flowerBedHandle) {
        return;
      }
      const hitBedId = this.superDuperFlowerBeds?.getBedIdFromMesh(pick.pickedMesh) || null;
      if (hitBedId) {
        const bedRoot = this.superDuperFlowerBeds.getBedRoot(hitBedId);
        if (bedRoot) {
          this.superDuperFlowerBeds.setSelectedBed(hitBedId);
          this.multiSelectedNodes = [bedRoot];
          this.selectedFurniture = null;
          this.selectedIesLight = null;
          this.selectedNode = bedRoot;
          this.refreshMultiSelectHighlights();
          if (this.gizmoMode === 'select') this.setGizmoMode('move');
          else this.gizmoMgr.attachToNode(bedRoot);
          this.updateSelectionBar();
          this.syncSelectedInspectors();
          return;
        }
      } else {
        this.superDuperFlowerBeds?.setSelectedBed(null);
      }

      const hitPool = this.superDuperPools?.getPoolByMesh(pick.pickedMesh) || null;

      if (hitPool) {
        if (isShift) {
          this.toggleMultiSelectNode(hitPool.root);
          return;
        }
        this.multiSelectedNodes = [hitPool.root];
        this.selectedFurniture = null;
        this.selectedIesLight = null;
        this.selectedNode = hitPool.root;
        this.refreshMultiSelectHighlights();
        if (this.gizmoMode === 'select') this.setGizmoMode('move');
        else this.gizmoMgr.attachToNode(hitPool.root);
        this.updateSelectionBar();
        this.syncSelectedInspectors();
        return;
      }

      if (furnUid) {
        const item = this.matMgr.placedModels.find((f) => f.uid === furnUid) || null;
        if (item && isShift) {
          // If the user Shift+Clicks a sub-component of the already-selected object, select the sub-mesh component!
          const pickSubComponent = this.selectedNode === item.root || this.multiSelectedNodes.includes(item.root);
          this.toggleMultiSelectNode(pickSubComponent ? pick.pickedMesh : item.root);
          return;
        }
        this.multiSelectedNodes = [];
        if (item && this.selectedFurniture === item) {
          this.clearSelection();
          return;
        }
        this.selectFurnitureItem(item);
        return;
      }

      const lname = pick.pickedMesh.name.toLowerCase();
      // One-Click-Off Object Deselect across ALL scenes: clicking empty sky, clouds, outer backdrop lawn while something
      // is selected, OR re-clicking the currently selected mesh cleanly deselects in 1 click!
      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('measureline') ||
        (!isShift && hadSelection && lname.includes('site_aaa_estate_lawn')) ||
        (!isShift && this.selectedNode && this.selectedNode === pick.pickedMesh)
      ) {
        this.clearSelection();
      } else if (isShift) {
        this.toggleMultiSelectNode(pick.pickedMesh);
      } else {
        this.multiSelectedNodes = [];
        this.selectArchMesh(pick.pickedMesh);
      }
    });
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const plotModal = document.getElementById('newPlotModal');
        if (plotModal && !plotModal.classList.contains('hidden')) {
          this.closeNewPlotDialog();
          return;
        }
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (this.realGrassPainter?.active) {
          if (e.shiftKey) {
            if (this.realGrassPainter.redoStroke()) this.toast('🌱 Real Grass Redo (Ctrl+Shift+Z)');
          } else {
            if (this.realGrassPainter.undoStroke()) this.toast('🌱 Real Grass Undo (Ctrl+Z)');
          }
          return;
        }
        if (this.cubeGrid.active) {
          if (e.shiftKey) {
            if (this.cubeGrid.redo()) this.toast('CubeGrid Redo (Ctrl+Shift+Z)');
          } else {
            if (this.cubeGrid.undo()) this.toast('CubeGrid Undo (Ctrl+Z)');
          }
          return;
        }
        if (e.shiftKey) void this.performRedo();
        else void this.performUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (this.cubeGrid.active) {
          if (this.cubeGrid.redo()) this.toast('CubeGrid Redo (Ctrl+Y)');
          return;
        }
        void this.performRedo();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        this.openNewPlotDialog();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void this.saveProjectNative(e.shiftKey);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void this.openProjectNative();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'escape') {
        const plotModal = document.getElementById('newPlotModal');
        if (plotModal && !plotModal.classList.contains('hidden')) {
          this.closeNewPlotDialog();
          return;
        }
      }
      if (key === 'escape') {
        if (this.cubeGrid.active) {
          this.setCubeGridMode(false);
          this.toast('Exited UE5 CubeGrid Mode — all blocks kept in scene!');
          return;
        }
        if (this.exportPieOpen) {
          this.setExportPieOpen(false);
          return;
        }
        const c9Splash = document.getElementById('cloudNineSplash');
        if (c9Splash && !c9Splash.classList.contains('hidden')) {
          c9Splash.classList.add('hidden');
          return;
        }
        const bakeSplash = document.getElementById('bakingRoomSplash');
        if (bakeSplash && !bakeSplash.classList.contains('hidden')) {
          bakeSplash.classList.add('hidden');
          return;
        }
        if (this.floorPieOpen) {
          this.setFloorPieOpen(false);
          return;
        }
        const ctrlModal = document.getElementById('controlsModal');
        if (ctrlModal && !ctrlModal.classList.contains('hidden')) {
          ctrlModal.classList.add('hidden');
          return;
        }
        if (this.spawnPlotMode !== 'none') {
          this.setSpawnPlotMode('none');
          this.toast('Exited Spawn / NPC Spline Plot Mode');
          return;
        }
        if (this.camDirPlotMode !== 'none') {
          this.setCamDirPlotMode('none');
          this.toast('Exited Camera Director Plot Mode');
          return;
        }
        if (this.gameViewActive) {
          this.setGameViewMode(false);
          this.toast('Returned to 3D Studio Editor');
          return;
        }
      }
      if (key === 'g' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        this.setFloorPieOpen(!this.floorPieOpen);
        return;
      }
      if (key === 'escape' && this.surfacePlacer.isPlacing()) {
        this.surfacePlacer.cancel();
        this.updatePlacementHud(null);
        this.toast('Exited Interactive Surface Placement Mode');
        return;
      }
      if (key === 'r' && this.surfacePlacer.isPlacing()) {
        e.preventDefault();
        this.surfacePlacer.rotateStep(Math.PI * 0.25);
        return;
      }
      const inTourView =
        this.scene.activeCamera === this.walkCam || this.scene.activeCamera === this.charController.camera;
      if (key === 'z' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Open / close nearest interactive door (works in Walk, 3rd-Person Player Tour, AND Orbit!)
        const camPos = this.charController.active
          ? this.charController.position
          : this.scene.activeCamera === this.walkCam
          ? this.walkCam.position
          : this.orbitCam.target;
        const nearest = this.bpGen.getNearestDoor(camPos, 5.5);
        if (nearest) {
          e.preventDefault();
          const opened = this.bpGen.toggleDoor(nearest);
          this.toast(`🚪 ${opened ? 'Opened' : 'Closed'} ${nearest.label} [Z]`);
        } else {
          this.toast('Walk closer to any interior or sliding glass door and press [Z] to open/close it');
        }
        return;
      }
      if (key === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey && this.scene.activeCamera === this.walkCam) {
        const nearTv = this.matMgr.getNearestTv(this.walkCam.position, 5.5);
        if (nearTv) {
          e.preventDefault();
          const isOn = this.matMgr.toggleTv(nearTv);
          this.charController.getAudioEngine().playTvPowerSound(isOn);
          this.toast(`📺 ${nearTv.label}: Turned ${isOn ? 'ON' : 'OFF'}`);
          return;
        }
      }
      if (key === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        this.toggleWalkthroughLights();
        return;
      }
      if (key === 't' && !e.ctrlKey && !e.metaKey && !e.altKey && inTourView) {
        e.preventDefault();
        this.cycleWalkthroughTimeOfDay();
        return;
      }
      if (key === 'c' && !e.ctrlKey && !e.metaKey && !e.altKey && inTourView) {
        e.preventDefault();
        void this.capture4KCinemaStill();
        return;
      }
      if (key === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey && inTourView) {
        e.preventDefault();
        this.setMinimapVisible(!this.minimapVisible);
        return;
      }
      if (key === 'b' && !e.ctrlKey && !e.metaKey && !e.altKey && !this.charController.active && !this.gameViewActive) {
        e.preventDefault();
        this.setCubeGridMode(!this.cubeGrid.active);
        return;
      }
      if (this.cubeGrid.active) {
        if ((e.ctrlKey || e.metaKey) && key === 'z') {
          e.preventDefault();
          if (this.cubeGrid.undo()) this.toast('CubeGrid Undo (Ctrl+Z)');
          return;
        }
        if ((e.ctrlKey || e.metaKey) && key === 'y') {
          e.preventDefault();
          if (this.cubeGrid.redo()) this.toast('CubeGrid Redo (Ctrl+Y)');
          return;
        }
        if (key === 'e' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          const n = this.cubeGrid.pull(1);
          if (n === 0) this.toast('Click or Drag on a floor/wall face first, then press [E] to Pull!');
          return;
        }
        if (key === 'q' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this.cubeGrid.push(1);
          return;
        }
        if (key === '[' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.cubeGrid.stepGridSize(-1);
          return;
        }
        if (key === ']' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.cubeGrid.stepGridSize(1);
          return;
        }
        if ((key === '-' || key === '_') && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.cubeGrid.stepPushPullDepth(-1);
          return;
        }
        if ((key === '=' || key === '+') && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.cubeGrid.stepPushPullDepth(1);
          return;
        }
      }
      if (key === 'f' && !this.charController.active) {
        e.preventDefault();
        this.frameSelectionOrScene();
      } else if (key === 'q' && !this.charController.active) {
        this.setGizmoMode('select');
      } else if (key === 'w' && !inTourView) {
        this.setGizmoMode('move');
      } else if (key === 'e' && !inTourView) {
        this.setGizmoMode('rotate');
      } else if (key === 'r' && !inTourView) {
        this.setGizmoMode('scale');
      } else if ((key === 'delete' || key === 'backspace') && !this.charController.active) {
        this.deleteSelected();
      }
    });
  }

  private async performUndo(): Promise<void> {
    if (this.undoInProgress) return;
    if (this.cubeGrid.active && this.cubeGrid.canUndo() && this.cubeGrid.undo()) {
      this.syncUndoRedoButtons();
      this.toast('CubeGrid Undo (Ctrl+Z)');
      return;
    }
    if (this.quickUndoStack.length > 0) {
      const act = this.quickUndoStack.pop()!;
      act.undo();
      this.quickRedoStack.push(act);
      this.syncUndoRedoButtons();
      this.toast(`Undo: ${act.label} (Ctrl+Z)`);
      return;
    }
    const snap = this.historyMgr.undo();
    if (!snap) {
      this.toast('Nothing more to undo in this scene');
      return;
    }
    this.undoInProgress = true;
    try {
      await this.restoreSnapshot(snap);
      this.toast('Undo applied (Ctrl+Z)');
    } finally {
      this.undoInProgress = false;
    }
  }

  private async performRedo(): Promise<void> {
    if (this.undoInProgress) return;
    if (this.cubeGrid.active && this.cubeGrid.canRedo() && this.cubeGrid.redo()) {
      this.syncUndoRedoButtons();
      this.toast('CubeGrid Redo (Ctrl+Y)');
      return;
    }
    if (this.quickRedoStack.length > 0) {
      const act = this.quickRedoStack.pop()!;
      act.redo();
      this.quickUndoStack.push(act);
      this.syncUndoRedoButtons();
      this.toast(`Redo: ${act.label} (Ctrl+Y)`);
      return;
    }
    const snap = this.historyMgr.redo();
    if (!snap) return;
    this.undoInProgress = true;
    try {
      await this.restoreSnapshot(snap);
      this.toast('Redo applied (Ctrl+Y)');
    } finally {
      this.undoInProgress = false;
    }
  }

  private bindTerrainAndFoundationUI(): void {
    // 0. Collapsible Right Dock Sections (sections with data-default-open="true" start expanded!)
    const rightDock = document.getElementById('rightDock');
    if (rightDock) {
      const headings = Array.from(rightDock.querySelectorAll<HTMLElement>(':scope > .section-heading'));
      for (const h of headings) {
        const defaultOpen = h.getAttribute('data-default-open') === 'true';
        h.classList.add('collapsible-head');
        if (!defaultOpen) h.classList.add('is-collapsed');
        const siblings: HTMLElement[] = [];
        let next = h.nextElementSibling as HTMLElement | null;
        while (next && !next.classList.contains('section-heading')) {
          siblings.push(next);
          if (!defaultOpen) next.classList.add('right-dock-section-collapsed');
          next = next.nextElementSibling as HTMLElement | null;
        }
        h.addEventListener('click', () => {
          const collapsed = h.classList.toggle('is-collapsed');
          for (const el of siblings) el.classList.toggle('right-dock-section-collapsed', collapsed);
        });
      }
    }
    // Collapsible header for pinned Shop Fitter Studio Lighting panel
    document.getElementById('shopLightingHeader')?.addEventListener('click', () => {
      const body = document.getElementById('shopLightingBody');
      const chev = document.getElementById('shopLightingChevron');
      if (!body) return;
      const hidden = body.classList.toggle('hidden');
      if (chev) chev.textContent = hidden ? '▸' : '▾';
    });

    // 1. New Project Modal: Flat Plot vs Real-World Terrain (MapNG) tab toggle
    const btnFlat = document.getElementById('btnPlotModeFlat');
    const btnMapNg = document.getElementById('btnPlotModeMapNg');
    const mapNgFields = document.getElementById('mapNgPlotFields');
    const flatPresets = document.getElementById('flatPlotPresetWrap');
    const createBtn = document.getElementById('btnCreateNewPlot');
    const inpW = document.getElementById('inpPlotWidth') as HTMLInputElement | null;
    const inpD = document.getElementById('inpPlotDepth') as HTMLInputElement | null;

    const setNewPlotMode = (mode: 'flat' | 'mapng') => {
      this.newPlotMode = mode;
      btnFlat?.classList.toggle('active', mode === 'flat');
      btnMapNg?.classList.toggle('active', mode === 'mapng');
      mapNgFields?.classList.toggle('hidden', mode !== 'mapng');
      flatPresets?.classList.toggle('hidden', mode === 'mapng');
      if (mode === 'mapng') {
        if (inpW && Number(inpW.value) < 120) inpW.value = '1000';
        if (inpD && Number(inpD.value) < 120) inpD.value = '1000';
        if (createBtn) createBtn.textContent = '🗺️ Create Real-World MapNG Terrain';
      } else {
        if (inpW && Number(inpW.value) > 100) inpW.value = '25';
        if (inpD && Number(inpD.value) > 100) inpD.value = '40';
        if (createBtn) createBtn.textContent = '🌱 Create Clean Plot Scene';
      }
      this.updateNewPlotAreaReadout();
    };
    btnFlat?.addEventListener('click', () => setNewPlotMode('flat'));
    btnMapNg?.addEventListener('click', () => setNewPlotMode('mapng'));

    document.querySelectorAll<HTMLButtonElement>('.mapng-size-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sz = Number(btn.dataset.msize) || 1000;
        if (inpW) inpW.value = String(sz);
        if (inpD) inpD.value = String(sz);
        document.querySelectorAll('.mapng-size-preset').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.updateNewPlotAreaReadout();
      });
    });

    document.getElementById('btnQuickMapNgTerrain')?.addEventListener('click', () => {
      setNewPlotMode('mapng');
      document.getElementById('newPlotModal')?.classList.remove('hidden');
    });

    // 2. Lumion-Class 360° Distant Horizon Backdrop & Infinite Ground Skirt
    const selHorizon = document.getElementById('selHorizonBackdrop') as HTMLSelectElement | null;
    const chkInfHorizon = document.getElementById('chkInfiniteHorizon') as HTMLInputElement | null;
    selHorizon?.addEventListener('change', () => {
      const p = (selHorizon.value as HorizonBackdropPreset) || 'mountains';
      this.horizonBackdrop.setBackdropPreset(p);
      this.toast(`🌄 Horizon Backdrop → ${p.toUpperCase()}`);
    });
    const inpCustomHorizon = document.getElementById('inpCustomHorizonPng') as HTMLInputElement | null;
    inpCustomHorizon?.addEventListener('change', () => {
      const f = inpCustomHorizon.files?.[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      this.horizonBackdrop.setCustomBackdropImageUrl(url);
      this.toast(`🖼️ Applied 360° Transparent PNG Horizon Backdrop: "${f.name}"`);
      inpCustomHorizon.value = '';
    });
    chkInfHorizon?.addEventListener('change', () => {
      this.horizonBackdrop.setInfiniteHorizonEnabled(chkInfHorizon.checked);
    });

    // 2B. Photorealistic Lumion-Style 3D Long Grass (1 GPU Draw Call, auto-excludes house/patio/pool!)
    const chkLushGrass = document.getElementById('chkLushGrass') as HTMLInputElement | null;
    const slGrassLen = document.getElementById('slLushGrassLen') as HTMLInputElement | null;
    const slGrassDens = document.getElementById('slLushGrassDens') as HTMLInputElement | null;
    const computeGrassExclusions = (): GrassExclusionRect[] => {
      const d = this.activeDesign;
      if (!d || d.isEmptyPlot) return [];
      const hw = (d.widthM || 18) * 0.5;
      const hd = (d.depthM || 14) * 0.5;
      const rects: GrassExclusionRect[] = [
        // Main house + surrounding cobble apron/patio
        { minX: -hw - 1.6, maxX: hw + 1.6, minZ: -hd - 1.6, maxZ: hd + (d.hasPool ? 9.6 : 4.2) },
      ];
      if (d.hasGarage) {
        rects.push({ minX: -hw - 7.8, maxX: -hw + 0.5, minZ: -hd - 9.5, maxZ: hd + 1.5 });
      }
      return rects;
    };
    const syncLushGrass = (notify = false) => {
      const enabled = chkLushGrass?.checked ?? false;
      const lengthM = Number(slGrassLen?.value ?? 0.20);
      const density = Number(slGrassDens?.value ?? 4800);
      const vl = document.getElementById('valLushGrassLen'); if (vl) vl.textContent = `${Math.round(lengthM * 100)} cm`;
      const vd = document.getElementById('valLushGrassDens'); if (vd) vd.textContent = density.toLocaleString();
      const rad = this.terrainSystem?.isActive
        ? Math.min(75, Math.max(26, Math.max(this.terrainSystem.widthM, this.terrainSystem.depthM) * 0.42))
        : Math.max(28, Math.max(this.activeDesign?.widthM || 24, this.activeDesign?.depthM || 24) * 1.45);
      this.lushGrass.setExclusions(computeGrassExclusions());
      this.lushGrass.updateConfig({ enabled, lengthM, density, radiusM: rad });
      if (notify) {
        this.toast(
          enabled
            ? `🌱 Photorealistic 3D Long Grass: ON (${Math.round(lengthM * 100)}cm • ${density.toLocaleString()} tufts)`
            : '🌱 Photorealistic 3D Long Grass: OFF'
        );
      }
    };
    chkLushGrass?.addEventListener('change', () => syncLushGrass(true));
    slGrassLen?.addEventListener('input', () => syncLushGrass(false));
    slGrassDens?.addEventListener('input', () => syncLushGrass(false));
    const prevTerrCbForGrass = this.terrainSystem.onTerrainChanged;
    this.terrainSystem.onTerrainChanged = () => {
      prevTerrCbForGrass?.();
      if (this.lushGrass?.config.enabled) syncLushGrass(false);
    };

    // 3. Per-Object Radial Scatter Pie Menu (Shift+X / Scatter button — automatically adapts to selected object!)
    const btnScatterTop = document.getElementById('btnToolScatter');
    const btnScatterSide = document.getElementById('btnToggleScatterBrush');
    const scatterCounts = [4, 8, 15, 25];
    const scatterRadii = [6, 14, 24, 40];
    const scatterVars: Array<{ label: string; v: number }> = [
      { label: '0.85–1.15×', v: 0.15 },
      { label: '0.70–1.30×', v: 0.30 },
      { label: '0.55–1.45×', v: 0.45 },
    ];
    let scatterVarIdx = 1;
    let scatterPieEl: HTMLDivElement | null = null;

    const getActiveScatterTarget = (): { modelId: string; label: string; anchorPos: Vector3 | null } => {
      if (this.selectedFurniture) {
        return {
          modelId: this.selectedFurniture.modelId,
          label: this.selectedFurniture.name || this.selectedFurniture.modelId,
          anchorPos: this.selectedFurniture.root.position.clone(),
        };
      }
      const curId = this.scatterBrush.config.modelId || 'jacaranda_tree';
      const spec = this.matMgr.getVisibleModels().find((m) => m.id === curId);
      return { modelId: curId, label: spec?.name || curId, anchorPos: null };
    };

    const closeScatterPie = () => {
      if (scatterPieEl) {
        scatterPieEl.remove();
        scatterPieEl = null;
      }
    };

    const openScatterPie = () => {
      closeScatterPie();
      const target = getActiveScatterTarget();
      this.scatterBrush.config.modelId = target.modelId;
      this.scatterBrush.config.alignToSlope = this.surfacePlacer.alignToSlope;

      const overlay = document.createElement('div');
      overlay.id = 'scatterPieOverlay';
      overlay.style.cssText =
        'position:fixed;inset:0;z-index:9600;display:flex;align-items:center;justify-content:center;background:transparent;';
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeScatterPie();
      });

      const ring = document.createElement('div');
      ring.style.cssText = 'position:relative;width:360px;height:360px;pointer-events:none;';
      overlay.appendChild(ring);

      const hub = document.createElement('button');
      hub.type = 'button';
      hub.style.cssText =
        'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:128px;height:128px;border-radius:999px;background:rgba(15,23,42,0.95);border:2px solid #34d399;color:#e2e8f0;font-size:11px;font-weight:700;cursor:pointer;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 12px 32px rgba(0,0,0,0.55);';
      hub.innerHTML = `<span style="color:#6ee7b7;font-size:10px;letter-spacing:0.06em">🌿 SCATTER OBJECT</span><span style="font-size:11px;max-width:110px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${target.label}</span><span style="font-size:9px;color:#94a3b8">Click to Close</span>`;
      hub.addEventListener('click', closeScatterPie);
      ring.appendChild(hub);

      const slices: Array<{ icon: string; title: string; sub: string; active?: boolean; onClick: () => void }> = [
        {
          icon: '🎯',
          title: this.scatterBrush.active ? 'Brush: ON' : 'Paint Brush',
          sub: 'Click 3D ground',
          active: this.scatterBrush.active,
          onClick: () => {
            const next = !this.scatterBrush.active;
            this.scatterBrush.setActive(next);
            if (next) this.terrainSystem.activeTool = 'none';
            btnScatterTop?.classList.toggle('active', next);
            btnScatterSide?.classList.toggle('active', next);
            this.toast(
              next
                ? `🌿 Scatter Brush ON (${this.scatterBrush.config.count}× ${target.label}) — click ground to scatter!`
                : '🌿 Scatter Brush OFF'
            );
            closeScatterPie();
          },
        },
        {
          icon: '✨',
          title: 'Cluster Here',
          sub: target.anchorPos ? 'Around selected' : 'At scene center',
          onClick: () => {
            const pt = target.anchorPos || new Vector3(0, 0, 0);
            void this.scatterBrush.scatterAt(pt, this.activeDesign?.storeyHeightM || 3.1).then((res) => {
              this.toast(`✨ Scattered ${res.length}× ${target.label}`);
            });
            closeScatterPie();
          },
        },
        {
          icon: '🔢',
          title: `Count: ${this.scatterBrush.config.count}`,
          sub: 'Tap to cycle',
          onClick: () => {
            const idx = scatterCounts.indexOf(this.scatterBrush.config.count);
            const next = scatterCounts[(idx + 1) % scatterCounts.length];
            this.scatterBrush.config.count = next;
            this.scatterBrush.config.minSpacingM = Math.max(0.8, this.scatterBrush.config.radiusM / Math.max(2.5, Math.sqrt(next) * 1.6));
            openScatterPie();
          },
        },
        {
          icon: '📐',
          title: `Radius: ${this.scatterBrush.config.radiusM}m`,
          sub: 'Tap to cycle',
          onClick: () => {
            const idx = scatterRadii.indexOf(this.scatterBrush.config.radiusM);
            const next = scatterRadii[(idx + 1) % scatterRadii.length];
            this.scatterBrush.config.radiusM = next;
            this.scatterBrush.config.minSpacingM = Math.max(0.8, next / Math.max(2.5, Math.sqrt(this.scatterBrush.config.count) * 1.6));
            openScatterPie();
          },
        },
        {
          icon: '↕',
          title: `Scale: ${scatterVars[scatterVarIdx].label}`,
          sub: 'Random size mix',
          onClick: () => {
            scatterVarIdx = (scatterVarIdx + 1) % scatterVars.length;
            const v = scatterVars[scatterVarIdx].v;
            this.scatterBrush.config.minScale = +(1 - v).toFixed(2);
            this.scatterBrush.config.maxScale = +(1 + v).toFixed(2);
            openScatterPie();
          },
        },
        {
          icon: '⛰️',
          title: this.surfacePlacer.alignToSlope ? 'Slope: ALIGN' : 'Slope: UPRIGHT',
          sub: 'Terrain tilt',
          active: this.surfacePlacer.alignToSlope,
          onClick: () => {
            this.surfacePlacer.alignToSlope = !this.surfacePlacer.alignToSlope;
            this.scatterBrush.config.alignToSlope = this.surfacePlacer.alignToSlope;
            document.getElementById('btnToggleSlopeAlign')?.classList.toggle('active', this.surfacePlacer.alignToSlope);
            openScatterPie();
          },
        },
      ];

      const radPx = 132;
      slices.forEach((s, i) => {
        const ang = (i / slices.length) * Math.PI * 2 - Math.PI * 0.5;
        const x = 180 + Math.cos(ang) * radPx;
        const y = 180 + Math.sin(ang) * radPx;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:108px;padding:9px 8px;border-radius:12px;background:${
          s.active ? 'rgba(16,185,129,0.28)' : 'rgba(15,23,42,0.94)'
        };border:1.5px solid ${s.active ? '#34d399' : 'rgba(148,163,184,0.45)'};color:#f8fafc;cursor:pointer;pointer-events:auto;display:flex;flex-direction:column;align-items:center;gap:2px;box-shadow:0 8px 24px rgba(0,0,0,0.45);transition:transform 0.12s ease;`;
        btn.innerHTML = `<span style="font-size:15px">${s.icon}</span><span style="font-size:10.5px;font-weight:700">${s.title}</span><span style="font-size:9px;color:#94a3b8">${s.sub}</span>`;
        btn.addEventListener('mouseenter', () => { btn.style.transform = 'translate(-50%,-50%) scale(1.06)'; });
        btn.addEventListener('mouseleave', () => { btn.style.transform = 'translate(-50%,-50%) scale(1)'; });
        btn.addEventListener('click', s.onClick);
        ring.appendChild(btn);
      });

      document.body.appendChild(overlay);
      scatterPieEl = overlay;
    };

    btnScatterTop?.addEventListener('click', openScatterPie);
    btnScatterSide?.addEventListener('click', openScatterPie);

    // 3B. Super Duper Birds System (Articulated Skinned glTF Flocking & Wing Animation Controls!)
    const selBirds = document.getElementById('selAmbientBirds') as HTMLSelectElement | null;
    selBirds?.addEventListener('change', () => {
      const preset = selBirds.value as BirdBehaviorPreset;
      this.ambientBirds?.setPreset(preset);
      this.toast(`🕊️ Super Duper Birds → ${selBirds.options[selBirds.selectedIndex]?.text || preset}`);
    });
    const selBirdAnim = document.getElementById('selBirdAnimPreset') as HTMLSelectElement | null;
    selBirdAnim?.addEventListener('change', () => {
      const ap = selBirdAnim.value as BirdAnimationPreset;
      this.ambientBirds?.setAnimationPreset(ap);
      this.toast(`🕊️ Wing Animation → ${selBirdAnim.options[selBirdAnim.selectedIndex]?.text || ap}`);
    });
    const slBirdCount = document.getElementById('slBirdCount') as HTMLInputElement | null;
    const valBirdCount = document.getElementById('valBirdCount');
    const syncBirdSizeButtons = (n: number) => {
      document.querySelectorAll<HTMLButtonElement>('.bird-size-preset').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.birds) === n);
      });
      if (slBirdCount) slBirdCount.value = String(n);
      if (valBirdCount) valBirdCount.textContent = `${n} birds`;
    };
    document.querySelectorAll<HTMLButtonElement>('.bird-size-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = Number(btn.dataset.birds || 15);
        this.ambientBirds?.setBirdCount(n);
        syncBirdSizeButtons(n);
      });
    });
    slBirdCount?.addEventListener('input', () => {
      const n = Number(slBirdCount.value);
      this.ambientBirds?.setBirdCount(n);
      syncBirdSizeButtons(n);
    });
    const bindBirdRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      const out = document.getElementById(valId);
      el?.addEventListener('input', () => {
        const v = Number(el.value);
        if (out) out.textContent = fmt(v);
        apply(v);
      });
    };
    bindBirdRange('slBirdAlt', 'valBirdAlt', (v) => `${Math.round(v)} m`, (v) => { this.ambientBirds.params.altitudeM = v; });
    bindBirdRange('slBirdSpeed', 'valBirdSpeed', (v) => `${v.toFixed(2)}×`, (v) => {
      this.ambientBirds.params.flightSpeed = v;
      this.ambientBirds.syncAnimationSpeeds();
    });
    bindBirdRange('slBirdSpread', 'valBirdSpread', (v) => `${Math.round(v)} m`, (v) => { this.ambientBirds.params.flockSpreadM = v; });
    bindBirdRange('slBirdScale', 'valBirdScale', (v) => `${v.toFixed(2)}×`, (v) => { this.ambientBirds.setBirdScale(v); });
    bindBirdRange('slBirdWingRate', 'valBirdWingRate', (v) => `${v.toFixed(2)}×`, (v) => {
      this.ambientBirds.params.wingSpeedMult = v;
      this.ambientBirds.syncAnimationSpeeds();
    });

    // 3C. Super Duper Procedural + PBR Materials (Mown Grass, Pro Concrete, Pro Glass, etc.) + Draggable Zero-Blur Pie Menu!
    const applySuperDuperToSelected = (kind: SuperDuperMaterialKind) => {
      const targets: AbstractMesh[] = [];
      const addTarget = (n: Node | null) => {
        if (!n) return;
        if (n instanceof AbstractMesh && !n.isDisposed() && n.getTotalVertices() > 0) {
          if (!targets.includes(n)) targets.push(n);
        } else if (n instanceof TransformNode) {
          for (const cm of n.getChildMeshes(false)) {
            if (!cm.isDisposed() && cm.getTotalVertices() > 0 && !targets.includes(cm)) targets.push(cm);
          }
        }
      };
      if (this.multiSelectedNodes.length > 0) {
        for (const n of this.multiSelectedNodes) addTarget(n);
      } else if (this.selectedFurniture) {
        for (const m of this.selectedFurniture.meshes) addTarget(m);
      } else {
        addTarget(this.selectedNode);
      }
      if (targets.length === 0) {
        this.toast('Select any 3D surface or object first, then apply a Super Duper Material!');
        return;
      }
      const undoEntries = targets.map((m) => ({
        mesh: m,
        prevMat: m.material,
        prevSdInst: this.superDuperMats.getMeshInstance(m),
        prevMatOverride: this.meshMaterialOverrides[m.name],
        nextMat: null as Material | null,
        nextSdInst: null as ReturnType<SuperDuperMaterialSystem['getMeshInstance']>,
      }));
      for (let i = 0; i < undoEntries.length; i++) {
        const entry = undoEntries[i];
        const m = entry.mesh;
        delete this.meshMaterialOverrides[m.name];
        // Open the draggable pie menu once on the primary mesh, while replacing material cleanly on ALL selected meshes!
        this.superDuperMats.applyToMesh(m, kind, i === 0);
        if (m instanceof Mesh) this.bakingEngine.applyLightmapToSingleMesh(m);
        entry.nextMat = m.material;
        entry.nextSdInst = this.superDuperMats.getMeshInstance(m);
        if (m.metadata?.groundZone === 'outer_collar' && m.material instanceof PBRMaterial) {
          this.terrainSystem.applyMaterialToOuterCollar(m.material);
        }
      }
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: `Super Duper ${kind.replace('_', ' ')}`,
        undo: () => {
          for (const entry of undoEntries) {
            if (entry.prevSdInst) {
              this.superDuperMats.restoreMeshInstance(entry.mesh, entry.prevSdInst);
            } else {
              this.superDuperMats.unregisterMesh(entry.mesh);
              entry.mesh.material = entry.prevMat;
            }
            if (entry.prevMatOverride) this.meshMaterialOverrides[entry.mesh.name] = entry.prevMatOverride;
            else delete this.meshMaterialOverrides[entry.mesh.name];
            if (entry.mesh.metadata?.groundZone === 'outer_collar' && entry.mesh.material instanceof PBRMaterial) {
              this.terrainSystem.applyMaterialToOuterCollar(entry.mesh.material);
            }
          }
          this.superDuperMats.closePie();
          this.syncSelectedInspectors();
        },
        redo: () => {
          for (const entry of undoEntries) {
            delete this.meshMaterialOverrides[entry.mesh.name];
            if (entry.nextSdInst) {
              this.superDuperMats.restoreMeshInstance(entry.mesh, entry.nextSdInst);
            } else {
              entry.mesh.material = entry.nextMat;
            }
            if (entry.mesh.metadata?.groundZone === 'outer_collar' && entry.mesh.material instanceof PBRMaterial) {
              this.terrainSystem.applyMaterialToOuterCollar(entry.mesh.material);
            }
          }
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast(`✨ Applied Super Duper ${kind.replace('_', ' ').toUpperCase()} to ${targets.length > 1 ? `${targets.length} meshes` : targets[0].name} — edit in Inspector or drag the Pie Menu!`);
    };
    document.getElementById('btnSdGrass')?.addEventListener('click', () => applySuperDuperToSelected('mown_grass'));
    document.getElementById('btnSdConcrete')?.addEventListener('click', () => applySuperDuperToSelected('arch_concrete'));
    document.getElementById('btnSdConcrete2')?.addEventListener('click', () => applySuperDuperToSelected('arch_concrete_2'));
    document.getElementById('btnSdWood')?.addEventListener('click', () => applySuperDuperToSelected('pro_wood'));
    document.getElementById('btnSdGlass')?.addEventListener('click', () => applySuperDuperToSelected('pro_glass'));
    document.getElementById('btnSdMetal')?.addEventListener('click', () => applySuperDuperToSelected('pro_metal'));
    document.getElementById('btnSdWater')?.addEventListener('click', () => applySuperDuperToSelected('pro_water'));
    document.getElementById('btnSdSoil')?.addEventListener('click', () => applySuperDuperToSelected('pro_soil'));
    document.getElementById('btnSdSleeper')?.addEventListener('click', () => applySuperDuperToSelected('pro_sleeper'));
    document.getElementById('btnSdFloorTiles')?.addEventListener('click', () => applySuperDuperToSelected('pro_floor_tiles'));
    document.getElementById('btnSdStreet')?.addEventListener('click', () => applySuperDuperToSelected('pro_street'));
    document.getElementById('btnSdPlastic')?.addEventListener('click', () => applySuperDuperToSelected('pro_plastic'));
    document.getElementById('btnSdLacquer')?.addEventListener('click', () => applySuperDuperToSelected('pro_lacquer'));

    // 3F. Super Duper Flower Bed Producer — Starts cleanly in Draw Spline Mode (ZERO bed created by default until user draws or picks a shape!)
    document.getElementById('btnFlowerBedProducer')?.addEventListener('click', () => {
      if (this.realGrassPainter?.active) this.realGrassPainter.setActive(false);
      const tgt = this.orbitCam.target;
      const sx = Math.abs(tgt.x) < 40 ? tgt.x : 0;
      const sz = Math.abs(tgt.z) < 40 ? tgt.z + 6.5 : 10.5;
      this.superDuperFlowerBeds.startDrawMode({ x: sx, z: sz });
    });

    // 3G. Super Duper Real 3D Grass Painter (4-LOD Draco PlantFactory + Half-Sphere Contour Brush + Dedicated Pie Menu!)
    document.getElementById('btnRealGrassPainter')?.addEventListener('click', () => {
      const next = !this.realGrassPainter.active;
      if (next) {
        this.superDuperFlowerBeds?.stopDrawMode();
        this.clearSelection();
      }
      this.realGrassPainter.setActive(next);
    });

    // 3E. Super Duper Smart Edge — Triple-AAA Round Bevel Edge Shader (WebGPU + WebGL2) with Draggable Pie Menu & Inspector!
    const triggerSmartEdgeOnSelected = () => {
      const targets: AbstractMesh[] = [];
      const addNodeMeshes = (node: AbstractMesh | TransformNode | null) => {
        if (!node) return;
        if (node instanceof AbstractMesh && node.getTotalVertices() >= 3) {
          targets.push(node);
        } else if (node instanceof TransformNode) {
          for (const cm of node.getChildMeshes(false)) {
            if (cm.getTotalVertices() >= 3) targets.push(cm);
          }
        }
      };
      if (this.multiSelectedNodes.length > 0) {
        for (const n of this.multiSelectedNodes) addNodeMeshes(n);
      } else if (this.selectedFurniture) {
        for (const m of this.selectedFurniture.meshes) addNodeMeshes(m);
      } else if (this.selectedNode instanceof AbstractMesh || this.selectedNode instanceof TransformNode) {
        addNodeMeshes(this.selectedNode);
      }
      if (targets.length === 0) {
        this.toast('Select any hard-edged 3D surface or object first, then click ✨ Smart Edge!');
        return;
      }
      for (let i = 0; i < targets.length; i++) {
        this.superDuperSmartEdge.applyToMesh(targets[i], undefined, i === 0);
      }
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: `Super Duper Smart Edge (${targets.length})`,
        undo: () => {
          for (const m of targets) this.superDuperSmartEdge.removeFromMesh(m);
          this.syncSelectedInspectors();
        },
        redo: () => {
          for (const m of targets) this.superDuperSmartEdge.applyToMesh(m, { enabled: true }, false);
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast(`✨ Applied Super Duper Smart Edge Bevel to ${targets.length} mesh${targets.length > 1 ? 'es' : ''} — fine-tune in Pie Menu or Inspector!`);
    };
    document.getElementById('btnSmartEdge')?.addEventListener('click', triggerSmartEdgeOnSelected);
    document.getElementById('btnInspSmartEdge')?.addEventListener('click', triggerSmartEdgeOnSelected);
    document.getElementById('btnSyncAllGroundPlanes')?.addEventListener('click', () => {
      if (this.selectedNode instanceof AbstractMesh) {
        this.syncMaterialAcrossAll3GroundPlanes(this.selectedNode);
      }
    });

    // Helper: gather currently selected mesh(es) (supports both single component & Outliner Material Group multi-selection!)
    const getSelectedTargetMeshes = (): AbstractMesh[] => {
      const out: AbstractMesh[] = [];
      for (const n of this.multiSelectedNodes) {
        if (n instanceof AbstractMesh && !n.isDisposed()) out.push(n);
      }
      if (out.length === 0 && this.selectedNode instanceof AbstractMesh && !this.selectedNode.isDisposed()) {
        out.push(this.selectedNode);
      }
      return out;
    };

    // ☀️ Light Portal Toggle (Visible component that lets sunlight & shadows pass straight through!)
    document.getElementById('btnInspLightPortal')?.addEventListener('click', () => {
      const targets = getSelectedTargetMeshes();
      if (targets.length === 0) return;
      const nextOn = !this.lightPortalMeshNames.has(targets[0].name);
      for (const m of targets) {
        this.setMeshLightPortal(m, nextOn);
      }
      this.syncSelectedInspectors();
      this.renderOutlinerTree();
      this.toast(
        nextOn
          ? `☀️ Light Portal ON for ${targets.length} component${targets.length > 1 ? 's' : ''} — visible, letting sunlight & shadows pass through!`
          : `☀️ Light Portal OFF for ${targets.length} component${targets.length > 1 ? 's' : ''} — now casting solid shadows.`
      );
    });

    // 💡 Emissive Light & ✨ Fake Glow (0 Cost) Material Controls
    const applyEmissiveFromUi = (overrideHex?: string, overrideFakeOnly?: boolean) => {
      const targets = getSelectedTargetMeshes();
      if (targets.length === 0) return;
      const colIn = document.getElementById('inpEmissiveColor') as HTMLInputElement | null;
      const intSl = document.getElementById('slEmissiveIntensity') as HTMLInputElement | null;
      const rngSl = document.getElementById('slEmissiveRange') as HTMLInputElement | null;
      const hex = overrideHex || colIn?.value || '#fff3e0';
      if (colIn && overrideHex) colIn.value = overrideHex;
      const intensity = Number(intSl?.value ?? 4.0);
      const range = Number(rngSl?.value ?? 10.0);
      const existingFake = this.emissiveLightEntries.get(targets[0].name)?.fakeOnly ?? false;
      const fakeOnly = overrideFakeOnly !== undefined ? overrideFakeOnly : existingFake;
      for (const m of targets) {
        this.applyEmissiveLightToMesh(m, hex, intensity, range, fakeOnly);
      }
      const badge = document.getElementById('lblEmissiveModeBadge');
      if (badge) badge.textContent = fakeOnly ? '✨ FAKE GLOW (0 LIGHTING COST)' : '💡 EMISSIVE LIGHT SOURCE';
      this.syncSelectedInspectors();
    };
    document.getElementById('btnInspEmissiveLight')?.addEventListener('click', () => {
      const targets = getSelectedTargetMeshes();
      if (targets.length === 0) return;
      applyEmissiveFromUi(undefined, false);
      this.toast(`💡 Turned ${targets.length} component${targets.length > 1 ? 's' : ''} into a glowing Emissive Light source!`);
    });
    document.getElementById('btnInspFakeGlow')?.addEventListener('click', () => {
      const targets = getSelectedTargetMeshes();
      if (targets.length === 0) return;
      applyEmissiveFromUi(undefined, true);
      this.toast(`✨ Applied zero-cost AAA Fake Glow to ${targets.length} component${targets.length > 1 ? 's' : ''} (0 FPS cost)!`);
    });
    document.getElementById('btnRemoveEmissiveLight')?.addEventListener('click', () => {
      const targets = getSelectedTargetMeshes();
      for (const m of targets) {
        this.removeEmissiveLightFromMesh(m);
      }
      this.syncSelectedInspectors();
      this.toast('💡 Emissive Light turned OFF for selected component(s)');
    });
    document.querySelectorAll<HTMLElement>('.em-kelvin-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hex = btn.getAttribute('data-em-hex');
        if (hex) applyEmissiveFromUi(hex);
      });
    });
    document.getElementById('inpEmissiveColor')?.addEventListener('input', () => applyEmissiveFromUi());
    document.getElementById('slEmissiveIntensity')?.addEventListener('input', () => applyEmissiveFromUi());
    document.getElementById('slEmissiveRange')?.addEventListener('input', () => applyEmissiveFromUi());

    // 🏪 Shop Fitter Studio Lighting Mood Presets (6 specialized interior presets!)
    const bindShopMood = (id: string, mood: 'daylight' | 'boutique' | 'commercial' | 'showcase' | 'gallery' | 'luxury', label: string) => {
      document.getElementById(id)?.addEventListener('click', () => {
        this.installShopStudioLighting(mood);
        this.toast(`🏪 Shop Studio Lighting: ${label}`);
      });
    };
    bindShopMood('btnShopMoodDaylight', 'daylight', '☀️ Daylight Storefront (Raking Sun + Crisp Shadows)');
    bindShopMood('btnShopMoodBoutique', 'boutique', '✨ Evening Boutique (Warm 3200K Spotlight Pools)');
    bindShopMood('btnShopMoodCommercial', 'commercial', '🎬 Commercial High-CRI (Bright 4500K Retail)');
    bindShopMood('btnShopMoodShowcase', 'showcase', '🌙 After-Hours Showcase (Blue-Hour + Display Glow)');
    bindShopMood('btnShopMoodGallery', 'gallery', '🏛️ Gallery Museum (3800K Focused Architectural Spots)');
    bindShopMood('btnShopMoodLuxury', 'luxury', '💎 Luxury Showroom (5200K Specular Sheen + Deep Shadows)');

    // Tailor-made Shop Fitter Post-Processing sliders
    document.getElementById('slShopExposure')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopExposure');
      if (lbl) lbl.textContent = v.toFixed(2);
      if (this.sunRig.pipeline) this.sunRig.pipeline.imageProcessing.exposure = v;
    });
    document.getElementById('slShopContrast')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopContrast');
      if (lbl) lbl.textContent = v.toFixed(2);
      if (this.sunRig.pipeline) this.sunRig.pipeline.imageProcessing.contrast = v;
    });
    document.getElementById('slShopBloom')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopBloom');
      if (lbl) lbl.textContent = v.toFixed(2);
      if (this.sunRig.pipeline) {
        this.sunRig.pipeline.bloomEnabled = v > 0.005;
        this.sunRig.pipeline.bloomWeight = v;
      }
    });
    document.getElementById('slShopVignette')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopVignette');
      if (lbl) lbl.textContent = v.toFixed(1);
      if (this.sunRig.pipeline) {
        this.sunRig.pipeline.imageProcessing.vignetteEnabled = v > 0.05;
        this.sunRig.pipeline.imageProcessing.vignetteWeight = v;
      }
    });

    // Specialized Interior Camera Studio (Lenses & Framing Views for Shop Fitter)
    document.querySelectorAll<HTMLButtonElement>('.shop-lens-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mm = Number(btn.dataset.shoplens || 23);
        const fovRad = 2 * Math.atan(12 / Math.max(12, mm));
        this.orbitCam.fov = fovRad;
        this.walkCam.fov = fovRad;
        document.querySelectorAll('.shop-lens-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.toast(`📷 Interior Lens → ${mm}mm`);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.shop-cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const view = btn.dataset.shopcam || 'hero';
        this.switchToOrbit();
        if (view === 'hero') {
          this.orbitCam.setTarget(new Vector3(0, 1.45, 0));
          this.orbitCam.alpha = -Math.PI * 0.42;
          this.orbitCam.beta = Math.PI * 0.46;
          this.orbitCam.radius = 8.2;
        } else if (view === 'aisle') {
          this.orbitCam.setTarget(new Vector3(0, 1.4, -1.2));
          this.orbitCam.alpha = -Math.PI * 0.5;
          this.orbitCam.beta = Math.PI * 0.48;
          this.orbitCam.radius = 5.4;
        } else if (view === 'counter') {
          this.orbitCam.setTarget(new Vector3(1.8, 1.1, 0.6));
          this.orbitCam.alpha = -Math.PI * 0.28;
          this.orbitCam.beta = Math.PI * 0.44;
          this.orbitCam.radius = 3.8;
        } else if (view === 'plan') {
          this.orbitCam.setTarget(new Vector3(0, 0.5, 0));
          this.orbitCam.alpha = -Math.PI * 0.5;
          this.orbitCam.beta = 0.12;
          this.orbitCam.radius = 16.5;
        }
        this.toast(`📷 Interior View → ${btn.textContent?.trim()}`);
      });
    });

    // Live Interior Ambient / Fill & Shadow Key Sliders (dial ambient down to 0.00 for dramatic shadow contrast!)
    document.getElementById('slShopAmbientFill')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopAmbientFill');
      if (lbl) lbl.textContent = v.toFixed(2);
      this.sunRig.hemiLight.intensity = v * 0.65;
      this.scene.environmentIntensity = Math.max(0.08, v * 1.15);
      for (const l of this.shopStudioLights) {
        if (l instanceof HemisphericLight) l.intensity = v * 0.35;
      }
    });
    document.getElementById('slShopInteriorKey')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      const lbl = document.getElementById('valShopInteriorKey');
      if (lbl) lbl.textContent = v.toFixed(2);
      for (const rig of this.sunRig.interiorShadowRigs) {
        rig.light.intensity = v;
      }
    });

    // Drag-and-Drop any Super Duper Material Preset (including Pro Metal & AAA Water!) directly onto ANY 3D surface/object!
    document.querySelectorAll<HTMLElement>('[data-sd-kind]').forEach((btn) => {
      btn.addEventListener('dragstart', (ev) => {
        const k = btn.getAttribute('data-sd-kind');
        if (k && ev.dataTransfer) {
          ev.dataTransfer.setData('text/super-duper-kind', k);
          ev.dataTransfer.effectAllowed = 'copy';
        }
      });
    });
    this.canvas.addEventListener('dragover', (ev) => {
      if (ev.dataTransfer?.types.includes('text/super-duper-kind')) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
      }
    });
    this.canvas.addEventListener('drop', (ev) => {
      const kind = ev.dataTransfer?.getData('text/super-duper-kind') as SuperDuperMaterialKind | undefined;
      if (!kind) return;
      ev.preventDefault();
      const rect = this.canvas.getBoundingClientRect();
      const pick = this.scene.pick(
        ev.clientX - rect.left,
        ev.clientY - rect.top,
        (m) => m.isVisible && m.isEnabled() && m.isPickable && !m.metadata?.isPreview
      );
      const targetMesh = pick?.hit && pick.pickedMesh ? pick.pickedMesh : null;
      if (!targetMesh) {
        this.toast('Drop onto any 3D surface or object to apply the Super Duper Material!');
        return;
      }
      const prevMat = targetMesh.material;
      const prevSdInst = this.superDuperMats.getMeshInstance(targetMesh);
      const prevMatOverride = this.meshMaterialOverrides[targetMesh.name];
      delete this.meshMaterialOverrides[targetMesh.name];
      this.superDuperMats.applyToMesh(targetMesh, kind, true);
      if (targetMesh instanceof Mesh) this.bakingEngine.applyLightmapToSingleMesh(targetMesh);
      const nextMat = targetMesh.material;
      const nextSdInst = this.superDuperMats.getMeshInstance(targetMesh);
      if (targetMesh.metadata?.groundZone === 'outer_collar' && nextMat instanceof PBRMaterial) {
        this.terrainSystem.applyMaterialToOuterCollar(nextMat);
      }
      this.selectedNode = targetMesh;
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: `Drop Super Duper ${kind.replace('_', ' ')}`,
        undo: () => {
          if (prevSdInst) {
            this.superDuperMats.restoreMeshInstance(targetMesh, prevSdInst);
          } else {
            this.superDuperMats.unregisterMesh(targetMesh);
            targetMesh.material = prevMat;
          }
          if (prevMatOverride) this.meshMaterialOverrides[targetMesh.name] = prevMatOverride;
          else delete this.meshMaterialOverrides[targetMesh.name];
          if (targetMesh.metadata?.groundZone === 'outer_collar' && targetMesh.material instanceof PBRMaterial) {
            this.terrainSystem.applyMaterialToOuterCollar(targetMesh.material);
          }
          this.superDuperMats.closePie();
          this.syncSelectedInspectors();
        },
        redo: () => {
          delete this.meshMaterialOverrides[targetMesh.name];
          if (nextSdInst) {
            this.superDuperMats.restoreMeshInstance(targetMesh, nextSdInst);
          } else {
            targetMesh.material = nextMat;
          }
          if (targetMesh.metadata?.groundZone === 'outer_collar' && targetMesh.material instanceof PBRMaterial) {
            this.terrainSystem.applyMaterialToOuterCollar(targetMesh.material);
          }
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast(`✨ Dropped Super Duper ${kind.replace('_', ' ').toUpperCase()} onto ${targetMesh.name}!`);
    });

    // 3D. Super Duper Parametric Swimming Pool — Interactive Click-and-Drag Square Placement with Architectural Edge & Grid Snapping!
    const btnPoolTop = document.getElementById('btnPlaceSuperDuperPool');
    let poolDragStart: Vector3 | null = null;
    let poolDragPreview: Mesh | null = null;
    let poolDragMat: StandardMaterial | null = null;
    let poolSnapGuideX: Mesh | null = null;
    let poolSnapGuideZ: Mesh | null = null;
    let poolSnapGuideMat: StandardMaterial | null = null;
    let poolSnapHud: HTMLDivElement | null = null;
    let cachedArchEdgesX: number[] = [];
    let cachedArchEdgesZ: number[] = [];

    const collectArchitecturalSnapEdges = () => {
      const xs: number[] = [];
      const zs: number[] = [];
      for (const m of this.scene.meshes) {
        if (!m || m.isDisposed() || !m.isVisible || m.getTotalVertices() === 0) continue;
        const n = m.name.toLowerCase();
        if (
          n.includes('lawn') || n.includes('terrain') || n.includes('horizon') || n.includes('cloud') ||
          n.includes('sky') || n.includes('gizmo') || n.includes('sd_pool') || n.includes('sdpooldrag') ||
          n.includes('poolcut') || n.includes('snapguide') || n.includes('bird') || n.includes('grass')
        ) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        const w = bb.maximumWorld.x - bb.minimumWorld.x;
        const d = bb.maximumWorld.z - bb.minimumWorld.z;
        // Include architectural slabs, patios, decks, walls & building footprints (between 1m and 80m)
        if ((w >= 1.0 && w <= 80) || (d >= 1.0 && d <= 80)) {
          xs.push(bb.minimumWorld.x, bb.maximumWorld.x);
          zs.push(bb.minimumWorld.z, bb.maximumWorld.z);
        }
      }
      cachedArchEdgesX = xs;
      cachedArchEdgesZ = zs;
    };

    const snapPoolPoint = (raw: Vector3, freeform: boolean): { pt: Vector3; snapX: number | null; snapZ: number | null; label: string } => {
      if (freeform || !this.snapEnabled || this.snapMode === 'none') {
        return { pt: raw.clone(), snapX: null, snapZ: null, label: 'SNAP: OFF (Freeform)' };
      }
      const useVerts = this.snapMode === 'vertices' || this.snapMode === 'both';
      const useGrid = this.snapMode === 'grid' || this.snapMode === 'both';
      const EDGE_RADIUS = 0.55;
      const GRID_STEP = this.snapGridM || 0.25;
      let x = raw.x;
      let z = raw.z;
      let snapX: number | null = null;
      let snapZ: number | null = null;

      if (useVerts) {
        const nearV = this.findNearestSceneVertex(raw, new Set(), 0.55);
        if (nearV) {
          return { pt: new Vector3(nearV.x, raw.y, nearV.z), snapX: nearV.x, snapZ: nearV.z, label: '🧲 SNAPPED TO VERTEX' };
        }
        let bestDx = EDGE_RADIUS;
        for (const ex of cachedArchEdgesX) {
          const dx = Math.abs(raw.x - ex);
          if (dx < bestDx) { bestDx = dx; snapX = ex; }
        }
        let bestDz = EDGE_RADIUS;
        for (const ez of cachedArchEdgesZ) {
          const dz = Math.abs(raw.z - ez);
          if (dz < bestDz) { bestDz = dz; snapZ = ez; }
        }
      }

      if (snapX !== null) x = snapX;
      else if (useGrid) x = Math.round(raw.x / GRID_STEP) * GRID_STEP;

      if (snapZ !== null) z = snapZ;
      else if (useGrid) z = Math.round(raw.z / GRID_STEP) * GRID_STEP;

      const label =
        snapX !== null && snapZ !== null
          ? '🧲 SNAPPED TO CORNER EDGE'
          : snapX !== null || snapZ !== null
          ? '🧲 SNAPPED TO ARCH EDGE'
          : useGrid
          ? `⊞ ${GRID_STEP.toFixed(2)}m GRID SNAP`
          : '🧲 VERTEX SNAP READY';
      return { pt: new Vector3(x, raw.y, z), snapX, snapZ, label };
    };

    const ensurePoolSnapVisuals = () => {
      if (!poolSnapGuideMat) {
        poolSnapGuideMat = new StandardMaterial('PoolSnapGuideMat', this.scene);
        poolSnapGuideMat.diffuseColor = Color3.FromHexString('#38bdf8');
        poolSnapGuideMat.emissiveColor = Color3.FromHexString('#22d3ee');
        poolSnapGuideMat.disableLighting = true;
        poolSnapGuideMat.alpha = 0.88;
      }
      if (!poolSnapGuideX) {
        poolSnapGuideX = MeshBuilder.CreateBox('PoolSnapGuideX', { width: 0.06, height: 0.04, depth: 34 }, this.scene);
        poolSnapGuideX.material = poolSnapGuideMat;
        poolSnapGuideX.isPickable = false;
        poolSnapGuideX.isVisible = false;
      }
      if (!poolSnapGuideZ) {
        poolSnapGuideZ = MeshBuilder.CreateBox('PoolSnapGuideZ', { width: 34, height: 0.04, depth: 0.06 }, this.scene);
        poolSnapGuideZ.material = poolSnapGuideMat;
        poolSnapGuideZ.isPickable = false;
        poolSnapGuideZ.isVisible = false;
      }
      if (!poolSnapHud) {
        poolSnapHud = document.createElement('div');
        poolSnapHud.style.cssText =
          'position:fixed;pointer-events:none;z-index:9700;padding:5px 10px;border-radius:8px;background:rgba(15,23,42,0.92);border:1px solid #22d3ee;color:#f8fafc;font-size:11px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,0.45);display:none;white-space:nowrap;';
        document.body.appendChild(poolSnapHud);
      }
    };

    const raycastGroundPlane = (): Vector3 | null => {
      const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY, (m) => {
        if (!m || !m.isVisible || !m.isPickable) return false;
        return m === this.terrainSystem?.terrainMesh || m.name.toLowerCase().includes('lawn') || m.name.toLowerCase().includes('floor') || m.name.toLowerCase().includes('ground');
      });
      if (pick?.hit && pick.pickedPoint) return pick.pickedPoint.clone();
      const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, Matrix.Identity(), this.scene.activeCamera);
      if (Math.abs(ray.direction.y) < 1e-4) return null;
      const t = (-0.18 - ray.origin.y) / ray.direction.y;
      if (t <= 0 || t > 600) return null;
      return ray.origin.add(ray.direction.scale(t));
    };

    const clearPoolDragPreview = () => {
      if (poolDragPreview) { poolDragPreview.dispose(); poolDragPreview = null; }
      if (poolDragMat) { poolDragMat.dispose(); poolDragMat = null; }
      if (poolSnapGuideX) { poolSnapGuideX.dispose(); poolSnapGuideX = null; }
      if (poolSnapGuideZ) { poolSnapGuideZ.dispose(); poolSnapGuideZ = null; }
      if (poolSnapGuideMat) { poolSnapGuideMat.dispose(); poolSnapGuideMat = null; }
      if (poolSnapHud) { poolSnapHud.remove(); poolSnapHud = null; }
      poolDragStart = null;
    };

    this.superDuperPools.onParamsChanged = (pool) => {
      if (this.superDuperPools.getPoolByMesh(this.selectedNode as AbstractMesh | TransformNode | null)?.id === pool.id) {
        const nameEl = document.getElementById('inspObjName');
        if (nameEl) nameEl.textContent = `Super Duper Pool (${pool.params.widthM.toFixed(1)}m × ${pool.params.lengthM.toFixed(1)}m)`;
      }
    };
    this.superDuperPools.onDeletePool = (pool) => {
      this.superDuperPools.deletePool(pool);
      this.clearSelection();
      this.toast('🗑️ Deleted Super Duper Pool');
    };

    btnPoolTop?.addEventListener('click', () => {
      this.poolPlaceMode = !this.poolPlaceMode;
      btnPoolTop.classList.toggle('active', this.poolPlaceMode);
      if (this.poolPlaceMode) {
        this.scatterBrush.setActive(false);
        this.terrainSystem.activeTool = 'none';
        collectArchitecturalSnapEdges();
        ensurePoolSnapVisuals();
        this.toast('🏊 Pool Drag Mode ON — Magnetic Edge & 0.25m Grid Snapping active! (Hold Alt for freeform)');
      } else {
        clearPoolDragPreview();
        this.toast('🏊 Pool Drag Mode OFF');
      }
    });

    this.canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || this.charController.active) return;
      if (this.poolPlaceMode) {
        const raw = raycastGroundPlane();
        if (!raw) return;
        const snapped = snapPoolPoint(raw, ev.altKey);
        const pt = snapped.pt;
        this.orbitCam.detachControl();
        poolDragStart = pt;
        poolDragMat = new StandardMaterial('SDPoolDragPreviewMat', this.scene);
        poolDragMat.diffuseColor = Color3.FromHexString('#06b6d4');
        poolDragMat.emissiveColor = Color3.FromHexString('#22d3ee');
        poolDragMat.alpha = 0.42;
        poolDragMat.disableLighting = true;
        poolDragPreview = MeshBuilder.CreateBox('SDPoolDragPreview', { width: 1, height: 0.08, depth: 1 }, this.scene);
        poolDragPreview.material = poolDragMat;
        poolDragPreview.position.set(pt.x, pt.y + 0.05, pt.z);
        poolDragPreview.isPickable = false;
        return;
      }
      const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
      const hitPool = pick?.pickedMesh ? this.superDuperPools.getPoolByMesh(pick.pickedMesh) : null;
      if (hitPool) {
        this.selectedNode = hitPool.root;
        this.syncSelectedInspectors();
        if (ev.detail >= 2) {
          this.superDuperPools.openDraggablePie(hitPool);
        }
      }
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (!this.poolPlaceMode) return;
      const raw = raycastGroundPlane();
      if (!raw) return;
      ensurePoolSnapVisuals();
      const snapped = snapPoolPoint(raw, ev.altKey);
      const cur = snapped.pt;

      if (poolSnapGuideX) {
        poolSnapGuideX.isVisible = snapped.snapX !== null;
        if (snapped.snapX !== null) poolSnapGuideX.position.set(snapped.snapX, cur.y + 0.07, cur.z);
      }
      if (poolSnapGuideZ) {
        poolSnapGuideZ.isVisible = snapped.snapZ !== null;
        if (snapped.snapZ !== null) poolSnapGuideZ.position.set(cur.x, cur.y + 0.07, snapped.snapZ);
      }

      if (poolDragStart && poolDragPreview) {
        const cx = (poolDragStart.x + cur.x) * 0.5;
        const cz = (poolDragStart.z + cur.z) * 0.5;
        const w = Math.max(1.5, Math.abs(cur.x - poolDragStart.x));
        const l = Math.max(1.5, Math.abs(cur.z - poolDragStart.z));
        poolDragPreview.position.set(cx, poolDragStart.y + 0.05, cz);
        poolDragPreview.scaling.set(w, 1, l);
        if (poolSnapHud) {
          poolSnapHud.style.display = 'block';
          poolSnapHud.style.left = `${ev.clientX + 16}px`;
          poolSnapHud.style.top = `${ev.clientY - 12}px`;
          poolSnapHud.innerHTML = `<span style="color:#67e8f9">${w.toFixed(2)}m × ${l.toFixed(2)}m</span> <span style="color:#94a3b8;font-size:10px">• ${snapped.label}</span>`;
        }
      } else if (poolSnapHud) {
        poolSnapHud.style.display = 'block';
        poolSnapHud.style.left = `${ev.clientX + 16}px`;
        poolSnapHud.style.top = `${ev.clientY - 12}px`;
        poolSnapHud.innerHTML = `<span style="color:#67e8f9">Click & Drag Pool</span> <span style="color:#94a3b8;font-size:10px">• ${snapped.label}</span>`;
      }
    });

    window.addEventListener('pointerup', (ev) => {
      if (!this.poolPlaceMode || !poolDragStart) return;
      const rawEnd = raycastGroundPlane() || poolDragStart.clone().add(new Vector3(5.5, 0, 10));
      const end = snapPoolPoint(rawEnd, ev.altKey).pt;
      const cx = (poolDragStart.x + end.x) * 0.5;
      const cz = (poolDragStart.z + end.z) * 0.5;
      const rawW = Math.abs(end.x - poolDragStart.x);
      const rawL = Math.abs(end.z - poolDragStart.z);
      const w = Math.max(3.0, Math.min(20, Math.round((rawW || 5.5) * 4) / 4));
      const l = Math.max(3.5, Math.min(26, Math.round((rawL || 10.5) * 4) / 4));
      const gy = this.terrainSystem?.isActive ? (this.terrainSystem.getHeightAt(cx, cz) ?? poolDragStart.y) : poolDragStart.y;
      clearPoolDragPreview();
      this.poolPlaceMode = false;
      btnPoolTop?.classList.remove('active');
      if (!this.charController.active) this.orbitCam.attachControl(false, true, 2);
      const beforeTerrain = this.terrainSystem?.isActive ? this.terrainSystem.captureHeightSnapshot() : null;
      const pool = this.superDuperPools.spawnPoolAt(new Vector3(cx, gy, cz), { widthM: w, lengthM: l });
      const afterTerrain = this.terrainSystem?.isActive ? this.terrainSystem.captureHeightSnapshot() : null;
      this.selectedNode = pool.root;
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: 'Place Super Duper Pool',
        undo: () => {
          pool.root.setEnabled(false);
          if (beforeTerrain && this.terrainSystem?.isActive) this.terrainSystem.restoreHeightSnapshot(beforeTerrain);
          this.superDuperPools.closePie();
          this.syncSelectedInspectors();
        },
        redo: () => {
          pool.root.setEnabled(true);
          if (afterTerrain && this.terrainSystem?.isActive) this.terrainSystem.restoreHeightSnapshot(afterTerrain);
          this.superDuperPools.syncPoolPosition(pool);
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast(`🏊 Created ${w.toFixed(2)}m × ${l.toFixed(2)}m Super Duper Pool! All AAA Water & Pool settings live in Inspector & Pie Menu!`);
    });
    document.getElementById('btnSdOpenPie')?.addEventListener('click', () => {
      const hitPool = this.superDuperPools?.getPoolByMesh(this.selectedNode as AbstractMesh | TransformNode | null);
      if (hitPool) {
        this.superDuperPools.openDraggablePie(hitPool);
        return;
      }
      const targetMesh =
        this.selectedNode instanceof AbstractMesh
          ? this.selectedNode
          : this.selectedFurniture?.meshes.find((m) => m.getTotalVertices() > 0) || null;
      if (!targetMesh) {
        this.toast('Select a surface with a Super Duper Material or Pool first!');
        return;
      }
      const kind = this.superDuperMats.getMeshSuperDuperKind(targetMesh);
      if (kind) {
        this.superDuperMats.openDraggablePie(targetMesh);
      } else {
        this.superDuperMats.applyToMesh(targetMesh, 'mown_grass', true);
        this.syncSelectedInspectors();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && scatterPieEl) {
        closeScatterPie();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.shiftKey && e.key.toLowerCase() === 'x' && !this.charController.active) {
        e.preventDefault();
        if (scatterPieEl) closeScatterPie();
        else openScatterPie();
      }
    });

    // 4. Selected Object Full Transform Sliders (Move, Rotate, Non-Conformal Scale X/Y/Z) + Per-Object POM + Save to Library
    const applySelectedTransformFromUi = (changedAxis?: 'x' | 'y' | 'z') => {
      const node = this.selectedNode as TransformNode | AbstractMesh | null;
      if (!node || !('position' in node)) return;
      const px = Number((document.getElementById('inpInspPosX') as HTMLInputElement | null)?.value);
      const py = Number((document.getElementById('inpInspPosY') as HTMLInputElement | null)?.value);
      const pz = Number((document.getElementById('inpInspPosZ') as HTMLInputElement | null)?.value);
      if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)) {
        node.position.set(px, py, pz);
      }
      const rad = Math.PI / 180;
      const rx = Number((document.getElementById('inpInspRotX') as HTMLInputElement | null)?.value);
      const ry = Number((document.getElementById('inpInspRotY') as HTMLInputElement | null)?.value);
      const rz = Number((document.getElementById('inpInspRotZ') as HTMLInputElement | null)?.value);
      if (Number.isFinite(rx) && Number.isFinite(ry) && Number.isFinite(rz) && node.rotation) {
        node.rotation.set(rx * rad, ry * rad, rz * rad);
      }
      const lock = (document.getElementById('chkInspUniformScale') as HTMLInputElement | null)?.checked ?? false;
      const elX = document.getElementById('slInspScaleX') as HTMLInputElement | null;
      const elY = document.getElementById('slInspScaleY') as HTMLInputElement | null;
      const elZ = document.getElementById('slInspScaleZ') as HTMLInputElement | null;
      let sx = Number(elX?.value ?? 1);
      let sy = Number(elY?.value ?? 1);
      let sz = Number(elZ?.value ?? 1);
      if (lock && changedAxis) {
        const u = changedAxis === 'x' ? sx : changedAxis === 'y' ? sy : sz;
        sx = sy = sz = u;
        if (elX) elX.value = String(u);
        if (elY) elY.value = String(u);
        if (elZ) elZ.value = String(u);
      }
      if (node.scaling) node.scaling.set(sx, sy, sz);
      const vx = document.getElementById('valInspScaleX'); if (vx) vx.textContent = `${sx.toFixed(2)}×`;
      const vy = document.getElementById('valInspScaleY'); if (vy) vy.textContent = `${sy.toFixed(2)}×`;
      const vz = document.getElementById('valInspScaleZ'); if (vz) vz.textContent = `${sz.toFixed(2)}×`;
    };
    ['inpInspPosX', 'inpInspPosY', 'inpInspPosZ', 'inpInspRotX', 'inpInspRotY', 'inpInspRotZ'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => applySelectedTransformFromUi());
    });
    document.getElementById('slInspScaleX')?.addEventListener('input', () => applySelectedTransformFromUi('x'));
    document.getElementById('slInspScaleY')?.addEventListener('input', () => applySelectedTransformFromUi('y'));
    document.getElementById('slInspScaleZ')?.addEventListener('input', () => applySelectedTransformFromUi('z'));

    // Per-Object POM Micro-Displacement
    const syncSelectedObjPom = () => {
      const mat = this.getSelectedPrimaryMaterial();
      // Show 1-click "Sync Material Seamlessly to All 3 Ground Planes" button whenever any of the 3 ground planes is selected!
    const btnSyncGround = document.getElementById('btnSyncAllGroundPlanes');
    if (btnSyncGround) {
      const isGroundPlane = Boolean(
        this.selectedNode instanceof AbstractMesh && this.selectedNode.metadata?.archType === 'groundPlane'
      );
      btnSyncGround.style.display = isGroundPlane ? 'block' : 'none';
    }
    if (!mat) return;
      const on = (document.getElementById('chkInspPom') as HTMLInputElement | null)?.checked ?? false;
      const d = Number((document.getElementById('slInspPomDepth') as HTMLInputElement | null)?.value ?? 0.045);
      const vd = document.getElementById('valInspPomDepth'); if (vd) vd.textContent = d.toFixed(3);
      if (on) this.matMgr.packPomHeightIntoNormal(mat);
      mat.useParallax = on;
      mat.useParallaxOcclusion = on;
      mat.parallaxScaleBias = d;
    };
    document.getElementById('chkInspPom')?.addEventListener('change', syncSelectedObjPom);
    document.getElementById('slInspPomDepth')?.addEventListener('input', syncSelectedObjPom);

    // Save Selected Object to Model Library under Chosen Category!
    document.getElementById('btnInspSaveToLibrary')?.addEventListener('click', () => {
      const cat = (document.getElementById('selInspSaveLibCat') as HTMLSelectElement | null)?.value || 'Furniture';
      const item = this.selectedFurniture;
      if (!item) {
        this.toast('Select a placed 3D model / imported mesh to save it to the Library.');
        return;
      }
      const existing = this.matMgr.models.find((m) => m.id === item.modelId);
      if (existing) {
        existing.category = cat;
        this.renderModelLibraryUI();
        this.renderCadModelLibraryUI();
        this.toast(`💾 Saved "${item.name}" to Library category [${cat}]!`);
      }
    });

    // 5. Object Placement Slope Alignment Toggle
    const btnSlopeAlign = document.getElementById('btnToggleSlopeAlign');
    btnSlopeAlign?.addEventListener('click', () => {
      this.surfacePlacer.alignToSlope = !this.surfacePlacer.alignToSlope;
      btnSlopeAlign.classList.toggle('active', this.surfacePlacer.alignToSlope);
      this.toast(
        this.surfacePlacer.alignToSlope
          ? '📐 Placement Slope Align: ON — objects conform to terrain slope normal'
          : '📐 Placement Slope Align: OFF — objects stay upright (gravity-aligned)'
      );
    });

    // 6. CubeGrid Standard Architectural Wall Size Selector
    const selCgWallSize = document.getElementById('selCgWallSize') as HTMLSelectElement | null;
    selCgWallSize?.addEventListener('change', () => {
      const [hStr, wtStr] = (selCgWallSize.value || '3.0:1').split(':');
      const h = parseFloat(hStr) || 3.0;
      const wt = parseInt(wtStr, 10) || 1;
      this.cubeGrid.wallHeightM = h;
      this.cubeGrid.wallThicknessQ = wt;
      this.cubeGrid.setPushPullDepth(h);
      this.toast(`🧱 CubeGrid Wall Size: ${h.toFixed(2)}m H × ${wt * 25}cm thick`);
    });

    // 7. Next-Gen Terrain Sculpt (Shift+S) & 2-Material PBR Paint (Shift+P) Radial Pie Menus + Floating HUD
    const sculptPie = document.getElementById('terrainSculptPie');
    const paintPie = document.getElementById('terrainPaintPie');
    const brushHud = document.getElementById('terrainBrushHud');
    const hudTitle = document.getElementById('terrainBrushHudTitle');
    const slRad = document.getElementById('slTerrainBrushRadius') as HTMLInputElement | null;
    const valRad = document.getElementById('valTerrainBrushRadius');
    const slStr = document.getElementById('slTerrainBrushStrength') as HTMLInputElement | null;
    const valStr = document.getElementById('valTerrainBrushStrength');

    const ensureTerrainReadyForBrush = () => {
      if (!this.terrainSystem.isActive) {
        // Hide ALL flat ground/lawn meshes under the sculptable center so Sculpt Lower carves cleanly downwards!
        for (const m of this.scene.meshes) {
          if (!m || m.isDisposed()) continue;
          const n = m.name;
          if (n === 'Plot_Land_Surface' || n === 'Site_AAA_Estate_Lawn' || n.startsWith('PoolCut_Lawn_')) {
            m.setEnabled(false);
            m.isVisible = false;
            m.isPickable = false;
          }
        }
        const w = Math.max(60, this.activeDesign?.widthM ? this.activeDesign.widthM * 2.2 : 120);
        const d = Math.max(60, this.activeDesign?.depthM ? this.activeDesign.depthM * 2.2 : 120);
        this.terrainSystem.createTerrain({
          widthM: w,
          depthM: d,
          minElevationM: -4,
          maxElevationM: 14,
        });
        this.toast(`🗺️ Activated Flat Sculpt & Paint Canvas (${Math.round(w)}m × ${Math.round(d)}m)`);
      }
    };

    const syncTerrainBrushHud = () => {
      const active = this.terrainSystem.activeTool !== 'none';
      brushHud?.classList.toggle('hidden', !active);
      document.getElementById('btnToolSculptPie')?.classList.toggle('active', this.terrainSystem.activeTool === 'sculpt');
      document.getElementById('btnToolPaintPie')?.classList.toggle('active', this.terrainSystem.activeTool === 'paint');
      if (hudTitle) {
        if (this.terrainSystem.activeTool === 'sculpt') {
          hudTitle.textContent = `⛰️ Sculpt: ${this.terrainSystem.sculptMode.toUpperCase()}`;
        } else if (this.terrainSystem.activeTool === 'paint') {
          const mats = this.terrainSystem.getPaintMaterials();
          const cur = this.terrainSystem.paintTargetLayer === 1 ? mats.layerB : mats.layerA;
          hudTitle.textContent = `🖌️ Paint: ${cur.toUpperCase()} (${mats.layerA} ↔ ${mats.layerB})`;
        }
      }
      if (slRad) slRad.value = String(this.terrainSystem.brushRadiusM);
      if (valRad) valRad.textContent = `${this.terrainSystem.brushRadiusM.toFixed(1)}m`;
      if (slStr) slStr.value = String(this.terrainSystem.brushStrength);
      if (valStr) valStr.textContent = `${Math.round(this.terrainSystem.brushStrength * 100)}%`;
      if (!active) this.terrainSystem.updateBrushCursor(null);
    };

    const closePies = () => {
      sculptPie?.classList.add('hidden');
      paintPie?.classList.add('hidden');
    };
    const openSculptPie = () => {
      paintPie?.classList.add('hidden');
      sculptPie?.classList.toggle('hidden');
    };
    const openPaintPie = () => {
      sculptPie?.classList.add('hidden');
      paintPie?.classList.toggle('hidden');
    };

    document.getElementById('btnToolSculptPie')?.addEventListener('click', openSculptPie);
    document.getElementById('btnToolPaintPie')?.addEventListener('click', openPaintPie);
    document.getElementById('btnTerrainHudPie')?.addEventListener('click', () => {
      if (this.terrainSystem.activeTool === 'paint') openPaintPie();
      else openSculptPie();
    });
    document.getElementById('btnTerrainHudExit')?.addEventListener('click', () => {
      this.terrainSystem.activeTool = 'none';
      closePies();
      syncTerrainBrushHud();
    });

    sculptPie?.addEventListener('click', (e) => {
      if (e.target === sculptPie) closePies();
    });
    paintPie?.addEventListener('click', (e) => {
      if (e.target === paintPie) closePies();
    });

    sculptPie?.querySelectorAll<HTMLButtonElement>('[data-sculpt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.sculpt || 'off';
        if (act === 'switch_paint') { openPaintPie(); return; }
        if (act === 'off') {
          this.terrainSystem.activeTool = 'none';
          closePies();
          syncTerrainBrushHud();
          return;
        }
        ensureTerrainReadyForBrush();
        if (act === 'size_up') {
          this.terrainSystem.brushRadiusM = Math.min(24, this.terrainSystem.brushRadiusM + 2.5);
          this.terrainSystem.activeTool = 'sculpt';
        } else if (act === 'size_down') {
          this.terrainSystem.brushRadiusM = Math.max(1.5, this.terrainSystem.brushRadiusM - 2.5);
          this.terrainSystem.activeTool = 'sculpt';
        } else {
          this.terrainSystem.activeTool = 'sculpt';
          this.terrainSystem.sculptMode = act as TerrainSculptMode;
        }
        closePies();
        syncTerrainBrushHud();
      });
    });

    paintPie?.querySelectorAll<HTMLButtonElement>('[data-paint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.paint || 'off';
        if (act === 'switch_sculpt') { openSculptPie(); return; }
        if (act === 'off') {
          this.terrainSystem.activeTool = 'none';
          closePies();
          syncTerrainBrushHud();
          return;
        }
        ensureTerrainReadyForBrush();
        this.terrainSystem.activeTool = 'paint';
        if (act === 'layer_a') {
          this.terrainSystem.paintTargetLayer = 0;
        } else if (act === 'layer_b') {
          this.terrainSystem.paintTargetLayer = 1;
        } else if (act.startsWith('pair_')) {
          const [, a, b] = act.split('_');
          this.terrainSystem.setPaintMaterials(a as TerrainPaintMaterialId, b as TerrainPaintMaterialId);
          this.terrainSystem.paintTargetLayer = 1;
        }
        closePies();
        syncTerrainBrushHud();
      });
    });

    slRad?.addEventListener('input', () => {
      this.terrainSystem.brushRadiusM = Number(slRad.value) || 6.5;
      if (valRad) valRad.textContent = `${this.terrainSystem.brushRadiusM.toFixed(1)}m`;
    });
    slStr?.addEventListener('input', () => {
      this.terrainSystem.brushStrength = Number(slStr.value) || 0.55;
      if (valStr) valStr.textContent = `${Math.round(this.terrainSystem.brushStrength * 100)}%`;
    });
    const slFalloff = document.getElementById('slTerrainFalloff') as HTMLInputElement | null;
    const valFalloff = document.getElementById('valTerrainFalloff');
    slFalloff?.addEventListener('input', () => {
      const f = Number(slFalloff.value);
      this.terrainSystem.brushFalloff = f;
      if (valFalloff) valFalloff.textContent = `${Math.round(f * 100)}%`;
    });

    const slUvA = document.getElementById('slTerrainUvScaleA') as HTMLInputElement | null;
    const valUvA = document.getElementById('valTerrainUvScaleA');
    const slUvB = document.getElementById('slTerrainUvScaleB') as HTMLInputElement | null;
    const valUvB = document.getElementById('valTerrainUvScaleB');
    const slBlendSoft = document.getElementById('slTerrainBlendSoft') as HTMLInputElement | null;
    const valBlendSoft = document.getElementById('valTerrainBlendSoft');
    const syncPaintUvs = () => {
      const a = Number(slUvA?.value ?? 14);
      const b = Number(slUvB?.value ?? 14);
      const s = Number(slBlendSoft?.value ?? 0.35);
      if (valUvA) valUvA.textContent = `${a}×`;
      if (valUvB) valUvB.textContent = `${b}×`;
      if (valBlendSoft) valBlendSoft.textContent = `${Math.round(s * 100)}%`;
      this.terrainSystem.setLayerUvScales(a, b, s);
    };
    slUvA?.addEventListener('input', syncPaintUvs);
    slUvB?.addEventListener('input', syncPaintUvs);
    slBlendSoft?.addEventListener('input', syncPaintUvs);

    // Next-Gen POM (Parallax Occlusion Mapping) 3D Micro-Displacement on MapNG Terrain & Architectural PBR Surfaces
    const chkPom = document.getElementById('chkPomDisplacement') as HTMLInputElement | null;
    const slPom = document.getElementById('slPomDepth') as HTMLInputElement | null;
    const valPom = document.getElementById('valPomDepth');
    const syncPom = (notify = false) => {
      const enabled = chkPom?.checked ?? false;
      const depth = Number(slPom?.value ?? 0.045);
      if (valPom) valPom.textContent = depth.toFixed(3);
      this.terrainSystem.setPomEnabled(enabled, depth);
      this.matMgr.setGlobalPomDisplacement(enabled, depth);
      if (notify) {
        this.toast(
          enabled
            ? `✨ POM 3D Micro-Displacement: ON (Depth ${depth.toFixed(3)})`
            : '✨ POM 3D Micro-Displacement: OFF'
        );
      }
    };
    chkPom?.addEventListener('change', () => syncPom(true));
    slPom?.addEventListener('input', () => syncPom(false));

    // White 1m × 1m Metric Grid Overlay Toggle (works in ALL 3D views + Sculpt & Paint!)
    const btn1mGrid = document.getElementById('btnToggle1mGrid');
    const rebuildWhite1mGrid = () => {
      if (this.white1mGridMesh) {
        this.white1mGridMesh.dispose();
        this.white1mGridMesh = null;
      }
      if (!this.white1mGridVisible) return;
      const halfSpan = this.terrainSystem?.isActive
        ? Math.min(80, Math.round(Math.max(this.terrainSystem.widthM, this.terrainSystem.depthM) * 0.5))
        : Math.min(60, Math.max(24, Math.ceil(Math.max(this.activeDesign?.widthM || 30, this.activeDesign?.depthM || 30) * 0.75)));
      const lines: Vector3[][] = [];
      const yAt = (x: number, z: number) => {
        if (this.terrainSystem?.isActive) {
          const h = this.terrainSystem.getHeightAt(x, z);
          if (h !== null) return h + 0.045;
        }
        return 0.035;
      };
      const stepSub = this.terrainSystem?.isActive ? 2 : halfSpan * 2;
      for (let i = -halfSpan; i <= halfSpan; i += 1) {
        const rowX: Vector3[] = [];
        const rowZ: Vector3[] = [];
        for (let t = -halfSpan; t <= halfSpan; t += stepSub) {
          rowX.push(new Vector3(t, yAt(t, i), i));
          rowZ.push(new Vector3(i, yAt(i, t), t));
        }
        lines.push(rowX, rowZ);
      }
      const grid = MeshBuilder.CreateLineSystem('White_1m_Metric_Grid', { lines }, this.scene);
      grid.color = new Color3(1, 1, 1);
      grid.alpha = 0.34;
      grid.isPickable = false;
      this.white1mGridMesh = grid;
    };
    btn1mGrid?.addEventListener('click', () => {
      this.white1mGridVisible = !this.white1mGridVisible;
      btn1mGrid.classList.toggle('active', this.white1mGridVisible);
      rebuildWhite1mGrid();
      this.toast(this.white1mGridVisible ? '⊞ White 1m × 1m Grid Overlay: ON' : '⊞ White 1m × 1m Grid Overlay: OFF');
    });
    const prevOnTerrChanged = this.terrainSystem.onTerrainChanged;
    this.terrainSystem.onTerrainChanged = () => {
      prevOnTerrChanged?.();
      if (this.white1mGridVisible) rebuildWhite1mGrid();
    };

    // Hotkeys: Shift+S (Sculpt Pie), Shift+P (Paint Pie), Esc (Close Pie / Exit Brush)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.shiftKey && e.code === 'KeyS') {
        e.preventDefault();
        openSculptPie();
      } else if (e.shiftKey && e.code === 'KeyP') {
        e.preventDefault();
        openPaintPie();
      } else if (e.code === 'Escape') {
        if (sculptPie && !sculptPie.classList.contains('hidden')) {
          closePies();
        } else if (paintPie && !paintPie.classList.contains('hidden')) {
          closePies();
        } else if (this.terrainSystem.activeTool !== 'none') {
          this.terrainSystem.activeTool = 'none';
          syncTerrainBrushHud();
        }
      }
    });

    // 60FPS Live Terrain Sculpting & 2-Material PBR Splat Painting Pointer Loop
    const pickTerrainHit = (ev: PointerEvent): Vector3 | null => {
      if (!this.terrainSystem.isActive || !this.terrainSystem.terrainMesh) return null;
      const rect = this.canvas.getBoundingClientRect();
      const hit = this.scene.pick(
        ev.clientX - rect.left,
        ev.clientY - rect.top,
        (m) => m === this.terrainSystem.terrainMesh
      );
      return hit && hit.hit && hit.pickedPoint ? hit.pickedPoint : null;
    };

    this.canvas.addEventListener('pointerdown', (ev) => {
      if (this.scatterBrush.active && ev.button === 0) {
        const rect = this.canvas.getBoundingClientRect();
        const pick = this.scene.pick(ev.clientX - rect.left, ev.clientY - rect.top);
        const pt = pick?.hit && pick.pickedPoint ? pick.pickedPoint : pickTerrainHit(ev);
        if (pt) {
          void this.scatterBrush.scatterAt(pt, this.activeDesign?.storeyHeightM || 3.1).then((res) => {
            this.toast(`🌿 Scattered ${res.length}× ${this.scatterBrush.config.modelId}`);
          });
        }
        return;
      }
      if (this.terrainSystem.activeTool === 'none' || ev.button !== 0) return;
      this.highlightLayer.removeAllMeshes();
      const pt = pickTerrainHit(ev);
      if (!pt) return;
      this.terrainBrushDragging = true;
      this.orbitCam.detachControl();
      this.terrainSystem.beginStroke(pt);
      if (this.terrainSystem.activeTool === 'sculpt') this.terrainSystem.sculptAt(pt, 0.032);
      else this.terrainSystem.paintAt(pt);
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      if (this.scatterBrush.active) {
        const rect = this.canvas.getBoundingClientRect();
        const pick = this.scene.pick(ev.clientX - rect.left, ev.clientY - rect.top);
        this.scatterBrush.updateCursor(pick?.hit && pick.pickedPoint ? pick.pickedPoint : null);
        return;
      }
      if (this.terrainSystem.activeTool === 'none') return;
      const pt = pickTerrainHit(ev);
      this.terrainSystem.updateBrushCursor(pt);
      if (this.terrainBrushDragging && pt) {
        if (this.terrainSystem.activeTool === 'sculpt') this.terrainSystem.sculptAt(pt, 0.024);
        else this.terrainSystem.paintAt(pt);
      }
    });

    window.addEventListener('pointerup', () => {
      if (!this.terrainBrushDragging) return;
      this.terrainBrushDragging = false;
      this.terrainSystem.endStroke();
      if (this.scene.activeCamera === this.orbitCam) {
        this.orbitCam.attachControl(this.canvas, true);
      }
    });
  }

  private renderCadUnderlayPanel(): void {
    const d = this.cadUnderlay?.data;
    if (!d) return;
    const lbl = document.getElementById('cadUnderlayFileLabel');
    if (lbl) lbl.textContent = d.fileName;

    const selSheet = document.getElementById('selCadSheet') as HTMLSelectElement | null;
    if (selSheet) {
      selSheet.innerHTML = d.sheets
        .map((s) => `<option value="${s.id}" ${s.id === d.activeSheetId ? 'selected' : ''}>${s.label}</option>`)
        .join('');
    }
    const selUnits = document.getElementById('selCadUnits') as HTMLSelectElement | null;
    if (selUnits) selUnits.value = d.unitOverride;

    const fp = this.cadUnderlay.getActiveFootprintMeters();
    const valFp = document.getElementById('valCadFootprint');
    if (valFp) valFp.textContent = `${fp.widthM}m × ${fp.depthM}m`;

    const listEl = document.getElementById('cadLayerChecklist');
    if (listEl) {
      const sortedLayers = Array.from(d.layerCounts.entries()).sort((a, b) => b[1] - a[1]);
      listEl.innerHTML = '';
      for (const [layer, count] of sortedLayers) {
        const row = document.createElement('label');
        row.className = 'cad-layer-row';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = d.enabledLayers.has(layer);
        chk.addEventListener('change', () => this.cadUnderlay.toggleLayer(layer, chk.checked));
        const nameSpan = document.createElement('span');
        nameSpan.textContent = layer;
        nameSpan.style.flex = '1';
        const cntSpan = document.createElement('span');
        cntSpan.className = 'cnt';
        cntSpan.textContent = String(count);
        row.append(chk, nameSpan, cntSpan);
        listEl.appendChild(row);
      }
    }
  }

  private bindCadUnderlayStudioUI(): void {
    const panel = document.getElementById('cadUnderlayPanel');
    const selSheet = document.getElementById('selCadSheet') as HTMLSelectElement | null;
    const selUnits = document.getElementById('selCadUnits') as HTMLSelectElement | null;
    const selH = document.getElementById('selCadWallHeight') as HTMLSelectElement | null;
    const selT = document.getElementById('selCadWallThick') as HTMLSelectElement | null;
    const btnWall = document.getElementById('btnCadTraceWall');
    const btnDoor = document.getElementById('btnCadTraceDoor');
    const btnWin = document.getElementById('btnCadTraceWindow');
    const btnUnderlay = document.getElementById('btnCadToggleUnderlay');

    const setTraceMode = (mode: CadTraceToolMode) => {
      this.cadUnderlay.traceMode = this.cadUnderlay.traceMode === mode ? 'off' : mode;
      this.cadUnderlay.cancelTraceChain();
      btnWall?.classList.toggle('active', this.cadUnderlay.traceMode === 'wall');
      btnDoor?.classList.toggle('active', this.cadUnderlay.traceMode === 'door');
      btnWin?.classList.toggle('active', this.cadUnderlay.traceMode === 'window');
      if (this.cadUnderlay.traceMode === 'off') {
        this.cadUnderlay.updateTraceHover(null);
      } else {
        const tips: Record<string, string> = {
          wall: '🧱 CAD Wall Trace active — click corner A, then corner B (Right-click / Esc stops chain)',
          door: '🚪 CAD Door Snap active — click any traced wall to cut a walkable doorway',
          window: '🪟 CAD Window Snap active — click any traced wall to fit a UE5 architectural glass window',
        };
        this.toast(tips[this.cadUnderlay.traceMode] || '');
      }
    };

    selSheet?.addEventListener('change', () => {
      this.cadUnderlay.setActiveSheet(Number(selSheet.value));
      this.renderCadUnderlayPanel();
    });
    selUnits?.addEventListener('change', () => {
      this.cadUnderlay.setUnitOverride((selUnits.value as CadUnitOverride) || 'auto');
      this.renderCadUnderlayPanel();
    });
    selH?.addEventListener('change', () => {
      this.cadUnderlay.wallHeightM = parseFloat(selH.value) || 3.1;
    });
    selT?.addEventListener('change', () => {
      this.cadUnderlay.wallThicknessM = parseFloat(selT.value) || 0.24;
    });

    document.getElementById('btnCadLayersAll')?.addEventListener('click', () => {
      this.cadUnderlay.setAllLayers(true);
      this.renderCadUnderlayPanel();
    });
    document.getElementById('btnCadLayersNone')?.addEventListener('click', () => {
      this.cadUnderlay.setAllLayers(false);
      this.renderCadUnderlayPanel();
    });

    btnWall?.addEventListener('click', () => setTraceMode('wall'));
    btnDoor?.addEventListener('click', () => setTraceMode('door'));
    btnWin?.addEventListener('click', () => setTraceMode('window'));

    btnUnderlay?.addEventListener('click', () => {
      const next = !this.cadUnderlay.underlayVisible;
      this.cadUnderlay.setUnderlayVisible(next);
      btnUnderlay.classList.toggle('active', next);
    });
    document.getElementById('btnCadClearWalls')?.addEventListener('click', () => {
      this.cadUnderlay.clearTracedWalls();
      this.toast('Cleared traced CAD walls.');
    });
    document.getElementById('btnCadUnderlayClose')?.addEventListener('click', () => {
      this.cadUnderlay.traceMode = 'off';
      this.cadUnderlay.cancelTraceChain();
      this.cadUnderlay.updateTraceHover(null);
      btnWall?.classList.remove('active');
      btnDoor?.classList.remove('active');
      btnWin?.classList.remove('active');
      panel?.classList.add('hidden');
    });

    document.getElementById('btnCadAutoExtrude')?.addEventListener('click', async () => {
      if (!this.cadUnderlay.data) return;
      try {
        this.setScenePreloader(25, 'Auto-Generating 3D Shell', 'Extruding walls, doors & windows from CAD...');
        const cadDesign = await this.cadUnderlay.autoExtrudeActiveSelection();
        await this.loadBlueprint(cadDesign, false, false, { keepCadUnderlay: true });
        this.cadUnderlay.rebuildUnderlayVisuals();
        this.toast(`⚡ Generated 3D Shell (${cadDesign.widthM}m × ${cadDesign.depthM}m)`);
      } catch (err: any) {
        this.hideScenePreloader();
        this.toast(`Auto-Extrude Error: ${err?.message || 'Failed'}`);
      }
    });

    // Ground-plane ray intersection for ultra-responsive magnetic CAD vertex snapping!
    const pickCadPlane = (ev: PointerEvent): Vector3 | null => {
      const rect = this.canvas.getBoundingClientRect();
      const ray = this.scene.createPickingRay(
        ev.clientX - rect.left,
        ev.clientY - rect.top,
        null,
        this.scene.activeCamera
      );
      if (Math.abs(ray.direction.y) < 1e-4) return null;
      const t = (this.cadUnderlay.baseElevationY - ray.origin.y) / ray.direction.y;
      if (t <= 0.1 || t > 1000) return null;
      return ray.origin.add(ray.direction.scale(t));
    };

    this.canvas.addEventListener('pointermove', (ev) => {
      if (this.cadUnderlay.traceMode === 'off') return;
      this.cadUnderlay.updateTraceHover(pickCadPlane(ev));
    });

    this.canvas.addEventListener('pointerdown', (ev) => {
      if (this.cadUnderlay.traceMode === 'off') return;
      if (ev.button === 2) {
        this.cadUnderlay.cancelTraceChain();
        return;
      }
      if (ev.button !== 0) return;
      const pt = pickCadPlane(ev);
      if (!pt) return;
      const msg = this.cadUnderlay.handleTraceClick(pt);
      if (msg) this.toast(msg);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.cadUnderlay.traceMode !== 'off') {
        this.cadUnderlay.cancelTraceChain();
        setTraceMode('off');
      }
    });
  }

  private deleteSelected(): void {
    const pushUndoAct = (label: string, undo: () => void, redo: () => void) => {
      this.quickUndoStack.push({ label, undo, redo });
      if (this.quickUndoStack.length > 60) this.quickUndoStack.shift();
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
    };

    const selectedPool = this.superDuperPools?.getPoolByMesh(this.selectedNode as AbstractMesh | TransformNode | null);
    if (selectedPool) {
      const beforePools = this.superDuperPools.exportAll();
      this.superDuperPools.deletePool(selectedPool);
      const afterPools = this.superDuperPools.exportAll();
      this.clearSelection();
      pushUndoAct(
        'Delete Pool',
        () => { this.superDuperPools.restoreAll(beforePools); this.renderOutlinerTree(); },
        () => { this.superDuperPools.restoreAll(afterPools); this.renderOutlinerTree(); }
      );
      this.toast('🗑️ Deleted Super Duper Pool — Press Ctrl+Z to Undo');
      return;
    }
    const selectedBedId = this.superDuperFlowerBeds?.getBedIdFromMesh(this.selectedNode as AbstractMesh | null);
    if (selectedBedId) {
      const beforeBeds = this.superDuperFlowerBeds.exportAll();
      this.superDuperFlowerBeds.deleteFlowerBed(selectedBedId);
      const afterBeds = this.superDuperFlowerBeds.exportAll();
      this.clearSelection();
      pushUndoAct(
        'Delete Flower Bed',
        () => { this.superDuperFlowerBeds.restoreAll(beforeBeds); this.renderOutlinerTree(); },
        () => { this.superDuperFlowerBeds.restoreAll(afterBeds); this.renderOutlinerTree(); }
      );
      this.toast('🗑️ Deleted Super Duper Flower Bed — Press Ctrl+Z to Undo');
      return;
    }
    if (this.selectedFurniture) {
      const item = this.selectedFurniture;
      const label = item.name;
      const doDelete = () => {
        item.root.setEnabled(false);
        this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== item);
        this.clearSelection();
        this.syncBlueprintOverlayCanvas();
        this.renderOutlinerTree();
      };
      const doRestore = () => {
        item.root.setEnabled(true);
        if (!this.matMgr.placedModels.includes(item)) this.matMgr.placedModels.push(item);
        this.syncBlueprintOverlayCanvas();
        this.renderOutlinerTree();
        this.selectFurnitureItem(item);
      };
      doDelete();
      pushUndoAct(`Delete "${label}"`, doRestore, doDelete);
      this.toast(`Deleted "${label}" — Press Ctrl+Z to Undo`);
    } else if (this.selectedIesLight) {
      const lightObj = this.selectedIesLight;
      const label = lightObj.name;
      const doDelete = () => {
        lightObj.light.setEnabled(false);
        lightObj.root.setEnabled(false);
        this.iesSystem.placedLights = this.iesSystem.placedLights.filter((x) => x !== lightObj);
        this.clearSelection();
        this.renderOutlinerTree();
      };
      const doRestore = () => {
        lightObj.light.setEnabled(true);
        lightObj.root.setEnabled(true);
        if (!this.iesSystem.placedLights.includes(lightObj)) this.iesSystem.placedLights.push(lightObj);
        this.renderOutlinerTree();
        this.selectIesLight(lightObj);
      };
      doDelete();
      pushUndoAct(`Delete IES Light "${label}"`, doRestore, doDelete);
      this.toast(`Deleted IES Light "${label}" — Press Ctrl+Z to Undo`);
    } else if (this.selectedNode instanceof TransformNode && this.selectedNode.metadata?.playerPuppetKind === 'npc') {
      const npcId = this.selectedNode.metadata?.npcId as string | undefined;
      if (npcId) {
        this.spawnNpcSys.removeBackgroundNpc(npcId);
        this.clearSelection();
        this.toast('Removed selected Background NPC & spline loop');
      }
    } else {
      // Support deleting single OR multi-selected architectural / shop components with strict LIFO instant Undo!
      const targets: AbstractMesh[] = [];
      for (const n of this.multiSelectedNodes) {
        if (n instanceof AbstractMesh && !n.isDisposed()) targets.push(n);
      }
      if (targets.length === 0 && this.selectedNode instanceof AbstractMesh && !this.selectedNode.isDisposed()) {
        targets.push(this.selectedNode);
      }
      if (targets.length === 0) return;
      const label = targets.length > 1 ? `${targets.length} Components` : this.getSelectedLabel();
      const doDelete = () => {
        for (const m of targets) {
          m.isVisible = false;
          m.isPickable = false;
          this.hiddenArchMeshNames.add(m.name);
        }
        this.clearSelection();
        this.renderOutlinerTree();
      };
      const doRestore = () => {
        for (const m of targets) {
          if (m.isDisposed()) continue;
          m.isVisible = true;
          m.isPickable = true;
          this.hiddenArchMeshNames.delete(m.name);
        }
        this.renderOutlinerTree();
        if (targets.length === 1) this.selectArchMesh(targets[0]);
      };
      doDelete();
      pushUndoAct(`Delete "${label}"`, doRestore, doDelete);
      this.toast(`Deleted "${label}" — Press Ctrl+Z to Undo`);
    }
  }

  private updateSelectionBar(): void {
    const bar = document.getElementById('selectionBar');
    const nameEl = document.getElementById('selectedItemName');
    const delBtn = document.getElementById('btnSelDelete');
    if (!this.selectedNode) {
      bar?.classList.add('hidden');
      return;
    }
    bar?.classList.remove('hidden');
    if (nameEl) nameEl.textContent = this.getSelectedLabel();
    // Every selected object in the 3D viewport is deletable (and undoable via Ctrl+Z!)
    if (delBtn) delBtn.classList.remove('hidden');
  }

  private tickLoop(): void {
    const now = performance.now();
    if (now - this.lastFpsDomUpdate > 250) {
      this.lastFpsDomUpdate = now;
      const fpsText = `${Math.round(this.engine.getFps())} FPS`;
      const fpsEl = document.getElementById('fpsReadout');
      if (fpsEl) fpsEl.textContent = fpsText;
      const gvFpsEl = document.getElementById('gameViewFpsReadout');
      if (gvFpsEl) gvFpsEl.textContent = fpsText;
    }
    const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);

    // Dynamic Player Shadow Frustum Tracking in ALL scenes (presets, new plots & MapNG terrains) so shadows NEVER clip or spike!
    if (this.charController.active && this.sunRig?.sunLight) {
      const p = this.charController.position;
      const dir = this.sunRig.sunLight.direction;
      if (dir) {
        this.sunRig.sunLight.position.set(p.x - dir.x * 42, p.y - dir.y * 42, p.z - dir.z * 42);
      }
    }
    if (!this.isShopFitterScene) {
      const birdAnchor = this.charController?.active ? this.charController.position : this.orbitCam?.target;
      this.ambientBirds?.update(dt, birdAnchor);
      this.realGrassPainter?.update(dt);
    }

    // Dynamically scale Right-Mouse-Button pan speed AND strictly prevent Editor Camera from clipping beneath the floor/terrain!
    if (this.scene.activeCamera === this.orbitCam) {
      this.orbitCam.panningSensibility = Math.max(14, 190 / Math.max(4, this.orbitCam.radius));
      const camX = this.orbitCam.position.x;
      const camZ = this.orbitCam.position.z;
      const terrYAtCam = this.terrainSystem?.isActive ? (this.terrainSystem.getHeightAt(camX, camZ) ?? -0.2) : -0.2;
      const terrYAtTgt = this.terrainSystem?.isActive
        ? (this.terrainSystem.getHeightAt(this.orbitCam.target.x, this.orbitCam.target.z) ?? -0.2)
        : -0.2;
      const minTargetY = terrYAtTgt + 0.15;
      if (this.orbitCam.target.y < minTargetY) {
        this.orbitCam.target.y = minTargetY;
      }
      const minEyeY = terrYAtCam + 0.45;
      if (this.orbitCam.position.y < minEyeY) {
        const dy = Math.max(0.05, minEyeY - this.orbitCam.target.y);
        const ratio = Math.min(0.99, Math.max(-0.99, dy / Math.max(0.5, this.orbitCam.radius)));
        const maxSafeBeta = Math.acos(ratio);
        if (this.orbitCam.beta > maxSafeBeta) {
          this.orbitCam.beta = Math.max(0.08, maxSafeBeta);
        }
      }
    }

    // Smooth orbit pivot framing animation when pressing [F] on a selected object!
    if (this.orbitGlide && this.scene.activeCamera === this.orbitCam) {
      this.orbitGlide.t += dt;
      const u = Math.min(1, this.orbitGlide.t / this.orbitGlide.dur);
      const ease = 1 - Math.pow(1 - u, 3);
      this.orbitCam.target.copyFrom(Vector3.Lerp(this.orbitGlide.startTarget, this.orbitGlide.endTarget, ease));
      this.orbitCam.radius =
        this.orbitGlide.startRadius + (this.orbitGlide.endRadius - this.orbitGlide.startRadius) * ease;
      if (u >= 1) this.orbitGlide = null;
    }

    // Live on-surface CubeGrid drag/selection metric dimension tag projected right over the active 3D surface!
    const cgTag = document.getElementById('cgDragMeasureTag');
    if (cgTag) {
      const anchor = this.cubeGrid.active && !this.cubeGridSelectMode ? this.cubeGrid.getSelectionMeasureAnchor() : null;
      const cam = this.scene.activeCamera;
      if (anchor && cam) {
        const w = this.canvas.clientWidth || this.engine.getRenderWidth();
        const h = this.canvas.clientHeight || this.engine.getRenderHeight();
        const proj = Vector3.Project(
          anchor.worldPos,
          Matrix.Identity(),
          this.scene.getTransformMatrix(),
          cam.viewport.toGlobal(w, h)
        );
        if (proj.z >= 0 && proj.z <= 1 && proj.x > 20 && proj.x < w - 20 && proj.y > 20 && proj.y < h - 20) {
          cgTag.textContent = anchor.label;
          cgTag.style.left = `${proj.x.toFixed(0)}px`;
          cgTag.style.top = `${proj.y.toFixed(0)}px`;
          cgTag.classList.remove('hidden');
        } else {
          cgTag.classList.add('hidden');
        }
      } else if (!cgTag.classList.contains('hidden')) {
        cgTag.classList.add('hidden');
      }
    }

    // Smoothly animate interactive doors + next-gen GLSL pool water + volumetric clouds + luxury elevator + 3rd-person player!
    this.bpGen.updateInteractiveDoors(dt);
    this.bpGen.updateAnimatedWater(dt, this.sunRig.sunLight.position, this.sunRig.sunLight.diffuse, this.sunRig.timeHour);
    this.superDuperPools?.update(dt, this.sunRig.sunLight.direction.scale(-1).normalize(), this.sunRig.sunLight.diffuse, this.sunRig.timeHour);
    this.superDuperMats?.update(dt);
    if (this.sunRig.dofEnabled && this.sunRig.dofAutoFocus) {
      const distM = this.charController?.active
        ? Vector3.Distance(this.charController.camera.globalPosition, this.charController.position)
        : this.orbitCam.radius;
      this.sunRig.updateAutoFocusDistance(distM);
    }
    if (!this.isShopFitterScene) {
      this.cloudNineWeather?.update(dt, this.sunRig.timeHour);
      this.skyClouds.storminess = this.cloudNineWeather?.getStorminess() ?? 0;
      this.skyClouds.update(dt, this.sunRig.sunLight.position, this.sunRig.sunLight.diffuse, this.sunRig.timeHour);
    } else if (this.scene.activeCamera === this.walkCam) {
      // Strictly confine First-Person Walkthrough Camera inside the Shop Fitter interior (while Orbit Camera stays free for aerial zoom-out!)
      const b = this.shopInteriorBounds;
      this.walkCam.position.x = Math.max(b.minX, Math.min(b.maxX, this.walkCam.position.x));
      this.walkCam.position.y = Math.max(0.85, Math.min(b.maxY, this.walkCam.position.y));
      this.walkCam.position.z = Math.max(b.minZ, Math.min(b.maxZ, this.walkCam.position.z));
    }
    if (this.selectedNode instanceof TransformNode && this.selectedNode.metadata?.playerPuppetKind) {
      this.spawnNpcSys?.syncFromGizmoNode(this.selectedNode);
    }
    this.spawnNpcSys?.update(dt);
    const elevState = this.elevatorCtrl.update(
      dt,
      this.charController.active ? this.charController.position : null,
      this.charController.active
    );
    this.charController.update(dt, elevState.lockPlayerY);

    // Hysteresis Storey Shadow Switch: NEVER rebuild interior shadow rig mid-stair (eliminates 100% of stair lag/hitches!)
    if (this.charController.active) {
      if (!this.charController.currentlyOnStair && elevState.lockPlayerY === null) {
        const playerStorey = this.charController.getCurrentStorey();
        if (playerStorey !== this.lastInteriorShadowStorey) {
          this.lastInteriorShadowStorey = playerStorey;
          this.sunRig.setActiveInteriorShadowStorey(playerStorey);
        }
      }
      this.camDirector.evaluateZonesForPlayer(this.charController.position);
    } else if (this.scene.activeCamera === this.walkCam) {
      if (this.camDirector.isPlayingSpline) {
        this.camDirector.updateSplinePlayback(dt, this.walkCam);
      }
      const camStorey = Math.max(0, Math.floor((this.walkCam.position.y + 0.1) / Math.max(2.5, this.activeDesign.storeyHeightM)));
      if (camStorey !== this.lastInteriorShadowStorey) {
        this.lastInteriorShadowStorey = camStorey;
        this.sunRig.setActiveInteriorShadowStorey(camStorey);
      }
    }

    const doorPill = document.getElementById('doorPromptPill');
    if (doorPill) {
      let nextHtml = '';
      if (this.charController.active || this.scene.activeCamera === this.walkCam) {
        const probePos = this.charController.active ? this.charController.position : this.walkCam.position;
        const nearDoor = this.bpGen.getNearestDoor(probePos, 4.4);
        if (nearDoor) {
          nextHtml = `🚪 Press <strong>[Z]</strong>${this.charController.active ? ' / <strong>[A]</strong>' : ''} to ${nearDoor.isOpen ? 'Close' : 'Open'} ${nearDoor.label}`;
        }
      }
      if (nextHtml !== this.lastDoorPillHtml) {
        this.lastDoorPillHtml = nextHtml;
        if (nextHtml) {
          doorPill.classList.remove('hidden');
          doorPill.innerHTML = nextHtml;
        } else {
          doorPill.classList.add('hidden');
        }
      }
    }

    const tvPill = document.getElementById('tvPromptPill');
    if (tvPill) {
      let nextTvHtml = '';
      if (this.charController.active || this.scene.activeCamera === this.walkCam) {
        const probePos = this.charController.active ? this.charController.position : this.walkCam.position;
        const nearTv = this.matMgr.getNearestTv(probePos, 4.8);
        if (nearTv) {
          nextTvHtml = `📺 Press <strong>[E]</strong>${this.charController.active ? ' / <strong>[X]</strong>' : ''} to Turn ${nearTv.label} <strong>${nearTv.isOn ? 'OFF' : 'ON'}</strong>`;
        }
      }
      if (nextTvHtml !== this.lastTvPillHtml) {
        this.lastTvPillHtml = nextTvHtml;
        if (nextTvHtml) {
          tvPill.classList.remove('hidden');
          tvPill.innerHTML = nextTvHtml;
        } else {
          tvPill.classList.add('hidden');
        }
      }
    }

    // Smooth camera glide when clicking Room Quick Links!
    if (this.camGlide && this.scene.activeCamera === this.walkCam) {
      this.camGlide.t += dt;
      const u = Math.min(1, this.camGlide.t / this.camGlide.dur);
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      this.walkCam.position.copyFrom(Vector3.Lerp(this.camGlide.startPos, this.camGlide.endPos, ease));
      this.walkCam.setTarget(Vector3.Lerp(this.camGlide.startLook, this.camGlide.endLook, ease));
      if (u >= 1) this.camGlide = null;
    }

    // Gentle live wind sway for user-placed Trees & Bushes dragged from Models → Trees (NEVER boulders/rocks!)
    if (this.foliageSystem.windSpeed > 0.005) {
      this.treeWindTime += dt * (1.2 + this.foliageSystem.windSpeed * 2.0);
      let idx = 0;
      for (const item of this.matMgr.placedModels) {
        const lid = item.modelId.toLowerCase();
        const isRock = item.category === 'Rocks' || lid.includes('boulder') || lid.includes('rock');
        if (item.category === 'Trees' && !isRock && item.visible && this.selectedFurniture !== item) {
          const gust = Math.sin(this.treeWindTime + idx * 1.3) * 0.015 * this.foliageSystem.windSpeed;
          item.root.rotation.z = gust;
          item.root.rotation.x = gust * 0.6;
        }
        idx++;
      }
    }

    if (this.autoTourPlaying && this.activeDesign.tourStops.length >= 2) {
      this.camGlide = null;
      this.tourTime += dt * 0.14;
      const stops = this.activeDesign.tourStops;
      const t = this.tourTime % stops.length;
      const i0 = Math.floor(t);
      const i1 = (i0 + 1) % stops.length;
      const f = t - i0;
      const s = f * f * (3 - 2 * f);

      const p0 = Vector3.FromArray(stops[i0].pos);
      const p1 = Vector3.FromArray(stops[i1].pos);
      const l0 = Vector3.FromArray(stops[i0].look);
      const l1 = Vector3.FromArray(stops[i1].look);

      this.walkCam.position.copyFrom(Vector3.Lerp(p0, p1, s));
      this.walkCam.setTarget(Vector3.Lerp(l0, l1, s));

      // Auto-open interactive doors gracefully as the cinematic camera approaches!
      const nearDoor = this.bpGen.getNearestDoor(this.walkCam.position, 2.8);
      if (nearDoor && !nearDoor.isOpen) {
        this.bpGen.toggleDoor(nearDoor);
      }
      const badge = document.getElementById('wtRoomBadge');
      if (badge) badge.textContent = `🎬 ${stops[i0].name}`;
    }

    // Live 60 FPS Tour Minimap radar render (camera or 3rd-person character position + FOV viewing cone + clickable POIs!)
    if (this.minimapVisible) {
      const camPos = this.charController.active
        ? this.charController.position
        : this.scene.activeCamera === this.walkCam
        ? this.walkCam.position
        : this.orbitCam.position;
      const camFwd = this.charController.active
        ? this.charController.getForwardDirection()
        : this.scene.activeCamera === this.walkCam
        ? this.walkCam.getDirection(Vector3.Forward())
        : this.orbitCam.getTarget().subtract(this.orbitCam.position).normalize();
      this.tourMinimap.render(camPos, camFwd, this.matMgr.placedModels);
    }
  }

  private bindUI(): void {
    // New Clean Plot Dialog + Save / Open / Undo / Redo + 4K Render & 60fps Walkthrough Video
    document.getElementById('btnProjNew')?.addEventListener('click', () => this.openNewPlotDialog());
    document.getElementById('btnCloseNewPlot')?.addEventListener('click', () => this.closeNewPlotDialog());
    document.getElementById('btnCancelNewPlot')?.addEventListener('click', () => this.closeNewPlotDialog());
    document.getElementById('newPlotModal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.closeNewPlotDialog();
    });
    document.querySelectorAll<HTMLButtonElement>('#plotPresetGrid .plot-preset-card').forEach((card) => {
      card.addEventListener('click', () => {
        const wInp = document.getElementById('inpPlotWidth') as HTMLInputElement | null;
        const dInp = document.getElementById('inpPlotDepth') as HTMLInputElement | null;
        if (wInp && card.dataset.w) wInp.value = card.dataset.w;
        if (dInp && card.dataset.d) dInp.value = card.dataset.d;
        this.updateNewPlotAreaReadout();
      });
    });
    document.getElementById('inpPlotWidth')?.addEventListener('input', () => this.updateNewPlotAreaReadout());
    document.getElementById('inpPlotDepth')?.addEventListener('input', () => this.updateNewPlotAreaReadout());
    document.getElementById('btnCreateNewPlot')?.addEventListener('click', () => {
      void this.createNewCleanPlotScene();
    });

    document.getElementById('btnProjSave')?.addEventListener('click', () => {
      void this.saveProjectNative(false);
    });
    const projOpen = document.getElementById('projOpenInput') as HTMLInputElement;
    if (this.getDesktopBridge()?.openProjectFile) {
      projOpen.parentElement?.addEventListener('click', (e) => {
        e.preventDefault();
        void this.openProjectNative();
      });
    }
    projOpen.addEventListener('change', async () => {
      const f = projOpen.files?.[0];
      if (!f) return;
      try {
        const snap = await this.historyMgr.parseProjectFile(f);
        await this.restoreSnapshot(snap);
        this.recordUndoState();
        this.toast(`Loaded saved project "${f.name}"`);
      } catch (err: any) {
        this.toast(`Project Load Error: ${err?.message || 'Invalid file'}`);
      }
      projOpen.value = '';
    });
    document.getElementById('btnCapture4K')?.addEventListener('click', () => void this.capture4KCinemaStill());
    document.getElementById('btnRecordTour')?.addEventListener('click', () => void this.toggleCinemaWalkthroughRecording());
    document.getElementById('btnOpenLocalModelsDir')?.addEventListener('click', () => {
      void this.getDesktopBridge()?.openCustomModelsFolder?.();
    });
    document.getElementById('btnRefreshLocalModels')?.addEventListener('click', () => {
      void this.syncLocalCustomModels(true);
    });

    // UE5 Cinema Look & Architectural Lens selectors
    (document.getElementById('selCinemaLook') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const look = (e.target as HTMLSelectElement).value as CinemaLookId;
      this.sunRig.setCinemaLook(look);
      this.renderHdriLibraryUI();
      this.toast(`🎬 UE5 Cinema Look → ${look.replace(/_/g, ' ').toUpperCase()}`);
    });
    (document.getElementById('selCameraLens') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const mm = parseInt((e.target as HTMLSelectElement).value, 10);
      this.setArchitecturalLens(mm);
    });

    // Interactive Walkthrough HUD Bar buttons
    document.getElementById('btnWtViewMode')?.addEventListener('click', () => {
      if (this.charController.active) {
        const fp = this.charController.toggleFirstPerson();
        this.toast(fp ? '👁 Switched to 1st-Person View [V]' : '🎥 Switched to 3rd-Person Over-the-Shoulder View [V]');
      }
    });
    document.getElementById('btnWtDoor')?.addEventListener('click', () => {
      const pos = this.charController.active ? this.charController.position : this.walkCam.position;
      const nearest = this.bpGen.getNearestDoor(pos, 5.5);
      if (nearest) {
        const opened = this.bpGen.toggleDoor(nearest);
        this.toast(`🚪 ${opened ? 'Opened' : 'Closed'} ${nearest.label}`);
      } else {
        this.toast('Walk closer to any door or glass slider to open/close it');
      }
    });
    document.getElementById('btnWtLights')?.addEventListener('click', () => this.toggleWalkthroughLights());
    document.getElementById('btnWtTime')?.addEventListener('click', () => this.cycleWalkthroughTimeOfDay());
    document.getElementById('btnWtCapture4K')?.addEventListener('click', () => void this.capture4KCinemaStill());
    document.getElementById('btnWtRecord')?.addEventListener('click', () => void this.toggleCinemaWalkthroughRecording());
    document.getElementById('btnUndo')?.addEventListener('click', () => void this.performUndo());
    document.getElementById('btnRedo')?.addEventListener('click', () => void this.performRedo());

    // Workflow mode tabs
    document.querySelectorAll<HTMLButtonElement>('.wf-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.wf-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        if (mode === 'game') {
          if (!this.charController.active) {
            void this.setPlayerTourMode(this.charSelector.selectedChar, true);
          } else {
            this.setGameViewMode(true);
          }
          return;
        }
        if (this.gameViewActive) {
          this.setGameViewMode(false);
        }
        if (mode !== 'horizons') {
          this.superDuperHorizons?.closeWorkspace();
        }
        if (mode === 'blueprint') {
          // Ensure Technical CAD sub-tab is shown (not Character Selector stretched to 100%!)
          document.querySelectorAll('.cad-pane-tab').forEach((b) => {
            b.classList.toggle('active', (b as HTMLElement).dataset.cadtab === 'cad');
          });
          document.getElementById('cadModelLibraryPane')?.classList.add('hidden');
          document.getElementById('cadCharacterPane')?.classList.add('hidden');
          document.getElementById('cadCameraDirectorPane')?.classList.add('hidden');
          document.getElementById('cadSpawnsPane')?.classList.add('hidden');
          document.getElementById('cadUvEditorPane')?.classList.add('hidden');
          document.getElementById('cadCloudNinePane')?.classList.add('hidden');
          document.getElementById('cadExportStudioPane')?.classList.add('hidden');
          this.setSplitView(true, 100);
          this.activateLeftTab('outliner');
        } else if (mode === 'baking') {
          // 🍞 THE BAKING ROOM: Split-View with UV Texture Editor on Left + Live 3D Viewport on Right!
          this.activateLeftTab('baking');
          this.setSplitView(true, 44);
          this.selectCadPaneTab('uv');
          if (!this.bakingSplashShown) {
            this.bakingSplashShown = true;
            this.showBakingRoomSplash(true);
          }
        } else if (mode === 'cloudnine') {
          this.superDuperHorizons?.closeWorkspace();
          // ☁️ CLOUD NINE: Master Environment, UE5 Volumetric Sky, Weather & Triple-AAA Post-Processing!
          this.setSplitView(true, 38);
          this.selectCadPaneTab('cloudnine');
          if (!this.cloudNineSplashShown) {
            this.cloudNineSplashShown = true;
            this.showCloudNineSplash(true);
          }
        } else if (mode === 'horizons') {
          // 🏔️ SUPER DUPER HORIZONS: Concentric Planetary Rings, Billboard Cards, HDRI/PNG Swapper & Live Camera View Box!
          this.setSplitView(true, 34);
          this.selectCadPaneTab('horizons');
          this.toast('🏔️ Super Duper Horizons Studio — rotate rings on Z, add transparent .PNG billboards & watch the Live Camera Box!');
        } else if (mode === 'export') {
          this.superDuperHorizons?.closeWorkspace();
          // 🚀 EXPORT STUDIO: Automated GitHub/Vercel Playable Game + Full Scene 3D Formats (.BLEND, .GLB, .OBJ, .STL, ZIP)
          this.setSplitView(true, 42);
          this.selectCadPaneTab('export');
        } else if (mode === 'split') {
          this.setSplitView(true, 42);
        } else {
          this.setSplitView(false);
        }
        if (mode === 'materials') this.activateLeftTab('materials');
        else if (mode === 'walkthrough') this.jumpToRoomStop(0);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.dock-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.activateLeftTab(btn.dataset.ltab || 'outliner'));
    });

    document.getElementById('outlinerSearch')?.addEventListener('input', () => this.renderOutlinerTree());

    document.querySelectorAll<HTMLButtonElement>('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeModelCategory = btn.dataset.cat || 'All';
        this.renderModelLibraryUI();
      });
    });

    // Architectural Project Preset (Villa Solis)
    const setProjChip = (activeId: string) => {
      ['btnLoad3Bed', 'btnLoad4BedDouble', 'btnLoadShopFitter'].forEach((id) => {
        document.getElementById(id)?.classList.toggle('active', id === activeId);
      });
    };
    const resetSceneForTemplate = () => {
      this.clearShopStudioLighting();
      this.clearAllEmissiveLights();
      this.lightPortalMeshNames.clear();
      this.superDuperPools?.clearAll();
      this.superDuperFlowerBeds?.clearAll();
      this.realGrassPainter?.clearAll();
      this.realGrassPainter?.setActive(false);
      this.superDuperMats?.closePie();
      this.superDuperSmartEdge?.closePie();
      this.clearSelection();
      this.historyMgr.clear();
      this.quickUndoStack = [];
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.scene.cleanCachedTextureBuffer();
    };
    document.getElementById('btnLoad3Bed')?.addEventListener('click', () => {
      setProjChip('btnLoad3Bed');
      this.isShopFitterScene = false;
      this.clearShopStudioLighting();
      void this.loadBlueprint(RESIDENTIAL_3BED_BLUEPRINT, true);
    });
    document.getElementById('btnLoad4BedDouble')?.addEventListener('click', () => {
      setProjChip('btnLoad4BedDouble');
      this.activeTemplateId = 'villa_solis';
      this.isShopFitterScene = false;
      this.setScenePreloader(15, 'Switching to Villa Solis', 'Preparing exterior residence, 3-plane estate terrain & horizons...');
      this.applyShopFitterStudioMode(false);
      resetSceneForTemplate();
      void this.loadBlenderBuildingFromUrl('/assets/buildings/villa_solis_default.glb', 'Villa Solis — Luxury Residence', undefined, true)
        .then(async () => {
          this.setScenePreloader(88, 'Restoring Villa Solis', 'Applying materials, horizons & 3-plane ground...');
          this.applyDefaultLowpolyManStyle();
          const restored = await this.tryRestoreDevDefaultScene('villa_solis');
          this.horizonBackdrop.setInfiniteHorizonEnabled(true);
          if (this.horizonBackdrop.currentPreset === 'off') {
            this.horizonBackdrop.setBackdropPreset('mountains');
          }
          this.initUnified3PlaneGround();
          for (const m of this.scene.meshes) {
            if (!m || m.isDisposed()) continue;
            if (
              m.name === 'MapNG_RealWorld_Terrain' ||
              m.name === 'GroundPlane2_OuterEstateCollar' ||
              m.name.startsWith('TerrainOuterCollar_') ||
              m.name === 'Horizon_Infinite_Ground_Skirt'
            ) {
              m.setEnabled(true);
              m.isVisible = true;
              m.isPickable = true;
              this.hiddenArchMeshNames.delete(m.name);
            }
          }
          this.renderOutlinerTree();
          await this.waitForGpuSceneReady(1800);
          this.toast(
            restored
              ? '🏛️ Loaded Villa Solis with your saved Dev Zone Default!'
              : '🏛️ Loaded fresh Villa Solis default scene (all 3 ground planes active)'
          );
        })
        .finally(() => this.hideScenePreloader());
    });
    document.getElementById('btnLoadShopFitter')?.addEventListener('click', () => {
      setProjChip('btnLoadShopFitter');
      this.activeTemplateId = 'shop_fitter';
      this.isShopFitterScene = true;
      this.setScenePreloader(15, 'Switching to Shop Fitter Studio', 'Preparing 1:1 retail interior & studio lighting...');
      resetSceneForTemplate();
      void this.loadBlenderBuildingFromUrl('/assets/buildings/shop_fitter_default.glb', 'Shop Fitter — Indoor Retail Studio', undefined, true)
        .then(async () => {
          this.setScenePreloader(88, 'Finalizing Shop Fitter Studio', 'Configuring studio lighting, interior shadows & saved defaults...');
          this.applyDefaultLowpolyManStyle();
          this.applyShopFitterStudioMode(true);
          const restored = await this.tryRestoreDevDefaultScene('shop_fitter');
          if (restored) {
            this.horizonBackdrop.setInfiniteHorizonEnabled(false);
            this.horizonBackdrop.setBackdropPreset('off');
            this.superDuperHorizons?.setAllRingsVisible(false);
            this.skyClouds.setEnabled(false);
            this.aerialHeroClouds.setEnabled(false);
          }
          this.charController?.refreshArchitectureCache();
          await this.waitForGpuSceneReady(1800);
          this.toast(
            restored
              ? '🏪 Loaded Shop Fitter Studio with your saved Dev Zone Default!'
              : '🏪 Shop Fitter Studio loaded (Next-Gen Studio Lighting • 3rd-Person Walkthrough Ready!)'
          );
        })
        .finally(() => this.hideScenePreloader());
    });

    // Exploded Axonometric Storey Button
    document.getElementById('btnExplodeStoreys')?.addEventListener('click', () => {
      this.explodedStoreys = !this.explodedStoreys;
      document.getElementById('btnExplodeStoreys')?.classList.toggle('active', this.explodedStoreys);
      this.bpGen.setExplodedView(this.explodedStoreys);
      this.matMgr.syncFurnitureForStoreyFilter(this.activeStorey, this.explodedStoreys, this.activeDesign.storeyHeightM);
      this.toast(this.explodedStoreys ? 'Exploded Multi-Storey Axonometric View ON' : 'Exploded View OFF');
    });

    // CAD .DXF & Native Binary .DWG -> Interactive 1:1 Metric 3D Vector Underlay Studio + Layer Picker + Precision Tracer!
    const dxfInput = document.getElementById('dxfUploadInput') as HTMLInputElement;
    dxfInput.addEventListener('change', async () => {
      const f = dxfInput.files?.[0];
      if (!f) return;
      try {
        this.setScenePreloader(
          25,
          `Loading CAD Vector Underlay "${f.name}"`,
          f.name.toLowerCase().endsWith('.dwg')
            ? 'Decoding native AutoCAD .DWG sheets, layers & 1:1 metric vectors...'
            : 'Parsing .DXF sheets, layers & 1:1 metric vectors...'
        );
        const baseY = this.terrainSystem?.isActive ? (this.terrainSystem.getHeightAt(0, 0) ?? 0) + 0.04 : 0.025;
        await this.cadUnderlay.loadCadFile(f, baseY);
        const fp = this.cadUnderlay.getActiveFootprintMeters();

        if (!this.terrainSystem?.isActive) {
          const plotW = Math.max(26, Math.ceil((fp.widthM + 16) / 2) * 2);
          const plotD = Math.max(26, Math.ceil((fp.depthM + 16) / 2) * 2);
          const cleanPlot = createEmptyPlotBlueprint({
            name: `${f.name.replace(/\.(dxf|dwg)$/i, '')} — CAD Plot`,
            widthM: plotW,
            depthM: plotD,
            groundMaterial: 'garden_lawn_pbr',
            showBoundary: true,
          });
          await this.loadBlueprint(cleanPlot, false, false, { keepCadUnderlay: true });
          this.cadUnderlay.rebuildUnderlayVisuals();
        } else {
          this.hideScenePreloader();
        }

        this.setSplitView(false);
        this.switchToOrbit();
        const span = Math.max(14, fp.widthM, fp.depthM);
        this.orbitCam.target.set(0, baseY, 0);
        this.orbitCam.radius = Math.max(18, span * 1.35);
        this.orbitCam.beta = 0.65;
        this.renderCadUnderlayPanel();
        document.getElementById('cadUnderlayPanel')?.classList.remove('hidden');
        this.toast(
          `📐 Loaded 1:1 CAD Underlay "${f.name}" (${fp.widthM}m × ${fp.depthM}m) — toggle layers & click 🧱 Wall / 🚪 Door / 🪟 Window to trace!`
        );
      } catch (err: any) {
        this.hideScenePreloader();
        this.toast(`CAD Import Error: ${err?.message || 'Could not parse DXF/DWG file'}`);
      }
      dxfInput.value = '';
    });

    // Direct Full Building Import (.GLB, .GLTF, or native SketchUp .SKP → Triple-AAA PBR!)
    const buildingGlbInput = document.getElementById('buildingGlbUploadInput') as HTMLInputElement | null;
    buildingGlbInput?.addEventListener('change', async () => {
      const f = buildingGlbInput.files?.[0];
      if (!f) return;
      const lower = f.name.toLowerCase();
      if (lower.endsWith('.dae')) {
        try {
          const dae = await importColladaFile(f, this.scene, this.sunRig.shadowGen);
          const groundY = this.terrainSystem?.isActive ? (this.terrainSystem.getHeightAt(0, 0) ?? 0) : 0;
          dae.root.position.y += groundY;
          this.sunRig.applyActiveShadingToMeshes(dae.meshes);
          this.charController?.refreshArchitectureCache();
          this.orbitCam.setTarget(new Vector3(0, dae.root.position.y + dae.heightM * 0.4, 0));
          this.orbitCam.radius = Math.max(18, Math.max(dae.widthM, dae.depthM) * 1.45);
          this.renderOutlinerTree();
          this.toast(`🏛️ Imported Collada (.DAE) Building "${f.name}" (${dae.widthM.toFixed(1)}m × ${dae.depthM.toFixed(1)}m × ${dae.heightM.toFixed(1)}m)`);
        } catch (err: any) {
          this.toast(`Collada (.DAE) Import Error: ${err?.message || 'Invalid DAE file'}`);
        }
        buildingGlbInput.value = '';
        return;
      }

      if (lower.endsWith('.skp')) {
        const desk = this.getDesktopBridge();
        if (!desk?.importSketchupFile) {
          this.toast('Direct .SKP import requires the Standalone Desktop Edition of Archviz Studio Pro.');
          buildingGlbInput.value = '';
          return;
        }
        const skpPath = desk.getPathForFile?.(f) || '';
        this.setScenePreloader(
          16,
          `Converting SketchUp "${f.name}"`,
          'Decoding native .SKP geometry, relinking textures & adapting Triple-AAA PBR shaders...'
        );
        try {
          const conv = await desk.importSketchupFile(skpPath, 'building');
          if (!conv.ok || !conv.glbUrl) {
            this.hideScenePreloader();
            this.toast(`SketchUp (.SKP) Import Error: ${conv.error || 'Conversion failed'}`);
          } else {
            setProjChip('');
            await this.loadBlenderBuildingFromUrl(conv.glbUrl, conv.name || f.name.replace(/\.skp$/i, ''));
          }
        } catch (err: any) {
          this.hideScenePreloader();
          this.toast(`SketchUp (.SKP) Import Error: ${err?.message || 'Conversion failed'}`);
        }
        buildingGlbInput.value = '';
        return;
      }

      const objUrl = URL.createObjectURL(f);
      try {
        setProjChip('');
        await this.loadBlenderBuildingFromUrl(objUrl, f.name.replace(/\.[^.]+$/, ''));
      } catch (err: any) {
        this.toast(`Building GLB Import Error: ${err?.message || 'Invalid GLB file'}`);
      } finally {
        setTimeout(() => URL.revokeObjectURL(objUrl), 10000);
      }
      buildingGlbInput.value = '';
    });

    const customInput = document.getElementById('customModelUploadInput') as HTMLInputElement;
    customInput.addEventListener('change', async () => {
      const f = customInput.files?.[0];
      if (!f) return;
      if (f.name.toLowerCase().endsWith('.dae')) {
        try {
          const dae = await importColladaFile(f, this.scene, this.sunRig.shadowGen);
          const groundY = this.terrainSystem?.isActive ? (this.terrainSystem.getHeightAt(0, 2.5) ?? 0) : 0;
          dae.root.position.set(dae.root.position.x, dae.root.position.y + groundY, dae.root.position.z + 2.5);
          this.sunRig.applyActiveShadingToMeshes(dae.meshes);
          this.renderOutlinerTree();
          this.toast(`📦 Imported Collada (.DAE) Mesh "${f.name}" (${dae.widthM.toFixed(1)}m × ${dae.depthM.toFixed(1)}m)`);
        } catch (err: any) {
          this.toast(`Collada (.DAE) Import Error: ${err?.message || 'Invalid DAE file'}`);
        }
        customInput.value = '';
        return;
      }

      if (f.name.toLowerCase().endsWith('.skp')) {
        await this.addModelFileToLibrary(f, true);
        customInput.value = '';
        return;
      }

      try {
        const s = this.activeStorey === 'all' ? 0 : this.activeStorey;
        const placed = await this.matMgr.importCustomModelFile(
          f,
          new Vector3(0, s * this.activeDesign.storeyHeightM + 0.1, 2.5),
          s,
          this.activeDesign.storeyHeightM
        );
        this.sunRig.registerInteriorShadowObject(placed.meshes, s);
        this.sunRig.applyActiveShadingToMeshes(placed.meshes);
        this.collapsedOutlinerGroups.delete('Furniture, Plants & Tech');
        this.setGizmoMode('select');
        this.selectFurnitureItem(placed);
        this.renderModelLibraryUI();
        this.syncBlueprintOverlayCanvas();
        this.renderOutlinerTree();
        this.recordUndoState();
        this.toast(`Imported "${f.name}" onto Level ${s}`);
      } catch {
        this.toast(`Could not import ${f.name} — export as .GLB, .OBJ, or .SKP.`);
      }
      customInput.value = '';
    });

    // Dedicated "+ Add .SKP / .GLB to Library" buttons in BOTH Left Dock & Split-Pane Model Library!
    ['libraryAddModelInput', 'cadLibraryAddModelInput'].forEach((inputId) => {
      const inp = document.getElementById(inputId) as HTMLInputElement | null;
      inp?.addEventListener('change', async () => {
        const f = inp.files?.[0];
        if (!f) return;
        await this.addModelFileToLibrary(f, false);
        inp.value = '';
      });
    });

    // Transform Gizmo & Snap
    document.getElementById('btnGizmoSelect')?.addEventListener('click', () => this.setGizmoMode('select'));
    document.getElementById('btnGizmoMove')?.addEventListener('click', () => this.setGizmoMode('move'));
    document.getElementById('btnGizmoRotate')?.addEventListener('click', () => this.setGizmoMode('rotate'));
    document.getElementById('btnGizmoScale')?.addEventListener('click', () => this.setGizmoMode('scale'));
    document.getElementById('btnToolCubeGrid')?.addEventListener('click', () => {
      this.setCubeGridMode(!this.cubeGrid.active);
    });
    document.getElementById('btnCgModeGrid')?.addEventListener('click', () => this.setCubeGridSubMode(false));
    document.getElementById('btnCgModeSelect')?.addEventListener('click', () => this.setCubeGridSubMode(true));
    document.getElementById('btnCgDone')?.addEventListener('click', () => this.setCubeGridMode(false));
    document.getElementById('btnCgPull')?.addEventListener('click', () => {
      if (this.cubeGrid.pull(1) === 0) this.toast('Drag on any floor or wall face first, then click Pull [E]!');
    });
    document.getElementById('btnCgPush')?.addEventListener('click', () => {
      if (this.cubeGrid.push(1) === 0) this.toast('Select a face on a CubeGrid block, then click Push / Carve [Q]!');
    });
    document.getElementById('btnCgHollowRoom')?.addEventListener('click', () => {
      if (this.cubeGrid.stampHollowRoom(this.cubeGrid.wallHeightM) === 0) {
        this.toast('Drag a floor rectangle (e.g. 5m × 4m) first, then click Hollow Room!');
      } else {
        this.toast('🏠 Stamped 3.0m Hollow Room — drag on any wall face & press [Q] to carve doors/windows!');
      }
    });
    document.getElementById('btnCgStairs')?.addEventListener('click', () => {
      if (this.cubeGrid.stampStairs() === 0) {
        this.toast('Drag a floor rectangle first, then click Stairs!');
      } else {
        this.toast('🪜 Stamped walkable CubeGrid Staircase!');
      }
    });
    document.getElementById('btnCgPaint')?.addEventListener('click', () => {
      const n = this.cubeGrid.paintSelection();
      this.toast(n > 0 ? `🎨 Painted ${n} CubeGrid cell(s)!` : 'Select an existing CubeGrid face first to paint it.');
    });
    document.getElementById('btnCgUndo')?.addEventListener('click', () => {
      if (this.cubeGrid.undo()) this.toast('CubeGrid Undo');
    });
    document.getElementById('btnCgRedo')?.addEventListener('click', () => {
      if (this.cubeGrid.redo()) this.toast('CubeGrid Redo');
    });
    document.getElementById('btnCgClear')?.addEventListener('click', () => {
      this.cubeGrid.clearAll();
      this.toast('Cleared all CubeGrid blocks');
    });
    document.querySelectorAll<HTMLButtonElement>('.cg-grid-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = parseFloat(btn.dataset.cgstep || '0.5');
        this.cubeGrid.setGridSize(val);
      });
    });
    document.querySelectorAll<HTMLButtonElement>('.cg-depth-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = parseFloat(btn.dataset.cgdepth || '0.5');
        this.cubeGrid.setPushPullDepth(val);
      });
    });
    document.getElementById('btnCgDepthMinus')?.addEventListener('click', () => this.cubeGrid.stepPushPullDepth(-1));
    document.getElementById('btnCgDepthPlus')?.addEventListener('click', () => this.cubeGrid.stepPushPullDepth(1));
    (document.getElementById('selCgMaterial') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      this.cubeGrid.setMaterialId((e.target as HTMLSelectElement).value);
    });
    document.getElementById('btnCgCarveWindow')?.addEventListener('click', () => {
      const winId = (document.getElementById('selCgWindow') as HTMLSelectElement | null)?.value || 'skp_win_panoramic_3panel';
      void this.carveAndInsertCubeGridOpening('window', winId);
    });
    document.getElementById('btnCgCarveDoor')?.addEventListener('click', () => {
      const doorId = (document.getElementById('selCgDoor') as HTMLSelectElement | null)?.value || 'skp_door_modern_wood';
      void this.carveAndInsertCubeGridOpening('door', doorId);
    });
    document.getElementById('btnSnapToggle')?.addEventListener('click', () => {
      this.snapEnabled = !this.snapEnabled;
      const btn = document.getElementById('btnSnapToggle');
      const modeSel = document.getElementById('snapModeSelect') as HTMLSelectElement | null;
      if (this.snapEnabled && this.snapMode === 'none') {
        this.snapMode = 'both';
        if (modeSel) modeSel.value = 'both';
      } else if (!this.snapEnabled && modeSel) {
        modeSel.value = 'none';
      }
      if (btn) {
        btn.textContent = this.snapEnabled ? '🧲 Snap' : '🧲 Off';
        btn.classList.toggle('active', this.snapEnabled);
      }
      this.applySnapToGizmos();
      this.syncBlueprintOverlayCanvas();
    });
    (document.getElementById('snapModeSelect') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const val = (e.target as HTMLSelectElement).value as 'both' | 'grid' | 'vertices' | 'none';
      this.snapMode = val;
      this.snapEnabled = val !== 'none';
      const btn = document.getElementById('btnSnapToggle');
      if (btn) {
        btn.textContent = this.snapEnabled ? '🧲 Snap' : '🧲 Off';
        btn.classList.toggle('active', this.snapEnabled);
      }
      this.applySnapToGizmos();
      this.syncBlueprintOverlayCanvas();
      this.toast(`🧲 Snap Mode: ${val === 'both' ? 'Grid + Object Vertices' : val === 'grid' ? 'Grid Only' : val === 'vertices' ? 'Object Vertices Only' : 'OFF'}`);
    });
    (document.getElementById('snapGridSelect') as HTMLSelectElement).addEventListener('change', (e) => {
      this.snapGridM = parseFloat((e.target as HTMLSelectElement).value);
      this.applySnapToGizmos();
      this.syncBlueprintOverlayCanvas();
    });
    document.getElementById('btnFrameSelection')?.addEventListener('click', () => this.frameSelectionOrScene());

    document.getElementById('btnToolMeasure')?.addEventListener('click', () => {
      this.measureMode = !this.measureMode;
      this.measureStart = null;
      document.getElementById('btnToolMeasure')?.classList.toggle('active', this.measureMode);
    });
    document.getElementById('btnToolDollhouse')?.addEventListener('click', () => {
      this.dollhouseActive = !this.dollhouseActive;
      this.bpGen.setDollhouseMode(this.dollhouseActive);
      document.getElementById('btnToolDollhouse')?.classList.toggle('active', this.dollhouseActive);
    });

    // Ortho & Projection
    document.querySelectorAll<HTMLButtonElement>('.ortho-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = btn.dataset.snap as OrthoSnapView;
        this.navGizmo.snapTo(snap, snap !== 'iso');
      });
    });
    document.getElementById('btnToggleOrtho')?.addEventListener('click', () => {
      this.switchToOrbit();
      const ortho = this.navGizmo.toggleProjection();
      const btn = document.getElementById('btnToggleOrtho');
      if (btn) {
        btn.textContent = ortho ? 'Ortho' : 'Persp';
        btn.classList.toggle('active', ortho);
      }
    });

    // Selected Material & Texture Inspector bindings
    document.getElementById('btnInspNewBlankMat')?.addEventListener('click', () => {
      const targets: AbstractMesh[] = [];
      const addFromNode = (n: Node | null) => {
        if (!n) return;
        if (n instanceof AbstractMesh && n.getTotalVertices() > 0) targets.push(n);
        else if (n instanceof TransformNode) {
          for (const cm of n.getChildMeshes(false)) {
            if (cm.getTotalVertices() > 0) targets.push(cm);
          }
        }
      };
      if (this.multiSelectedNodes.length > 0) {
        for (const n of this.multiSelectedNodes) addFromNode(n);
      } else if (this.selectedFurniture) {
        for (const m of this.selectedFurniture.meshes) addFromNode(m);
      } else {
        addFromNode(this.selectedNode);
      }
      if (targets.length === 0) {
        this.toast('Select any 3D object or surface first to assign a New Blank Material!');
        return;
      }
      const prevMats = targets.map((m) => ({
        mesh: m,
        mat: m.material,
        sdInst: this.superDuperMats.getMeshInstance(m),
      }));
      const blankMat = new PBRMaterial(`CustomBlankPBR_${Date.now()}`, this.scene);
      blankMat.albedoColor = Color3.White();
      blankMat.albedoTexture = null;
      blankMat.bumpTexture = null;
      blankMat.metallicTexture = null;
      blankMat.roughness = 0.55;
      blankMat.metallic = 0.0;
      blankMat.environmentIntensity = 0.85;
      blankMat.enableSpecularAntiAliasing = true;
      blankMat.maxSimultaneousLights = 5;
      blankMat.backFaceCulling = false;
      for (const m of targets) {
        this.superDuperMats?.unregisterMesh(m);
        delete this.meshMaterialOverrides[m.name];
        m.material = blankMat;
        if (m.metadata?.groundZone === 'outer_collar') {
          this.terrainSystem.applyMaterialToOuterCollar(blankMat);
        }
      }
      this.superDuperMats?.closePie();
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: 'New Blank Material',
        undo: () => {
          for (const entry of prevMats) {
            if (entry.sdInst) this.superDuperMats.restoreMeshInstance(entry.mesh, entry.sdInst);
            else entry.mesh.material = entry.mat;
          }
          this.syncSelectedInspectors();
        },
        redo: () => {
          for (const m of targets) {
            this.superDuperMats?.unregisterMesh(m);
            m.material = blankMat;
          }
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast('✨ Assigned New Blank PBR Material — all 3 texture slots (Diffuse, Normal, Roughness) are empty & ready to load!');
    });

    // 💾 Save / Export Diffuse Image Texture as PNG via Blob URL (100% reliable in Electron & WebGPU!)
    document.getElementById('btnInspSaveDiffuse')?.addEventListener('click', async () => {
      const mat = this.getSelectedPrimaryMaterial();
      const tex = mat?.albedoTexture instanceof Texture ? mat.albedoTexture : null;
      if (!tex) {
        this.toast('No Diffuse image texture on the selected object to export.');
        return;
      }
      const dataUrl = await this.extractTextureDataUrl(tex);
      if (!dataUrl) {
        this.toast('Could not extract Diffuse texture pixels.');
        return;
      }
      const baseName = (this.selectedNode?.name || tex.name || 'diffuse_texture').replace(/[^a-zA-Z0-9_-]/g, '_');
      try {
        const resp = await fetch(dataUrl);
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = `${baseName}_diffuse.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
        this.toast(`💾 Saved "${baseName}_diffuse.png" — edit it and click the Diffuse box above to upload your updated texture!`);
      } catch {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${baseName}_diffuse.png`;
        a.click();
      }
    });

    document.getElementById('btnInspClearTexSlots')?.addEventListener('click', () => {
      const mat = this.getSelectedPrimaryMaterial();
      if (!mat) return;
      const prevDiff = mat.albedoTexture;
      const prevBump = mat.bumpTexture;
      const prevRough = mat.metallicTexture;
      mat.albedoTexture = null;
      mat.bumpTexture = null;
      mat.metallicTexture = null;
      this.syncSelectedInspectors();
      this.quickUndoStack.push({
        label: 'Clear Texture Slots',
        undo: () => {
          mat.albedoTexture = prevDiff;
          mat.bumpTexture = prevBump;
          mat.metallicTexture = prevRough;
          this.syncSelectedInspectors();
        },
        redo: () => {
          mat.albedoTexture = null;
          mat.bumpTexture = null;
          mat.metallicTexture = null;
          this.syncSelectedInspectors();
        },
      });
      this.quickRedoStack = [];
      this.syncUndoRedoButtons();
      this.toast('✕ Cleared Diffuse, Normal & Roughness slots — click any slot to upload new maps.');
    });

    (document.getElementById('inspMatSwap') as HTMLSelectElement).addEventListener('change', (e) => {
      const matId = (e.target as HTMLSelectElement).value;
      if (!matId) return;
      const targets: AbstractMesh[] = [];
      if (this.multiSelectedNodes.length > 0) {
        for (const n of this.multiSelectedNodes) {
          if (n instanceof AbstractMesh && !n.isDisposed()) targets.push(n);
        }
      } else if (this.selectedNode instanceof AbstractMesh) {
        targets.push(this.selectedNode);
      } else if (this.selectedFurniture) {
        for (const m of this.selectedFurniture.meshes) {
          if (!m.isDisposed()) targets.push(m);
        }
      }
      for (const m of targets) {
        this.superDuperMats?.unregisterMesh(m);
        this.matMgr.applyMaterialToMesh(m, matId);
        this.meshMaterialOverrides[m.name] = matId;
        if (m.metadata?.groundZone === 'outer_collar' && m.material instanceof PBRMaterial) {
          this.terrainSystem.applyMaterialToOuterCollar(m.material);
        }
      }
      this.superDuperMats?.closePie();
      this.syncSelectedInspectors();
      this.recordUndoState();
      (e.target as HTMLSelectElement).value = '';
    });

    // Helper: collect all unique PBRMaterials across single selection or multi-selected Material Group!
    const getSelectedPbrMaterials = (): PBRMaterial[] => {
      const mats = new Set<PBRMaterial>();
      for (const n of this.multiSelectedNodes) {
        if (n instanceof AbstractMesh && n.material instanceof PBRMaterial) mats.add(n.material);
      }
      if (mats.size === 0) {
        const primary = this.getSelectedPrimaryMaterial();
        if (primary) mats.add(primary);
      }
      return Array.from(mats);
    };

    (document.getElementById('inspAlbedoColor') as HTMLInputElement).addEventListener('input', (e) => {
      const col = Color3.FromHexString((e.target as HTMLInputElement).value);
      for (const mat of getSelectedPbrMaterials()) mat.albedoColor = col.clone();
    });

    const bindRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (!el) return;
      const vEl = document.getElementById(valId);
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        if (vEl) vEl.textContent = fmt(v);
        apply(v);
      });
    };

    bindRange('slInspRough', 'valInspRough', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) mat.roughness = v;
    });
    bindRange('slInspMetal', 'valInspMetal', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) mat.metallic = v;
    });

    bindRange('slInspClearcoat', 'valInspClearcoat', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) {
        mat.clearCoat.isEnabled = v > 0.01;
        mat.clearCoat.intensity = v;
        if (v > 0.01 && !mat.clearCoat.indexOfRefraction) mat.clearCoat.indexOfRefraction = 1.5;
      }
    });
    bindRange('slInspClearcoatRough', 'valInspClearcoatRough', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) {
        mat.clearCoat.roughness = v;
        if (mat.clearCoat.intensity > 0.01) mat.clearCoat.isEnabled = true;
      }
    });
    bindRange('slInspSpecF0', 'valInspSpecF0', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) {
        mat.metallicF0Factor = v;
        mat.directIntensity = Math.max(0.75, Math.min(1.6, 0.85 + v * 0.35));
      }
    });
    bindRange('slInspEnvRefl', 'valInspEnvRefl', (v) => `${v.toFixed(2)}×`, (v) => {
      for (const mat of getSelectedPbrMaterials()) {
        mat.environmentIntensity = v;
      }
    });
    document.querySelectorAll<HTMLElement>('.finish-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.getAttribute('data-finish');
        const mats = getSelectedPbrMaterials();
        if (!preset || mats.length === 0) return;
        const cfg: Record<string, { rough: number; metal: number; cc: number; ccRough: number; f0: number; env: number; label: string }> = {
          matte:   { rough: 0.86, metal: 0.0,  cc: 0.0,  ccRough: 0.35, f0: 0.35, env: 0.72, label: 'Matte Finish' },
          satin:   { rough: 0.42, metal: 0.02, cc: 0.28, ccRough: 0.22, f0: 0.65, env: 1.15, label: 'Satin Sheen' },
          plastic: { rough: 0.14, metal: 0.0,  cc: 0.96, ccRough: 0.05, f0: 1.15, env: 1.65, label: '✨ Glossy Plastic (ABS/Acrylic)' },
          lacquer: { rough: 0.05, metal: 0.04, cc: 1.0,  ccRough: 0.02, f0: 1.45, env: 2.10, label: '💎 High-Gloss Lacquer' },
        };
        const p = cfg[preset];
        if (!p) return;
        for (const mat of mats) {
          mat.roughness = p.rough;
          mat.metallic = p.metal;
          mat.clearCoat.isEnabled = p.cc > 0.01;
          mat.clearCoat.intensity = p.cc;
          mat.clearCoat.roughness = p.ccRough;
          mat.clearCoat.indexOfRefraction = 1.52;
          mat.metallicF0Factor = p.f0;
          mat.environmentIntensity = p.env;
          mat.enableSpecularAntiAliasing = true;
        }
        this.syncSelectedInspectors();
        this.toast(`Applied ${p.label} to selected surface!`);
      });
    });
    bindRange('slInspBump', 'valInspBump', (v) => v.toFixed(2), (v) => {
      for (const mat of getSelectedPbrMaterials()) {
        if (mat.bumpTexture) mat.bumpTexture.level = v;
      }
    });
    // Next-Gen UE5 Macro Anti-Tiling Detail Map (breaks up distance/aerial repetition while keeping 3rd-person close-up clarity 100% sharp!)
    bindRange('slInspAntiTile', 'valInspAntiTile', (v) => `${Math.round(v * 100)}%`, (v) => {
      const mats = getSelectedPbrMaterials();
      if (mats.length === 0) return;
      if (v <= 0.01) {
        for (const mat of mats) {
          mat.detailMap.isEnabled = false;
          mat.detailMap.diffuseBlendLevel = 0;
          mat.detailMap.roughnessBlendLevel = 0;
        }
        return;
      }
      if (!this.macroAntiTileTex) {
        const S = 512;
        const dt = new DynamicTexture('UE5_MacroAntiTile_fBm', { width: S, height: S }, this.scene, true);
        const ctx = dt.getContext() as unknown as CanvasRenderingContext2D;
        const img = ctx.createImageData(S, S);
        const hash2 = (ix: number, iy: number, per: number, sd: number) => {
          const wx = ((ix % per) + per) % per;
          const wy = ((iy % per) + per) % per;
          const q = Math.sin(wx * 127.1 + wy * 311.7 + sd * 73.1) * 43758.5453;
          return q - Math.floor(q);
        };
        const vN = (u: number, vv: number, per: number, sd: number) => {
          const x = u * per, y = vv * per;
          const ix = Math.floor(x), iy = Math.floor(y);
          const fx = x - ix, fy = y - iy;
          const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
          const a = hash2(ix, iy, per, sd), b = hash2(ix + 1, iy, per, sd);
          const c = hash2(ix, iy + 1, per, sd), d = hash2(ix + 1, iy + 1, per, sd);
          return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
        };
        for (let y = 0; y < S; y++) {
          const vv = y / S;
          for (let x = 0; x < S; x++) {
            const u = x / S;
            const n =
              vN(u, vv, 3, 1) * 0.50 +
              vN(u, vv, 7, 2) * 0.32 +
              vN(u, vv, 17, 3) * 0.18;
            // Exact sRGB-to-Linear neutral value is 0.5^(1/2.2)*255 = 186 (so 2.0 * linear(186) = 1.000 — ZERO darkening!)
            const lum = Math.max(156, Math.min(216, Math.round(186 + (n - 0.5) * 56)));
            const idx = (y * S + x) * 4;
            img.data[idx] = lum;       // R: zero-darkening macro diffuse breakup
            img.data[idx + 1] = 128;   // G: neutral
            img.data[idx + 2] = Math.max(96, Math.min(160, Math.round(128 + (n - 0.5) * 52))); // B: subtle macro roughness breakup
            img.data[idx + 3] = 255;   // A: strictly opaque
          }
        }
        ctx.putImageData(img, 0, 0);
        dt.wrapU = Texture.WRAP_ADDRESSMODE;
        dt.wrapV = Texture.WRAP_ADDRESSMODE;
        dt.anisotropicFilteringLevel = 4;
        dt.update(true);
        this.macroAntiTileTex = dt;
      }
      // Scale macro breakup at an irrational 0.237x ratio of the material's own UV scale so it works identically on ALL meshes & ground planes!
      const refMat = mats[0];
      const baseU = refMat.albedoTexture instanceof Texture ? Math.abs(refMat.albedoTexture.uScale) || 1.0 : 1.0;
      const baseV = refMat.albedoTexture instanceof Texture ? Math.abs(refMat.albedoTexture.vScale) || 1.0 : 1.0;
      this.macroAntiTileTex.uScale = Math.max(0.18, baseU * 0.237);
      this.macroAntiTileTex.vScale = Math.max(0.18, baseV * 0.237);
      for (const mat of mats) {
        mat.detailMap.texture = this.macroAntiTileTex;
        mat.detailMap.isEnabled = true;
        mat.detailMap.diffuseBlendLevel = v * 0.42;
        mat.detailMap.roughnessBlendLevel = v * 0.35;
        mat.detailMap.bumpLevel = 0.0;
      }
    });
    // Custom PBR Texture Map Uploaders (Diffuse / Normal / Roughness) directly from Material Inspector!
    const bindTexUpload = (inputId: string, slot: 'diffuse' | 'normal' | 'rough') => {
      const inp = document.getElementById(inputId) as HTMLInputElement | null;
      inp?.addEventListener('change', () => {
        const f = inp.files?.[0];
        const mat = this.getSelectedPrimaryMaterial();
        if (!f || !mat) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = reader.result as string;
          const tex = new Texture(dataUrl, this.scene);
          tex.name = f.name;
          tex.anisotropicFilteringLevel = 8;
          const curScale = mat.albedoTexture instanceof Texture ? mat.albedoTexture.uScale : 1.0;
          tex.uScale = curScale;
          tex.vScale = curScale;
          if (slot === 'diffuse') {
            mat.albedoTexture = tex;
            mat.albedoColor = Color3.White();
          } else if (slot === 'normal') {
            mat.bumpTexture = tex;
            mat.bumpTexture.level = 0.85;
          } else {
            mat.metallicTexture = tex;
            mat.useRoughnessFromMetallicTextureGreen = true;
            mat.useRoughnessFromMetallicTextureAlpha = false;
            mat.useMetallnessFromMetallicTextureBlue = false;
          }
          this.syncSelectedInspectors();
          this.toast(`Loaded custom ${slot.toUpperCase()} texture "${f.name}"`);
        };
        reader.readAsDataURL(f);
        inp.value = '';
      });
    };
    bindTexUpload('inspTexUploadDiffuse', 'diffuse');
    bindTexUpload('inspTexUploadNormal', 'normal');
    bindTexUpload('inspTexUploadRough', 'rough');

    bindRange('slInspUv', 'valInspUv', (v) => `${v.toFixed(2)}×`, (v) => {
      const primary = this.getSelectedPrimaryMaterial();
      // If Sculptable Plot Terrain is using the 2-layer paint splat canvas, update splat UV scale;
      // otherwise (Crisp 2K Grass, Mown Grass, Soil, Concrete, etc.), scale the material's textures directly!
      if (
        this.selectedNode &&
        this.terrainSystem?.terrainMesh &&
        this.selectedNode === this.terrainSystem.terrainMesh &&
        primary?.name === 'MapNG_Terrain_PBR'
      ) {
        this.terrainSystem.setLayerUvScales(v, this.terrainSystem.uvScaleB, this.terrainSystem.blendSoftness);
        return;
      }
      const mats = getSelectedPbrMaterials();
      if (mats.length === 0) return;
      const isInnerTerrain = Boolean(
        this.selectedNode instanceof AbstractMesh && this.selectedNode.metadata?.groundZone === 'inner_sculpt'
      );
      for (const mat of mats) {
        for (const t of [mat.albedoTexture, mat.bumpTexture, mat.metallicTexture]) {
          if (t instanceof Texture) {
            t.wrapU = Texture.WRAP_ADDRESSMODE;
            t.wrapV = Texture.WRAP_ADDRESSMODE;
            t.uScale = v;
            t.vScale = isInnerTerrain ? -Math.abs(v) : v;
          }
        }
      }
    });

    // Selected IES Light Inspector bindings
    bindRange('slIesInt', 'valIesInt', (v) => String(Math.round(v)), (v) => {
      if (this.selectedIesLight) {
        this.iesSystem.updateLightParams(this.selectedIesLight.uid, v, this.selectedIesLight.kelvin, this.selectedIesLight.angleDeg);
      }
    });
    bindRange('slIesKelvin', 'valIesKelvin', (v) => `${Math.round(v)}K`, (v) => {
      if (this.selectedIesLight) {
        this.iesSystem.updateLightParams(this.selectedIesLight.uid, this.selectedIesLight.intensity, v, this.selectedIesLight.angleDeg);
      }
    });
    bindRange('slIesAngle', 'valIesAngle', (v) => `${Math.round(v)}°`, (v) => {
      if (this.selectedIesLight) {
        this.iesSystem.updateLightParams(this.selectedIesLight.uid, this.selectedIesLight.intensity, this.selectedIesLight.kelvin, v);
      }
    });

    // Raytracing & GI Method Controls
    (document.getElementById('selGiMethod') as HTMLSelectElement).addEventListener('change', (e) => {
      const method = (e.target as HTMLSelectElement).value as GiMethodId;
      const { enableBakedGi } = this.sunRig.setGiMethod(method);
      (document.getElementById('togBakedGi') as HTMLInputElement).checked = enableBakedGi;
      (document.getElementById('togSsao') as HTMLInputElement).checked = this.sunRig.ssaoEnabled;
      (document.getElementById('togSsr') as HTMLInputElement).checked = this.sunRig.ssrEnabled;
      if (this.activeResult) {
        if (enableBakedGi) {
          this.bakingEngine.quickBakeIfNeeded(this.activeResult.bakeableMeshes, this.activeDesign);
          this.syncBakedLightmapToUvEditor(true);
        }
        this.bakingEngine.setBakedGiVisible(enableBakedGi, this.activeResult.bakeableMeshes);
        this.sunRig.ensureSceneMaterialsLightLimit(5);
      }
      this.refreshGuidedBakingUI();
      this.toast(`Raytracing / GI Method switched to ${method.toUpperCase()}`);
    });

    (document.getElementById('togBakedGi') as HTMLInputElement).addEventListener('change', (e) => {
      const enabled = (e.target as HTMLInputElement).checked;
      if (this.activeResult) {
        if (enabled) {
          this.bakingEngine.quickBakeIfNeeded(this.activeResult.bakeableMeshes, this.activeDesign);
          this.syncBakedLightmapToUvEditor(true);
        }
        this.bakingEngine.setBakedGiVisible(enabled, this.activeResult.bakeableMeshes);
        this.sunRig.ensureSceneMaterialsLightLimit(5);
        this.refreshGuidedBakingUI();
      }
    });
    (document.getElementById('togSsao') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.setSsaoEnabled((e.target as HTMLInputElement).checked);
    });
    (document.getElementById('togSsr') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.setSsrEnabled((e.target as HTMLInputElement).checked);
    });
    const syncDofFromUi = () => {
      const on = (document.getElementById('togDof') as HTMLInputElement | null)?.checked ?? false;
      const auto = (document.getElementById('togDofAuto') as HTMLInputElement | null)?.checked ?? true;
      const dist = Number((document.getElementById('slDofFocus') as HTMLInputElement | null)?.value ?? 12);
      const fstop = Number((document.getElementById('slDofFstop') as HTMLInputElement | null)?.value ?? 2.8);
      const focal = Number((document.getElementById('slDofFocal') as HTMLInputElement | null)?.value ?? 50);
      const vd = document.getElementById('valDofFocus'); if (vd) vd.textContent = `${dist.toFixed(1)} m`;
      const vf = document.getElementById('valDofFstop'); if (vf) vf.textContent = `f/${fstop.toFixed(1)}`;
      const vfl = document.getElementById('valDofFocal'); if (vfl) vfl.textContent = `${Math.round(focal)} mm`;
      this.sunRig.setDepthOfField(on, { focusDistanceM: dist, fStop: fstop, focalLengthMm: focal, autoFocus: auto });
    };
    document.getElementById('togDof')?.addEventListener('change', syncDofFromUi);
    document.getElementById('togDofAuto')?.addEventListener('change', syncDofFromUi);
    document.getElementById('slDofFocus')?.addEventListener('input', () => {
      const autoEl = document.getElementById('togDofAuto') as HTMLInputElement | null;
      if (autoEl) autoEl.checked = false;
      syncDofFromUi();
    });
    document.getElementById('slDofFstop')?.addEventListener('input', syncDofFromUi);
    document.getElementById('slDofFocal')?.addEventListener('input', syncDofFromUi);

    bindRange('slSsaoStr', 'valSsaoStr', (v) => v.toFixed(2), (v) => {
      this.sunRig.updateSsaoParams(v, this.sunRig.ssaoRadius);
    });
    bindRange('slSsrStr', 'valSsrStr', (v) => v.toFixed(2), (v) => {
      this.sunRig.setSsrStrength(v);
    });

    // Industry-Standard AAA Shadow Settings
    (document.getElementById('togShadows') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.setSoftShadows((e.target as HTMLInputElement).checked);
    });
    (document.getElementById('togPcss') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.rebuildShadows(this.sunRig.shadowResolution, (e.target as HTMLInputElement).checked);
    });
    (document.getElementById('selShadowRes') as HTMLSelectElement).addEventListener('change', (e) => {
      const res = parseInt((e.target as HTMLSelectElement).value, 10);
      this.sunRig.rebuildShadows(res, this.sunRig.shadowPcssEnabled);
      this.toast(`Shadow Map Resolution set to ${res}×${res} px`);
    });
    bindRange('slShadowDark', 'valShadowDark', (v) => `${Math.round(v)}%`, (v) => {
      // Intuitive direction: left (15%) = soft/light shadows, right (100%) = deepest crisp shadows!
      this.sunRig.setShadowDarkness(Math.max(0, Math.min(0.85, 1 - v / 100)));
    });

    // 3D Viewport Shading Mode Switcher (Rendered / Material / Clay / Wireframe)
    document.querySelectorAll<HTMLButtonElement>('.shading-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = (btn.dataset.shading || 'rendered') as ViewportShadingMode;
        document.querySelectorAll('.shading-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.sunRig.setViewportShadingMode(mode);
        this.toast(`3D Viewport Shading: ${mode.toUpperCase()}`);
      });
    });

    // Exterior Trees & Wind System (ONLY architectural trees — strictly excludes buildings, garage, patio & pool!)
    document.getElementById('btnPopulateFoliage')?.addEventListener('click', async () => {
      this.toast('Populating Architectural Estate Trees (clear of buildings & garage)...');
      await this.foliageSystem.populateAroundFootprint(
        this.activeDesign.widthM,
        this.activeDesign.depthM,
        this.activeDesign.hasPool,
        Boolean(this.activeDesign.hasGarage)
      );
      this.sunRig.applyActiveShadingToMeshes(this.foliageSystem.root.getChildMeshes());
      (document.getElementById('togFoliage') as HTMLInputElement).checked = true;
      this.foliageSystem.setVisible(true);
      this.toast('Estate Trees Populated with Crisp Alpha-Clipped Leaves & Wind!');
    });
    document.getElementById('btnClearFoliage')?.addEventListener('click', () => {
      this.foliageSystem.clear();
      this.toast('Cleared auto-populated exterior landscaping');
    });
    (document.getElementById('togFoliage') as HTMLInputElement).addEventListener('change', (e) => {
      this.foliageSystem.setVisible((e.target as HTMLInputElement).checked);
    });
    bindRange('slWindSpd', 'valWindSpd', (v) => `${v.toFixed(2)}×`, (v) => {
      this.foliageSystem.windSpeed = v;
    });

    // Guided Baking & Export
    document.getElementById('btnGuidedNextAction')?.addEventListener('click', () => {
      void this.executeBakingStep(this.bakingEngine.getNextRecommendedStep().step);
    });
    const runFullBake = async () => {
      this.activateLeftTab('baking');
      await this.executeBakingStep(4);
    };
    document.getElementById('btnRunFullAutoBake')?.addEventListener('click', () => void runFullBake());
    document.getElementById('btnAutoBakeAll')?.addEventListener('click', () => void runFullBake());
    document.getElementById('btnExportSteynCity')?.addEventListener('click', () => {
      this.setSplitView(true, 42);
      this.selectCadPaneTab('export');
      this.toast('🚀 Opened Export Studio — Dial in Vercel/GitHub Playable Game or Full Scene 3D Model Export!');
    });

    // Selection Quick Bar
    document.getElementById('btnSelFocus')?.addEventListener('click', () => this.frameSelectionOrScene());
    document.getElementById('btnSelRotL')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.rotation.y -= Math.PI / 12;
        this.syncBlueprintOverlayCanvas();
        this.recordUndoState();
      }
    });
    document.getElementById('btnSelRotR')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.rotation.y += Math.PI / 12;
        this.syncBlueprintOverlayCanvas();
        this.recordUndoState();
      }
    });
    document.getElementById('btnSelScaleUp')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.scaling.scaleInPlace(1.1);
        this.recordUndoState();
      }
    });
    document.getElementById('btnSelScaleDown')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.scaling.scaleInPlace(0.9);
        this.recordUndoState();
      }
    });
    document.getElementById('btnSelDelete')?.addEventListener('click', () => this.deleteSelected());

    // Bottom Camera Controls & Interactive Tour Minimap
    document.getElementById('btnCamOrbit')?.addEventListener('click', () => this.switchToOrbit());
    document.getElementById('btnCamWalk')?.addEventListener('click', () => {
      this.autoTourPlaying = false;
      this.usePlayerInTour = false;
      this.charSelector.setPlayerTourActive(false);
      this.charController.deactivate();
      document.getElementById('btnCamPlayer')?.classList.remove('active');
      document.getElementById('btnWtViewMode')?.classList.add('hidden');
      this.jumpToRoomStop(0);
    });
    document.getElementById('btnCamPlayer')?.addEventListener('click', () => {
      const next = !this.charController.active;
      void this.setPlayerTourMode(this.charSelector.selectedChar, next);
    });
    document.getElementById('btnToggleMinimap')?.addEventListener('click', () => {
      this.setMinimapVisible(!this.minimapVisible);
    });
    document.getElementById('btnCloseMinimap')?.addEventListener('click', () => {
      this.setMinimapVisible(false);
    });
    document.getElementById('btnTourPlayPause')?.addEventListener('click', () => {
      this.autoTourPlaying = !this.autoTourPlaying;
      if (this.autoTourPlaying) {
        this.camDirector.stopSpline();
        if (this.charController.active) {
          this.usePlayerInTour = false;
          this.charSelector.setPlayerTourActive(false);
          this.charController.deactivate();
        }
        this.setGameViewMode(true);
        this.orbitCam.detachControl();
        this.scene.activeCamera = this.walkCam;
        this.walkCam.attachControl(this.canvas, true);
      }
      const btn = document.getElementById('btnTourPlayPause');
      if (btn) btn.textContent = this.autoTourPlaying ? '⏸ Pause Tour' : '▶ Auto Tour';
    });

    // Dedicated Game View Top Bar & Controls Modal Wiring!
    const openControlsModal = () => {
      document.getElementById('controlsModal')?.classList.remove('hidden');
    };
    const closeControlsModal = () => {
      document.getElementById('controlsModal')?.classList.add('hidden');
    };
    document.getElementById('btnShowControls')?.addEventListener('click', openControlsModal);

    // Developer Zone Modal — Per-Template Default / Startup Scene Manager (Villa Solis & Shop Fitter)!
    const devModal = document.getElementById('devZoneModal');
    const devStatusEl = document.getElementById('devZoneStatus');
    const devActiveTplEl = document.getElementById('devZoneActiveTemplate');
    const devSaveBtn = document.getElementById('btnDevSaveDefault');
    const getTemplateLabel = (id: 'villa_solis' | 'shop_fitter') =>
      id === 'shop_fitter' ? '🏪 Shop Fitter' : '🏛️ Villa Solis (4-Bed)';
    const formatTplStatus = (id: 'villa_solis' | 'shop_fitter') => {
      const raw = this.getDevDefaultRaw(id);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as ProjectSnapshot;
          return `${getTemplateLabel(id)}: ✅ Custom Default Saved (${new Date(parsed.savedAt).toLocaleString()})`;
        } catch {
          // ignore
        }
      }
      return `${getTemplateLabel(id)}: Factory Default`;
    };
    const syncDevZoneStatus = () => {
      if (devActiveTplEl) {
        devActiveTplEl.textContent = `Active Template: ${getTemplateLabel(this.activeTemplateId)}`;
      }
      if (devSaveBtn) {
        devSaveBtn.textContent = `💾 Save Current Scene as Default for ${getTemplateLabel(this.activeTemplateId)}`;
      }
      if (!devStatusEl) return;
      devStatusEl.textContent = `${formatTplStatus('villa_solis')}\n${formatTplStatus('shop_fitter')}`;
    };
    document.getElementById('btnDevZone')?.addEventListener('click', () => {
      syncDevZoneStatus();
      devModal?.classList.remove('hidden');
    });
    document.getElementById('btnCloseDevZoneModal')?.addEventListener('click', () => devModal?.classList.add('hidden'));
    devModal?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) devModal.classList.add('hidden');
    });
    document.getElementById('btnDevSaveDefault')?.addEventListener('click', async () => {
      const tpl = this.activeTemplateId;
      const snap = this.captureProjectSnapshot();
      const json = JSON.stringify(snap);
      try {
        localStorage.setItem(this.getDevDefaultStorageKey(tpl), json);
        if (tpl === 'villa_solis') {
          localStorage.setItem('archviz_studio_pro_dev_default_v1', json);
        }
        // Fail-safe atomic double-backed disk persistence (AppData + Documents/Archviz Studio Pro/Defaults)
        let diskSaved = false;
        try {
          const resp = await fetch(`/api/dev-defaults/${tpl}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: json,
          });
          diskSaved = resp.ok;
        } catch {
          diskSaved = false;
        }
        this.aerialHeroClouds?.saveSettings();
        syncDevZoneStatus();
        this.toast(
          diskSaved
            ? `✅ Fail-Safe Saved ${getTemplateLabel(tpl)} Default (Disk + Documents Backup + LocalStorage)!`
            : `🛠️ Saved ${getTemplateLabel(tpl)} Default to LocalStorage!`
        );
      } catch (err) {
        this.toast(`Could not save Dev Default: ${String(err)}`);
      }
    });
    document.getElementById('btnDevExportDefault')?.addEventListener('click', () => {
      const tpl = this.activeTemplateId;
      const snap = this.captureProjectSnapshot();
      const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dev_default_${tpl}.archviz`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.toast(`📥 Exported dev_default_${tpl}.archviz`);
    });
    document.getElementById('btnDevResetDefault')?.addEventListener('click', () => {
      const tpl = this.activeTemplateId;
      localStorage.removeItem(this.getDevDefaultStorageKey(tpl));
      if (tpl === 'villa_solis') {
        localStorage.removeItem('archviz_studio_pro_dev_default_v1');
      }
      void fetch(`/api/dev-defaults/${tpl}`, { method: 'DELETE' }).catch(() => {});
      syncDevZoneStatus();
      devModal?.classList.add('hidden');
      if (tpl === 'shop_fitter') {
        void this.loadBlenderBuildingFromUrl('/assets/buildings/shop_fitter_default.glb', 'Shop Fitter — Indoor Retail Studio').then(() => {
          this.applyDefaultLowpolyManStyle();
          this.applyShopFitterStudioMode(true);
          this.charController?.refreshArchitectureCache();
        });
      } else {
        this.applyShopFitterStudioMode(false);
        void this.loadBlenderBuildingFromUrl('/assets/buildings/villa_solis_default.glb', 'Villa Solis — Luxury Residence').then(() => {
          this.applyDefaultLowpolyManStyle();
        });
      }
      this.toast(`↺ Restored Factory Default for ${getTemplateLabel(tpl)}`);
    });
    document.getElementById('btnGameControls')?.addEventListener('click', openControlsModal);
    document.getElementById('btnCloseControlsModal')?.addEventListener('click', closeControlsModal);
    document.getElementById('controlsModal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeControlsModal();
    });
    document.getElementById('btnExitGameView')?.addEventListener('click', () => {
      this.setGameViewMode(false);
      this.toast('Returned to 3D Studio Editor');
    });
    document.getElementById('btnGameSpline')?.addEventListener('click', () => {
      if (this.camDirector.isPlayingSpline) {
        this.camDirector.stopSpline();
        this.toast('Stopped Camera Spline Tour');
      } else {
        this.startSplineTourInGameView();
      }
    });

    // CAD Pane Tabs: Switch between Technical CAD, Model Library, Character Selector, Camera Director & UV Baking Room!
    document.querySelectorAll<HTMLButtonElement>('.cad-pane-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectCadPaneTab(btn.dataset.cadtab || 'cad');
      });
    });

    // ==================== THE BAKING ROOM CONTROLS & AUTOMATED UV EDITOR ====================
    const bindBakeSplashDismiss = () => this.showBakingRoomSplash(false);
    document.getElementById('btnEnterBakingRoom')?.addEventListener('click', (e) => {
      e.stopPropagation();
      bindBakeSplashDismiss();
    });
    document.getElementById('bakingRoomSplash')?.addEventListener('click', bindBakeSplashDismiss);
    document.getElementById('btnReplayBakingSplash')?.addEventListener('click', () => this.showBakingRoomSplash(true));

    (document.getElementById('selBakeRes') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const res = parseInt((e.target as HTMLSelectElement).value, 10);
      this.bakingEngine.settings.resolution =
        res === 4096 ? 4096 : res === 2048 ? 2048 : res === 512 ? 512 : 1024;
      this.uvEditor.render(this.bakingEngine.settings.resolution);
      this.toast(`🍞 Lightmap Bake Resolution set to ${this.bakingEngine.settings.resolution}×${this.bakingEngine.settings.resolution} px`);
    });
    (document.getElementById('selBakeMargin') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      this.bakingEngine.settings.uv2MarginPx = parseInt((e.target as HTMLSelectElement).value, 10) || 8;
    });
    (document.getElementById('togBakeSkipExt') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.bakingEngine.settings.skipExteriorSurfaces = (e.target as HTMLInputElement).checked;
    });
    bindRange('slBakeAo', 'valBakeAo', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.bakingEngine.settings.creaseAoStrength = v;
    });
    bindRange('slBakeWarmth', 'valBakeWarmth', (v) => `${v.toFixed(2)}×`, (v) => {
      this.bakingEngine.settings.bounceWarmth = v;
    });
    bindRange('slBakeSkyFill', 'valBakeSkyFill', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.bakingEngine.settings.skyFill = v;
    });
    document.getElementById('btnDownloadBakedLm')?.addEventListener('click', () => {
      const { url, role } = this.bakingEngine.getBakedPreviewDataUrlForMesh(this.uvEditor.targetMesh);
      const dataUrl = url || this.bakingEngine.getBakedPreviewDataUrl('wall') || this.bakingEngine.getBakedPreviewDataUrl('floor');
      if (!dataUrl) {
        this.toast('Run a lightmap bake first (Steps 1–4) to export the baked lightmap PNG!');
        return;
      }
      const res = this.bakingEngine.settings.resolution;
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${this.activeDesign.id}_BakedLightmap_${role}_${res}x${res}.png`;
      a.click();
      this.toast(`💾 Downloaded ${res}×${res}px (${role}) Baked Lightmap PNG!`);
    });

    // ==================== PLAYER SPAWN POINT & BACKGROUND NPC SPLINE CONTROLS ====================
    document.getElementById('btnPlotPlayerSpawn')?.addEventListener('click', () => {
      this.setSpawnPlotMode(this.spawnPlotMode === 'playerSpawn' ? 'none' : 'playerSpawn');
      if (this.spawnPlotMode === 'playerSpawn') {
        this.toast('📍 Click anywhere on the 3D floor/lawn to place your 3rd-Person Player Spawn Point!');
      }
    });
    document.getElementById('btnTestPlayerSpawn')?.addEventListener('click', () => {
      void this.setPlayerTourMode(this.charSelector.selectedChar, true);
    });
    document.getElementById('btnResetPlayerSpawn')?.addEventListener('click', () => {
      this.spawnNpcSys.clearCustomSpawn();
      this.toast('↺ Reset Player Spawn to default exterior arrival point');
    });
    bindRange('slSpawnYaw', 'valSpawnYaw', (v) => `${Math.round(v)}°`, (v) => {
      this.spawnNpcSys.setPlayerSpawnYawDeg(v);
    });
    document.getElementById('btnSpawnYawL')?.addEventListener('click', () => {
      const curDeg = Math.round(((this.spawnNpcSys.spawnYawRad * 180) / Math.PI + 360) % 360);
      const next = (curDeg - 45 + 360) % 360;
      const sl = document.getElementById('slSpawnYaw') as HTMLInputElement | null;
      const val = document.getElementById('valSpawnYaw');
      if (sl) sl.value = String(next);
      if (val) val.textContent = `${next}°`;
      this.spawnNpcSys.setPlayerSpawnYawDeg(next);
    });
    document.getElementById('btnSpawnYawR')?.addEventListener('click', () => {
      const curDeg = Math.round(((this.spawnNpcSys.spawnYawRad * 180) / Math.PI + 360) % 360);
      const next = (curDeg + 45) % 360;
      const sl = document.getElementById('slSpawnYaw') as HTMLInputElement | null;
      const val = document.getElementById('valSpawnYaw');
      if (sl) sl.value = String(next);
      if (val) val.textContent = `${next}°`;
      this.spawnNpcSys.setPlayerSpawnYawDeg(next);
    });
    (document.getElementById('togShowSpawnPreview') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.spawnNpcSys.showSpawnPreviewInEdit = (e.target as HTMLInputElement).checked;
      this.spawnNpcSys.setInGameOrPlayerMode(this.gameViewActive);
    });

    (document.getElementById('selNpcPreset') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const presetId = (e.target as HTMLSelectElement).value as NpcSplinePresetId;
      const loopSel = document.getElementById('selNpcLoopMode') as HTMLSelectElement | null;
      if (loopSel) loopSel.value = presetId === 'front_garden_open' ? 'open' : 'closed';
    });
    bindRange('slNpcIdleDur', 'valNpcIdleDur', (v) => `${v.toFixed(1)} s`, () => {});
    bindRange('slNpcSpeed', 'valNpcSpeed', (v) => `${v.toFixed(2)} m/s`, () => {});

    document.getElementById('btnAddPresetNpc')?.addEventListener('click', async () => {
      const charId = (document.getElementById('selNpcCharacter') as HTMLSelectElement | null)?.value || 'carla_01';
      const presetId = ((document.getElementById('selNpcPreset') as HTMLSelectElement | null)?.value ||
        'patio_pool_loop') as NpcSplinePresetId;
      const loopMode = (document.getElementById('selNpcLoopMode') as HTMLSelectElement | null)?.value || 'closed';
      const idleWp = parseInt((document.getElementById('selNpcIdleWp') as HTMLSelectElement | null)?.value || '1', 10);
      const idleDur = parseFloat((document.getElementById('slNpcIdleDur') as HTMLInputElement | null)?.value || '4.0');
      const speed = parseFloat((document.getElementById('slNpcSpeed') as HTMLInputElement | null)?.value || '1.35');
      const preset = this.spawnNpcSys.buildPresetWaypoints(presetId, this.activeDesign);
      const closedLoop = loopMode === 'closed';
      this.toast(`🚶 Spawning Background NPC on "${preset.label}" (${closedLoop ? 'Closed Loop' : 'Open Ping-Pong'})...`);
      await this.spawnNpcSys.addBackgroundNpc({
        name: `${preset.label}`,
        characterId: charId,
        waypoints: preset.waypoints,
        closedLoop,
        idleWaypointIndex: idleWp,
        idleDurationSec: idleDur,
        walkSpeedMps: speed,
      });
      this.toast(`✓ Background NPC active — walking ${closedLoop ? 'Closed Loop' : 'Open Path'} with ${idleDur.toFixed(1)}s Idle stop!`);
    });

    document.getElementById('btnPlotCustomNpc')?.addEventListener('click', () => {
      this.setSpawnPlotMode(this.spawnPlotMode === 'npcPath' ? 'none' : 'npcPath');
      if (this.spawnPlotMode === 'npcPath') {
        this.toast('📍 Click 2+ points on the 3D floor/grounds to plot a custom NPC spline path!');
      }
    });
    document.getElementById('btnFinishCustomNpc')?.addEventListener('click', async () => {
      if (this.spawnNpcSys.draftWaypoints.length < 2) {
        this.toast('Click at least 2 points in 3D first!');
        return;
      }
      const charId = (document.getElementById('selNpcCharacter') as HTMLSelectElement | null)?.value || 'carla_01';
      const loopMode = (document.getElementById('selNpcLoopMode') as HTMLSelectElement | null)?.value || 'closed';
      const idleWp = parseInt((document.getElementById('selNpcIdleWp') as HTMLSelectElement | null)?.value || '1', 10);
      const idleDur = parseFloat((document.getElementById('slNpcIdleDur') as HTMLInputElement | null)?.value || '4.0');
      const speed = parseFloat((document.getElementById('slNpcSpeed') as HTMLInputElement | null)?.value || '1.35');
      const pts = this.spawnNpcSys.draftWaypoints.map((p) => p.clone());
      this.spawnNpcSys.clearDraftWaypoints();
      this.setSpawnPlotMode('none');
      await this.spawnNpcSys.addBackgroundNpc({
        name: `Custom Spline #${this.spawnNpcSys.npcs.length + 1}`,
        characterId: charId,
        waypoints: pts,
        closedLoop: loopMode === 'closed',
        idleWaypointIndex: Math.min(idleWp, pts.length - 1),
        idleDurationSec: idleDur,
        walkSpeedMps: speed,
      });
      this.toast(`✓ Spawned Background NPC on Custom ${loopMode === 'closed' ? 'Closed Loop' : 'Open Path'} (${pts.length} waypoints)!`);
    });
    document.getElementById('btnClearDraftNpc')?.addEventListener('click', () => {
      this.spawnNpcSys.clearDraftWaypoints();
      this.setSpawnPlotMode('none');
    });
    document.getElementById('btnToggleNpcsPlay')?.addEventListener('click', () => {
      this.spawnNpcSys.npcsPlaying = !this.spawnNpcSys.npcsPlaying;
      const btn = document.getElementById('btnToggleNpcsPlay');
      if (btn) {
        btn.textContent = this.spawnNpcSys.npcsPlaying ? '⏸ Pause NPCs' : '▶ Play NPCs';
        btn.classList.toggle('active', this.spawnNpcSys.npcsPlaying);
      }
    });
    (document.getElementById('togShowNpcGuides') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.spawnNpcSys.setShowGuidesInEdit((e.target as HTMLInputElement).checked);
    });
    (document.getElementById('togShowSplinesAllViews') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      const showAll = (e.target as HTMLInputElement).checked;
      this.spawnNpcSys.setShowSplinesInAllViews(showAll);
      this.toast(
        showAll
          ? '👁 Approved spline paths now visible across all editor views'
          : '👁 Approved spline paths now show only inside Player & NPC Spawns tab'
      );
    });
    document.getElementById('btnClearAllNpcs')?.addEventListener('click', () => {
      this.spawnNpcSys.clearAllNpcs();
      this.toast('Cleared all Background NPCs & spline paths');
    });

    // ==================== CLOUD NINE MASTER ENVIRONMENT, SKY, WEATHER & POST-PROCESSING ====================
    const dismissCloudNineSplash = () => this.showCloudNineSplash(false);
    document.getElementById('btnEnterCloudNine')?.addEventListener('click', (e) => {
      e.stopPropagation();
      dismissCloudNineSplash();
    });
    document.getElementById('cloudNineSplash')?.addEventListener('click', dismissCloudNineSplash);
    document.getElementById('btnReplayCloudNineSplash')?.addEventListener('click', () => this.showCloudNineSplash(true));

    const applySkyVisibility = (mode: SkyVisibilityMode) => {
      document.querySelectorAll('.c9-sky-pill').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.skyvis === mode);
      });
      this.skyClouds.setSkyVisibilityMode(mode);
      // Keep HDRI IBL lighting & reflections 100% active — only toggle the visual skybox dome!
      this.sunRig.setHdriSkyboxVisible(mode !== 'cloud_nine_only');
      const togClouds = document.getElementById('togDynamicClouds') as HTMLInputElement | null;
      if (togClouds) togClouds.checked = mode !== 'hdri_only';
      const label =
        mode === 'cloud_nine_only'
          ? '☁️ Cloud Nine Volumetric Sky Only (HDRI IBL Lighting Active)'
          : mode === 'hdri_only'
          ? '🌅 2K HDRI Sky Only (Cloud Nine Clouds Hidden)'
          : '✨ HDRI Sky + Cloud Nine Volumetric Clouds Together';
      this.toast(label);
    };
    document.querySelectorAll<HTMLButtonElement>('.c9-sky-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        applySkyVisibility((btn.dataset.skyvis || 'both') as SkyVisibilityMode);
      });
    });

    const syncCloudNineSlidersFromState = () => {
      const setRange = (id: string, valId: string, v: number, fmt: (n: number) => string) => {
        const el = document.getElementById(id) as HTMLInputElement | null;
        const out = document.getElementById(valId);
        if (el) el.value = String(v);
        if (out) out.textContent = fmt(v);
      };
      setRange('slC9Cov', 'valC9Cov', this.skyClouds.coverage, (v) => `${Math.round(v * 100)}%`);
      setRange('slC9Dens', 'valC9Dens', this.skyClouds.density, (v) => v.toFixed(2));
      setRange('slC9Cirrus', 'valC9Cirrus', this.skyClouds.cirrusAmount, (v) => `${Math.round(v * 100)}%`);
      setRange('slC9Alt', 'valC9Alt', this.skyClouds.altitude, (v) => `${v.toFixed(2)}×`);
      setRange('slC9Speed', 'valC9Speed', this.skyClouds.speed, (v) => `${v.toFixed(2)}×`);
      setRange('slC9Scatter', 'valC9Scatter', this.skyClouds.sunScatter, (v) => v.toFixed(2));
      setRange('slC9Fog', 'valC9Fog', this.cloudNineWeather.fogDensity, (v) => `${Math.round((v / 0.038) * 100)}%`);
      const hr = this.sunRig.timeHour;
      const hh = Math.floor(hr);
      const mm = Math.floor((hr - hh) * 60);
      setRange('slC9Time', 'valC9Time', hr, () => `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
    };

    const applyWeatherMode = (mode: WeatherModeId) => {
      document.querySelectorAll('.c9-weather-pill').forEach((b) => {
        b.classList.toggle('active', (b as HTMLElement).dataset.weather === mode);
      });
      this.cloudNineWeather.setWeather(mode, this.cloudNineWeather.weatherIntensity);
      if (mode === 'thunderstorm') {
        this.skyClouds.coverage = Math.max(this.skyClouds.coverage, 0.78);
        this.skyClouds.density = Math.max(this.skyClouds.density, 1.55);
      }
      syncCloudNineSlidersFromState();
      this.toast(`⛈ Cloud Nine Weather → ${mode.toUpperCase()}`);
    };
    document.querySelectorAll<HTMLButtonElement>('.c9-weather-pill').forEach((btn) => {
      btn.addEventListener('click', () => applyWeatherMode((btn.dataset.weather || 'clear') as WeatherModeId));
    });

    // 6 One-Click UE5 Master Atmosphere & Day/Night Presets
    document.querySelectorAll<HTMLButtonElement>('.c9-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.c9-preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const id = btn.dataset.c9preset || 'ue5_cumulus';
        // Always ensure dynamic sky & weather system is enabled when activating a Cloud Nine preset in Villa Solis!
        this.skyClouds.setEnabled(true);
        if (id === 'ue5_cumulus') {
          this.sunRig.applyPreset('daylight');
          this.sunRig.setTimeOfDay(13.5);
          this.skyClouds.applyPreset('archviz_cumulus');
          this.skyClouds.cirrusAmount = 0.52;
          applySkyVisibility('both');
          applyWeatherMode('clear');
          this.sunRig.setCloudNinePostProcess({ exposure: 0.98, contrast: 1.14, bloomThreshold: 1.48, bloomWeight: 0.06, sharpenAmount: 0.24, saturation: 6, warmth: 4 });
        } else if (id === 'dawn_mist') {
          this.sunRig.applyPreset('golden');
          this.sunRig.setTimeOfDay(6.45);
          this.skyClouds.applyPreset('golden_cirrus');
          applySkyVisibility('both');
          applyWeatherMode('mist');
          this.sunRig.setCloudNinePostProcess({ exposure: 0.96, contrast: 1.12, bloomThreshold: 1.48, bloomWeight: 0.08, sharpenAmount: 0.20, saturation: 8, warmth: 14 });
        } else if (id === 'golden_sunset') {
          this.sunRig.applyPreset('golden');
          this.sunRig.setTimeOfDay(17.45);
          this.skyClouds.applyPreset('golden_cirrus');
          this.skyClouds.coverage = 0.44;
          this.skyClouds.sunScatter = 1.65;
          applySkyVisibility('both');
          applyWeatherMode('clear');
          this.sunRig.setCloudNinePostProcess({ exposure: 0.96, contrast: 1.16, bloomThreshold: 1.48, bloomWeight: 0.09, sharpenAmount: 0.22, saturation: 10, warmth: 20 });
        } else if (id === 'blue_twilight') {
          this.sunRig.applyPreset('night');
          this.sunRig.setTimeOfDay(18.75);
          this.skyClouds.applyPreset('golden_cirrus');
          applySkyVisibility('both');
          applyWeatherMode('clear');
          this.sunRig.setCloudNinePostProcess({ exposure: 1.02, contrast: 1.16, bloomThreshold: 1.42, bloomWeight: 0.11, sharpenAmount: 0.20, saturation: 4, warmth: -16 });
        } else if (id === 'starry_night') {
          this.sunRig.applyPreset('night');
          this.sunRig.setTimeOfDay(22.5);
          this.skyClouds.coverage = 0.22;
          this.skyClouds.cirrusAmount = 0.25;
          applySkyVisibility('cloud_nine_only');
          applyWeatherMode('clear');
          this.sunRig.setCloudNinePostProcess({ exposure: 1.02, contrast: 1.18, bloomThreshold: 1.42, bloomWeight: 0.12, sharpenAmount: 0.18, saturation: 2, warmth: -18 });
        } else if (id === 'highveld_storm') {
          this.sunRig.applyPreset('overcast');
          this.sunRig.setTimeOfDay(15.6);
          this.skyClouds.applyPreset('dramatic_overcast');
          applySkyVisibility('both');
          applyWeatherMode('thunderstorm');
          this.sunRig.setCloudNinePostProcess({ exposure: 0.92, contrast: 1.20, bloomThreshold: 1.48, bloomWeight: 0.08, sharpenAmount: 0.24, saturation: -8, warmth: -10 });
        }
        syncCloudNineSlidersFromState();
      });
    });

    bindRange(
      'slC9Time',
      'valC9Time',
      (v) => `${String(Math.floor(v)).padStart(2, '0')}:${String(Math.floor((v - Math.floor(v)) * 60)).padStart(2, '0')}`,
      (v) => {
        this.sunRig.setTimeOfDay(v);
        const isNightNow = v >= 18.25 || v <= 6.25;
        this.sunRig.interiorLightsOn = isNightNow;
        for (const l of this.sunRig.interiorLights) l.setEnabled(isNightNow);
        for (const ies of this.iesSystem.placedLights) ies.light.setEnabled(isNightNow);
      }
    );
    (document.getElementById('togC9DayNightCycle') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.cloudNineWeather.dayNightCycleEnabled = (e.target as HTMLInputElement).checked;
      this.toast(
        this.cloudNineWeather.dayNightCycleEnabled
          ? `🌅 Live Day / Night Walkthrough Cycle ON (${this.cloudNineWeather.dayNightSpeedHrsPerMin.toFixed(1)} hr/min)`
          : '⏸ Day / Night Cycle Paused'
      );
    });
    bindRange('slC9CycleSpeed', 'valC9CycleSpeed', (v) => `${v.toFixed(1)} hr/min`, (v) => {
      this.cloudNineWeather.dayNightSpeedHrsPerMin = v;
    });

    bindRange('slC9Cov', 'valC9Cov', (v) => `${Math.round(v * 100)}%`, (v) => { this.skyClouds.coverage = v; });
    bindRange('slC9Dens', 'valC9Dens', (v) => v.toFixed(2), (v) => { this.skyClouds.density = v; });
    bindRange('slC9Cirrus', 'valC9Cirrus', (v) => `${Math.round(v * 100)}%`, (v) => { this.skyClouds.cirrusAmount = v; });
    bindRange('slC9Alt', 'valC9Alt', (v) => `${v.toFixed(2)}×`, (v) => { this.skyClouds.altitude = v; });
    bindRange('slC9Speed', 'valC9Speed', (v) => `${v.toFixed(2)}×`, (v) => { this.skyClouds.speed = v; });
    bindRange('slC9Scatter', 'valC9Scatter', (v) => v.toFixed(2), (v) => { this.skyClouds.sunScatter = v; });

    bindRange('slC9WeatherInt', 'valC9WeatherInt', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.cloudNineWeather.setWeather(this.cloudNineWeather.weatherMode, v);
    });
    bindRange('slC9Fog', 'valC9Fog', (v) => `${Math.round((v / 0.038) * 100)}%`, (v) => {
      this.cloudNineWeather.setFogDensity(v);
    });

    (document.getElementById('selC9OptTier') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      const tier = ((e.target as HTMLSelectElement).value || 'balanced') as 'ultra' | 'balanced' | 'fast';
      this.sunRig.setOptimizationTier(tier);
      this.toast(`⚡ Cloud Nine Optimization Tier → ${tier.toUpperCase()}`);
    });
    (document.getElementById('togC9PpMaster') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.sunRig.setCloudNinePostProcess({
        masterEnabled: on,
        bloomEnabled: on && ((document.getElementById('togC9Bloom') as HTMLInputElement | null)?.checked ?? true),
        sharpenEnabled: on && ((document.getElementById('togC9Sharpen') as HTMLInputElement | null)?.checked ?? true),
        chromaticAberrationEnabled: on && ((document.getElementById('togC9Chroma') as HTMLInputElement | null)?.checked ?? true),
      });
    });
    (document.getElementById('togC9ToneMap') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ toneMappingEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9Bloom') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ bloomEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9Sharpen') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ sharpenEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9Chroma') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ chromaticAberrationEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9Vignette') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ vignetteEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9ColorGrade') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ colorCurvesEnabled: (e.target as HTMLInputElement).checked });
    });
    (document.getElementById('togC9Fxaa') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.sunRig.setCloudNinePostProcess({ fxaaEnabled: (e.target as HTMLInputElement).checked });
    });

    // Wire Aerial Concentric Hero Cloud Billboards (Cloud Nine) + auto-persist default settings!
    const syncHeroCloudUi = () => {
      const c = this.aerialHeroClouds;
      const setChk = (id: string, v: boolean) => { const el = document.getElementById(id) as HTMLInputElement | null; if (el) el.checked = v; };
      const setRng = (id: string, valId: string, v: number, fmt: string) => {
        const el = document.getElementById(id) as HTMLInputElement | null; if (el) el.value = String(v);
        const ve = document.getElementById(valId); if (ve) ve.textContent = fmt;
      };
      setChk('togHeroClouds', c.enabled);
      setChk('togHeroCloudShadows', c.castShadows);
      setChk('togHeroCloudGuides', c.showGuides);
      setRng('slHeroCloudDist', 'valHeroCloudDist', c.distanceMult, `${Math.round(c.distanceMult * 100)}%`);
      setRng('slHeroCloudSoft', 'valHeroCloudSoft', c.edgeSoftness, `${Math.round(c.edgeSoftness * 100)}%`);
      setRng('slHeroCloudAlt', 'valHeroCloudAlt', c.altitudeOffsetM, `${c.altitudeOffsetM >= 0 ? '+' : ''}${c.altitudeOffsetM}m`);
      setRng('slHeroCloudScale', 'valHeroCloudScale', c.globalScale, `${c.globalScale.toFixed(2)}×`);
      setRng('slHeroCloudOpac', 'valHeroCloudOpac', c.globalOpacity, `${Math.round(c.globalOpacity * 100)}%`);
      setRng('slHeroCloudRot', 'valHeroCloudRot', c.rotationOffsetDeg, `${Math.round(c.rotationOffsetDeg)}°`);
      setRng('slHeroCloudDrift', 'valHeroCloudDrift', c.driftSpeed, `${c.driftSpeed.toFixed(2)}°/s`);
    };
    syncHeroCloudUi();

    document.getElementById('togHeroClouds')?.addEventListener('change', (e) => {
      this.aerialHeroClouds.setEnabled((e.target as HTMLInputElement).checked);
      this.aerialHeroClouds.saveSettings();
    });
    document.getElementById('togHeroCloudShadows')?.addEventListener('change', (e) => {
      const on = (e.target as HTMLInputElement).checked;
      this.aerialHeroClouds.setCastShadows(on);
      this.aerialHeroClouds.saveSettings();
      this.toast(on ? '☁️ Hero Cloud Shadows ON — moving clouds now cast soft shadows onto the scene!' : '☁️ Hero Cloud Shadows OFF');
    });
    document.getElementById('togHeroCloudGuides')?.addEventListener('change', (e) => {
      this.aerialHeroClouds.setShowGuides((e.target as HTMLInputElement).checked);
      this.aerialHeroClouds.saveSettings();
    });
    const selHeroCloudPreset = document.getElementById('selHeroCloudPreset') as HTMLSelectElement | null;
    selHeroCloudPreset?.addEventListener('change', () => {
      this.aerialHeroClouds.selectedAssetId = selHeroCloudPreset.value;
    });
    document.getElementById('btnAddCloudR1')?.addEventListener('click', () => {
      this.aerialHeroClouds.addCloud(1);
      this.toast(`☁️ Added ${this.aerialHeroClouds.getSelectedAsset().name} on Ring 1 — Total: ${this.aerialHeroClouds.clouds.length}`);
    });
    document.getElementById('btnAddCloudR2')?.addEventListener('click', () => {
      this.aerialHeroClouds.addCloud(2);
      this.toast(`☁️ Added ${this.aerialHeroClouds.getSelectedAsset().name} on Ring 2 — Total: ${this.aerialHeroClouds.clouds.length}`);
    });
    document.getElementById('btnAddCloudR3')?.addEventListener('click', () => {
      this.aerialHeroClouds.addCloud(3);
      this.toast(`☁️ Added ${this.aerialHeroClouds.getSelectedAsset().name} on Ring 3 — Total: ${this.aerialHeroClouds.clouds.length}`);
    });
    const inpCloudFile = document.getElementById('inpUploadHeroCloud') as HTMLInputElement | null;
    document.getElementById('btnUploadHeroCloud')?.addEventListener('click', () => inpCloudFile?.click());
    inpCloudFile?.addEventListener('change', () => {
      const f = inpCloudFile.files?.[0];
      if (!f) return;
      const { asset } = this.aerialHeroClouds.addCustomCloudFile(1, f);
      if (selHeroCloudPreset) {
        const opt = document.createElement('option');
        opt.value = asset.id;
        opt.textContent = asset.name;
        selHeroCloudPreset.appendChild(opt);
        selHeroCloudPreset.value = asset.id;
      }
      this.toast(`☁️ Added "${f.name}" to Hero 2D Billboard Clouds Library & placed on Ring 1!`);
      inpCloudFile.value = '';
    });
    document.getElementById('btnClearHeroClouds')?.addEventListener('click', () => {
      this.aerialHeroClouds.clearAll();
      this.toast('☁️ Cleared all Aerial Hero Cloud billboards.');
    });
    document.getElementById('slHeroCloudDist')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.distanceMult = v;
      this.aerialHeroClouds.updateCloudTransforms();
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudDist');
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    document.getElementById('slHeroCloudSoft')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.setEdgeSoftness(v);
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudSoft');
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    document.getElementById('slHeroCloudAlt')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.altitudeOffsetM = v;
      this.aerialHeroClouds.updateCloudTransforms();
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudAlt');
      if (el) el.textContent = `${v >= 0 ? '+' : ''}${v}m`;
    });
    document.getElementById('slHeroCloudScale')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.globalScale = v;
      this.aerialHeroClouds.updateCloudTransforms();
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudScale');
      if (el) el.textContent = `${v.toFixed(2)}×`;
    });
    document.getElementById('slHeroCloudOpac')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.globalOpacity = v;
      this.aerialHeroClouds.updateCloudTransforms();
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudOpac');
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    document.getElementById('slHeroCloudRot')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.rotationOffsetDeg = v;
      this.aerialHeroClouds.updateCloudTransforms();
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudRot');
      if (el) el.textContent = `${Math.round(v)}°`;
    });
    document.getElementById('slHeroCloudDrift')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.aerialHeroClouds.driftSpeed = v;
      this.aerialHeroClouds.saveSettings();
      const el = document.getElementById('valHeroCloudDrift');
      if (el) el.textContent = `${v.toFixed(2)}°/s`;
    });

    // Wire Tiang Jalar Architectural Indigo Ink Post-Processing Shader
    document.getElementById('selArchInkMode')?.addEventListener('change', (e) => {
      const mode = (e.target as HTMLSelectElement).value as ArchInkMode;
      this.archInkPostProcess.setSettings({ mode });
      const labels: Record<ArchInkMode, string> = {
        off: 'Standard PBR Shading',
        world_and_player: 'Tiang Jalar Ink — World + Player',
        world_only: 'Tiang Jalar Ink — World Only (Standard PBR Player)',
      };
      this.toast(`✒️ Architectural Ink Shader: ${labels[mode]}`);
    });
    document.getElementById('slInkThick')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.archInkPostProcess.settings.lineThickness = v;
      const el = document.getElementById('valInkThick');
      if (el) el.textContent = `${v.toFixed(2)}px`;
    });
    document.getElementById('slInkThresh')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.archInkPostProcess.settings.lineThreshold = v;
      const el = document.getElementById('valInkThresh');
      if (el) el.textContent = v.toFixed(2);
    });
    document.getElementById('slInkWarmth')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.archInkPostProcess.settings.paperWarmth = v;
      const el = document.getElementById('valInkWarmth');
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    document.getElementById('slInkShadow')?.addEventListener('input', (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.archInkPostProcess.settings.shadowDepth = v;
      const el = document.getElementById('valInkShadow');
      if (el) el.textContent = `${Math.round(v * 100)}%`;
    });
    bindRange('slC9Exp', 'valC9Exp', (v) => `${v.toFixed(2)} EV`, (v) => this.sunRig.setCloudNinePostProcess({ exposure: v }));
    bindRange('slC9Contrast', 'valC9Contrast', (v) => v.toFixed(2), (v) => this.sunRig.setCloudNinePostProcess({ contrast: v }));
    bindRange('slC9Bloom', 'valC9Bloom', (v) => v.toFixed(2), (v) => this.sunRig.setCloudNinePostProcess({ bloomEnabled: v > 0.005, bloomWeight: v }));
    bindRange('slC9Sharpen', 'valC9Sharpen', (v) => v.toFixed(2), (v) => this.sunRig.setCloudNinePostProcess({ sharpenAmount: v }));
    bindRange('slC9Chroma', 'valC9Chroma', (v) => v.toFixed(1), (v) => this.sunRig.setCloudNinePostProcess({ chromaticAberration: v }));
    bindRange('slC9Vignette', 'valC9Vignette', (v) => v.toFixed(2), (v) => this.sunRig.setCloudNinePostProcess({ vignetteWeight: v }));
    bindRange('slC9Sat', 'valC9Sat', (v) => (v >= 0 ? `+${Math.round(v)}` : `${Math.round(v)}`), (v) => this.sunRig.setCloudNinePostProcess({ saturation: v }));
    bindRange('slC9Warmth', 'valC9Warmth', (v) => (v >= 0 ? `+${Math.round(v)}` : `${Math.round(v)}`), (v) => this.sunRig.setCloudNinePostProcess({ warmth: v }));

    // ==================== 🚀 EXPORT STUDIO CONTROLS ====================
    document.getElementById('btnExpRefreshAudit')?.addEventListener('click', () => this.refreshExportStudioAudit(false));
    document.getElementById('btnExpDownloadVercelZip')?.addEventListener('click', () => void this.runVercelGameExport('zip'));
    document.getElementById('btnExpPushGithubVercel')?.addEventListener('click', () => void this.runVercelGameExport('github_push'));
    document.getElementById('btnExpOpenVercel')?.addEventListener('click', () => {
      const bridge = this.getDesktopBridge();
      if (bridge?.openExternalUrl) void bridge.openExternalUrl(this.lastVercelDeployUrl);
      else window.open(this.lastVercelDeployUrl, '_blank', 'noopener');
    });
    document.querySelectorAll<HTMLButtonElement>('.exp-fmt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const fmt = (btn.dataset.scenefmt || 'glb') as ModelExportFormatId;
        void this.runFullScene3DExport(fmt);
      });
    });

    // UV Editor Interactive Toolbar
    const syncUvChanBtns = () => {
      document.getElementById('btnUvChan1')?.classList.toggle('active', this.uvEditor.uvChannel === 1);
      document.getElementById('btnUvChan2')?.classList.toggle('active', this.uvEditor.uvChannel === 2);
      this.uvEditor.render(this.bakingEngine.settings.resolution);
    };
    document.getElementById('btnUvChan1')?.addEventListener('click', () => {
      this.uvEditor.uvChannel = 1;
      syncUvChanBtns();
    });
    document.getElementById('btnUvChan2')?.addEventListener('click', () => {
      this.uvEditor.uvChannel = 2;
      syncUvChanBtns();
    });
    (document.getElementById('selUvBackdrop') as HTMLSelectElement | null)?.addEventListener('change', (e) => {
      this.uvEditor.backdropMode = ((e.target as HTMLSelectElement).value || 'checker') as UvBackdropMode;
      if (this.uvEditor.backdropMode === 'lightmap') {
        const { url } = this.bakingEngine.getBakedPreviewDataUrlForMesh(this.uvEditor.targetMesh);
        this.uvEditor.setLightmapPreviewUrl(url || this.bakingEngine.getBakedPreviewDataUrl('wall'));
      } else {
        this.uvEditor.render(this.bakingEngine.settings.resolution);
      }
    });
    document.getElementById('btnUvResetView')?.addEventListener('click', () => this.uvEditor.resetView());
    document.getElementById('btnUvAutoBox')?.addEventListener('click', () => {
      if (this.uvEditor.autoSmartBoxUv(2.2)) {
        this.toast('✨ Applied Automated 1:1 Metric Smart Box-UV Unwrap!');
      } else {
        this.toast('Select a 3D wall, floor, or model in the 3D Viewport first.');
      }
    });
    document.getElementById('btnUvAutoPack')?.addEventListener('click', () => {
      const m = this.bakingEngine.settings.uv2MarginPx;
      const r = this.bakingEngine.settings.resolution;
      if (this.uvEditor.autoPackUv2Atlas(m, r)) {
        syncUvChanBtns();
        this.toast(`📦 Auto-Packed non-overlapping UV2 Lightmap Atlas (${m}px margin @ ${r}px)!`);
      } else {
        this.toast('Select a 3D mesh first to Auto-Pack its UV2 Lightmap Atlas.');
      }
    });
    document.getElementById('btnUvFit')?.addEventListener('click', () => {
      if (this.uvEditor.fitUvsToUnit(0.02)) this.toast('↔ Fitted UV islands cleanly inside [0..1]!');
    });
    document.getElementById('btnUvRot90')?.addEventListener('click', () => {
      if (this.uvEditor.rotateUvs90()) this.toast('🔄 Rotated UVs 90°!');
    });
    document.getElementById('btnUvScaleDown')?.addEventListener('click', () => {
      if (this.uvEditor.scaleUvs(0.5)) this.toast('Scaled UVs ×0.5');
    });
    document.getElementById('btnUvScaleUp')?.addEventListener('click', () => {
      if (this.uvEditor.scaleUvs(2.0)) this.toast('Scaled UVs ×2.0');
    });
    document.getElementById('btnUv3dChecker')?.addEventListener('click', () => {
      const next = !this.uvEditor.is3dCheckerActive();
      const active = this.uvEditor.set3dCheckerPreview(next);
      document.getElementById('btnUv3dChecker')?.classList.toggle('active', active);
      this.toast(active ? '🏁 Live 3D UV Checker Preview ON' : 'Restored original PBR material');
    });

    // Right-Click Radial 3D Export Pie Menu (clean RMB click < 6px drag on any selected 3D model/mesh!)
    this.buildExportPieMenu();
    document.getElementById('exportPieOverlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.setExportPieOpen(false);
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 2 && !this.gameViewActive && !this.surfacePlacer.isPlacing()) {
        this.rmbDownPos = { x: e.clientX, y: e.clientY };
      }
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (e.button !== 2 || !this.rmbDownPos) return;
      const dx = e.clientX - this.rmbDownPos.x;
      const dy = e.clientY - this.rmbDownPos.y;
      this.rmbDownPos = null;
      if (
        Math.hypot(dx, dy) <= 6 &&
        !this.gameViewActive &&
        !this.surfacePlacer.isPlacing() &&
        !(this.cubeGrid.active && !this.cubeGridSelectMode)
      ) {
        const hasSelection = Boolean(this.selectedFurniture || this.selectedNode instanceof AbstractMesh);
        if (hasSelection) {
          this.openExportPieAt(e.clientX, e.clientY);
        }
      }
    });

    // Camera Director Settings, Spline Path Plotter & Camera Zones Controls!
    bindRange('slCamDirLens', 'valCamDirLens', (v) => `${Math.round(v)} mm`, (v) => {
      this.setArchitecturalLens(Math.round(v));
    });
    bindRange('slCamDirDist', 'valCamDirDist', (v) => `${v.toFixed(2)} m`, (v) => {
      this.charController.followDistance = v;
    });
    bindRange('slCamDirSmooth', 'valCamDirSmooth', (v) => v.toFixed(1), (v) => {
      this.charController.cameraDamping = v;
    });
    bindRange('slCamDirWalkSpd', 'valCamDirWalkSpd', (v) => `${v.toFixed(2)}×`, (v) => {
      this.charController.walkSpeedMultiplier = v;
    });
    bindRange('slCamDirShoulder', 'valCamDirShoulder', (v) => `${v.toFixed(2)} m`, (v) => {
      this.charController.shoulderOffsetAbs = v;
    });
    bindRange('slCamDirDur', 'valCamDirDur', (v) => `${Math.round(v)} s`, (v) => {
      this.camDirector.durationSec = Math.round(v);
    });
    (document.getElementById('togCamDirCutout') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.charController.cameraCutoutEnabled = (e.target as HTMLInputElement).checked;
    });
    (document.getElementById('togCamDirHelpers') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.camDirector.showHelpersInEdit = (e.target as HTMLInputElement).checked;
      this.camDirector.setHelpersVisible(!this.gameViewActive);
    });
    (document.getElementById('togCamDirLoop') as HTMLInputElement | null)?.addEventListener('change', (e) => {
      this.camDirector.loopSpline = (e.target as HTMLInputElement).checked;
      this.camDirector.rebuildVisuals();
    });

    document.getElementById('btnCamDirAddView')?.addEventListener('click', () => {
      const cam = this.scene.activeCamera || this.orbitCam;
      const pos = cam.position.clone();
      const look =
        cam === this.orbitCam
          ? this.orbitCam.target.clone()
          : (cam as FreeCamera).getTarget
          ? (cam as FreeCamera).getTarget().clone()
          : pos.add(new Vector3(0, 0, -4));
      const lens = parseInt((document.getElementById('slCamDirLens') as HTMLInputElement | null)?.value || '24', 10);
      const wp = this.camDirector.addWaypoint(pos, look, lens);
      this.renderCameraDirectorUI();
      this.toast(`🎥 Captured ${wp.label} (${this.camDirector.waypoints.length} total on spline)`);
    });
    document.getElementById('btnCamDirPlotMode')?.addEventListener('click', () => {
      this.setCamDirPlotMode(this.camDirPlotMode === 'waypoint' ? 'none' : 'waypoint');
    });
    document.getElementById('btnCamDirClearPath')?.addEventListener('click', () => {
      this.camDirector.clearWaypoints();
      this.renderCameraDirectorUI();
      this.toast('Cleared all Camera Spline waypoints');
    });
    document.getElementById('btnCamDirPlaySpline')?.addEventListener('click', () => {
      if (this.camDirector.isPlayingSpline) {
        this.camDirector.stopSpline();
      } else {
        this.startSplineTourInGameView();
      }
    });
    document.getElementById('btnCamDirAddZone')?.addEventListener('click', () => {
      const center = this.charController.active
        ? this.charController.position.clone()
        : this.orbitCam.target.clone();
      const lens = parseInt((document.getElementById('slCamDirLens') as HTMLInputElement | null)?.value || '24', 10);
      const z = this.camDirector.addZone(center, 4.5, lens, this.charController.followDistance);
      this.renderCameraDirectorUI();
      this.toast(`🎯 Added ${z.label} at target (${lens}mm lens)`);
    });
    document.getElementById('btnCamDirPlotZone')?.addEventListener('click', () => {
      this.setCamDirPlotMode(this.camDirPlotMode === 'zone' ? 'none' : 'zone');
    });

    // Dynamic Volumetric Sky & Clouds Controls (Synced with HDRI & Sun!)
    const syncCloudSliders = () => {
      (document.getElementById('slCloudCov') as HTMLInputElement).value = String(this.skyClouds.coverage);
      (document.getElementById('valCloudCov') as HTMLElement).textContent = `${Math.round(this.skyClouds.coverage * 100)}%`;
      (document.getElementById('slCloudDen') as HTMLInputElement).value = String(this.skyClouds.density);
      (document.getElementById('valCloudDen') as HTMLElement).textContent = this.skyClouds.density.toFixed(2);
      (document.getElementById('slCloudAlt') as HTMLInputElement).value = String(this.skyClouds.altitude);
      (document.getElementById('valCloudAlt') as HTMLElement).textContent = `${this.skyClouds.altitude.toFixed(2)}×`;
      (document.getElementById('slCloudSpd') as HTMLInputElement).value = String(this.skyClouds.speed);
      (document.getElementById('valCloudSpd') as HTMLElement).textContent = `${this.skyClouds.speed.toFixed(2)}×`;
      (document.getElementById('slCloudScat') as HTMLInputElement).value = String(this.skyClouds.sunScatter);
      (document.getElementById('valCloudScat') as HTMLElement).textContent = this.skyClouds.sunScatter.toFixed(2);
    };

    (document.getElementById('togDynamicClouds') as HTMLInputElement)?.addEventListener('change', (e) => {
      this.skyClouds.setEnabled((e.target as HTMLInputElement).checked);
    });
    document.querySelectorAll<HTMLButtonElement>('.cloud-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.cloud-preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.skyClouds.applyPreset(btn.dataset.cpreset as CloudPresetId);
        syncCloudSliders();
        this.toast(`Dynamic Clouds Preset: ${btn.textContent}`);
      });
    });
    bindRange('slCloudCov', 'valCloudCov', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.skyClouds.coverage = v;
    });
    bindRange('slCloudDen', 'valCloudDen', (v) => v.toFixed(2), (v) => {
      this.skyClouds.density = v;
    });
    bindRange('slCloudAlt', 'valCloudAlt', (v) => `${v.toFixed(2)}×`, (v) => {
      this.skyClouds.altitude = v;
    });
    bindRange('slCloudSpd', 'valCloudSpd', (v) => `${v.toFixed(2)}×`, (v) => {
      this.skyClouds.speed = v;
    });
    bindRange('slCloudScat', 'valCloudScat', (v) => v.toFixed(2), (v) => {
      this.skyClouds.sunScatter = v;
    });

    // Sun Compass & Exposure
    const updateDialVisual = (hour: number) => {
      const h = Math.floor(hour);
      const m = Math.round((hour - h) * 60);
      const tEl = document.getElementById('sunDialTime');
      if (tEl) tEl.textContent = `${String(h).padStart(2, '0')}:${String(m === 60 ? 0 : m).padStart(2, '0')}`;
      const arm = document.getElementById('sunDialArm');
      if (arm) arm.style.transform = `rotate(${((hour - 6) / 14.5) * 260 - 130}deg)`;
    };

    document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        // Instant non-blocking atmosphere switch (ZERO preloader, ZERO hang!)
        this.sunRig.applyPreset(btn.dataset.preset as LightingPresetId);
        (document.getElementById('timeOfDaySlider') as HTMLInputElement).value = String(this.sunRig.timeHour);
        updateDialVisual(this.sunRig.timeHour);
        this.renderHdriLibraryUI();
        this.toast(`☀ Atmosphere → ${btn.textContent?.trim() || 'Updated'}`);
      });
    });

    const todSlider = document.getElementById('timeOfDaySlider') as HTMLInputElement;
    todSlider.addEventListener('input', () => {
      this.sunRig.timeHour = parseFloat(todSlider.value);
      updateDialVisual(this.sunRig.timeHour);
      this.sunRig.updateSunAndHdri();
    });

    bindRange('slSceneAmbient', 'valSceneAmbient', (v) => v.toFixed(2), (v) => {
      this.sunRig.hemiLight.intensity = v;
      for (const l of this.shopStudioLights) {
        if (l instanceof HemisphericLight) l.intensity = v * 0.5;
      }
      const shopSl = document.getElementById('slShopAmbientFill') as HTMLInputElement | null;
      const shopLbl = document.getElementById('valShopAmbientFill');
      if (shopSl) shopSl.value = String(Math.min(1.5, v));
      if (shopLbl) shopLbl.textContent = Math.min(1.5, v).toFixed(2);
    });
    bindRange('slSceneEnvInt', 'valSceneEnvInt', (v) => v.toFixed(2), (v) => {
      this.scene.environmentIntensity = Math.max(0.05, v);
    });
    bindRange('slSunInt', 'valSunInt', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.sunRig.sunIntensityScale = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slSkyExp', 'valSkyExp', (v) => `${v.toFixed(2)} EV`, (v) => {
      this.sunRig.skyExposure = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slLumens', 'valLumens', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.sunRig.interiorLumensScale = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slLens', 'valLens', (v) => `${Math.round(v)} mm`, (v) => {
      const fovRad = 2 * Math.atan(24 / (2 * v));
      this.walkCam.fov = fovRad;
      this.orbitCam.fov = fovRad;
    });
    bindRange('slExp', 'valExp', (v) => `${v.toFixed(2)} EV`, (v) => {
      this.sunRig.setExposureEV(v);
    });

    // Architectural Glass Fake HDRI Reflections Exposed Controls (Zero-Cost PBR Mirror!)
    bindRange('slGlassReflect', 'valGlassReflect', (v) => `${v.toFixed(1)}×`, (v) => {
      this.bpGen.setGlassSettings({ reflectivity: v });
    });
    bindRange('slGlassOpacity', 'valGlassOpacity', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.bpGen.setGlassSettings({ opacity: v });
    });
    bindRange('slGlassMetallic', 'valGlassMetallic', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.bpGen.setGlassSettings({ metallic: v });
    });

    // Always-On-Screen In-Game Audio ON/OFF Button (Synced in Editor Top Bar AND Game View Top Bar!)
    const syncAudioButtons = () => {
      const label = this.globalAudioMuted ? '🔇 Audio: OFF' : '🔊 Audio: ON';
      for (const id of ['btnGlobalAudioToggle', 'btnGameAudioToggle']) {
        const el = document.getElementById(id);
        if (el) {
          el.textContent = label;
          el.classList.toggle('active', !this.globalAudioMuted);
        }
      }
    };
    const toggleGlobalAudio = () => {
      this.globalAudioMuted = !this.globalAudioMuted;
      this.charController.getAudioEngine().setMuted(this.globalAudioMuted);
      syncAudioButtons();
      this.toast(this.globalAudioMuted ? '🔇 In-Game Audio Muted' : '🔊 In-Game Audio Enabled');
    };
    document.getElementById('btnGlobalAudioToggle')?.addEventListener('click', toggleGlobalAudio);
    document.getElementById('btnGameAudioToggle')?.addEventListener('click', toggleGlobalAudio);
    syncAudioButtons();

    // Trending Circular Pie-Chart Interior Floor Material Wheel (Available on ALL Example Properties!)
    this.buildFloorPieWheel();
    document.getElementById('btnOpenFloorPie')?.addEventListener('click', () => this.setFloorPieOpen(!this.floorPieOpen));
    document.getElementById('btnGameFloorPie')?.addEventListener('click', () => this.setFloorPieOpen(!this.floorPieOpen));
    document.getElementById('btnCloseFloorPie')?.addEventListener('click', () => this.setFloorPieOpen(false));
    document.getElementById('floorPieOverlay')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) this.setFloorPieOpen(false);
    });
  }

  private setFloorPieOpen(open: boolean): void {
    this.floorPieOpen = open;
    const el = document.getElementById('floorPieOverlay');
    if (el) el.classList.toggle('hidden', !open);
    if (open) {
      this.highlightActiveFloorPieSlice();
    }
  }

  private highlightActiveFloorPieSlice(): void {
    document.querySelectorAll<SVGGElement>('.floor-pie-wedge').forEach((g) => {
      g.classList.toggle('active', g.dataset.matid === this.activeFloorPieMatId);
    });
  }

  private readonly floorPieSlices: Array<{ id: string; label: string; short: string; color: string; textDark?: boolean }> = [
    { id: 'travertine_marble', label: 'Calacatta White Porcelain Tile', short: 'White Tile', color: '#f1f0ec', textDark: true },
    { id: 'oak_floor', label: 'Natural Oak Parquet', short: 'Oak Wood', color: '#b48a62' },
    { id: 'arch_concrete', label: 'Fair-Faced Architectural Concrete', short: 'Concrete', color: '#8f9398' },
    { id: 'charcoal_slate', label: 'Monolith Charcoal Slate', short: 'Dark Slate', color: '#333942' },
    { id: 'sandstone_cladding', label: 'Honed Highveld Sandstone', short: 'Sandstone', color: '#c8b28e', textDark: true },
    { id: 'exterior_deck_wood', label: 'Warm Teak Timber Flooring', short: 'Teak Wood', color: '#7d5b3b' },
  ];

  private stepFloorPieSlice(dir: -1 | 1): void {
    const curIdx = Math.max(0, this.floorPieSlices.findIndex((s) => s.id === this.activeFloorPieMatId));
    const nextIdx = (curIdx + dir + this.floorPieSlices.length) % this.floorPieSlices.length;
    const sl = this.floorPieSlices[nextIdx];
    this.activeFloorPieMatId = sl.id;
    const lbl = document.getElementById('floorPieActiveName');
    if (lbl) lbl.textContent = sl.label;
    this.highlightActiveFloorPieSlice();
  }

  private confirmActiveFloorPieSlice(): void {
    const sl = this.floorPieSlices.find((s) => s.id === this.activeFloorPieMatId) || this.floorPieSlices[0];
    this.applyInteriorFloorMaterial(sl.id, sl.label);
    this.setFloorPieOpen(false);
  }

  /** Builds a sleek 6-slice interactive SVG Circular Pie-Chart Interior Floor Material Selector! */
  private buildFloorPieWheel(): void {
    const host = document.getElementById('floorPieWheelHost');
    if (!host) return;
    const slices = this.floorPieSlices;

    const cx = 166;
    const cy = 166;
    const rOuter = 148;
    const rInner = 48;
    const n = slices.length;
    const step = (Math.PI * 2) / n;

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 332 332');
    svg.setAttribute('class', 'floor-pie-svg');

    slices.forEach((sl, idx) => {
      const a0 = -Math.PI * 0.5 + idx * step + 0.028;
      const a1 = -Math.PI * 0.5 + (idx + 1) * step - 0.028;
      const aMid = (a0 + a1) * 0.5;

      const x0o = cx + Math.cos(a0) * rOuter;
      const y0o = cy + Math.sin(a0) * rOuter;
      const x1o = cx + Math.cos(a1) * rOuter;
      const y1o = cy + Math.sin(a1) * rOuter;
      const x1i = cx + Math.cos(a1) * rInner;
      const y1i = cy + Math.sin(a1) * rInner;
      const x0i = cx + Math.cos(a0) * rInner;
      const y0i = cy + Math.sin(a0) * rInner;

      const d = [
        `M ${x0o.toFixed(1)} ${y0o.toFixed(1)}`,
        `A ${rOuter} ${rOuter} 0 0 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)}`,
        `L ${x1i.toFixed(1)} ${y1i.toFixed(1)}`,
        `A ${rInner} ${rInner} 0 0 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)}`,
        'Z',
      ].join(' ');

      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('class', `floor-pie-wedge${sl.id === this.activeFloorPieMatId ? ' active' : ''}`);
      g.dataset.matid = sl.id;

      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', sl.color);
      path.setAttribute('stroke', 'rgba(15, 23, 42, 0.85)');
      path.setAttribute('stroke-width', '2');
      g.appendChild(path);

      const lx = cx + Math.cos(aMid) * ((rOuter + rInner) * 0.52);
      const ly = cy + Math.sin(aMid) * ((rOuter + rInner) * 0.52);
      const text = document.createElementNS(svgNS, 'text');
      text.setAttribute('x', lx.toFixed(1));
      text.setAttribute('y', ly.toFixed(1));
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'middle');
      text.setAttribute('fill', sl.textDark ? '#0f172a' : '#f8fafc');
      text.setAttribute('font-size', '11.5');
      text.setAttribute('font-weight', '700');
      text.setAttribute('pointer-events', 'none');
      text.textContent = sl.short;
      g.appendChild(text);

      g.addEventListener('mouseenter', () => {
        const lbl = document.getElementById('floorPieActiveName');
        if (lbl) lbl.textContent = sl.label;
      });
      g.addEventListener('click', () => {
        this.applyInteriorFloorMaterial(sl.id, sl.label);
      });
      svg.appendChild(g);
    });

    // Center hub badge
    const hub = document.createElementNS(svgNS, 'circle');
    hub.setAttribute('cx', String(cx));
    hub.setAttribute('cy', String(cy));
    hub.setAttribute('r', String(rInner - 4));
    hub.setAttribute('fill', '#0b1220');
    hub.setAttribute('stroke', 'rgba(56, 189, 248, 0.6)');
    hub.setAttribute('stroke-width', '2');
    svg.appendChild(hub);

    const hubTxt = document.createElementNS(svgNS, 'text');
    hubTxt.setAttribute('x', String(cx));
    hubTxt.setAttribute('y', String(cy));
    hubTxt.setAttribute('text-anchor', 'middle');
    hubTxt.setAttribute('dominant-baseline', 'middle');
    hubTxt.setAttribute('fill', '#7dd3fc');
    hubTxt.setAttribute('font-size', '11');
    hubTxt.setAttribute('font-weight', '800');
    hubTxt.textContent = 'FLOORS';
    svg.appendChild(hubTxt);

    host.innerHTML = '';
    host.appendChild(svg);
  }

  /** Live-swaps ALL interior room floor slabs across the active property in 1 click! */
  private applyInteriorFloorMaterial(matId: string, label: string): void {
    this.activeFloorPieMatId = matId;
    let swapped = 0;
    for (const m of this.scene.meshes) {
      if (!m || m.isDisposed()) continue;
      if (m.metadata?.archType === 'floor' && m.metadata?.roomId) {
        this.superDuperMats?.unregisterMesh(m);
        this.matMgr.applyMaterialToMesh(m, matId);
        swapped++;
      }
    }
    for (const room of this.activeDesign.rooms) {
      room.floorMaterial = matId;
    }
    const lbl = document.getElementById('floorPieActiveName');
    if (lbl) lbl.textContent = `✓ ${label}`;
    this.highlightActiveFloorPieSlice();
    this.recordUndoState();
    this.toast(`🎨 Applied ${label} to ${swapped} interior floor surfaces!`);
  }

  private showBakingRoomSplash(visible: boolean): void {
    const el = document.getElementById('bakingRoomSplash');
    if (el) el.classList.toggle('hidden', !visible);
  }

  private showCloudNineSplash(visible: boolean): void {
    const el = document.getElementById('cloudNineSplash');
    if (el) el.classList.toggle('hidden', !visible);
  }

  private syncBakedLightmapToUvEditor(autoSwitchBackdrop: boolean): void {
    if (!this.uvEditor.targetMesh || this.uvEditor.targetMesh.isDisposed()) {
      const bakeList = this.activeResult?.bakeableMeshes || [];
      const fallbackMesh =
        (this.selectedNode instanceof Mesh ? this.selectedNode : null) ||
        bakeList.find((m) => !m.isDisposed() && !this.bakingEngine.isOpenExteriorSurface(m)) ||
        this.cubeGrid.meshes[0] ||
        bakeList[0] ||
        null;
      this.uvEditor.setTargetMesh(fallbackMesh);
    }
    const { url } = this.bakingEngine.getBakedPreviewDataUrlForMesh(this.uvEditor.targetMesh);
    const finalUrl = url || this.bakingEngine.getBakedPreviewDataUrl('wall') || this.bakingEngine.getBakedPreviewDataUrl('floor');
    if (autoSwitchBackdrop && finalUrl) {
      this.uvEditor.backdropMode = 'lightmap';
      this.uvEditor.uvChannel = 2;
      const sel = document.getElementById('selUvBackdrop') as HTMLSelectElement | null;
      if (sel) sel.value = 'lightmap';
      document.getElementById('btnUvChan1')?.classList.remove('active');
      document.getElementById('btnUvChan2')?.classList.add('active');
    }
    if (finalUrl) {
      this.uvEditor.setLightmapPreviewUrl(finalUrl);
    } else {
      this.uvEditor.render(this.bakingEngine.settings.resolution);
    }
  }

  private setSpawnPlotMode(mode: 'none' | 'playerSpawn' | 'npcPath'): void {
    this.spawnPlotMode = mode;
    if (mode !== 'none') {
      this.camDirPlotMode = 'none';
      this.surfacePlacer.cancel();
      this.updatePlacementHud(null);
      if (this.cubeGrid.active) this.setCubeGridMode(false);
    }
    const btnSpawn = document.getElementById('btnPlotPlayerSpawn');
    const btnNpc = document.getElementById('btnPlotCustomNpc');
    btnSpawn?.classList.toggle('active', mode === 'playerSpawn');
    btnNpc?.classList.toggle('active', mode === 'npcPath');
    this.canvas.style.cursor = mode !== 'none' ? 'crosshair' : '';
    this.renderSpawnAndNpcUI();
  }

  private renderSpawnAndNpcUI(): void {
    const coordsEl = document.getElementById('spawnCoordsLabel');
    if (coordsEl) {
      if (this.spawnNpcSys.hasCustomSpawn) {
        const p = this.spawnNpcSys.spawnPos;
        const deg = Math.round(((this.spawnNpcSys.spawnYawRad * 180) / Math.PI + 360) % 360);
        coordsEl.textContent = `✓ ${this.charSelector.selectedChar.name} Spawn: X ${p.x.toFixed(1)}m • Y ${p.y.toFixed(2)}m • Z ${p.z.toFixed(1)}m • Facing ${deg}°`;
      } else {
        coordsEl.textContent = `Default Exterior Spawn (${this.charSelector.selectedChar.name}) — click "Click-Place Spawn in 3D" to customize`;
      }
    }

    const draftCount = this.spawnNpcSys.draftWaypoints.length;
    const finishBtn = document.getElementById('btnFinishCustomNpc');
    const clearDraftBtn = document.getElementById('btnClearDraftNpc');
    const draftHint = document.getElementById('npcDraftHint');
    finishBtn?.classList.toggle('hidden', draftCount < 2);
    clearDraftBtn?.classList.toggle('hidden', draftCount === 0);
    if (draftHint) {
      const showHint = this.spawnPlotMode === 'npcPath' || draftCount > 0;
      draftHint.classList.toggle('hidden', !showHint);
      draftHint.textContent =
        draftCount === 0
          ? 'Click 2+ points on the 3D floor/grounds to plot a custom NPC spline path (Esc to cancel)...'
          : `Plotted ${draftCount} waypoint${draftCount === 1 ? '' : 's'} — click more points or click "✓ Spawn on Plotted Path"!`;
    }

    const list = document.getElementById('activeNpcList');
    const editorHost = document.getElementById('selectedNpcEditor');
    if (!list) return;
    if (this.spawnNpcSys.npcs.length === 0) {
      list.innerHTML =
        '<div class="camdir-empty">No background NPCs yet — spawn a predefined spline loop above or plot your own!</div>';
      editorHost?.classList.add('hidden');
      return;
    }

    list.innerHTML = '';
    for (const rt of this.spawnNpcSys.npcs) {
      const c = rt.config;
      const spec = CHARACTER_ROSTER.find((x) => x.id === c.characterId) || CHARACTER_ROSTER[0];
      const isSelected = this.spawnNpcSys.selectedNpcId === c.id;
      const row = document.createElement('div');
      row.className = 'camdir-item';
      row.style.flexDirection = 'column';
      row.style.alignItems = 'stretch';
      row.style.gap = '4px';
      row.style.cursor = 'pointer';
      if (isSelected) {
        row.style.borderColor = '#22d3ee';
        row.style.background = 'rgba(34, 211, 238, 0.14)';
      }
      row.addEventListener('click', () => {
        this.spawnNpcSys.selectNpc(c.id);
      });

      const idleCount = (c.waypointSpecs || []).filter((w) => w.kind === 'idle').length;
      const top = document.createElement('div');
      top.style.display = 'flex';
      top.style.justifyContent = 'space-between';
      top.style.alignItems = 'center';
      top.innerHTML = `<span style="font-weight:700;color:#f8fafc">${isSelected ? '🎯 ' : ''}${spec.badge || '🚶'} ${spec.name} • ${c.name}</span><span style="font-size:10px;color:#7dd3fc">${c.waypoints.length} pts • ${idleCount} idle</span>`;

      const ctrls = document.createElement('div');
      ctrls.className = 'npc-row-controls';

      const loopBtn = document.createElement('button');
      loopBtn.type = 'button';
      loopBtn.className = 'npc-mini-pill';
      loopBtn.textContent = c.closedLoop ? '🔄 Closed Loop' : '↔ Open Path';
      loopBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.spawnNpcSys.updateNpcSettings(c.id, { closedLoop: !c.closedLoop });
      });

      const speedLbl = document.createElement('span');
      speedLbl.style.fontSize = '10px';
      speedLbl.style.color = '#94a3b8';
      speedLbl.textContent = `${c.walkSpeedMps.toFixed(2)} m/s`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'npc-mini-pill danger';
      delBtn.textContent = '✕';
      delBtn.title = 'Remove Background NPC';
      delBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.spawnNpcSys.removeBackgroundNpc(c.id);
      });

      ctrls.append(loopBtn, speedLbl, delBtn);
      row.append(top, ctrls);
      list.appendChild(row);
    }

    // Individual Selected Spline & Per-Waypoint Motion / Idle Editor!
    if (editorHost) {
      const selRt = this.spawnNpcSys.npcs.find((n) => n.config.id === this.spawnNpcSys.selectedNpcId) || this.spawnNpcSys.npcs[0];
      if (!selRt) {
        editorHost.classList.add('hidden');
        return;
      }
      editorHost.classList.remove('hidden');
      const sc = selRt.config;
      const wSpecs = sc.waypointSpecs || [];
      const activeWpIdx = Math.max(0, Math.min(this.spawnNpcSys.selectedWpIndex, wSpecs.length - 1));
      const activeWp = wSpecs[activeWpIdx];

      editorHost.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'camdir-head';
      head.textContent = `🎯 SELECTED SPLINE: ${sc.name.toUpperCase()} (CLICK ANY POINT TO EDIT)`;
      editorHost.appendChild(head);

      // Spline-level settings row (Character, Loop Mode, Walk Speed)
      const splRow = document.createElement('div');
      splRow.className = 'npc-row-controls';
      splRow.style.marginBottom = '6px';

      const charToggle = document.createElement('button');
      charToggle.type = 'button';
      charToggle.className = 'npc-mini-pill';
      charToggle.textContent = sc.characterId === 'carla_01' ? '👩 Carla (Swap)' : '🧑 Alex (Swap)';
      charToggle.addEventListener('click', () => {
        void this.spawnNpcSys.changeNpcCharacter(sc.id, sc.characterId === 'carla_01' ? 'man_01' : 'carla_01');
      });

      const spdDn = document.createElement('button');
      spdDn.type = 'button';
      spdDn.className = 'npc-mini-pill';
      spdDn.textContent = 'Speed −';
      spdDn.addEventListener('click', () => {
        this.spawnNpcSys.updateNpcSettings(sc.id, { walkSpeedMps: Math.max(0.5, +(sc.walkSpeedMps - 0.15).toFixed(2)) });
      });

      const spdVal = document.createElement('span');
      spdVal.style.fontSize = '10px';
      spdVal.style.color = '#7dd3fc';
      spdVal.textContent = `${sc.walkSpeedMps.toFixed(2)} m/s`;

      const spdUp = document.createElement('button');
      spdUp.type = 'button';
      spdUp.className = 'npc-mini-pill';
      spdUp.textContent = '+';
      spdUp.addEventListener('click', () => {
        this.spawnNpcSys.updateNpcSettings(sc.id, { walkSpeedMps: Math.min(2.4, +(sc.walkSpeedMps + 0.15).toFixed(2)) });
      });

      splRow.append(charToggle, spdDn, spdVal, spdUp);
      editorHost.appendChild(splRow);

      // Per-Waypoint Selector Pills (click any waypoint #1..#N)
      const wpStrip = document.createElement('div');
      wpStrip.style.display = 'flex';
      wpStrip.style.flexWrap = 'wrap';
      wpStrip.style.gap = '4px';
      wpStrip.style.marginBottom = '6px';
      wSpecs.forEach((sp, idx) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'npc-mini-pill';
        pill.textContent = sp.kind === 'idle' ? `⭐ #${idx + 1} (${sp.idleSec.toFixed(1)}s)` : `🚶 #${idx + 1}`;
        if (idx === activeWpIdx) {
          pill.style.borderColor = '#22d3ee';
          pill.style.background = 'rgba(34, 211, 238, 0.28)';
          pill.style.color = '#ffffff';
        } else if (sp.kind === 'idle') {
          pill.style.borderColor = '#fbbf24';
          pill.style.color = '#fde68a';
        }
        pill.addEventListener('click', () => this.spawnNpcSys.selectNpc(sc.id, idx));
        wpStrip.appendChild(pill);
      });
      editorHost.appendChild(wpStrip);

      // Selected Waypoint Mode Toggle (Motion vs Idle) + Idle Duration Controls!
      if (activeWp) {
        const wpCtrl = document.createElement('div');
        wpCtrl.className = 'npc-row-controls';

        const btnMotion = document.createElement('button');
        btnMotion.type = 'button';
        btnMotion.className = 'npc-mini-pill';
        btnMotion.textContent = '🚶 Motion Point';
        if (activeWp.kind === 'motion') {
          btnMotion.style.borderColor = '#38bdf8';
          btnMotion.style.background = 'rgba(56, 189, 248, 0.25)';
        }
        btnMotion.addEventListener('click', () => this.spawnNpcSys.setWaypointKind(sc.id, activeWpIdx, 'motion'));

        const btnIdle = document.createElement('button');
        btnIdle.type = 'button';
        btnIdle.className = 'npc-mini-pill';
        btnIdle.textContent = '⭐ Idle Stop';
        if (activeWp.kind === 'idle') {
          btnIdle.style.borderColor = '#fbbf24';
          btnIdle.style.background = 'rgba(251, 191, 36, 0.25)';
          btnIdle.style.color = '#fef08a';
        }
        btnIdle.addEventListener('click', () => this.spawnNpcSys.setWaypointKind(sc.id, activeWpIdx, 'idle'));

        const durDn = document.createElement('button');
        durDn.type = 'button';
        durDn.className = 'npc-mini-pill';
        durDn.textContent = '−0.5s';
        durDn.addEventListener('click', () => this.spawnNpcSys.setWaypointIdleDuration(sc.id, activeWpIdx, activeWp.idleSec - 0.5));

        const durLbl = document.createElement('span');
        durLbl.style.fontSize = '10px';
        durLbl.style.color = '#fbbf24';
        durLbl.textContent = activeWp.kind === 'idle' ? `${activeWp.idleSec.toFixed(1)}s` : 'Pass-Through';

        const durUp = document.createElement('button');
        durUp.type = 'button';
        durUp.className = 'npc-mini-pill';
        durUp.textContent = '+0.5s';
        durUp.addEventListener('click', () => this.spawnNpcSys.setWaypointIdleDuration(sc.id, activeWpIdx, activeWp.idleSec + 0.5));

        wpCtrl.append(btnMotion, btnIdle, durDn, durLbl, durUp);
        if (wSpecs.length > 2) {
          const rmWp = document.createElement('button');
          rmWp.type = 'button';
          rmWp.className = 'npc-mini-pill danger';
          rmWp.textContent = '🗑 Pt';
          rmWp.title = 'Delete this waypoint';
          rmWp.addEventListener('click', () => this.spawnNpcSys.removeWaypoint(sc.id, activeWpIdx));
          wpCtrl.appendChild(rmWp);
        }
        editorHost.appendChild(wpCtrl);
      }
    }
  }

  private selectCadPaneTab(tab: string): void {
    document.querySelectorAll('.cad-pane-tab').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.cadtab === tab);
    });
    document.getElementById('cadModelLibraryPane')?.classList.toggle('hidden', tab !== 'models');
    document.getElementById('cadCharacterPane')?.classList.toggle('hidden', tab !== 'characters');
    document.getElementById('cadCameraDirectorPane')?.classList.toggle('hidden', tab !== 'camera');
    document.getElementById('cadSpawnsPane')?.classList.toggle('hidden', tab !== 'spawns');
    document.getElementById('cadUvEditorPane')?.classList.toggle('hidden', tab !== 'uv');
    document.getElementById('cadCloudNinePane')?.classList.toggle('hidden', tab !== 'cloudnine');
    document.getElementById('cadHorizonsPane')?.classList.toggle('hidden', tab !== 'horizons');
    document.getElementById('cadExportStudioPane')?.classList.toggle('hidden', tab !== 'export');
    this.spawnNpcSys?.setSpawnsTabActive(tab === 'spawns');

    if (tab === 'horizons') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 26 || this.splitPct >= 95) this.setSplitView(true, 34);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      const bodyEl = document.getElementById('superDuperHorizonsBody');
      if (bodyEl) this.superDuperHorizons?.openWorkspace(bodyEl);
      return;
    } else {
      this.superDuperHorizons?.closeWorkspace();
    }

    if (tab === 'models') {
      this.charSelector.setVisible(false);
      if (this.splitPct >= 95 || this.splitPct < 20) this.setSplitView(true, 45);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      this.renderCadModelLibraryUI();
    } else if (tab === 'characters') {
      if (this.splitPct < 30 || this.splitPct >= 95) this.setSplitView(true, 45);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      this.charSelector.setVisible(true);
    } else if (tab === 'camera') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 28 || this.splitPct >= 95) this.setSplitView(true, 42);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      this.renderCameraDirectorUI();
    } else if (tab === 'spawns') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 28 || this.splitPct >= 95) this.setSplitView(true, 42);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      void this.spawnNpcSys.setSelectedPlayerCharacter(this.charSelector.selectedChar);
      if (!this.spawnNpcSys.hasCustomSpawn) {
        // Auto-place the selected 3rd-person character live at the default exterior spawn so user immediately sees them in 3D!
        const def = this.getExteriorPlayerSpawn(this.activeDesign);
        const dir = def.look.subtract(def.pos);
        const yaw = Math.atan2(dir.x, dir.z);
        const groundPt = new Vector3(def.pos.x, Math.max(-0.18, def.pos.y - 1.55), def.pos.z);
        const sl = document.getElementById('slSpawnYaw') as HTMLInputElement | null;
        const val = document.getElementById('valSpawnYaw');
        const deg = Math.round(((yaw * 180) / Math.PI + 360) % 360);
        if (sl) sl.value = String(deg);
        if (val) val.textContent = `${deg}°`;
        void this.spawnNpcSys.setPlayerSpawn(groundPt, yaw);
      }
      this.renderSpawnAndNpcUI();
    } else if (tab === 'uv') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 28 || this.splitPct >= 95) this.setSplitView(true, 44);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      this.syncBakedLightmapToUvEditor(this.bakingEngine.isBaked);
      requestAnimationFrame(() => this.uvEditor.render(this.bakingEngine.settings.resolution));
    } else if (tab === 'cloudnine') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 28 || this.splitPct >= 95) this.setSplitView(true, 38);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      if (!this.cloudNineSplashShown) {
        this.cloudNineSplashShown = true;
        this.showCloudNineSplash(true);
      }
    } else if (tab === 'export') {
      this.charSelector.setVisible(false);
      if (this.splitPct < 28 || this.splitPct >= 95) this.setSplitView(true, 42);
      else this.applyAdaptiveSplitLayout(this.splitPct);
      this.refreshExportStudioAudit(true);
    } else {
      this.charSelector.setVisible(false);
      this.applyAdaptiveSplitLayout(this.splitPct);
    }
  }

  // ==================== 🚀 EXPORT STUDIO LOGIC ====================
  private readExportStudioConfig(): ExportStudioConfig {
    const val = (id: string, def = '') => ((document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? def).trim();
    const chk = (id: string, def = true) => (document.getElementById(id) as HTMLInputElement | null)?.checked ?? def;
    const shRes = parseInt(val('selExpShadows', '2048'), 10);
    const dpr = parseFloat(val('selExpDpr', '1.5'));
    return {
      projectTitle: val('expProjectTitle', this.activeDesign.name),
      projectSlug: val('expProjectSlug', this.activeDesign.id),
      steynCityPlotId: val('expPlotId', 'Steyn City Estates'),
      embedInIframe: chk('togExpIframe', true),
      showReturnToEstateBtn: chk('togExpBackBtn', true),
      renderBackend: (val('selExpBackend', 'auto') as ExportStudioConfig['renderBackend']) || 'auto',
      qualityTier: (val('selExpQuality', 'balanced') as ExportStudioConfig['qualityTier']) || 'balanced',
      shadowResolution: shRes === 0 ? 0 : shRes === 1024 ? 1024 : 2048,
      hardwareScalingCap: dpr >= 1.9 ? 2 : dpr <= 1.1 ? 1 : 1.5,
      autoBakeBeforeExport: chk('togExpAutoBake', true),
      includeArchitecture: chk('togExpArch', true),
      includeFurniture: chk('togExpFurn', true),
      includeCubeGrid: chk('togExpCubeGrid', true),
      includeFoliage: chk('togExpFoliage', false),
      includeBakedLightmaps: chk('togExpLightmaps', true),
      includeFullTextures: chk('togExpTextures', true),
      includePlayerSpawn: chk('togExpSpawn', true),
      includeBackgroundNpcs: chk('togExpNpcs', true),
      includeCameraSplines: chk('togExpCamSplines', true),
      includeCloudNine: chk('togExpCloudNine', true),
      includeGamepadControls: chk('togExpGamepad', true),
      githubRepoUrl: val('expGithubRepo', ''),
      githubBranch: val('expGithubBranch', 'main') || 'main',
      commitMessage: val('expCommitMsg', 'Deploy interactive Steyn City 3D walkthrough'),
    };
  }

  private buildExportWalkthroughPayload(): ExportWalkthroughPayload {
    const defSpawn = this.getExteriorPlayerSpawn(this.activeDesign);
    const spawnPos = this.spawnNpcSys.hasCustomSpawn
      ? this.spawnNpcSys.spawnPos
      : new Vector3(defSpawn.pos.x, Math.max(0, defSpawn.pos.y - 1.55), defSpawn.pos.z);
    const yawDeg = Math.round(((this.spawnNpcSys.spawnYawRad * 180) / Math.PI + 360) % 360);

    return {
      design: {
        id: this.activeDesign.id,
        name: this.activeDesign.name,
        category: this.activeDesign.category,
        totalAreaSqm: this.activeDesign.totalAreaSqm,
        widthM: this.activeDesign.widthM,
        depthM: this.activeDesign.depthM,
        storeyHeightM: this.activeDesign.storeyHeightM,
        tourStops: this.activeDesign.tourStops.map((s) => ({ label: s.name, pos: s.pos, look: s.look })),
      },
      playerSpawn: {
        position: { x: +spawnPos.x.toFixed(3), y: +spawnPos.y.toFixed(3), z: +spawnPos.z.toFixed(3) },
        yawDeg,
        characterId: this.charSelector.selectedChar.id,
        characterName: this.charSelector.selectedChar.name,
        isCustom: this.spawnNpcSys.hasCustomSpawn,
      },
      backgroundNpcs: this.spawnNpcSys.npcs.map((rt) => ({
        id: rt.config.id,
        name: rt.config.name,
        characterId: rt.config.characterId,
        closedLoop: rt.config.closedLoop,
        idleWaypointIndex: rt.config.idleWaypointIndex,
        idleDurationSec: rt.config.idleDurationSec,
        walkSpeedMps: rt.config.walkSpeedMps,
        waypoints: rt.config.waypoints.map((w) => ({ x: +w.x.toFixed(3), y: +w.y.toFixed(3), z: +w.z.toFixed(3) })),
      })),
      cameraDirector: {
        waypoints: this.camDirector.waypoints.map((w) => ({
          label: w.label,
          position: { x: +w.pos.x.toFixed(3), y: +w.pos.y.toFixed(3), z: +w.pos.z.toFixed(3) },
          target: { x: +w.look.x.toFixed(3), y: +w.look.y.toFixed(3), z: +w.look.z.toFixed(3) },
          lensMm: w.lensMm,
        })),
        zones: this.camDirector.zones.map((z) => ({
          label: z.label,
          center: { x: +z.center.x.toFixed(3), y: +z.center.y.toFixed(3), z: +z.center.z.toFixed(3) },
          radiusM: z.radiusM,
          lensMm: z.lensMm,
          followDistM: z.followDistM,
        })),
      },
      cloudNine: {
        hdriId: this.sunRig.activeHdriId,
        timeHour: this.sunRig.timeHour,
        giMethod: this.sunRig.giMethod,
        cinemaLook: this.sunRig.cinemaLook,
        skyVisibilityMode: this.skyClouds.skyVisibilityMode,
        weatherMode: this.cloudNineWeather.weatherMode,
        weatherIntensity: this.cloudNineWeather.weatherIntensity,
        fogDensity: this.cloudNineWeather.fogDensity,
        dayNightCycleEnabled: this.cloudNineWeather.dayNightCycleEnabled,
        dayNightSpeedHrsPerMin: this.cloudNineWeather.dayNightSpeedHrsPerMin,
        cloudCoverage: this.skyClouds.coverage,
        cloudDensity: this.skyClouds.density,
        cirrusAmount: this.skyClouds.cirrusAmount,
      },
      bakedLightmaps: {
        isBaked: this.bakingEngine.isBaked,
        resolution: this.bakingEngine.settings.resolution,
        wallPngDataUrl: this.bakingEngine.getBakedPreviewDataUrl('wall'),
        floorPngDataUrl: this.bakingEngine.getBakedPreviewDataUrl('floor'),
        ceilingPngDataUrl: this.bakingEngine.getBakedPreviewDataUrl('ceiling'),
      },
    };
  }

  private refreshExportStudioAudit(syncTitleIfDefault = false): void {
    const cfg = this.readExportStudioConfig();
    if (syncTitleIfDefault) {
      const titleInp = document.getElementById('expProjectTitle') as HTMLInputElement | null;
      const slugInp = document.getElementById('expProjectSlug') as HTMLInputElement | null;
      if (titleInp && (!titleInp.dataset.userEdited || !titleInp.value.trim())) {
        titleInp.value = `${this.activeDesign.name} — Steyn City`;
      }
      if (slugInp && (!slugInp.dataset.userEdited || !slugInp.value.trim())) {
        slugInp.value = `${this.activeDesign.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-steyn-city`;
      }
    }
    const meshes = collectScopedSceneMeshes(
      {
        propertyRoot: this.activeResult?.root,
        furnitureRoot: this.matMgr.furnitureParent,
        cubeGridRoot: this.cubeGrid.root,
        foliageRoot: this.foliageSystem.root,
      },
      cfg
    );
    const totalTris = meshes.reduce((acc, m) => acc + Math.floor(m.getTotalIndices() / 3), 0);
    const set = (id: string, txt: string) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };
    set('expStatGeo', `${meshes.length} meshes • ${(totalTris / 1000).toFixed(1)}k tris`);
    set(
      'expStatBake',
      this.bakingEngine.isBaked ? `✓ ${this.bakingEngine.settings.resolution}px Baked` : 'Auto-Bake Ready'
    );
    set(
      'expStatSpawn',
      `${this.spawnNpcSys.hasCustomSpawn ? 'Custom' : 'Default'} • ${this.spawnNpcSys.npcs.length} NPC${this.spawnNpcSys.npcs.length === 1 ? '' : 's'}`
    );
    set(
      'expStatEnv',
      `${this.skyClouds.skyVisibilityMode.replace(/_/g, ' ')} • ${this.cloudNineWeather.weatherMode}`
    );
  }

  private async runVercelGameExport(mode: 'zip' | 'github_push'): Promise<void> {
    const cfg = this.readExportStudioConfig();
    const banner = document.getElementById('expStatusBanner');
    const setBanner = (msg: string) => {
      if (banner) banner.textContent = msg;
    };

    try {
      if (cfg.autoBakeBeforeExport && !this.bakingEngine.isBaked && this.activeResult) {
        this.showModelDownloadProgress('Auto-Baking 2K Lightmaps', 12, 'Running Steps 1–4 before game export...');
        await this.executeBakingStep(4);
      }

      const meshes = collectScopedSceneMeshes(
        {
          propertyRoot: this.activeResult?.root,
          furnitureRoot: this.matMgr.furnitureParent,
          cubeGridRoot: this.cubeGrid.root,
          foliageRoot: this.foliageSystem.root,
        },
        cfg
      );
      if (meshes.length === 0) {
        this.toast('Enable at least one Scene Scope checkbox before exporting.');
        return;
      }

      const payload = this.buildExportWalkthroughPayload();
      this.showModelDownloadProgress('Building Vercel / GitHub Playable Game', 20, 'Exporting 1:1 metric scene & runtime...');
      const built = await buildPlayableVercelGameFiles(this.scene, meshes, cfg, payload, (pct, msg) => {
        this.showModelDownloadProgress('Building Vercel / GitHub Playable Game', pct, msg);
        setBanner(msg);
      });

      const mb = (built.glbSizeBytes / (1024 * 1024)).toFixed(2);
      const bridge = this.getDesktopBridge();

      if (mode === 'github_push' && bridge?.exportGithubVercelProject) {
        this.showModelDownloadProgress('Exporting to Folder & GitHub', 94, 'Writing project files & pushing to GitHub...');
        const res = await bridge.exportGithubVercelProject({
          slug: built.slug,
          files: built.files.map((f) => ({ path: f.path, base64: uint8ToBase64(f.data) })),
          githubRepoUrl: cfg.githubRepoUrl,
          branch: cfg.githubBranch,
          commitMessage: cfg.commitMessage,
          autoPush: Boolean(cfg.githubRepoUrl),
        });
        this.hideModelDownloadProgress(900);
        if (res.ok) {
          this.lastVercelDeployUrl = res.vercelImportUrl || 'https://vercel.com/new';
          document.getElementById('btnExpOpenVercel')?.classList.remove('hidden');
          const summary = `✓ Exported ${res.fileCount} files (${mb} MB GLB) → ${res.exportDir} • ${res.gitStatus}`;
          setBanner(summary);
          this.toast(res.pushed ? '🚀 Pushed to GitHub — Click "▲ Deploy on Vercel" to go live!' : `📁 Exported Vercel Project to ${res.exportDir}`);
        } else {
          setBanner(`Export error: ${res.error || 'Unknown error'}`);
          this.toast(`Export failed: ${res.error}`);
        }
      } else {
        const zipName = downloadPlayableGameZip(built.slug, built.files);
        this.lastVercelDeployUrl = cfg.githubRepoUrl
          ? `https://vercel.com/new/import?s=${encodeURIComponent(cfg.githubRepoUrl)}`
          : 'https://vercel.com/new';
        document.getElementById('btnExpOpenVercel')?.classList.remove('hidden');
        this.showModelDownloadProgress(`Exported ${zipName}`, 100, `${built.files.length} files (${mb} MB scene.glb) ready for GitHub → Vercel!`);
        this.hideModelDownloadProgress(1400);
        setBanner(`✓ Downloaded ${zipName} (${built.files.length} files, ${mb} MB GLB) — Push to GitHub & deploy on Vercel!`);
        this.toast(`🚀 Downloaded ${zipName} — Ready for GitHub → Vercel → Steyn City Estates!`);
      }
      this.refreshExportStudioAudit(false);
    } catch (err: any) {
      this.hideModelDownloadProgress(0);
      setBanner(`Export error: ${err?.message || 'Failed'}`);
      this.toast(`Export error: ${err?.message || 'Failed'}`);
    }
  }

  private async runFullScene3DExport(format: ModelExportFormatId): Promise<void> {
    const cfg = this.readExportStudioConfig();
    const banner = document.getElementById('expStatusBanner');
    try {
      const meshes = collectScopedSceneMeshes(
        {
          propertyRoot: this.activeResult?.root,
          furnitureRoot: this.matMgr.furnitureParent,
          cubeGridRoot: this.cubeGrid.root,
          foliageRoot: this.foliageSystem.root,
        },
        cfg
      );
      if (meshes.length === 0) {
        this.toast('Enable at least one Scene Scope checkbox to export 3D geometry.');
        return;
      }
      this.showModelDownloadProgress(
        `Exporting Full Scene (${format.toUpperCase()})`,
        22,
        `Packaging ${meshes.length} meshes + full PBR textures...`
      );
      const res = await exportFullScene3D(this.scene, meshes, cfg.projectSlug || this.activeDesign.id, format, (msg) => {
        this.showModelDownloadProgress(`Exporting Full Scene (${format.toUpperCase()})`, 65, msg);
        if (banner) banner.textContent = msg;
      });
      this.showModelDownloadProgress(`Exported ${res.fileName}`, 100, `${res.fileCount} files in 1 .ZIP!`);
      this.hideModelDownloadProgress(1200);
      const doneMsg = `✓ Exported Full Scene ${res.fileName} (${res.fileCount} files${res.hasNativeBlend ? ' incl. native .blend' : ''})!`;
      if (banner) banner.textContent = doneMsg;
      this.toast(`📦 ${doneMsg}`);
    } catch (err: any) {
      this.hideModelDownloadProgress(0);
      if (banner) banner.textContent = `3D Export error: ${err?.message || 'Failed'}`;
      this.toast(`3D Export error: ${err?.message || 'Failed'}`);
    }
  }

  // ==================== RIGHT-CLICK SELECTED MODEL RADIAL EXPORT PIE MENU ====================
  private setExportPieOpen(open: boolean): void {
    this.exportPieOpen = open;
    document.getElementById('exportPieOverlay')?.classList.toggle('hidden', !open);
  }

  private openExportPieAt(clientX: number, clientY: number): void {
    const stage = document.getElementById('viewportStage');
    const anchor = document.getElementById('exportPieAnchor');
    const badge = document.getElementById('exportPieModelName');
    if (!stage || !anchor) return;
    const rect = stage.getBoundingClientRect();
    const relX = Math.max(175, Math.min(rect.width - 175, clientX - rect.left));
    const relY = Math.max(185, Math.min(rect.height - 185, clientY - rect.top));
    anchor.style.left = `${relX}px`;
    anchor.style.top = `${relY}px`;
    if (badge) badge.textContent = `📦 Export: ${this.getSelectedLabel()}`;
    this.setExportPieOpen(true);
  }

  private buildExportPieMenu(): void {
    const host = document.getElementById('exportPieWheelHost');
    if (!host) return;
    const slices: Array<{ id: ModelExportFormatId; short: string; sub: string; color: string }> = [
      { id: 'blend', short: '.BLEND', sub: 'Blender + Maps', color: '#ea7600' },
      { id: 'glb', short: '.GLB', sub: 'Binary + ZIP', color: '#0284c7' },
      { id: 'gltf', short: '.GLTF', sub: 'JSON + Textures', color: '#0d9488' },
      { id: 'obj', short: '.OBJ', sub: '+ .MTL + Maps', color: '#7c3aed' },
      { id: 'stl', short: '.STL', sub: 'CAD / 3D Print', color: '#475569' },
      { id: 'bundle', short: 'ALL ZIP', sub: 'Every Format', color: '#059669' },
    ];

    const cx = 150, cy = 150, rOuter = 138, rInner = 46;
    const step = (Math.PI * 2) / slices.length;
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 300 300');

    slices.forEach((sl, idx) => {
      const a0 = -Math.PI * 0.5 + idx * step + 0.032;
      const a1 = -Math.PI * 0.5 + (idx + 1) * step - 0.032;
      const aMid = (a0 + a1) * 0.5;
      const x0o = cx + Math.cos(a0) * rOuter, y0o = cy + Math.sin(a0) * rOuter;
      const x1o = cx + Math.cos(a1) * rOuter, y1o = cy + Math.sin(a1) * rOuter;
      const x1i = cx + Math.cos(a1) * rInner, y1i = cy + Math.sin(a1) * rInner;
      const x0i = cx + Math.cos(a0) * rInner, y0i = cy + Math.sin(a0) * rInner;

      const d = `M ${x0o.toFixed(1)} ${y0o.toFixed(1)} A ${rOuter} ${rOuter} 0 0 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)} L ${x1i.toFixed(1)} ${y1i.toFixed(1)} A ${rInner} ${rInner} 0 0 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)} Z`;

      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('class', 'export-pie-wedge');

      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', sl.color);
      path.setAttribute('stroke', 'rgba(11, 18, 32, 0.92)');
      path.setAttribute('stroke-width', '2.2');
      g.appendChild(path);

      const lx = cx + Math.cos(aMid) * ((rOuter + rInner) * 0.53);
      const ly = cy + Math.sin(aMid) * ((rOuter + rInner) * 0.53);
      const t1 = document.createElementNS(svgNS, 'text');
      t1.setAttribute('x', lx.toFixed(1));
      t1.setAttribute('y', (ly - 6).toFixed(1));
      t1.setAttribute('text-anchor', 'middle');
      t1.setAttribute('dominant-baseline', 'middle');
      t1.setAttribute('fill', '#ffffff');
      t1.setAttribute('font-size', '12.5');
      t1.setAttribute('font-weight', '800');
      t1.setAttribute('pointer-events', 'none');
      t1.textContent = sl.short;
      g.appendChild(t1);

      const t2 = document.createElementNS(svgNS, 'text');
      t2.setAttribute('x', lx.toFixed(1));
      t2.setAttribute('y', (ly + 9).toFixed(1));
      t2.setAttribute('text-anchor', 'middle');
      t2.setAttribute('dominant-baseline', 'middle');
      t2.setAttribute('fill', 'rgba(255,255,255,0.84)');
      t2.setAttribute('font-size', '8.8');
      t2.setAttribute('font-weight', '600');
      t2.setAttribute('pointer-events', 'none');
      t2.textContent = sl.sub;
      g.appendChild(t2);

      g.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setExportPieOpen(false);
        void this.triggerSelectedModelExport(sl.id);
      });
      svg.appendChild(g);
    });

    const hub = document.createElementNS(svgNS, 'circle');
    hub.setAttribute('cx', String(cx));
    hub.setAttribute('cy', String(cy));
    hub.setAttribute('r', String(rInner - 4));
    hub.setAttribute('fill', '#0b1220');
    hub.setAttribute('stroke', 'rgba(56, 189, 248, 0.72)');
    hub.setAttribute('stroke-width', '2');
    hub.style.cursor = 'pointer';
    hub.addEventListener('click', () => this.setExportPieOpen(false));
    svg.appendChild(hub);

    const hubTxt = document.createElementNS(svgNS, 'text');
    hubTxt.setAttribute('x', String(cx));
    hubTxt.setAttribute('y', String(cy));
    hubTxt.setAttribute('text-anchor', 'middle');
    hubTxt.setAttribute('dominant-baseline', 'middle');
    hubTxt.setAttribute('fill', '#7dd3fc');
    hubTxt.setAttribute('font-size', '10.5');
    hubTxt.setAttribute('font-weight', '800');
    hubTxt.setAttribute('pointer-events', 'none');
    hubTxt.textContent = 'EXPORT';
    svg.appendChild(hubTxt);

    host.innerHTML = '';
    host.appendChild(svg);
  }

  private async triggerSelectedModelExport(format: ModelExportFormatId): Promise<void> {
    let meshes: AbstractMesh[] = [];
    let label = this.getSelectedLabel();
    if (this.selectedFurniture) {
      meshes = this.selectedFurniture.meshes.filter((m) => !m.isDisposed() && m.getTotalVertices() > 0);
      label = this.selectedFurniture.name;
    } else if (this.selectedNode instanceof AbstractMesh && !this.selectedNode.isDisposed()) {
      meshes = [this.selectedNode];
    }
    if (meshes.length === 0) {
      this.toast('Select any 3D model or architectural mesh first, then Right-Click to export!');
      return;
    }

    this.showModelDownloadProgress(`Exporting "${label}" (${format.toUpperCase()})`, 25, 'Collecting geometry & PBR textures...');
    try {
      const res = await exportSelectedModelAsZip(this.scene, meshes, label, format, (msg) => {
        this.showModelDownloadProgress(`Exporting "${label}"`, 65, msg);
      });
      this.showModelDownloadProgress(`Exported ${res.fileName}`, 100, `${res.fileCount} files packaged in 1 .ZIP!`);
      this.hideModelDownloadProgress(1200);
      this.toast(
        `📦 Downloaded ${res.fileName} (${res.fileCount} files${res.hasNativeBlend ? ' incl. native .blend' : ''})!`
      );
    } catch (err: any) {
      this.hideModelDownloadProgress(0);
      this.toast(`Export error: ${err?.message || 'Failed'}`);
    }
  }

  private activateLeftTab(tabName: string): void {
    document.querySelectorAll('.dock-tab').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.ltab === tabName);
    });
    ['outliner', 'materials', 'models', 'ies', 'baking'].forEach((id) => {
      document.getElementById(`ltab-${id}`)?.classList.toggle('hidden', id !== tabName);
    });
  }

  private switchToOrbit(): void {
    this.autoTourPlaying = false;
    this.camGlide = null;
    if (this.charController?.active) {
      this.charController.deactivate();
    }
    this.walkCam.detachControl();
    this.scene.activeCamera = this.orbitCam;
    this.archInkPostProcess?.setMainCamera(this.orbitCam);
    this.orbitCam.attachControl(false, true, 2);
    document.getElementById('btnCamOrbit')?.classList.add('active');
    document.getElementById('btnCamWalk')?.classList.remove('active');
    document.getElementById('btnCamPlayer')?.classList.remove('active');
    document.getElementById('doorPromptPill')?.classList.add('hidden');
    document.getElementById('walkthroughInteractiveBar')?.classList.add('hidden');
    document.getElementById('btnWtViewMode')?.classList.add('hidden');
  }
}

async function bootstrapArchvizStudioPro(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const engineRes = await createStudioEngine(canvas);
  new ArchvizStudioProApp(engineRes);
}

void bootstrapArchvizStudioPro();
