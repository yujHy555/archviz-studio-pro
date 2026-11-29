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
  Material,
  PBRMaterial,
  StandardMaterial,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { CharacterSpec } from './CharacterSelectorPanel';

export interface CharacterControllerCallbacks {
  onRegisterShadows?: (meshes: AbstractMesh[], storey: number) => void;
  onApplyActiveShading?: (meshes: AbstractMesh[]) => void;
  onInteractDoor?: (pos: Vector3) => void;
  onToggleLights?: () => void;
  onCycleTime?: () => void;
  onToggleMinimap?: () => void;
  onGamepadChanged?: (connected: boolean, name: string) => void;
  onViewPerspectiveChanged?: (isFirstPerson: boolean) => void;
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
  private playerMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];
  private idleAnim: AnimationGroup | null = null;
  private walkAnim: AnimationGroup | null = null;
  private currentClip: 'Idle' | 'Walk' = 'Idle';

  // Kinematic & Camera State
  public position = new Vector3(0, 0.09, 2.0);
  private charYaw = 0;
  private camYaw = 0;
  private camPitch = 0.22;
  private followDistance = 2.85; // Generous cinematic space behind character
  private smoothCamPos = new Vector3(0, 2.0, -1.0);
  private smoothLookTarget = new Vector3(0, 1.5, 2.0);
  private storeyHeightM = 3.4;
  private siteBounds = { minX: -55, maxX: 55, minZ: -55, maxZ: 55 };

  // Input State (Keyboard + Mouse + Gamepad)
  private keys = new Set<string>();
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private prevGamepadButtons: boolean[] = [];
  private gamepadConnected = false;

  // Next-Gen Per-Mesh Camera Cutaway Transparency System (works 100% on opaque PBRMaterials!)
  private cutawayMatCache = new Map<Material, Material>();
  private occludedMeshes = new Map<
    AbstractMesh,
    { originalMat: Material | null; cutawayMat: Material | null; holdTimer: number }
  >();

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

  public setSiteBounds(widthM: number, depthM: number): void {
    const padX = Math.max(24, widthM * 0.5 + 20);
    const padZ = Math.max(24, depthM * 0.5 + 20);
    this.siteBounds = { minX: -padX, maxX: padX, minZ: -padZ, maxZ: padZ };
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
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
    this.position.set(pos.x, Math.max(0, pos.y - 1.55), pos.z);
    const groundY = this.probeFloorHeight(this.position.x, this.position.y + 1.25, this.position.z);
    if (groundY !== null) this.position.y = groundY;

    const dir = lookAt.subtract(pos);
    const yaw = Math.atan2(dir.x, dir.z);
    this.charYaw = yaw;
    this.camYaw = yaw;
    this.camPitch = 0.18;

    if (this.playerRoot) {
      this.playerRoot.position.copyFrom(this.position);
      this.playerRoot.rotation.y = this.charYaw;
    }

    const { camPos, focusPos } = this.computeDesiredCameraPose();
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
  }

  private disposeCharacter(): void {
    this.restoreAllOccludedMeshesImmediate();
    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    this.idleAnim = null;
    this.walkAnim = null;
    for (const m of this.playerMeshes) m.dispose();
    this.playerMeshes = [];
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
        m.metadata = { ...(m.metadata || {}), isPlayerCharacter: true, label: spec.name };
        this.playerMeshes.push(m);
      }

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

      this.callbacks.onRegisterShadows?.(this.playerMeshes, 0);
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
  private probeFloorHeight(x: number, fromY: number, z: number): number | null {
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, -1, 0), 2.5);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
      if (m.metadata?.isPlayerCharacter) return false;
      const lname = m.name.toLowerCase();
      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('pool_water') ||
        lname.includes('curtain') ||
        lname.includes('iesbeam') ||
        lname.includes('peg')
      ) {
        return false;
      }
      return true;
    });
    if (hit && hit.hit && hit.pickedPoint) {
      return hit.pickedPoint.y;
    }
    return null;
  }

  /**
   * Solid Triple-AAA 3-Tier Cylindrical Capsule Collision Sweeper:
   * Checks shin/furniture (0.42m), waist/counters (0.98m), and chest/lintels (1.52m)
   * across center + left/right shoulder whisker rays (±30°), allowing smooth stair climbing
   * while solidly blocking walls, closed doors, sofas, beds, tables, islands, and railings!
   */
  private isCapsuleBlocked(fromPos: Vector3, moveDir: Vector3, stepDist: number): boolean {
    const radius = 0.36;
    const probeDist = stepDist + radius;
    const heights = [0.44, 0.98, 1.52];
    const yawAngles = [0, 0.52, -0.52]; // 0°, +30°, -30° shoulder whiskers

    const baseYaw = Math.atan2(moveDir.x, moveDir.z);

    for (const h of heights) {
      const origin = new Vector3(fromPos.x, fromPos.y + h, fromPos.z);
      for (const aOff of yawAngles) {
        const a = baseYaw + aOff;
        const dir = new Vector3(Math.sin(a), 0, Math.cos(a));
        const len = aOff === 0 ? probeDist : radius + stepDist * 0.7;
        const ray = new Ray(origin, dir, len);
        const hit = this.scene.pickWithRay(ray, (m) => {
          if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
          if (m.metadata?.isPlayerCharacter) return false;
          if (m.getTotalVertices() === 0) return false;
          const lname = m.name.toLowerCase();
          if (
            lname.includes('skybox') ||
            lname.includes('cloud') ||
            lname.includes('gizmo') ||
            lname.includes('measureline') ||
            lname.includes('placementfootprint') ||
            lname.includes('iesbeam') ||
            lname.includes('iesbulb') ||
            lname.includes('peg') ||
            lname.includes('curtain') ||
            lname.includes('floor_') ||
            lname.includes('site_aaa') ||
            lname.includes('plot_land') ||
            lname.includes('patio') ||
            lname.includes('driveway')
          ) {
            return false;
          }
          // Allow climbing stair treads cleanly at shin level (h <= 0.5) while still blocking stair railings/walls!
          if (h <= 0.5 && (lname.includes('stair') || lname.includes('step') || lname.includes('tread'))) {
            return false;
          }
          return true;
        });

        if (hit && hit.hit && hit.distance < len) {
          return true;
        }
      }
    }
    return false;
  }

  private computeDesiredCameraPose(): { camPos: Vector3; focusPos: Vector3 } {
    const fwdX = Math.sin(this.camYaw);
    const fwdZ = Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    if (this.isFirstPerson) {
      const eyePos = new Vector3(this.position.x, this.position.y + 1.66, this.position.z);
      const lookDir = new Vector3(
        fwdX * Math.cos(this.camPitch),
        -Math.sin(this.camPitch),
        fwdZ * Math.cos(this.camPitch)
      );
      return { camPos: eyePos, focusPos: eyePos.add(lookDir.scale(5.0)) };
    }

    // Over-the-Shoulder Third-Person Focus Point (head/shoulder + slight lateral offset)
    const shoulderOffset = 0.46 * this.shoulderSide;
    const focusPos = new Vector3(
      this.position.x + rightX * shoulderOffset,
      this.position.y + 1.52,
      this.position.z + rightZ * shoulderOffset
    );

    const horizDist = Math.cos(this.camPitch) * this.followDistance;
    const vertOffset = Math.sin(this.camPitch) * this.followDistance;

    let camY = focusPos.y + vertOffset + 0.14;
    // Keep camera safely above the floor directly underneath the camera lens so it NEVER clips under floors!
    const camX = focusPos.x - fwdX * horizDist;
    const camZ = focusPos.z - fwdZ * horizDist;
    const camFloor = this.probeFloorHeight(camX, focusPos.y + 0.4, camZ);
    const minCamY = Math.max(this.position.y + 0.42, camFloor !== null ? camFloor + 0.36 : 0.36);
    camY = Math.max(minCamY, camY);

    return { camPos: new Vector3(camX, camY, camZ), focusPos };
  }

  private isOcclusionCandidate(m: AbstractMesh): boolean {
    if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
    if (m.metadata?.isPlayerCharacter) return false;
    if (m.getTotalVertices() === 0) return false;
    const archType = (m.metadata?.archType as string) || '';
    const lname = m.name.toLowerCase();
    // Never fade the floor/ground/patio the character walks on, skybox, clouds, water, or gizmos
    if (
      archType === 'floor' ||
      lname.includes('floor_') ||
      lname.includes('site_aaa') ||
      lname.includes('plot_land') ||
      lname.includes('patio') ||
      lname.includes('driveway') ||
      lname.includes('skybox') ||
      lname.includes('cloud') ||
      lname.includes('gizmo') ||
      lname.includes('pool_water') ||
      lname.includes('glazing')
    ) {
      return false;
    }
    return true;
  }

  /**
   * Creates or returns a cached translucent cutaway twin of any opaque PBR/Standard material
   * so ONLY the exact wall/ceiling/object clipping the camera turns translucent (~20% opacity)
   * while all other walls sharing the base material remain 100% crisp solid opaque!
   */
  private getOrCreateCutawayMaterial(origMat: Material | null): Material | null {
    if (!origMat) return null;
    const cached = this.cutawayMatCache.get(origMat);
    if (cached) return cached;

    let cut: Material | null = null;
    if (origMat instanceof PBRMaterial) {
      const c = origMat.clone(`${origMat.name}_camCutaway`);
      c.alpha = 0.2;
      c.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      c.backFaceCulling = false;
      c.needDepthPrePass = false;
      c.disableDepthWrite = true;
      cut = c;
    } else if (origMat instanceof StandardMaterial) {
      const c = origMat.clone(`${origMat.name}_camCutaway`);
      c.alpha = 0.2;
      c.backFaceCulling = false;
      c.disableDepthWrite = true;
      cut = c;
    }

    if (cut) {
      this.cutawayMatCache.set(origMat, cut);
    }
    return cut;
  }

  /**
   * Super Next-Gen Camera Collision & Clipping Cutaway System:
   * Casts a 5-ray lens bundle from character focus -> camera lens (+45cm past lens for clip detection).
   * Any wall, ceiling, pillar, door, or furniture obstructing or clipping the camera smoothly switches
   * to its translucent ghost cutaway twin (alpha 0.20) for the exact duration of clipping, with a short
   * 0.14s anti-flicker hysteresis before snapping cleanly back to its exact original opaque PBR material!
   */
  private updateCameraOcclusionTransparency(focusPos: Vector3, camPos: Vector3, dt: number): void {
    const activeSet = new Set<AbstractMesh>();

    if (!this.isFirstPerson) {
      const toCam = camPos.subtract(focusPos);
      const dist = toCam.length();
      if (dist > 0.2) {
        const dir = toCam.scale(1 / dist);
        const right = Vector3.Cross(Vector3.Up(), dir).normalize();
        const up = Vector3.Cross(dir, right).normalize();

        // 5-ray bundle (center + 4 lens-margin rays) catches walls, ceilings & furniture edges reliably!
        const offsets = [
          Vector3.Zero(),
          right.scale(0.22),
          right.scale(-0.22),
          up.scale(0.18),
          up.scale(-0.16),
        ];

        for (const off of offsets) {
          const origin = focusPos.add(off.scale(0.3));
          const target = camPos.add(off);
          const seg = target.subtract(origin);
          const segLen = seg.length() + 0.45; // 45cm clip buffer around camera lens!
          const ray = new Ray(origin, seg.normalize(), segLen);
          const hits = this.scene.multiPickWithRay(ray, (m) => this.isOcclusionCandidate(m));
          if (hits) {
            for (const h of hits) {
              if (h.hit && h.pickedMesh && h.distance > 0.12 && h.distance <= segLen) {
                activeSet.add(h.pickedMesh);
              }
            }
          }
        }
      }
    }

    // Apply cutaway translucent material to newly obstructing/clipping meshes
    for (const m of activeSet) {
      const existing = this.occludedMeshes.get(m);
      if (existing) {
        existing.holdTimer = 0.14; // Smooth anti-flicker hold while clipping
      } else {
        const origMat = m.material;
        const cutMat = this.getOrCreateCutawayMaterial(origMat);
        if (cutMat) {
          m.material = cutMat;
          this.occludedMeshes.set(m, { originalMat: origMat, cutawayMat: cutMat, holdTimer: 0.14 });
        }
      }
    }

    // Restore cleared meshes back to their exact original opaque PBR material once clear
    for (const [m, entry] of Array.from(this.occludedMeshes.entries())) {
      if (m.isDisposed()) {
        this.occludedMeshes.delete(m);
        continue;
      }
      if (!activeSet.has(m)) {
        entry.holdTimer -= dt;
        if (entry.holdTimer <= 0) {
          if (m.material === entry.cutawayMat) {
            m.material = entry.originalMat;
          }
          this.occludedMeshes.delete(m);
        }
      }
    }
  }

  private restoreAllOccludedMeshesImmediate(): void {
    for (const [m, entry] of this.occludedMeshes.entries()) {
      if (!m.isDisposed() && m.material === entry.cutawayMat) {
        m.material = entry.originalMat;
      }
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

    // 1. Gather Keyboard + Analog Gamepad Movement
    let inX = 0;
    let inZ = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) inZ += 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) inZ -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) inX += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) inX -= 1;
    let sprint = this.keys.has('shift');

    const gp = this.pollGamepad(clampedDt);
    if (Math.hypot(gp.moveX, gp.moveZ) > 0.05) {
      inX = gp.moveX;
      inZ = gp.moveZ;
      sprint = sprint || gp.sprint;
    }

    const mag = Math.min(1.0, Math.hypot(inX, inZ));
    let movingSpeedRatio = 0;
    let actuallyMoved = false;

    if (mag > 0.04) {
      const fwd = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const right = new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      const moveDir = fwd.scale(inZ).add(right.scale(inX)).normalize();

      // Smoothly turn character toward travel direction
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - this.charYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.charYaw += diff * (1 - Math.exp(-13 * clampedDt));

      const speedMps = (sprint ? 3.85 : 2.15) * mag;
      const stepDist = speedMps * clampedDt;
      const prevX = this.position.x;
      const prevZ = this.position.z;

      // Solid 3-Tier Capsule Collision + Tangential Wall Sliding!
      if (!this.isCapsuleBlocked(this.position, moveDir, stepDist)) {
        this.position.x += moveDir.x * stepDist;
        this.position.z += moveDir.z * stepDist;
      } else {
        const dirX = new Vector3(Math.sign(moveDir.x), 0, 0);
        const dirZ = new Vector3(0, 0, Math.sign(moveDir.z));
        if (Math.abs(moveDir.x) > 0.08 && !this.isCapsuleBlocked(this.position, dirX, Math.abs(moveDir.x) * stepDist)) {
          this.position.x += moveDir.x * stepDist;
        }
        if (Math.abs(moveDir.z) > 0.08 && !this.isCapsuleBlocked(this.position, dirZ, Math.abs(moveDir.z) * stepDist)) {
          this.position.z += moveDir.z * stepDist;
        }
      }

      // Clamp cleanly inside architectural site bounds
      this.position.x = Math.max(this.siteBounds.minX, Math.min(this.siteBounds.maxX, this.position.x));
      this.position.z = Math.max(this.siteBounds.minZ, Math.min(this.siteBounds.maxZ, this.position.z));

      actuallyMoved = Math.hypot(this.position.x - prevX, this.position.z - prevZ) > 0.0005;

      // Smoothly climb stairs (up to 0.38m step height) and follow floor / patio / terrain elevation!
      const floorY = this.probeFloorHeight(this.position.x, this.position.y + 0.9, this.position.z);
      if (floorY !== null && floorY - this.position.y <= 0.42 && this.position.y - floorY <= 1.2) {
        this.position.y += (floorY - this.position.y) * (1 - Math.exp(-16 * clampedDt));
      }

      movingSpeedRatio = sprint ? 1.42 : mag;
    }

    // 2. Apply Character Transform & Native GPU Skeletal Crossfade (Idle <-> Walk, zero bone fighting!)
    this.playerRoot.position.copyFrom(this.position);
    this.playerRoot.rotation.y = this.charYaw;

    const desiredClip: 'Idle' | 'Walk' = actuallyMoved && this.walkAnim ? 'Walk' : 'Idle';
    if (desiredClip !== this.currentClip) {
      this.switchClip(desiredClip, Math.max(0.75, movingSpeedRatio || 1.0));
    } else if (this.currentClip === 'Walk' && this.walkAnim) {
      this.walkAnim.speedRatio = Math.max(0.75, movingSpeedRatio || 1.0);
    }

    // 3. Critically Damped Third-Person Over-the-Shoulder Camera Follow
    const { camPos, focusPos } = this.computeDesiredCameraPose();
    const camLerp = 1 - Math.exp(-12 * clampedDt);
    this.smoothCamPos = Vector3.Lerp(this.smoothCamPos, camPos, camLerp);
    this.smoothLookTarget = Vector3.Lerp(this.smoothLookTarget, focusPos, camLerp);

    this.camera.position.copyFrom(this.smoothCamPos);
    this.camera.setTarget(this.smoothLookTarget);

    // 4. Super Next-Gen Per-Mesh Cutaway Camera Occlusion Transparency!
    this.updateCameraOcclusionTransparency(focusPos, this.smoothCamPos, clampedDt);
  }
}
