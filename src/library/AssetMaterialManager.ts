import {
  Scene,
  PBRMaterial,
  Texture,
  DynamicTexture,
  Color3,
  Mesh,
  MeshBuilder,
  TransformNode,
  SceneLoader,
  AssetContainer,
  Vector3,
  ShadowGenerator,
  AbstractMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import '@babylonjs/loaders/OBJ';
import { sanitizeLeafMaterial } from '../environment/FoliageMaterialHelper';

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
  storey: number;
  baseLocalY: number;
  root: TransformNode;
  meshes: AbstractMesh[];
  locked: boolean;
  visible: boolean;
}

/**
 * Real-world metric max-dimension (meters) per library model ID so NO model
 * is ever miscaled across Residential or Corporate scenes.
 */
const TARGET_MAX_SPAN_M: Record<string, number> = {
  jacaranda_tree: 7.4,
  island_tree_01: 6.4,
  tree_small_02: 4.8,
  searsia_lucida: 2.15,
  fern_02: 0.95,
  flower_gazania: 0.55,
  flower_ursinia: 0.55,
  flower_heliophila: 0.6,
  grass_medium_02: 0.72,
  moss_01: 0.85,
  boulder_01: 1.35,
  calathea_orbifolia_01: 0.92,
  pachira_aquatica_01: 1.45,
  anthurium_botany_01: 0.85,
  potted_plant_01: 1.05,
  potted_plant_02: 1.25,
  potted_plant_04: 0.95,
  sofa_02: 2.35,
  sofa_03: 2.2,
  mid_century_lounge_chair: 0.88,
  ArmChair_01: 0.9,
  modern_arm_chair_01: 0.88,
  Ottoman_01: 0.76,
  modern_coffee_table_01: 1.22,
  coffee_table_round_01: 0.92,
  modern_wooden_cabinet: 1.85,
  dining_table: 2.08,
  dining_chair_02: 0.86,
  outdoor_table_chair_set_01: 2.15,
  side_table_tall_01: 0.68,
  metal_office_desk: 1.65,
  steel_frame_shelves_01: 1.95,
  classic_laptop: 0.36,
  desk_lamp_arm_01: 0.5,
  modern_ceiling_lamp_01: 0.65,
  dimanche_bed: 2.38,
  electric_stove: 0.88,
  vintage_microwave: 0.52,
  vintage_electric_kettle: 0.28,
};

/**
 * Manages the photorealistic CC0 PBR Material Library + 3D Archviz Model Library:
 * - Instant AssetContainer caching (< 2ms spawning & snappy Undo/Redo)
 * - Automatic metric scale normalization (zero miscaled objects!)
 * - Clean alpha-cutout leaf sanitization (zero black leaf textures + crisp foliage shadows)
 * - Dimanche Low-Poly Designer Bed + Corporate Tech & Screen Suite
 */
export class AssetMaterialManager {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private matCache = new Map<string, PBRMaterial>();
  private containerCache = new Map<string, AssetContainer>();
  private containerPending = new Map<string, Promise<AssetContainer | null>>();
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

  public setShadowGenerator(sg: ShadowGenerator): void {
    this.shadowGen = sg;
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
        id: 'garden_lawn_pbr',
        name: 'Emerald Garden Lawn 2K PBR',
        category: 'Exterior',
        diffuse: '/assets/textures/garden_lawn_pbr/diffuse.jpg',
        normal: '/assets/textures/garden_lawn_pbr/normal.jpg',
        roughness: '/assets/textures/garden_lawn_pbr/roughness.jpg',
        swatchColor: '#3d6e29',
        metallic: 0.0,
        roughnessVal: 0.88,
      },
      {
        id: 'exterior_lawn',
        name: 'Poly Haven Leafy Grass 2K',
        category: 'Exterior',
        diffuse: '/assets/textures/exterior_lawn/diffuse.jpg',
        normal: '/assets/textures/exterior_lawn/normal.jpg',
        roughness: '/assets/textures/exterior_lawn/roughness.jpg',
        swatchColor: '#4c6d33',
        metallic: 0.0,
        roughnessVal: 0.9,
      },
      {
        id: 'exterior_grass_ground',
        name: 'Poly Haven Grass Ground 2K',
        category: 'Exterior',
        diffuse: '/assets/textures/exterior_grass_ground/diffuse.jpg',
        normal: '/assets/textures/exterior_grass_ground/normal.jpg',
        roughness: '/assets/textures/exterior_grass_ground/roughness.jpg',
        swatchColor: '#5c6b3d',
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

  private async getOrLoadContainer(spec: ModelLibraryItem): Promise<AssetContainer | null> {
    if (this.containerCache.has(spec.id)) return this.containerCache.get(spec.id)!;
    const inflight = this.containerPending.get(spec.id);
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const container = await SceneLoader.LoadAssetContainerAsync(spec.rootUrl, spec.fileName, this.scene);
        const isFoliageCategory = spec.category === 'Plants' || spec.category === 'Trees';
        for (const mat of container.materials) {
          if (mat instanceof PBRMaterial) {
            sanitizeLeafMaterial(this.scene, mat, isFoliageCategory);
          }
        }
        this.containerCache.set(spec.id, container);
        return container;
      } catch (err) {
        console.warn(`[AssetMaterialManager] Could not load ${spec.id}:`, err);
        return null;
      } finally {
        this.containerPending.delete(spec.id);
      }
    })();

    this.containerPending.set(spec.id, p);
    return p;
  }

  public async spawnLibraryModel(
    modelId: string,
    worldPos: Vector3,
    rotationY = 0,
    scaleMultiplier = 1.0,
    storey = 0,
    storeyHeightM = 3.55
  ): Promise<PlacedFurnitureItem | null> {
    const spec = this.models.find((m) => m.id === modelId);
    if (!spec) return null;

    const uid = `furn_${modelId}_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    const container = new TransformNode(uid, this.scene);
    container.parent = this.furnitureParent;
    container.metadata = { furnitureUid: uid, label: spec.name };

    let meshes: AbstractMesh[] = [];

    if (spec.rootUrl === 'procedural://') {
      meshes = this.buildProceduralAaaModel(spec.id, container, uid, spec.name);
      container.scaling.setAll((spec.defaultScale ?? 1.0) * scaleMultiplier);
    } else {
      const assetContainer = await this.getOrLoadContainer(spec);
      if (!assetContainer) {
        container.dispose();
        return null;
      }
      // doNotInstantiate: true clones real Mesh instances in-memory (< 1ms) sharing GPU geometry buffers,
      // enabling light-blue HighlightLayer outlines, per-object materials, AND crisp shadow casting on every tree/model!
      const inst = assetContainer.instantiateModelsToScene((name) => `${uid}_${name}`, false, {
        doNotInstantiate: true,
      });
      for (const rn of inst.rootNodes) {
        rn.parent = container;
        rn.metadata = { ...(rn.metadata || {}), furnitureUid: uid, label: spec.name };
      }
      const childMeshes = container.getChildMeshes(false);
      for (const m of childMeshes) {
        m.receiveShadows = true;
        m.isPickable = true;
        m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: spec.name };
        this.shadowGen.addShadowCaster(m, true);
        meshes.push(m);
      }

      // Auto-normalize real-world metric dimensions so ZERO models are ever miscaled!
      container.scaling.setAll(1.0);
      container.rotation.setAll(0);
      container.position.setAll(0);
      container.computeWorldMatrix(true);
      const rawBounds = container.getHierarchyBoundingVectors(true);
      const rawSize = rawBounds.max.subtract(rawBounds.min);
      const rawMaxSpan = Math.max(rawSize.x, rawSize.y, rawSize.z);
      const targetSpan = TARGET_MAX_SPAN_M[spec.id];
      const normScale =
        targetSpan && rawMaxSpan > 0.001 && Number.isFinite(rawMaxSpan)
          ? targetSpan / rawMaxSpan
          : spec.defaultScale ?? 1.0;

      container.scaling.setAll(normScale * scaleMultiplier);
    }

    container.rotation.y = rotationY;
    container.position.set(0, 0, 0);
    container.computeWorldMatrix(true);

    const bounds = container.getHierarchyBoundingVectors(true);
    const minY = Number.isFinite(bounds.min.y) ? bounds.min.y : 0;
    const yOffset = worldPos.y - minY;
    container.position.set(worldPos.x, yOffset, worldPos.z);

    const baseFloorY = storey * storeyHeightM;
    const item: PlacedFurnitureItem = {
      uid,
      modelId: spec.id,
      name: spec.name,
      category: spec.category,
      storey,
      baseLocalY: yOffset - baseFloorY,
      root: container,
      meshes,
      locked: false,
      visible: true,
    };
    this.placedModels.push(item);
    return item;
  }

  private createScreenDisplayMaterial(title: string, accentHex: string, uid: string): PBRMaterial {
    const tex = new DynamicTexture(`screenTex_${uid}`, { width: 512, height: 288 }, this.scene, false);
    const ctx = tex.getContext();
    const grad = ctx.createLinearGradient(0, 0, 512, 288);
    grad.addColorStop(0, '#0a1628');
    grad.addColorStop(0.55, '#132a47');
    grad.addColorStop(1, '#08101c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 288);

    // Sleek architectural visual chart / Steyn City presentation artwork on screen
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 2;
    ctx.strokeRect(24, 24, 464, 240);

    ctx.fillStyle = accentHex;
    ctx.font = '700 24px Inter, sans-serif';
    ctx.fillText(title, 44, 72);

    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '500 14px Inter, sans-serif';
    ctx.fillText('STEYN CITY • ARCHVIZ STUDIO PRO • REAL-TIME 4K', 44, 102);

    // Decorative architectural elevation bars
    for (let i = 0; i < 8; i++) {
      const h = 36 + ((i * 29) % 85);
      ctx.fillStyle = i % 2 === 0 ? accentHex : 'rgba(255,255,255,0.22)';
      ctx.fillRect(46 + i * 52, 232 - h, 34, h);
    }
    tex.update(false);

    const mat = new PBRMaterial(`screenMat_${uid}`, this.scene);
    mat.albedoTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = Color3.White();
    mat.emissiveIntensity = 1.15;
    mat.roughness = 0.08;
    mat.metallic = 0.05;
    return mat;
  }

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

    const makeFlatMat = (name: string, hex: string, rough = 0.78, metal = 0.02, emissive?: string, eInt = 1.8) => {
      const mat = new PBRMaterial(`${name}_${uid}`, this.scene);
      mat.albedoColor = Color3.FromHexString(hex);
      mat.roughness = rough;
      mat.metallic = metal;
      if (emissive) {
        mat.emissiveColor = Color3.FromHexString(emissive);
        mat.emissiveIntensity = eInt;
      }
      return mat;
    };

    const oakMat = this.getMaterial('oak_floor');
    const timberMat = this.getMaterial('timber_slats');
    const marbleMat = this.getMaterial('travertine_marble');
    const bronzeMat = this.getMaterial('brushed_bronze');
    const slateMat = this.getMaterial('charcoal_slate');

    if (id === 'aaa_luxury_king_bed') {
      // Dimanche Low-Poly Designer Bed: sleek minimalist European low-slung silhouette,
      // recessed natural oak legs, soft-rounded oatmeal linen platform, low twin-cushion angled headboard,
      // crisp draped white duvet, warm greige throw & compact matching bedside tables (clean 2.16m × 2.24m footprint!)
      const frameFabricMat = makeFlatMat('dimancheFrameFabric', '#d9d1c5', 0.92, 0.0);
      const linenWhiteMat = makeFlatMat('dimancheLinenWhite', '#f5f3ee', 0.88, 0.0);
      const duvetFoldMat = makeFlatMat('dimancheDuvetFold', '#ece8e0', 0.9, 0.0);
      const throwTaupeMat = makeFlatMat('dimancheThrowTaupe', '#a49585', 0.86, 0.0);
      const cushionMat = makeFlatMat('dimancheCushion', '#c2b5a4', 0.9, 0.0);

      // 4 Recessed tapered natural oak designer legs
      [
        [-0.88, -0.92],
        [0.88, -0.92],
        [-0.88, 0.92],
        [0.88, 0.92],
      ].forEach(([lx, lz], i) => {
        const leg = MeshBuilder.CreateCylinder(
          `bed_leg_${i}`,
          { height: 0.14, diameterTop: 0.075, diameterBottom: 0.05, tessellation: 10 },
          this.scene
        );
        leg.position.set(lx, 0.07, lz);
        register(leg, oakMat);
      });

      // Wide low-slung soft-beveled upholstered platform frame
      const platform = MeshBuilder.CreateBox('bed_platform', { width: 2.14, height: 0.22, depth: 2.24 }, this.scene);
      platform.position.set(0, 0.24, 0.0);
      register(platform, frameFabricMat);

      // Soft rounded side rails & front bolster trim for authentic Dimanche soft-edge silhouette
      [-1.07, 1.07].forEach((rx, i) => {
        const rail = MeshBuilder.CreateCapsule(
          `bed_side_rail_${i}`,
          { radius: 0.11, height: 2.22, tessellation: 10 },
          this.scene
        );
        rail.rotation.x = Math.PI * 0.5;
        rail.position.set(rx, 0.24, 0.0);
        register(rail, frameFabricMat);
      });
      const footRail = MeshBuilder.CreateCapsule(
        'bed_foot_rail',
        { radius: 0.11, height: 2.14, tessellation: 10 },
        this.scene
      );
      footRail.rotation.z = Math.PI * 0.5;
      footRail.position.set(0, 0.24, 1.12);
      register(footRail, frameFabricMat);

      // Iconic Dimanche low twin-pillow reclined upholstered headboard (no oversized wall panel!)
      const headBack = MeshBuilder.CreateBox('bed_head_back', { width: 2.18, height: 0.72, depth: 0.1 }, this.scene);
      headBack.position.set(0, 0.62, -1.07);
      headBack.rotation.x = -0.09;
      register(headBack, frameFabricMat);

      [-0.53, 0.53].forEach((hx, i) => {
        const headPad = MeshBuilder.CreateCapsule(
          `bed_head_cushion_${i}`,
          { radius: 0.29, height: 1.0, tessellation: 12 },
          this.scene
        );
        headPad.rotation.z = Math.PI * 0.5;
        headPad.scaling.set(0.95, 1.0, 0.34);
        headPad.position.set(hx, 0.68, -0.97);
        headPad.rotation.x = -0.14;
        register(headPad, frameFabricMat);
      });

      // Clean low-poly plush mattress
      const mattress = MeshBuilder.CreateBox('bed_mattress', { width: 1.94, height: 0.26, depth: 2.04 }, this.scene);
      mattress.position.set(0, 0.46, 0.04);
      register(mattress, linenWhiteMat);

      // Soft draped low-poly duvet with natural top curve & subtle side folds
      const duvetMain = MeshBuilder.CreateBox('bed_duvet_main', { width: 2.02, height: 0.12, depth: 1.56 }, this.scene);
      duvetMain.position.set(0, 0.6, 0.28);
      register(duvetMain, duvetFoldMat);

      const duvetTopRoll = MeshBuilder.CreateCapsule(
        'bed_duvet_roll',
        { radius: 0.085, height: 2.02, tessellation: 10 },
        this.scene
      );
      duvetTopRoll.rotation.z = Math.PI * 0.5;
      duvetTopRoll.position.set(0, 0.62, -0.49);
      register(duvetTopRoll, linenWhiteMat);

      // Folded textured designer bed runner across the foot
      const throwRunner = MeshBuilder.CreateBox('bed_throw', { width: 2.08, height: 0.08, depth: 0.56 }, this.scene);
      throwRunner.position.set(0, 0.65, 0.72);
      register(throwRunner, throwTaupeMat);

      // 2 Crisp sleeping pillows + 2 angled decorative front cushions
      [-0.48, 0.48].forEach((px, idx) => {
        const p1 = MeshBuilder.CreateCapsule(
          `bed_p1_${idx}`,
          { radius: 0.14, height: 0.72, tessellation: 10 },
          this.scene
        );
        p1.rotation.z = Math.PI * 0.5;
        p1.rotation.x = -0.28;
        p1.scaling.z = 0.55;
        p1.position.set(px, 0.71, -0.78);
        register(p1, linenWhiteMat);

        const p2 = MeshBuilder.CreateCapsule(
          `bed_p2_${idx}`,
          { radius: 0.115, height: 0.52, tessellation: 10 },
          this.scene
        );
        p2.rotation.z = Math.PI * 0.5;
        p2.rotation.x = -0.36;
        p2.scaling.z = 0.52;
        p2.position.set(px * 0.85, 0.69, -0.58);
        register(p2, cushionMat);
      });

      // Compact Minimalist Oak Bedside Tables (tight 2.95m total footprint, fits cleanly in all bedrooms!)
      [-1.34, 1.34].forEach((nx, idx) => {
        const stand = MeshBuilder.CreateBox(`bed_stand_${idx}`, { width: 0.42, height: 0.36, depth: 0.4 }, this.scene);
        stand.position.set(nx, 0.24, -0.82);
        register(stand, oakMat);

        const top = MeshBuilder.CreateBox(`bed_stand_top_${idx}`, { width: 0.44, height: 0.024, depth: 0.42 }, this.scene);
        top.position.set(nx, 0.432, -0.82);
        register(top, marbleMat);
      });
    } else if (id === 'aaa_nextgen_potplant') {
      // Triple-AAA Next-Gen Sculpted Interior Fiddle-Leaf / Monstera Potplant!
      const potMat = makeFlatMat('ribbedCeramicPot', '#e4dfd6', 0.58, 0.02);
      const soilMat = makeFlatMat('organicMulch', '#291f17', 0.96, 0.0);
      const stemMat = makeFlatMat('plantWoodyStem', '#4a3d2b', 0.88, 0.0);
      const leafGlossMat = makeFlatMat('fiddleLeafGloss', '#1f4d22', 0.28, 0.02);
      const leafFreshMat = makeFlatMat('fiddleLeafFresh', '#2d632a', 0.32, 0.02);

      // Fluted ribbed designer planter pot (tapered body + vertical sculptural flutes + brass collar)
      const potCore = MeshBuilder.CreateCylinder(
        'pot_core',
        { height: 0.54, diameterTop: 0.48, diameterBottom: 0.34, tessellation: 24 },
        this.scene
      );
      potCore.position.y = 0.27;
      register(potCore, potMat);

      for (let r = 0; r < 18; r++) {
        const ang = (r / 18) * Math.PI * 2;
        const rib = MeshBuilder.CreateCylinder(
          `pot_rib_${r}`,
          { height: 0.5, diameterTop: 0.042, diameterBottom: 0.032, tessellation: 6 },
          this.scene
        );
        rib.position.set(Math.cos(ang) * 0.2, 0.27, Math.sin(ang) * 0.2);
        rib.rotation.z = -Math.cos(ang) * 0.12;
        rib.rotation.x = Math.sin(ang) * 0.12;
        register(rib, potMat);
      }

      const rim = MeshBuilder.CreateTorus('pot_brass_rim', { diameter: 0.46, thickness: 0.024, tessellation: 24 }, this.scene);
      rim.position.y = 0.535;
      register(rim, bronzeMat);

      const soil = MeshBuilder.CreateCylinder('pot_soil', { height: 0.05, diameter: 0.44, tessellation: 18 }, this.scene);
      soil.position.y = 0.51;
      register(soil, soilMat);

      // 5 Graceful Organic Spreading Stems + 30 Individually Angled Glossy Botanical Leaves!
      const stems: Array<{ yaw: number; lean: number; h: number }> = [
        { yaw: 0.2, lean: 0.12, h: 1.55 },
        { yaw: 1.45, lean: 0.22, h: 1.32 },
        { yaw: 2.7, lean: 0.2, h: 1.44 },
        { yaw: 4.0, lean: 0.25, h: 1.18 },
        { yaw: 5.2, lean: 0.18, h: 1.36 },
      ];

      stems.forEach((st, sIdx) => {
        const branchHolder = new TransformNode(`plant_stem_${sIdx}`, this.scene);
        branchHolder.position.set(Math.cos(st.yaw) * 0.04, 0.52, Math.sin(st.yaw) * 0.04);
        branchHolder.rotation.y = st.yaw;
        branchHolder.rotation.z = -st.lean;
        branchHolder.parent = parent;

        const stalk = MeshBuilder.CreateCylinder(
          `stalk_${sIdx}`,
          { height: st.h, diameterTop: 0.016, diameterBottom: 0.036, tessellation: 8 },
          this.scene
        );
        stalk.position.y = st.h * 0.5;
        stalk.material = stemMat;
        stalk.parent = branchHolder;
        stalk.metadata = { furnitureUid: uid, label };
        this.shadowGen.addShadowCaster(stalk, false);
        out.push(stalk);

        // 6 broad arched fiddle-leaves spiraling up each stem!
        for (let lf = 0; lf < 6; lf++) {
          const frac = 0.34 + (lf / 5) * 0.66;
          const leafYaw = lf * 2.39996 + sIdx * 1.1; // Golden angle phyllotaxis!
          const leafPivot = new TransformNode(`leaf_piv_${sIdx}_${lf}`, this.scene);
          leafPivot.position.y = st.h * frac;
          leafPivot.rotation.y = leafYaw;
          leafPivot.parent = branchHolder;

          const leafSize = 0.22 + (1 - Math.abs(frac - 0.72)) * 0.14;
          const blade = MeshBuilder.CreateDisc(
            `leaf_blade_${sIdx}_${lf}`,
            { radius: leafSize, tessellation: 12 },
            this.scene
          );
          blade.scaling.set(0.68, 1.35, 1.0);
          blade.rotation.x = Math.PI * 0.34 + (1 - frac) * 0.35;
          blade.position.set(0, 0.06, leafSize * 0.85);
          blade.material = lf >= 4 ? leafFreshMat : leafGlossMat;
          (blade.material as PBRMaterial).backFaceCulling = false;
          blade.parent = leafPivot;
          blade.receiveShadows = true;
          blade.metadata = { furnitureUid: uid, label };
          this.shadowGen.addShadowCaster(blade, false);
          out.push(blade);
        }
      });
    } else if (id === 'aaa_oled_wall_tv') {
      // Next-Gen 85" Frameless 4K OLED Smart TV mapped with OUR actual Archviz reference render!
      const refTex = new Texture('/assets/textures/tv_screens/archviz_tv_1.jpg', this.scene);
      refTex.anisotropicFilteringLevel = 8;
      const screenMat = new PBRMaterial(`oledRefScreen_${uid}`, this.scene);
      screenMat.albedoTexture = refTex;
      screenMat.albedoColor = Color3.White();
      screenMat.emissiveTexture = refTex;
      screenMat.emissiveColor = Color3.White();
      screenMat.emissiveIntensity = 0.85;
      screenMat.roughness = 0.06;
      screenMat.metallic = 0.04;
      screenMat.clearCoat.isEnabled = true;
      screenMat.clearCoat.intensity = 0.9;
      screenMat.clearCoat.roughness = 0.04;

      const biasHaloMat = makeFlatMat('tvBiasHalo', '#ffdfa8', 0.2, 0.0, '#ffd28e', 1.6);

      const consoleUnit = MeshBuilder.CreateBox('tv_console', { width: 2.8, height: 0.42, depth: 0.48 }, this.scene);
      consoleUnit.position.set(0, 0.34, 0.14);
      register(consoleUnit, oakMat);

      const consoleTop = MeshBuilder.CreateBox('tv_console_top', { width: 2.84, height: 0.03, depth: 0.5 }, this.scene);
      consoleTop.position.set(0, 0.565, 0.14);
      register(consoleTop, marbleMat);

      // Soundbar on floating media console
      const soundbar = MeshBuilder.CreateBox('tv_soundbar', { width: 1.25, height: 0.07, depth: 0.11 }, this.scene);
      soundbar.position.set(0, 0.615, 0.12);
      register(soundbar, slateMat);

      // Subtle warm ambient wall bias-light halo behind OLED panel
      const halo = MeshBuilder.CreateBox('tv_bias_halo', { width: 1.82, height: 0.98, depth: 0.014 }, this.scene);
      halo.position.set(0, 1.46, -0.022);
      register(halo, biasHaloMat);

      // Ultra-slim metallic chamfered OLED chassis
      const bezel = MeshBuilder.CreateBox('tv_bezel', { width: 1.94, height: 1.11, depth: 0.026 }, this.scene);
      bezel.position.set(0, 1.46, 0);
      register(bezel, slateMat);

      // Pure front-facing OLED Display Plane so our reference image maps cleanly upright with zero box-wrap distortion!
      const panel = MeshBuilder.CreatePlane('tv_screen', { width: 1.9, height: 1.07 }, this.scene);
      panel.position.set(0, 1.46, 0.016);
      panel.rotation.y = Math.PI; // Faces +Z cleanly in Babylon right-handed plane orientation
      register(panel, screenMat);
    } else if (id === 'aaa_laptop_pro') {
      // Sleek Brushed Aluminum Pro Laptop with Glowing Archviz UI
      const alumMat = makeFlatMat('laptopAlum', '#c9cfd8', 0.24, 0.85);
      const screenMat = this.createScreenDisplayMaterial('ARCHVIZ CAD', '#38bdf8', uid);

      const base = MeshBuilder.CreateBox('lap_base', { width: 0.36, height: 0.014, depth: 0.24 }, this.scene);
      base.position.set(0, 0.007, 0);
      register(base, alumMat);

      const lid = MeshBuilder.CreateBox('lap_lid', { width: 0.36, height: 0.23, depth: 0.009 }, this.scene);
      lid.position.set(0, 0.118, -0.13);
      lid.rotation.x = -0.22;
      register(lid, alumMat);

      const scr = MeshBuilder.CreateBox('lap_screen', { width: 0.34, height: 0.21, depth: 0.004 }, this.scene);
      scr.position.set(0, 0.118, -0.123);
      scr.rotation.x = -0.22;
      register(scr, screenMat);
    } else if (id === 'aaa_corporate_videowall') {
      // 140" Corporate Boardroom LED Presentation Screen mapped with OUR corporate reference render!
      const refTex = new Texture('/assets/textures/tv_screens/archviz_tv_2.jpg', this.scene);
      refTex.anisotropicFilteringLevel = 8;
      const screenMat = new PBRMaterial(`vwRefScreen_${uid}`, this.scene);
      screenMat.albedoTexture = refTex;
      screenMat.albedoColor = Color3.White();
      screenMat.emissiveTexture = refTex;
      screenMat.emissiveColor = Color3.White();
      screenMat.emissiveIntensity = 0.85;
      screenMat.roughness = 0.08;
      screenMat.metallic = 0.04;

      const frame = MeshBuilder.CreateBox('vw_frame', { width: 3.4, height: 1.92, depth: 0.06 }, this.scene);
      frame.position.set(0, 1.85, 0);
      register(frame, slateMat);

      const display = MeshBuilder.CreatePlane('vw_screen', { width: 3.32, height: 1.84 }, this.scene);
      display.position.set(0, 1.85, 0.034);
      display.rotation.y = Math.PI;
      register(display, screenMat);

      const cred = MeshBuilder.CreateBox('vw_credenza', { width: 3.5, height: 0.58, depth: 0.52 }, this.scene);
      cred.position.set(0, 0.29, 0.22);
      register(cred, timberMat);
    } else if (id === 'aaa_french_door_fridge') {
      // Triple-AAA Brushed Stainless Steel French-Door Smart Refrigerator
      const steelMat = makeFlatMat('fridgeSteel', '#cfd5dc', 0.24, 0.88);
      const darkSteelMat = makeFlatMat('fridgeDark', '#242930', 0.32, 0.72);
      const ledMat = makeFlatMat('fridgeLed', '#7dd3fc', 0.1, 0.0, '#38bdf8', 2.0);

      const body = MeshBuilder.CreateBox('fridge_body', { width: 0.92, height: 1.88, depth: 0.74 }, this.scene);
      body.position.set(0, 0.94, 0);
      register(body, darkSteelMat);

      // Dual French upper doors
      [-0.228, 0.228].forEach((dx, i) => {
        const door = MeshBuilder.CreateBox(`fridge_door_${i}`, { width: 0.448, height: 1.24, depth: 0.048 }, this.scene);
        door.position.set(dx, 1.24, 0.394);
        register(door, steelMat);

        const handle = MeshBuilder.CreateCylinder(`fridge_handle_${i}`, { height: 0.72, diameter: 0.022 }, this.scene);
        handle.position.set(dx + (i === 0 ? 0.175 : -0.175), 1.22, 0.44);
        register(handle, bronzeMat);
      });

      // Lower pull-out freezer drawer
      const freezer = MeshBuilder.CreateBox('fridge_freezer', { width: 0.91, height: 0.58, depth: 0.05 }, this.scene);
      freezer.position.set(0, 0.31, 0.395);
      register(freezer, steelMat);

      const fHandle = MeshBuilder.CreateCylinder('fridge_fhandle', { height: 0.68, diameter: 0.022 }, this.scene);
      fHandle.rotation.z = Math.PI * 0.5;
      fHandle.position.set(0, 0.52, 0.44);
      register(fHandle, bronzeMat);

      // Recessed water/ice dispenser alcove + subtle smart LED status strip
      const alcove = MeshBuilder.CreateBox('fridge_disp', { width: 0.19, height: 0.32, depth: 0.03 }, this.scene);
      alcove.position.set(-0.23, 1.28, 0.415);
      register(alcove, darkSteelMat);

      const led = MeshBuilder.CreateBox('fridge_led', { width: 0.14, height: 0.03, depth: 0.01 }, this.scene);
      led.position.set(-0.23, 1.4, 0.432);
      register(led, ledMat);
    } else if (id === 'aaa_espresso_bar') {
      // Sleek Chrome & Matte Black Italian Espresso Machine
      const chromeMat = makeFlatMat('espChrome', '#dde3ea', 0.14, 0.94);
      const base = MeshBuilder.CreateBox('esp_base', { width: 0.36, height: 0.05, depth: 0.34 }, this.scene);
      base.position.set(0, 0.025, 0);
      register(base, slateMat);

      const tower = MeshBuilder.CreateBox('esp_tower', { width: 0.34, height: 0.38, depth: 0.22 }, this.scene);
      tower.position.set(0, 0.24, -0.05);
      register(tower, chromeMat);

      const head = MeshBuilder.CreateBox('esp_head', { width: 0.32, height: 0.12, depth: 0.12 }, this.scene);
      head.position.set(0, 0.37, 0.1);
      register(head, chromeMat);

      const portafilter = MeshBuilder.CreateCylinder('esp_pf', { height: 0.14, diameter: 0.055 }, this.scene);
      portafilter.position.set(0, 0.26, 0.11);
      register(portafilter, bronzeMat);
    } else if (id === 'aaa_ripple_curtains') {
      // Next-Gen Sculpted Ripple-Fold Floor-to-Ceiling Architectural Linen Curtains + Bronze Track Rail!
      const linenDrapeMat = makeFlatMat('rippleLinenDrape', '#efeae1', 0.92, 0.0);
      linenDrapeMat.backFaceCulling = false;
      linenDrapeMat.twoSidedLighting = true;

      const sheerMat = makeFlatMat('rippleSheerVoile', '#f7f5f0', 0.85, 0.0);
      sheerMat.alpha = 0.36;
      sheerMat.backFaceCulling = false;

      const spanW = 3.4;
      const height = 3.05;

      // Brushed bronze ceiling track rail
      const rail = MeshBuilder.CreateBox('curtain_track_rail', { width: spanW, height: 0.045, depth: 0.075 }, this.scene);
      rail.position.set(0, height + 0.02, 0);
      register(rail, bronzeMat);

      // Build two rich organic sine-pleated side drapery panels using CreateRibbon!
      const buildDrapePanel = (name: string, xStart: number, xEnd: number, folds: number) => {
        const cols = 30;
        const rows = 8;
        const paths: Vector3[][] = [];
        for (let r = 0; r <= rows; r++) {
          const v = r / rows;
          const y = height * (1 - v);
          const rowPts: Vector3[] = [];
          for (let c = 0; c <= cols; c++) {
            const u = c / cols;
            const x = xStart + (xEnd - xStart) * u;
            // Gentle natural gravity flare at the bottom + deep architectural ripple-fold sine pleats!
            const amp = 0.075 + v * 0.03;
            const z = Math.sin(u * folds * Math.PI * 2) * amp + Math.sin(v * Math.PI) * 0.02;
            rowPts.push(new Vector3(x, y, z));
          }
          paths.push(rowPts);
        }
        const rib = MeshBuilder.CreateRibbon(name, { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
        register(rib, linenDrapeMat);
      };

      buildDrapePanel('curtain_panel_L', -spanW * 0.5, -spanW * 0.5 + 0.88, 5);
      buildDrapePanel('curtain_panel_R', spanW * 0.5 - 0.88, spanW * 0.5, 5);

      // Subtle inner translucent sheer voile framing the light
      const sheer = MeshBuilder.CreatePlane('curtain_inner_sheer', { width: spanW - 1.4, height: height - 0.06 }, this.scene);
      sheer.position.set(0, height * 0.5, -0.045);
      register(sheer, sheerMat);
    } else if (id === 'aaa_cantilever_umbrella') {
      // Next-Gen Architectural Cantilever Patio Umbrella (Weighted Slate Base + Offset Mast + 8 Ribs + Octagonal Cream Canopy!)
      const canvasMat = makeFlatMat('umbrellaCanvas', '#f2ede2', 0.88, 0.0);
      canvasMat.backFaceCulling = false;
      canvasMat.twoSidedLighting = true;

      // Weighted honed-slate cross base
      const baseSlab = MeshBuilder.CreateBox('umb_base', { width: 0.82, height: 0.09, depth: 0.82 }, this.scene);
      baseSlab.position.set(-1.35, 0.045, 0);
      register(baseSlab, slateMat);

      // Offset charcoal aluminum vertical mast
      const mast = MeshBuilder.CreateBox('umb_mast', { width: 0.09, height: 2.68, depth: 0.09 }, this.scene);
      mast.position.set(-1.35, 1.38, 0);
      register(mast, slateMat);

      // Diagonal cantilever support arm extending over outdoor dining table!
      const boom = MeshBuilder.CreateBox('umb_boom', { width: 1.52, height: 0.06, depth: 0.06 }, this.scene);
      boom.position.set(-0.66, 2.48, 0);
      boom.rotation.z = 0.24;
      register(boom, slateMat);

      const brace = MeshBuilder.CreateBox('umb_brace', { width: 0.95, height: 0.04, depth: 0.04 }, this.scene);
      brace.position.set(-0.98, 2.15, 0);
      brace.rotation.z = 0.62;
      register(brace, bronzeMat);

      // Tensioned Octagonal Architectural Cream-Linen Canopy + Vent Cap!
      const canopy = MeshBuilder.CreateCylinder(
        'umb_canopy',
        { height: 0.44, diameterTop: 0.35, diameterBottom: 3.15, tessellation: 8 },
        this.scene
      );
      canopy.position.set(0, 2.52, 0);
      register(canopy, canvasMat);

      const ventCap = MeshBuilder.CreateCylinder(
        'umb_vent',
        { height: 0.14, diameterTop: 0.08, diameterBottom: 0.72, tessellation: 8 },
        this.scene
      );
      ventCap.position.set(0, 2.76, 0);
      register(ventCap, canvasMat);

      // 8 structural radial underside ribs
      for (let r = 0; r < 8; r++) {
        const ang = (r / 8) * Math.PI * 2;
        const rib = MeshBuilder.CreateBox(`umb_rib_${r}`, { width: 1.52, height: 0.025, depth: 0.025 }, this.scene);
        rib.position.set(Math.cos(ang) * 0.74, 2.48, Math.sin(ang) * 0.74);
        rib.rotation.y = -ang;
        rib.rotation.z = -0.22;
        register(rib, slateMat);
      }
    } else if (id === 'aaa_archviz_person_male') {
      // Posed Optimized 1.80m Archviz 3D Person (HumanAlloy Style: crisp white rolled-sleeve linen shirt, tailored grey shorts, relaxed stance!)
      const skinMat = makeFlatMat('personSkin', '#d9aa8a', 0.62, 0.0);
      const shirtMat = makeFlatMat('personWhiteShirt', '#f3f4f6', 0.88, 0.0);
      const shortsMat = makeFlatMat('personGreyShorts', '#8d96a2', 0.85, 0.0);
      const hairMat = makeFlatMat('personHair', '#2b1e16', 0.78, 0.0);
      const sandalMat = makeFlatMat('personSandal', '#3a2a1e', 0.68, 0.0);

      // Relaxed stance legs & sandals (slight natural contrapposto!)
      [-0.11, 0.115].forEach((lx, i) => {
        const sandal = MeshBuilder.CreateBox(`p_sandal_${i}`, { width: 0.1, height: 0.032, depth: 0.25 }, this.scene);
        sandal.position.set(lx, 0.016, i === 0 ? 0.04 : 0.02);
        sandal.rotation.y = i === 0 ? -0.14 : 0.16;
        register(sandal, sandalMat);

        const foot = MeshBuilder.CreateCapsule(`p_foot_${i}`, { radius: 0.042, height: 0.18, tessellation: 10 }, this.scene);
        foot.rotation.x = Math.PI * 0.5;
        foot.position.set(lx, 0.05, i === 0 ? 0.05 : 0.03);
        register(foot, skinMat);

        const calf = MeshBuilder.CreateCylinder(`p_calf_${i}`, { height: 0.44, diameterTop: 0.115, diameterBottom: 0.072, tessellation: 12 }, this.scene);
        calf.position.set(lx, 0.28, 0);
        register(calf, skinMat);

        const knee = MeshBuilder.CreateSphere(`p_knee_${i}`, { diameter: 0.115, segments: 10 }, this.scene);
        knee.position.set(lx, 0.5, 0.008);
        register(knee, skinMat);

        const thighShort = MeshBuilder.CreateCylinder(`p_shortLeg_${i}`, { height: 0.34, diameterTop: 0.175, diameterBottom: 0.145, tessellation: 14 }, this.scene);
        thighShort.position.set(lx * 0.92, 0.68, 0);
        register(thighShort, shortsMat);
      });

      // Tailored grey shorts hip block
      const hips = MeshBuilder.CreateCylinder('p_hips', { height: 0.22, diameterTop: 0.34, diameterBottom: 0.35, tessellation: 16 }, this.scene);
      hips.scaling.z = 0.68;
      hips.position.set(0, 0.88, 0);
      register(hips, shortsMat);

      // Crisp untucked white linen button-down shirt torso (smooth organic taper!)
      const shirtBody = MeshBuilder.CreateCylinder('p_shirtBody', { height: 0.58, diameterTop: 0.42, diameterBottom: 0.37, tessellation: 18 }, this.scene);
      shirtBody.scaling.z = 0.62;
      shirtBody.position.set(0, 1.18, 0);
      register(shirtBody, shirtMat);

      const shoulders = MeshBuilder.CreateCapsule('p_shoulders', { radius: 0.115, height: 0.46, tessellation: 14 }, this.scene);
      shoulders.rotation.z = Math.PI * 0.5;
      shoulders.position.set(0, 1.42, 0);
      register(shoulders, shirtMat);

      // Open collared neckline + neck
      const collar = MeshBuilder.CreateTorus('p_collar', { diameter: 0.16, thickness: 0.032, tessellation: 16 }, this.scene);
      collar.position.set(0, 1.5, 0.005);
      register(collar, shirtMat);

      const neck = MeshBuilder.CreateCylinder('p_neck', { height: 0.12, diameterTop: 0.098, diameterBottom: 0.112, tessellation: 12 }, this.scene);
      neck.position.set(0, 1.55, 0.005);
      register(neck, skinMat);

      // Sculpted head + styled short dark hair + neat beard matching HumanAlloy ref
      const head = MeshBuilder.CreateSphere('p_head', { diameterX: 0.17, diameterY: 0.225, diameterZ: 0.195, segments: 16 }, this.scene);
      head.position.set(0, 1.69, 0.012);
      register(head, skinMat);

      const hairTop = MeshBuilder.CreateSphere('p_hairTop', { diameterX: 0.178, diameterY: 0.13, diameterZ: 0.205, segments: 14 }, this.scene);
      hairTop.position.set(0, 1.755, -0.005);
      register(hairTop, hairMat);

      const beard = MeshBuilder.CreateSphere('p_beard', { diameterX: 0.145, diameterY: 0.095, diameterZ: 0.155, segments: 12 }, this.scene);
      beard.position.set(0, 1.625, 0.035);
      register(beard, hairMat);

      // Relaxed rolled-sleeve arms & hands clasped gently in front of waist!
      [-1, 1].forEach((side, i) => {
        const upperArm = MeshBuilder.CreateCylinder(`p_uArm_${i}`, { height: 0.28, diameterTop: 0.115, diameterBottom: 0.098, tessellation: 12 }, this.scene);
        upperArm.position.set(side * 0.22, 1.29, 0.02);
        upperArm.rotation.z = side * 0.14;
        upperArm.rotation.x = -0.18;
        register(upperArm, shirtMat);

        const cuff = MeshBuilder.CreateTorus(`p_cuff_${i}`, { diameter: 0.095, thickness: 0.02, tessellation: 12 }, this.scene);
        cuff.position.set(side * 0.24, 1.15, 0.045);
        register(cuff, shirtMat);

        const forearm = MeshBuilder.CreateCylinder(`p_fArm_${i}`, { height: 0.28, diameterTop: 0.078, diameterBottom: 0.062, tessellation: 12 }, this.scene);
        forearm.position.set(side * 0.15, 1.03, 0.115);
        forearm.rotation.z = -side * 0.62;
        forearm.rotation.x = -0.52;
        register(forearm, skinMat);

        const hand = MeshBuilder.CreateSphere(`p_hand_${i}`, { diameter: 0.078, segments: 10 }, this.scene);
        hand.position.set(side * 0.04, 0.94, 0.165);
        register(hand, skinMat);
      });
    } else if (id === 'aaa_exec_boardroom_table') {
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
      const screenMat = this.createScreenDisplayMaterial('EXECUTIVE WORKSTATION', '#38bdf8', uid);
      const top = MeshBuilder.CreateBox('desk_top', { width: 2.0, height: 0.06, depth: 0.92 }, this.scene);
      top.position.set(0, 0.75, 0);
      register(top, oakMat);

      const credenza = MeshBuilder.CreateBox('desk_return', { width: 0.55, height: 0.72, depth: 0.86 }, this.scene);
      credenza.position.set(0.7, 0.36, 0);
      register(credenza, slateMat);

      const leg = MeshBuilder.CreateBox('desk_leg', { width: 0.06, height: 0.72, depth: 0.84 }, this.scene);
      leg.position.set(-0.92, 0.36, 0);
      register(leg, bronzeMat);

      const monStand = MeshBuilder.CreateBox('mon_stand', { width: 0.08, height: 0.24, depth: 0.14 }, this.scene);
      monStand.position.set(-0.15, 0.9, -0.24);
      register(monStand, bronzeMat);

      const monitor = MeshBuilder.CreateBox('mon_panel', { width: 0.92, height: 0.4, depth: 0.03 }, this.scene);
      monitor.position.set(-0.15, 1.09, -0.2);
      register(monitor, screenMat);
    }

    return out;
  }

  public registerRemoteWarehouseModel(
    id: string,
    name: string,
    category: string,
    rootUrl: string,
    fileName: string,
    thumb: string
  ): ModelLibraryItem {
    const existing = this.models.find((m) => m.id === id);
    if (existing) return existing;
    const item: ModelLibraryItem = { id, name, category, rootUrl, fileName, thumb, defaultScale: 1.0 };
    this.models.push(item);
    return item;
  }

  public registerRemoteBlenderModel(url: string, name: string): ModelLibraryItem {
    const id = `blender_${Date.now()}`;
    const lastSlash = url.lastIndexOf('/');
    const rootUrl = lastSlash >= 0 ? url.slice(0, lastSlash + 1) : '/';
    const fileName = lastSlash >= 0 ? url.slice(lastSlash + 1) : url;
    const item: ModelLibraryItem = {
      id,
      name: `${name} (Blender)`,
      category: 'Living',
      rootUrl,
      fileName,
      thumb: '/assets/textures/arch_concrete/diffuse.jpg',
      defaultScale: 1.0,
    };
    this.models.unshift(item);
    return item;
  }

  public async importCustomModelFile(
    file: File,
    dropPos: Vector3,
    storey = 0,
    storeyHeightM = 3.55
  ): Promise<PlacedFurnitureItem> {
    const ext = file.name.toLowerCase().endsWith('.obj')
      ? '.obj'
      : file.name.toLowerCase().endsWith('.gltf')
      ? '.gltf'
      : '.glb';
    const url = URL.createObjectURL(file);
    const uid = `custom_${Date.now()}`;
    const container = new TransformNode(uid, this.scene);
    container.parent = this.furnitureParent;
    container.metadata = { furnitureUid: uid, label: file.name };

    try {
      const result = await SceneLoader.ImportMeshAsync('', '', url, this.scene, undefined, ext);
      for (const m of result.meshes) {
        if (!m.parent) m.parent = container;
        m.receiveShadows = true;
        m.isPickable = true;
        m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: file.name };
        if (m.material instanceof PBRMaterial) {
          sanitizeLeafMaterial(this.scene, m.material, false);
        }
        this.shadowGen.addShadowCaster(m, true);
      }
      container.computeWorldMatrix(true);
      const rawBounds = container.getHierarchyBoundingVectors(true);
      const rawSize = rawBounds.max.subtract(rawBounds.min);
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
      // Guard against cm/mm exported SketchUp/Sketchfab/Megascans meshes (e.g. 200m giant or 0.02m tiny!)
      if (maxDim > 18.0) {
        container.scaling.setAll(2.2 / maxDim);
      } else if (maxDim > 0.0001 && maxDim < 0.12) {
        container.scaling.setAll(1.2 / maxDim);
      }
      container.computeWorldMatrix(true);
      const bounds = container.getHierarchyBoundingVectors(true);
      const yOffset = dropPos.y - (Number.isFinite(bounds.min.y) ? bounds.min.y : 0);
      container.position.set(dropPos.x, yOffset, dropPos.z);

      const item: PlacedFurnitureItem = {
        uid,
        modelId: 'custom',
        name: file.name.replace(/\.[^.]+$/, ''),
        category: 'Imported',
        storey,
        baseLocalY: yOffset - storey * storeyHeightM,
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

  public syncFurnitureForStoreyFilter(
    activeStorey: number | 'all',
    exploded: boolean,
    storeyHeightM: number
  ): void {
    const gap = exploded ? 2.6 : 0;
    for (const item of this.placedModels) {
      const show = item.visible && (activeStorey === 'all' || item.storey <= activeStorey);
      item.root.setEnabled(show);
      const targetFloorY = item.storey * (storeyHeightM + gap);
      item.root.position.y = targetFloorY + item.baseLocalY;
    }
  }

  public async stageForBlueprint(blueprintId: string, storeyHeightM: number): Promise<void> {
    this.clearPlacedFurniture();

    interface StageEntry {
      id: string;
      pos: [number, number, number];
      rot: number;
      scale?: number;
      s?: number;
      tag?: string;
      onTopOf?: string;
      dx?: number;
      dz?: number;
    }

    const list: StageEntry[] = [];

    if (blueprintId === 'villa-verano-3bed') {
      list.push(
        // Great Room — Next-Gen OLED TV (with our ref render!), Sofa, Curtains (ZERO auto-placed plants/foliage!)
        { id: 'aaa_oled_wall_tv', pos: [-2.5, 0.09, -0.35], rot: 0, scale: 0.92, s: 0 },
        { id: 'sofa_02', pos: [-2.5, 0.09, 3.3], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-2.5, 0.09, 1.85], rot: 0, scale: 1.0, s: 0, tag: 'v3_coffee' },
        { id: 'classic_laptop', pos: [-2.5, 0.5, 1.85], rot: 0.4, scale: 1.0, s: 0, onTopOf: 'v3_coffee', dx: 0.15, dz: 0.0 },
        { id: 'mid_century_lounge_chair', pos: [-5.4, 0.09, 2.2], rot: Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'modern_arm_chair_01', pos: [0.3, 0.09, 2.2], rot: -Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'aaa_ripple_curtains', pos: [-3.2, 0.09, 5.72], rot: Math.PI, scale: 1.05, s: 0 },
        // Kitchen Appliances & Dining
        { id: 'aaa_french_door_fridge', pos: [3.65, 0.09, -0.45], rot: 0, scale: 1.0, s: 0 },
        { id: 'electric_stove', pos: [7.85, 0.09, -0.4], rot: 0, scale: 1.0, s: 0 },
        { id: 'vintage_microwave', pos: [5.0, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'aaa_espresso_bar', pos: [6.8, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'vintage_electric_kettle', pos: [6.0, 1.02, 1.85], rot: 0.4, scale: 1.0, s: 0 },
        { id: 'dining_table', pos: [5.8, 0.09, 4.05], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 3.55], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 4.55], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 3.55], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 4.55], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        // Outdoor Pool Patio: Dining Set + Cantilever Umbrella + 1 Posed Archviz 3D Person!
        { id: 'outdoor_table_chair_set_01', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_cantilever_umbrella', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_archviz_person_male', pos: [-1.6, 0.03, 8.3], rot: Math.PI * 0.85, scale: 1.0, s: 0 },
        // Bedrooms (User's Exact Dimanche Low-Poly Bed GLB!) & Executive Study
        { id: 'dimanche_bed', pos: [-5.5, 0.09, -4.9], rot: 0, scale: 1.0, s: 0 },
        { id: 'dimanche_bed', pos: [1.0, 0.09, -4.9], rot: 0, scale: 0.9, s: 0 },
        { id: 'metal_office_desk', pos: [6.5, 0.09, -4.6], rot: 0, scale: 1.0, s: 0, tag: 'v3_desk' },
        { id: 'dining_chair_02', pos: [6.5, 0.09, -3.7], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'classic_laptop', pos: [6.5, 0.8, -4.6], rot: Math.PI, scale: 1.0, s: 0, onTopOf: 'v3_desk', dx: -0.05, dz: 0.02 },
        { id: 'desk_lamp_arm_01', pos: [7.0, 0.8, -4.7], rot: -0.6, scale: 1.0, s: 0, onTopOf: 'v3_desk', dx: 0.52, dz: -0.18 }
      );
    } else if (blueprintId === 'steyn-4bed-double-storey') {
      const y1 = storeyHeightM + 0.09;
      list.push(
        // Ground Floor — Clean architectural layout with Appliances, Curtains, Umbrella, 1 Person & ZERO auto-foliage!
        { id: 'aaa_oled_wall_tv', pos: [-3.2, 0.09, -1.15], rot: 0, scale: 0.95, s: 0 },
        { id: 'sofa_02', pos: [-3.2, 0.09, 3.2], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-3.2, 0.09, 1.75], rot: 0, scale: 1.0, s: 0, tag: 'ds_coffee' },
        { id: 'classic_laptop', pos: [-3.2, 0.5, 1.75], rot: 0.3, scale: 1.0, s: 0, onTopOf: 'ds_coffee', dx: 0.14, dz: 0.0 },
        { id: 'mid_century_lounge_chair', pos: [-6.0, 0.09, 2.2], rot: Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'modern_arm_chair_01', pos: [-0.4, 0.09, 2.2], rot: -Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'aaa_ripple_curtains', pos: [-3.5, 0.09, 5.62], rot: Math.PI, scale: 1.02, s: 0 },
        // Kitchen Appliances & Dining
        { id: 'aaa_french_door_fridge', pos: [3.65, 0.09, -0.95], rot: 0, scale: 1.0, s: 0 },
        { id: 'electric_stove', pos: [7.85, 0.09, -0.9], rot: 0, scale: 1.0, s: 0 },
        { id: 'vintage_microwave', pos: [5.0, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'aaa_espresso_bar', pos: [6.8, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'vintage_electric_kettle', pos: [6.0, 1.02, 1.85], rot: 0.4, scale: 1.0, s: 0 },
        { id: 'dining_table', pos: [5.8, 0.09, 3.95], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 3.45], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 4.45], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 3.45], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 4.45], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        // Outdoor Patio: Dining Set + Cantilever Umbrella + 1 Posed Archviz 3D Person!
        { id: 'outdoor_table_chair_set_01', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_cantilever_umbrella', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_archviz_person_male', pos: [-1.4, 0.03, 8.2], rot: Math.PI * 0.85, scale: 1.0, s: 0 },
        // L0 Guest Suite (User's Exact Dimanche Bed!) & Executive Study
        { id: 'dimanche_bed', pos: [-5.2, 0.09, -4.8], rot: 0, scale: 0.92, s: 0 },
        { id: 'metal_office_desk', pos: [5.2, 0.09, -4.5], rot: 0, scale: 1.0, s: 0, tag: 'ds_desk' },
        { id: 'dining_chair_02', pos: [5.2, 0.09, -3.6], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'classic_laptop', pos: [5.2, 0.8, -4.5], rot: Math.PI, scale: 1.0, s: 0, onTopOf: 'ds_desk', dx: -0.05, dz: 0.02 },
        { id: 'desk_lamp_arm_01', pos: [5.7, 0.8, -4.6], rot: -0.5, scale: 1.0, s: 0, onTopOf: 'ds_desk', dx: 0.52, dz: -0.18 },
        // Level 1 Upper Floor (User's Exact Dimanche Beds + Master Curtains + Pyjama Lounge clear of Stairwell!)
        { id: 'dimanche_bed', pos: [-4.8, y1, 0.5], rot: 0, scale: 1.0, s: 1 },
        { id: 'aaa_ripple_curtains', pos: [-4.8, y1, 5.42], rot: Math.PI, scale: 0.98, s: 1 },
        { id: 'sofa_03', pos: [4.8, y1, 2.2], rot: Math.PI * 0.5, scale: 1.0, s: 1 },
        { id: 'modern_coffee_table_01', pos: [6.4, y1, 2.2], rot: Math.PI * 0.5, scale: 0.92, s: 1 },
        { id: 'aaa_oled_wall_tv', pos: [8.55, y1, 2.2], rot: -Math.PI * 0.5, scale: 0.9, s: 1 },
        { id: 'dimanche_bed', pos: [-4.5, y1, -4.8], rot: 0, scale: 0.92, s: 1 },
        { id: 'dimanche_bed', pos: [4.5, y1, -4.8], rot: 0, scale: 0.92, s: 1 }
      );
    } else if (blueprintId === 'metropolis-corporate-4storey') {
      const y1 = storeyHeightM + 0.09;
      const y2 = storeyHeightM * 2 + 0.09;
      const y3 = storeyHeightM * 3 + 0.09;
      list.push(
        // L0 Atrium Lobby — Corporate Lounge + Video Wall (Ref Render) + 1 Archviz Person (ZERO auto-foliage!)
        { id: 'sofa_02', pos: [-6.5, 0.09, 2.6], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'coffee_table_round_01', pos: [-4.6, 0.09, 2.6], rot: 0, scale: 1.0, s: 0 },
        { id: 'mid_century_lounge_chair', pos: [-2.8, 0.09, 2.6], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'aaa_corporate_videowall', pos: [-4.5, 0.09, -5.85], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_archviz_person_male', pos: [1.2, 0.09, 2.4], rot: -Math.PI * 0.35, scale: 1.0, s: 0 },
        // L1 Collaborative Tech Studio + Espresso Bar
        { id: 'metal_office_desk', pos: [-6.8, y1, 1.8], rot: 0, scale: 1.0, s: 1, tag: 'c1_deskA' },
        { id: 'classic_laptop', pos: [-6.8, y1 + 0.78, 1.8], rot: Math.PI, scale: 1.0, s: 1, onTopOf: 'c1_deskA', dx: -0.05, dz: 0.0 },
        { id: 'desk_lamp_arm_01', pos: [-6.3, y1 + 0.78, 1.6], rot: -0.5, scale: 1.0, s: 1, onTopOf: 'c1_deskA', dx: 0.52, dz: -0.18 },
        { id: 'dining_chair_02', pos: [-6.8, y1, 2.7], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'metal_office_desk', pos: [-2.4, y1, 1.8], rot: 0, scale: 1.0, s: 1, tag: 'c1_deskB' },
        { id: 'classic_laptop', pos: [-2.4, y1 + 0.78, 1.8], rot: Math.PI, scale: 1.0, s: 1, onTopOf: 'c1_deskB', dx: -0.05, dz: 0.0 },
        { id: 'dining_chair_02', pos: [-2.4, y1, 2.7], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'steel_frame_shelves_01', pos: [7.2, y1, -5.2], rot: 0, scale: 1.0, s: 1 },
        // L2 Executive Boardrooms & Video Wall
        { id: 'dining_table', pos: [-4.5, y2, 1.0], rot: 0, scale: 1.35, s: 2 },
        { id: 'dining_chair_02', pos: [-5.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-5.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'aaa_corporate_videowall', pos: [-4.5, y2, -5.85], rot: 0, scale: 1.05, s: 2 },
        // L3 Penthouse C-Suite & Sky Lounge
        { id: 'metal_office_desk', pos: [-5.5, y3, -1.5], rot: 0, scale: 1.08, s: 3, tag: 'c3_desk' },
        { id: 'classic_laptop', pos: [-5.5, y3 + 0.8, -1.5], rot: Math.PI, scale: 1.0, s: 3, onTopOf: 'c3_desk', dx: -0.05, dz: 0.0 },
        { id: 'dining_chair_02', pos: [-5.5, y3, -0.6], rot: Math.PI, scale: 1.0, s: 3 },
        { id: 'sofa_02', pos: [6.5, y3, 1.8], rot: Math.PI * 0.5, scale: 1.0, s: 3 },
        { id: 'modern_coffee_table_01', pos: [8.1, y3, 1.8], rot: Math.PI * 0.5, scale: 0.95, s: 3 },
        { id: 'aaa_oled_wall_tv', pos: [10.45, y3, 1.8], rot: -Math.PI * 0.5, scale: 0.95, s: 3 }
      );
    }

    // Pass 1: Spawn floor-standing items first so desks/tables expose their exact top surface bounds.max.y
    const floorItems = list.filter((e) => !e.onTopOf);
    const surfaceItems = list.filter((e) => !!e.onTopOf);
    const taggedBounds = new Map<string, { x: number; z: number; topY: number }>();

    await Promise.all(
      floorItems.map(async (p) => {
        const spawned = await this.spawnLibraryModel(
          p.id,
          new Vector3(p.pos[0], p.pos[1], p.pos[2]),
          p.rot,
          p.scale ?? 1.0,
          p.s ?? 0,
          storeyHeightM
        ).catch(() => null);
        if (spawned && p.tag) {
          spawned.root.computeWorldMatrix(true);
          const b = spawned.root.getHierarchyBoundingVectors(true);
          taggedBounds.set(p.tag, {
            x: p.pos[0],
            z: p.pos[2],
            topY: Number.isFinite(b.max.y) ? b.max.y + 0.002 : p.pos[1] + 0.74,
          });
        }
      })
    );

    // Pass 2: Spawn laptops & desk lamps flush on top of their supporting table/desk surface!
    await Promise.all(
      surfaceItems.map((p) => {
        const host = p.onTopOf ? taggedBounds.get(p.onTopOf) : undefined;
        const pos = host
          ? new Vector3(host.x + (p.dx ?? 0), host.topY, host.z + (p.dz ?? 0))
          : new Vector3(p.pos[0], p.pos[1], p.pos[2]);
        return this.spawnLibraryModel(p.id, pos, p.rot, p.scale ?? 1.0, p.s ?? 0, storeyHeightM).catch(() => null);
      })
    );
  }
}
