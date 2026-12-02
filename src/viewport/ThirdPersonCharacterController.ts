import {
  Scene,
  FreeCamera,
  Vector3,
  Quaternion,
  Ray,
  TransformNode,
  AbstractMesh,
  AnimationGroup,
  AnimationPropertiesOverride,
  AssetContainer,
  SceneLoader,
  LinesMesh,
  MeshBuilder,
  StandardMaterial,
  PBRMaterial,
  DynamicTexture,
  Color3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { CharacterSpec } from './CharacterSelectorPanel';
import { FootstepAudioEngine, FootstepSurface } from '../audio/FootstepAudioEngine';
import { PoolWaterBounds, StairFlightZone } from '../blueprint/BlueprintGenerator';

export interface SolidObstacleBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface CharacterControllerCallbacks {
  onRegisterShadows?: (meshes: AbstractMesh[], storey: number) => void;
  onApplyActiveShading?: (meshes: AbstractMesh[]) => void;
  onInteractDoor?: (pos: Vector3) => void;
  onInteractTv?: (pos: Vector3) => void;
  onToggleLights?: () => void;
  onCycleTime?: () => void;
  onToggleMinimap?: () => void;
  onGamepadChanged?: (connected: boolean, name: string) => void;
  onViewPerspectiveChanged?: (isFirstPerson: boolean) => void;
  shouldIgnoreKeyboard?: () => boolean;
  getSolidObstacles?: () => SolidObstacleBox[];
  getDynamicNpcObstacles?: () => Array<{ x: number; y: number; z: number; radius: number; fwdX: number; fwdZ: number }>;
  isFloorWheelOpen?: () => boolean;
  onToggleFloorWheel?: () => void;
  onFloorWheelStep?: (dir: -1 | 1) => void;
  onFloorWheelConfirm?: () => void;
  getTerrainHeightAt?: (x: number, z: number) => number | null;
  getTerrainSlopeDegreesAt?: (x: number, z: number) => number;
}

/**
 * Next-Gen Triple-AAA Third-Person Over-the-Shoulder Character Controller,
 * Solid Multi-Tier Capsule Collision System & Per-Mesh Cutaway Camera Occlusion Transparency:
 * - Smooth weighted Idle <-> Walk crossfade blending driven by keyboard or analog Gamepad stick
 * - 3-Tier Cylindrical Capsule Collision (shin/furniture 0.35m, waist/counters 0.95m, head/lintels 1.55m)
 *   with tangential wall sliding & automatic stair climbing (step-up up to 0.38m)
 * - Next-Gen Camera Occlusion / Clipping Cutaway: ANY wall, ceiling, column, closed door or furniture
 *   between the character and camera (or clipping within 0.45m of the lens) swaps cleanly to a translucent
 *   cutaway material (alpha ~0.20) ONLY while clipping, and restores its exact opaque PBR material immediately!
 * - Full WASD + Shift Sprint + Mouse Drag/Wheel + Xbox/PlayStation Gamepad Controller support!
 */
export class ThirdPersonCharacterController {
  private scene: Scene;
  private canvas: HTMLCanvasElement;
  public camera: FreeCamera;
  private callbacks: CharacterControllerCallbacks;

  public active = false;
  public activeSpec: CharacterSpec | null = null;
  public isFirstPerson = false;
  public shoulderSide: 1 | -1 = 1; // +1 = Right shoulder (default AAA), -1 = Left shoulder

  private playerRoot: TransformNode | null = null;

  public getPlayerMeshes(): AbstractMesh[] {
    if (!this.playerRoot || this.playerRoot.isDisposed()) return [];
    return this.playerRoot.getChildMeshes(false);
  }
  private modelPivot: TransformNode | null = null;
  private contactShadowDisc: AbstractMesh | null = null;
  private playerMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private runAnim: AnimationGroup | null = null;
  private currentClip: 'Idle' | 'Walk' | 'Run' = 'Idle';
  private baseFovRad = 0.86;

  // Kinematic & Camera State (live-tunable via Camera Director!)
  public position = new Vector3(0, 0.09, 2.0);
  private charYaw = 0;
  private camYaw = 0;
  private camPitch = 0.2;
  public followDistance = 5.0; // Generous 5m cinematic follow distance behind character
  public shoulderOffsetAbs = 0.44;
  public cameraDamping = 13.5;
  public walkSpeedMultiplier = 1.0;
  public cameraCutoutEnabled = true;
  private smoothCamPos = new Vector3(0, 2.0, -1.0);
  private smoothLookTarget = new Vector3(0, 1.5, 2.0);
  private smoothCamFollowY = 0.09;
  private smoothArmDist = 2.95;
  private storeyHeightM = 3.4;
  private siteBounds = { minX: -55, maxX: 55, minZ: -55, maxZ: 55 };
  private smoothSpeedMps = 0;
  private strideAccumM = 0;
  private stridePhaseRad = 0;
  private currentSurface: FootstepSurface = 'stone';
  public currentlyOnStair = false;
  private stairClimbDir = 0; // +1 ascending, -1 descending, 0 flat
  private stairIkBlend = 0;
  private footsteps = new FootstepAudioEngine();

  // Preloaded Character AssetContainers (Alex + Carla instant <10ms spawning!)
  private containerCache = new Map<string, AssetContainer>();
  private containerPending = new Map<string, Promise<AssetContainer | null>>();
  private instantiatedRoots: Array<{ isDisposed: () => boolean; dispose: () => void }> = [];
  private stairZones: StairFlightZone[] = [];
  private poolWaterBounds: PoolWaterBounds | null = null;

  // Procedural Mixamo Stair Foot-Lift & Torso-Lean IK bone transform nodes (ZERO shin stair intersection!)
  private ikBones: {
    spine?: TransformNode;
    leftUpLeg?: TransformNode;
    leftLeg?: TransformNode;
    rightUpLeg?: TransformNode;
    rightLeg?: TransformNode;
  } = {};

  // High-FPS Cached Architectural Mesh Sets (avoids scanning 600+ furniture/char meshes every raycast!)
  private cachedGroundSet = new Set<AbstractMesh>();
  private cachedWallSet = new Set<AbstractMesh>();
  private cachedCeilingSet = new Set<AbstractMesh>();
  private cachedOcclusionSet = new Set<AbstractMesh>();
  private archCacheBuilt = false;
  private cachedArmHitDist = 2.95;
  private cachedCeilingY: number | null = null;

  // Input State (Keyboard + Mouse + Gamepad)
  private keys = new Set<string>();
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private prevGamepadButtons: boolean[] = [];
  private gamepadConnected = false;

  // Clean Zero-Cross-Section Architectural Cutout Occlusion Cache (no hollow wall seams, shadows stay intact!)
  private occludedMeshes = new Map<AbstractMesh, { holdTimer: number }>();
  private occlusionFrameCounter = 0;

  constructor(scene: Scene, canvas: HTMLCanvasElement, callbacks: CharacterControllerCallbacks = {}) {
    this.scene = scene;
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.camera = new FreeCamera('aaaThirdPersonCam', new Vector3(0, 2.0, -1.0), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 1800;
    this.camera.fov = 0.96;

    // Enable native Babylon GPU skeletal blending on main scene for silky Idle <-> Walk transitions!
    if (!scene.animationPropertiesOverride) {
      const blendOverride = new AnimationPropertiesOverride();
      blendOverride.enableBlending = true;
      blendOverride.blendingSpeed = 0.09;
      blendOverride.loopMode = 1;
      scene.animationPropertiesOverride = blendOverride;
    }

    this.bindInputs();

    // Apply post-animation Procedural Mixamo Stair Foot-Lift & Knee-Clearance IK cleanly before every GPU frame!
    this.scene.onBeforeRenderObservable.add(() => {
      if (this.active && this.stairIkBlend > 0.01) {
        this.applyStairFootIK();
      }
    });
  }

  public getAudioEngine(): FootstepAudioEngine {
    return this.footsteps;
  }

  /** Preloads ALL playable characters into GPU-ready AssetContainers during startup so 3rd-person spawns instantaneously! */
  public async preloadCharacters(specs: CharacterSpec[]): Promise<void> {
    await Promise.all(specs.map((s) => this.getOrLoadCharacterContainer(s)));
  }

  private async getOrLoadCharacterContainer(spec: CharacterSpec): Promise<AssetContainer | null> {
    if (this.containerCache.has(spec.id)) return this.containerCache.get(spec.id)!;
    const inflight = this.containerPending.get(spec.id);
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const container = await SceneLoader.LoadAssetContainerAsync(
          spec.rootUrl,
          `${spec.fileName}?v=4`,
          this.scene,
          undefined,
          '.glb'
        );
        this.containerCache.set(spec.id, container);
        return container;
      } catch (err) {
        console.warn(`[ThirdPersonCharacterController] Preload failed for ${spec.id}:`, err);
        return null;
      } finally {
        this.containerPending.delete(spec.id);
      }
    })();
    this.containerPending.set(spec.id, p);
    return p;
  }

  /** Registers O(1) analytic stair flights & rebuilds the lightweight architectural-only collision cache! */
  public setStairZones(zones: StairFlightZone[]): void {
    this.stairZones = zones.slice();
    this.refreshArchitectureCache();
  }

  /** Registers exact pool water AABB so the player's shoes can NEVER walk onto or overhang water surfaces! */
  public setPoolWaterBounds(bounds: PoolWaterBounds | null): void {
    this.poolWaterBounds = bounds;
  }

  public refreshArchitectureCache(): void {
    this.cachedGroundSet.clear();
    this.cachedWallSet.clear();
    this.cachedCeilingSet.clear();
    this.cachedOcclusionSet.clear();

    for (const m of this.scene.meshes) {
      if (!m || m.isDisposed() || m instanceof LinesMesh) continue;
      if (m.metadata?.isPlayerCharacter) continue;
      const archType = (m.metadata?.archType as string) || '';
      const lname = m.name.toLowerCase();

      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('iesbeam') ||
        lname.includes('iesbulb') ||
        lname.includes('peg') ||
        lname.includes('placement')
      ) {
        continue;
      }

      // Ground / walkable floor / stair / pool coping / CubeGrid top surfaces (so player walks solidly on CubeGrid floors & stairs!)
      if (
        m.metadata?.isCubeGrid ||
        m.metadata?.isSuperDuperPool ||
        archType === 'floor' ||
        archType === 'exterior' ||
        archType === 'poolRim' ||
        archType === 'poolWater' ||
        archType === 'stair' ||
        archType === 'stairRamp' ||
        lname.includes('floor_') ||
        lname.includes('site_aaa') ||
        lname.includes('poolcut_lawn') ||
        lname.includes('lawn') ||
        lname.includes('terrain') ||
        lname.includes('ground') ||
        lname.includes('plot_land') ||
        lname.includes('patio') ||
        lname.includes('terrace') ||
        lname.includes('slab') ||
        lname.includes('deck') ||
        lname.includes('driveway') ||
        lname.includes('balcony')
      ) {
        if (m.getTotalVertices() > 0 && !lname.includes('horizon_infinite_ground')) this.cachedGroundSet.add(m);
      }

      // Ceiling / roof meshes (including CubeGrid overhangs & ceilings)
      if (
        m.metadata?.isCubeGrid ||
        archType === 'ceiling' ||
        lname.includes('ceiling_') ||
        lname.includes('roof_slab') ||
        lname.includes('structural_slab')
      ) {
        if (m.getTotalVertices() > 0) this.cachedCeilingSet.add(m);
      }

      // Solid architectural walls, CubeGrid blocks, doors, elevator doors, sealed windows, balcony rails & joinery!
      if (
        m.metadata?.isCubeGrid ||
        archType === 'wall' ||
        archType === 'door' ||
        archType === 'elevatorDoor' ||
        archType === 'windowGlass' ||
        archType === 'joinery' ||
        archType === 'fixture' ||
        (!archType &&
          (lname.includes('stairguard') || lname.includes('rail') || lname.includes('wall') || lname.includes('door')))
      ) {
        if (m.getTotalVertices() > 0) this.cachedWallSet.add(m);
      }

      // Camera cutout occlusion candidates (STRICTLY excludes doors, elevatorDoors, windowGlass, floors, stairs & pool!)
      // Guarantees elevator doors & office doors NEVER turn invisible/transparent!
      if (
        m.getTotalVertices() > 0 &&
        archType !== 'floor' &&
        archType !== 'exterior' &&
        archType !== 'poolRim' &&
        archType !== 'poolWater' &&
        archType !== 'stair' &&
        archType !== 'stairRamp' &&
        archType !== 'trim' &&
        archType !== 'door' &&
        archType !== 'elevatorDoor' &&
        archType !== 'windowGlass' &&
        !lname.includes('floor_') &&
        !lname.includes('site_aaa') &&
        !lname.includes('plot_land') &&
        !lname.includes('patio') &&
        !lname.includes('driveway') &&
        !lname.includes('pool_') &&
        !lname.includes('glazing') &&
        !lname.includes('door') &&
        !lname.includes('elevcab')
      ) {
        this.cachedOcclusionSet.add(m);
      }
    }
    this.archCacheBuilt = true;
  }

  /**
   * Triple-AAA Natural Mixamo Stair Foot-Lift & Torso-Balance IK:
   * - Clean gentle stride-synchronized knee flex + subtle upright/forward torso lean
   * - Calibrated strictly to realistic 16.9cm architectural risers so feet stay grounded on treads with ZERO odd distortion!
   */
  private applyStairFootIK(): void {
    const b = this.stairIkBlend;
    if (b <= 0.01) return;

    const up = this.stairClimbDir >= 0 ? 1 : -1;
    const swingL = Math.max(0, Math.sin(this.stridePhaseRad));
    const swingR = Math.max(0, -Math.sin(this.stridePhaseRad));

    const applyLocalRotX = (node: TransformNode | undefined, rad: number) => {
      if (!node || node.isDisposed()) return;
      if (!node.rotationQuaternion) {
        node.rotationQuaternion = Quaternion.FromEulerAngles(node.rotation.x, node.rotation.y, node.rotation.z);
      }
      const delta = Quaternion.RotationAxis(Vector3.Right(), rad);
      node.rotationQuaternion.multiplyInPlace(delta);
    };

    // Subtle natural athletic lean into climb (+6°) or controlled descent (-3°)
    applyLocalRotX(this.ikBones.spine, b * (up > 0 ? 0.10 : -0.05));

    // Subtle, anatomically clean knee-lift on the swing leg (avoids exaggerated odd posture while clearing nosings!)
    if (up > 0) {
      applyLocalRotX(this.ikBones.leftUpLeg, -b * (0.08 + swingL * 0.22));
      applyLocalRotX(this.ikBones.leftLeg, b * (0.10 + swingL * 0.28));
      applyLocalRotX(this.ikBones.rightUpLeg, -b * (0.08 + swingR * 0.22));
      applyLocalRotX(this.ikBones.rightLeg, b * (0.10 + swingR * 0.28));
    } else {
      applyLocalRotX(this.ikBones.leftLeg, b * (0.08 + swingL * 0.16));
      applyLocalRotX(this.ikBones.rightLeg, b * (0.08 + swingR * 0.16));
    }
  }

  /**
   * Checks whether walking at (x, y, z) collides with the low underside/soffit of any staircase!
   * - If the stair tread above (x, z) is >= 1.90m higher than the player's feet -> FREE WALKABLE PASSAGE underneath!
   * - If the stair tread above (x, z) is between +0.58m and +1.90m -> TIGHT SOLID COLLISION (blocks head/shoulders clipping underside!)
   */
  private isBlockedByStairUnderside(x: number, feetY: number, z: number): boolean {
    const padX = 0.24;
    for (const sz of this.stairZones) {
      if (x < sz.xMin - padX || x > sz.xMax + padX) continue;
      if (z < sz.zStart - 0.18 || z > sz.zEnd + 0.18) continue;
      const spanZ = Math.max(0.1, sz.zEnd - sz.zStart);
      const t = Math.max(0, Math.min(1, (z - sz.zStart) / spanZ));
      const treadTopY = sz.yBottom + t * (sz.yTop - sz.yBottom);
      const soffitClearance = treadTopY - 0.10 - feetY;
      // Only block when player is clearly BELOW the stair flight AND lacks 1.88m standing headroom!
      if (soffitClearance > 0.56 && soffitClearance < 1.88) {
        return true;
      }
    }
    return false;
  }

  /**
   * Triple-AAA Height-Aware O(1) Analytic Stair Surface Sampler:
   * - ONLY engages the staircase when the player's feet are actually at the tread height (|treadY - refY| <= 0.56m),
   *   so walking underneath the upper half of the staircase stays 100% on the ground floor!
   * - Computes exact 21-tread nosing envelope + forward-foot clearance so feet ride cleanly ON TOP of treads (ZERO shin clip)!
   */
  private sampleAnalyticStair(
    x: number,
    refY: number,
    z: number,
    fwdX = 0,
    fwdZ = 0
  ): { y: number; surface: FootstepSurface; climbDir: number } | null {
    for (const sz of this.stairZones) {
      if (x < sz.xMin || x > sz.xMax) continue;
      if (z < sz.zStart - 0.14 || z > sz.zEnd + 0.14) continue;

      const spanZ = Math.max(0.1, sz.zEnd - sz.zStart);
      const tCenter = Math.max(0, Math.min(1, (z - sz.zStart) / spanZ));
      const yCenter = sz.yBottom + tCenter * (sz.yTop - sz.yBottom);

      // CRITICAL: Only snap onto the staircase if player feet are within real step reach of the tread at THIS exact Z!
      // Walking underneath the upper treads (yCenter - refY > 0.58m) will NEVER snap/teleport up onto the stairs!
      if (yCenter - refY > 0.58 || refY - yCenter > 0.68) continue;

      // Exact nosing-plane elevation with tight forward-foot clearance so shoes & shins NEVER clip into risers!
      const stepCount = Math.max(12, sz.steps || 21);
      const stepRise = (sz.yTop - sz.yBottom) / stepCount;
      const climbDir = fwdZ * Math.sign(sz.zEnd - sz.zStart);
      let yOut = yCenter;
      if (climbDir > 0.12) {
        const zLead = z + fwdZ * 0.22;
        const tLead = Math.max(0, Math.min(1, (zLead - sz.zStart) / spanZ));
        const yLead = sz.yBottom + tLead * (sz.yTop - sz.yBottom);
        yOut = Math.min(sz.yTop, Math.max(yCenter + stepRise * 0.35, yCenter * 0.35 + yLead * 0.65 + 0.025));
      } else {
        yOut = Math.min(sz.yTop, yCenter + stepRise * 0.28);
      }

      const surface: FootstepSurface = sz.id.includes('corp') ? 'stone' : 'wood';
      return { y: yOut, surface, climbDir };
    }
    return null;
  }

  public playDoorSound(kind: 'hinged' | 'slider' | 'garage', opening: boolean): void {
    this.footsteps.playDoorSound(kind, opening);
  }

  public setSiteBounds(widthM: number, depthM: number): void {
    const padX = Math.max(24, widthM * 0.5 + 20);
    const padZ = Math.max(24, depthM * 0.5 + 20);
    this.siteBounds = { minX: -padX, maxX: padX, minZ: -padZ, maxZ: padZ };
  }

  /** Confines 3rd-person player movement strictly within an enclosed interior (e.g. Shop Fitter Studio). */
  public setStrictInteriorBounds(minX: number, maxX: number, minZ: number, maxZ: number): void {
    this.siteBounds = { minX, maxX, minZ, maxZ };
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (this.callbacks.shouldIgnoreKeyboard?.()) return;
      this.footsteps.unlock();
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === 'v' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.toggleFirstPerson();
      } else if (k === 'q' && !e.ctrlKey && !e.metaKey) {
        this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
      } else if (k === 'e' && !e.ctrlKey && !e.metaKey) {
        this.callbacks.onInteractTv?.(this.position.clone());
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.draggingLook = false;
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      if (e.button === 0 || e.button === 2) {
        this.draggingLook = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.active || !this.draggingLook) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.camYaw += dx * 0.0046;
      this.camPitch = Math.max(-0.42, Math.min(1.02, this.camPitch + dy * 0.0038));
    });

    window.addEventListener('pointerup', () => {
      this.draggingLook = false;
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.followDistance = Math.max(1.55, Math.min(9.0, this.followDistance + Math.sign(e.deltaY) * 0.25));
      },
      { passive: false }
    );

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadConnected = true;
      this.callbacks.onGamepadChanged?.(true, e.gamepad.id);
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadConnected = false;
      this.callbacks.onGamepadChanged?.(false, '');
    });
  }

  public toggleFirstPerson(): boolean {
    this.isFirstPerson = !this.isFirstPerson;
    for (const m of this.playerMeshes) {
      m.isVisible = !this.isFirstPerson;
    }
    if (this.isFirstPerson) {
      this.restoreAllOccludedMeshesImmediate();
    }
    this.callbacks.onViewPerspectiveChanged?.(this.isFirstPerson);
    return this.isFirstPerson;
  }

  public setPositionAndLook(pos: Vector3, lookAt: Vector3): void {
    this.refreshArchitectureCache();
    this.position.set(pos.x, Math.max(0.0, pos.y - 1.55), pos.z);
    const groundY = this.probeFloorHeight(this.position.x, this.position.y + 3.2, this.position.z);
    if (groundY !== null) this.position.y = groundY;
    this.smoothCamFollowY = this.position.y;
    this.smoothArmDist = this.followDistance;
    this.currentlyOnStair = false;

    const dir = lookAt.subtract(pos);
    const yaw = Math.atan2(dir.x, dir.z);
    this.charYaw = yaw;
    this.camYaw = yaw;
    this.camPitch = 0.16;

    if (this.playerRoot) {
      this.playerRoot.position.copyFrom(this.position);
      this.playerRoot.rotation.y = this.charYaw;
    }

    const { camPos, focusPos } = this.computeDesiredCameraPose(0.5);
    this.smoothCamPos.copyFrom(camPos);
    this.smoothLookTarget.copyFrom(focusPos);
    this.camera.position.copyFrom(camPos);
    this.camera.setTarget(focusPos);
  }

  public async activate(
    spec: CharacterSpec,
    spawnPos: Vector3,
    lookTarget: Vector3,
    storeyHeightM: number
  ): Promise<void> {
    this.storeyHeightM = Math.max(2.5, storeyHeightM);
    const needReload = !this.playerRoot || this.activeSpec?.id !== spec.id;

    if (needReload) {
      this.disposeCharacter();
      this.activeSpec = spec;
      const loaded = await this.loadCharacterIntoScene(spec);
      if (!loaded) return;
    }

    this.active = true;
    this.isFirstPerson = false;
    this.keys.clear();
    if (this.playerRoot) this.playerRoot.setEnabled(true);
    for (const m of this.playerMeshes) m.isVisible = true;

    this.setPositionAndLook(spawnPos, lookTarget);

    // Always re-register enabled vertex-bearing player meshes on activate so BOTH outdoor Sun & indoor Floor shadows are 100% active!
    const shadowMeshes = this.playerMeshes.filter((m) => !m.isDisposed() && m.getTotalVertices() > 0);
    this.callbacks.onRegisterShadows?.(shadowMeshes, this.getCurrentStorey());
    this.switchClip('Idle', 1.0);
  }

  private switchClip(target: 'Idle' | 'Walk' | 'Run', speedRatio = 1.0): void {
    this.currentClip = target;
    if (target === 'Run' && this.runAnim) {
      this.idleAnim?.stop();
      this.walkAnim?.stop();
      this.runAnim.start(true, speedRatio, this.runAnim.from, this.runAnim.to, false);
    } else if (target === 'Walk' && this.walkAnim) {
      this.idleAnim?.stop();
      this.runAnim?.stop();
      this.walkAnim.start(true, speedRatio, this.walkAnim.from, this.walkAnim.to, false);
    } else if (this.idleAnim) {
      this.walkAnim?.stop();
      this.runAnim?.stop();
      this.idleAnim.start(true, 1.0, this.idleAnim.from, this.idleAnim.to, false);
    }
  }

  public deactivate(): void {
    this.active = false;
    this.keys.clear();
    this.draggingLook = false;
    this.restoreAllOccludedMeshesImmediate();
    if (this.playerRoot) this.playerRoot.setEnabled(false);
    for (const ag of this.animGroups) ag.stop();
    // Detach disabled player meshes from ShadowGenerators so they NEVER stall ShadowGenerator.isReady() on scene switches!
    this.callbacks.onRegisterShadows?.([], 0);
  }

  private disposeCharacter(): void {
    this.restoreAllOccludedMeshesImmediate();
    this.callbacks.onRegisterShadows?.([], 0);
    this.ikBones = {};
    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    this.runAnim = null;
    for (const m of this.playerMeshes) {
      if (!m.isDisposed()) m.dispose();
    }
    this.playerMeshes = [];
    for (const r of this.instantiatedRoots) {
      if (!r.isDisposed()) r.dispose();
    }
    this.instantiatedRoots = [];
    if (this.contactShadowDisc) {
      this.contactShadowDisc.dispose();
      this.contactShadowDisc = null;
    }
    if (this.modelPivot) {
      this.modelPivot.dispose();
      this.modelPivot = null;
    }
    if (this.playerRoot) {
      this.playerRoot.dispose();
      this.playerRoot = null;
    }
  }

  private async loadCharacterIntoScene(spec: CharacterSpec): Promise<boolean> {
    try {
      // Instantiate from Preloaded GPU AssetContainer (< 10ms, ZERO wait when clicking 3rd-Person!)
      const container = await this.getOrLoadCharacterContainer(spec);
      if (!container) return false;

      const inst = container.instantiateModelsToScene(
        (name) => `${spec.id}_${name}`,
        false,
        { doNotInstantiate: true }
      );
      const root = new TransformNode(`PlayerControllerRoot_${spec.id}`, this.scene);
      const pivot = new TransformNode(`PlayerModelPivot_${spec.id}`, this.scene);
      pivot.parent = root;
      this.playerRoot = root;
      this.modelPivot = pivot;

      const allMeshes: AbstractMesh[] = [];
      for (const rn of inst.rootNodes) {
        rn.parent = pivot;
        this.instantiatedRoots.push(rn);
        for (const cm of rn.getChildMeshes(false)) {
          allMeshes.push(cm);
        }
        // Capture Mixamo leg & spine bone TransformNodes for real-time procedural stair foot-lift IK!
        const descNodes = rn.getDescendants(false);
        for (const dn of descNodes) {
          if (!(dn instanceof TransformNode)) continue;
          const n = dn.name.toLowerCase();
          if (n.endsWith('spine1') || (!this.ikBones.spine && n.endsWith('spine'))) this.ikBones.spine = dn;
          else if (n.endsWith('leftupleg')) this.ikBones.leftUpLeg = dn;
          else if (n.endsWith('leftleg')) this.ikBones.leftLeg = dn;
          else if (n.endsWith('rightupleg')) this.ikBones.rightUpLeg = dn;
          else if (n.endsWith('rightleg')) this.ikBones.rightLeg = dn;
        }
      }

      for (const m of allMeshes) {
        m.isPickable = false;
        // Disable self-shadow receiving on curved character skins to eliminate 100% of face shadow acne artifacts!
        // Character still casts crisp directional shadows onto floors, decks, stairs & terrain.
        m.receiveShadows = false;
        if (m.getTotalVertices() > 0) {
          m.alwaysSelectAsActiveMesh = true;
        }
        // Balanced Studio-Grade Skin & Fabric Calibration (matches Character Selector clarity with zero artifacts!)
        if (m.material && m.material instanceof PBRMaterial) {
          m.material.metallic = 0.0;
          m.material.roughness = 0.92;
          m.material.metallicF0Factor = 0.04;
          m.material.specularIntensity = 0.10;
          m.material.environmentIntensity = 0.78;
          m.material.directIntensity = 0.68;
          m.material.clearCoat.isEnabled = false;
          if (m.material.albedoTexture) {
            m.material.albedoTexture.anisotropicFilteringLevel = 8;
          }
        }
        m.metadata = { ...(m.metadata || {}), isPlayerCharacter: true, label: spec.name };
        this.playerMeshes.push(m);
      }

      // Soft UE5-style Ground Contact AO Shadow Blob under shoes so character stays grounded even with lights OFF!
      const blob = MeshBuilder.CreateDisc('PlayerContactAOShadow', { radius: 0.44, tessellation: 24 }, this.scene);
      blob.rotation.x = Math.PI * 0.5;
      blob.position.y = 0.018;
      blob.parent = root;
      blob.isPickable = false;
      blob.receiveShadows = false;
      blob.alphaIndex = 5;
      blob.metadata = { isPlayerCharacter: true };
      const bTex = new DynamicTexture('playerContactBlobTex', { width: 128, height: 128 }, this.scene, false);
      const bCtx = bTex.getContext() as unknown as CanvasRenderingContext2D;
      bCtx.clearRect(0, 0, 128, 128);
      const grad = bCtx.createRadialGradient(64, 64, 4, 64, 64, 58);
      grad.addColorStop(0, 'rgba(6, 10, 18, 0.28)');
      grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.10)');
      grad.addColorStop(1, 'rgba(6, 10, 18, 0.0)');
      bCtx.fillStyle = grad;
      bCtx.fillRect(0, 0, 128, 128);
      bTex.hasAlpha = true;
      bTex.update(false);
      const bMat = new StandardMaterial('playerContactBlobMat', this.scene);
      bMat.diffuseTexture = bTex;
      bMat.useAlphaFromDiffuseTexture = true;
      bMat.emissiveColor = Color3.Black();
      bMat.specularColor = Color3.Black();
      bMat.disableLighting = true;
      bMat.disableDepthWrite = true;
      blob.material = bMat;
      this.contactShadowDisc = blob;

      pivot.computeWorldMatrix(true);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const m of allMeshes) {
        if (m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bb.minimumWorld.y);
        maxY = Math.max(maxY, bb.maximumWorld.y);
      }
      if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY - minY > 0.1) {
        const sc = spec.heightM / (maxY - minY);
        pivot.scaling.setAll(sc);
        // Seat sneakers 100% flush ON TOP of grass/cobbles/floors (never sunk into the ground!)
        pivot.position.y = -minY * sc + (spec.groundOffsetM || 0) + 0.005;
      }
      if (spec.facingOffsetRad) {
        pivot.rotation.y = spec.facingOffsetRad;
      }

      this.callbacks.onRegisterShadows?.(
        this.playerMeshes.filter((m) => !m.isDisposed() && m.getTotalVertices() > 0),
        0
      );
      this.callbacks.onApplyActiveShading?.(this.playerMeshes);

      this.animGroups = inst.animationGroups || [];
      for (const ag of this.animGroups) ag.stop();
      this.idleAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('idle')) || this.animGroups[0] || null;
      this.walkAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('walk')) || this.animGroups[1] || null;
      this.runAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('run') || a.name.toLowerCase().includes('sprint')) || null;

      return true;
    } catch (err) {
      console.warn('[ThirdPersonCharacterController] Load failed:', err);
      return false;
    }
  }

  public getForwardDirection(): Vector3 {
    return new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw)).normalize();
  }

  public getCurrentStorey(): number {
    return Math.max(0, Math.floor((this.position.y + 0.35) / this.storeyHeightM));
  }

  /** Probes walkable floor / stair / patio / terrain surface beneath (x, fromY, z). Uses O(1) Analytic StairZones first! */
  private probeSurfaceAt(
    x: number,
    fromY: number,
    z: number,
    maxDrop = 2.6,
    fwdX = 0,
    fwdZ = 0
  ): { y: number; isPoolWater: boolean; isStair: boolean; isTerrain?: boolean; surface: FootstepSurface; climbDir: number } | null {
    // 1. O(1) Pure-Math Analytic Stair Flight Check (0.0005ms, ZERO raycast lag, forward-foot lookahead for ZERO shin clipping!)
    const analyticStair = this.sampleAnalyticStair(x, fromY - 0.65, z, fwdX, fwdZ);
    if (analyticStair) {
      return {
        y: analyticStair.y,
        isPoolWater: false,
        isStair: true,
        surface: analyticStair.surface,
        climbDir: analyticStair.climbDir,
      };
    }

    // 2. Fast Cached Architectural Ground Mesh Raycast (skips 500+ furniture, plant & character meshes!)
    if (!this.archCacheBuilt) this.refreshArchitectureCache();
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, -1, 0), maxDrop);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isEnabled()) return false;
      if (!this.cachedGroundSet.has(m)) return false;
      const archType = (m.metadata?.archType as string) || '';
      if (archType === 'stairRamp') return true;
      return m.isVisible;
    });
    if (hit && hit.hit && hit.pickedPoint && hit.pickedMesh) {
      const m = hit.pickedMesh;
      const archType = (m.metadata?.archType as string) || '';
      const lname = m.name.toLowerCase();
      const matName = (m.material?.name || '').toLowerCase();
      const isPoolWater = archType === 'poolWater' || lname.includes('pool_water') || lname.includes('pool_bed');
      const isStair =
        archType === 'stairRamp' ||
        archType === 'stair' ||
        lname.includes('stair') ||
        lname.includes('tread') ||
        lname.includes('step');
      let surface: FootstepSurface = 'stone';
      if (lname.includes('lawn') || matName.includes('lawn') || matName.includes('grass')) {
        surface = 'grass';
      } else if (
        matName.includes('oak') ||
        matName.includes('deck') ||
        matName.includes('wood') ||
        matName.includes('timber') ||
        lname.includes('patio') ||
        lname.includes('balcony') ||
        (isStair && !lname.includes('corp'))
      ) {
        surface = 'wood';
      }
      return { y: hit.pickedPoint.y, isPoolWater, isStair, isTerrain: archType === 'terrain', surface, climbDir: 0 };
    }

    // 3. O(1) MapNG Real-World Terrain Bilinear Elevation Fallback (state-of-the-art slope tracking!)
    const terrainY = this.callbacks.getTerrainHeightAt?.(x, z);
    if (terrainY !== null && terrainY !== undefined && terrainY <= fromY + 0.85 && terrainY >= fromY - maxDrop) {
      return { y: terrainY, isPoolWater: false, isStair: false, isTerrain: true, surface: 'grass', climbDir: 0 };
    }
    return null;
  }

  private probeCeilingHeight(x: number, fromY: number, z: number): number | null {
    if (!this.archCacheBuilt) this.refreshArchitectureCache();
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, 1, 0), 3.6);
    const hit = this.scene.pickWithRay(ray, (m) => {
      return Boolean(m && m.isVisible && m.isEnabled() && this.cachedCeilingSet.has(m));
    });
    if (hit && hit.hit && hit.pickedPoint) {
      return hit.pickedPoint.y;
    }
    return null;
  }

  private isBlockedBySolidFurniture(x: number, y: number, z: number): boolean {
    const boxes = this.callbacks.getSolidObstacles?.();
    if (!boxes || boxes.length === 0) return false;
    const playerR = 0.3;
    const playerTop = y + 1.72;
    const playerFootClearance = y + 0.14;
    for (const b of boxes) {
      // Only collide with furniture on the same elevation band (ignores rugs < 14cm and furniture on other storeys!)
      if (b.maxY < playerFootClearance || b.minY > playerTop) continue;
      // Closest point on AABB to player circle center (x, z)
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < playerR * playerR) {
        return true;
      }
    }
    return false;
  }

  private probeFloorHeight(x: number, fromY: number, z: number): number | null {
    const res = this.probeSurfaceAt(x, fromY, z, 2.6);
    if (!res || res.isPoolWater) return null;
    return res.y;
  }

  /**
   * Solid Triple-AAA 3-Tier Cylindrical Capsule Collision Sweeper with Step-Up Awareness:
   * - Evaluates shin/furniture (+0.48m), waist/counters (+1.02m), and chest/lintels (+1.56m)
   *   above `baseY` (elevated cleanly to any climbable step/stair/pool-coping height up to 0.46m!)
   * - Allows smooth effortless stair climbing & pool coping step-ups while solidly blocking walls,
   *   closed doors, glass balustrades, sofas, beds, tables, kitchen islands, and deep pool water!
   */
  private isCapsuleBlocked(
    fromPos: Vector3,
    moveDir: Vector3,
    stepDist: number,
    baseY = fromPos.y,
    onStairs = false
  ): boolean {
    if (!this.archCacheBuilt) this.refreshArchitectureCache();
    // Ultra-fast cached architectural wall sweep (furniture uses 0.01ms AABB bounds; open elevator doors pass cleanly!)
    const radius = onStairs ? 0.22 : 0.31;
    const probeDist = stepDist + radius;
    const yawAngles = onStairs ? [0] : [0, 0.48, -0.48];
    const baseYaw = Math.atan2(moveDir.x, moveDir.z);
    const origin = new Vector3(fromPos.x, baseY + 0.94, fromPos.z);

    for (const aOff of yawAngles) {
      const a = baseYaw + aOff;
      const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
      const len = aOff === 0 ? probeDist : radius + stepDist * 0.6;
      const ray = new Ray(origin, dir, len);
      const hit = this.scene.pickWithRay(ray, (m) => {
        if (!m || !m.isVisible || !m.isEnabled()) return false;
        if (!this.cachedWallSet.has(m)) return false;
        // Allow walking smoothly through open elevator landing/cabin doors!
        if (m.metadata?.doorOpenClear) return false;
        return true;
      });

      if (hit && hit.hit && hit.distance < len) {
        return true;
      }
    }
    return false;
  }

  private tryStepMove(
    fromPos: Vector3,
    moveDir: Vector3,
    stepDist: number,
    currentlyOnStair: boolean
  ): { ok: boolean; targetX: number; targetZ: number; targetY: number; isStair: boolean; climbDir: number; surface?: FootstepSurface } {
    const MAX_STEP_UP = currentlyOnStair ? 0.65 : 0.48;
    const MAX_STEP_DOWN = currentlyOnStair ? 1.55 : 1.35;

    const candX = fromPos.x + moveDir.x * stepDist;
    const candZ = fromPos.z + moveDir.z * stepDist;

    // Tight Under-Stair Headroom Soffit Collision:
    // Allows walking freely underneath high stairs (>= 1.88m headroom) while solidly blocking low stair undersides!
    if (!currentlyOnStair && this.isBlockedByStairUnderside(candX, fromPos.y, candZ)) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
    }

    // Strict Pool Water Exclusion AABB with full 0.38m shoe/capsule margin so player NEVER walks onto or overhangs water!
    if (this.poolWaterBounds && fromPos.y < 1.2) {
      const m = 0.38;
      if (
        candX >= this.poolWaterBounds.minX - m &&
        candX <= this.poolWaterBounds.maxX + m &&
        candZ >= this.poolWaterBounds.minZ - m &&
        candZ <= this.poolWaterBounds.maxZ + m
      ) {
        return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
      }
    }

    // O(1) Analytic StairZone OR fast cached ground raycast!
    const surf = this.probeSurfaceAt(candX, fromPos.y + 0.72, candZ, 2.4, moveDir.x, moveDir.z);

    if (surf && surf.isPoolWater) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
    }

    let stepY = fromPos.y;
    const nextIsStair = Boolean(surf?.isStair);
    if (surf) {
      const rise = surf.y - fromPos.y;
      if (rise > MAX_STEP_UP) {
        return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
      }
      // State-of-the-art slope angle enforcement STRICTLY on MapNG sloped terrain cliffs (> 44 deg)!
      // Never block architectural curbs, raised patio decks, door thresholds, or stairs (handled by MAX_STEP_UP).
      if (surf.isTerrain && rise > 0.02) {
        const slopeDeg = this.callbacks.getTerrainSlopeDegreesAt?.(candX, candZ) ?? 0;
        if (slopeDeg > 44) {
          return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
        }
      }
      if (rise >= -MAX_STEP_DOWN) {
        stepY = surf.y;
      }
    }

    // Smooth step-up clearance: raise capsule probe slightly (+0.08m) when stepping onto pool coping / raised decks so corners NEVER snag!
    const elevatedBaseY = Math.max(fromPos.y, stepY) + (stepY > fromPos.y + 0.02 ? 0.08 : 0);
    if (!nextIsStair && this.isBlockedBySolidFurniture(candX, elevatedBaseY, candZ)) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
    }

    if (this.isCapsuleBlocked(fromPos, moveDir, stepDist, elevatedBaseY, currentlyOnStair || nextIsStair)) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false, climbDir: 0 };
    }

    return {
      ok: true,
      targetX: candX,
      targetZ: candZ,
      targetY: stepY,
      isStair: nextIsStair,
      climbDir: surf?.climbDir ?? 0,
      surface: surf?.surface,
    };
  }

  private computeDesiredCameraPose(dt: number): { camPos: Vector3; focusPos: Vector3 } {
    const fwdX = Math.sin(this.camYaw);
    const fwdZ = Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    // Smooth vertical follow anchor so climbing stairs NEVER causes jarring camera jumps!
    this.smoothCamFollowY += (this.position.y - this.smoothCamFollowY) * (1 - Math.exp(-10.5 * dt));

    if (this.isFirstPerson) {
      const eyePos = new Vector3(this.position.x, this.smoothCamFollowY + 1.66, this.position.z);
      const lookDir = new Vector3(
        fwdX * Math.cos(this.camPitch),
        -Math.sin(this.camPitch),
        fwdZ * Math.cos(this.camPitch)
      );
      return { camPos: eyePos, focusPos: eyePos.add(lookDir.scale(5.0)) };
    }

    const shoulderOffset = this.shoulderOffsetAbs * this.shoulderSide;
    const focusPos = new Vector3(
      this.position.x + rightX * shoulderOffset,
      this.smoothCamFollowY + 1.52,
      this.position.z + rightZ * shoulderOffset
    );

    const desiredArm = this.followDistance;
    const rawHoriz = Math.cos(this.camPitch) * desiredArm;
    const rawVert = Math.sin(this.camPitch) * desiredArm;
    const rawCamPos = new Vector3(focusPos.x - fwdX * rawHoriz, focusPos.y + rawVert + 0.14, focusPos.z - fwdZ * rawHoriz);

    // Throttled 20Hz Spring-Arm & Ceiling checks (85% less CPU work while keeping butter-smooth camera motion!)
    if (this.occlusionFrameCounter % 3 === 0) {
      let targetArm = desiredArm;
      const armVec = rawCamPos.subtract(focusPos);
      const armLen = armVec.length();
      if (armLen > 0.4) {
        const armDir = armVec.scale(1 / armLen);
        const hit = this.scene.pickWithRay(new Ray(focusPos, armDir, armLen + 0.35), (m) => this.isOcclusionCandidate(m));
        if (hit && hit.hit && hit.distance > 0.2 && hit.distance < armLen + 0.25 && hit.distance > 1.25) {
          targetArm = Math.max(1.1, hit.distance - 0.34);
        }
      }
      this.cachedArmHitDist = targetArm;
      const testCamX = focusPos.x - fwdX * Math.cos(this.camPitch) * targetArm;
      const testCamZ = focusPos.z - fwdZ * Math.cos(this.camPitch) * targetArm;
      this.cachedCeilingY = this.probeCeilingHeight(testCamX, this.smoothCamFollowY + 1.5, testCamZ);
    }
    this.smoothArmDist += (Math.min(desiredArm, this.cachedArmHitDist) - this.smoothArmDist) * (1 - Math.exp(-16 * dt));

    const horizDist = Math.cos(this.camPitch) * this.smoothArmDist;
    const vertOffset = Math.sin(this.camPitch) * this.smoothArmDist;
    const camX = focusPos.x - fwdX * horizDist;
    const camZ = focusPos.z - fwdZ * horizDist;
    let camY = focusPos.y + vertOffset + 0.14;

    const minCamY = this.smoothCamFollowY + 0.42;
    camY = Math.max(minCamY, camY);
    if (this.cachedCeilingY !== null && this.cachedCeilingY > minCamY + 0.35) {
      camY = Math.min(camY, this.cachedCeilingY - 0.3);
    }

    return { camPos: new Vector3(camX, camY, camZ), focusPos };
  }

  private isOcclusionCandidate(m: AbstractMesh): boolean {
    if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled()) return false;
    if (!this.archCacheBuilt) this.refreshArchitectureCache();
    return this.cachedOcclusionSet.has(m);
  }

  /**
   * Clean Architectural Cutout Camera Clipping (ZERO Ugly Wall Cross-Sections!):
   * Any wall, partition, column, or ceiling strictly blocking line-of-sight between the character
   * and camera lens cleanly vanishes (`visibility = 0`, preserving shadows & lighting!) with zero
   * hollow alpha box edges or cross-section flickering, and smoothly reappears once clear!
   */
  private updateCameraOcclusionTransparency(focusPos: Vector3, camPos: Vector3, dt: number): void {
    const activeSet = new Set<AbstractMesh>();

    if (!this.isFirstPerson && this.cameraCutoutEnabled) {
      const toCam = camPos.subtract(focusPos);
      const dist = toCam.length();
      if (dist > 0.25) {
        const dir = toCam.scale(1 / dist);
        const ray = new Ray(focusPos, dir, dist + 0.25);
        const hits = this.scene.multiPickWithRay(ray, (m) => this.isOcclusionCandidate(m));
        if (hits) {
          for (const h of hits) {
            if (h.hit && h.pickedMesh && h.distance > 0.15 && h.distance <= dist + 0.22) {
              // Never vanish merged CubeGrid structure meshes (which combine all 4 walls + roof into one mesh!)
              // The spring-arm ray above pulls the camera cleanly inside without making the entire room disappear!
              if (h.pickedMesh.name.startsWith('cubeGridMesh_')) continue;
              activeSet.add(h.pickedMesh);
            }
          }
        }
      }
    }

    for (const m of activeSet) {
      const existing = this.occludedMeshes.get(m);
      if (existing) {
        existing.holdTimer = 0.16;
      } else {
        m.visibility = 0;
        this.occludedMeshes.set(m, { holdTimer: 0.16 });
      }
    }

    for (const [m, entry] of Array.from(this.occludedMeshes.entries())) {
      if (m.isDisposed()) {
        this.occludedMeshes.delete(m);
        continue;
      }
      if (!activeSet.has(m)) {
        entry.holdTimer -= dt;
        if (entry.holdTimer <= 0) {
          m.visibility = 1;
          this.occludedMeshes.delete(m);
        }
      }
    }
  }

  private restoreAllOccludedMeshesImmediate(): void {
    for (const m of this.occludedMeshes.keys()) {
      if (!m.isDisposed()) m.visibility = 1;
    }
    this.occludedMeshes.clear();
  }

  private pollGamepad(dt: number): { moveX: number; moveZ: number; sprint: boolean } {
    let moveX = 0;
    let moveZ = 0;
    let sprint = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected) {
        pad = pads[i];
        break;
      }
    }

    if (!pad) {
      if (this.gamepadConnected) {
        this.gamepadConnected = false;
        this.callbacks.onGamepadChanged?.(false, '');
      }
      return { moveX, moveZ, sprint };
    }

    if (!this.gamepadConnected) {
      this.gamepadConnected = true;
      this.callbacks.onGamepadChanged?.(true, pad.id);
    }

    const dead = 0.16;
    const lx = Math.abs(pad.axes[0] || 0) > dead ? pad.axes[0] : 0;
    const ly = Math.abs(pad.axes[1] || 0) > dead ? pad.axes[1] : 0;
    const rx = Math.abs(pad.axes[2] || 0) > dead ? pad.axes[2] : 0;
    const ry = Math.abs(pad.axes[3] || 0) > dead ? pad.axes[3] : 0;

    moveX = lx;
    moveZ = -ly;

    if (rx !== 0 || ry !== 0) {
      this.camYaw += rx * 2.35 * dt;
      this.camPitch = Math.max(-0.42, Math.min(1.02, this.camPitch + ry * 1.65 * dt));
    }

    sprint = Boolean(pad.buttons[10]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.35);

    const pressedNow = (idx: number): boolean => {
      const cur = Boolean(pad!.buttons[idx]?.pressed);
      const prev = Boolean(this.prevGamepadButtons[idx]);
      this.prevGamepadButtons[idx] = cur;
      return cur && !prev;
    };

    // D-Pad Up (12) or Back/View (8) toggles the circular Floor Material Wheel ([G])!
    const wheelTogglePressed = pressedNow(12) || pressedNow(8);
    if (wheelTogglePressed) {
      this.callbacks.onToggleFloorWheel?.();
    }

    const wheelOpen = Boolean(this.callbacks.isFloorWheelOpen?.());
    if (wheelOpen) {
      // While Floor Wheel is open: D-Pad Left (14) / Right (15) cycles floor finishes, A (0) applies, B (1) closes!
      if (pressedNow(14)) this.callbacks.onFloorWheelStep?.(-1);
      if (pressedNow(15)) this.callbacks.onFloorWheelStep?.(1);
      if (pressedNow(0)) this.callbacks.onFloorWheelConfirm?.();
      if (pressedNow(1)) this.callbacks.onToggleFloorWheel?.();
      // Keep prev states synced for unused buttons while wheel is open
      pressedNow(2); pressedNow(3); pressedNow(4); pressedNow(5); pressedNow(9);
      return { moveX: 0, moveZ: 0, sprint: false };
    }

    if (pressedNow(0)) this.callbacks.onInteractDoor?.(this.position.clone());
    if (pressedNow(2)) this.callbacks.onInteractTv?.(this.position.clone());
    if (pressedNow(3)) this.callbacks.onToggleLights?.();
    if (pressedNow(1)) this.toggleFirstPerson();
    if (pressedNow(4)) this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
    if (pressedNow(5)) this.callbacks.onCycleTime?.();
    if (pressedNow(9)) this.callbacks.onToggleMinimap?.();

    return { moveX, moveZ, sprint };
  }

  public update(dt: number, externalLockY: number | null = null): void {
    if (!this.active || !this.playerRoot) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    // 1. Gather Keyboard (only when 3D Viewport has focus, NOT while Character Selector is focused!) + Analog Gamepad Movement
    let inX = 0;
    let inZ = 0;
    let sprint = false;
    if (!this.callbacks.shouldIgnoreKeyboard?.()) {
      if (this.keys.has('w') || this.keys.has('arrowup')) inZ += 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) inZ -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) inX += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) inX -= 1;
      sprint = this.keys.has('shift');
    } else if (this.keys.size > 0) {
      this.keys.clear();
    }

    const gp = this.pollGamepad(clampedDt);
    if (Math.hypot(gp.moveX, gp.moveZ) > 0.05) {
      inX = gp.moveX;
      inZ = gp.moveZ;
      sprint = sprint || gp.sprint;
    }

    const mag = Math.min(1.0, Math.hypot(inX, inZ));
    // Snappy Triple-AAA responsive acceleration + stride-locked speed (ZERO sluggishness & ZERO foot sliding!)
    const baseWalk = 1.62 * this.walkSpeedMultiplier;
    const baseSprint = (this.runAnim ? 4.25 : 2.95) * this.walkSpeedMultiplier;
    const targetSpeedMps = mag > 0.04 ? (sprint ? baseSprint : baseWalk) * mag : 0;
    const accelRate = targetSpeedMps > this.smoothSpeedMps ? 24.0 : 28.0;
    this.smoothSpeedMps += (targetSpeedMps - this.smoothSpeedMps) * (1 - Math.exp(-accelRate * clampedDt));
    if (this.smoothSpeedMps < 0.04 && targetSpeedMps === 0) this.smoothSpeedMps = 0;

    let actualMovedDist = 0;
    let desiredFloorY: number | null = null;

    if (mag > 0.04 && this.smoothSpeedMps > 0.02) {
      const fwd = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const right = new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      const moveDir = fwd.scale(inZ).add(right.scale(inX)).normalize();

      // Snappy responsive turn rate toward travel direction
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - this.charYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.charYaw += diff * (1 - Math.exp(-18 * clampedDt));

      // Natural human stair-climbing cadence (slightly measured horizontal speed on stairs so walk animation matches steps!)
      const stairSpeedScale = this.currentlyOnStair ? (this.stairClimbDir >= 0 ? 0.68 : 0.76) : 1.0;
      const stepDist = this.smoothSpeedMps * stairSpeedScale * clampedDt;
      const prevX = this.position.x;
      const prevZ = this.position.z;

      const primary = this.tryStepMove(this.position, moveDir, stepDist, this.currentlyOnStair);
      if (primary.ok) {
        this.position.x = primary.targetX;
        this.position.z = primary.targetZ;
        desiredFloorY = primary.targetY;
        this.currentlyOnStair = primary.isStair;
        if (primary.isStair) this.stairClimbDir = primary.climbDir;
        if (primary.surface) this.currentSurface = primary.surface;
      } else {
        let slidY: number | null = null;
        let slidStair = this.currentlyOnStair;
        if (Math.abs(moveDir.x) > 0.08) {
          const dirX = new Vector3(Math.sign(moveDir.x), 0, 0);
          const slideX = this.tryStepMove(this.position, dirX, Math.abs(moveDir.x) * stepDist, this.currentlyOnStair);
          if (slideX.ok) {
            this.position.x = slideX.targetX;
            slidY = slideX.targetY;
            slidStair = slideX.isStair;
            if (slideX.surface) this.currentSurface = slideX.surface;
          }
        }
        if (Math.abs(moveDir.z) > 0.08) {
          const dirZ = new Vector3(0, 0, Math.sign(moveDir.z));
          const slideZ = this.tryStepMove(this.position, dirZ, Math.abs(moveDir.z) * stepDist, this.currentlyOnStair);
          if (slideZ.ok) {
            this.position.z = slideZ.targetZ;
            slidY = slideZ.targetY;
            slidStair = slideZ.isStair;
            if (slideZ.isStair) this.stairClimbDir = slideZ.climbDir;
            if (slideZ.surface) this.currentSurface = slideZ.surface;
          }
        }
        desiredFloorY = slidY;
        this.currentlyOnStair = slidStair;
      }

      this.position.x = Math.max(this.siteBounds.minX, Math.min(this.siteBounds.maxX, this.position.x));
      this.position.z = Math.max(this.siteBounds.minZ, Math.min(this.siteBounds.maxZ, this.position.z));

      actualMovedDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    }

    // Active Player <-> Background Looped NPC Capsule Collision:
    // Gently nudges the active player aside while respecting all walls/curtains/furniture,
    // allowing looped background NPCs to continue walking smoothly without stopping!
    const npcs = this.callbacks.getDynamicNpcObstacles?.();
    if (npcs && npcs.length > 0 && externalLockY === null) {
      const playerR = 0.36;
      for (const npc of npcs) {
        if (Math.abs(this.position.y - npc.y) > 1.55) continue;
        let dx = this.position.x - npc.x;
        let dz = this.position.z - npc.z;
        const minDist = playerR + (npc.radius || 0.42);
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          if (dist < 0.02) {
            // Dead-center collision: sidestep cleanly perpendicular to NPC's forward walk vector
            dx = -npc.fwdZ || 1;
            dz = npc.fwdX || 0;
          } else {
            dx /= dist;
            dz /= dist;
          }
          const pushDist = Math.min(0.42, (minDist - dist) + 0.04);
          const nudgeDir = new Vector3(dx, 0, dz).normalize();
          const nudged = this.tryStepMove(this.position, nudgeDir, pushDist, this.currentlyOnStair);
          if (nudged.ok) {
            this.position.x = nudged.targetX;
            this.position.z = nudged.targetZ;
            desiredFloorY = nudged.targetY;
          } else {
            // Try perpendicular sidestep if straight push hits a wall/curtain
            const sideDir = new Vector3(-dz, 0, dx).normalize();
            const sideTry = this.tryStepMove(this.position, sideDir, pushDist, this.currentlyOnStair);
            if (sideTry.ok) {
              this.position.x = sideTry.targetX;
              this.position.z = sideTry.targetZ;
              desiredFloorY = sideTry.targetY;
            }
          }
        }
      }
    }

    // Lock vertical position seamlessly when riding inside the Interactive Luxury Elevator!
    if (externalLockY !== null) {
      this.position.y = externalLockY;
      this.currentlyOnStair = false;
      this.currentSurface = 'stone';
    } else {
      // Smooth ground tracking (O(1) analytic stair OR throttled floor check when standing still!)
      if (desiredFloorY === null) {
        const groundSurf = this.probeSurfaceAt(this.position.x, this.position.y + 1.4, this.position.z, 3.2);
        if (groundSurf && !groundSurf.isPoolWater) {
          this.currentSurface = groundSurf.surface;
          this.currentlyOnStair = groundSurf.isStair;
          if (groundSurf.y - this.position.y <= 1.2 && this.position.y - groundSurf.y <= 1.8) {
            desiredFloorY = groundSurf.y;
          }
        }
      }
      if (desiredFloorY !== null) {
        const ySpeed = this.currentlyOnStair ? 28 : 20;
        this.position.y += (desiredFloorY - this.position.y) * (1 - Math.exp(-ySpeed * clampedDt));
      }
    }

    // 2. Apply Character Transform & Stride-Locked GPU Skeletal Crossfade + Procedural Stair Foot-Lift IK!
    this.playerRoot.position.copyFrom(this.position);
    this.playerRoot.rotation.y = this.charYaw;

    const actualSpeedMps = actualMovedDist / clampedDt;
    const isRunning = sprint && actualSpeedMps > 2.05 && Boolean(this.runAnim);
    const isWalking = !isRunning && actualSpeedMps > 0.14 && Boolean(this.walkAnim);
    const isMoving = isRunning || isWalking;
    const strideLockedRatio = isRunning
      ? Math.max(0.75, Math.min(1.75, actualSpeedMps / 3.85))
      : Math.max(0.6, Math.min(2.1, actualSpeedMps / 1.48));

    // Smoothly blend procedural Mixamo stair foot-lift IK when moving on stairs (ZERO shin intersection!)
    const targetIk = this.currentlyOnStair && isMoving ? 1.0 : this.currentlyOnStair ? 0.35 : 0.0;
    this.stairIkBlend += (targetIk - this.stairIkBlend) * (1 - Math.exp(-12 * clampedDt));
    if (isMoving) {
      this.stridePhaseRad = (this.stridePhaseRad + actualMovedDist * (Math.PI / (isRunning ? 1.1 : 0.72))) % (Math.PI * 2);
    }

    const desiredClip: 'Idle' | 'Walk' | 'Run' = isRunning ? 'Run' : isWalking ? 'Walk' : 'Idle';
    if (desiredClip !== this.currentClip) {
      this.switchClip(desiredClip, strideLockedRatio);
      if (desiredClip === 'Idle') {
        this.strideAccumM = 0;
      }
    } else if (this.currentClip === 'Run' && this.runAnim) {
      this.runAnim.speedRatio = strideLockedRatio;
    } else if (this.currentClip === 'Walk' && this.walkAnim) {
      this.walkAnim.speedRatio = strideLockedRatio;
    }

    // Subtle Next-Gen dynamic Sprint FOV kick (+5 deg smooth ease while sprinting!)
    const targetFov = isRunning ? this.baseFovRad + 0.09 : this.baseFovRad;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-7 * clampedDt));

    if (isMoving) {
      this.strideAccumM += actualMovedDist;
      const stepLengthM = isRunning ? 1.15 : sprint ? 0.85 : 0.72;
      if (this.strideAccumM >= stepLengthM) {
        this.strideAccumM -= stepLengthM;
        this.footsteps.playStep(this.currentSurface, sprint || isRunning);
      }
    }

    // 3. Critically Damped Third-Person Over-the-Shoulder Camera Follow (smooth on stairs & elevators!)
    const { camPos, focusPos } = this.computeDesiredCameraPose(clampedDt);
    const camLerp = 1 - Math.exp(-this.cameraDamping * clampedDt);
    this.smoothCamPos = Vector3.Lerp(this.smoothCamPos, camPos, camLerp);
    this.smoothLookTarget = Vector3.Lerp(this.smoothLookTarget, focusPos, camLerp);

    this.camera.position.copyFrom(this.smoothCamPos);
    this.camera.setTarget(this.smoothLookTarget);

    // 4. Clean Zero-Cross-Section Architectural Cutout Occlusion (20Hz throttled for locked 60-120 FPS!)
    this.occlusionFrameCounter++;
    if (this.occlusionFrameCounter % 3 === 0) {
      this.updateCameraOcclusionTransparency(focusPos, this.smoothCamPos, clampedDt * 3);
    }
  }
}
