import {
  Scene,
  PBRMaterial,
  Texture,
  Color3,
  Mesh,
  TransformNode,
  SceneLoader,
  Vector3,
  ShadowGenerator,
  AbstractMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import '@babylonjs/loaders/OBJ';

export interface MaterialLibraryItem {
  id: string;
  name: string;
  category: string;
  diffuse: string | null;
  normal: string | null;
  roughness: string | null;
  swatchColor: string;
  metallic?: number;
  roughnessVal?: number;
}

export interface ModelLibraryItem {
  id: string;
  name: string;
  category: string;
  rootUrl: string;
  fileName: string;
  thumb: string;
  defaultScale?: number;
}

export interface PlacedFurnitureItem {
  uid: string;
  modelId: string;
  name: string;
  root: TransformNode;
  meshes: AbstractMesh[];
}

/**
 * Manages the photorealistic CC0 PBR Material Library (with diffuse/normal/roughness maps)
 * and the drag-and-drop 3D Archviz Model Library (Poly Haven CC0 + custom Chocofur/SketchUp imports).
 */
export class AssetMaterialManager {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private matCache = new Map<string, PBRMaterial>();
  public materials: MaterialLibraryItem[] = [];
  public models: ModelLibraryItem[] = [];
  public placedModels: PlacedFurnitureItem[] = [];
  public furnitureParent: TransformNode;

  constructor(scene: Scene, shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.furnitureParent = new TransformNode('ArchvizFurnitureRoot', scene);
    this.registerBaseProceduralMaterials();
  }

  private registerBaseProceduralMaterials(): void {
    const extras: MaterialLibraryItem[] = [
      {
        id: 'oak_floor',
        name: 'Natural Oak Parquet',
        category: 'Wood',
        diffuse: '/assets/textures/oak_floor/diffuse.jpg',
        normal: '/assets/textures/oak_floor/normal.jpg',
        roughness: '/assets/textures/oak_floor/roughness.jpg',
        swatchColor: '#9b7752',
        metallic: 0.02,
        roughnessVal: 0.48,
      },
      {
        id: 'travertine_marble',
        name: 'Calacatta Travertine',
        category: 'Stone',
        diffuse: '/assets/textures/travertine_marble/diffuse.jpg',
        normal: '/assets/textures/travertine_marble/normal.jpg',
        roughness: '/assets/textures/travertine_marble/roughness.jpg',
        swatchColor: '#dfd7ca',
        metallic: 0.04,
        roughnessVal: 0.24,
      },
      {
        id: 'stucco_plaster',
        name: 'Architectural Plaster',
        category: 'Wall',
        diffuse: '/assets/textures/stucco_plaster/diffuse.jpg',
        normal: '/assets/textures/stucco_plaster/normal.jpg',
        roughness: '/assets/textures/stucco_plaster/roughness.jpg',
        swatchColor: '#e8e4dc',
        metallic: 0.0,
        roughnessVal: 0.78,
      },
      {
        id: 'arch_concrete',
        name: 'Fair-Faced Concrete',
        category: 'Concrete',
        diffuse: '/assets/textures/arch_concrete/diffuse.jpg',
        normal: '/assets/textures/arch_concrete/normal.jpg',
        roughness: '/assets/textures/arch_concrete/roughness.jpg',
        swatchColor: '#9b9c9a',
        metallic: 0.04,
        roughnessVal: 0.68,
      },
      {
        id: 'sandstone_cladding',
        name: 'Honed Sandstone',
        category: 'Stone',
        diffuse: '/assets/textures/sandstone_cladding/diffuse.jpg',
        normal: '/assets/textures/sandstone_cladding/normal.jpg',
        roughness: '/assets/textures/sandstone_cladding/roughness.jpg',
        swatchColor: '#c3ae8e',
        metallic: 0.02,
        roughnessVal: 0.76,
      },
      {
        id: 'timber_slats',
        name: 'Warm Timber Slats',
        category: 'Wood',
        diffuse: '/assets/textures/timber_slats/diffuse.jpg',
        normal: '/assets/textures/timber_slats/normal.jpg',
        roughness: '/assets/textures/timber_slats/roughness.jpg',
        swatchColor: '#7a593c',
        metallic: 0.03,
        roughnessVal: 0.56,
      },
      {
        id: 'brushed_bronze',
        name: 'Brushed Bronze Metal',
        category: 'Metal',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#7a6246',
        metallic: 0.88,
        roughnessVal: 0.28,
      },
      {
        id: 'charcoal_slate',
        name: 'Monolith Charcoal Slate',
        category: 'Stone',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#2d3136',
        metallic: 0.08,
        roughnessVal: 0.52,
      },
    ];
    this.materials = extras;
  }

  public async loadManifest(): Promise<void> {
    try {
      const resp = await fetch('/assets/library_manifest.json');
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.models)) {
          this.models = data.models;
        }
      }
    } catch (err) {
      console.warn('[AssetMaterialManager] Could not load library_manifest.json:', err);
    }
  }

  public getMaterial(matId: string): PBRMaterial {
    const existing = this.matCache.get(matId);
    if (existing) return existing;

    const spec = this.materials.find((m) => m.id === matId) || this.materials[2];
    const mat = new PBRMaterial(`pbr_${spec.id}`, this.scene);
    mat.metallic = spec.metallic ?? 0.02;
    mat.roughness = spec.roughnessVal ?? 0.65;
    mat.environmentIntensity = 0.85;

    if (spec.diffuse) {
      const diff = new Texture(spec.diffuse, this.scene);
      diff.anisotropicFilteringLevel = 8;
      mat.albedoTexture = diff;
      mat.albedoColor = Color3.White();
    } else {
      mat.albedoColor = Color3.FromHexString(spec.swatchColor);
    }

    if (spec.normal) {
      const norm = new Texture(spec.normal, this.scene);
      norm.anisotropicFilteringLevel = 8;
      mat.bumpTexture = norm;
      mat.bumpTexture.level = 0.75;
    }

    if (spec.roughness) {
      const rough = new Texture(spec.roughness, this.scene);
      mat.metallicTexture = rough;
      mat.useRoughnessFromMetallicTextureGreen = true;
      mat.useRoughnessFromMetallicTextureAlpha = false;
      mat.useMetallnessFromMetallicTextureBlue = false;
    }

    this.matCache.set(spec.id, mat);
    return mat;
  }

  /**
   * Applies a dragged PBR material onto any 3D mesh while preserving any baked UV2 lightmap!
   */
  public applyMaterialToMesh(mesh: AbstractMesh, matId: string): void {
    const baseMat = this.getMaterial(matId);
    const prevMat = mesh.material instanceof PBRMaterial ? mesh.material : null;

    if (prevMat && prevMat.lightmapTexture) {
      // Clone so this mesh keeps its dedicated baked UV2 lightmap while adopting the new PBR maps!
      const cloned = baseMat.clone(`${baseMat.name}_lm_${mesh.name}`);
      cloned.lightmapTexture = prevMat.lightmapTexture;
      cloned.useLightmapAsShadowmap = true;
      mesh.material = cloned;
    } else {
      mesh.material = baseMat;
    }
  }

  public clearPlacedFurniture(): void {
    for (const item of this.placedModels) {
      for (const m of item.meshes) m.dispose();
      item.root.dispose();
    }
    this.placedModels = [];
  }

  public async spawnLibraryModel(
    modelId: string,
    worldPos: Vector3,
    rotationY = 0,
    scaleMultiplier = 1.0
  ): Promise<PlacedFurnitureItem | null> {
    const spec = this.models.find((m) => m.id === modelId);
    if (!spec) return null;

    const uid = `furn_${modelId}_${Date.now()}_${Math.floor(Math.random() * 999)}`;
    const container = new TransformNode(uid, this.scene);
    container.parent = this.furnitureParent;

    const result = await SceneLoader.ImportMeshAsync('', spec.rootUrl, spec.fileName, this.scene);
    const meshes: AbstractMesh[] = [];

    for (const m of result.meshes) {
      if (!m.parent) {
        m.parent = container;
      }
      m.receiveShadows = true;
      m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: spec.name };
      if (m instanceof Mesh) {
        this.shadowGen.addShadowCaster(m, false);
      }
      meshes.push(m);
    }

    container.scaling.setAll((spec.defaultScale ?? 1.0) * scaleMultiplier);
    container.rotation.y = rotationY;
    container.computeWorldMatrix(true);

    // Snap model cleanly onto floor/drop surface Y
    const bounds = container.getHierarchyBoundingVectors(true);
    const yOffset = worldPos.y - bounds.min.y;
    container.position.set(worldPos.x, yOffset, worldPos.z);

    const item: PlacedFurnitureItem = {
      uid,
      modelId: spec.id,
      name: spec.name,
      root: container,
      meshes,
    };
    this.placedModels.push(item);
    return item;
  }

  /**
   * Imports a custom Chocofur / SketchUp / Blender 3D asset (.glb, .gltf, .obj) directly into the scene.
   */
  public async importCustomModelFile(file: File, dropPos: Vector3): Promise<PlacedFurnitureItem> {
    const ext = file.name.toLowerCase().endsWith('.obj')
      ? '.obj'
      : file.name.toLowerCase().endsWith('.gltf')
      ? '.gltf'
      : '.glb';
    const url = URL.createObjectURL(file);
    const uid = `custom_${Date.now()}`;
    const container = new TransformNode(uid, this.scene);
    container.parent = this.furnitureParent;

    try {
      const result = await SceneLoader.ImportMeshAsync('', '', url, this.scene, undefined, ext);
      for (const m of result.meshes) {
        if (!m.parent) m.parent = container;
        m.receiveShadows = true;
        m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: file.name };
        if (m instanceof Mesh) {
          this.shadowGen.addShadowCaster(m, false);
        }
      }
      const bounds = container.getHierarchyBoundingVectors(true);
      container.position.set(dropPos.x, dropPos.y - bounds.min.y, dropPos.z);

      const item: PlacedFurnitureItem = {
        uid,
        modelId: 'custom',
        name: file.name.replace(/\.[^.]+$/, ''),
        root: container,
        meshes: result.meshes,
      };
      this.placedModels.push(item);
      return item;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /**
   * Auto-stages the default 3-Bedroom Villa Verano with photorealistic CC0 furniture
   * so the user immediately sees a gallery-grade furnished interior ready for lighting & baking!
   */
  public async stageDefault3BedFurniture(): Promise<void> {
    this.clearPlacedFurniture();
    const placements: Array<{ id: string; pos: [number, number, number]; rot: number; scale?: number }> = [
      { id: 'sofa_03', pos: [-2.6, 0.08, 1.8], rot: Math.PI, scale: 1.05 },
      { id: 'CoffeeTable_01', pos: [-2.6, 0.08, 3.4], rot: 0, scale: 1.1 },
      { id: 'ArmChair_01', pos: [-5.4, 0.08, 3.0], rot: Math.PI * 0.35, scale: 1.05 },
      { id: 'modern_arm_chair_01', pos: [0.4, 0.08, 3.3], rot: -Math.PI * 0.4, scale: 1.05 },
      { id: 'wooden_table_02', pos: [5.8, 0.08, 4.1], rot: Math.PI * 0.5, scale: 1.15 },
      { id: 'GothicBed_01', pos: [-5.6, 0.08, -4.7], rot: 0, scale: 0.92 },
      { id: 'side_table_tall_01', pos: [-3.9, 0.08, -5.6], rot: 0, scale: 1.0 },
      { id: 'GothicBed_01', pos: [1.0, 0.08, -4.7], rot: 0, scale: 0.85 },
      { id: 'wooden_table_02', pos: [6.6, 0.08, -4.4], rot: 0, scale: 0.85 },
    ];

    await Promise.all(
      placements.map((p) =>
        this.spawnLibraryModel(p.id, new Vector3(p.pos[0], p.pos[1], p.pos[2]), p.rot, p.scale ?? 1.0).catch(
          () => null
        )
      )
    );
  }
}
