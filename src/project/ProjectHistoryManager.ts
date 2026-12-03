import { Vector3 } from '@babylonjs/core';

export interface SavedFurnitureEntry {
  modelId: string;
  name: string;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  visible: boolean;
  locked: boolean;
}

export interface SavedIesLightEntry {
  profileId: string;
  name: string;
  pos: [number, number, number];
  intensity: number;
  kelvin: number;
  angleDeg: number;
}

export interface ProjectSnapshot {
  version: number;
  savedAt: string;
  blueprintId: string;
  activeStorey: number | 'all';
  explodedStoreys: boolean;
  hdriId: string;
  timeHour: number;
  giMethod: string;
  furniture: SavedFurnitureEntry[];
  iesLights: SavedIesLightEntry[];
  meshMaterialOverrides: Record<string, string>;
  superDuperMaterialOverrides?: Record<string, { kind: string; params: Record<string, unknown> }>;
  meshPbrTweaks?: Record<
    string,
    {
      roughness: number;
      metallic: number;
      bumpLevel: number;
      uvScale: number;
      albedoHex: string;
      pomEnabled: boolean;
      pomDepth: number;
      clearCoatIntensity?: number;
      clearCoatRoughness?: number;
      specF0?: number;
      envRefl?: number;
    }
  >;
  superDuperPools?: Array<{ pos: [number, number, number]; params: Record<string, unknown> }>;
  superDuperFlowerBeds?: Array<{
    id: string;
    pos: [number, number, number];
    rotY: number;
    nodes: Array<{ x: number; z: number; inX: number; inZ: number; outX: number; outZ: number }>;
    params: Record<string, unknown>;
  }>;
  paintedRealGrass?: Array<{
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    yaw: number;
    clumpScale: number;
    grassHeight: number;
    jitter: number;
  }>;
  superDuperSmartEdges?: Record<string, Record<string, unknown>>;
  hiddenArchMeshNames?: string[];
  lightPortalMeshNames?: string[];
  emissiveLights?: Record<string, { hex: string; intensity: number; range: number; fakeOnly?: boolean }>;
  shopStudioLighting?: {
    mood: 'daylight' | 'boutique' | 'commercial' | 'showcase' | 'gallery' | 'luxury';
    ambientFill: number;
    interiorKey: number;
  };
  archMeshTransforms?: Record<
    string,
    {
      pos: [number, number, number];
      rot: [number, number, number];
      scale: [number, number, number];
    }
  >;
  customPlotSpec?: {
    name: string;
    widthM: number;
    depthM: number;
    groundMaterial: string;
    showBoundary: boolean;
  };
}

/**
 * Industry-standard Project Save/Load (.archvizproj.json + localStorage auto-save)
 * and full Undo / Redo history stack (Ctrl+Z / Ctrl+Y).
 */
export class ProjectHistoryManager {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private readonly maxHistory = 40;
  private readonly storageKey = 'archviz_studio_pro_autosave_v1';

  public pushSnapshot(snap: ProjectSnapshot): void {
    const serialized = JSON.stringify(snap);
    if (this.undoStack.length > 0 && this.undoStack[this.undoStack.length - 1] === serialized) {
      return;
    }
    this.undoStack.push(serialized);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    try {
      localStorage.setItem(this.storageKey, serialized);
    } catch {
      // Ignore quota errors
    }
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  public canUndo(): boolean {
    return this.undoStack.length > 1;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): ProjectSnapshot | null {
    if (!this.canUndo()) return null;
    const current = this.undoStack.pop()!;
    this.redoStack.push(current);
    const prev = this.undoStack[this.undoStack.length - 1];
    return JSON.parse(prev) as ProjectSnapshot;
  }

  public redo(): ProjectSnapshot | null {
    if (!this.canRedo()) return null;
    const next = this.redoStack.pop()!;
    this.undoStack.push(next);
    return JSON.parse(next) as ProjectSnapshot;
  }

  public downloadProjectFile(snap: ProjectSnapshot, filenameBase: string): void {
    const safe = filenameBase.replace(/[^a-z0-9_-]/gi, '_');
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${safe}.archvizproj.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  public async parseProjectFile(file: File): Promise<ProjectSnapshot> {
    const text = await file.text();
    const parsed = JSON.parse(text) as ProjectSnapshot;
    if (!parsed || !parsed.blueprintId || !Array.isArray(parsed.furniture)) {
      throw new Error('Invalid .archvizproj.json project file.');
    }
    return parsed;
  }

  public loadAutoSave(): ProjectSnapshot | null {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return null;
      return JSON.parse(raw) as ProjectSnapshot;
    } catch {
      return null;
    }
  }

  public static vecToArr(v: Vector3): [number, number, number] {
    return [
      Math.round(v.x * 1000) / 1000,
      Math.round(v.y * 1000) / 1000,
      Math.round(v.z * 1000) / 1000,
    ];
  }
}
