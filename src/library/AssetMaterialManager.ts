import {
  Scene,
  PBRMaterial,
  Texture,
  Color3,
  Mesh,
  MeshBuilder,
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
  category: string;
  root: TransformNode;
  meshes: AbstractMesh[];
  locked: boolean;
  visible: boolean;
}

/**
 * Manages the photorealistic CC0 PBR Material Library (interior + exterior)
 * and the drag-and-drop 3D Archviz Model Library (Residential, Plants, Corporate + SketchUp/Chocofur imports).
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
    this.registerBaseMaterials();
  }

  private registerBaseMaterials(): void {
    this.materials = [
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
        id: 'exterior_deck_wood',
        name: 'Teak Patio Decking',
        category: 'Exterior',
        diffuse: '/assets/textures/exterior_deck_wood/diffuse.jpg',
        normal: '/assets/textures/exterior_deck_wood/normal.jpg',
        roughness: '/assets/textures/exterior_deck_wood/roughness.jpg',
        swatchColor: '#7b5d3f',
        metallic: 0.02,
        roughnessVal: 0.64,
      },
      {
        id: 'exterior_stone_paver',
        name: 'Exterior Stone Pavers',
        category: 'Exterior',
        diffuse: '/assets/textures/exterior_stone_paver/diffuse.jpg',
        normal: '/assets/textures/exterior_stone_paver/normal.jpg',
        roughness: '/assets/textures/exterior_stone_paver/roughness.jpg',
        swatchColor: '#8d877c',
        metallic: 0.02,
        roughnessVal: 0.78,
      },
      {
        id: 'exterior_lawn',
        name: 'Lush Exterior Lawn',
        category: 'Exterior',
        diffuse: '/assets/textures/exterior_lawn/diffuse.jpg',
        normal: '/assets/textures/exterior_lawn/normal.jpg',
        roughness: '/assets/textures/exterior_lawn/roughness.jpg',
        swatchColor: '#3f5f2e',
        metallic: 0.0,
        roughnessVal: 0.92,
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
      mat.bumpTexture.level = 0.78;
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

  public applyMaterialToMesh(mesh: AbstractMesh, matId: string): void {
    const baseMat = this.getMaterial(matId);
    const prevMat = mesh.material instanceof PBRMaterial ? mesh.material : null;

    if (prevMat && prevMat.lightmapTexture) {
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

    let meshes: AbstractMesh[] = [];

    if (spec.rootUrl === 'procedural://') {
      meshes = this.buildProceduralAaaModel(spec.id, container, uid, spec.name);
    } else {
      const result = await SceneLoader.ImportMeshAsync('', spec.rootUrl, spec.fileName, this.scene);
      for (const m of result.meshes) {
        if (!m.parent) m.parent = container;
        m.receiveShadows = true;
        m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: spec.name };
        if (m instanceof Mesh) {
          this.shadowGen.addShadowCaster(m, false);
        }
        meshes.push(m);
      }
    }

    container.scaling.setAll((spec.defaultScale ?? 1.0) * scaleMultiplier);
    container.rotation.y = rotationY;
    container.computeWorldMatrix(true);

    const bounds = container.getHierarchyBoundingVectors(true);
    const yOffset = worldPos.y - bounds.min.y;
    container.position.set(worldPos.x, yOffset, worldPos.z);

    const item: PlacedFurnitureItem = {
      uid,
      modelId: spec.id,
      name: spec.name,
      category: spec.category,
      root: container,
      meshes,
      locked: false,
      visible: true,
    };
    this.placedModels.push(item);
    return item;
  }

  /**
   * Builds contemporary AAA designer archviz models (Modern Luxury King Platform Bed,
   * Executive 8-Seat Boardroom Table, Corporate Glass Workstation, Indoor Olive Tree Planter)
   * using real PBR textures & architectural proportions (1:1 metric).
   */
  private buildProceduralAaaModel(
    id: string,
    parent: TransformNode,
    uid: string,
    label: string
  ): AbstractMesh[] {
    const out: AbstractMesh[] = [];
    const register = (m: Mesh, mat: PBRMaterial) => {
      m.material = mat;
      m.parent = parent;
      m.receiveShadows = true;
      m.metadata = { furnitureUid: uid, label };
      this.shadowGen.addShadowCaster(m, false);
      out.push(m);
      return m;
    };

    const makeFlatMat = (name: string, hex: string, rough = 0.78, metal = 0.02, emissive?: string) => {
      const mat = new PBRMaterial(`${name}_${uid}`, this.scene);
      mat.albedoColor = Color3.FromHexString(hex);
      mat.roughness = rough;
      mat.metallic = metal;
      if (emissive) {
        mat.emissiveColor = Color3.FromHexString(emissive);
        mat.emissiveIntensity = 1.6;
      }
      return mat;
    };

    const oakMat = this.getMaterial('oak_floor');
    const timberMat = this.getMaterial('timber_slats');
    const marbleMat = this.getMaterial('travertine_marble');
    const bronzeMat = this.getMaterial('brushed_bronze');

    if (id === 'aaa_luxury_king_bed') {
      // Contemporary Steyn City King Platform Bed (2.2m x 2.35m) + Floating Nightstands
      const boucleMat = makeFlatMat('boucleHeadboard', '#d8d0c4', 0.92, 0.0);
      const linenMat = makeFlatMat('crispLinen', '#f4f2ee', 0.86, 0.0);
      const throwMat = makeFlatMat('taupeThrow', '#9e8f7e', 0.88, 0.0);
      const pillowMat = makeFlatMat('plushPillow', '#e7e1d7', 0.9, 0.0);
      const lampGlowMat = makeFlatMat('bedLampGlow', '#fff1d6', 0.3, 0.0, '#ffdfa8');

      // Recessed dark plinth base (floating illusion!)
      const plinth = MeshBuilder.CreateBox('bed_plinth', { width: 1.85, height: 0.14, depth: 2.0 }, this.scene);
      plinth.position.set(0, 0.07, 0);
      register(plinth, this.getMaterial('charcoal_slate'));

      // Wide architectural walnut platform frame
      const frame = MeshBuilder.CreateBox('bed_frame', { width: 2.26, height: 0.18, depth: 2.32 }, this.scene);
      frame.position.set(0, 0.23, 0);
      register(frame, oakMat);

      // Tall fluted upholstered headboard wall panel (3.4m spans nightstands too!)
      const headBack = MeshBuilder.CreateBox('bed_headboard_back', { width: 3.45, height: 1.45, depth: 0.1 }, this.scene);
      headBack.position.set(0, 0.86, -1.16);
      register(headBack, timberMat);

      for (let i = -3; i <= 3; i++) {
        const cushion = MeshBuilder.CreateBox(`bed_flute_${i}`, { width: 0.3, height: 1.05, depth: 0.12 }, this.scene);
        cushion.position.set(i * 0.32, 0.82, -1.07);
        register(cushion, boucleMat);
      }

      // Plush King Mattress (2.0m x 2.1m)
      const mattress = MeshBuilder.CreateBox('bed_mattress', { width: 2.02, height: 0.3, depth: 2.08 }, this.scene);
      mattress.position.set(0, 0.47, 0.04);
      register(mattress, linenMat);

      // Layered designer duvet & folded taupe foot-throw
      const duvet = MeshBuilder.CreateBox('bed_duvet', { width: 2.08, height: 0.16, depth: 1.56 }, this.scene);
      duvet.position.set(0, 0.58, 0.28);
      register(duvet, linenMat);

      const footThrow = MeshBuilder.CreateBox('bed_throw', { width: 2.12, height: 0.09, depth: 0.62 }, this.scene);
      footThrow.position.set(0, 0.64, 0.72);
      register(footThrow, throwMat);

      // 4 Sculpted Layered Pillows
      [-0.48, 0.48].forEach((px, idx) => {
        const backP = MeshBuilder.CreateBox(`bed_pillow_b_${idx}`, { width: 0.78, height: 0.38, depth: 0.16 }, this.scene);
        backP.position.set(px, 0.76, -0.82);
        backP.rotation.x = -0.22;
        register(backP, linenMat);

        const frontP = MeshBuilder.CreateBox(`bed_pillow_f_${idx}`, { width: 0.62, height: 0.3, depth: 0.14 }, this.scene);
        frontP.position.set(px, 0.72, -0.62);
        frontP.rotation.x = -0.3;
        register(frontP, pillowMat);
      });

      // Dual Floating Nightstands + Warm Brass Designer Lamps
      [-1.48, 1.48].forEach((nx, idx) => {
        const stand = MeshBuilder.CreateBox(`bed_nightstand_${idx}`, { width: 0.56, height: 0.22, depth: 0.45 }, this.scene);
        stand.position.set(nx, 0.44, -0.88);
        register(stand, oakMat);

        const topMarble = MeshBuilder.CreateBox(`bed_stand_top_${idx}`, { width: 0.58, height: 0.03, depth: 0.47 }, this.scene);
        topMarble.position.set(nx, 0.565, -0.88);
        register(topMarble, marbleMat);

        const stem = MeshBuilder.CreateCylinder(`bed_lamp_stem_${idx}`, { height: 0.36, diameter: 0.03 }, this.scene);
        stem.position.set(nx, 0.75, -0.9);
        register(stem, bronzeMat);

        const globe = MeshBuilder.CreateSphere(`bed_lamp_globe_${idx}`, { diameter: 0.18, segments: 12 }, this.scene);
        globe.position.set(nx, 0.96, -0.9);
        register(globe, lampGlowMat);
      });
    } else if (id === 'aaa_exec_boardroom_table') {
      // 3.8m Executive Boardroom Conference Table + 8 Leather Chairs
      const leatherMat = makeFlatMat('execLeather', '#272422', 0.42, 0.05);
      const top = MeshBuilder.CreateBox('boardroom_top', { width: 3.8, height: 0.07, depth: 1.45 }, this.scene);
      top.position.set(0, 0.76, 0);
      register(top, marbleMat);

      const cableTray = MeshBuilder.CreateBox('boardroom_tray', { width: 1.8, height: 0.015, depth: 0.18 }, this.scene);
      cableTray.position.set(0, 0.802, 0);
      register(cableTray, bronzeMat);

      [-1.2, 1.2].forEach((lx, i) => {
        const base = MeshBuilder.CreateBox(`boardroom_leg_${i}`, { width: 0.28, height: 0.72, depth: 0.9 }, this.scene);
        base.position.set(lx, 0.36, 0);
        register(base, timberMat);
      });

      // 8 Executive Leather Chairs (3 per long side + 2 head chairs)
      const chairSpots: Array<[number, number, number]> = [
        [-1.15, -0.98, 0],
        [0, -0.98, 0],
        [1.15, -0.98, 0],
        [-1.15, 0.98, Math.PI],
        [0, 0.98, Math.PI],
        [1.15, 0.98, Math.PI],
        [-2.2, 0, Math.PI * 0.5],
        [2.2, 0, -Math.PI * 0.5],
      ];
      chairSpots.forEach(([cx, cz, rot], i) => {
        const ch = new TransformNode(`chair_${i}`, this.scene);
        ch.position.set(cx, 0, cz);
        ch.rotation.y = rot;
        ch.parent = parent;

        const seat = MeshBuilder.CreateBox(`ch_seat_${i}`, { width: 0.52, height: 0.08, depth: 0.5 }, this.scene);
        seat.position.set(0, 0.46, 0);
        seat.material = leatherMat;
        seat.parent = ch;
        seat.metadata = { furnitureUid: uid, label };
        out.push(seat);

        const back = MeshBuilder.CreateBox(`ch_back_${i}`, { width: 0.5, height: 0.56, depth: 0.08 }, this.scene);
        back.position.set(0, 0.76, -0.22);
        back.material = leatherMat;
        back.parent = ch;
        back.metadata = { furnitureUid: uid, label };
        out.push(back);

        const stem = MeshBuilder.CreateCylinder(`ch_stem_${i}`, { height: 0.42, diameter: 0.06 }, this.scene);
        stem.position.set(0, 0.21, 0);
        stem.material = bronzeMat;
        stem.parent = ch;
        stem.metadata = { furnitureUid: uid, label };
        out.push(stem);
      });
    } else if (id === 'aaa_exec_workstation') {
      // Corporate Executive Glass/Walnut Desk + Ultrawide Curved Monitor + Chair
      const screenMat = makeFlatMat('monitorScreen', '#0f172a', 0.12, 0.2, '#1d4ed8');
      const top = MeshBuilder.CreateBox('desk_top', { width: 2.0, height: 0.06, depth: 0.92 }, this.scene);
      top.position.set(0, 0.75, 0);
      register(top, oakMat);

      const credenza = MeshBuilder.CreateBox('desk_return', { width: 0.55, height: 0.72, depth: 0.86 }, this.scene);
      credenza.position.set(0.7, 0.36, 0);
      register(credenza, this.getMaterial('charcoal_slate'));

      const leg = MeshBuilder.CreateBox('desk_leg', { width: 0.06, height: 0.72, depth: 0.84 }, this.scene);
      leg.position.set(-0.92, 0.36, 0);
      register(leg, bronzeMat);

      const monStand = MeshBuilder.CreateBox('mon_stand', { width: 0.08, height: 0.24, depth: 0.14 }, this.scene);
      monStand.position.set(-0.15, 0.9, -0.24);
      register(monStand, bronzeMat);

      const monitor = MeshBuilder.CreateBox('mon_panel', { width: 0.88, height: 0.38, depth: 0.03 }, this.scene);
      monitor.position.set(-0.15, 1.08, -0.2);
      register(monitor, screenMat);
    } else {
      // Designer Indoor Olive Tree in Honed Travertine Planter
      const barkMat = makeFlatMat('oliveBark', '#5c4b3b', 0.92, 0.0);
      const leafMat = makeFlatMat('oliveLeaf', '#4a633d', 0.78, 0.0);
      const soilMat = makeFlatMat('planterSoil', '#2e241c', 0.95, 0.0);

      const pot = MeshBuilder.CreateCylinder(
        'olive_pot',
        { height: 0.58, diameterTop: 0.54, diameterBottom: 0.38, tessellation: 18 },
        this.scene
      );
      pot.position.set(0, 0.29, 0);
      register(pot, marbleMat);

      const soil = MeshBuilder.CreateCylinder('olive_soil', { height: 0.04, diameter: 0.48 }, this.scene);
      soil.position.set(0, 0.56, 0);
      register(soil, soilMat);

      const trunk = MeshBuilder.CreateCylinder(
        'olive_trunk',
        { height: 1.35, diameterTop: 0.06, diameterBottom: 0.11, tessellation: 10 },
        this.scene
      );
      trunk.position.set(0, 1.15, 0);
      register(trunk, barkMat);

      const crowns: Array<[number, number, number, number]> = [
        [0, 1.95, 0, 0.52],
        [-0.32, 1.78, 0.2, 0.38],
        [0.34, 1.82, -0.18, 0.4],
        [0.14, 2.22, 0.16, 0.34],
        [-0.22, 2.15, -0.2, 0.32],
      ];
      crowns.forEach(([x, y, z, r], i) => {
        const sp = MeshBuilder.CreateIcoSphere(`olive_leaf_${i}`, { radius: r, subdivisions: 2 }, this.scene);
        sp.position.set(x, y, z);
        sp.scaling.set(1.1, 0.82, 1.05);
        register(sp, leafMat);
      });
    }

    return out;
  }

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
        category: 'Imported',
        root: container,
        meshes: result.meshes,
        locked: false,
        visible: true,
      };
      this.placedModels.push(item);
      return item;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  public async stageDefault3BedFurniture(): Promise<void> {
    this.clearPlacedFurniture();
    const placements: Array<{ id: string; pos: [number, number, number]; rot: number; scale?: number }> = [
      // Great Room Living
      { id: 'sofa_03', pos: [-2.6, 0.08, 1.8], rot: Math.PI, scale: 1.05 },
      { id: 'CoffeeTable_01', pos: [-2.6, 0.08, 3.4], rot: 0, scale: 1.1 },
      { id: 'ArmChair_01', pos: [-5.4, 0.08, 3.0], rot: Math.PI * 0.35, scale: 1.05 },
      { id: 'modern_arm_chair_01', pos: [0.4, 0.08, 3.3], rot: -Math.PI * 0.4, scale: 1.05 },
      { id: 'wooden_table_02', pos: [5.8, 0.08, 4.1], rot: Math.PI * 0.5, scale: 1.15 },
      // Lush Interior Plants across Great Room & Patio Entry
      { id: 'aaa_olive_tree_planter', pos: [-7.8, 0.08, 4.8], rot: 0.4, scale: 1.15 },
      { id: 'potted_plant_01', pos: [2.4, 0.08, 4.9], rot: 0, scale: 1.35 },
      { id: 'potted_plant_02', pos: [8.0, 0.08, 4.9], rot: 0.8, scale: 1.3 },
      { id: 'potted_plant_04', pos: [-7.6, 0.08, -2.0], rot: 0.2, scale: 1.25 },
      // Upgraded AAA Luxury King Platform Beds in Master Suite & Bedroom 2
      { id: 'aaa_luxury_king_bed', pos: [-5.5, 0.08, -5.1], rot: 0, scale: 1.0 },
      { id: 'aaa_luxury_king_bed', pos: [1.0, 0.08, -5.1], rot: 0, scale: 0.86 },
      // Bedroom 3 / Executive Home Study with Corporate Glass Desk
      { id: 'aaa_exec_workstation', pos: [6.5, 0.08, -4.6], rot: 0, scale: 1.0 },
    ];

    await Promise.all(
      placements.map((p) =>
        this.spawnLibraryModel(p.id, new Vector3(p.pos[0], p.pos[1], p.pos[2]), p.rot, p.scale ?? 1.0).catch(
          () => null
        )
      )
    );
  }

  public async stageCorporateLobbyFurniture(): Promise<void> {
    this.clearPlacedFurniture();
    const placements: Array<{ id: string; pos: [number, number, number]; rot: number; scale?: number }> = [
      { id: 'aaa_exec_boardroom_table', pos: [8.4, 0.08, 1.5], rot: Math.PI * 0.5, scale: 1.05 },
      { id: 'sofa_03', pos: [-6.8, 0.08, 3.6], rot: Math.PI * 0.5, scale: 1.15 },
      { id: 'coffee_table_round_01', pos: [-4.6, 0.08, 3.6], rot: 0, scale: 1.2 },
      { id: 'ArmChair_01', pos: [-2.8, 0.08, 3.6], rot: -Math.PI * 0.5, scale: 1.1 },
      { id: 'aaa_exec_workstation', pos: [-6.5, 0.08, -2.2], rot: 0, scale: 1.1 },
      { id: 'aaa_olive_tree_planter', pos: [-9.2, 0.08, 6.2], rot: 0, scale: 1.5 },
      { id: 'aaa_olive_tree_planter', pos: [3.2, 0.08, 6.2], rot: 1.2, scale: 1.5 },
      { id: 'potted_plant_02', pos: [-9.2, 0.08, -3.5], rot: 0.5, scale: 1.6 },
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
