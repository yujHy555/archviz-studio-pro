import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  DynamicTexture,
  Texture,
  Color3,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';

interface SwayNode {
  node: TransformNode;
  baseRotX: number;
  baseRotZ: number;
  phase: number;
  amplitude: number;
}

/**
 * Triple-AAA Next-Gen Exterior Landscape System:
 * - Multi-layered architectural estate trees with automatic distance LOD meshes
 * - Sculpted manicured estate bushes & hedges
 * - Flowering South African garden shrubs (Agapanthus violet/white & warm blooms)
 * - Real-time organic Wind Sway engine (adjustable Wind Speed & Direction)
 * - Upgraded AAA velvety striped golf-estate PBR Lawn material
 */
export class ExteriorFoliageSystem {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  public root: TransformNode;
  private swayNodes: SwayNode[] = [];
  private windTime = 0;

  public windSpeed = 0.65;
  public windDirectionDeg = 35;
  public visible = true;

  private barkMat: PBRMaterial;
  private leafLightMat: PBRMaterial;
  private leafDarkMat: PBRMaterial;
  private bushMat: PBRMaterial;
  private flowerPurpleMat: PBRMaterial;
  private flowerWhiteMat: PBRMaterial;

  constructor(scene: Scene, shadowGen: ShadowGenerator) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.root = new TransformNode('ExteriorAAAFoliageRoot', scene);

    this.barkMat = new PBRMaterial('aaaTreeBarkMat', scene);
    this.barkMat.albedoColor = new Color3(0.32, 0.24, 0.17);
    this.barkMat.roughness = 0.94;
    this.barkMat.metallic = 0.0;

    this.leafLightMat = new PBRMaterial('aaaLeafLightMat', scene);
    this.leafLightMat.albedoColor = new Color3(0.24, 0.44, 0.18);
    this.leafLightMat.roughness = 0.72;
    this.leafLightMat.metallic = 0.0;
    this.leafLightMat.subSurface.isTranslucencyEnabled = true;
    this.leafLightMat.subSurface.translucencyIntensity = 0.28;

    this.leafDarkMat = new PBRMaterial('aaaLeafDarkMat', scene);
    this.leafDarkMat.albedoColor = new Color3(0.14, 0.3, 0.12);
    this.leafDarkMat.roughness = 0.78;
    this.leafDarkMat.metallic = 0.0;

    this.bushMat = new PBRMaterial('aaaBushMat', scene);
    this.bushMat.albedoColor = new Color3(0.18, 0.36, 0.15);
    this.bushMat.roughness = 0.84;
    this.bushMat.metallic = 0.0;

    this.flowerPurpleMat = new PBRMaterial('aaaFlowerAgapanthusMat', scene);
    this.flowerPurpleMat.albedoColor = new Color3(0.45, 0.42, 0.86);
    this.flowerPurpleMat.roughness = 0.65;
    this.flowerPurpleMat.metallic = 0.0;

    this.flowerWhiteMat = new PBRMaterial('aaaFlowerWhiteMat', scene);
    this.flowerWhiteMat.albedoColor = new Color3(0.95, 0.94, 0.9);
    this.flowerWhiteMat.roughness = 0.62;
    this.flowerWhiteMat.metallic = 0.0;

    scene.onBeforeRenderObservable.add(() => {
      this.tickWind();
    });
  }

  /**
   * Synthesizes a Triple-AAA manicured estate lawn PBR material combining rich mowed turf striping,
   * organic micro-variation, and the real CC0 normal/roughness maps so exterior lawns look photorealistic!
   */
  public static createTripleAaaLawnMaterial(scene: Scene): PBRMaterial {
    const mat = new PBRMaterial('aaaEstateLawnPBR', scene);
    const size = 512;
    const tex = new DynamicTexture('aaaLawnAlbedoTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext();

    // Base rich Steyn City emerald-olive estate turf with subtle mow bands
    ctx.fillStyle = '#3a5926';
    ctx.fillRect(0, 0, size, size);

    // Soft alternating estate mower stripes
    for (let x = 0; x < size; x += 64) {
      ctx.fillStyle = (x / 64) % 2 === 0 ? 'rgba(130, 175, 76, 0.12)' : 'rgba(28, 48, 16, 0.11)';
      ctx.fillRect(x, 0, 64, size);
    }

    // Fine multi-tone organic grass blade micro-speckling (thousands of individual blades)
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const tones = ['#2b461a', '#3d5e26', '#4d7330', '#5d843a', '#314f1f', '#6b8f42'];
    for (let i = 0; i < 16000; i++) {
      const bx = rand() * size;
      const by = rand() * size;
      const len = 2 + rand() * 5;
      ctx.strokeStyle = tones[Math.floor(rand() * tones.length)];
      ctx.lineWidth = 0.8 + rand() * 0.9;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + (rand() - 0.5) * 2.2, by - len);
      ctx.stroke();
    }
    tex.update(true);
    tex.anisotropicFilteringLevel = 8;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;

    mat.albedoTexture = tex;
    mat.albedoColor = Color3.White();

    // Blend with downloaded CC0 exterior grass normal & roughness for crisp sunlit micro-relief
    const norm = new Texture('/assets/textures/exterior_lawn/normal.jpg', scene);
    norm.anisotropicFilteringLevel = 8;
    norm.wrapU = Texture.WRAP_ADDRESSMODE;
    norm.wrapV = Texture.WRAP_ADDRESSMODE;
    mat.bumpTexture = norm;
    mat.bumpTexture.level = 0.9;

    mat.metallic = 0.0;
    mat.roughness = 0.88;
    mat.environmentIntensity = 0.55;
    return mat;
  }

  public clear(): void {
    for (const m of this.root.getChildMeshes()) m.dispose();
    for (const n of this.root.getChildren()) n.dispose();
    this.swayNodes = [];
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    this.root.setEnabled(v);
  }

  /**
   * Populates the perimeter around any Residential or Corporate building with
   * multi-LOD swaying trees, architectural hedges, bushes, and flowering garden beds.
   */
  public populateAroundFootprint(widthM: number, depthM: number, hasPool: boolean): void {
    this.clear();

    const halfW = widthM * 0.5;
    const halfD = depthM * 0.5;

    // 1. Perimeter Hero Architectural Trees (with automatic LOD levels + Wind Sway!)
    const treeSpots: Array<[number, number, number]> = [
      [-halfW - 5.2, halfD + 4.5, 1.25],
      [-halfW - 6.5, -1.0, 1.05],
      [-halfW - 4.8, -halfD - 4.5, 1.3],
      [halfW + 5.4, halfD + 4.2, 1.18],
      [halfW + 6.4, -1.5, 1.1],
      [halfW + 4.8, -halfD - 4.2, 1.28],
      [-4.0, -halfD - 5.6, 1.15],
      [5.5, -halfD - 5.8, 1.22],
      [-halfW - 3.5, hasPool ? halfD + 9.2 : halfD + 6.5, 1.08],
      [halfW + 4.2, hasPool ? halfD + 9.0 : halfD + 6.5, 1.12],
    ];

    treeSpots.forEach(([tx, tz, sc], idx) => {
      this.spawnLodTree(tx, tz, sc, idx);
    });

    // 2. Sculpted Manicured Estate Bushes & Shrubs along walkways & pool edge
    const bushSpots: Array<[number, number, number, boolean]> = [
      [-halfW - 2.2, halfD + 1.5, 1.1, true],
      [-halfW - 2.4, halfD + 3.4, 0.9, true],
      [halfW + 2.2, halfD + 1.4, 1.05, true],
      [halfW + 2.4, halfD + 3.2, 0.88, true],
      [-halfW - 2.2, -3.5, 1.0, false],
      [-halfW - 2.2, -5.8, 1.15, true],
      [halfW + 2.3, -3.8, 0.95, false],
      [halfW + 2.3, -6.0, 1.1, true],
      [5.2, hasPool ? 11.4 : halfD + 3.2, 0.95, true],
      [7.2, hasPool ? 11.4 : halfD + 3.2, 1.05, true],
      [-9.2, hasPool ? 11.5 : halfD + 3.2, 1.0, true],
      [0.0, -halfD - 2.5, 1.2, true],
      [-6.5, -halfD - 2.5, 1.0, false],
      [6.5, -halfD - 2.5, 1.0, false],
    ];

    bushSpots.forEach(([bx, bz, sc, withFlowers], idx) => {
      this.spawnFloweringShrub(bx, bz, sc, withFlowers, idx);
    });

    this.root.setEnabled(this.visible);
  }

  private spawnLodTree(x: number, z: number, scale: number, idx: number): void {
    const holder = new TransformNode(`AAA_Tree_${idx}`, this.scene);
    holder.position.set(x, -0.02, z);
    holder.rotation.y = (idx * 1.9) % (Math.PI * 2);
    holder.scaling.setAll(scale);
    holder.parent = this.root;

    // Tapered organic main trunk + 3 structural branches
    const trunk = MeshBuilder.CreateCylinder(
      `tree_trunk_${idx}`,
      { height: 3.1, diameterTop: 0.22, diameterBottom: 0.46, tessellation: 10 },
      this.scene
    );
    trunk.position.y = 1.55;
    trunk.material = this.barkMat;
    trunk.parent = holder;
    trunk.receiveShadows = true;
    this.shadowGen.addShadowCaster(trunk, false);

    // Branch arms
    const branchAngles = [0.4, 2.5, 4.6];
    branchAngles.forEach((ang, b) => {
      const br = MeshBuilder.CreateCylinder(
        `tree_branch_${idx}_${b}`,
        { height: 1.8, diameterTop: 0.08, diameterBottom: 0.16, tessellation: 7 },
        this.scene
      );
      br.position.set(Math.cos(ang) * 0.45, 2.85, Math.sin(ang) * 0.45);
      br.rotation.z = -Math.cos(ang) * 0.55;
      br.rotation.x = Math.sin(ang) * 0.55;
      br.material = this.barkMat;
      br.parent = holder;
    });

    // Wind-swaying Canopy Pivot (LOD0 high-detail multi-cluster + LOD1 simplified far canopy!)
    const canopyPivot = new TransformNode(`tree_canopy_${idx}`, this.scene);
    canopyPivot.position.y = 3.0;
    canopyPivot.parent = holder;

    const clusters: Array<[number, number, number, number, boolean]> = [
      [0, 1.35, 0, 1.55, false],
      [-1.05, 0.85, 0.55, 1.15, true],
      [1.0, 0.9, -0.45, 1.2, false],
      [0.35, 1.75, 0.72, 1.02, true],
      [-0.55, 1.65, -0.82, 1.08, true],
      [0.85, 0.55, 0.88, 0.9, true],
    ];

    clusters.forEach(([cx, cy, cz, r, isLight], cIdx) => {
      const puff = MeshBuilder.CreateIcoSphere(
        `tree_leaf_${idx}_${cIdx}`,
        { radius: r, subdivisions: 2 },
        this.scene
      );
      puff.position.set(cx, cy, cz);
      puff.scaling.set(1.15, 0.78, 1.1);
      puff.material = isLight ? this.leafLightMat : this.leafDarkMat;
      puff.parent = canopyPivot;
      puff.receiveShadows = true;
      this.shadowGen.addShadowCaster(puff, false);

      // Distance LOD1 mesh (ultra-fast low-poly icosphere beyond 42m!)
      const lod1 = MeshBuilder.CreateIcoSphere(
        `tree_leaf_lod1_${idx}_${cIdx}`,
        { radius: r, subdivisions: 1 },
        this.scene
      );
      lod1.material = puff.material;
      lod1.isVisible = false;
      puff.addLODLevel(42, lod1);
    });

    this.swayNodes.push({
      node: canopyPivot,
      baseRotX: 0,
      baseRotZ: 0,
      phase: idx * 1.17,
      amplitude: 0.032,
    });
  }

  private spawnFloweringShrub(
    x: number,
    z: number,
    scale: number,
    withFlowers: boolean,
    idx: number
  ): void {
    const holder = new TransformNode(`AAA_Shrub_${idx}`, this.scene);
    holder.position.set(x, 0, z);
    holder.scaling.setAll(scale);
    holder.parent = this.root;

    const lobes: Array<[number, number, number, number]> = [
      [0, 0.42, 0, 0.62],
      [-0.45, 0.34, 0.22, 0.48],
      [0.44, 0.36, -0.18, 0.5],
      [0.12, 0.52, 0.32, 0.42],
    ];
    lobes.forEach(([lx, ly, lz, r], i) => {
      const b = MeshBuilder.CreateIcoSphere(`shrub_lobe_${idx}_${i}`, { radius: r, subdivisions: 2 }, this.scene);
      b.position.set(lx, ly, lz);
      b.scaling.set(1.15, 0.76, 1.1);
      b.material = i % 2 === 0 ? this.bushMat : this.leafLightMat;
      b.parent = holder;
      b.receiveShadows = true;
      this.shadowGen.addShadowCaster(b, false);
    });

    if (withFlowers) {
      const fMat = idx % 2 === 0 ? this.flowerPurpleMat : this.flowerWhiteMat;
      for (let f = 0; f < 6; f++) {
        const ang = (f / 6) * Math.PI * 2 + idx;
        const rad = 0.25 + (f % 3) * 0.16;
        const bloom = MeshBuilder.CreateIcoSphere(
          `shrub_flower_${idx}_${f}`,
          { radius: 0.11, subdivisions: 1 },
          this.scene
        );
        bloom.position.set(Math.cos(ang) * rad, 0.72 + (f % 2) * 0.14, Math.sin(ang) * rad);
        bloom.material = fMat;
        bloom.parent = holder;
      }
    }

    this.swayNodes.push({
      node: holder,
      baseRotX: 0,
      baseRotZ: 0,
      phase: idx * 0.83 + 2.1,
      amplitude: 0.024,
    });
  }

  private tickWind(): void {
    if (!this.visible || this.windSpeed <= 0.005) return;
    const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() / 1000);
    this.windTime += dt * (1.2 + this.windSpeed * 2.2);

    const rad = (this.windDirectionDeg * Math.PI) / 180;
    const dirX = Math.cos(rad);
    const dirZ = Math.sin(rad);

    for (const s of this.swayNodes) {
      const gust =
        Math.sin(this.windTime + s.phase) * 0.7 +
        Math.sin(this.windTime * 2.3 + s.phase * 1.7) * 0.3;
      const bend = gust * s.amplitude * this.windSpeed;
      s.node.rotation.z = s.baseRotZ + bend * dirX;
      s.node.rotation.x = s.baseRotX + bend * dirZ;
    }
  }
}
