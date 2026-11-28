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
  storey: number;
  root: TransformNode;
  meshes: AbstractMesh[];
  locked: boolean;
  visible: boolean;
}

/**
 * Manages the photorealistic CC0 PBR Material Library + 3D Archviz Model Library:
 * - Triple-AAA Luxury Upholstered King Bed (backlit fluted headboard, rounded duvet, pillows, sconces)
 * - Triple-AAA Next-Gen Sculpted Interior Fiddle-Leaf Potplant (ribbed planter + 28 arched botanical leaves)
 * - Tech & Screens Pack: 85" OLED Wall TV, Pro Laptop, 140" Corporate Boardroom LED Screen
 * - Corporate Suite: 8-Seat Executive Boardroom Table, Glass Workstation, Lounge Seating, CC0 Plants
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
    scaleMultiplier = 1.0,
    storey = 0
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
        // Convert glTF ALPHABLEND leaf cards -> crisp ALPHATEST + two-sided sunlit foliage!
        if (m.material instanceof PBRMaterial) {
          const lname = m.material.name.toLowerCase();
          const hasAlphaMode =
            m.material.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST ||
            m.material.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND ||
            m.material.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATESTANDBLEND;

          const isFoliageMat =
            (spec.category === 'Plants' || spec.category === 'Trees') &&
            !lname.includes('pot') &&
            !lname.includes('ceramic') &&
            !lname.includes('soil') &&
            !lname.includes('bark') &&
            !lname.includes('trunk') &&
            !lname.includes('branch') &&
            !lname.includes('boulder');

          if (isFoliageMat || hasAlphaMode) {
            m.material.backFaceCulling = false;
            m.material.twoSidedLighting = true;
            if (hasAlphaMode && m.material.albedoTexture) {
              m.material.albedoTexture.hasAlpha = true;
              m.material.useAlphaFromAlbedoTexture = true;
              m.material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
              m.material.alphaCutOff = 0.45;
              m.material.needDepthPrePass = false;
            }
          }
        }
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
      storey,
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
      // Triple-AAA Contemporary Archviz King Bed (rounded upholstered bouclé frame, backlit LED headboard, plush linens!)
      const boucleMat = makeFlatMat('boucleFabric', '#dfd8cc', 0.94, 0.0);
      const linenMat = makeFlatMat('linenWhite', '#f6f4f0', 0.88, 0.0);
      const throwMat = makeFlatMat('quiltedThrow', '#9d8d7c', 0.86, 0.0);
      const pillowAccentMat = makeFlatMat('pillowAccent', '#b8a894', 0.9, 0.0);
      const ledHaloMat = makeFlatMat('bedLedHalo', '#ffe5b8', 0.2, 0.0, '#ffd48a', 2.4);

      const plinth = MeshBuilder.CreateBox('bed_plinth', { width: 1.9, height: 0.12, depth: 2.05 }, this.scene);
      plinth.position.set(0, 0.06, 0);
      register(plinth, slateMat);

      // Soft rounded upholstered platform base
      const frame = MeshBuilder.CreateBox('bed_frame', { width: 2.34, height: 0.26, depth: 2.36 }, this.scene);
      frame.position.set(0, 0.24, 0.02);
      register(frame, boucleMat);

      // Architectural walnut backdrop + warm backlit recessed LED halo strip!
      const wallPanel = MeshBuilder.CreateBox('bed_walnut_backdrop', { width: 3.65, height: 1.55, depth: 0.08 }, this.scene);
      wallPanel.position.set(0, 0.9, -1.18);
      register(wallPanel, timberMat);

      const ledTop = MeshBuilder.CreateBox('bed_led_halo', { width: 3.55, height: 0.04, depth: 0.05 }, this.scene);
      ledTop.position.set(0, 1.66, -1.14);
      register(ledTop, ledHaloMat);

      // Rounded vertical tufted bouclé headboard bolsters
      for (let i = -3; i <= 3; i++) {
        const flute = MeshBuilder.CreateCapsule(
          `bed_head_flute_${i}`,
          { radius: 0.16, height: 1.12, tessellation: 14 },
          this.scene
        );
        flute.position.set(i * 0.31, 0.82, -1.06);
        flute.scaling.z = 0.55;
        register(flute, boucleMat);
      }

      // Plush rounded King Mattress + Soft Draped Duvet
      const mattress = MeshBuilder.CreateBox('bed_mattress', { width: 2.06, height: 0.3, depth: 2.1 }, this.scene);
      mattress.position.set(0, 0.5, 0.04);
      register(mattress, linenMat);

      const duvet = MeshBuilder.CreateCapsule('bed_duvet_drape', { radius: 0.82, height: 2.18, tessellation: 18 }, this.scene);
      duvet.rotation.z = Math.PI * 0.5;
      duvet.scaling.set(0.18, 1.0, 0.95);
      duvet.position.set(0, 0.62, 0.3);
      register(duvet, linenMat);

      // Folded quilted designer throw blanket across foot of bed
      const footThrow = MeshBuilder.CreateBox('bed_throw', { width: 2.18, height: 0.1, depth: 0.66 }, this.scene);
      footThrow.position.set(0, 0.68, 0.74);
      register(footThrow, throwMat);

      // 4 Plush Angled Pillows + Central Cylindrical Accent Bolster
      [-0.5, 0.5].forEach((px, idx) => {
        const p1 = MeshBuilder.CreateCapsule(`bed_p1_${idx}`, { radius: 0.17, height: 0.78, tessellation: 12 }, this.scene);
        p1.rotation.z = Math.PI * 0.5;
        p1.rotation.x = -0.25;
        p1.scaling.z = 0.55;
        p1.position.set(px, 0.82, -0.82);
        register(p1, linenMat);

        const p2 = MeshBuilder.CreateCapsule(`bed_p2_${idx}`, { radius: 0.14, height: 0.64, tessellation: 12 }, this.scene);
        p2.rotation.z = Math.PI * 0.5;
        p2.rotation.x = -0.35;
        p2.scaling.z = 0.55;
        p2.position.set(px, 0.77, -0.62);
        register(p2, pillowAccentMat);
      });

      const bolster = MeshBuilder.CreateCapsule('bed_bolster', { radius: 0.1, height: 0.9, tessellation: 14 }, this.scene);
      bolster.rotation.z = Math.PI * 0.5;
      bolster.position.set(0, 0.74, -0.44);
      register(bolster, throwMat);

      // Dual Floating Nightstands + Alabaster Globe Sconces
      [-1.52, 1.52].forEach((nx, idx) => {
        const stand = MeshBuilder.CreateBox(`bed_stand_${idx}`, { width: 0.56, height: 0.22, depth: 0.46 }, this.scene);
        stand.position.set(nx, 0.44, -0.88);
        register(stand, oakMat);

        const top = MeshBuilder.CreateBox(`bed_stand_top_${idx}`, { width: 0.58, height: 0.03, depth: 0.48 }, this.scene);
        top.position.set(nx, 0.565, -0.88);
        register(top, marbleMat);

        const cord = MeshBuilder.CreateCylinder(`bed_sconce_cord_${idx}`, { height: 0.52, diameter: 0.015 }, this.scene);
        cord.position.set(nx, 1.38, -0.92);
        register(cord, bronzeMat);

        const globe = MeshBuilder.CreateSphere(`bed_sconce_globe_${idx}`, { diameter: 0.2, segments: 14 }, this.scene);
        globe.position.set(nx, 1.06, -0.92);
        register(globe, ledHaloMat);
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
      // 85" Frameless OLED Wall TV + Floating Walnut Media Console
      const screenMat = this.createScreenDisplayMaterial('VILLA VERANO CINEMA', '#38bdf8', uid);

      const consoleUnit = MeshBuilder.CreateBox('tv_console', { width: 2.8, height: 0.42, depth: 0.48 }, this.scene);
      consoleUnit.position.set(0, 0.34, 0.14);
      register(consoleUnit, oakMat);

      const consoleTop = MeshBuilder.CreateBox('tv_console_top', { width: 2.84, height: 0.03, depth: 0.5 }, this.scene);
      consoleTop.position.set(0, 0.565, 0.14);
      register(consoleTop, marbleMat);

      const bezel = MeshBuilder.CreateBox('tv_bezel', { width: 1.94, height: 1.12, depth: 0.04 }, this.scene);
      bezel.position.set(0, 1.46, 0);
      register(bezel, slateMat);

      const panel = MeshBuilder.CreateBox('tv_screen', { width: 1.88, height: 1.06, depth: 0.015 }, this.scene);
      panel.position.set(0, 1.46, 0.022);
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
      // 140" Corporate Boardroom LED Presentation Screen
      const screenMat = this.createScreenDisplayMaterial('STEYN CITY MASTERPLAN', '#d4b06a', uid);
      const frame = MeshBuilder.CreateBox('vw_frame', { width: 3.4, height: 1.92, depth: 0.08 }, this.scene);
      frame.position.set(0, 1.85, 0);
      register(frame, slateMat);

      const display = MeshBuilder.CreateBox('vw_screen', { width: 3.3, height: 1.82, depth: 0.02 }, this.scene);
      display.position.set(0, 1.85, 0.045);
      register(display, screenMat);

      const cred = MeshBuilder.CreateBox('vw_credenza', { width: 3.5, height: 0.58, depth: 0.52 }, this.scene);
      cred.position.set(0, 0.29, 0.22);
      register(cred, timberMat);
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

  public async importCustomModelFile(file: File, dropPos: Vector3, storey = 0): Promise<PlacedFurnitureItem> {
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
        storey,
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
      const baseFloorY = item.storey * storeyHeightM;
      const localOffset = item.root.position.y - Math.floor(item.root.position.y / storeyHeightM) * storeyHeightM;
      // Preserve clean elevation per storey when toggling exploded view
      const targetFloorY = item.storey * (storeyHeightM + gap);
      if (exploded || item.storey > 0) {
        item.root.position.y = targetFloorY + Math.max(0.08, Math.min(1.5, localOffset || 0.08));
      } else {
        void baseFloorY;
      }
    }
  }

  public async stageForBlueprint(blueprintId: string, storeyHeightM: number): Promise<void> {
    this.clearPlacedFurniture();
    const list: Array<{ id: string; pos: [number, number, number]; rot: number; scale?: number; s?: number }> = [];

    if (blueprintId === 'villa-verano-3bed') {
      list.push(
        // Great Room — 100% Real Artist-Baked CC0 PBR Models!
        { id: 'sofa_02', pos: [-2.6, 0.09, 1.5], rot: Math.PI, scale: 1.05, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-2.6, 0.09, 3.3], rot: 0, scale: 1.15, s: 0 },
        { id: 'classic_laptop', pos: [-2.6, 0.56, 3.3], rot: 0.4, scale: 1.0, s: 0 },
        { id: 'mid_century_lounge_chair', pos: [-5.6, 0.09, 3.2], rot: Math.PI * 0.35, scale: 1.08, s: 0 },
        { id: 'modern_arm_chair_01', pos: [0.5, 0.09, 3.2], rot: -Math.PI * 0.4, scale: 1.05, s: 0 },
        { id: 'modern_wooden_cabinet', pos: [-7.9, 0.09, 2.2], rot: Math.PI * 0.5, scale: 1.15, s: 0 },
        { id: 'aaa_oled_wall_tv', pos: [-8.3, 0.09, 2.2], rot: Math.PI * 0.5, scale: 0.95, s: 0 },
        // Dining & Patio — Real Baked Models!
        { id: 'dining_table', pos: [5.8, 0.09, 4.0], rot: Math.PI * 0.5, scale: 1.05, s: 0 },
        { id: 'dining_chair_02', pos: [4.8, 0.09, 3.5], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [4.8, 0.09, 4.5], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.8, 0.09, 3.5], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.8, 0.09, 4.5], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'outdoor_table_chair_set_01', pos: [4.5, 0.05, 8.2], rot: 0, scale: 1.05, s: 0 },
        // Real Photogrammetry Baked Botanical Interior Potplants!
        { id: 'calathea_orbifolia_01', pos: [-7.6, 0.09, 4.8], rot: 0.4, scale: 1.8, s: 0 },
        { id: 'pachira_aquatica_01', pos: [2.2, 0.09, 4.8], rot: 1.1, scale: 1.45, s: 0 },
        { id: 'anthurium_botany_01', pos: [7.8, 0.09, 4.8], rot: 0.8, scale: 1.75, s: 0 },
        // Bedrooms & Study
        { id: 'aaa_luxury_king_bed', pos: [-5.5, 0.09, -5.1], rot: 0, scale: 1.0, s: 0 },
        { id: 'aaa_luxury_king_bed', pos: [1.0, 0.09, -5.1], rot: 0, scale: 0.86, s: 0 },
        { id: 'metal_office_desk', pos: [6.5, 0.09, -4.6], rot: 0, scale: 1.05, s: 0 },
        { id: 'dining_chair_02', pos: [6.5, 0.09, -3.7], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'classic_laptop', pos: [6.5, 0.85, -4.6], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'desk_lamp_arm_01', pos: [7.1, 0.85, -4.8], rot: -0.6, scale: 1.0, s: 0 }
      );
    } else if (blueprintId === 'steyn-4bed-double-storey') {
      const y1 = storeyHeightM + 0.09;
      list.push(
        // Ground Floor — Real Baked Models
        { id: 'sofa_02', pos: [-3.2, 0.09, 1.5], rot: Math.PI, scale: 1.08, s: 0 },
        { id: 'modern_coffee_table_01', pos: [-3.2, 0.09, 3.3], rot: 0, scale: 1.15, s: 0 },
        { id: 'mid_century_lounge_chair', pos: [-6.0, 0.09, 3.2], rot: Math.PI * 0.35, scale: 1.08, s: 0 },
        { id: 'classic_laptop', pos: [-3.2, 0.56, 3.3], rot: 0.3, scale: 1.0, s: 0 },
        { id: 'aaa_oled_wall_tv', pos: [-8.3, 0.09, 2.2], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_table', pos: [5.8, 0.09, 3.9], rot: Math.PI * 0.5, scale: 1.05, s: 0 },
        { id: 'dining_chair_02', pos: [4.8, 0.09, 3.4], rot: Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'dining_chair_02', pos: [6.8, 0.09, 3.4], rot: -Math.PI * 0.5, scale: 1.0, s: 0 },
        { id: 'outdoor_table_chair_set_01', pos: [4.5, 0.05, 8.2], rot: 0, scale: 1.05, s: 0 },
        { id: 'pachira_aquatica_01', pos: [-7.7, 0.09, 4.7], rot: 0.3, scale: 1.5, s: 0 },
        { id: 'calathea_orbifolia_01', pos: [2.2, 0.09, 4.7], rot: 1.0, scale: 1.85, s: 0 },
        { id: 'aaa_luxury_king_bed', pos: [-5.2, 0.09, -5.0], rot: 0, scale: 0.9, s: 0 },
        { id: 'metal_office_desk', pos: [5.5, 0.09, -4.6], rot: 0, scale: 1.05, s: 0 },
        { id: 'classic_laptop', pos: [5.5, 0.85, -4.6], rot: Math.PI, scale: 1.0, s: 0 },
        { id: 'desk_lamp_arm_01', pos: [6.1, 0.85, -4.8], rot: -0.5, scale: 1.0, s: 0 },
        // Level 1 Upper Floor
        { id: 'aaa_luxury_king_bed', pos: [-4.8, y1, 1.6], rot: Math.PI, scale: 1.02, s: 1 },
        { id: 'anthurium_botany_01', pos: [-7.8, y1, 4.5], rot: 0.6, scale: 1.75, s: 1 },
        { id: 'sofa_03', pos: [4.2, y1, 1.6], rot: Math.PI, scale: 0.95, s: 1 },
        { id: 'modern_coffee_table_01', pos: [4.2, y1, 3.2], rot: 0, scale: 1.0, s: 1 },
        { id: 'aaa_oled_wall_tv', pos: [8.3, y1, 2.0], rot: -Math.PI * 0.5, scale: 0.9, s: 1 },
        { id: 'aaa_luxury_king_bed', pos: [-4.5, y1, -5.0], rot: 0, scale: 0.9, s: 1 },
        { id: 'aaa_luxury_king_bed', pos: [4.5, y1, -5.0], rot: 0, scale: 0.9, s: 1 }
      );
    } else if (blueprintId === 'metropolis-corporate-4storey') {
      const y1 = storeyHeightM + 0.09;
      const y2 = storeyHeightM * 2 + 0.09;
      const y3 = storeyHeightM * 3 + 0.09;
      list.push(
        // L0 Atrium Lobby — Real Baked Corporate Models + Photogrammetry Plants
        { id: 'sofa_02', pos: [-6.5, 0.09, 3.0], rot: Math.PI * 0.5, scale: 1.1, s: 0 },
        { id: 'coffee_table_round_01', pos: [-4.4, 0.09, 3.0], rot: 0, scale: 1.15, s: 0 },
        { id: 'mid_century_lounge_chair', pos: [-2.6, 0.09, 3.0], rot: -Math.PI * 0.5, scale: 1.08, s: 0 },
        { id: 'aaa_corporate_videowall', pos: [-5.0, 0.09, -5.8], rot: 0, scale: 1.05, s: 0 },
        { id: 'pachira_aquatica_01', pos: [-9.2, 0.09, 6.0], rot: 0.2, scale: 1.65, s: 0 },
        { id: 'calathea_orbifolia_01', pos: [9.2, 0.09, 6.0], rot: 1.5, scale: 2.0, s: 0 },
        // L1 Collaborative Tech Studio
        { id: 'metal_office_desk', pos: [-6.8, y1, 2.0], rot: 0, scale: 1.08, s: 1 },
        { id: 'classic_laptop', pos: [-6.8, y1 + 0.78, 2.0], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'desk_lamp_arm_01', pos: [-6.2, y1 + 0.78, 1.8], rot: -0.5, scale: 1.0, s: 1 },
        { id: 'dining_chair_02', pos: [-6.8, y1, 2.9], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'metal_office_desk', pos: [-2.4, y1, 2.0], rot: 0, scale: 1.08, s: 1 },
        { id: 'classic_laptop', pos: [-2.4, y1 + 0.78, 2.0], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'dining_chair_02', pos: [-2.4, y1, 2.9], rot: Math.PI, scale: 1.0, s: 1 },
        { id: 'steel_frame_shelves_01', pos: [7.2, y1, -5.2], rot: 0, scale: 1.15, s: 1 },
        { id: 'anthurium_botany_01', pos: [-9.2, y1, 5.8], rot: 0.8, scale: 1.85, s: 1 },
        // L2 Executive Boardrooms & Video Wall
        { id: 'dining_table', pos: [-4.5, y2, 1.0], rot: 0, scale: 1.45, s: 2 },
        { id: 'dining_chair_02', pos: [-5.6, y2, 2.1], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, 2.1], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.4, y2, 2.1], rot: Math.PI, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-5.6, y2, -0.1], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-4.5, y2, -0.1], rot: 0, scale: 1.0, s: 2 },
        { id: 'dining_chair_02', pos: [-3.4, y2, -0.1], rot: 0, scale: 1.0, s: 2 },
        { id: 'aaa_corporate_videowall', pos: [-4.5, y2, -5.8], rot: 0, scale: 1.1, s: 2 },
        { id: 'pachira_aquatica_01', pos: [9.0, y2, 5.6], rot: 0.4, scale: 1.5, s: 2 },
        // L3 Penthouse C-Suite & Sky Lounge
        { id: 'metal_office_desk', pos: [-5.5, y3, -1.5], rot: 0, scale: 1.15, s: 3 },
        { id: 'classic_laptop', pos: [-5.5, y3 + 0.82, -1.5], rot: Math.PI, scale: 1.0, s: 3 },
        { id: 'sofa_02', pos: [6.8, y3, 1.5], rot: Math.PI, scale: 1.05, s: 3 },
        { id: 'modern_coffee_table_01', pos: [6.8, y3, 3.2], rot: 0, scale: 1.1, s: 3 },
        { id: 'aaa_oled_wall_tv', pos: [10.3, y3, 1.5], rot: -Math.PI * 0.5, scale: 1.0, s: 3 },
        { id: 'calathea_orbifolia_01', pos: [-9.0, y3, 5.6], rot: 0.4, scale: 1.85, s: 3 }
      );
    }

    await Promise.all(
      list.map((p) =>
        this.spawnLibraryModel(p.id, new Vector3(p.pos[0], p.pos[1], p.pos[2]), p.rot, p.scale ?? 1.0, p.s ?? 0).catch(
          () => null
        )
      )
    );
  }
}
