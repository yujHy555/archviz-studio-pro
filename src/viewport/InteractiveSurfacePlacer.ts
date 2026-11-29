import {
  Scene,
  StandardMaterial,
  Color3,
  Vector3,
  AbstractMesh,
  PickingInfo,
  MeshBuilder,
  LinesMesh,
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
 * High-Precision Interactive 3D Surface Placement System:
 * - Works seamlessly for BOTH Click-to-Place AND Drag-and-Drop from the App Model Library!
 * - Luminous holographic 3D ghost preview + razor-thin floor-contact footprint box (no cluttering icons)
 * - Snaps flush onto ANY 3D surface (floors, desks, tables, kitchen islands, patio, lawn)
 * - [R] or Right-Click rotates preview 45°, Left-Click places flush, Shift+Click multi-stamps, [Esc] cancels!
 */
export class InteractiveSurfacePlacer {
  private scene: Scene;
  private matMgr: AssetMaterialManager;

  private ghostItem: PlacedFurnitureItem | null = null;
  private ghostMat: StandardMaterial;
  private footprintLines: LinesMesh | null = null;
  private previewToken = 0;

  public active: ActivePlacementState | null = null;
  public dragPreviewActive = false;

  constructor(scene: Scene, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.matMgr = matMgr;

    // Unlit luminous holographic cyan preview material — clearly visible in Rendered, Material, Clay & Wireframe!
    this.ghostMat = new StandardMaterial('archvizGhostPreviewMat', scene);
    this.ghostMat.diffuseColor = Color3.FromHexString('#7dd3fc');
    this.ghostMat.emissiveColor = Color3.FromHexString('#38bdf8');
    this.ghostMat.disableLighting = true;
    this.ghostMat.alpha = 0.62;
    this.ghostMat.backFaceCulling = false;
    this.ghostMat.needDepthPrePass = true;
  }

  public isPlacing(): boolean {
    return this.active !== null;
  }

  private disposeGhost(): void {
    if (this.footprintLines) {
      this.footprintLines.dispose();
      this.footprintLines = null;
    }
    if (this.ghostItem) {
      for (const m of this.ghostItem.meshes) {
        for (const l of this.scene.lights) {
          const sg = l.getShadowGenerator();
          if (sg && 'removeShadowCaster' in sg) {
            (sg as { removeShadowCaster: (mesh: AbstractMesh) => void }).removeShadowCaster(m);
          }
        }
        m.dispose();
      }
      this.ghostItem.root.dispose();
      this.ghostItem = null;
    }
  }

  private async buildGhostMesh(
    id: string,
    storeyHeightM: number,
    token: number,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
  ): Promise<boolean> {
    const preview = await this.matMgr.spawnLibraryModel(
      id,
      new Vector3(0, 0, 0),
      0,
      1.0,
      0,
      storeyHeightM,
      onProgress
    );

    // If cancelled or superseded while loading, immediately dispose stale ghost
    if (token !== this.previewToken) {
      if (preview) {
        this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== preview);
        for (const m of preview.meshes) m.dispose();
        preview.root.dispose();
      }
      return false;
    }

    if (!preview) return false;

    this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== preview);
    for (const m of preview.meshes) {
      m.isPickable = false;
      m.receiveShadows = false;
      m.alwaysSelectAsActiveMesh = true; // Never frustum-cull ghost after repositioning!
      m.isVisible = true;
      m.setEnabled(true);
      m.material = this.ghostMat;
      // Remove ghost from shadow casters so hovering preview never casts solid black shadows
      for (const l of this.scene.lights) {
        const sg = l.getShadowGenerator();
        if (sg && 'removeShadowCaster' in sg) {
          (sg as { removeShadowCaster: (mesh: AbstractMesh) => void }).removeShadowCaster(m);
        }
      }
    }
    preview.root.setEnabled(false); // Will enable as soon as cursor hits any 3D surface
    this.ghostItem = preview;
    return true;
  }

  private updateFootprintBox(minX: number, maxX: number, minZ: number, maxZ: number, y: number): void {
    if (this.footprintLines) {
      this.footprintLines.dispose();
      this.footprintLines = null;
    }
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
      return;
    }
    const pad = 0.03;
    const x1 = minX - pad;
    const x2 = maxX + pad;
    const z1 = minZ - pad;
    const z2 = maxZ + pad;
    const fy = y + 0.015;
    const lines = MeshBuilder.CreateLines(
      'placementFootprintLines',
      {
        points: [
          new Vector3(x1, fy, z1),
          new Vector3(x2, fy, z1),
          new Vector3(x2, fy, z2),
          new Vector3(x1, fy, z2),
          new Vector3(x1, fy, z1),
        ],
      },
      this.scene
    );
    lines.color = Color3.FromHexString('#38bdf8');
    lines.isPickable = false;
    lines.alwaysSelectAsActiveMesh = true;
    this.footprintLines = lines;
  }

  /** Starts interactive click-to-place 3D ghost mode where the model follows the cursor across every 3D surface. */
  public async startPlacement(
    kind: 'model' | 'ies',
    id: string,
    name: string,
    storeyHeightM: number,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
  ): Promise<void> {
    this.cancel();
    const token = ++this.previewToken;
    this.active = {
      kind,
      id,
      name,
      rotationY: 0,
      lastHitPoint: null,
      lastSurfaceLabel: 'Surface',
    };

    if (kind === 'model') {
      await this.buildGhostMesh(id, storeyHeightM, token, onProgress);
    }
  }

  /** Starts a live 3D ghost preview while the user drags a model card from the Library into the 3D Viewport! */
  public async startDragPreview(id: string, name: string, storeyHeightM: number): Promise<void> {
    this.disposeGhost();
    this.active = null;
    this.dragPreviewActive = true;
    const token = ++this.previewToken;
    void name;
    await this.buildGhostMesh(id, storeyHeightM, token);
  }

  public rotateStep(rad = Math.PI * 0.25): void {
    if (!this.active) return;
    this.active.rotationY = (this.active.rotationY + rad) % (Math.PI * 2);
    if (this.ghostItem && this.active.lastHitPoint) {
      this.positionGhostAt(this.active.lastHitPoint, this.active.rotationY);
    } else if (this.ghostItem) {
      this.ghostItem.root.rotation.y = this.active.rotationY;
    }
  }

  private positionGhostAt(pt: Vector3, rotationY: number): void {
    if (!this.ghostItem) return;
    this.ghostItem.root.setEnabled(true);
    for (const m of this.ghostItem.meshes) {
      m.setEnabled(true);
      m.isVisible = true;
    }
    this.ghostItem.root.rotation.y = rotationY;
    this.ghostItem.root.position.set(0, 0, 0);
    const b = AssetMaterialManager.computeAccurateBounds(this.ghostItem.root);
    const minY = Number.isFinite(b.min.y) ? b.min.y : 0;
    const cx = Number.isFinite(b.min.x) && Number.isFinite(b.max.x) ? (b.min.x + b.max.x) * 0.5 : 0;
    const cz = Number.isFinite(b.min.z) && Number.isFinite(b.max.z) ? (b.min.z + b.max.z) * 0.5 : 0;
    this.ghostItem.root.position.set(pt.x - cx, pt.y - minY + 0.004, pt.z - cz);
    const worldB = AssetMaterialManager.computeAccurateBounds(this.ghostItem.root);
    this.updateFootprintBox(worldB.min.x, worldB.max.x, worldB.min.z, worldB.max.z, pt.y);
  }

  /** Raycasts cleanly against all 3D surfaces (ignoring skybox, clouds, gizmos, footprint lines & ghost itself). */
  public pickSurface(canvasX: number, canvasY: number): PickingInfo | null {
    const ghostUid = this.ghostItem?.uid;
    return this.scene.pick(canvasX, canvasY, (mesh: AbstractMesh) => {
      if (!mesh.isVisible || !mesh.isEnabled() || !mesh.isPickable) return false;
      const lname = mesh.name.toLowerCase();
      if (
        lname.includes('skybox') ||
        lname.includes('cloud') ||
        lname.includes('gizmo') ||
        lname.includes('measureline') ||
        lname.includes('placementfootprint')
      ) {
        return false;
      }
      if (ghostUid && mesh.metadata?.furnitureUid === ghostUid) return false;
      return true;
    });
  }

  /** Updates ghost preview position cleanly on any picked 3D surface (floors, desks, tables, patio, lawn). */
  public updateAtPointer(
    canvasX: number,
    canvasY: number,
    snapEnabled: boolean,
    snapGridM: number,
    freeBypass = false
  ): { point: Vector3; surfaceLabel: string } | null {
    const pick = this.pickSurface(canvasX, canvasY);
    if (!pick || !pick.hit || !pick.pickedPoint || !pick.pickedMesh) {
      if (this.ghostItem) this.ghostItem.root.setEnabled(false);
      if (this.footprintLines) this.footprintLines.isVisible = false;
      return null;
    }

    const pt = pick.pickedPoint.clone();
    if (snapEnabled && !freeBypass) {
      pt.x = Math.round(pt.x / snapGridM) * snapGridM;
      pt.z = Math.round(pt.z / snapGridM) * snapGridM;
    }

    const surfaceLabel = (pick.pickedMesh.metadata?.label as string) || pick.pickedMesh.name || '3D Surface';

    if (this.active) {
      this.active.lastHitPoint = pt.clone();
      this.active.lastSurfaceLabel = surfaceLabel;
    }

    if (this.ghostItem) {
      this.positionGhostAt(pt, this.active?.rotationY ?? 0);
    } else if (this.active?.kind === 'ies' || this.dragPreviewActive) {
      // Subtle floor alignment box while IES fixture or loading drag preview tracks surface
      this.updateFootprintBox(pt.x - 0.28, pt.x + 0.28, pt.z - 0.28, pt.z + 0.28, pt.y);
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

  /** Hides (or disposes when ending drag) the temporary drag-and-drop preview cleanly. */
  public hideDragReticle(disposeDragGhost = false): void {
    this.dragPreviewActive = false;
    if (!this.active) {
      if (disposeDragGhost) {
        this.previewToken++;
        this.disposeGhost();
      } else {
        if (this.ghostItem) this.ghostItem.root.setEnabled(false);
        if (this.footprintLines) this.footprintLines.isVisible = false;
      }
    }
  }

  public cancel(): void {
    this.previewToken++;
    this.active = null;
    this.dragPreviewActive = false;
    this.disposeGhost();
  }
}
