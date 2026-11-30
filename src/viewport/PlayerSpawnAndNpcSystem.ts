import {
  Scene,
  Vector3,
  Curve3,
  MeshBuilder,
  LinesMesh,
  Mesh,
  Color3,
  PBRMaterial,
  StandardMaterial,
  TransformNode,
  AssetContainer,
  SceneLoader,
  AnimationGroup,
  AbstractMesh,
  ShadowGenerator,
} from '@babylonjs/core';
import { CharacterSpec, CHARACTER_ROSTER } from './CharacterSelectorPanel';
import { BlueprintDesign } from '../blueprint/BlueprintSchema';

export type NpcSplinePresetId =
  | 'patio_pool_loop'
  | 'interior_greatroom_loop'
  | 'front_garden_open'
  | 'estate_perimeter_loop';

export interface BackgroundNpcConfig {
  id: string;
  name: string;
  characterId: string;
  waypoints: Vector3[];
  closedLoop: boolean;
  idleWaypointIndex: number;
  idleDurationSec: number;
  walkSpeedMps: number;
}

interface SpawnedPuppet {
  root: TransformNode;
  pivot: TransformNode;
  meshes: AbstractMesh[];
  animGroups: AnimationGroup[];
  idleAnim: AnimationGroup | null;
  walkAnim: AnimationGroup | null;
  currentClip: 'Idle' | 'Walk';
  spec: CharacterSpec;
}

interface BackgroundNpcRuntime {
  config: BackgroundNpcConfig;
  puppet: SpawnedPuppet | null;
  sampledPts: Vector3[];
  cumDist: number[];
  totalLen: number;
  idleArcDist: number;
  arcDist: number;
  direction: 1 | -1;
  state: 'walk' | 'idle';
  idleTimer: number;
  idleCooldown: number;
  yaw: number;
  guideLine: LinesMesh | null;
  nodeMeshes: Mesh[];
  idleRing: Mesh | null;
}

/**
 * Player Spawn Point Controller & Background NPC Spline Path System:
 * - Displays the currently selected 3rd-Person Mixamo character LIVE at the Player Spawn Point in 3D View
 *   with a glowing spawn ring + forward direction arrow
 * - Supports Predefined AND Custom-Plotted Background NPC Spline Paths (both Open Ping-Pong & Closed Loops!)
 * - Supports configurable Idle Waypoint & Idle Duration (character smoothly walks -> pauses in Idle -> resumes Walk!)
 * - Automatically hides editor spline/spawn guides when entering Game View while keeping Background NPCs alive!
 */
export class PlayerSpawnAndNpcSystem {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private root: TransformNode;
  private guidesRoot: TransformNode;

  private containerCache = new Map<string, AssetContainer>();
  private containerPending = new Map<string, Promise<AssetContainer | null>>();

  // Player Spawn State & Live 3D Character Preview
  public hasCustomSpawn = false;
  public spawnPos = new Vector3(0, 0.06, 8.5);
  public spawnYawRad = Math.PI; // Facing -Z toward the house by default
  public showSpawnPreviewInEdit = true;
  private selectedPlayerSpec: CharacterSpec = CHARACTER_ROSTER[0];
  private spawnPreviewPuppet: SpawnedPuppet | null = null;
  private spawnRingMesh: Mesh | null = null;
  private spawnArrowLine: LinesMesh | null = null;
  private spawnLoadToken = 0;

  // Background NPC Agents & Custom Draft Waypoints
  public npcs: BackgroundNpcRuntime[] = [];
  public draftWaypoints: Vector3[] = [];
  private draftGuideLine: LinesMesh | null = null;
  private draftNodes: Mesh[] = [];

  public npcsPlaying = true;
  public showGuidesInEdit = true;
  private inGameOrPlayerMode = false;

  // Shared materials for guides
  private spawnMat: StandardMaterial;
  private wpMat: PBRMaterial;
  private idleMat: PBRMaterial;

  public sampleGroundY?: (x: number, y: number, z: number) => number | null;
  public onChanged?: () => void;

  constructor(scene: Scene, shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.root = new TransformNode('ArchvizSpawnAndNpcRoot', scene);
    this.guidesRoot = new TransformNode('ArchvizSpawnGuidesRoot', scene);
    this.guidesRoot.parent = this.root;

    this.spawnMat = new StandardMaterial('playerSpawnRingMat', scene);
    this.spawnMat.emissiveColor = Color3.FromHexString('#10b981');
    this.spawnMat.diffuseColor = Color3.FromHexString('#34d399');
    this.spawnMat.disableLighting = true;
    this.spawnMat.alpha = 0.78;
    this.spawnMat.backFaceCulling = false;

    this.wpMat = new PBRMaterial('npcWaypointMat', scene);
    this.wpMat.albedoColor = Color3.FromHexString('#38bdf8');
    this.wpMat.emissiveColor = Color3.FromHexString('#0ea5e9');
    this.wpMat.emissiveIntensity = 1.6;
    this.wpMat.roughness = 0.3;

    this.idleMat = new PBRMaterial('npcIdleStopMat', scene);
    this.idleMat.albedoColor = Color3.FromHexString('#fbbf24');
    this.idleMat.emissiveColor = Color3.FromHexString('#f59e0b');
    this.idleMat.emissiveIntensity = 1.9;
    this.idleMat.roughness = 0.25;

    this.buildSpawnMarkerVisuals();
  }

  public setShadowGenerator(sg: ShadowGenerator): void {
    this.shadowGen = sg;
  }

  private async getCharacterContainer(spec: CharacterSpec): Promise<AssetContainer | null> {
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
        console.warn(`[PlayerSpawnAndNpcSystem] Failed loading ${spec.id}:`, err);
        return null;
      } finally {
        this.containerPending.delete(spec.id);
      }
    })();
    this.containerPending.set(spec.id, p);
    return p;
  }

  private async spawnCharacterPuppet(spec: CharacterSpec, namePrefix: string, castShadow: boolean): Promise<SpawnedPuppet | null> {
    const container = await this.getCharacterContainer(spec);
    if (!container) return null;

    const uid = `${namePrefix}_${spec.id}_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const inst = container.instantiateModelsToScene((n) => `${uid}_${n}`, false, { doNotInstantiate: true });
    const root = new TransformNode(`${uid}_root`, this.scene);
    root.parent = this.root;
    const pivot = new TransformNode(`${uid}_pivot`, this.scene);
    pivot.parent = root;

    const meshes: AbstractMesh[] = [];
    for (const rn of inst.rootNodes) {
      rn.parent = pivot;
      for (const cm of rn.getChildMeshes(false)) {
        cm.isPickable = false;
        cm.receiveShadows = false;
        if (cm.getTotalVertices() > 0) {
          cm.alwaysSelectAsActiveMesh = true;
          if (castShadow) this.shadowGen.addShadowCaster(cm, false);
        }
        if (cm.material instanceof PBRMaterial) {
          cm.material.metallic = 0.0;
          cm.material.roughness = 1.0;
          cm.material.metallicF0Factor = 0.0;
          cm.material.specularIntensity = 0.0;
          cm.material.environmentIntensity = 0.32;
          cm.material.clearCoat.isEnabled = false;
        }
        cm.metadata = { ...(cm.metadata || {}), isPlayerCharacter: true, label: spec.name };
        meshes.push(cm);
      }
    }

    // Normalize exact real-world height & ground feet cleanly at local Y = 0!
    pivot.computeWorldMatrix(true);
    let minY = Infinity;
    let maxY = -Infinity;
    for (const m of meshes) {
      if (m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      minY = Math.min(minY, bb.minimumWorld.y);
      maxY = Math.max(maxY, bb.maximumWorld.y);
    }
    if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY - minY > 0.1) {
      const sc = spec.heightM / (maxY - minY);
      pivot.scaling.setAll(sc);
      pivot.position.y = -minY * sc + (spec.groundOffsetM ?? 0);
    }
    pivot.rotation.y = spec.facingOffsetRad ?? 0;

    const animGroups = inst.animationGroups || [];
    for (const ag of animGroups) ag.stop();
    const idleAnim = animGroups.find((a) => a.name.toLowerCase().includes('idle')) || animGroups[0] || null;
    const walkAnim = animGroups.find((a) => a.name.toLowerCase().includes('walk')) || animGroups[1] || null;
    if (idleAnim) idleAnim.start(true, 1.0, idleAnim.from, idleAnim.to, false);

    return { root, pivot, meshes, animGroups, idleAnim, walkAnim, currentClip: 'Idle', spec };
  }

  private disposePuppet(p: SpawnedPuppet | null): void {
    if (!p) return;
    for (const ag of p.animGroups) {
      try { ag.stop(); ag.dispose(); } catch {}
    }
    for (const m of p.meshes) {
      try {
        this.shadowGen.removeShadowCaster(m, false);
        m.dispose();
      } catch {}
    }
    try { p.pivot.dispose(); } catch {}
    try { p.root.dispose(); } catch {}
  }

  private switchPuppetClip(p: SpawnedPuppet, target: 'Idle' | 'Walk', speedRatio = 1.0): void {
    if (p.currentClip === target) return;
    p.currentClip = target;
    if (target === 'Walk' && p.walkAnim) {
      p.idleAnim?.stop();
      p.walkAnim.start(true, speedRatio, p.walkAnim.from, p.walkAnim.to, false);
    } else if (p.idleAnim) {
      p.walkAnim?.stop();
      p.idleAnim.start(true, 1.0, p.idleAnim.from, p.idleAnim.to, false);
    }
  }

  // ==================== PLAYER SPAWN POINT + LIVE SELECTED CHARACTER PREVIEW ====================

  private buildSpawnMarkerVisuals(): void {
    if (this.spawnRingMesh) this.spawnRingMesh.dispose();
    if (this.spawnArrowLine) this.spawnArrowLine.dispose();

    const ring = MeshBuilder.CreateTorus(
      'playerSpawnGuideRing',
      { diameter: 1.08, thickness: 0.055, tessellation: 32 },
      this.scene
    );
    ring.material = this.spawnMat;
    ring.isPickable = false;
    ring.parent = this.guidesRoot;
    this.spawnRingMesh = ring;

    const arrow = MeshBuilder.CreateLines(
      'playerSpawnForwardArrow',
      {
        points: [
          new Vector3(0, 0.06, 0),
          new Vector3(0, 0.06, 1.25),
          new Vector3(-0.22, 0.06, 0.96),
          new Vector3(0, 0.06, 1.25),
          new Vector3(0.22, 0.06, 0.96),
        ],
      },
      this.scene
    );
    arrow.color = Color3.FromHexString('#34d399');
    arrow.isPickable = false;
    arrow.parent = this.guidesRoot;
    this.spawnArrowLine = arrow;

    this.syncSpawnTransformVisuals();
  }

  private syncSpawnTransformVisuals(): void {
    const visible = this.hasCustomSpawn && this.showSpawnPreviewInEdit && !this.inGameOrPlayerMode;
    if (this.spawnRingMesh) {
      this.spawnRingMesh.position.set(this.spawnPos.x, this.spawnPos.y + 0.03, this.spawnPos.z);
      this.spawnRingMesh.isVisible = visible;
    }
    if (this.spawnArrowLine) {
      this.spawnArrowLine.position.set(this.spawnPos.x, this.spawnPos.y, this.spawnPos.z);
      this.spawnArrowLine.rotation.y = this.spawnYawRad;
      this.spawnArrowLine.isVisible = visible;
    }
    if (this.spawnPreviewPuppet) {
      this.spawnPreviewPuppet.root.position.copyFrom(this.spawnPos);
      this.spawnPreviewPuppet.root.rotation.y = this.spawnYawRad;
      this.spawnPreviewPuppet.root.setEnabled(visible);
    }
  }

  /** Updates which Mixamo 3rd-Person character stands at the Player Spawn Point in 3D View! */
  public async setSelectedPlayerCharacter(spec: CharacterSpec): Promise<void> {
    this.selectedPlayerSpec = spec;
    if (!this.hasCustomSpawn) return;
    await this.rebuildSpawnPreviewPuppet();
  }

  private async rebuildSpawnPreviewPuppet(): Promise<void> {
    const token = ++this.spawnLoadToken;
    this.disposePuppet(this.spawnPreviewPuppet);
    this.spawnPreviewPuppet = null;

    const puppet = await this.spawnCharacterPuppet(this.selectedPlayerSpec, 'PlayerSpawnPreview', true);
    if (token !== this.spawnLoadToken) {
      this.disposePuppet(puppet);
      return;
    }
    this.spawnPreviewPuppet = puppet;
    this.syncSpawnTransformVisuals();
  }

  /** Defines the Player Spawn Point directly in 3D and immediately displays the selected 3rd-person character there! */
  public async setPlayerSpawn(pos: Vector3, yawRad = this.spawnYawRad): Promise<void> {
    this.hasCustomSpawn = true;
    this.spawnPos.copyFrom(pos);
    this.spawnYawRad = ((yawRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    if (!this.spawnPreviewPuppet || this.spawnPreviewPuppet.spec.id !== this.selectedPlayerSpec.id) {
      await this.rebuildSpawnPreviewPuppet();
    }
    this.syncSpawnTransformVisuals();
    this.onChanged?.();
  }

  public setPlayerSpawnYawDeg(deg: number): void {
    this.spawnYawRad = (((deg % 360) + 360) % 360) * (Math.PI / 180);
    if (!this.hasCustomSpawn) {
      void this.setPlayerSpawn(this.spawnPos.clone(), this.spawnYawRad);
      return;
    }
    this.syncSpawnTransformVisuals();
    this.onChanged?.();
  }

  public clearCustomSpawn(): void {
    this.hasCustomSpawn = false;
    this.disposePuppet(this.spawnPreviewPuppet);
    this.spawnPreviewPuppet = null;
    this.syncSpawnTransformVisuals();
    this.onChanged?.();
  }

  public getSpawnTransform(): { pos: Vector3; lookAt: Vector3; yaw: number } {
    const fwd = new Vector3(Math.sin(this.spawnYawRad), 0, Math.cos(this.spawnYawRad));
    const eyePos = new Vector3(this.spawnPos.x, this.spawnPos.y + 1.55, this.spawnPos.z);
    const lookAt = eyePos.add(fwd.scale(5.0));
    return { pos: eyePos, lookAt, yaw: this.spawnYawRad };
  }

  /** Hides editor spawn preview puppet & spline helper rings when in Game View / Active Player mode. */
  public setInGameOrPlayerMode(active: boolean): void {
    this.inGameOrPlayerMode = active;
    this.syncSpawnTransformVisuals();
    this.syncGuideVisibility();
  }

  public setShowGuidesInEdit(show: boolean): void {
    this.showGuidesInEdit = show;
    this.syncGuideVisibility();
  }

  private syncGuideVisibility(): void {
    const show = this.showGuidesInEdit && !this.inGameOrPlayerMode;
    for (const npc of this.npcs) {
      if (npc.guideLine) npc.guideLine.isVisible = show;
      for (const m of npc.nodeMeshes) m.isVisible = show;
      if (npc.idleRing) npc.idleRing.isVisible = show;
    }
    if (this.draftGuideLine) this.draftGuideLine.isVisible = show;
    for (const m of this.draftNodes) m.isVisible = show;
  }

  // ==================== PREDEFINED SPLINE PATH PRESETS (OPEN & CLOSED LOOPS!) ====================

  public buildPresetWaypoints(
    presetId: NpcSplinePresetId,
    design: BlueprintDesign
  ): { waypoints: Vector3[]; closedLoop: boolean; idleIdx: number; label: string } {
    const hw = Math.max(5.5, design.widthM * 0.5);
    const hd = Math.max(5.5, design.depthM * 0.5);
    const yGround = design.isEmptyPlot ? 0.02 : -0.18;
    const yDeck = design.isEmptyPlot ? 0.02 : 0.04;

    if (presetId === 'patio_pool_loop') {
      const zFront = design.isEmptyPlot ? hd * 0.35 : hd + 2.4;
      const zFar = design.isEmptyPlot ? hd * 0.72 : hd + 6.8;
      const xSpan = Math.min(hw * 0.85, 7.5);
      return {
        label: 'Patio & Pool Promenade',
        closedLoop: true,
        idleIdx: 1,
        waypoints: [
          new Vector3(-xSpan, yDeck, zFront),
          new Vector3(0, yDeck, zFront + 0.6),
          new Vector3(xSpan, yDeck, zFront),
          new Vector3(xSpan * 0.8, yGround, zFar),
          new Vector3(-xSpan * 0.8, yGround, zFar),
        ],
      };
    }

    if (presetId === 'interior_greatroom_loop') {
      const xR = Math.min(4.2, hw * 0.52);
      const zR = Math.min(3.4, hd * 0.45);
      const yFloor = design.isEmptyPlot ? 0.02 : 0.06;
      return {
        label: 'Interior Great Room Stroll',
        closedLoop: true,
        idleIdx: 2,
        waypoints: [
          new Vector3(-xR, yFloor, zR),
          new Vector3(xR * 0.75, yFloor, zR),
          new Vector3(xR * 0.75, yFloor, -zR * 0.55),
          new Vector3(-xR, yFloor, -zR * 0.55),
        ],
      };
    }

    if (presetId === 'front_garden_open') {
      const xA = -Math.min(hw + 2.2, 11);
      const xB = Math.min(hw + 2.2, 11);
      const zPath = design.isEmptyPlot ? 0 : -(hd + 3.2);
      return {
        label: 'Front Garden Walk (Open)',
        closedLoop: false,
        idleIdx: 2,
        waypoints: [
          new Vector3(xA, yGround, zPath),
          new Vector3(xA * 0.35, yGround, zPath - 1.4),
          new Vector3(xB * 0.35, yGround, zPath - 1.2),
          new Vector3(xB, yGround, zPath + 0.4),
        ],
      };
    }

    // estate_perimeter_loop
    const px = hw + (design.hasGarage ? 9.5 : 4.2);
    const pzBack = -(hd + 4.4);
    const pzFront = hd + (design.hasPool ? 10.6 : 4.6);
    return {
      label: 'Estate Perimeter Patrol',
      closedLoop: true,
      idleIdx: 0,
      waypoints: [
        new Vector3(-hw - 3.6, yGround, pzFront),
        new Vector3(px, yGround, pzFront),
        new Vector3(px, yGround, pzBack),
        new Vector3(-hw - 3.6, yGround, pzBack),
      ],
    };
  }

  // ==================== CUSTOM CLICK-PLOT DRAFT WAYPOINTS ====================

  public addDraftWaypoint(pt: Vector3): void {
    this.draftWaypoints.push(pt.clone());
    this.rebuildDraftVisuals();
    this.onChanged?.();
  }

  public clearDraftWaypoints(): void {
    this.draftWaypoints = [];
    this.rebuildDraftVisuals();
    this.onChanged?.();
  }

  private rebuildDraftVisuals(): void {
    if (this.draftGuideLine) {
      this.draftGuideLine.dispose();
      this.draftGuideLine = null;
    }
    for (const m of this.draftNodes) m.dispose();
    this.draftNodes = [];

    const show = this.showGuidesInEdit && !this.inGameOrPlayerMode;
    this.draftWaypoints.forEach((pt, idx) => {
      const s = MeshBuilder.CreateSphere(`npcDraftPt_${idx}`, { diameter: 0.34, segments: 12 }, this.scene);
      s.position.set(pt.x, pt.y + 0.2, pt.z);
      s.material = idx === 0 ? this.idleMat : this.wpMat;
      s.isPickable = false;
      s.parent = this.guidesRoot;
      s.isVisible = show;
      this.draftNodes.push(s);
    });

    if (this.draftWaypoints.length >= 2) {
      const lifted = this.draftWaypoints.map((p) => new Vector3(p.x, p.y + 0.16, p.z));
      const curve = Curve3.CreateCatmullRomSpline(lifted, 10, false);
      const line = MeshBuilder.CreateLines('npcDraftSpline', { points: curve.getPoints() }, this.scene);
      line.color = Color3.FromHexString('#fbbf24');
      line.isPickable = false;
      line.parent = this.guidesRoot;
      line.isVisible = show;
      this.draftGuideLine = line;
    }
  }

  // ==================== BACKGROUND NPC SPAWNING, SPLINES & IDLE LOOP STATE MACHINE ====================

  private buildNpcCurveAndGuides(rt: BackgroundNpcRuntime): void {
    if (rt.guideLine) { rt.guideLine.dispose(); rt.guideLine = null; }
    for (const m of rt.nodeMeshes) m.dispose();
    rt.nodeMeshes = [];
    if (rt.idleRing) { rt.idleRing.dispose(); rt.idleRing = null; }

    const wps = rt.config.waypoints;
    if (wps.length < 2) {
      rt.sampledPts = wps.slice();
      rt.cumDist = [0];
      rt.totalLen = 0;
      rt.idleArcDist = 0;
      return;
    }

    const subDiv = 14;
    const curve = Curve3.CreateCatmullRomSpline(wps, subDiv, rt.config.closedLoop);
    const pts = curve.getPoints();
    const cum: number[] = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Vector3.Distance(pts[i - 1], pts[i]);
      cum.push(total);
    }
    rt.sampledPts = pts;
    rt.cumDist = cum;
    rt.totalLen = Math.max(0.01, total);

    // Locate exact arc-length position of the configured Idle Waypoint along the sampled curve
    const clampedIdleIdx =
      rt.config.idleWaypointIndex >= 0 && rt.config.idleWaypointIndex < wps.length
        ? rt.config.idleWaypointIndex
        : -1;
    if (clampedIdleIdx >= 0) {
      const targetWp = wps[clampedIdleIdx];
      let bestDist = Infinity;
      let bestArc = 0;
      for (let i = 0; i < pts.length; i++) {
        const d = Vector3.DistanceSquared(pts[i], targetWp);
        if (d < bestDist) {
          bestDist = d;
          bestArc = cum[i];
        }
      }
      rt.idleArcDist = bestArc;
    } else {
      rt.idleArcDist = -1;
    }

    // Visual 3D spline guide + waypoint markers + pulsing golden Idle Stop ring!
    const show = this.showGuidesInEdit && !this.inGameOrPlayerMode;
    const liftedPts = pts.map((p) => new Vector3(p.x, p.y + 0.14, p.z));
    const line = MeshBuilder.CreateLines(`npcSpline_${rt.config.id}`, { points: liftedPts }, this.scene);
    line.color = rt.config.closedLoop ? Color3.FromHexString('#38bdf8') : Color3.FromHexString('#a78bfa');
    line.isPickable = false;
    line.parent = this.guidesRoot;
    line.isVisible = show;
    rt.guideLine = line;

    wps.forEach((wp, idx) => {
      const isIdle = idx === clampedIdleIdx;
      const sphere = MeshBuilder.CreateSphere(
        `npcWp_${rt.config.id}_${idx}`,
        { diameter: isIdle ? 0.36 : 0.24, segments: 10 },
        this.scene
      );
      sphere.position.set(wp.x, wp.y + 0.18, wp.z);
      sphere.material = isIdle ? this.idleMat : this.wpMat;
      sphere.isPickable = false;
      sphere.parent = this.guidesRoot;
      sphere.isVisible = show;
      rt.nodeMeshes.push(sphere);

      if (isIdle) {
        const ring = MeshBuilder.CreateTorus(
          `npcIdleRing_${rt.config.id}`,
          { diameter: 1.05, thickness: 0.05, tessellation: 28 },
          this.scene
        );
        ring.position.set(wp.x, wp.y + 0.05, wp.z);
        ring.material = this.idleMat;
        ring.isPickable = false;
        ring.parent = this.guidesRoot;
        ring.isVisible = show;
        rt.idleRing = ring;
      }
    });
  }

  private sampleArcPoint(rt: BackgroundNpcRuntime, arcDist: number): { pos: Vector3; tangent: Vector3 } {
    const pts = rt.sampledPts;
    const cum = rt.cumDist;
    if (pts.length === 0) return { pos: Vector3.Zero(), tangent: Vector3.Forward() };
    if (pts.length === 1) return { pos: pts[0].clone(), tangent: Vector3.Forward() };

    const d = Math.max(0, Math.min(rt.totalLen, arcDist));
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= d) lo = mid;
      else hi = mid;
    }
    const segLen = Math.max(0.0001, cum[hi] - cum[lo]);
    const t = (d - cum[lo]) / segLen;
    const pos = Vector3.Lerp(pts[lo], pts[hi], t);
    const tangent = pts[hi].subtract(pts[lo]);
    tangent.y = 0;
    if (tangent.lengthSquared() < 0.00001) tangent.set(0, 0, 1);
    else tangent.normalize();
    return { pos, tangent };
  }

  public async addBackgroundNpc(config: Omit<BackgroundNpcConfig, 'id'>): Promise<BackgroundNpcRuntime | null> {
    if (config.waypoints.length < 2) return null;
    const spec = CHARACTER_ROSTER.find((c) => c.id === config.characterId) || CHARACTER_ROSTER[0];
    const id = `npc_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const fullCfg: BackgroundNpcConfig = {
      ...config,
      id,
      waypoints: config.waypoints.map((w) => w.clone()),
    };

    const puppet = await this.spawnCharacterPuppet(spec, `BgNpc_${id}`, true);
    if (!puppet) return null;

    const rt: BackgroundNpcRuntime = {
      config: fullCfg,
      puppet,
      sampledPts: [],
      cumDist: [],
      totalLen: 0,
      idleArcDist: -1,
      arcDist: 0,
      direction: 1,
      state: 'walk',
      idleTimer: 0,
      idleCooldown: 1.0,
      yaw: 0,
      guideLine: null,
      nodeMeshes: [],
      idleRing: null,
    };
    this.buildNpcCurveAndGuides(rt);
    const startSample = this.sampleArcPoint(rt, 0);
    const groundY = this.sampleGroundY?.(startSample.pos.x, startSample.pos.y + 0.8, startSample.pos.z);
    puppet.root.position.set(startSample.pos.x, groundY !== null && groundY !== undefined ? groundY : startSample.pos.y, startSample.pos.z);
    rt.yaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);
    puppet.root.rotation.y = rt.yaw;
    this.switchPuppetClip(puppet, this.npcsPlaying ? 'Walk' : 'Idle', Math.max(0.7, fullCfg.walkSpeedMps / 1.45));

    this.npcs.push(rt);
    this.onChanged?.();
    return rt;
  }

  public updateNpcSettings(
    id: string,
    patch: Partial<Pick<BackgroundNpcConfig, 'closedLoop' | 'idleWaypointIndex' | 'idleDurationSec' | 'walkSpeedMps'>>
  ): void {
    const rt = this.npcs.find((n) => n.config.id === id);
    if (!rt) return;
    Object.assign(rt.config, patch);
    this.buildNpcCurveAndGuides(rt);
    this.onChanged?.();
  }

  public removeBackgroundNpc(id: string): void {
    const idx = this.npcs.findIndex((n) => n.config.id === id);
    if (idx < 0) return;
    const [rt] = this.npcs.splice(idx, 1);
    this.disposePuppet(rt.puppet);
    if (rt.guideLine) rt.guideLine.dispose();
    for (const m of rt.nodeMeshes) m.dispose();
    if (rt.idleRing) rt.idleRing.dispose();
    this.onChanged?.();
  }

  public clearAllNpcs(): void {
    while (this.npcs.length > 0) {
      this.removeBackgroundNpc(this.npcs[0].config.id);
    }
    this.clearDraftWaypoints();
  }

  public resetAll(): void {
    this.clearAllNpcs();
    this.clearCustomSpawn();
  }

  /** Per-frame smooth spline locomotion + Idle waypoint pause state machine for ALL background NPCs! */
  public update(dt: number): void {
    if (this.npcs.length === 0) return;
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    for (const rt of this.npcs) {
      const p = rt.puppet;
      if (!p || rt.totalLen < 0.05) continue;

      if (!this.npcsPlaying) {
        this.switchPuppetClip(p, 'Idle', 1.0);
        continue;
      }

      if (rt.idleCooldown > 0) {
        rt.idleCooldown = Math.max(0, rt.idleCooldown - clampedDt);
      }

      if (rt.state === 'idle') {
        this.switchPuppetClip(p, 'Idle', 1.0);
        rt.idleTimer -= clampedDt;
        if (rt.idleTimer <= 0) {
          rt.state = 'walk';
          rt.idleCooldown = Math.max(1.4, (rt.totalLen / Math.max(0.5, rt.config.walkSpeedMps)) * 0.25);
          this.switchPuppetClip(p, 'Walk', Math.max(0.65, rt.config.walkSpeedMps / 1.45));
        }
        continue;
      }

      // Walk forward along spline
      this.switchPuppetClip(p, 'Walk', Math.max(0.65, rt.config.walkSpeedMps / 1.45));
      const prevArc = rt.arcDist;
      const step = rt.config.walkSpeedMps * clampedDt;
      let nextArc = prevArc + rt.direction * step;
      let hitIdleStop = false;

      if (rt.config.closedLoop) {
        if (nextArc >= rt.totalLen) nextArc -= rt.totalLen;
        if (nextArc < 0) nextArc += rt.totalLen;
      } else {
        // Open Spline Path: clean ping-pong reversal at either end!
        if (nextArc >= rt.totalLen) {
          nextArc = rt.totalLen;
          rt.direction = -1;
        } else if (nextArc <= 0) {
          nextArc = 0;
          rt.direction = 1;
        }
      }

      // Check if NPC arrived at the configured Idle Waypoint!
      if (rt.idleArcDist >= 0 && rt.config.idleDurationSec > 0.05 && rt.idleCooldown <= 0) {
        const distToIdle = Math.abs(nextArc - rt.idleArcDist);
        const crossed =
          (rt.direction > 0 && prevArc <= rt.idleArcDist && nextArc >= rt.idleArcDist) ||
          (rt.direction < 0 && prevArc >= rt.idleArcDist && nextArc <= rt.idleArcDist) ||
          distToIdle < step * 1.1;
        if (crossed) {
          nextArc = rt.idleArcDist;
          hitIdleStop = true;
        }
      }

      rt.arcDist = nextArc;
      const sample = this.sampleArcPoint(rt, rt.arcDist);
      const groundY = this.sampleGroundY?.(sample.pos.x, sample.pos.y + 0.9, sample.pos.z);
      const targetY = groundY !== null && groundY !== undefined ? groundY : sample.pos.y;
      p.root.position.set(sample.pos.x, targetY, sample.pos.z);

      const moveTangent = sample.tangent.scale(rt.direction);
      const targetYaw = Math.atan2(moveTangent.x, moveTangent.z);
      let diff = targetYaw - rt.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      rt.yaw += diff * (1 - Math.exp(-8.5 * clampedDt));
      p.root.rotation.y = rt.yaw;

      if (hitIdleStop) {
        rt.state = 'idle';
        rt.idleTimer = rt.config.idleDurationSec;
        this.switchPuppetClip(p, 'Idle', 1.0);
      }
    }
  }
}
