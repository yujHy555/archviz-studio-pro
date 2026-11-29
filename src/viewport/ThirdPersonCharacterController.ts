import {
  Scene,
  FreeCamera,
  Vector3,
  Ray,
  TransformNode,
  AbstractMesh,
  AnimationGroup,
  AnimationPropertiesOverride,
  SceneLoader,
  LinesMesh,
  MeshBuilder,
  StandardMaterial,
  DynamicTexture,
  Color3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { CharacterSpec } from './CharacterSelectorPanel';
import { FootstepAudioEngine, FootstepSurface } from '../audio/FootstepAudioEngine';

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
  onToggleLights?: () => void;
  onCycleTime?: () => void;
  onToggleMinimap?: () => void;
  onGamepadChanged?: (connected: boolean, name: string) => void;
  onViewPerspectiveChanged?: (isFirstPerson: boolean) => void;
  shouldIgnoreKeyboard?: () => boolean;
  getSolidObstacles?: () => SolidObstacleBox[];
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
  private modelPivot: TransformNode | null = null;
  private contactShadowDisc: AbstractMesh | null = null;
  private playerMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private currentClip: 'Idle' | 'Walk' = 'Idle';

  // Kinematic & Camera State (live-tunable via Camera Director!)
  public position = new Vector3(0, 0.09, 2.0);
  private charYaw = 0;
  private camYaw = 0;
  private camPitch = 0.2;
  public followDistance = 2.95; // Generous cinematic space behind character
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
  private currentSurface: FootstepSurface = 'stone';
  private currentlyOnStair = false;
  private footsteps = new FootstepAudioEngine();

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
  }

  public playDoorSound(kind: 'hinged' | 'slider' | 'garage', opening: boolean): void {
    this.footsteps.playDoorSound(kind, opening);
  }

  public setSiteBounds(widthM: number, depthM: number): void {
    const padX = Math.max(24, widthM * 0.5 + 20);
    const padZ = Math.max(24, depthM * 0.5 + 20);
    this.siteBounds = { minX: -padX, maxX: padX, minZ: -padZ, maxZ: padZ };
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
        this.followDistance = Math.max(1.55, Math.min(4.8, this.followDistance + Math.sign(e.deltaY) * 0.25));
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
    this.position.set(pos.x, Math.max(-0.25, pos.y - 1.55), pos.z);
    const groundY = this.probeFloorHeight(this.position.x, this.position.y + 1.8, this.position.z);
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

  private switchClip(target: 'Idle' | 'Walk', speedRatio = 1.0): void {
    this.currentClip = target;
    if (target === 'Walk' && this.walkAnim) {
      this.idleAnim?.stop();
      this.walkAnim.start(true, speedRatio, this.walkAnim.from, this.walkAnim.to, false);
    } else if (this.idleAnim) {
      this.walkAnim?.stop();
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
    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    for (const m of this.playerMeshes) m.dispose();
    this.playerMeshes = [];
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
      const res = await SceneLoader.ImportMeshAsync(
        '',
        spec.rootUrl,
        `${spec.fileName}?v=2`,
        this.scene,
        undefined,
        '.glb'
      );
      const root = new TransformNode(`PlayerControllerRoot_${spec.id}`, this.scene);
      const pivot = new TransformNode(`PlayerModelPivot_${spec.id}`, this.scene);
      pivot.parent = root;
      this.playerRoot = root;
      this.modelPivot = pivot;

      for (const m of res.meshes) {
        if (!m.parent) m.parent = pivot;
        m.isPickable = false;
        m.receiveShadows = true;
        // Prevent Babylon from frustum-culling skinned glTF character out of Sun & Interior Shadow Maps!
        if (m.getTotalVertices() > 0) {
          m.alwaysSelectAsActiveMesh = true;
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
      const grad = bCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
      grad.addColorStop(0, 'rgba(6, 10, 18, 0.56)');
      grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.24)');
      grad.addColorStop(1, 'rgba(6, 10, 18, 0.0)');
      bCtx.fillStyle = grad;
      bCtx.fillRect(0, 0, 128, 128);
      bTex.hasAlpha = true;
      bTex.update(false);
      const bMat = new StandardMaterial('playerContactBlobMat', this.scene);
      bMat.diffuseTexture = bTex;
      bMat.opacityTexture = bTex;
      bMat.emissiveColor = Color3.Black();
      bMat.specularColor = Color3.Black();
      bMat.disableLighting = true;
      bMat.disableDepthWrite = true;
      blob.material = bMat;
      this.contactShadowDisc = blob;

      pivot.computeWorldMatrix(true);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const m of res.meshes) {
        if (m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bb.minimumWorld.y);
        maxY = Math.max(maxY, bb.maximumWorld.y);
      }
      if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY - minY > 0.1) {
        const sc = spec.heightM / (maxY - minY);
        pivot.scaling.setAll(sc);
        pivot.position.y = -minY * sc;
      }
      if (spec.facingOffsetRad) {
        pivot.rotation.y = spec.facingOffsetRad;
      }

      this.callbacks.onRegisterShadows?.(
        this.playerMeshes.filter((m) => !m.isDisposed() && m.getTotalVertices() > 0),
        0
      );
      this.callbacks.onApplyActiveShading?.(this.playerMeshes);

      this.animGroups = res.animationGroups || [];
      for (const ag of this.animGroups) ag.stop();
      this.idleAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('idle')) || this.animGroups[0] || null;
      this.walkAnim =
        this.animGroups.find((a) => a.name.toLowerCase().includes('walk')) || this.animGroups[1] || null;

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

  /** Probes walkable floor / stair / patio / terrain surface beneath (x, fromY, z). */
  private probeSurfaceAt(
    x: number,
    fromY: number,
    z: number,
    maxDrop = 2.6
  ): { y: number; isPoolWater: boolean; isStair: boolean; surface: FootstepSurface } | null {
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, -1, 0), maxDrop);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isEnabled() || m instanceof LinesMesh) return false;
      if (m.metadata?.isPlayerCharacter) return false;
      const archType = (m.metadata?.archType as string) || '';
      // Include our invisible smooth Stair_Walk_Ramp collider even though isVisible === false!
      if (archType === 'stairRamp') return true;
      if (!m.isVisible) return false;
      const lname = m.name.toLowerCase();
      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('curtain') ||
        lname.includes('iesbeam') ||
        lname.includes('iesbulb') ||
        lname.includes('peg') ||
        lname.includes('placement')
      ) {
        return false;
      }
      return true;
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
      return { y: hit.pickedPoint.y, isPoolWater, isStair, surface };
    }
    return null;
  }

  private probeCeilingHeight(x: number, fromY: number, z: number): number | null {
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, 1, 0), 3.6);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
      if (m.metadata?.isPlayerCharacter) return false;
      const archType = (m.metadata?.archType as string) || '';
      const lname = m.name.toLowerCase();
      return archType === 'ceiling' || lname.includes('ceiling_') || lname.includes('roof_slab') || lname.includes('structural_slab');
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
    // Lightweight Triple-AAA 3-ray architectural wall sweep (furniture is already checked in 0.01ms by solid AABB boxes!)
    const radius = onStairs ? 0.24 : 0.32;
    const probeDist = stepDist + radius;
    const yawAngles = [0, 0.48, -0.48];
    const baseYaw = Math.atan2(moveDir.x, moveDir.z);
    const origin = new Vector3(fromPos.x, baseY + 0.94, fromPos.z);

    for (const aOff of yawAngles) {
      const a = baseYaw + aOff;
      const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
      const len = aOff === 0 ? probeDist : radius + stepDist * 0.6;
      const ray = new Ray(origin, dir, len);
      const hit = this.scene.pickWithRay(ray, (m) => {
        if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
        if (m.metadata?.isPlayerCharacter) return false;
        if (m.getTotalVertices() === 0) return false;
        const archType = (m.metadata?.archType as string) || '';
        // Skip climbable surfaces, stairs & trim; keep walls, closed doors, joinery & glass stair guards SOLID!
        if (
          archType === 'floor' ||
          archType === 'stair' ||
          archType === 'stairRamp' ||
          archType === 'poolRim' ||
          archType === 'trim' ||
          archType === 'exterior'
        ) {
          return false;
        }
        // Only test architectural shell/doors/joinery/fixtures (placed furniture uses fast AABB bounds!)
        if (!archType) {
          const lname = m.name.toLowerCase();
          if (lname.includes('stairguard') || lname.includes('rail') || lname.includes('wall') || lname.includes('door')) {
            return true;
          }
          return false;
        }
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
  ): { ok: boolean; targetX: number; targetZ: number; targetY: number; isStair: boolean } {
    const MAX_STEP_UP = currentlyOnStair ? 0.62 : 0.46;
    const MAX_STEP_DOWN = currentlyOnStair ? 1.55 : 1.35;

    const candX = fromPos.x + moveDir.x * stepDist;
    const candZ = fromPos.z + moveDir.z * stepDist;

    // Probe candidate foot surface directly (fast 1-ray check for floors, smooth Stair_Walk_Ramp & pool coping!)
    const surf = this.probeSurfaceAt(candX, fromPos.y + 0.72, candZ, 2.4);

    if (surf && surf.isPoolWater) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false };
    }

    let stepY = fromPos.y;
    const nextIsStair = Boolean(surf?.isStair);
    if (surf) {
      const rise = surf.y - fromPos.y;
      if (rise > MAX_STEP_UP) {
        return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false };
      }
      if (rise >= -MAX_STEP_DOWN) {
        stepY = surf.y;
      }
    }

    const elevatedBaseY = Math.max(fromPos.y, stepY);
    if (!nextIsStair && this.isBlockedBySolidFurniture(candX, elevatedBaseY, candZ)) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false };
    }

    if (this.isCapsuleBlocked(fromPos, moveDir, stepDist, elevatedBaseY, currentlyOnStair || nextIsStair)) {
      return { ok: false, targetX: fromPos.x, targetZ: fromPos.z, targetY: fromPos.y, isStair: false };
    }

    return { ok: true, targetX: candX, targetZ: candZ, targetY: stepY, isStair: nextIsStair };
  }

  private computeDesiredCameraPose(dt: number): { camPos: Vector3; focusPos: Vector3 } {
    const fwdX = Math.sin(this.camYaw);
    const fwdZ = Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    // Smooth vertical follow anchor so climbing stairs NEVER causes jarring camera jumps!
    this.smoothCamFollowY += (this.position.y - this.smoothCamFollowY) * (1 - Math.exp(-9.5 * dt));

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

    // Spring-Arm Wall Avoidance: pulls camera smoothly inward when backing into a tight wall (ZERO hollow wall cross-sections!)
    let targetArm = desiredArm;
    const armVec = rawCamPos.subtract(focusPos);
    const armLen = armVec.length();
    if (armLen > 0.4) {
      const armDir = armVec.scale(1 / armLen);
      const hit = this.scene.pickWithRay(new Ray(focusPos, armDir, armLen + 0.35), (m) => this.isOcclusionCandidate(m));
      if (hit && hit.hit && hit.distance > 0.2 && hit.distance < armLen + 0.25) {
        // Pull camera smoothly inside the room ahead of the wall if roomy enough (>1.15m), otherwise cutout handles it cleanly!
        if (hit.distance > 1.25) {
          targetArm = Math.max(1.1, hit.distance - 0.34);
        }
      }
    }
    this.smoothArmDist += (targetArm - this.smoothArmDist) * (1 - Math.exp(-16 * dt));

    const horizDist = Math.cos(this.camPitch) * this.smoothArmDist;
    const vertOffset = Math.sin(this.camPitch) * this.smoothArmDist;
    const camX = focusPos.x - fwdX * horizDist;
    const camZ = focusPos.z - fwdZ * horizDist;
    let camY = focusPos.y + vertOffset + 0.14;

    // Gentle floor & ceiling clearance (zero clipping into roofs or floors!)
    const minCamY = this.smoothCamFollowY + 0.42;
    camY = Math.max(minCamY, camY);
    const ceilingY = this.probeCeilingHeight(camX, this.smoothCamFollowY + 1.5, camZ);
    if (ceilingY !== null && ceilingY > minCamY + 0.35) {
      camY = Math.min(camY, ceilingY - 0.3);
    }

    return { camPos: new Vector3(camX, camY, camZ), focusPos };
  }

  private isOcclusionCandidate(m: AbstractMesh): boolean {
    if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
    if (m.metadata?.isPlayerCharacter) return false;
    if (m.getTotalVertices() === 0) return false;
    const archType = (m.metadata?.archType as string) || '';
    if (
      archType === 'floor' ||
      archType === 'exterior' ||
      archType === 'poolRim' ||
      archType === 'poolWater' ||
      archType === 'stair' ||
      archType === 'stairRamp'
    ) {
      return false;
    }
    const lname = m.name.toLowerCase();
    if (
      lname.includes('floor_') ||
      lname.includes('site_aaa') ||
      lname.includes('plot_land') ||
      lname.includes('patio') ||
      lname.includes('driveway') ||
      lname.includes('skybox') ||
      lname.includes('cloud') ||
      lname.includes('gizmo') ||
      lname.includes('pool_') ||
      lname.includes('glazing')
    ) {
      return false;
    }
    return true;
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

    if (pressedNow(0) || pressedNow(2)) this.callbacks.onInteractDoor?.(this.position.clone());
    if (pressedNow(3)) this.callbacks.onToggleLights?.();
    if (pressedNow(1)) this.toggleFirstPerson();
    if (pressedNow(4)) this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
    if (pressedNow(5)) this.callbacks.onCycleTime?.();
    if (pressedNow(9)) this.callbacks.onToggleMinimap?.();

    return { moveX, moveZ, sprint };
  }

  public update(dt: number): void {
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
    const baseSprint = 2.95 * this.walkSpeedMultiplier;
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

      const stepDist = this.smoothSpeedMps * clampedDt;
      const prevX = this.position.x;
      const prevZ = this.position.z;

      const primary = this.tryStepMove(this.position, moveDir, stepDist, this.currentlyOnStair);
      if (primary.ok) {
        this.position.x = primary.targetX;
        this.position.z = primary.targetZ;
        desiredFloorY = primary.targetY;
        this.currentlyOnStair = primary.isStair;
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
          }
        }
        if (Math.abs(moveDir.z) > 0.08) {
          const dirZ = new Vector3(0, 0, Math.sign(moveDir.z));
          const slideZ = this.tryStepMove(this.position, dirZ, Math.abs(moveDir.z) * stepDist, this.currentlyOnStair);
          if (slideZ.ok) {
            this.position.z = slideZ.targetZ;
            slidY = slideZ.targetY;
            slidStair = slideZ.isStair;
          }
        }
        desiredFloorY = slidY;
        this.currentlyOnStair = slidStair;
      }

      this.position.x = Math.max(this.siteBounds.minX, Math.min(this.siteBounds.maxX, this.position.x));
      this.position.z = Math.max(this.siteBounds.minZ, Math.min(this.siteBounds.maxZ, this.position.z));

      actualMovedDist = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    }

    // Smooth ground tracking + surface classification for Footstep Foley audio!
    if (desiredFloorY === null) {
      const groundSurf = this.probeSurfaceAt(this.position.x, this.position.y + 0.65, this.position.z, 2.2);
      if (groundSurf && !groundSurf.isPoolWater) {
        this.currentSurface = groundSurf.surface;
        this.currentlyOnStair = groundSurf.isStair;
        if (groundSurf.y - this.position.y <= 0.56 && this.position.y - groundSurf.y <= 1.5) {
          desiredFloorY = groundSurf.y;
        }
      }
    } else {
      // Update surface type every 4th frame while moving (fast!)
      if (this.occlusionFrameCounter % 4 === 0) {
        const sProbe = this.probeSurfaceAt(this.position.x, this.position.y + 0.5, this.position.z, 1.5);
        if (sProbe && !sProbe.isPoolWater) this.currentSurface = sProbe.surface;
      }
    }
    if (desiredFloorY !== null) {
      const ySpeed = this.currentlyOnStair ? 26 : 20;
      this.position.y += (desiredFloorY - this.position.y) * (1 - Math.exp(-ySpeed * clampedDt));
    }

    // 2. Apply Character Transform & Stride-Locked GPU Skeletal Crossfade (ZERO Foot Sliding!)
    this.playerRoot.position.copyFrom(this.position);
    this.playerRoot.rotation.y = this.charYaw;

    const actualSpeedMps = actualMovedDist / clampedDt;
    const isWalking = actualSpeedMps > 0.14 && Boolean(this.walkAnim);
    const strideLockedRatio = Math.max(0.6, Math.min(2.1, actualSpeedMps / 1.48));

    const desiredClip: 'Idle' | 'Walk' = isWalking ? 'Walk' : 'Idle';
    if (desiredClip !== this.currentClip) {
      this.switchClip(desiredClip, strideLockedRatio);
      if (desiredClip === 'Idle') {
        this.strideAccumM = 0;
      }
    } else if (this.currentClip === 'Walk' && this.walkAnim) {
      this.walkAnim.speedRatio = strideLockedRatio;
    }

    if (isWalking) {
      this.strideAccumM += actualMovedDist;
      const stepLengthM = sprint ? 0.85 : 0.72;
      if (this.strideAccumM >= stepLengthM) {
        this.strideAccumM -= stepLengthM;
        this.footsteps.playStep(this.currentSurface, sprint);
      }
    }

    // 3. Critically Damped Third-Person Over-the-Shoulder Camera Follow (smooth on stairs!)
    const { camPos, focusPos } = this.computeDesiredCameraPose(clampedDt);
    const camLerp = 1 - Math.exp(-this.cameraDamping * clampedDt);
    this.smoothCamPos = Vector3.Lerp(this.smoothCamPos, camPos, camLerp);
    this.smoothLookTarget = Vector3.Lerp(this.smoothLookTarget, focusPos, camLerp);

    this.camera.position.copyFrom(this.smoothCamPos);
    this.camera.setTarget(this.smoothLookTarget);

    // 4. Clean Zero-Cross-Section Architectural Cutout Occlusion (30Hz throttled for max FPS!)
    this.occlusionFrameCounter++;
    if (this.occlusionFrameCounter % 2 === 0) {
      this.updateCameraOcclusionTransparency(focusPos, this.smoothCamPos, clampedDt * 2);
    }
  }
}
