import {
  Scene,
  Mesh,
  MeshBuilder,
  VertexData,
  TransformNode,
  Vector3,
  Color3,
  StandardMaterial,
  LinesMesh,
  ShadowGenerator,
  AbstractMesh,
} from '@babylonjs/core';
import { AssetMaterialManager } from '../library/AssetMaterialManager';

export type CubeGridFaceAxis = 0 | 1 | 2; // 0=X, 1=Y, 2=Z

export interface CubeGridSelection {
  /** Axis perpendicular to the selected face (0=X, 1=Y, 2=Z). */
  axis: CubeGridFaceAxis;
  /** Outward normal sign (+1 or -1). */
  sign: 1 | -1;
  /** Fixed plane coordinate along `axis` in base quantum units (1 quantum = 0.25m). */
  planeQ: number;
  /** Selection bounds along tangent axis U (inclusive minQ, exclusive maxQ). */
  uMinQ: number;
  uMaxQ: number;
  /** Selection bounds along tangent axis V (inclusive minQ, exclusive maxQ). */
  vMinQ: number;
  vMaxQ: number;
}

export interface CubeGridHudState {
  active: boolean;
  gridSizeM: number;
  pushPullDepthM: number;
  materialId: string;
  totalBlocks: number;
  meshCount: number;
  canUndo: boolean;
  canRedo: boolean;
  selectionLabel: string;
}

const QUANTUM_M = 0.25; // 25 cm base metric quantum -> supports 0.25m, 0.50m, 1.00m, 2.00m seamlessly!
const GRID_STEPS_M = [0.25, 0.5, 1.0, 2.0] as const;
const PUSH_DEPTH_STEPS_M = [0.25, 0.5, 1.0, 2.0, 3.0] as const;

/** Tangent axis pairs (uAxis, vAxis) for each face normal axis. */
function getTangentAxes(axis: CubeGridFaceAxis): [CubeGridFaceAxis, CubeGridFaceAxis] {
  if (axis === 1) return [0, 2]; // Y-face -> X, Z
  if (axis === 0) return [2, 1]; // X-face -> Z, Y
  return [0, 1];                 // Z-face -> X, Y
}

function cellKey(ix: number, iy: number, iz: number): string {
  return `${ix},${iy},${iz}`;
}

function parseCellKey(k: string): [number, number, number] {
  const parts = k.split(',');
  return [parseInt(parts[0], 10), parseInt(parts[1], 10), parseInt(parts[2], 10)];
}

/**
 * Unreal Engine 5 CubeGrid-Style Push/Pull Architectural Blockout Engine.
 *
 * - Sparse 3D integer cell volume (0.25m metric quantum) with 2D greedy face merging
 * - Zero internal faces, watertight shadows, 1:1 world-scale Box UVs for instant PBR materials
 * - Pull [E] extrudes along face normal; Push [Q] carves/subtracts openings through solid walls
 * - Supports 1-click Hollow Room, Rising Stairs, Paint Selection, & 40-step Undo/Redo
 */
export class CubeGridTool {
  private scene: Scene;
  private matMgr: AssetMaterialManager;
  private shadowGen: ShadowGenerator;

  public root: TransformNode;
  public meshes: Mesh[] = [];
  public insertedNodes: TransformNode[] = [];
  private cells = new Map<string, string>(); // "ix,iy,iz" -> materialId

  private undoStack: Array<Map<string, string>> = [];
  private redoStack: Array<Map<string, string>> = [];

  public active = false;
  public gridSizeM: number = 0.5;
  public pushPullDepthM: number = 0.5;
  public wallHeightM: number = 3.0;
  public wallThicknessQ: number = 1; // 1 = 25cm standard wall, 2 = 50cm heavy structural wall

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  public activeMaterialId: string = 'arch_concrete';

  private selection: CubeGridSelection | null = null;
  private dragAnchor: { axis: CubeGridFaceAxis; sign: 1 | -1; planeQ: number; uQ: number; vQ: number } | null = null;
  public isDraggingSelection = false;

  // Visual 3D UE5 Gizmo Overlay (translucent marquee + glowing outline + local plane grid)
  private overlayRoot: TransformNode;
  private marqueeMesh: Mesh | null = null;
  private marqueeMat: StandardMaterial;
  private borderLines: LinesMesh | null = null;
  private planeGridLines: LinesMesh | null = null;

  public onStateChanged?: (state: CubeGridHudState) => void;
  public onGeometryRebuilt?: (meshes: Mesh[]) => void;

  constructor(scene: Scene, matMgr: AssetMaterialManager, shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.matMgr = matMgr;
    this.shadowGen = shadowGen;

    this.root = new TransformNode('UE5_CubeGrid_Root', scene);
    this.overlayRoot = new TransformNode('UE5_CubeGrid_Overlay', scene);

    this.marqueeMat = new StandardMaterial('cubeGridMarqueeMat', scene);
    this.marqueeMat.emissiveColor = new Color3(0.14, 0.78, 1.0);
    this.marqueeMat.diffuseColor = new Color3(0.08, 0.55, 0.92);
    this.marqueeMat.specularColor = Color3.Black();
    this.marqueeMat.alpha = 0.34;
    this.marqueeMat.backFaceCulling = false;
    this.marqueeMat.disableLighting = true;
    this.marqueeMat.zOffset = -4;
  }

  private get stepQ(): number {
    return Math.max(1, Math.round(this.gridSizeM / QUANTUM_M));
  }

  private get pushStepQ(): number {
    return Math.max(1, Math.round(this.pushPullDepthM / QUANTUM_M));
  }

  public setPushPullDepth(depthM: number): void {
    const clamped = Math.max(QUANTUM_M, Math.min(12, Math.round(depthM / QUANTUM_M) * QUANTUM_M));
    this.pushPullDepthM = clamped;
    this.refreshOverlayVisuals();
    this.emitState();
  }

  public stepPushPullDepth(dir: 1 | -1): void {
    const idx = PUSH_DEPTH_STEPS_M.findIndex((v) => Math.abs(v - this.pushPullDepthM) < 0.01);
    if (idx >= 0) {
      const next = Math.max(0, Math.min(PUSH_DEPTH_STEPS_M.length - 1, idx + dir));
      this.setPushPullDepth(PUSH_DEPTH_STEPS_M[next]);
    } else {
      this.setPushPullDepth(this.pushPullDepthM + dir * QUANTUM_M);
    }
  }

  public setActive(enabled: boolean): void {
    this.active = enabled;
    this.isDraggingSelection = false;
    this.dragAnchor = null;
    if (!enabled) {
      this.clearOverlayVisuals();
    } else {
      this.refreshOverlayVisuals();
    }
    this.emitState();
  }

  public setGridSize(sizeM: number): void {
    const snapped = GRID_STEPS_M.reduce((best, cur) =>
      Math.abs(cur - sizeM) < Math.abs(best - sizeM) ? cur : best
    );
    this.gridSizeM = snapped;
    this.pushPullDepthM = snapped;
    if (this.selection) {
      // Snap existing selection cleanly to the new grid step so cursor stays responsive
      const sq = this.stepQ;
      this.selection.uMinQ = Math.floor(this.selection.uMinQ / sq) * sq;
      this.selection.uMaxQ = Math.max(this.selection.uMinQ + sq, Math.ceil(this.selection.uMaxQ / sq) * sq);
      this.selection.vMinQ = Math.floor(this.selection.vMinQ / sq) * sq;
      this.selection.vMaxQ = Math.max(this.selection.vMinQ + sq, Math.ceil(this.selection.vMaxQ / sq) * sq);
    }
    this.refreshOverlayVisuals();
    this.emitState();
  }

  public stepGridSize(dir: 1 | -1): void {
    const idx = GRID_STEPS_M.indexOf(this.gridSizeM as (typeof GRID_STEPS_M)[number]);
    const next = Math.max(0, Math.min(GRID_STEPS_M.length - 1, (idx >= 0 ? idx : 1) + dir));
    this.setGridSize(GRID_STEPS_M[next]);
  }

  public setMaterialId(matId: string): void {
    this.activeMaterialId = matId;
    this.emitState();
  }

  public getSelection(): CubeGridSelection | null {
    return this.selection;
  }

  /** Returns the exact 3D world bounds of the active selection marquee (for [F] Frame & live measurement projection!). */
  public getSelectionWorldBounds(): { min: Vector3; max: Vector3; center: Vector3 } | null {
    if (!this.selection) return null;
    const sel = this.selection;
    const [uAxis, vAxis] = getTangentAxes(sel.axis);
    const min = [0, 0, 0];
    const max = [0, 0, 0];
    const aVal = sel.planeQ * QUANTUM_M;
    min[sel.axis] = aVal - 0.15;
    max[sel.axis] = aVal + 0.15;
    min[uAxis] = sel.uMinQ * QUANTUM_M;
    max[uAxis] = sel.uMaxQ * QUANTUM_M;
    min[vAxis] = sel.vMinQ * QUANTUM_M;
    max[vAxis] = sel.vMaxQ * QUANTUM_M;
    const minV = new Vector3(min[0], min[1], min[2]);
    const maxV = new Vector3(max[0], max[1], max[2]);
    return { min: minV, max: maxV, center: Vector3.Center(minV, maxV) };
  }

  /** Returns the 3D world bounding box of all built CubeGrid cells (for [F] Frame fallback!). */
  public getStructureWorldBounds(): { min: Vector3; max: Vector3; center: Vector3 } | null {
    if (this.cells.size === 0) return null;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const k of this.cells.keys()) {
      const [ix, iy, iz] = parseCellKey(k);
      if (ix < minX) minX = ix;
      if (iy < minY) minY = iy;
      if (iz < minZ) minZ = iz;
      if (ix + 1 > maxX) maxX = ix + 1;
      if (iy + 1 > maxY) maxY = iy + 1;
      if (iz + 1 > maxZ) maxZ = iz + 1;
    }
    const minV = new Vector3(minX * QUANTUM_M, minY * QUANTUM_M, minZ * QUANTUM_M);
    const maxV = new Vector3(maxX * QUANTUM_M, maxY * QUANTUM_M, maxZ * QUANTUM_M);
    return { min: minV, max: maxV, center: Vector3.Center(minV, maxV) };
  }

  /** Returns the live on-surface measurement tag anchor & text while dragging or selecting cells. */
  public getSelectionMeasureAnchor(): { worldPos: Vector3; label: string; isDragging: boolean } | null {
    if (!this.active || !this.selection) return null;
    const sel = this.selection;
    const wb = this.getSelectionWorldBounds();
    if (!wb) return null;
    const wM = (sel.uMaxQ - sel.uMinQ) * QUANTUM_M;
    const dM = (sel.vMaxQ - sel.vMinQ) * QUANTUM_M;
    const area = wM * dM;
    const label =
      sel.axis === 1
        ? `${wM.toFixed(2)}m × ${dM.toFixed(2)}m (${area.toFixed(1)} m²)`
        : `${wM.toFixed(2)}m W × ${dM.toFixed(2)}m H`;
    return { worldPos: wb.center, label, isDragging: this.isDraggingSelection };
  }

  // ==================== POINTER INTERACTION (CLICK & DRAG-SELECT ON ANY FACE!) ====================

  private pickGridFace(pointerX: number, pointerY: number): {
    axis: CubeGridFaceAxis;
    sign: 1 | -1;
    planeQ: number;
    uQ: number;
    vQ: number;
  } | null {
    const pick = this.scene.pick(pointerX, pointerY, (m: AbstractMesh) => {
      if (!m.isVisible || !m.isPickable) return false;
      if (m.name.startsWith('cubeGridOverlay')) return false;
      if (m.name.includes('Sky') || m.name.includes('Cloud') || m.name.includes('Dome')) return false;
      return true;
    });

    let hitPoint: Vector3 | null = null;
    let normal: Vector3 | null = null;

    if (pick && pick.hit && pick.pickedPoint) {
      hitPoint = pick.pickedPoint.clone();
      normal = pick.getNormal(true, true) || Vector3.Up();
    } else {
      // Fallback: intersect mathematical ground plane Y = 0 so empty space still works effortlessly!
      const ray = this.scene.createPickingRay(pointerX, pointerY, null, this.scene.activeCamera);
      if (Math.abs(ray.direction.y) > 0.0005) {
        const t = -ray.origin.y / ray.direction.y;
        if (t > 0.05 && t < 240) {
          hitPoint = ray.origin.add(ray.direction.scale(t));
          normal = Vector3.Up();
        }
      }
    }

    if (!hitPoint || !normal) return null;

    // Determine dominant cardinal face normal (X, Y, or Z)
    const ax = Math.abs(normal.x);
    const ay = Math.abs(normal.y);
    const az = Math.abs(normal.z);

    let axis: CubeGridFaceAxis = 1;
    let sign: 1 | -1 = 1;
    if (ay >= ax && ay >= az) {
      axis = 1;
      sign = normal.y >= 0 ? 1 : -1;
    } else if (ax >= ay && ax >= az) {
      axis = 0;
      sign = normal.x >= 0 ? 1 : -1;
    } else {
      axis = 2;
      sign = normal.z >= 0 ? 1 : -1;
    }

    const coords = [hitPoint.x, hitPoint.y, hitPoint.z];
    const sq = this.stepQ;
    const planeQ = Math.round(coords[axis] / QUANTUM_M);
    const [uAxis, vAxis] = getTangentAxes(axis);
    const uQ = Math.floor(coords[uAxis] / (sq * QUANTUM_M)) * sq;
    const vQ = Math.floor(coords[vAxis] / (sq * QUANTUM_M)) * sq;

    return { axis, sign, planeQ, uQ, vQ };
  }

  private intersectSelectionPlane(
    pointerX: number,
    pointerY: number,
    axis: CubeGridFaceAxis,
    planeQ: number
  ): { uQ: number; vQ: number } | null {
    const ray = this.scene.createPickingRay(pointerX, pointerY, null, this.scene.activeCamera);
    const planeVal = planeQ * QUANTUM_M;
    const orig = [ray.origin.x, ray.origin.y, ray.origin.z];
    const dir = [ray.direction.x, ray.direction.y, ray.direction.z];
    if (Math.abs(dir[axis]) < 0.0005) return null;
    const t = (planeVal - orig[axis]) / dir[axis];
    if (t <= 0.02 || t > 300) return null;

    const pt = [
      orig[0] + dir[0] * t,
      orig[1] + dir[1] * t,
      orig[2] + dir[2] * t,
    ];
    const sq = this.stepQ;
    const [uAxis, vAxis] = getTangentAxes(axis);
    return {
      uQ: Math.floor(pt[uAxis] / (sq * QUANTUM_M)) * sq,
      vQ: Math.floor(pt[vAxis] / (sq * QUANTUM_M)) * sq,
    };
  }

  public handlePointerDown(pointerX: number, pointerY: number, shiftKey = false): boolean {
    if (!this.active) return false;
    const hit = this.pickGridFace(pointerX, pointerY);
    if (!hit) return false;

    const sq = this.stepQ;

    // Shift+Click expands current selection on the same plane!
    if (
      shiftKey &&
      this.selection &&
      this.selection.axis === hit.axis &&
      this.selection.planeQ === hit.planeQ
    ) {
      this.selection.uMinQ = Math.min(this.selection.uMinQ, hit.uQ);
      this.selection.uMaxQ = Math.max(this.selection.uMaxQ, hit.uQ + sq);
      this.selection.vMinQ = Math.min(this.selection.vMinQ, hit.vQ);
      this.selection.vMaxQ = Math.max(this.selection.vMaxQ, hit.vQ + sq);
      this.isDraggingSelection = false;
      this.refreshOverlayVisuals();
      this.emitState();
      return true;
    }

    this.dragAnchor = hit;
    this.isDraggingSelection = true;
    this.selection = {
      axis: hit.axis,
      sign: hit.sign,
      planeQ: hit.planeQ,
      uMinQ: hit.uQ,
      uMaxQ: hit.uQ + sq,
      vMinQ: hit.vQ,
      vMaxQ: hit.vQ + sq,
    };
    this.refreshOverlayVisuals();
    this.emitState();
    return true;
  }

  public handlePointerMove(pointerX: number, pointerY: number): void {
    if (!this.active) return;

    if (this.isDraggingSelection && this.dragAnchor && this.selection) {
      const hitPlane = this.intersectSelectionPlane(
        pointerX,
        pointerY,
        this.dragAnchor.axis,
        this.dragAnchor.planeQ
      );
      if (!hitPlane) return;
      const sq = this.stepQ;
      // Clamp maximum drag span to 40m per drag for rock-solid performance
      const maxSpanQ = Math.round(40 / QUANTUM_M);
      const uMin = Math.min(this.dragAnchor.uQ, hitPlane.uQ);
      const uMax = Math.min(uMin + maxSpanQ, Math.max(this.dragAnchor.uQ, hitPlane.uQ) + sq);
      const vMin = Math.min(this.dragAnchor.vQ, hitPlane.vQ);
      const vMax = Math.min(vMin + maxSpanQ, Math.max(this.dragAnchor.vQ, hitPlane.vQ) + sq);
      if (
        this.selection.uMinQ !== uMin ||
        this.selection.uMaxQ !== uMax ||
        this.selection.vMinQ !== vMin ||
        this.selection.vMaxQ !== vMax
      ) {
        this.selection.uMinQ = uMin;
        this.selection.uMaxQ = uMax;
        this.selection.vMinQ = vMin;
        this.selection.vMaxQ = vMax;
        this.refreshOverlayVisuals();
        this.emitState();
      }
      return;
    }

    // Subtle live hover cursor if no selection yet
    if (!this.selection) {
      const hit = this.pickGridFace(pointerX, pointerY);
      if (hit) {
        const sq = this.stepQ;
        this.renderMarqueeAndPlane(
          {
            axis: hit.axis,
            sign: hit.sign,
            planeQ: hit.planeQ,
            uMinQ: hit.uQ,
            uMaxQ: hit.uQ + sq,
            vMinQ: hit.vQ,
            vMaxQ: hit.vQ + sq,
          },
          true
        );
      }
    }
  }

  public handlePointerUp(): void {
    this.isDraggingSelection = false;
    this.dragAnchor = null;
  }

  // ==================== CORE UE5 CUBEGRID OPERATIONS: PULL [E], PUSH/CARVE [Q], STAMPS! ====================

  private pushUndoSnapshot(): void {
    this.undoStack.push(new Map(this.cells));
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(new Map(this.cells));
    this.cells = prev;
    this.rebuildMeshes();
    this.emitState();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(new Map(this.cells));
    this.cells = next;
    this.rebuildMeshes();
    this.emitState();
    return true;
  }

  /**
   * UE5 CubeGrid PULL [E]: Extrudes the selected rectangle outward along the face normal by 1 grid step!
   */
  public pull(steps = 1): number {
    if (!this.selection) return 0;
    this.pushUndoSnapshot();
    const sel = this.selection;
    const sq = this.pushStepQ * Math.max(1, steps);
    const [uAxis, vAxis] = getTangentAxes(sel.axis);

    const aStart = sel.sign > 0 ? sel.planeQ : sel.planeQ - sq;
    const aEnd = sel.sign > 0 ? sel.planeQ + sq : sel.planeQ;

    let added = 0;
    const coord = [0, 0, 0];
    const uSpanQ = sel.uMaxQ - sel.uMinQ;
    const vSpanQ = sel.vMaxQ - sel.vMinQ;
    // Architectural Hollow Room Auto-Shell: when pulling upward on a room-sized footprint (>= 1.5m × 1.5m),
    // automatically build a walkable hollow room (Floor Slab + 4 Perimeter Walls + Roof Slab) so carving
    // doors/windows immediately opens into a real interior room instead of a solid block!
    const isUpwardRoomPull =
      sel.axis === 1 && sel.sign > 0 && uSpanQ >= 6 && vSpanQ >= 6 && (aEnd - aStart) >= 2;

    if (isUpwardRoomPull) {
      // If continuing an upward pull from a previous roof slab, hollow out the old ceiling interior so the room grows taller cleanly!
      const prevRoofY = aStart - 1;
      const belowPrevY = aStart - 2;
      if (prevRoofY >= 1) {
        const innerPrevFilled = this.cells.has(cellKey(sel.uMinQ + 2, prevRoofY, sel.vMinQ + 2));
        const innerBelowEmpty = !this.cells.has(cellKey(sel.uMinQ + 2, belowPrevY, sel.vMinQ + 2));
        if (innerPrevFilled && innerBelowEmpty) {
          for (let u = sel.uMinQ + 1; u < sel.uMaxQ - 1; u++) {
            for (let v = sel.vMinQ + 1; v < sel.vMaxQ - 1; v++) {
              this.cells.delete(cellKey(u, prevRoofY, v));
            }
          }
        }
      }

      const hasExistingFloorBelow =
        aStart >= 1 && this.cells.has(cellKey(sel.uMinQ + 2, aStart - 1, sel.vMinQ + 2));
      const wt = Math.max(1, Math.min(2, this.wallThicknessQ));

      for (let a = aStart; a < aEnd; a++) {
        const isFloorSlice = a === aStart && !hasExistingFloorBelow;
        const isRoofSlice = a === aEnd - 1;
        coord[sel.axis] = a;
        for (let u = sel.uMinQ; u < sel.uMaxQ; u++) {
          coord[uAxis] = u;
          const onUEdge = u < sel.uMinQ + wt || u >= sel.uMaxQ - wt;
          for (let v = sel.vMinQ; v < sel.vMaxQ; v++) {
            coord[vAxis] = v;
            const onVEdge = v < sel.vMinQ + wt || v >= sel.vMaxQ - wt;
            if (isFloorSlice || isRoofSlice || onUEdge || onVEdge) {
              const matId = isFloorSlice ? 'porcelain_tile' : this.activeMaterialId;
              this.cells.set(cellKey(coord[0], coord[1], coord[2]), matId);
              added++;
            }
          }
        }
      }
    } else {
      for (let a = aStart; a < aEnd; a++) {
        coord[sel.axis] = a;
        for (let u = sel.uMinQ; u < sel.uMaxQ; u++) {
          coord[uAxis] = u;
          for (let v = sel.vMinQ; v < sel.vMaxQ; v++) {
            coord[vAxis] = v;
            this.cells.set(cellKey(coord[0], coord[1], coord[2]), this.activeMaterialId);
            added++;
          }
        }
      }
    }

    // Advance selection plane outward (just like UE5 CubeGrid!) so tapping E repeatedly extrudes rapidly!
    sel.planeQ += sel.sign * sq;
    this.rebuildMeshes();
    this.refreshOverlayVisuals();
    this.emitState();
    return added;
  }

  /**
   * UE5 CubeGrid PUSH [Q]: Carves/subtracts cells inward along -normal by 1 grid step (cuts windows, doorways, rooms!)
   */
  public push(steps = 1): number {
    if (!this.selection) return 0;
    this.pushUndoSnapshot();
    const sel = this.selection;
    const sq = this.pushStepQ * Math.max(1, steps);
    const [uAxis, vAxis] = getTangentAxes(sel.axis);

    const aStart = sel.sign > 0 ? sel.planeQ - sq : sel.planeQ;
    const aEnd = sel.sign > 0 ? sel.planeQ : sel.planeQ + sq;

    let removed = 0;
    const coord = [0, 0, 0];
    for (let a = aStart; a < aEnd; a++) {
      coord[sel.axis] = a;
      for (let u = sel.uMinQ; u < sel.uMaxQ; u++) {
        coord[uAxis] = u;
        for (let v = sel.vMinQ; v < sel.vMaxQ; v++) {
          coord[vAxis] = v;
          if (this.cells.delete(cellKey(coord[0], coord[1], coord[2]))) {
            removed++;
          }
        }
      }
    }

    // Advance selection plane inward so tapping Q again carves deeper straight through a thick wall!
    sel.planeQ -= sel.sign * sq;
    this.rebuildMeshes();
    this.refreshOverlayVisuals();
    this.emitState();
    return removed;
  }

  /**
   * 1-Click Architectural Stamp: Extrude the perimeter of the selection into a 3.0m Hollow Room!
   */
  public stampHollowRoom(wallHeightM = 3.0): number {
    if (!this.selection) return 0;
    const sel = this.selection;
    if (sel.axis !== 1) return this.pull(4);

    this.pushUndoSnapshot();
    const wallThickQ = Math.max(1, Math.min(2, this.wallThicknessQ)); // Respects selected standard Wall Size thickness!
    const wallH_Q = Math.max(4, Math.round(wallHeightM / QUANTUM_M));
    const yStart = sel.sign > 0 ? sel.planeQ : sel.planeQ - wallH_Q;
    const yEnd = yStart + wallH_Q;

    let added = 0;
    for (let x = sel.uMinQ; x < sel.uMaxQ; x++) {
      for (let z = sel.vMinQ; z < sel.vMaxQ; z++) {
        const isEdge =
          x < sel.uMinQ + wallThickQ ||
          x >= sel.uMaxQ - wallThickQ ||
          z < sel.vMinQ + wallThickQ ||
          z >= sel.vMaxQ - wallThickQ;
        if (!isEdge) {
          // Thin 0.25m floor slab inside the hollow room
          this.cells.set(cellKey(x, yStart, z), 'oak_floor');
          added++;
          continue;
        }
        for (let y = yStart; y < yEnd; y++) {
          this.cells.set(cellKey(x, y, z), this.activeMaterialId);
          added++;
        }
      }
    }

    sel.planeQ = yEnd;
    this.rebuildMeshes();
    this.refreshOverlayVisuals();
    this.emitState();
    return added;
  }

  /**
   * 1-Click Architectural Stamp: Build a crisp walkable stepped staircase across the selected rectangle!
   */
  public stampStairs(): number {
    if (!this.selection) return 0;
    const sel = this.selection;
    if (sel.axis !== 1) return 0;

    this.pushUndoSnapshot();
    const spanX = sel.uMaxQ - sel.uMinQ;
    const spanZ = sel.vMaxQ - sel.vMinQ;
    const alongX = spanX >= spanZ;
    const yBase = sel.planeQ;

    let added = 0;
    const maxRiseQ = 16; // Cap at 4.0m realistic storey height; 0.25m rise per 0.50m run (~26.5° ergonomic pitch!)
    if (alongX) {
      for (let i = 0; i < spanX; i++) {
        const x = sel.uMinQ + i;
        const stepH = Math.min(maxRiseQ, Math.floor(i / 2) + 1);
        for (let y = yBase; y < yBase + stepH; y++) {
          for (let z = sel.vMinQ; z < sel.vMaxQ; z++) {
            this.cells.set(cellKey(x, y, z), this.activeMaterialId);
            added++;
          }
        }
      }
    } else {
      for (let i = 0; i < spanZ; i++) {
        const z = sel.vMinQ + i;
        const stepH = Math.min(maxRiseQ, Math.floor(i / 2) + 1);
        for (let y = yBase; y < yBase + stepH; y++) {
          for (let x = sel.uMinQ; x < sel.uMaxQ; x++) {
            this.cells.set(cellKey(x, y, z), this.activeMaterialId);
            added++;
          }
        }
      }
    }

    this.rebuildMeshes();
    this.refreshOverlayVisuals();
    this.emitState();
    return added;
  }

  /**
   * Repaints existing CubeGrid cells directly behind the active face selection with the selected PBR material!
   */
  public paintSelection(): number {
    if (!this.selection) return 0;
    this.pushUndoSnapshot();
    const sel = this.selection;
    const [uAxis, vAxis] = getTangentAxes(sel.axis);
    const aCoord = sel.sign > 0 ? sel.planeQ - 1 : sel.planeQ;

    let painted = 0;
    const coord = [0, 0, 0];
    coord[sel.axis] = aCoord;
    for (let u = sel.uMinQ; u < sel.uMaxQ; u++) {
      coord[uAxis] = u;
      for (let v = sel.vMinQ; v < sel.vMaxQ; v++) {
        coord[vAxis] = v;
        const k = cellKey(coord[0], coord[1], coord[2]);
        if (this.cells.has(k)) {
          this.cells.set(k, this.activeMaterialId);
          painted++;
        }
      }
    }
    if (painted > 0) {
      this.rebuildMeshes();
      this.emitState();
    }
    return painted;
  }

  /**
   * Carves a clean, floor-safe, full-depth through-wall opening at the current vertical wall selection and returns
   * exact metric bounds + orientation so a 3D Window or Interactive Smart-Lock Door snaps 100% flush inside!
   */
  public carveWallOpening(maxDepthQ = 8, isDoor = false): {
    center: Vector3;
    bottomY: number;
    widthM: number;
    heightM: number;
    wallDepthM: number;
    rotationY: number;
    axis: 0 | 2;
    sign: 1 | -1;
  } | null {
    if (!this.selection || this.selection.axis === 1) return null;
    const sel = this.selection;
    const axis = sel.axis as 0 | 2;
    const [uAxis, vAxis] = getTangentAxes(axis);

    this.pushUndoSnapshot();

    // 1. Detect if bottom row sits on a horizontal room floor slab (so doors NEVER carve a grass pit in the floor!)
    let actualBottomQ = sel.vMinQ;
    let floorThresholdMat: string | null = null;
    if (isDoor && sel.vMaxQ - sel.vMinQ >= 3) {
      const midU = Math.floor((sel.uMinQ + sel.uMaxQ) * 0.5);
      // Check immediately in front (+sign) or behind (-sign) the wall for a thin floor slab at vMinQ with air at vMinQ + 1
      const probeOffsets = [sel.planeQ, sel.planeQ - 1, sel.planeQ + 1, sel.planeQ - 2, sel.planeQ + 2, sel.planeQ - 3, sel.planeQ + 3];
      for (const aProbe of probeOffsets) {
        const cLow = [0, 0, 0];
        cLow[axis] = aProbe; cLow[uAxis] = midU; cLow[vAxis] = sel.vMinQ;
        const cAbove = [0, 0, 0];
        cAbove[axis] = aProbe; cAbove[uAxis] = midU; cAbove[vAxis] = sel.vMinQ + 1;
        const matLow = this.cells.get(cellKey(cLow[0], cLow[1], cLow[2]));
        const matAbove = this.cells.get(cellKey(cAbove[0], cAbove[1], cAbove[2]));
        if (matLow && !matAbove) {
          // Found an exposed floor surface at y = sel.vMinQ -> top of floor is at (sel.vMinQ + 1) * QUANTUM_M!
          actualBottomQ = sel.vMinQ + 1;
          floorThresholdMat = matLow;
          break;
        }
      }
    }

    // 2. Probe TRUE wall thickness strictly using above-floor wall rows [probeVMin..probeVMax)
    //    so horizontal floor slabs at y = 0 NEVER trick the wall-depth probe into marching into the room!
    const probeVMin = Math.min(sel.vMaxQ - 1, Math.max(actualBottomQ, sel.vMinQ + 1));
    const probeVMax = Math.max(probeVMin + 1, sel.vMaxQ);
    let firstSolidLayer = -1;
    let lastSolidLayer = -1;
    const coord = [0, 0, 0];

    // Cap wall thickness probe to 4 quanta (1.0m) so door/window carving NEVER tunnels across an entire room!
    const safeMaxDepth = Math.min(maxDepthQ, 4);
    for (let layer = 0; layer < safeMaxDepth; layer++) {
      const a = sel.sign > 0 ? sel.planeQ - 1 - layer : sel.planeQ + layer;
      coord[axis] = a;
      let hasWallCell = false;
      for (let u = sel.uMinQ; u < sel.uMaxQ && !hasWallCell; u++) {
        coord[uAxis] = u;
        for (let v = probeVMin; v < probeVMax; v++) {
          coord[vAxis] = v;
          if (this.cells.has(cellKey(coord[0], coord[1], coord[2]))) {
            hasWallCell = true;
            break;
          }
        }
      }
      if (hasWallCell) {
        if (firstSolidLayer < 0) firstSolidLayer = layer;
        lastSolidLayer = layer;
      } else if (firstSolidLayer >= 0) {
        // Exited the far side of the wall — stop cleanly!
        break;
      }
    }

    // 3. Carve ONLY the detected solid wall layers [firstSolidLayer..lastSolidLayer] across [actualBottomQ..vMaxQ)
    let carvedCells = 0;
    if (firstSolidLayer >= 0 && lastSolidLayer >= firstSolidLayer) {
      for (let layer = firstSolidLayer; layer <= lastSolidLayer; layer++) {
        const a = sel.sign > 0 ? sel.planeQ - 1 - layer : sel.planeQ + layer;
        coord[axis] = a;
        for (let u = sel.uMinQ; u < sel.uMaxQ; u++) {
          coord[uAxis] = u;
          for (let v = actualBottomQ; v < sel.vMaxQ; v++) {
            coord[vAxis] = v;
            if (this.cells.delete(cellKey(coord[0], coord[1], coord[2]))) {
              carvedCells++;
            }
          }
          // Paint doorway threshold strip cleanly with the room's floor material so there's ZERO ugly concrete seam!
          if (floorThresholdMat && actualBottomQ > sel.vMinQ) {
            coord[vAxis] = sel.vMinQ;
            this.cells.set(cellKey(coord[0], coord[1], coord[2]), floorThresholdMat);
          }
        }
      }
    }

    const depthLayers = Math.max(1, lastSolidLayer >= 0 ? lastSolidLayer - firstSolidLayer + 1 : 2);
    const centerLayer = firstSolidLayer >= 0 ? (firstSolidLayer + lastSolidLayer) * 0.5 + 0.5 : 1.0;
    const aCenter = (sel.planeQ - sel.sign * centerLayer) * QUANTUM_M;
    const uCenter = ((sel.uMinQ + sel.uMaxQ) * 0.5) * QUANTUM_M;
    const bottomY = actualBottomQ * QUANTUM_M;
    const widthM = Math.max(0.4, (sel.uMaxQ - sel.uMinQ) * QUANTUM_M);
    const heightM = Math.max(0.4, (sel.vMaxQ - actualBottomQ) * QUANTUM_M);
    const wallDepthM = depthLayers * QUANTUM_M;

    const cPos = [0, 0, 0];
    cPos[axis] = aCenter;
    cPos[uAxis] = uCenter;
    cPos[vAxis] = bottomY + heightM * 0.5;

    // Orient asset (local width along X, thickness along Z) strictly flush inside the carved wall plane!
    let rotationY = 0;
    if (axis === 2) {
      rotationY = sel.sign > 0 ? 0 : Math.PI;
    } else {
      rotationY = sel.sign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
    }

    if (carvedCells > 0) {
      this.rebuildMeshes();
      this.emitState();
    }

    return {
      center: new Vector3(cPos[0], cPos[1], cPos[2]),
      bottomY,
      widthM,
      heightM,
      wallDepthM,
      rotationY,
      axis,
      sign: sel.sign,
    };
  }

  public onCleared?: () => void;

  public clearAll(): void {
    const hadAny = this.cells.size > 0 || this.insertedNodes.length > 0;
    for (const node of this.insertedNodes) {
      for (const m of node.getChildMeshes()) m.dispose();
      node.dispose();
    }
    this.insertedNodes = [];
    this.onCleared?.();
    if (!hadAny) return;
    this.pushUndoSnapshot();
    this.cells.clear();
    this.rebuildMeshes();
    this.emitState();
  }

  // ==================== GREEDY-MERGED EXPOSED-FACE ARCHITECTURAL MESHER ====================

  private isGlassMat(matId: string): boolean {
    return matId.includes('glass');
  }

  public rebuildMeshes(): void {
    for (const m of this.meshes) {
      m.dispose();
    }
    this.meshes = [];

    if (this.cells.size === 0) {
      this.onGeometryRebuilt?.([]);
      return;
    }

    // Group exposed faces by (materialId, axis, sign, slicePlane) for ultra-fast 2D greedy rectangle merging!
    const facesByMat = new Map<string, Map<string, Set<string>>>();

    const dirs: Array<{ axis: CubeGridFaceAxis; sign: 1 | -1; dx: number; dy: number; dz: number }> = [
      { axis: 0, sign: 1, dx: 1, dy: 0, dz: 0 },
      { axis: 0, sign: -1, dx: -1, dy: 0, dz: 0 },
      { axis: 1, sign: 1, dx: 0, dy: 1, dz: 0 },
      { axis: 1, sign: -1, dx: 0, dy: -1, dz: 0 },
      { axis: 2, sign: 1, dx: 0, dy: 0, dz: 1 },
      { axis: 2, sign: -1, dx: 0, dy: 0, dz: -1 },
    ];

    for (const [k, matId] of this.cells.entries()) {
      const [ix, iy, iz] = parseCellKey(k);
      const isGlass = this.isGlassMat(matId);
      const c = [ix, iy, iz];

      for (const d of dirs) {
        const nbMat = this.cells.get(cellKey(ix + d.dx, iy + d.dy, iz + d.dz));
        // Hide internal shared faces between two solid cells, or between two adjacent glass cells
        if (nbMat) {
          if (isGlass && this.isGlassMat(nbMat)) continue;
          if (!isGlass && !this.isGlassMat(nbMat)) continue;
        }

        const plane = d.sign > 0 ? c[d.axis] + 1 : c[d.axis];
        const [uAxis, vAxis] = getTangentAxes(d.axis);
        const sliceKey = `${d.axis}:${d.sign}:${plane}`;

        let bySlice = facesByMat.get(matId);
        if (!bySlice) {
          bySlice = new Map();
          facesByMat.set(matId, bySlice);
        }
        let uvSet = bySlice.get(sliceKey);
        if (!uvSet) {
          uvSet = new Set();
          bySlice.set(sliceKey, uvSet);
        }
        uvSet.add(`${c[uAxis]},${c[vAxis]}`);
      }
    }

    // Build one clean, greedy-merged Mesh per material with exact outward normals + 1:1 world-scale UVs!
    for (const [matId, bySlice] of facesByMat.entries()) {
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      for (const [sliceKey, uvSet] of bySlice.entries()) {
        const [axStr, signStr, planeStr] = sliceKey.split(':');
        const axis = parseInt(axStr, 10) as CubeGridFaceAxis;
        const sign = parseInt(signStr, 10) as 1 | -1;
        const plane = parseInt(planeStr, 10);
        const [uAxis, vAxis] = getTangentAxes(axis);

        // Sort (u, v) cells lexicographically for greedy 2D rectangle expansion
        const coords: Array<[number, number]> = [];
        for (const uvStr of uvSet) {
          const [us, vs] = uvStr.split(',');
          coords.push([parseInt(us, 10), parseInt(vs, 10)]);
        }
        coords.sort((a, b) => (a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0]));

        const visited = new Set<string>();
        for (const [u0, v0] of coords) {
          const startKey = `${u0},${v0}`;
          if (visited.has(startKey)) continue;

          // Expand width along +U
          let w = 1;
          while (uvSet.has(`${u0 + w},${v0}`) && !visited.has(`${u0 + w},${v0}`)) {
            w++;
          }
          // Expand height along +V while entire row [u0..u0+w) is present
          let h = 1;
          outer: while (true) {
            for (let du = 0; du < w; du++) {
              const rk = `${u0 + du},${v0 + h}`;
              if (!uvSet.has(rk) || visited.has(rk)) break outer;
            }
            h++;
          }

          for (let dv = 0; dv < h; dv++) {
            for (let du = 0; du < w; du++) {
              visited.add(`${u0 + du},${v0 + dv}`);
            }
          }

          // Emit 1 merged quad for [u0..u0+w] x [v0..v0+h] on plane
          const p0 = [0, 0, 0];
          const p1 = [0, 0, 0];
          const p2 = [0, 0, 0];
          const p3 = [0, 0, 0];

          const aVal = plane * QUANTUM_M;
          const uMin = u0 * QUANTUM_M;
          const uMax = (u0 + w) * QUANTUM_M;
          const vMin = v0 * QUANTUM_M;
          const vMax = (v0 + h) * QUANTUM_M;

          p0[axis] = aVal; p0[uAxis] = uMin; p0[vAxis] = vMin;
          p1[axis] = aVal; p1[uAxis] = uMax; p1[vAxis] = vMin;
          p2[axis] = aVal; p2[uAxis] = uMax; p2[vAxis] = vMax;
          p3[axis] = aVal; p3[uAxis] = uMin; p3[vAxis] = vMax;

          const n = [0, 0, 0];
          n[axis] = sign;

          // Verify Babylon.js left-handed front-face winding (clockwise viewed from outside => cross(e2, e1) aligns with +n!)
          const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
          const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
          const cx = e2y * e1z - e2z * e1y;
          const cy = e2z * e1x - e2x * e1z;
          const cz = e2x * e1y - e2y * e1x;
          const dotN = cx * n[0] + cy * n[1] + cz * n[2];

          const baseIdx = positions.length / 3;
          positions.push(
            p0[0], p0[1], p0[2],
            p1[0], p1[1], p1[2],
            p2[0], p2[1], p2[2],
            p3[0], p3[1], p3[2]
          );
          for (let vi = 0; vi < 4; vi++) {
            normals.push(n[0], n[1], n[2]);
          }
          // 1:1 world-scale architectural UVs (0.45 repeats per meter -> crisp stone/wood/concrete scale!)
          const uvScale = 0.45;
          uvs.push(
            uMin * uvScale, vMin * uvScale,
            uMax * uvScale, vMin * uvScale,
            uMax * uvScale, vMax * uvScale,
            uMin * uvScale, vMax * uvScale
          );

          if (dotN >= 0) {
            indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
          } else {
            indices.push(baseIdx, baseIdx + 2, baseIdx + 1, baseIdx, baseIdx + 3, baseIdx + 2);
          }
        }
      }

      if (positions.length === 0) continue;

      const mesh = new Mesh(`CubeGrid_${matId}`, this.scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);

      mesh.parent = this.root;
      mesh.material = this.matMgr.getMaterial(matId);
      mesh.isPickable = true;
      mesh.checkCollisions = true;

      const isGlass = this.isGlassMat(matId);
      mesh.receiveShadows = !isGlass;
      if (!isGlass) {
        this.shadowGen.addShadowCaster(mesh, false);
      }

      const spec = this.matMgr.materials.find((m) => m.id === matId);
      mesh.metadata = {
        archType: isGlass ? 'windowGlass' : 'wall',
        storey: 0,
        isCubeGrid: true,
        cubeGridMatId: matId,
        label: `CubeGrid — ${spec?.name || matId}`,
        bakeable: !isGlass,
      };
      this.meshes.push(mesh);
    }

    this.onGeometryRebuilt?.(this.meshes);
  }

  // ==================== VISUAL UE5 SELECTION MARQUEE + LOCAL PLANE GRID ====================

  private clearOverlayVisuals(): void {
    if (this.marqueeMesh) {
      this.marqueeMesh.dispose();
      this.marqueeMesh = null;
    }
    if (this.borderLines) {
      this.borderLines.dispose();
      this.borderLines = null;
    }
    if (this.planeGridLines) {
      this.planeGridLines.dispose();
      this.planeGridLines = null;
    }
  }

  private refreshOverlayVisuals(): void {
    if (!this.active || !this.selection) {
      this.clearOverlayVisuals();
      return;
    }
    this.renderMarqueeAndPlane(this.selection, false);
  }

  private renderMarqueeAndPlane(sel: CubeGridSelection, isHoverOnly: boolean): void {
    this.clearOverlayVisuals();

    const [uAxis, vAxis] = getTangentAxes(sel.axis);
    const aPos = sel.planeQ * QUANTUM_M + sel.sign * 0.01;
    const uMin = sel.uMinQ * QUANTUM_M;
    const uMax = sel.uMaxQ * QUANTUM_M;
    const vMin = sel.vMinQ * QUANTUM_M;
    const vMax = sel.vMaxQ * QUANTUM_M;
    const uW = Math.max(0.05, uMax - uMin);
    const vD = Math.max(0.05, vMax - vMin);
    const uC = (uMin + uMax) * 0.5;
    const vC = (vMin + vMax) * 0.5;

    // 1. Translucent glowing selection plate flush with active face
    const plate = MeshBuilder.CreatePlane('cubeGridOverlay_Plate', { width: uW, height: vD }, this.scene);
    plate.isPickable = false;
    plate.parent = this.overlayRoot;
    this.marqueeMat.alpha = isHoverOnly ? 0.18 : 0.34;
    this.marqueeMat.emissiveColor = isHoverOnly
      ? new Color3(0.32, 0.85, 1.0)
      : new Color3(0.10, 0.78, 1.0);
    plate.material = this.marqueeMat;

    const pos = [0, 0, 0];
    pos[sel.axis] = aPos;
    pos[uAxis] = uC;
    pos[vAxis] = vC;
    plate.position.set(pos[0], pos[1], pos[2]);

    if (sel.axis === 1) {
      plate.rotation.x = Math.PI * 0.5;
    } else if (sel.axis === 0) {
      plate.rotation.y = Math.PI * 0.5;
    }
    this.marqueeMesh = plate;

    // 2. Crisp glowing rectangle border + normal indicator arrow
    const makePt = (u: number, v: number, offsetN = 0.014) => {
      const p = [0, 0, 0];
      p[sel.axis] = sel.planeQ * QUANTUM_M + sel.sign * offsetN;
      p[uAxis] = u;
      p[vAxis] = v;
      return new Vector3(p[0], p[1], p[2]);
    };

    const borderPts = [
      makePt(uMin, vMin),
      makePt(uMax, vMin),
      makePt(uMax, vMax),
      makePt(uMin, vMax),
      makePt(uMin, vMin),
    ];
    this.borderLines = MeshBuilder.CreateLines('cubeGridOverlay_Border', { points: borderPts }, this.scene);
    this.borderLines.color = isHoverOnly ? new Color3(0.55, 0.92, 1.0) : new Color3(0.98, 0.82, 0.28);
    this.borderLines.isPickable = false;
    this.borderLines.parent = this.overlayRoot;

    // 3. Local UE5 Metric Reference Grid Lines on the active face plane!
    const step = this.gridSizeM;
    const radiusCells = 6;
    const gridLines: Vector3[][] = [];
    const cu0 = Math.floor(uC / step) * step;
    const cv0 = Math.floor(vC / step) * step;
    const span = radiusCells * step;

    for (let i = -radiusCells; i <= radiusCells; i++) {
      const gu = cu0 + i * step;
      gridLines.push([makePt(gu, cv0 - span, 0.008), makePt(gu, cv0 + span, 0.008)]);
      const gv = cv0 + i * step;
      gridLines.push([makePt(cu0 - span, gv, 0.008), makePt(cu0 + span, gv, 0.008)]);
    }
    // Small Pull-Direction Normal Arrow right at selection center
    if (!isHoverOnly) {
      gridLines.push([makePt(uC, vC, 0.015), makePt(uC, vC, 0.015 + Math.min(0.9, step * 0.95))]);
    }
    this.planeGridLines = MeshBuilder.CreateLineSystem(
      'cubeGridOverlay_Grid',
      { lines: gridLines },
      this.scene
    );
    this.planeGridLines.color = new Color3(0.22, 0.72, 0.96);
    this.planeGridLines.alpha = 0.42;
    this.planeGridLines.isPickable = false;
    this.planeGridLines.parent = this.overlayRoot;
  }

  // ==================== STATE & SERIALIZATION ====================

  public getState(): CubeGridHudState {
    let selectionLabel = 'Click or Drag on any floor/wall face to select cells';
    if (this.selection) {
      const sel = this.selection;
      const wM = (sel.uMaxQ - sel.uMinQ) * QUANTUM_M;
      const dM = (sel.vMaxQ - sel.vMinQ) * QUANTUM_M;
      const axisName =
        sel.axis === 1
          ? sel.sign > 0
            ? 'Top (+Y)'
            : 'Bottom (-Y)'
          : sel.axis === 0
          ? sel.sign > 0
            ? 'East (+X)'
            : 'West (-X)'
          : sel.sign > 0
          ? 'North (+Z)'
          : 'South (-Z)';
      selectionLabel = `${wM.toFixed(2)}m × ${dM.toFixed(2)}m • ${axisName} • [E] Pull • [Q] Push/Carve`;
    }
    return {
      active: this.active,
      gridSizeM: this.gridSizeM,
      pushPullDepthM: this.pushPullDepthM,
      materialId: this.activeMaterialId,
      totalBlocks: this.cells.size,
      meshCount: this.meshes.length,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      selectionLabel,
    };
  }

  private emitState(): void {
    this.onStateChanged?.(this.getState());
  }

  public serialize(): Array<[string, string]> {
    return Array.from(this.cells.entries());
  }

  public deserialize(entries: Array<[string, string]> | undefined): void {
    this.cells.clear();
    this.undoStack = [];
    this.redoStack = [];
    if (Array.isArray(entries)) {
      for (const [k, m] of entries) {
        if (typeof k === 'string' && typeof m === 'string') {
          this.cells.set(k, m);
        }
      }
    }
    this.rebuildMeshes();
    this.emitState();
  }
}
