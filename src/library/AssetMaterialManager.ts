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
import { createUE5ArchitecturalGlassMaterial } from '../materials/UE5ThinGlassPlugin';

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
  skpPath?: string;
  pluginExtension?: string;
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

export interface InteractiveTvHandle {
  uid: string;
  label: string;
  root: TransformNode;
  screenMesh: Mesh;
  haloMesh: Mesh | null;
  onMat: PBRMaterial;
  offMat: PBRMaterial;
  isOn: boolean;
}

/**
 * Real-world metric max-dimension (meters) per library model ID so NO model
 * is ever miscaled across Residential or Corporate scenes.
 */
const TARGET_MAX_SPAN_M: Record<string, number> = {
  pf_date_palm_phoenix: 12.5,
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
  modern_smart_fridge: 1.82,
  modern_smart_washer: 0.96,
  electric_stove: 0.88,
  vintage_microwave: 0.52,
  vintage_electric_kettle: 0.28,
  archviz_person: 1.72,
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
  public interactiveTvs: InteractiveTvHandle[] = [];
  public furnitureParent: TransformNode;
  private brushedMetalTex: DynamicTexture | null = null;
  private whiteLinenDiffuseTex: DynamicTexture | null = null;
  private whiteLinenBumpTex: DynamicTexture | null = null;
  private deletedModelIds = new Set<string>();
  private deletedMaterialIds = new Set<string>();
  private stageGeneration = 0;

  private static readonly LS_DELETED_MODELS = 'archviz_deleted_library_models_v1';
  private static readonly LS_DELETED_MATERIALS = 'archviz_deleted_library_materials_v1';

  constructor(scene: Scene, shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.furnitureParent = new TransformNode('ArchvizFurnitureRoot', scene);
    this.loadDeletedLibraryPrefs();
    this.registerBaseMaterials();
  }

  private loadDeletedLibraryPrefs(): void {
    try {
      const mRaw = localStorage.getItem(AssetMaterialManager.LS_DELETED_MODELS);
      if (mRaw) {
        const arr = JSON.parse(mRaw);
        if (Array.isArray(arr)) arr.forEach((id) => typeof id === 'string' && this.deletedModelIds.add(id));
      }
      const matRaw = localStorage.getItem(AssetMaterialManager.LS_DELETED_MATERIALS);
      if (matRaw) {
        const arr = JSON.parse(matRaw);
        if (Array.isArray(arr)) arr.forEach((id) => typeof id === 'string' && this.deletedMaterialIds.add(id));
      }
    } catch {
      // Ignore storage errors
    }
  }

  private saveDeletedLibraryPrefs(): void {
    try {
      localStorage.setItem(
        AssetMaterialManager.LS_DELETED_MODELS,
        JSON.stringify(Array.from(this.deletedModelIds))
      );
      localStorage.setItem(
        AssetMaterialManager.LS_DELETED_MATERIALS,
        JSON.stringify(Array.from(this.deletedMaterialIds))
      );
    } catch {
      // Ignore storage errors
    }
  }

  public getVisibleModels(): ModelLibraryItem[] {
    return this.models.filter((m) => !this.deletedModelIds.has(m.id));
  }

  public getVisibleMaterials(): MaterialLibraryItem[] {
    return this.materials.filter((m) => !this.deletedMaterialIds.has(m.id));
  }

  public deleteLibraryModel(id: string): boolean {
    const exists = this.models.some((m) => m.id === id);
    if (!exists) return false;
    this.deletedModelIds.add(id);
    const cached = this.containerCache.get(id);
    if (cached) {
      try {
        cached.dispose();
      } catch {
        // ignore
      }
      this.containerCache.delete(id);
    }
    this.saveDeletedLibraryPrefs();
    return true;
  }

  public deleteLibraryMaterial(id: string): boolean {
    const exists = this.materials.some((m) => m.id === id);
    if (!exists) return false;
    this.deletedMaterialIds.add(id);
    this.saveDeletedLibraryPrefs();
    return true;
  }

  public getDeletedModelCount(): number {
    let count = 0;
    for (const m of this.models) {
      if (this.deletedModelIds.has(m.id)) count++;
    }
    return count;
  }

  public getDeletedMaterialCount(): number {
    let count = 0;
    for (const m of this.materials) {
      if (this.deletedMaterialIds.has(m.id)) count++;
    }
    return count;
  }

  public restoreDeletedModels(): number {
    const count = this.getDeletedModelCount();
    this.deletedModelIds.clear();
    this.saveDeletedLibraryPrefs();
    return count;
  }

  public restoreDeletedMaterials(): number {
    const count = this.getDeletedMaterialCount();
    this.deletedMaterialIds.clear();
    this.saveDeletedLibraryPrefs();
    return count;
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
        name: 'Calacatta White Porcelain Tile',
        category: 'Stone',
        diffuse: '/assets/textures/travertine_marble/diffuse.jpg',
        normal: '/assets/textures/travertine_marble/normal.jpg',
        roughness: '/assets/textures/travertine_marble/roughness.jpg',
        swatchColor: '#f3f2ee',
        metallic: 0.02,
        roughnessVal: 0.30,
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
        roughnessVal: 0.92,
      },
      {
        id: 'arch_concrete',
        name: 'Fair-Faced Concrete',
        category: 'Concrete',
        diffuse: '/assets/textures/arch_concrete/diffuse.jpg',
        normal: '/assets/textures/arch_concrete/normal.jpg',
        roughness: '/assets/textures/arch_concrete/roughness.jpg',
        swatchColor: '#9b9c9a',
        metallic: 0.02,
        roughnessVal: 0.72,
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
        roughnessVal: 0.78,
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
        roughnessVal: 0.80,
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
        roughnessVal: 0.98,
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
        roughnessVal: 0.98,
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
        roughnessVal: 0.98,
      },
      {
        id: 'pool_mosaic_teal',
        name: 'Deep Teal Pool Mosaic 2K',
        category: 'Exterior',
        diffuse: '/assets/textures/pool_mosaic_teal/diffuse.jpg',
        normal: '/assets/textures/pool_mosaic_teal/normal.jpg',
        roughness: '/assets/textures/pool_mosaic_teal/roughness.jpg',
        swatchColor: '#1f6f8b',
        metallic: 0.05,
        roughnessVal: 0.22,
      },
      {
        id: 'travertine_paver_2k',
        name: 'Travertine Outdoor Paver 2K',
        category: 'Stone',
        diffuse: '/assets/textures/travertine_paver_2k/diffuse.jpg',
        normal: '/assets/textures/travertine_paver_2k/normal.jpg',
        roughness: '/assets/textures/travertine_paver_2k/roughness.jpg',
        swatchColor: '#d9d0c1',
        metallic: 0.0,
        roughnessVal: 0.72,
      },
      {
        id: 'cedar_slats_2k',
        name: 'Warm Cedar Timber Slats 2K',
        category: 'Wood',
        diffuse: '/assets/textures/cedar_slats_2k/diffuse.jpg',
        normal: '/assets/textures/cedar_slats_2k/normal.jpg',
        roughness: '/assets/textures/cedar_slats_2k/roughness.jpg',
        swatchColor: '#a66b3c',
        metallic: 0.0,
        roughnessVal: 0.64,
      },
      {
        id: 'stacked_stone_2k',
        name: 'Dry-Stack Feature Stone 2K',
        category: 'Stone',
        diffuse: '/assets/textures/stacked_stone_2k/diffuse.jpg',
        normal: '/assets/textures/stacked_stone_2k/normal.jpg',
        roughness: '/assets/textures/stacked_stone_2k/roughness.jpg',
        swatchColor: '#9c9284',
        metallic: 0.0,
        roughnessVal: 0.86,
      },
      {
        id: 'anodized_black_metal',
        name: 'Anodized Black Window Metal 2K',
        category: 'Metal',
        diffuse: '/assets/textures/anodized_black_metal/diffuse.jpg',
        normal: '/assets/textures/anodized_black_metal/normal.jpg',
        roughness: '/assets/textures/anodized_black_metal/roughness.jpg',
        swatchColor: '#1e2228',
        metallic: 0.86,
        roughnessVal: 0.34,
      },
      {
        id: 'brushed_bronze',
        name: 'Brushed Bronze Metal',
        category: 'Metal',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#9c7e5b',
        metallic: 0.92,
        roughnessVal: 0.25,
      },
      {
        id: 'brushed_steel',
        name: 'Brushed Stainless Steel PBR',
        category: 'Metal',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#b8c0c8',
        metallic: 0.95,
        roughnessVal: 0.22,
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
        roughnessVal: 0.56,
      },
      {
        id: 'ue5_arch_glass',
        name: 'UE5 Architectural Glass (Clear Low-E PBR)',
        category: 'Glass',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#5da6be',
        metallic: 0.0,
        roughnessVal: 0.015,
      },
      {
        id: 'ue5_smoked_glass',
        name: 'UE5 Smoked Privacy Glass (Dark Tint PBR)',
        category: 'Glass',
        diffuse: null,
        normal: null,
        roughness: null,
        swatchColor: '#283640',
        metallic: 0.0,
        roughnessVal: 0.015,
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
    // Ensure flagship Tropical Palm Tree, Executive Office Workspace Suite & Smart Appliances are always in the App Model Library!
    const builtins: ModelLibraryItem[] = [
      {
        id: 'pf_date_palm_phoenix',
        name: 'Date Palm — Phoenix Dactylifera (6-LOD Draco)',
        category: 'PlantFactory',
        rootUrl: '/assets/models/plant_factory/',
        fileName: 'date_palm_phoenix.glb',
        thumb: '/assets/models/plant_factory/date_palm_phoenix.png',
        defaultScale: 1.0,
      },
      {
        id: 'tropical_palm_tree',
        name: 'Tropical Twin Coconut Palm Tree (7.5m)',
        category: 'Trees',
        rootUrl: '/assets/models/trees/',
        fileName: 'tropical_palm_tree.glb',
        thumb: '/assets/models/trees/tropical_palm_tree.png',
        defaultScale: 1.0,
      },
      // Luxury Designer SketchUp Bed
      {
        id: 'skp_luxury_bed_01',
        name: 'Luxury Designer Upholstered King Bed',
        category: 'Bedroom',
        rootUrl: '/assets/models/bedroom/',
        fileName: 'skp_luxury_bed_01.glb',
        thumb: '/assets/models/bedroom/skp_luxury_bed_01.png',
        defaultScale: 1.0,
      },
      // Architectural SketchUp Window Set (UE5 Thin-Glass Ready!)
      {
        id: 'skp_win_panoramic_3panel',
        name: 'Panoramic 3-Panel Aluminum Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_panoramic_3panel.glb',
        thumb: '/assets/models/windows/skp_win_panoramic_3panel.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_win_double_mullion',
        name: 'Double Mullion Casement Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_double_mullion.glb',
        thumb: '/assets/models/windows/skp_win_double_mullion.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_win_double_wide',
        name: 'Double Wide Casement Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_double_wide.glb',
        thumb: '/assets/models/windows/skp_win_double_wide.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_win_slider_double',
        name: 'Double Sliding Architectural Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_slider_double.glb',
        thumb: '/assets/models/windows/skp_win_slider_double.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_win_narrow_casement',
        name: 'Narrow Architectural Casement Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_narrow_casement.glb',
        thumb: '/assets/models/windows/skp_win_narrow_casement.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_win_picture_slim',
        name: 'Slim Picture Window',
        category: 'Windows',
        rootUrl: '/assets/models/windows/',
        fileName: 'skp_win_picture_slim.glb',
        thumb: '/assets/models/windows/skp_win_picture_slim.png',
        defaultScale: 1.0,
      },
      // Interactive Smart-Lock Door Set (Hinged & Walkable!)
      {
        id: 'skp_door_modern_wood',
        name: 'Modern Wooden Smart-Lock Door (Interactive)',
        category: 'Doors',
        rootUrl: '/assets/models/doors/',
        fileName: 'skp_door_modern_wood.glb',
        thumb: '/assets/models/doors/skp_door_modern_wood.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_door_modern_grey',
        name: 'Modern Matte Grey Smart-Lock Door (Interactive)',
        category: 'Doors',
        rootUrl: '/assets/models/doors/',
        fileName: 'skp_door_modern_grey.glb',
        thumb: '/assets/models/doors/skp_door_modern_grey.png',
        defaultScale: 1.0,
      },
      // Built-In Architectural Kitchen Appliance Set (Ultra-Optimized Low-Poly PBR!)
      {
        id: 'skp_appl_tower_coffee_oven',
        name: 'Built-In Oven, Coffee & Microwave Tower (60cm)',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_tower_coffee_oven.glb',
        thumb: '/assets/models/appliances/skp_appl_tower_coffee_oven.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_tower_oven_a',
        name: 'Built-In Oven & Microwave Tower — Glass A',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_tower_oven_a.glb',
        thumb: '/assets/models/appliances/skp_appl_tower_oven_a.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_tower_oven_b',
        name: 'Built-In Oven & Microwave Tower — Steel B',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_tower_oven_b.glb',
        thumb: '/assets/models/appliances/skp_appl_tower_oven_b.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_tower_oven_c',
        name: 'Built-In Oven & Microwave Tower — Modern C',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_tower_oven_c.glb',
        thumb: '/assets/models/appliances/skp_appl_tower_oven_c.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_tower_oven_d',
        name: 'Built-In Oven & Microwave Tower — Pro D',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_tower_oven_d.glb',
        thumb: '/assets/models/appliances/skp_appl_tower_oven_d.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_undercounter_a',
        name: 'Built-In Under-Counter Oven (60cm Glass)',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_undercounter_a.glb',
        thumb: '/assets/models/appliances/skp_appl_undercounter_a.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_undercounter_b',
        name: 'Built-In Under-Counter Oven (60cm Steel)',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_undercounter_b.glb',
        thumb: '/assets/models/appliances/skp_appl_undercounter_b.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_undercounter_c',
        name: 'Built-In Under-Counter Oven (60cm Matte)',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_undercounter_c.glb',
        thumb: '/assets/models/appliances/skp_appl_undercounter_c.png',
        defaultScale: 1.0,
      },
      {
        id: 'skp_appl_full_kitchen_wall',
        name: 'Complete Built-In Kitchen Appliance Wall (5.9m)',
        category: 'Appliances',
        rootUrl: '/assets/models/appliances/',
        fileName: 'skp_appl_full_kitchen_wall.glb',
        thumb: '/assets/models/appliances/skp_appl_full_kitchen_wall.png',
        defaultScale: 1.0,
      },
      {
        id: 'modern_smart_fridge',
        name: 'Modern Smart Fridge (Black Steel + Family Hub)',
        category: 'Appliances',
        rootUrl: '/assets/models/modern_smart_fridge/',
        fileName: 'modern_smart_fridge.glb',
        thumb: '/assets/models/modern_smart_fridge/thumb.png',
        defaultScale: 1.0,
      },
      {
        id: 'modern_smart_washer',
        name: 'Modern Smart Washing Machine (Black Steel + AI Display)',
        category: 'Appliances',
        rootUrl: '/assets/models/modern_smart_washer/',
        fileName: 'modern_smart_washer.glb',
        thumb: '/assets/models/modern_smart_washer/thumb.png',
        defaultScale: 1.0,
      },
      {
        id: 'aaa_executive_office_workspace',
        name: 'Executive Office Workspace Suite (L-Desk + Dual CAD + Chair)',
        category: 'Office',
        rootUrl: 'procedural://',
        fileName: 'aaa_executive_office_workspace',
        thumb: '/assets/textures/oak_floor/diffuse.jpg',
        defaultScale: 1.0,
      },
    ];
    for (const b of builtins) {
      if (!this.models.some((m) => m.id === b.id)) {
        this.models.unshift(b);
      }
    }
  }

  /** Generates a crisp, clean architectural bright Calacatta White Porcelain Tile 1K PBR (diffuse + grout bump!). */
  private createWhitePorcelainTileTextures(): { diffuse: DynamicTexture; bump: DynamicTexture } {
    const size = 1024;
    const diff = new DynamicTexture('whitePorcelainTileDiff', { width: size, height: size }, this.scene, true);
    const dctx = diff.getContext() as unknown as CanvasRenderingContext2D;
    const bump = new DynamicTexture('whitePorcelainTileBump', { width: size, height: size }, this.scene, true);
    const bctx = bump.getContext() as unknown as CanvasRenderingContext2D;

    // Bright crisp warm-white porcelain base (NOT brown!) + true tangent-space flat normal #8080ff!
    dctx.fillStyle = '#f2f1ee';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(128, 128, 255)';
    bctx.fillRect(0, 0, size, size);

    // 2x2 large-format luxury architectural porcelain tiles per UV repeat
    const tiles = 2;
    const step = size / tiles;
    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let r = 0; r < tiles; r++) {
      for (let c = 0; c < tiles; c++) {
        const x0 = c * step;
        const y0 = r * step;
        const shade = Math.round(238 + (rand() - 0.5) * 6);
        dctx.fillStyle = `rgb(${shade}, ${shade}, ${shade - 2})`;
        dctx.fillRect(x0 + 3, y0 + 3, step - 6, step - 6);

        // Subtle soft cool-silver Calacatta porcelain micro-veining (delicate, high-end architectural look)
        dctx.save();
        dctx.beginPath();
        dctx.rect(x0 + 4, y0 + 4, step - 8, step - 8);
        dctx.clip();
        for (let v = 0; v < 5; v++) {
          dctx.strokeStyle = `rgba(182, 186, 192, ${0.14 + rand() * 0.14})`;
          dctx.lineWidth = 1.2 + rand() * 2.4;
          dctx.beginPath();
          let vx = x0 + rand() * step;
          let vy = y0 + rand() * step;
          dctx.moveTo(vx, vy);
          for (let s = 0; s < 5; s++) {
            vx += (rand() - 0.28) * 140;
            vy += (rand() - 0.25) * 120;
            dctx.lineTo(vx, vy);
          }
          dctx.stroke();
        }
        dctx.restore();
      }
    }

    // Crisp recessed light-grey architectural porcelain grout seams + true beveled RGB tangent-space normal slopes!
    dctx.strokeStyle = '#c8c9cc';
    dctx.lineWidth = 5;
    for (let i = 0; i <= tiles; i++) {
      const p = i * step;
      dctx.beginPath();
      dctx.moveTo(p, 0);
      dctx.lineTo(p, size);
      dctx.moveTo(0, p);
      dctx.lineTo(size, p);
      dctx.stroke();

      // True tangent-space normal bevel left/right of vertical grout & top/bottom of horizontal grout
      bctx.fillStyle = 'rgb(168, 128, 250)';
      bctx.fillRect(p - 4, 0, 3, size);
      bctx.fillStyle = 'rgb(88, 128, 250)';
      bctx.fillRect(p + 1, 0, 3, size);

      bctx.fillStyle = 'rgb(128, 168, 250)';
      bctx.fillRect(0, p - 4, size, 3);
      bctx.fillStyle = 'rgb(128, 88, 250)';
      bctx.fillRect(0, p + 1, size, 3);
    }

    diff.wrapU = Texture.WRAP_ADDRESSMODE;
    diff.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.wrapU = Texture.WRAP_ADDRESSMODE;
    bump.wrapV = Texture.WRAP_ADDRESSMODE;
    diff.anisotropicFilteringLevel = 16;
    bump.anisotropicFilteringLevel = 16;
    diff.update(true);
    bump.update(true);
    return { diffuse: diff, bump };
  }

  /** Shared procedural brushed metal micro-grain texture for real metal PBR objects across all scenes! */
  private getBrushedMetalTexture(): DynamicTexture {
    if (this.brushedMetalTex) return this.brushedMetalTex;
    const tex = new DynamicTexture('sharedBrushedMetalTex', { width: 512, height: 512 }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = '#d4d8de';
    ctx.fillRect(0, 0, 512, 512);
    let seed = 8317;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let y = 0; y < 512; y++) {
      const v = Math.round(196 + (rand() - 0.5) * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(0, y, 512, 1);
    }
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(30,36,44,0.12)';
      ctx.fillRect(rand() * 512, rand() * 512, 30 + rand() * 120, 1);
    }
    tex.anisotropicFilteringLevel = 16;
    tex.update(true);
    this.brushedMetalTex = tex;
    return tex;
  }

  /** Shared procedural White Woven Cloth / Linen Curtain & Umbrella PBR textures (true RGB tangent-space normal map!). */
  private getWhiteLinenClothTextures(): { diffuse: DynamicTexture; bump: DynamicTexture } {
    if (this.whiteLinenDiffuseTex && this.whiteLinenBumpTex) {
      return { diffuse: this.whiteLinenDiffuseTex, bump: this.whiteLinenBumpTex };
    }
    const size = 512;
    const diff = new DynamicTexture('whiteLinenCurtainDiff', { width: size, height: size }, this.scene, true);
    const dctx = diff.getContext() as unknown as CanvasRenderingContext2D;
    const bump = new DynamicTexture('whiteLinenCurtainBump', { width: size, height: size }, this.scene, true);
    const bctx = bump.getContext() as unknown as CanvasRenderingContext2D;

    // Clean warm-white woven Belgian linen base + true flat tangent-space normal rgb(128,128,255)!
    dctx.fillStyle = '#f5f4f0';
    dctx.fillRect(0, 0, size, size);
    bctx.fillStyle = 'rgb(128, 128, 255)';
    bctx.fillRect(0, 0, size, size);

    let seed = 6101;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    // Subtle woven weft & warp threads with gentle tangent-space RGB micro-normals (ZERO dark hatching!)
    for (let y = 0; y < size; y += 4) {
      const shade = Math.round(238 + (rand() - 0.5) * 10);
      dctx.fillStyle = `rgba(${shade},${shade},${shade - 2},0.48)`;
      dctx.fillRect(0, y, size, 2);
      const ny = Math.round(128 + (rand() - 0.5) * 26);
      bctx.fillStyle = `rgb(128, ${ny}, 254)`;
      bctx.fillRect(0, y, size, 2);
    }
    for (let x = 0; x < size; x += 4) {
      const shade = Math.round(240 + (rand() - 0.5) * 10);
      dctx.fillStyle = `rgba(${shade},${shade},${shade - 2},0.42)`;
      dctx.fillRect(x, 0, 2, size);
      const nx = Math.round(128 + (rand() - 0.5) * 26);
      bctx.fillStyle = `rgba(${nx}, 128, 254, 0.5)`;
      bctx.fillRect(x, 0, 2, size);
    }
    diff.wrapU = Texture.WRAP_ADDRESSMODE;
    diff.wrapV = Texture.WRAP_ADDRESSMODE;
    diff.uScale = 5;
    diff.vScale = 8;
    bump.wrapU = Texture.WRAP_ADDRESSMODE;
    bump.wrapV = Texture.WRAP_ADDRESSMODE;
    bump.uScale = 5;
    bump.vScale = 8;
    diff.anisotropicFilteringLevel = 16;
    bump.anisotropicFilteringLevel = 16;
    diff.update(true);
    bump.update(true);
    this.whiteLinenDiffuseTex = diff;
    this.whiteLinenBumpTex = bump;
    return { diffuse: diff, bump };
  }

  public getMaterial(matId: string): PBRMaterial {
    const existing = this.matCache.get(matId);
    if (existing) return existing;

    const spec = this.materials.find((m) => m.id === matId) || this.materials[2];
    if (spec.id === 'ue5_arch_glass' || spec.id === 'ue5_smoked_glass') {
      const { material } = createUE5ArchitecturalGlassMaterial(
        this.scene,
        `pbr_${spec.id}`,
        spec.id === 'ue5_smoked_glass' ? 'smoked' : 'clear'
      );
      this.matCache.set(spec.id, material);
      return material;
    }

    const mat = new PBRMaterial(`pbr_${spec.id}`, this.scene);
    mat.maxSimultaneousLights = 5;
    mat.enableSpecularAntiAliasing = true;
    mat.metallic = spec.metallic ?? 0.02;
    mat.roughness = spec.roughnessVal ?? 0.65;
    mat.environmentIntensity = 0.78;

    if (spec.id === 'travertine_marble') {
      // Crisp bright Calacatta White Architectural Porcelain Tile PBR (replaces brownish travertine default!)
      const tileTex = this.createWhitePorcelainTileTextures();
      mat.albedoTexture = tileTex.diffuse;
      mat.albedoColor = Color3.White();
      mat.bumpTexture = tileTex.bump;
      mat.bumpTexture.level = 0.35;
      mat.metallic = 0.02;
      mat.roughness = 0.34;
      mat.metallicF0Factor = 0.16;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.14; // Subtle satin sheen, ZERO white glow/blowout!
      mat.clearCoat.roughness = 0.22;
      mat.environmentIntensity = 0.76;
    } else if (spec.id === 'brushed_bronze' || spec.id === 'brushed_steel') {
      mat.albedoTexture = this.getBrushedMetalTexture();
      mat.albedoColor = Color3.FromHexString(spec.swatchColor);
      mat.metallic = spec.metallic ?? 0.94;
      mat.roughness = spec.roughnessVal ?? 0.24;
      mat.environmentIntensity = 1.6;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.22;
      mat.clearCoat.roughness = 0.16;
    } else {
      if (spec.diffuse) {
        const diff = new Texture(spec.diffuse, this.scene);
        diff.wrapU = Texture.WRAP_ADDRESSMODE;
        diff.wrapV = Texture.WRAP_ADDRESSMODE;
        diff.anisotropicFilteringLevel = 16;
        mat.albedoTexture = diff;
        mat.albedoColor = Color3.White();
      } else {
        mat.albedoColor = Color3.FromHexString(spec.swatchColor);
      }

      if (spec.normal) {
        const norm = new Texture(spec.normal, this.scene);
        norm.wrapU = Texture.WRAP_ADDRESSMODE;
        norm.wrapV = Texture.WRAP_ADDRESSMODE;
        norm.anisotropicFilteringLevel = 16;
        mat.bumpTexture = norm;
        mat.bumpTexture.level = 0.85;
      }

      if (spec.roughness) {
        const rough = new Texture(spec.roughness, this.scene);
        rough.wrapU = Texture.WRAP_ADDRESSMODE;
        rough.wrapV = Texture.WRAP_ADDRESSMODE;
        rough.anisotropicFilteringLevel = 16;
        mat.metallicTexture = rough;
        mat.useRoughnessFromMetallicTextureGreen = true;
        mat.useRoughnessFromMetallicTextureAlpha = false;
        mat.useMetallnessFromMetallicTextureBlue = false;
      }

      // Natural sunlit matte architectural lawn — calibrated linear reflectance so grass looks vibrant
      // by default AND responds vividly to Sun Intensity, Time of Day, Lighting Presets & 2K HDRI skies!
      if (spec.id === 'garden_lawn_pbr') {
        mat.albedoColor = new Color3(1.18, 1.30, 1.02);
        mat.metallic = 0.0;
        mat.roughness = 0.98;
        mat.metallicF0Factor = 0.02;
        mat.specularIntensity = 0.0;
        mat.clearCoat.isEnabled = false;
        mat.directIntensity = 1.02;
        mat.environmentIntensity = 0.78;
        if (mat.bumpTexture) mat.bumpTexture.level = 0.36;
      } else if (spec.id === 'exterior_lawn' || spec.id === 'exterior_grass_ground') {
        mat.albedoColor = new Color3(1.16, 1.28, 1.00);
        mat.metallic = 0.0;
        mat.roughness = 0.98;
        mat.metallicF0Factor = 0.02;
        mat.specularIntensity = 0.0;
        mat.clearCoat.isEnabled = false;
        mat.directIntensity = 1.02;
        mat.environmentIntensity = 0.78;
        if (mat.bumpTexture) mat.bumpTexture.level = 0.38;
      } else if (spec.id === 'stucco_plaster') {
        // Matte architectural plaster — ZERO white sheen/blowout!
        mat.metallic = 0.0;
        mat.roughness = 0.92;
        mat.metallicF0Factor = 0.05;
        mat.environmentIntensity = 0.56;
      } else if (spec.id === 'pool_mosaic_teal') {
        mat.albedoColor = Color3.FromHexString('#1aa0bd');
        mat.metallic = 0.05;
        mat.roughness = 0.24;
        mat.environmentIntensity = 0.9;
      } else if (spec.id === 'oak_floor') {
        mat.clearCoat.isEnabled = true;
        mat.clearCoat.intensity = 0.14;
        mat.clearCoat.roughness = 0.26;
        mat.environmentIntensity = 0.88;
      }
    }

    this.matCache.set(spec.id, mat);
    return mat;
  }

  public applyMaterialToMesh(mesh: AbstractMesh, matId: string): void {
    const baseMat = this.getMaterial(matId);
    const prevMat = mesh.material instanceof PBRMaterial ? mesh.material : null;
    const isGroundPlane = mesh.metadata?.archType === 'groundPlane';

    if (prevMat && prevMat.lightmapTexture) {
      const cloned = baseMat.clone(`${baseMat.name}_lm_${mesh.name}`);
      cloned.lightmapTexture = prevMat.lightmapTexture;
      cloned.useLightmapAsShadowmap = true;
      if (isGroundPlane) cloned.backFaceCulling = false;
      mesh.material = cloned;
    } else if (isGroundPlane) {
      const cloned = baseMat.clone(`${baseMat.name}_gp_${mesh.name}_${Date.now()}`);
      cloned.backFaceCulling = false;
      mesh.material = cloned;
    } else {
      mesh.material = baseMat;
    }
  }

  public clearPlacedFurniture(): void {
    this.stageGeneration++;
    for (const item of this.placedModels) {
      for (const m of item.meshes) m.dispose();
      item.root.dispose();
    }
    this.placedModels = [];
    this.interactiveTvs = [];
  }

  /**
   * Packs a true micro-height field derived from diffuse luminance into a bumpTexture's Alpha channel
   * so Babylon.js Parallax Occlusion Mapping (POM) renders genuine, unmistakable 3D surface depth!
   */
  public packPomHeightIntoNormal(mat: PBRMaterial): void {
    if (!mat || !mat.bumpTexture || (mat as unknown as { _pomHeightPacked?: boolean })._pomHeightPacked) return;
    const normTex = mat.bumpTexture;
    const diffTex = mat.albedoTexture;
    if (!(normTex instanceof Texture) || !normTex.url) return;
    (mat as unknown as { _pomHeightPacked?: boolean })._pomHeightPacked = true;

    const nImg = new Image();
    nImg.crossOrigin = 'anonymous';
    const dImg = new Image();
    dImg.crossOrigin = 'anonymous';
    const diffUrl = diffTex instanceof Texture && diffTex.url ? diffTex.url : normTex.url;

    let loaded = 0;
    const tryPack = () => {
      loaded++;
      if (loaded < 2) return;
      const S = 512;
      const nc = document.createElement('canvas');
      nc.width = S; nc.height = S;
      const nctx = nc.getContext('2d');
      const dc = document.createElement('canvas');
      dc.width = S; dc.height = S;
      const dctx = dc.getContext('2d');
      if (!nctx || !dctx) return;
      nctx.drawImage(nImg, 0, 0, S, S);
      dctx.drawImage(dImg, 0, 0, S, S);
      const nData = nctx.getImageData(0, 0, S, S);
      const dData = dctx.getImageData(0, 0, S, S);
      for (let i = 0; i < nData.data.length; i += 4) {
        // High-contrast luminance height map packed into Alpha channel for dramatic POM raymarching!
        const luma = dData.data[i] * 0.3 + dData.data[i + 1] * 0.59 + dData.data[i + 2] * 0.11;
        nData.data[i + 3] = Math.max(0, Math.min(255, Math.round(luma)));
      }
      const packed = new DynamicTexture(`${mat.name}_POMNormalHeight`, { width: S, height: S }, this.scene, true);
      packed.wrapU = Texture.WRAP_ADDRESSMODE;
      packed.wrapV = Texture.WRAP_ADDRESSMODE;
      packed.uScale = normTex.uScale;
      packed.vScale = normTex.vScale;
      packed.level = Math.max(1.0, normTex.level);
      packed.anisotropicFilteringLevel = 16;
      const pctx = packed.getContext() as unknown as CanvasRenderingContext2D;
      pctx.putImageData(nData, 0, 0);
      packed.update(true);
      mat.bumpTexture = packed;
    };
    nImg.onload = tryPack;
    dImg.onload = tryPack;
    nImg.src = normTex.url;
    dImg.src = diffUrl;
  }

  /**
   * Toggles Parallax Occlusion Mapping (POM) micro-displacement across all bump-mapped architectural PBR materials
   * (stone pavers, sandstone, concrete, decking, plaster, lawn) with genuine Alpha-channel height maps!
   */
  public setGlobalPomDisplacement(enabled: boolean, scaleBias = 0.065): void {
    const safeBias = Math.max(0.01, Math.min(0.16, scaleBias));
    for (const mat of this.matCache.values()) {
      if (!mat || !mat.bumpTexture) continue;
      if (enabled) this.packPomHeightIntoNormal(mat);
      mat.useParallax = enabled;
      mat.useParallaxOcclusion = enabled;
      mat.parallaxScaleBias = safeBias;
    }
  }

  public getNearestTv(worldPos: Vector3, maxDistM = 4.8): InteractiveTvHandle | null {
    let best: InteractiveTvHandle | null = null;
    let bestDist = maxDistM;
    for (const tv of this.interactiveTvs) {
      const p = tv.screenMesh.getAbsolutePosition();
      if (Math.abs(p.y - (worldPos.y + 1.2)) > 2.6) continue;
      const dist = Vector3.Distance(worldPos, p);
      if (dist < bestDist) {
        bestDist = dist;
        best = tv;
      }
    }
    return best;
  }

  public toggleTv(tv: InteractiveTvHandle): boolean {
    tv.isOn = !tv.isOn;
    tv.screenMesh.material = tv.isOn ? tv.onMat : tv.offMat;
    if (tv.haloMesh) {
      tv.haloMesh.isVisible = tv.isOn;
    }
    return tv.isOn;
  }

  private async getOrLoadContainer(
    spec: ModelLibraryItem,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void
  ): Promise<AssetContainer | null> {
    if (this.containerCache.has(spec.id)) {
      onProgress?.(100, 0, 0);
      return this.containerCache.get(spec.id)!;
    }
    const inflight = this.containerPending.get(spec.id);
    if (inflight) return inflight;

    const p = (async () => {
      try {
        const pluginExt = spec.pluginExtension || (spec.fileName.startsWith('blob:') ? '.glb' : undefined);
        const container = await SceneLoader.LoadAssetContainerAsync(
          spec.rootUrl,
          spec.fileName,
          this.scene,
          (evt) => {
            if (!onProgress) return;
            if (evt.lengthComputable && evt.total > 0) {
              const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
              onProgress(pct, evt.loaded, evt.total);
            } else {
              onProgress(55, evt.loaded, 0);
            }
          },
          pluginExt
        );
        const isFoliageCategory = spec.category === 'Plants' || spec.category === 'Trees';
        for (const mat of container.materials) {
          if (mat instanceof PBRMaterial) {
            sanitizeLeafMaterial(this.scene, mat, isFoliageCategory);
          }
        }
        onProgress?.(100, 0, 0);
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

  /**
   * Forces a complete recursive world-matrix & bounding-info refresh across every descendant node/mesh
   * so newly instantiated glTF/GLB models NEVER return stale bounds!
   */
  public static computeAccurateBounds(root: TransformNode): { min: Vector3; max: Vector3 } {
    root.computeWorldMatrix(true);
    for (const d of root.getDescendants(false)) {
      if (d instanceof TransformNode || d instanceof AbstractMesh) {
        d.computeWorldMatrix(true);
      }
      if (d instanceof AbstractMesh) {
        d.getBoundingInfo().update(d.computeWorldMatrix(true));
      }
    }
    return root.getHierarchyBoundingVectors(true);
  }

  public async spawnLibraryModel(
    modelId: string,
    worldPos: Vector3,
    rotationY = 0,
    scaleMultiplier = 1.0,
    storey = 0,
    storeyHeightM = 3.55,
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void,
    options?: { isPreview?: boolean }
  ): Promise<PlacedFurnitureItem | null> {
    const spec = this.models.find((m) => m.id === modelId);
    if (!spec) return null;
    const isPreview = !!options?.isPreview;

    const uid = `${isPreview ? 'ghost' : 'furn'}_${modelId}_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    const container = new TransformNode(uid, this.scene);
    container.parent = this.furnitureParent;
    container.metadata = { furnitureUid: uid, label: spec.name, isPreview };

    let meshes: AbstractMesh[] = [];

    if (spec.rootUrl === 'procedural://') {
      meshes = this.buildProceduralAaaModel(spec.id, container, uid, spec.name);
      if (isPreview) {
        for (const m of meshes) {
          this.shadowGen.removeShadowCaster(m, false);
        }
      }
      container.scaling.setAll((spec.defaultScale ?? 1.0) * scaleMultiplier);
      onProgress?.(100, 0, 0);
    } else {
      const assetContainer = await this.getOrLoadContainer(spec, onProgress);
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
        rn.setEnabled(true);
        rn.metadata = { ...(rn.metadata || {}), furnitureUid: uid, label: spec.name };
      }
      container.setEnabled(true);
      let childMeshes = container.getChildMeshes(false);

      // For Plants, Bushes, Flowers & Trees:
      // 1) Keep only LOD0 when multiple LOD meshes (LOD0/LOD1/LOD2) exist so lower LODs never overlap!
      // 2) Isolate ONE single plant/bush/flower model from multi-variant Poly Haven packs (_a/_b/_c/... or _large/_medium/_small)
      //    while keeping all parts of that single plant intact (e.g. bark_a + leaves_a, pot + dirt + leaves)!
      if (spec.category === 'Plants' || spec.category === 'Trees') {
        const hasLod0 = childMeshes.some((m) => /_LOD0\b/i.test(m.name));
        if (hasLod0) {
          for (const m of childMeshes) {
            if (/_LOD[1-9]\b/i.test(m.name)) {
              m.dispose();
            }
          }
          childMeshes = container.getChildMeshes(false);
        }

        const hasAlphaA = childMeshes.some((m) => /_a(?:_LOD0)?(?:\.\d+)?$/i.test(m.name));
        const hasAlphaOthers = childMeshes.some((m) => /_(?:[b-j]|tall_[a-z])(?:_LOD0)?(?:\.\d+)?$/i.test(m.name));
        const hasSizeLarge = childMeshes.some((m) => /_large(?:_LOD0)?(?:\.\d+)?$/i.test(m.name));
        const hasSizeOthers = childMeshes.some((m) => /_(?:medium|small)(?:_LOD0)?(?:\.\d+)?$/i.test(m.name));

        if (hasAlphaA && hasAlphaOthers) {
          for (const m of childMeshes) {
            if (!/_a(?:_LOD0)?(?:\.\d+)?$/i.test(m.name)) {
              m.dispose();
            }
          }
          childMeshes = container.getChildMeshes(false);
        } else if (hasSizeLarge && hasSizeOthers) {
          for (const m of childMeshes) {
            if (!/_large(?:_LOD0)?(?:\.\d+)?$/i.test(m.name)) {
              m.dispose();
            }
          }
          childMeshes = container.getChildMeshes(false);
        }
      }

      // True 6-Tier Distance-Based PlantFactory LOD Switching (PF_LOD0..PF_LOD4 + PF_Billboard)!
      const pfLodBuckets: AbstractMesh[][] = [[], [], [], [], [], []];
      let hasPfLods = false;
      for (const m of childMeshes) {
        const mn = m.name || '';
        const lodMatch = /PF_LOD([0-4])/i.exec(mn);
        if (lodMatch) {
          pfLodBuckets[parseInt(lodMatch[1], 10)].push(m);
          hasPfLods = true;
        } else if (/PF_Billboard/i.test(mn)) {
          pfLodBuckets[5].push(m);
          hasPfLods = true;
        }
      }
      if (hasPfLods) {
        for (let t = 0; t < pfLodBuckets.length; t++) {
          for (const m of pfLodBuckets[t]) {
            m.setEnabled(t === 0);
            m.isVisible = t === 0;
          }
        }
        this.registerPlantFactoryLodGroup(container, pfLodBuckets);
      }

      for (const m of childMeshes) {
        if (!hasPfLods) {
          m.setEnabled(true);
          m.isVisible = true;
        }
        m.receiveShadows = !isPreview;
        m.isPickable = !isPreview;
        m.metadata = { ...(m.metadata || {}), furnitureUid: uid, label: spec.name };
        // O(N) shadow caster add (false = no redundant recursive descendant walk!)
        if (!isPreview && m.getTotalVertices() > 0) {
          this.shadowGen.addShadowCaster(m, false);
        }
        meshes.push(m);
      }

      // Auto-normalize real-world metric dimensions using freshly computed recursive bounds!
      container.scaling.setAll(1.0);
      container.rotation.setAll(0);
      container.position.setAll(0);
      const rawBounds = AssetMaterialManager.computeAccurateBounds(container);
      const rawSize = rawBounds.max.subtract(rawBounds.min);
      const rawMaxSpan = Math.max(rawSize.x, rawSize.y, rawSize.z);
      const targetSpan = TARGET_MAX_SPAN_M[spec.id];
      let normScale = spec.defaultScale ?? 1.0;
      if (targetSpan && rawMaxSpan > 0.001 && Number.isFinite(rawMaxSpan)) {
        normScale = targetSpan / rawMaxSpan;
      } else if (rawMaxSpan > 9.0 && Number.isFinite(rawMaxSpan)) {
        normScale = 2.0 / rawMaxSpan;
      } else if (rawMaxSpan > 0.0001 && rawMaxSpan < 0.08) {
        normScale = 0.65 / rawMaxSpan;
      }

      container.scaling.setAll(normScale * scaleMultiplier);
    }

    container.rotation.y = rotationY;
    container.position.set(0, 0, 0);

    // Compute exact post-scale, post-rotation world bounds ONCE and center X/Z + ground minY flush to worldPos!
    const bounds = AssetMaterialManager.computeAccurateBounds(container);
    const minY = Number.isFinite(bounds.min.y) ? bounds.min.y : 0;
    const centerX =
      Number.isFinite(bounds.min.x) && Number.isFinite(bounds.max.x)
        ? (bounds.min.x + bounds.max.x) * 0.5
        : 0;
    const centerZ =
      Number.isFinite(bounds.min.z) && Number.isFinite(bounds.max.z)
        ? (bounds.min.z + bounds.max.z) * 0.5
        : 0;
    const isRock =
      spec.category === 'Rocks' ||
      spec.id.toLowerCase().includes('boulder') ||
      spec.id.toLowerCase().includes('rock');
    // Plant natural landscape boulders slightly into terrain (-0.06m) so they NEVER float above grass!
    const yOffset = worldPos.y - minY - (isRock ? 0.06 : 0);
    container.position.set(worldPos.x - centerX, yOffset, worldPos.z - centerZ);
    container.computeWorldMatrix(true);
    // Guarantee every child mesh has up-to-date world bounding boxes & pickability immediately after placement!
    for (const m of meshes) {
      m.computeWorldMatrix(true);
      m.refreshBoundingInfo({});
      m.isPickable = !isPreview;
    }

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
    if (!isPreview) {
      this.placedModels.push(item);
    }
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
      mat.maxSimultaneousLights = 5;
      return mat;
    };

    const makeRealMetalMat = (name: string, hex: string, rough = 0.24, metal = 0.94) => {
      const mat = new PBRMaterial(`${name}_${uid}`, this.scene);
      mat.albedoTexture = this.getBrushedMetalTexture();
      mat.albedoColor = Color3.FromHexString(hex);
      mat.roughness = rough;
      mat.metallic = metal;
      mat.environmentIntensity = 1.6;
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = 0.22;
      mat.clearCoat.roughness = 0.16;
      mat.maxSimultaneousLights = 5;
      return mat;
    };

    const oakMat = this.getMaterial('oak_floor');
    const timberMat = this.getMaterial('timber_slats');
    const marbleMat = this.getMaterial('travertine_marble');
    const bronzeMat = this.getMaterial('brushed_bronze');
    const steelMatShared = this.getMaterial('brushed_steel');
    const slateMat = this.getMaterial('charcoal_slate');
    const gunmetalMat = makeRealMetalMat('brushedGunmetal', '#3a414b', 0.26, 0.93);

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
      // Next-Gen 85" Frameless 4K OLED Smart TV (Interactive ON by default -> Toggle OFF/ON with sound!)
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

      const offScreenMat = new PBRMaterial(`oledOffScreen_${uid}`, this.scene);
      offScreenMat.albedoColor = Color3.FromHexString('#07090d');
      offScreenMat.emissiveColor = Color3.Black();
      offScreenMat.emissiveIntensity = 0.0;
      offScreenMat.roughness = 0.05;
      offScreenMat.metallic = 0.14;
      offScreenMat.environmentIntensity = 1.35;
      offScreenMat.clearCoat.isEnabled = true;
      offScreenMat.clearCoat.intensity = 0.95;
      offScreenMat.clearCoat.roughness = 0.03;

      const biasHaloMat = makeFlatMat('tvBiasHalo', '#ffdfa8', 0.2, 0.0, '#ffd28e', 1.4);

      const consoleUnit = MeshBuilder.CreateBox('tv_console', { width: 2.8, height: 0.42, depth: 0.48 }, this.scene);
      consoleUnit.position.set(0, 0.34, 0.14);
      register(consoleUnit, oakMat);

      const consoleTop = MeshBuilder.CreateBox('tv_console_top', { width: 2.84, height: 0.03, depth: 0.5 }, this.scene);
      consoleTop.position.set(0, 0.565, 0.14);
      register(consoleTop, marbleMat);

      // Soundbar on floating media console (real brushed gunmetal PBR)
      const soundbar = MeshBuilder.CreateBox('tv_soundbar', { width: 1.25, height: 0.07, depth: 0.11 }, this.scene);
      soundbar.position.set(0, 0.615, 0.12);
      register(soundbar, gunmetalMat);

      // Subtle warm ambient wall bias-light halo behind OLED panel (turns off when TV is OFF!)
      const halo = MeshBuilder.CreateBox('tv_bias_halo', { width: 1.82, height: 0.98, depth: 0.014 }, this.scene);
      halo.position.set(0, 1.46, -0.022);
      register(halo, biasHaloMat);

      // Ultra-slim real brushed-metal chamfered OLED chassis
      const bezel = MeshBuilder.CreateBox('tv_bezel', { width: 1.94, height: 1.11, depth: 0.026 }, this.scene);
      bezel.position.set(0, 1.46, 0);
      register(bezel, gunmetalMat);

      // Pure front-facing OLED Display Plane so our reference image maps cleanly upright with zero box-wrap distortion!
      const panel = MeshBuilder.CreatePlane('tv_screen', { width: 1.9, height: 1.07 }, this.scene);
      panel.position.set(0, 1.46, 0.016);
      panel.rotation.y = Math.PI; // Faces +Z cleanly in Babylon right-handed plane orientation
      register(panel, screenMat);
      panel.metadata = { ...(panel.metadata || {}), interactiveTvUid: uid };

      this.interactiveTvs.push({
        uid,
        label: '85" 4K Smart OLED TV',
        root: parent,
        screenMesh: panel,
        haloMesh: halo,
        onMat: screenMat,
        offMat: offScreenMat,
        isOn: true,
      });
    } else if (id === 'aaa_laptop_pro') {
      // Sleek Brushed Aluminum Pro Laptop with Glowing Archviz UI
      const alumMat = makeRealMetalMat('laptopAlum', '#d2d8e0', 0.22, 0.92);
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
      // 140" Corporate Boardroom LED Presentation Screen (Interactive ON by default -> Toggle OFF/ON with sound!)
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

      const offScreenMat = new PBRMaterial(`vwOffScreen_${uid}`, this.scene);
      offScreenMat.albedoColor = Color3.FromHexString('#07090d');
      offScreenMat.emissiveColor = Color3.Black();
      offScreenMat.emissiveIntensity = 0.0;
      offScreenMat.roughness = 0.06;
      offScreenMat.metallic = 0.15;
      offScreenMat.environmentIntensity = 1.3;
      offScreenMat.clearCoat.isEnabled = true;
      offScreenMat.clearCoat.intensity = 0.92;
      offScreenMat.clearCoat.roughness = 0.04;

      const frame = MeshBuilder.CreateBox('vw_frame', { width: 3.4, height: 1.92, depth: 0.06 }, this.scene);
      frame.position.set(0, 1.85, 0);
      register(frame, gunmetalMat);

      const display = MeshBuilder.CreatePlane('vw_screen', { width: 3.32, height: 1.84 }, this.scene);
      display.position.set(0, 1.85, 0.034);
      display.rotation.y = Math.PI;
      register(display, screenMat);
      display.metadata = { ...(display.metadata || {}), interactiveTvUid: uid };

      this.interactiveTvs.push({
        uid,
        label: '140" Boardroom LED Screen',
        root: parent,
        screenMesh: display,
        haloMesh: null,
        onMat: screenMat,
        offMat: offScreenMat,
        isOn: true,
      });

      const cred = MeshBuilder.CreateBox('vw_credenza', { width: 3.5, height: 0.58, depth: 0.52 }, this.scene);
      cred.position.set(0, 0.29, 0.22);
      register(cred, timberMat);
    } else if (id === 'aaa_french_door_fridge') {
      // Triple-AAA Brushed Stainless Steel French-Door Smart Refrigerator
      const steelMat = makeRealMetalMat('fridgeSteel', '#d2d8e0', 0.22, 0.94);
      const darkSteelMat = makeRealMetalMat('fridgeDark', '#2b313a', 0.30, 0.85);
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
      const chromeMat = makeRealMetalMat('espChrome', '#e2e8f0', 0.14, 0.96);
      const base = MeshBuilder.CreateBox('esp_base', { width: 0.36, height: 0.05, depth: 0.34 }, this.scene);
      base.position.set(0, 0.025, 0);
      register(base, gunmetalMat);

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
      // Next-Gen Sculpted Ripple-Fold Floor-to-Ceiling WHITE WOVEN CLOTH LINEN PBR Curtains + Brushed Metal Track Rail!
      const linenTex = this.getWhiteLinenClothTextures();
      const linenDrapeMat = new PBRMaterial(`rippleLinenDrape_${uid}`, this.scene);
      linenDrapeMat.albedoTexture = linenTex.diffuse;
      linenDrapeMat.albedoColor = Color3.FromHexString('#f7f6f2');
      linenDrapeMat.bumpTexture = linenTex.bump;
      linenDrapeMat.bumpTexture.level = 0.42;
      linenDrapeMat.roughness = 0.94;
      linenDrapeMat.metallic = 0.0;
      linenDrapeMat.metallicF0Factor = 0.04;
      linenDrapeMat.environmentIntensity = 0.55;
      linenDrapeMat.backFaceCulling = false;
      linenDrapeMat.twoSidedLighting = true;
      linenDrapeMat.maxSimultaneousLights = 5;

      const sheerMat = new PBRMaterial(`rippleSheerVoile_${uid}`, this.scene);
      sheerMat.albedoTexture = linenTex.diffuse;
      sheerMat.albedoColor = Color3.FromHexString('#faf9f6');
      sheerMat.bumpTexture = linenTex.bump;
      sheerMat.bumpTexture.level = 0.24;
      sheerMat.roughness = 0.90;
      sheerMat.metallic = 0.0;
      sheerMat.metallicF0Factor = 0.04;
      sheerMat.alpha = 0.34;
      sheerMat.backFaceCulling = false;
      sheerMat.twoSidedLighting = true;

      const spanW = 3.4;
      const height = 3.05;

      // Brushed metal ceiling track rail
      const rail = MeshBuilder.CreateBox('curtain_track_rail', { width: spanW, height: 0.045, depth: 0.075 }, this.scene);
      rail.position.set(0, height + 0.02, 0);
      register(rail, steelMatShared);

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

      // Subtle inner translucent white woven sheer voile framing the light
      const sheer = MeshBuilder.CreatePlane('curtain_inner_sheer', { width: spanW - 1.4, height: height - 0.06 }, this.scene);
      sheer.position.set(0, height * 0.5, -0.045);
      register(sheer, sheerMat);
    } else if (id === 'aaa_cantilever_umbrella') {
      // Next-Gen Architectural Cantilever Patio Umbrella (REAL Brushed Metal PBR Stand/Mast/Ribs + Woven White Linen Canopy!)
      const linenTex = this.getWhiteLinenClothTextures();
      const canvasMat = new PBRMaterial(`umbrellaCanvas_${uid}`, this.scene);
      canvasMat.albedoTexture = linenTex.diffuse;
      canvasMat.albedoColor = Color3.FromHexString('#f5f3ed');
      canvasMat.bumpTexture = linenTex.bump;
      canvasMat.bumpTexture.level = 0.20;
      canvasMat.roughness = 0.92;
      canvasMat.metallic = 0.0;
      canvasMat.metallicF0Factor = 0.04;
      canvasMat.environmentIntensity = 0.52;
      canvasMat.backFaceCulling = false;
      canvasMat.twoSidedLighting = true;

      // Real Brushed Cast-Steel Weighted Base + Offset Anodized Aluminum Mast & Cantilever Boom!
      const baseSlab = MeshBuilder.CreateBox('umb_base', { width: 0.82, height: 0.09, depth: 0.82 }, this.scene);
      baseSlab.position.set(-1.35, 0.045, 0);
      register(baseSlab, gunmetalMat);

      const baseCollar = MeshBuilder.CreateCylinder('umb_collar', { height: 0.22, diameterTop: 0.14, diameterBottom: 0.20, tessellation: 16 }, this.scene);
      baseCollar.position.set(-1.35, 0.16, 0);
      register(baseCollar, steelMatShared);

      // Offset brushed anodized aluminum vertical mast
      const mast = MeshBuilder.CreateBox('umb_mast', { width: 0.09, height: 2.68, depth: 0.09 }, this.scene);
      mast.position.set(-1.35, 1.38, 0);
      register(mast, gunmetalMat);

      // Diagonal cantilever support arm extending over outdoor dining table!
      const boom = MeshBuilder.CreateBox('umb_boom', { width: 1.52, height: 0.06, depth: 0.06 }, this.scene);
      boom.position.set(-0.66, 2.48, 0);
      boom.rotation.z = 0.24;
      register(boom, gunmetalMat);

      const brace = MeshBuilder.CreateBox('umb_brace', { width: 0.95, height: 0.04, depth: 0.04 }, this.scene);
      brace.position.set(-0.98, 2.15, 0);
      brace.rotation.z = 0.62;
      register(brace, steelMatShared);

      // Tensioned Octagonal Architectural Cream-Linen Canopy + Solid Inner Shell + Vent Cap (100% visible from every angle!)
      const canopy = MeshBuilder.CreateCylinder(
        'umb_canopy',
        { height: 0.44, diameterTop: 0.35, diameterBottom: 3.15, tessellation: 8, hasRings: true, sideOrientation: Mesh.DOUBLESIDE },
        this.scene
      );
      canopy.position.set(0, 2.52, 0);
      register(canopy, canvasMat);

      const canopyRim = MeshBuilder.CreateTorus(
        'umb_canopy_rim',
        { diameter: 3.12, thickness: 0.045, tessellation: 8 },
        this.scene
      );
      canopyRim.position.set(0, 2.31, 0);
      canopyRim.rotation.y = Math.PI / 8;
      register(canopyRim, canvasMat);

      const ventCap = MeshBuilder.CreateCylinder(
        'umb_vent',
        { height: 0.14, diameterTop: 0.08, diameterBottom: 0.72, tessellation: 8 },
        this.scene
      );
      ventCap.position.set(0, 2.76, 0);
      register(ventCap, canvasMat);

      // 8 real brushed-metal structural radial underside ribs
      for (let r = 0; r < 8; r++) {
        const ang = (r / 8) * Math.PI * 2;
        const rib = MeshBuilder.CreateBox(`umb_rib_${r}`, { width: 1.52, height: 0.025, depth: 0.025 }, this.scene);
        rib.position.set(Math.cos(ang) * 0.74, 2.48, Math.sin(ang) * 0.74);
        rib.rotation.y = -ang;
        rib.rotation.z = -0.22;
        register(rib, steelMatShared);
      }
    } else if (id === 'aaa_executive_office_workspace') {
      // Flagship Private Executive Office Workspace Suite:
      // L-Shaped Architectural Walnut & Matte-Slate Desk + Real Brushed-Steel Frame Legs +
      // Dual Curved Ultrawide CAD Displays + Ergonomic Swivel Chair + Architect Lamp + Credenza Pedestal!
      const deskSurfaceMat = makeFlatMat('execWsDeskMat', '#1c2026', 0.82, 0.02);
      const chairMeshMat = makeFlatMat('execWsChairMesh', '#22262e', 0.88, 0.02);
      const screenLeftMat = this.createScreenDisplayMaterial('ARCHVIZ BIM', '#38bdf8', `${uid}_L`);
      const screenRightMat = this.createScreenDisplayMaterial('PORTFOLIO KPI', '#f59e0b', `${uid}_R`);

      // Main executive desktop (1.95m × 0.86m) + L-return wing (1.28m × 0.58m)
      const mainTop = MeshBuilder.CreateBox('ws_main_top', { width: 1.95, height: 0.048, depth: 0.86 }, this.scene);
      mainTop.position.set(0, 0.75, 0);
      register(mainTop, oakMat);

      const returnTop = MeshBuilder.CreateBox('ws_return_top', { width: 0.62, height: 0.044, depth: 1.24 }, this.scene);
      returnTop.position.set(0.665, 0.748, 0.64);
      register(returnTop, oakMat);

      // Real brushed stainless-steel architectural trapezoid legs + under-frame beam
      [-0.88, 0.88].forEach((lx, i) => {
        const leg = MeshBuilder.CreateBox(`ws_leg_${i}`, { width: 0.05, height: 0.72, depth: 0.76 }, this.scene);
        leg.position.set(lx, 0.36, 0);
        register(leg, gunmetalMat);
      });
      const retLeg = MeshBuilder.CreateBox('ws_ret_leg', { width: 0.54, height: 0.72, depth: 0.05 }, this.scene);
      retLeg.position.set(0.665, 0.36, 1.22);
      register(retLeg, gunmetalMat);

      // Rolling 3-drawer walnut & brushed-steel credenza pedestal under L-return
      const pedestal = MeshBuilder.CreateBox('ws_pedestal', { width: 0.48, height: 0.62, depth: 0.56 }, this.scene);
      pedestal.position.set(0.665, 0.33, 0.84);
      register(pedestal, slateMat);
      for (let d = 0; d < 3; d++) {
        const pull = MeshBuilder.CreateBox(`ws_pull_${d}`, { width: 0.22, height: 0.016, depth: 0.025 }, this.scene);
        pull.position.set(0.415, 0.18 + d * 0.18, 0.84);
        register(pull, steelMatShared);
      }

      // Soft acoustic leather desk pad + minimalist wireless keyboard & mouse
      const pad = MeshBuilder.CreateBox('ws_desk_pad', { width: 0.88, height: 0.008, depth: 0.38 }, this.scene);
      pad.position.set(-0.12, 0.778, 0.14);
      register(pad, deskSurfaceMat);

      const kb = MeshBuilder.CreateBox('ws_keyboard', { width: 0.42, height: 0.014, depth: 0.13 }, this.scene);
      kb.position.set(-0.16, 0.788, 0.14);
      register(kb, steelMatShared);

      const mouse = MeshBuilder.CreateBox('ws_mouse', { width: 0.065, height: 0.024, depth: 0.11 }, this.scene);
      mouse.position.set(0.18, 0.79, 0.15);
      register(mouse, gunmetalMat);

      // Dual angled 32" Ultrawide CAD monitors on real brushed-metal articulating arms
      const dualPost = MeshBuilder.CreateCylinder('ws_mon_post', { height: 0.38, diameter: 0.042, tessellation: 14 }, this.scene);
      dualPost.position.set(-0.14, 0.94, -0.32);
      register(dualPost, steelMatShared);

      [-1, 1].forEach((side) => {
        const holder = new TransformNode(`ws_mon_holder_${side}`, this.scene);
        holder.position.set(-0.14 + side * 0.36, 1.07, -0.22);
        holder.rotation.y = -side * 0.18;
        holder.parent = parent;

        const bezel = MeshBuilder.CreateBox(`ws_mon_bezel_${side}`, { width: 0.68, height: 0.39, depth: 0.026 }, this.scene);
        bezel.material = gunmetalMat;
        bezel.parent = holder;
        bezel.receiveShadows = true;
        bezel.metadata = { furnitureUid: uid, label };
        this.shadowGen.addShadowCaster(bezel, false);
        out.push(bezel);

        const scr = MeshBuilder.CreatePlane(`ws_mon_screen_${side}`, { width: 0.65, height: 0.36 }, this.scene);
        scr.position.z = 0.016;
        scr.rotation.y = Math.PI;
        scr.material = side < 0 ? screenLeftMat : screenRightMat;
        scr.parent = holder;
        scr.metadata = { furnitureUid: uid, label };
        out.push(scr);
      });

      // Sleek brushed-metal cantilever architect desk lamp with warm LED strip
      const lampBase = MeshBuilder.CreateCylinder('ws_lamp_base', { height: 0.024, diameter: 0.16, tessellation: 16 }, this.scene);
      lampBase.position.set(-0.76, 0.785, -0.22);
      register(lampBase, gunmetalMat);
      const lampArm = MeshBuilder.CreateCylinder('ws_lamp_arm', { height: 0.48, diameter: 0.018, tessellation: 10 }, this.scene);
      lampArm.position.set(-0.74, 1.01, -0.20);
      lampArm.rotation.z = -0.25;
      register(lampArm, steelMatShared);
      const lampHead = MeshBuilder.CreateBox('ws_lamp_head', { width: 0.24, height: 0.022, depth: 0.055 }, this.scene);
      lampHead.position.set(-0.62, 1.22, -0.16);
      register(lampHead, gunmetalMat);

      // Ergonomic Executive Mesh Swivel Chair (positioned naturally facing the desk!)
      const chRoot = new TransformNode('ws_exec_chair', this.scene);
      chRoot.position.set(-0.14, 0, 0.72);
      chRoot.rotation.y = Math.PI;
      chRoot.parent = parent;

      const chStem = MeshBuilder.CreateCylinder('ws_ch_stem', { height: 0.38, diameter: 0.055, tessellation: 12 }, this.scene);
      chStem.position.y = 0.22;
      chStem.material = steelMatShared;
      chStem.parent = chRoot;
      chStem.metadata = { furnitureUid: uid, label };
      out.push(chStem);

      for (let s = 0; s < 5; s++) {
        const ang = (s / 5) * Math.PI * 2;
        const spoke = MeshBuilder.CreateBox(`ws_ch_spoke_${s}`, { width: 0.32, height: 0.03, depth: 0.04 }, this.scene);
        spoke.position.set(Math.cos(ang) * 0.16, 0.055, Math.sin(ang) * 0.16);
        spoke.rotation.y = -ang;
        spoke.material = steelMatShared;
        spoke.parent = chRoot;
        spoke.metadata = { furnitureUid: uid, label };
        out.push(spoke);
      }

      const chSeat = MeshBuilder.CreateBox('ws_ch_seat', { width: 0.52, height: 0.08, depth: 0.50 }, this.scene);
      chSeat.position.set(0, 0.46, 0);
      chSeat.material = chairMeshMat;
      chSeat.parent = chRoot;
      chSeat.metadata = { furnitureUid: uid, label };
      this.shadowGen.addShadowCaster(chSeat, false);
      out.push(chSeat);

      const chBack = MeshBuilder.CreateBox('ws_ch_back', { width: 0.48, height: 0.68, depth: 0.06 }, this.scene);
      chBack.position.set(0, 0.84, -0.23);
      chBack.rotation.x = -0.08;
      chBack.material = chairMeshMat;
      chBack.parent = chRoot;
      chBack.metadata = { furnitureUid: uid, label };
      this.shadowGen.addShadowCaster(chBack, false);
      out.push(chBack);

      [-0.27, 0.27].forEach((ax, i) => {
        const arm = MeshBuilder.CreateBox(`ws_ch_arm_${i}`, { width: 0.045, height: 0.22, depth: 0.30 }, this.scene);
        arm.position.set(ax, 0.59, -0.04);
        arm.material = gunmetalMat;
        arm.parent = chRoot;
        arm.metadata = { furnitureUid: uid, label };
        out.push(arm);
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

  public registerLocalCustomModels(
    entries: Array<{ id: string; name: string; rootUrl: string; fileName: string; skpPath?: string }>
  ): number {
    let added = 0;
    for (const e of entries) {
      if (this.models.some((m) => m.id === e.id)) continue;
      this.models.unshift({
        id: e.id,
        name: e.name,
        category: 'Imported',
        rootUrl: e.rootUrl,
        fileName: e.fileName,
        thumb: '/assets/textures/arch_concrete/diffuse.jpg',
        defaultScale: 1.0,
        skpPath: e.skpPath,
      });
      added++;
    }
    return added;
  }

  public registerRemoteBlenderModel(
    url: string,
    name: string,
    category = 'Imported',
    badge = 'Blender'
  ): ModelLibraryItem {
    const lastSlash = url.lastIndexOf('/');
    const rootUrl = lastSlash >= 0 ? url.slice(0, lastSlash + 1) : '/';
    const fileName = decodeURIComponent(lastSlash >= 0 ? url.slice(lastSlash + 1) : url);
    const existing = this.models.find((m) => m.rootUrl === rootUrl && m.fileName === fileName);
    if (existing) {
      existing.skpPath = undefined;
      if (this.deletedModelIds.delete(existing.id)) {
        this.saveDeletedLibraryPrefs();
      }
      return existing;
    }
    const id = `lib_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const item: ModelLibraryItem = {
      id,
      name: badge ? `${name} (${badge})` : name,
      category,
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
    const gen = this.stageGeneration;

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
        // Great Room — Next-Gen OLED TV mounted cleanly proud of sandstone feature wall (100% unobstructed & clear of all doors!)
        { id: 'aaa_oled_wall_tv', pos: [-1.45, 0.09, -0.46], rot: 0, scale: 0.92, s: 0 },
        { id: 'sofa_02', pos: [-2.5, 0.09, 3.3], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-2.5, 0.09, 1.85], rot: 0, scale: 1.0, s: 0, tag: 'v3_coffee' },
        { id: 'classic_laptop', pos: [-2.5, 0.5, 1.85], rot: 0.4, scale: 1.0, s: 0, onTopOf: 'v3_coffee', dx: 0.15, dz: 0.0 },
        { id: 'mid_century_lounge_chair', pos: [-5.4, 0.09, 2.2], rot: Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'modern_arm_chair_01', pos: [0.3, 0.09, 2.2], rot: -Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'aaa_ripple_curtains', pos: [-3.2, 0.09, 5.72], rot: Math.PI, scale: 1.05, s: 0 },
        // Kitchen Appliances & Dining (Low-Poly Modern Smart Fridge + Smart Washer + Stove — front-facing & 100% unobstructed!)
        { id: 'modern_smart_fridge', pos: [4.75, 0.09, -0.32], rot: 0, scale: 1.0, s: 0 },
        { id: 'modern_smart_washer', pos: [3.85, 0.09, -0.34], rot: 0, scale: 1.0, s: 0 },
        { id: 'electric_stove', pos: [7.85, 0.09, -0.35], rot: 0, scale: 1.0, s: 0 },
        { id: 'vintage_microwave', pos: [5.0, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'aaa_espresso_bar', pos: [6.8, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'vintage_electric_kettle', pos: [6.0, 1.02, 1.85], rot: 0.4, scale: 1.0, s: 0 },
        { id: 'dining_table', pos: [5.8, 0.09, 4.05], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 3.55], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.85, 0.09, 4.55], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 3.55], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.75, 0.09, 4.55], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        // Outdoor Pool Patio: Dining Set + Cantilever Umbrella
        { id: 'outdoor_table_chair_set_01', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_cantilever_umbrella', pos: [4.4, 0.03, 8.2], rot: 0, scale: 1.0, s: 0 },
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
        // Ground Floor — Spacious 22m × 15.6m open plan with OLED TV centered cleanly on solid feature wall (100% clear of Door 1!)
        { id: 'aaa_oled_wall_tv', pos: [-1.1, 0.09, -1.25], rot: 0, scale: 0.96, s: 0 },
        { id: 'sofa_02', pos: [-4.4, 0.09, 3.2], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-4.4, 0.09, 1.75], rot: 0, scale: 1.0, s: 0, tag: 'ds_coffee' },
        { id: 'classic_laptop', pos: [-4.4, 0.5, 1.75], rot: 0.3, scale: 1.0, s: 0, onTopOf: 'ds_coffee', dx: 0.14, dz: 0.0 },
        { id: 'mid_century_lounge_chair', pos: [-7.4, 0.09, 2.2], rot: Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'modern_arm_chair_01', pos: [-1.4, 0.09, 2.2], rot: -Math.PI * 0.42, scale: 1.0, s: 0 },
        { id: 'aaa_ripple_curtains', pos: [-4.8, 0.09, 6.42], rot: Math.PI, scale: 1.05, s: 0 },
        // Kitchen Appliances & Dining (Low-Poly Modern Smart Fridge + Smart Washer + Stove — front-facing & 100% unobstructed!)
        { id: 'modern_smart_fridge', pos: [4.65, 0.09, -0.78], rot: 0, scale: 1.0, s: 0 },
        { id: 'modern_smart_washer', pos: [3.72, 0.09, -0.82], rot: 0, scale: 1.0, s: 0 },
        { id: 'electric_stove', pos: [8.4, 0.09, -0.78], rot: 0, scale: 1.0, s: 0 },
        { id: 'vintage_microwave', pos: [5.0, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'aaa_espresso_bar', pos: [6.8, 1.02, 1.8], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'vintage_electric_kettle', pos: [6.0, 1.02, 1.85], rot: 0.4, scale: 1.0, s: 0 },
        { id: 'dining_table', pos: [7.6, 0.09, 4.4], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.65, 0.09, 3.9], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.65, 0.09, 4.9], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [8.55, 0.09, 3.9], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [8.55, 0.09, 4.9], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        // Outdoor Patio: Dining Set + Real-Metal Cantilever Umbrella
        { id: 'outdoor_table_chair_set_01', pos: [4.8, 0.03, 9.0], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_cantilever_umbrella', pos: [4.8, 0.03, 9.0], rot: 0, scale: 1.0, s: 0 },
        // L0 Guest Suite & Executive Home Office Workspace
        { id: 'dimanche_bed', pos: [-6.4, 0.09, -5.2], rot: 0, scale: 0.96, s: 0 },
        { id: 'aaa_executive_office_workspace', pos: [6.2, 0.09, -5.2], rot: 0, scale: 1.0, s: 0 },
        // Level 1 Upper Floor (spacious Pyjama Lounge + Master Suite with wide stair gallery!)
        { id: 'dimanche_bed', pos: [-6.4, y1, 2.2], rot: 0, scale: 1.0, s: 1 },
        { id: 'aaa_ripple_curtains', pos: [-5.8, y1, 6.42], rot: Math.PI, scale: 1.02, s: 1 },
        { id: 'sofa_03', pos: [6.2, y1, 2.4], rot: Math.PI * 0.5, scale: 1.0, s: 1 },
        { id: 'modern_coffee_table_01', pos: [7.8, y1, 2.4], rot: Math.PI * 0.5, scale: 0.92, s: 1 },
        { id: 'aaa_oled_wall_tv', pos: [10.45, y1, 2.4], rot: -Math.PI * 0.5, scale: 0.9, s: 1 },
        { id: 'dimanche_bed', pos: [-5.6, y1, -5.2], rot: 0, scale: 0.95, s: 1 },
        { id: 'dimanche_bed', pos: [5.6, y1, -5.2], rot: 0, scale: 0.95, s: 1 }
      );
    } else if (blueprintId === 'metropolis-corporate-4storey') {
      const y1 = storeyHeightM + 0.09;
      const y2 = storeyHeightM * 2 + 0.09;
      const y3 = storeyHeightM * 3 + 0.09;
      list.push(
        // L0 Atrium Lobby — Corporate Lounge + Video Wall (Elevator shafts & Stairwell 100% clear!)
        { id: 'sofa_02', pos: [-6.5, 0.09, 2.6], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'coffee_table_round_01', pos: [-4.6, 0.09, 2.6], rot: 0, scale: 1.0, s: 0 },
        { id: 'mid_century_lounge_chair', pos: [-2.8, 0.09, 2.6], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'aaa_corporate_videowall', pos: [-4.8, 0.09, -5.85], rot: 0, scale: 1.0, s: 0 },
        // L1 Collaborative Tech Studio + Private Personal Executive Office (ZERO bookshelf in elevator!)
        { id: 'aaa_executive_office_workspace', pos: [-7.2, y1, 2.0], rot: 0, scale: 1.0, s: 1 },
        { id: 'aaa_executive_office_workspace', pos: [-2.4, y1, 2.0], rot: 0, scale: 1.0, s: 1 },
        { id: 'steel_frame_shelves_01', pos: [-9.8, y1, -4.8], rot: Math.PI * 0.5, scale: 1.0, s: 1 },
        { id: 'aaa_executive_office_workspace', pos: [5.4, y1, 4.9], rot: Math.PI, scale: 0.96, s: 1 },
        // L2 Executive Boardrooms + Private Personal Executive Office
        { id: 'dining_table', pos: [-4.5, y2, 1.0], rot: 0, scale: 1.35, s: 2 },
        { id: 'dining_chair_02', pos: [-5.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.5, y2, 2.05], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-5.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.5, y2, -0.05], rot: 0, scale: 1.0, s: 2 },
        { id: 'aaa_corporate_videowall', pos: [-4.5, y2, -5.85], rot: 0, scale: 1.05, s: 2 },
        { id: 'aaa_executive_office_workspace', pos: [5.4, y2, 4.9], rot: Math.PI, scale: 0.96, s: 2 },
        // L3 Penthouse C-Suite & Sky Lounge (100% clear of Elevator & Stairwell!)
        { id: 'aaa_executive_office_workspace', pos: [-6.4, y3, -2.4], rot: 0, scale: 1.05, s: 3 },
        { id: 'aaa_executive_office_workspace', pos: [5.4, y3, 4.9], rot: Math.PI, scale: 0.98, s: 3 },
        { id: 'sofa_02', pos: [-6.2, y3, 3.8], rot: Math.PI, scale: 1.0, s: 3 },
        { id: 'modern_coffee_table_01', pos: [-6.2, y3, 2.3], rot: 0, scale: 0.95, s: 3 },
        { id: 'aaa_oled_wall_tv', pos: [-1.4, y3, -5.85], rot: 0, scale: 0.98, s: 3 }
      );
    }

    if (list.length === 0) return;

    const discardIfStale = (spawned: PlacedFurnitureItem | null): PlacedFurnitureItem | null => {
      if (!spawned) return null;
      if (gen !== this.stageGeneration) {
        for (const m of spawned.meshes) m.dispose();
        spawned.root.dispose();
        this.placedModels = this.placedModels.filter((it) => it.uid !== spawned.uid);
        this.interactiveTvs = this.interactiveTvs.filter((tv) => tv.uid !== spawned.uid);
        return null;
      }
      return spawned;
    };

    // Pass 1: Spawn floor-standing items first so desks/tables expose their exact top surface bounds.max.y
    const floorItems = list.filter((e) => !e.onTopOf);
    const surfaceItems = list.filter((e) => !!e.onTopOf);
    const taggedBounds = new Map<string, { x: number; z: number; topY: number }>();

    await Promise.all(
      floorItems.map(async (p) => {
        if (gen !== this.stageGeneration) return;
        const spawned = discardIfStale(
          await this.spawnLibraryModel(
            p.id,
            new Vector3(p.pos[0], p.pos[1], p.pos[2]),
            p.rot,
            p.scale ?? 1.0,
            p.s ?? 0,
            storeyHeightM
          ).catch(() => null)
        );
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

    if (gen !== this.stageGeneration) return;

    // Pass 2: Spawn laptops & desk lamps flush on top of their supporting table/desk surface!
    await Promise.all(
      surfaceItems.map(async (p) => {
        if (gen !== this.stageGeneration) return;
        const host = p.onTopOf ? taggedBounds.get(p.onTopOf) : undefined;
        const pos = host
          ? new Vector3(host.x + (p.dx ?? 0), host.topY, host.z + (p.dz ?? 0))
          : new Vector3(p.pos[0], p.pos[1], p.pos[2]);
        discardIfStale(
          await this.spawnLibraryModel(p.id, pos, p.rot, p.scale ?? 1.0, p.s ?? 0, storeyHeightM).catch(() => null)
        );
      })
    );
  }

  private plantFactoryLodGroups: Array<{
    root: TransformNode;
    buckets: AbstractMesh[][];
    activeTier: number;
  }> = [];
  private pfLodHookInstalled = false;
  private pfLodFrameTick = 0;

  private registerPlantFactoryLodGroup(root: TransformNode, buckets: AbstractMesh[][]): void {
    this.plantFactoryLodGroups.push({ root, buckets, activeTier: 0 });
    if (this.pfLodHookInstalled) return;
    this.pfLodHookInstalled = true;
    // Distance thresholds (m): 0..18 LOD0, 18..34 LOD1, 34..58 LOD2, 58..92 LOD3, 92..145 LOD4, 145+ Billboard
    const distThresholds = [18, 34, 58, 92, 145];
    this.scene.onBeforeRenderObservable.add(() => {
      if (this.plantFactoryLodGroups.length === 0) return;
      this.pfLodFrameTick++;
      if (this.pfLodFrameTick % 6 !== 0) return; // 10Hz LOD update -> virtually 0 CPU cost!
      const cam = this.scene.activeCamera;
      if (!cam) return;
      const camPos = cam.globalPosition;

      for (let i = this.plantFactoryLodGroups.length - 1; i >= 0; i--) {
        const g = this.plantFactoryLodGroups[i];
        if (g.root.isDisposed()) {
          this.plantFactoryLodGroups.splice(i, 1);
          continue;
        }
        const dist = Vector3.Distance(camPos, g.root.getAbsolutePosition());
        let desired = 5;
        for (let t = 0; t < distThresholds.length; t++) {
          if (dist < distThresholds[t]) {
            desired = t;
            break;
          }
        }
        // Fallback to nearest populated bucket if desired tier is empty
        while (desired > 0 && g.buckets[desired].length === 0) desired--;
        if (desired === g.activeTier) continue;
        for (let t = 0; t < g.buckets.length; t++) {
          const show = t === desired;
          for (const m of g.buckets[t]) {
            if (!m.isDisposed()) {
              m.setEnabled(show);
              m.isVisible = show;
            }
          }
        }
        g.activeTier = desired;
      }
    });
  }
}
