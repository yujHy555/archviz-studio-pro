import {
  Scene,
  Vector3,
  Curve3,
  MeshBuilder,
  LinesMesh,
  Mesh,
  Color3,
  PBRMaterial,
  TransformNode,
  FreeCamera,
} from '@babylonjs/core';

export interface CameraSplinePoint {
  id: string;
  label: string;
  pos: Vector3;
  look: Vector3;
  lensMm: number;
}

export interface CameraTriggerZone {
  id: string;
  label: string;
  center: Vector3;
  radiusM: number;
  lensMm: number;
  followDistM: number;
}

/**
 * Next-Gen Camera Director — Catmull-Rom 3D Spline Path & Architectural Camera Zone System:
 * - Plot smooth cinema spline paths & trigger zones in ANY scene or empty land plot
 * - Renders sleek glowing 3D spline curves, camera nodes & zone rings in Edit/3D View
 * - Automatically hides helper visuals in Game View for pure Triple-AAA cinema playback!
 */
export class CameraDirectorSystem {
  private scene: Scene;
  private visualsRoot: TransformNode;
  private splineLine: LinesMesh | null = null;
  private nodeMeshes: Mesh[] = [];
  private zoneMeshes: Mesh[] = [];

  private nodeMat: PBRMaterial;
  private zoneMat: PBRMaterial;

  public waypoints: CameraSplinePoint[] = [];
  public zones: CameraTriggerZone[] = [];
  public durationSec = 18;
  public loopSpline = true;
  public showHelpersInEdit = true;

  public isPlayingSpline = false;
  private splineElapsed = 0;
  private activeZoneId: string | null = null;

  public onZoneChanged?: (zone: CameraTriggerZone | null) => void;
  public onSplineStateChanged?: (playing: boolean) => void;

  constructor(scene: Scene) {
    this.scene = scene;
    this.visualsRoot = new TransformNode('ArchvizCameraDirectorRoot', scene);

    this.nodeMat = new PBRMaterial('camDirNodeMat', scene);
    this.nodeMat.albedoColor = Color3.FromHexString('#38bdf8');
    this.nodeMat.emissiveColor = Color3.FromHexString('#0ea5e9');
    this.nodeMat.emissiveIntensity = 1.8;
    this.nodeMat.roughness = 0.25;

    this.zoneMat = new PBRMaterial('camDirZoneMat', scene);
    this.zoneMat.albedoColor = Color3.FromHexString('#fbbf24');
    this.zoneMat.emissiveColor = Color3.FromHexString('#f59e0b');
    this.zoneMat.emissiveIntensity = 1.4;
    this.zoneMat.alpha = 0.24;
    this.zoneMat.backFaceCulling = false;
    this.zoneMat.disableDepthWrite = true;
  }

  public addWaypoint(pos: Vector3, look: Vector3, lensMm = 28, label?: string): CameraSplinePoint {
    const idx = this.waypoints.length + 1;
    const pt: CameraSplinePoint = {
      id: `wp_${Date.now()}_${idx}`,
      label: label || `Keyframe ${idx}`,
      pos: pos.clone(),
      look: look.clone(),
      lensMm,
    };
    this.waypoints.push(pt);
    this.rebuildVisuals();
    return pt;
  }

  public removeWaypoint(id: string): void {
    this.waypoints = this.waypoints.filter((w) => w.id !== id);
    if (this.waypoints.length < 2 && this.isPlayingSpline) {
      this.stopSpline();
    }
    this.rebuildVisuals();
  }

  public clearWaypoints(): void {
    this.stopSpline();
    this.waypoints = [];
    this.rebuildVisuals();
  }

  public addZone(center: Vector3, radiusM = 4.5, lensMm = 24, followDistM = 3.2, label?: string): CameraTriggerZone {
    const idx = this.zones.length + 1;
    const zone: CameraTriggerZone = {
      id: `zone_${Date.now()}_${idx}`,
      label: label || `Camera Zone ${idx}`,
      center: center.clone(),
      radiusM,
      lensMm,
      followDistM,
    };
    this.zones.push(zone);
    this.rebuildVisuals();
    return zone;
  }

  public removeZone(id: string): void {
    this.zones = this.zones.filter((z) => z.id !== id);
    if (this.activeZoneId === id) {
      this.activeZoneId = null;
      this.onZoneChanged?.(null);
    }
    this.rebuildVisuals();
  }

  public clearAll(): void {
    this.stopSpline();
    this.waypoints = [];
    this.zones = [];
    this.activeZoneId = null;
    this.rebuildVisuals();
  }

  public setHelpersVisible(visible: boolean): void {
    this.visualsRoot.setEnabled(visible && this.showHelpersInEdit);
  }

  public rebuildVisuals(): void {
    if (this.splineLine) {
      this.splineLine.dispose();
      this.splineLine = null;
    }
    for (const m of this.nodeMeshes) m.dispose();
    this.nodeMeshes = [];
    for (const m of this.zoneMeshes) m.dispose();
    this.zoneMeshes = [];

    // 1. Render glowing cyan camera waypoint beacons
    this.waypoints.forEach((wp, i) => {
      const orb = MeshBuilder.CreateSphere(`CamDirNode_${i}`, { diameter: 0.34, segments: 12 }, this.scene);
      orb.position.copyFrom(wp.pos);
      orb.material = this.nodeMat;
      orb.parent = this.visualsRoot;
      orb.isPickable = false;
      this.nodeMeshes.push(orb);

      const aim = wp.look.subtract(wp.pos).normalize();
      const cone = MeshBuilder.CreateCylinder(
        `CamDirAim_${i}`,
        { diameterTop: 0.02, diameterBottom: 0.24, height: 0.38, tessellation: 8 },
        this.scene
      );
      cone.position.copyFrom(wp.pos.add(aim.scale(0.32)));
      cone.lookAt(wp.look);
      cone.rotation.x += Math.PI * 0.5;
      cone.material = this.nodeMat;
      cone.parent = this.visualsRoot;
      cone.isPickable = false;
      this.nodeMeshes.push(cone);
    });

    // 2. Render smooth glowing Catmull-Rom 3D Spline curve connecting all waypoints
    if (this.waypoints.length >= 2) {
      const pts = this.waypoints.map((w) => w.pos);
      const curve = Curve3.CreateCatmullRomSpline(pts, 20, this.loopSpline && pts.length >= 3);
      const line = MeshBuilder.CreateLines('CamDirSplineRibbon', { points: curve.getPoints() }, this.scene);
      line.color = Color3.FromHexString('#38bdf8');
      line.parent = this.visualsRoot;
      line.isPickable = false;
      this.splineLine = line;
    }

    // 3. Render sleek gold architectural Camera Trigger Zone cylinders
    this.zones.forEach((z, i) => {
      const ring = MeshBuilder.CreateCylinder(
        `CamDirZone_${i}`,
        { diameter: z.radiusM * 2, height: 2.2, tessellation: 32, sideOrientation: Mesh.DOUBLESIDE },
        this.scene
      );
      ring.position.set(z.center.x, z.center.y + 1.1, z.center.z);
      ring.material = this.zoneMat;
      ring.parent = this.visualsRoot;
      ring.isPickable = false;
      this.zoneMeshes.push(ring);
    });
  }

  public startSpline(): boolean {
    if (this.waypoints.length < 2) return false;
    this.isPlayingSpline = true;
    this.splineElapsed = 0;
    this.onSplineStateChanged?.(true);
    return true;
  }

  public stopSpline(): void {
    if (!this.isPlayingSpline) return;
    this.isPlayingSpline = false;
    this.onSplineStateChanged?.(false);
  }

  /** Evaluates the Catmull-Rom spline camera position & lookAt smoothly at each frame in Game View. */
  public updateSplinePlayback(dt: number, cam: FreeCamera): boolean {
    if (!this.isPlayingSpline || this.waypoints.length < 2) return false;

    this.splineElapsed += dt;
    const dur = Math.max(4, this.durationSec);
    let u = this.splineElapsed / dur;
    if (u >= 1) {
      if (this.loopSpline) {
        this.splineElapsed %= dur;
        u = this.splineElapsed / dur;
      } else {
        u = 1;
        this.stopSpline();
      }
    }

    const n = this.waypoints.length;
    const closed = this.loopSpline && n >= 3;
    const posCurve = Curve3.CreateCatmullRomSpline(
      this.waypoints.map((w) => w.pos),
      16,
      closed
    ).getPoints();
    const lookCurve = Curve3.CreateCatmullRomSpline(
      this.waypoints.map((w) => w.look),
      16,
      closed
    ).getPoints();

    const maxIdx = posCurve.length - 1;
    const exact = u * maxIdx;
    const i0 = Math.min(maxIdx, Math.floor(exact));
    const i1 = Math.min(maxIdx, i0 + 1);
    const frac = exact - i0;

    const pos = Vector3.Lerp(posCurve[i0], posCurve[i1], frac);
    const look = Vector3.Lerp(lookCurve[i0], lookCurve[i1], frac);
    cam.position.copyFrom(pos);
    cam.setTarget(look);
    return true;
  }

  /** Checks if the active player entered any plotted Camera Trigger Zone. */
  public evaluateZonesForPlayer(playerPos: Vector3): CameraTriggerZone | null {
    let hit: CameraTriggerZone | null = null;
    for (const z of this.zones) {
      const horiz = Math.hypot(playerPos.x - z.center.x, playerPos.z - z.center.z);
      const vert = Math.abs(playerPos.y - z.center.y);
      if (horiz <= z.radiusM && vert < 2.6) {
        hit = z;
        break;
      }
    }
    const nextId = hit ? hit.id : null;
    if (nextId !== this.activeZoneId) {
      this.activeZoneId = nextId;
      this.onZoneChanged?.(hit);
    }
    return hit;
  }
}
