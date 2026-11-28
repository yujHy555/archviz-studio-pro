import {
  Scene,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Color3,
  TransformNode,
  Vector3,
  AbstractMesh,
  PickingInfo,
} from '@babylonjs/core';
import { AssetMaterialManager, PlacedFurnitureItem } from '../library/AssetMaterialManager';

export interface ActivePlacementState {
  kind: 'model' | 'ies';
  id: string;
  name: string;
  rotationY: number;
  lastHitPoint: Vector3 | null;
  lastSurfaceLabel: string;
}

/**
 * Triple-AAA Interactive 3D Surface Placement System (Lumion / D5 Render / Unreal style):
 * - Real-time glowing 3D Surface Reticle + Alignment Crosshair during BOTH Drag-and-Drop AND Click-to-Place
 * - Live translucent 3D Model Ghost Preview that snaps flush onto ANY surface (floors, desks, tables, islands, patio, lawn!)
 * - [R] or Right-Click rotates preview 45°, Left-Click places flush, Shift+Click multi-stamps, [Esc] cancels!
 */
export class InteractiveSurfacePlacer {
  private scene: Scene;
  private matMgr: AssetMaterialManager;

  private reticleRoot: TransformNode;
  private reticleMeshes: AbstractMesh[] = [];
  private ghostItem: PlacedFurnitureItem | null = null;
  private ghostMat: PBRMaterial;

  public active: ActivePlacementState | null = null;
  public dragPreviewActive = false;

  constructor(scene: Scene, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.matMgr = matMgr;

    this.reticleRoot = new TransformNode('ArchvizPlacementReticle', scene);
    const ringMat = new PBRMaterial('archvizReticleMat', scene);
    ringMat.albedoColor = Color3.FromHexString('#38bdf8');
    ringMat.emissiveColor = Color3.FromHexString('#38bdf8');
    ringMat.emissiveIntensity = 1.6;
    ringMat.roughness = 0.2;
    ringMat.metallic = 0.0;
    ringMat.alpha = 0.88;

    const outerRing = MeshBuilder.CreateTorus(
      'placementReticleOuter',
      { diameter: 0.92, thickness: 0.04, tessellation: 36 },
      scene
    );
    outerRing.position.y = 0.025;
    outerRing.material = ringMat;
    outerRing.isPickable = false;
    outerRing.parent = this.reticleRoot;

    const innerDot = MeshBuilder.CreateDisc('placementReticleDot', { radius: 0.11, tessellation: 20 }, scene);
    innerDot.rotation.x = Math.PI * 0.5;
    innerDot.position.y = 0.028;
    innerDot.material = ringMat;
    innerDot.isPickable = false;
    innerDot.parent = this.reticleRoot;

    const arrowTip = MeshBuilder.CreateCylinder(
      'placementReticleDir',
      { diameterTop: 0, diameterBottom: 0.18, height: 0.24, tessellation: 4 },
      scene
    );
    arrowTip.rotation.x = Math.PI * 0.5;
    arrowTip.position.set(0, 0.035, 0.58);
    arrowTip.material = ringMat;
    arrowTip.isPickable = false;
    arrowTip.parent = this.reticleRoot;

    this.reticleMeshes = [outerRing, innerDot, arrowTip];
    this.reticleRoot.setEnabled(false);

    this.ghostMat = new PBRMaterial('archvizGhostPreviewMat', scene);
    this.ghostMat.albedoColor = Color3.FromHexString('#38bdf8');
    this.ghostMat.emissiveColor = Color3.FromHexString('#0ea5e9');
    this.ghostMat.emissiveIntensity = 0.45;
    this.ghostMat.alpha = 0.52;
    this.ghostMat.roughness = 0.35;
    this.ghostMat.metallic = 0.0;
    this.ghostMat.backFaceCulling = false;
  }

  public isPlacing(): boolean {
    return this.active !== null;
  }

  /** Starts interactive 3D ghost placement mode where the model follows the cursor across every 3D surface. */
  public async startPlacement(
    kind: 'model' | 'ies',
    id: string,
    name: string,
    storeyHeightM: number,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
  ): Promise<void> {
    this.cancel();
    this.active = {
      kind,
      id,
      name,
      rotationY: 0,
      lastHitPoint: null,
      lastSurfaceLabel: 'Surface',
    };
    this.reticleRoot.setEnabled(true);

    if (kind === 'model') {
      // Spawn instant cached ghost preview (removed from placedModels so it's purely a visual ghost!)
      const preview = await this.matMgr.spawnLibraryModel(
        id,
        new Vector3(0, -100, 0),
        0,
        1.0,
        0,
        storeyHeightM,
        onProgress
      );
      if (preview) {
        this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== preview);
        for (const m of preview.meshes) {
          m.isPickable = false;
          m.receiveShadows = false;
          m.material = this.ghostMat;
        }
        this.ghostItem = preview;
      }
    }
  }

  public rotateStep(rad = Math.PI * 0.25): void {
    if (!this.active) return;
    this.active.rotationY = (this.active.rotationY + rad) % (Math.PI * 2);
    this.reticleRoot.rotation.y = this.active.rotationY;
    if (this.ghostItem) {
      this.ghostItem.root.rotation.y = this.active.rotationY;
    }
  }

  /** Raycasts cleanly against all 3D surfaces (ignoring skybox, gizmos, reticle & ghost itself). */
  public pickSurface(canvasX: number, canvasY: number): PickingInfo | null {
    const ghostUid = this.ghostItem?.uid;
    return this.scene.pick(canvasX, canvasY, (mesh: AbstractMesh) => {
      if (!mesh.isVisible || !mesh.isEnabled() || !mesh.isPickable) return false;
      const lname = mesh.name.toLowerCase();
      if (
        lname.includes('skybox') ||
        lname.includes('gizmo') ||
        lname.includes('measureline') ||
        lname.includes('placementreticle')
      ) {
        return false;
      }
      if (ghostUid && mesh.metadata?.furnitureUid === ghostUid) return false;
      if (this.reticleMeshes.includes(mesh)) return false;
      return true;
    });
  }

  /** Updates reticle + ghost preview position on any picked 3D surface (floors, desks, tables, patio, lawn). */
  public updateAtPointer(
    canvasX: number,
    canvasY: number,
    snapEnabled: boolean,
    snapGridM: number,
    freeBypass = false
  ): { point: Vector3; surfaceLabel: string } | null {
    const pick = this.pickSurface(canvasX, canvasY);
    if (!pick || !pick.hit || !pick.pickedPoint || !pick.pickedMesh) {
      this.reticleRoot.setEnabled(false);
      if (this.ghostItem) this.ghostItem.root.setEnabled(false);
      return null;
    }

    const pt = pick.pickedPoint.clone();
    if (snapEnabled && !freeBypass) {
      pt.x = Math.round(pt.x / snapGridM) * snapGridM;
      pt.z = Math.round(pt.z / snapGridM) * snapGridM;
    }

    const surfaceLabel = (pick.pickedMesh.metadata?.label as string) || pick.pickedMesh.name || '3D Surface';

    this.reticleRoot.setEnabled(true);
    this.reticleRoot.position.copyFrom(pt);
    if (this.active) {
      this.reticleRoot.rotation.y = this.active.rotationY;
      this.active.lastHitPoint = pt.clone();
      this.active.lastSurfaceLabel = surfaceLabel;
    }

    if (this.ghostItem) {
      this.ghostItem.root.setEnabled(true);
      this.ghostItem.root.rotation.y = this.active?.rotationY ?? 0;
      this.ghostItem.root.position.set(0, 0, 0);
      const b = AssetMaterialManager.computeAccurateBounds(this.ghostItem.root);
      const minY = Number.isFinite(b.min.y) ? b.min.y : 0;
      const cx =
        Number.isFinite(b.min.x) && Number.isFinite(b.max.x) ? (b.min.x + b.max.x) * 0.5 : 0;
      const cz =
        Number.isFinite(b.min.z) && Number.isFinite(b.max.z) ? (b.min.z + b.max.z) * 0.5 : 0;
      this.ghostItem.root.position.set(pt.x - cx, pt.y - minY + 0.002, pt.z - cz);
      AssetMaterialManager.computeAccurateBounds(this.ghostItem.root);
    }

    return { point: pt, surfaceLabel };
  }

  public showDragReticleAt(
    canvasX: number,
    canvasY: number,
    snapEnabled: boolean,
    snapGridM: number
  ): { point: Vector3; surfaceLabel: string } | null {
    this.dragPreviewActive = true;
    return this.updateAtPointer(canvasX, canvasY, snapEnabled, snapGridM, false);
  }

  public hideDragReticle(): void {
    this.dragPreviewActive = false;
    if (!this.active) {
      this.reticleRoot.setEnabled(false);
    }
  }

  public cancel(): void {
    this.active = null;
    this.dragPreviewActive = false;
    this.reticleRoot.setEnabled(false);
    if (this.ghostItem) {
      for (const m of this.ghostItem.meshes) m.dispose();
      this.ghostItem.root.dispose();
      this.ghostItem = null;
    }
  }
}
