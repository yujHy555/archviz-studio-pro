import {
  Scene,
  FreeCamera,
  Vector3,
  Ray,
  TransformNode,
  AbstractMesh,
  AnimationGroup,
  SceneLoader,
  LinesMesh,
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
 * Next-Gen Triple-AAA Third-Person Over-the-Shoulder Character Controller & Camera Occlusion System:
 * - Supports Mixamo-rigged .GLB characters with smooth weighted Idle <-> Walk crossfade blending
 * - Default Over-the-Shoulder Third-Person camera with smooth spring damping & mouse/right-stick orbit
 * - Next-Gen Camera Collision / Occlusion Transparency: any wall, ceiling, door or object obstructing
 *   or clipping the camera smoothly fades translucent (visibility ~0.20) ONLY while clipping, then restores to 1.0!
 * - Full WASD + Shift Sprint + Mouse Drag/Wheel + Standard Xbox/PlayStation Gamepad Controller support!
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
  private walkBlend = 0; // 0 = full Idle, 1 = full Walk

  // Kinematic & Camera State
  public position = new Vector3(0, 0.09, 2.0);
  private charYaw = 0;
  private camYaw = 0;
  private camPitch = 0.22; // Slight downward architectural gaze
  private followDistance = 2.75; // Generous cinematic space behind character
  private smoothCamPos = new Vector3(0, 2.0, -1.0);
  private smoothLookTarget = new Vector3(0, 1.5, 2.0);
  private storeyHeightM = 3.4;

  // Input State (Keyboard + Mouse + Gamepad)
  private keys = new Set<string>();
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private prevGamepadButtons: boolean[] = [];
  private gamepadConnected = false;

  // Next-Gen Camera Occlusion / Clipping Transparency Tracker
  private occludedMeshes = new Map<AbstractMesh, { originalVis: number; currentVis: number }>();

  constructor(scene: Scene, canvas: HTMLCanvasElement, callbacks: CharacterControllerCallbacks = {}) {
    this.scene = scene;
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.camera = new FreeCamera('aaaThirdPersonCam', new Vector3(0, 2.0, -1.0), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 1800;
    this.camera.fov = 0.96; // ~24-28mm cinematic architectural lens

    this.bindInputs();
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
        // Swap shoulder side smoothly when in 3rd person!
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
      this.camPitch = Math.max(-0.48, Math.min(1.05, this.camPitch + dy * 0.0038));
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
    this.callbacks.onViewPerspectiveChanged?.(this.isFirstPerson);
    return this.isFirstPerson;
  }

  public setPositionAndLook(pos: Vector3, lookAt: Vector3): void {
    this.position.set(pos.x, Math.max(0, pos.y - 1.55), pos.z);
    // Ground cleanly onto floor right at spawn
    const groundY = this.probeFloorHeight(this.position.x, this.position.y + 1.2, this.position.z);
    if (groundY !== null) this.position.y = groundY;

    const dir = lookAt.subtract(pos);
    const yaw = Math.atan2(dir.x, dir.z);
    this.charYaw = yaw;
    this.camYaw = yaw;
    this.camPitch = 0.16;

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

    // Ensure Idle is playing smoothly
    this.walkBlend = 0;
    if (this.idleAnim) {
      this.idleAnim.start(true, 1.0, this.idleAnim.from, this.idleAnim.to, false);
      this.idleAnim.setWeightForAllAnimatables(1.0);
    }
    if (this.walkAnim) {
      this.walkAnim.start(true, 1.0, this.walkAnim.from, this.walkAnim.to, false);
      this.walkAnim.setWeightForAllAnimatables(0.0);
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
      const res = await SceneLoader.ImportMeshAsync('', spec.rootUrl, spec.fileName, this.scene);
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

      // Normalize height cleanly to spec.heightM with feet flush at Y = 0.000!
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

      // Register real-time shadows (both exterior sun + interior floor shadows!) & shading mode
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

  /** Probes floor / stair / patio height directly beneath (x, fromY, z) so the character walks smoothly up stairs! */
  private probeFloorHeight(x: number, fromY: number, z: number): number | null {
    const ray = new Ray(new Vector3(x, fromY, z), new Vector3(0, -1, 0), 2.4);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
      if (m.metadata?.isPlayerCharacter) return false;
      const lname = m.name.toLowerCase();
      if (lname.includes('skybox') || lname.includes('cloud') || lname.includes('gizmo') || lname.includes('pool_water')) {
        return false;
      }
      return true;
    });
    if (hit && hit.hit && hit.pickedPoint) {
      return hit.pickedPoint.y;
    }
    return null;
  }

  /** Simple horizontal collision probe so character never clips blindly through closed walls or closed doors. */
  private isBlockedHorizontally(fromPos: Vector3, moveDir: Vector3, dist: number): boolean {
    const probeDist = dist + 0.34;
    const origin = new Vector3(fromPos.x, fromPos.y + 0.92, fromPos.z);
    const ray = new Ray(origin, moveDir, probeDist);
    const hit = this.scene.pickWithRay(ray, (m) => {
      if (!m || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
      if (m.metadata?.isPlayerCharacter) return false;
      const lname = m.name.toLowerCase();
      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('stair') ||
        lname.includes('floor') ||
        lname.includes('lawn') ||
        lname.includes('patio') ||
        lname.includes('driveway') ||
        lname.includes('peg')
      ) {
        return false;
      }
      return true;
    });
    return Boolean(hit && hit.hit && hit.distance < probeDist);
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

    // Over-the-Shoulder Third-Person Focus Point (head/upper torso + slight lateral shoulder offset)
    const shoulderOffset = 0.46 * this.shoulderSide;
    const focusPos = new Vector3(
      this.position.x + rightX * shoulderOffset,
      this.position.y + 1.5,
      this.position.z + rightZ * shoulderOffset
    );

    const horizDist = Math.cos(this.camPitch) * this.followDistance;
    const vertOffset = Math.sin(this.camPitch) * this.followDistance;

    const camPos = new Vector3(
      focusPos.x - fwdX * horizDist,
      Math.max(this.position.y + 0.45, focusPos.y + vertOffset + 0.16),
      focusPos.z - fwdZ * horizDist
    );

    return { camPos, focusPos };
  }

  private isOcclusionCandidate(m: AbstractMesh): boolean {
    if (!m || m.isDisposed() || !m.isVisible || !m.isEnabled() || m instanceof LinesMesh) return false;
    if (m.metadata?.isPlayerCharacter) return false;
    if (m.getTotalVertices() === 0) return false;
    const archType = (m.metadata?.archType as string) || '';
    const lname = m.name.toLowerCase();
    // Never fade the ground/floor the character walks on, skybox, clouds, water, or UI gizmos!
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
      lname.includes('pool_water')
    ) {
      return false;
    }
    return true;
  }

  /**
   * Super Next-Gen Camera Occlusion / Clipping Transparency System:
   * Casts a multi-ray bundle from character focus -> camera lens; any wall, ceiling, column, door or
   * furniture clipping or blocking the view smoothly fades translucent (visibility = 0.20) ONLY while
   * clipping, then smoothly restores back to 1.0 the instant the camera clears it!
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

        // 5-ray bundle (center + 4 lens-margin rays) catches wall edges & ceiling soffits cleanly!
        const offsets = [
          Vector3.Zero(),
          right.scale(0.18),
          right.scale(-0.18),
          up.scale(0.16),
          up.scale(-0.14),
        ];

        for (const off of offsets) {
          const origin = focusPos.add(off.scale(0.35));
          const target = camPos.add(off);
          const seg = target.subtract(origin);
          const segLen = seg.length() + 0.35; // Extend 35cm past lens to catch clipping surfaces!
          const ray = new Ray(origin, seg.normalize(), segLen);
          const hits = this.scene.multiPickWithRay(ray, (m) => this.isOcclusionCandidate(m));
          if (hits) {
            for (const h of hits) {
              if (h.hit && h.pickedMesh && h.distance > 0.15 && h.distance <= segLen) {
                activeSet.add(h.pickedMesh);
              }
            }
          }
        }
      }
    }

    const fadeRate = 1 - Math.exp(-14 * dt);

    // Register newly occluding meshes and smoothly fade them translucent (0.20)
    for (const m of activeSet) {
      let entry = this.occludedMeshes.get(m);
      if (!entry) {
        entry = { originalVis: m.visibility, currentVis: m.visibility };
        this.occludedMeshes.set(m, entry);
      }
      entry.currentVis += (0.2 - entry.currentVis) * fadeRate;
      m.visibility = entry.currentVis;
    }

    // Smoothly restore cleared meshes back to their original opacity (1.0)
    for (const [m, entry] of Array.from(this.occludedMeshes.entries())) {
      if (m.isDisposed()) {
        this.occludedMeshes.delete(m);
        continue;
      }
      if (!activeSet.has(m)) {
        entry.currentVis += (entry.originalVis - entry.currentVis) * fadeRate;
        if (Math.abs(entry.originalVis - entry.currentVis) < 0.015) {
          m.visibility = entry.originalVis;
          this.occludedMeshes.delete(m);
        } else {
          m.visibility = entry.currentVis;
        }
      }
    }
  }

  private restoreAllOccludedMeshesImmediate(): void {
    for (const [m, entry] of this.occludedMeshes.entries()) {
      if (!m.isDisposed()) {
        m.visibility = entry.originalVis;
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
    moveZ = -ly; // Push stick forward (-1) -> move forward (+1)

    // Smooth Right-Stick Camera Orbit
    if (rx !== 0 || ry !== 0) {
      this.camYaw += rx * 2.35 * dt;
      this.camPitch = Math.max(-0.48, Math.min(1.05, this.camPitch + ry * 1.65 * dt));
    }

    // L3 (button 10) or RT (button 7) sprints
    sprint = Boolean(pad.buttons[10]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.35);

    // Rising-edge button actions
    const pressedNow = (idx: number): boolean => {
      const cur = Boolean(pad!.buttons[idx]?.pressed);
      const prev = Boolean(this.prevGamepadButtons[idx]);
      this.prevGamepadButtons[idx] = cur;
      return cur && !prev;
    };

    if (pressedNow(0) || pressedNow(2)) {
      // A / Cross or X / Square -> Open/Close Door
      this.callbacks.onInteractDoor?.(this.position.clone());
    }
    if (pressedNow(3)) {
      // Y / Triangle -> Toggle Interior Lights
      this.callbacks.onToggleLights?.();
    }
    if (pressedNow(1)) {
      // B / Circle -> Toggle 3rd-Person / 1st-Person
      this.toggleFirstPerson();
    }
    if (pressedNow(4)) {
      // LB -> Swap Over-the-Shoulder Side
      this.shoulderSide = this.shoulderSide === 1 ? -1 : 1;
    }
    if (pressedNow(5)) {
      // RB -> Cycle Time of Day
      this.callbacks.onCycleTime?.();
    }
    if (pressedNow(9)) {
      // Start -> Toggle Minimap
      this.callbacks.onToggleMinimap?.();
    }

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

    if (mag > 0.04) {
      const fwd = new Vector3(Math.sin(this.camYaw), 0, Math.cos(this.camYaw));
      const right = new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      const moveDir = fwd.scale(inZ).add(right.scale(inX)).normalize();

      // Smoothly rotate character to face travel direction
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - this.charYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.charYaw += diff * (1 - Math.exp(-13 * clampedDt));

      const speedMps = (sprint ? 3.85 : 2.15) * mag;
      const stepDist = speedMps * clampedDt;

      // Slide cleanly along walls by testing full vector then independent X / Z axes
      if (!this.isBlockedHorizontally(this.position, moveDir, stepDist)) {
        this.position.x += moveDir.x * stepDist;
        this.position.z += moveDir.z * stepDist;
      } else {
        const dirX = new Vector3(Math.sign(moveDir.x), 0, 0);
        const dirZ = new Vector3(0, 0, Math.sign(moveDir.z));
        if (Math.abs(moveDir.x) > 0.1 && !this.isBlockedHorizontally(this.position, dirX, Math.abs(moveDir.x) * stepDist)) {
          this.position.x += moveDir.x * stepDist;
        }
        if (Math.abs(moveDir.z) > 0.1 && !this.isBlockedHorizontally(this.position, dirZ, Math.abs(moveDir.z) * stepDist)) {
          this.position.z += moveDir.z * stepDist;
        }
      }

      // Smoothly snap onto floor / stairs / patio elevation!
      const floorY = this.probeFloorHeight(this.position.x, this.position.y + 1.05, this.position.z);
      if (floorY !== null && Math.abs(floorY - this.position.y) < 1.35) {
        this.position.y += (floorY - this.position.y) * (1 - Math.exp(-16 * clampedDt));
      }

      movingSpeedRatio = sprint ? 1.45 : mag;
    }

    // 2. Apply Character Transform & Smooth Idle <-> Walk Animation Crossfade
    this.playerRoot.position.copyFrom(this.position);
    this.playerRoot.rotation.y = this.charYaw;

    const targetBlend = mag > 0.04 ? 1.0 : 0.0;
    this.walkBlend += (targetBlend - this.walkBlend) * (1 - Math.exp(-10 * clampedDt));
    if (this.idleAnim) {
      this.idleAnim.setWeightForAllAnimatables(1.0 - this.walkBlend);
    }
    if (this.walkAnim) {
      this.walkAnim.setWeightForAllAnimatables(this.walkBlend);
      this.walkAnim.speedRatio = Math.max(0.75, movingSpeedRatio || 1.0);
    }

    // 3. Critically Damped Third-Person Over-the-Shoulder Camera Follow
    const { camPos, focusPos } = this.computeDesiredCameraPose();
    const camLerp = 1 - Math.exp(-12 * clampedDt);
    this.smoothCamPos = Vector3.Lerp(this.smoothCamPos, camPos, camLerp);
    this.smoothLookTarget = Vector3.Lerp(this.smoothLookTarget, focusPos, camLerp);

    this.camera.position.copyFrom(this.smoothCamPos);
    this.camera.setTarget(this.smoothLookTarget);

    // 4. Super Next-Gen Camera Occlusion / Clipping Transparency System!
    this.updateCameraOcclusionTransparency(focusPos, this.smoothCamPos, clampedDt);
  }
}
