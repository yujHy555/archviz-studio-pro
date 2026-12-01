import { Scene, Vector3, Mesh, MeshBuilder, StandardMaterial, Color3 } from '@babylonjs/core';
import { AssetMaterialManager, PlacedFurnitureItem } from '../library/AssetMaterialManager';

export interface ScatterBrushConfig {
  modelId: string;
  count: number;
  radiusM: number;
  minScale: number;
  maxScale: number;
  minSpacingM: number;
  randomRotation: boolean;
  alignToSlope: boolean;
}

/**
 * Intelligent Object / Tree / Plant Scattering System:
 * - Poisson-disc minimum spacing prevents overlapping trunks or rocks
 * - Variable random scale, 360° random rotation, exact sloped terrain height & optional slope-normal alignment!
 */
export class ScatterBrushSystem {
  private scene: Scene;
  private matMgr: AssetMaterialManager;
  public active = false;
  public config: ScatterBrushConfig = {
    modelId: 'jacaranda_tree',
    count: 8,
    radiusM: 14,
    minScale: 0.72,
    maxScale: 1.32,
    minSpacingM: 2.8,
    randomRotation: true,
    alignToSlope: false,
  };

  private ring: Mesh;
  public sampleGroundY?: (x: number, z: number) => number;
  public sampleGroundNormal?: (x: number, z: number) => Vector3;
  public onItemsScattered?: (items: PlacedFurnitureItem[]) => void;

  constructor(scene: Scene, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.matMgr = matMgr;
    this.ring = MeshBuilder.CreateTorus(
      'Scatter_Brush_Cursor',
      { diameter: 2, thickness: 0.16, tessellation: 44 },
      scene
    );
    const mat = new StandardMaterial('ScatterBrushCursorMat', scene);
    mat.emissiveColor = new Color3(0.2, 0.95, 0.55);
    mat.disableLighting = true;
    mat.alpha = 0.82;
    this.ring.material = mat;
    this.ring.isPickable = false;
    this.ring.isVisible = false;
    this.ring.renderingGroupId = 1;
  }

  public setActive(enabled: boolean): void {
    this.active = enabled;
    if (!enabled) this.ring.isVisible = false;
  }

  public updateCursor(worldPos: Vector3 | null): void {
    if (!this.active || !worldPos) {
      this.ring.isVisible = false;
      return;
    }
    const y = this.sampleGroundY ? this.sampleGroundY(worldPos.x, worldPos.z) : worldPos.y;
    this.ring.isVisible = true;
    this.ring.position.set(worldPos.x, y + 0.14, worldPos.z);
    this.ring.scaling.set(this.config.radiusM, 1, this.config.radiusM);
  }

  /** Scatters an organic, non-overlapping cluster of the chosen asset around centerPos! */
  public async scatterAt(centerPos: Vector3, storeyHeightM: number): Promise<PlacedFurnitureItem[]> {
    const cfg = this.config;
    const pts: Array<{ x: number; z: number }> = [];
    const maxAttempts = cfg.count * 24;

    for (let attempt = 0; attempt < maxAttempts && pts.length < cfg.count; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.sqrt(Math.random()) * cfg.radiusM;
      const x = centerPos.x + Math.cos(angle) * dist;
      const z = centerPos.z + Math.sin(angle) * dist;
      const tooClose = pts.some((p) => Math.hypot(p.x - x, p.z - z) < cfg.minSpacingM);
      if (!tooClose) pts.push({ x, z });
    }

    const spawned: PlacedFurnitureItem[] = [];
    for (const p of pts) {
      const y = this.sampleGroundY ? this.sampleGroundY(p.x, p.z) : centerPos.y;
      const sc = cfg.minScale + Math.random() * Math.max(0.01, cfg.maxScale - cfg.minScale);
      const rotY = cfg.randomRotation ? Math.random() * Math.PI * 2 : 0;
      const item = await this.matMgr
        .spawnLibraryModel(cfg.modelId, new Vector3(p.x, y, p.z), rotY, sc, 0, storeyHeightM)
        .catch(() => null);
      if (item) {
        if (cfg.alignToSlope && this.sampleGroundNormal) {
          const n = this.sampleGroundNormal(p.x, p.z);
          item.root.rotation.x = Math.atan2(n.z, n.y);
          item.root.rotation.z = -Math.atan2(n.x, n.y);
        }
        spawned.push(item);
      }
    }

    if (spawned.length > 0) this.onItemsScattered?.(spawned);
    return spawned;
  }
}
