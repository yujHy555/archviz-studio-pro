import {
  Scene,
  TransformNode,
  MeshBuilder,
  Mesh,
  PBRMaterial,
  Color3,
  ShadowGenerator,
  VertexBuffer,
  Vector3,
  SceneLoader,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { BlueprintDesign, WallSegmentSpec } from './BlueprintSchema';
import { AssetMaterialManager } from '../library/AssetMaterialManager';
import { sanitizeLeafMaterial } from '../environment/FoliageMaterialHelper';

export interface InteractiveDoorHandle {
  id: string;
  label: string;
  kind: 'hinged' | 'slider';
  pivot: TransformNode;
  closedValue: number;
  openValue: number;
  currentValue: number;
  targetValue: number;
  isOpen: boolean;
}

export interface GeneratedArchResult {
  root: TransformNode;
  storeyNodes: Map<number, TransformNode>;
  storeyRoofMeshes: Map<number, Mesh[]>;
  bakeableMeshes: Mesh[];
  roofMeshes: Mesh[];
  doors: InteractiveDoorHandle[];
  blueprint: BlueprintDesign;
}

/**
 * Generates clean, ZERO-Z-FIGHTING, non-overlapping bake-ready 1:1 metric 3D architecture:
 * - Strict elevation clearances: Lawn (-0.20m) < Stone (-0.10m) < Plinth (0.00m) < Room Floors (+0.085m)
 * - Patio deck starts cleanly NORTH of foundation plinth (zero overlap along north facade!)
 * - Room floors & ceilings inset cleanly inside wall inner faces (zero floor-wall intersection!)
 * - Window/door mullions inset cleanly inside cutouts (zero coplanar mullion-wall flicker!)
 * - Perpendicular & interior walls trimmed cleanly at every corner & T-junction!
 */
export class BlueprintGenerator {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private matMgr: AssetMaterialManager;
  public currentRoot: TransformNode | null = null;
  public storeyNodes = new Map<number, TransformNode>();
  public storeyRoofMeshes = new Map<number, Mesh[]>();
  public bakeableMeshes: Mesh[] = [];
  public roofMeshes: Mesh[] = [];
  public interactiveDoors: InteractiveDoorHandle[] = [];
  private activeDesign: BlueprintDesign | null = null;

  private glassMat: PBRMaterial;
  private mullionMat: PBRMaterial;
  private poolWaterMat: PBRMaterial;
  private poolBedMat: PBRMaterial;

  private activeStorey: number | 'all' = 'all';
  private dollhouseActive = false;
  private explodedActive = false;

  constructor(scene: Scene, shadowGen: ShadowGenerator, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.matMgr = matMgr;

    this.glassMat = new PBRMaterial('archStudioGlass', scene);
    this.glassMat.albedoColor = new Color3(0.68, 0.82, 0.88);
    this.glassMat.metallic = 0.14;
    this.glassMat.roughness = 0.04;
    this.glassMat.alpha = 0.24;
    this.glassMat.backFaceCulling = false;

    this.mullionMat = new PBRMaterial('archStudioMullion', scene);
    this.mullionMat.albedoColor = new Color3(0.09, 0.1, 0.11);
    this.mullionMat.metallic = 0.82;
    this.mullionMat.roughness = 0.26;

    this.poolWaterMat = new PBRMaterial('archStudioPoolWater', scene);
    this.poolWaterMat.albedoColor = new Color3(0.06, 0.56, 0.72);
    this.poolWaterMat.metallic = 0.14;
    this.poolWaterMat.roughness = 0.04;
    this.poolWaterMat.alpha = 0.84;

    this.poolBedMat = new PBRMaterial('archStudioPoolBed', scene);
    this.poolBedMat.albedoColor = new Color3(0.05, 0.22, 0.3);
    this.poolBedMat.metallic = 0.02;
    this.poolBedMat.roughness = 0.5;
  }

  public setShadowGenerator(sg: ShadowGenerator): void {
    this.shadowGen = sg;
  }

  public clear(): void {
    if (this.currentRoot) {
      for (const m of this.currentRoot.getChildMeshes()) m.dispose();
      this.currentRoot.dispose();
      this.currentRoot = null;
    }
    this.storeyNodes.clear();
    this.storeyRoofMeshes.clear();
    this.bakeableMeshes = [];
    this.roofMeshes = [];
    this.interactiveDoors = [];
  }

  public static prepareMeshForBaking(mesh: Mesh, uvScaleX = 1, uvScaleY = 1): void {
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
    if (!uvs) return;

    const uv2 = new Float32Array(uvs);
    mesh.setVerticesData(VertexBuffer.UV2Kind, uv2, false);

    const scaledUv1 = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      scaledUv1[i] = uvs[i] * uvScaleX;
      scaledUv1[i + 1] = uvs[i + 1] * uvScaleY;
    }
    mesh.setVerticesData(VertexBuffer.UVKind, scaledUv1, true);
  }

  public generate(design: BlueprintDesign): GeneratedArchResult {
    this.clear();
    this.activeDesign = design;
    this.activeStorey = 'all';
    this.explodedActive = false;

    const root = new TransformNode(`ArchvizProperty_${design.id}`, this.scene);
    this.currentRoot = root;

    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      const sn = new TransformNode(`Storey_${s}`, this.scene);
      sn.position.y = s * design.storeyHeightM;
      sn.parent = root;
      this.storeyNodes.set(s, sn);
      this.storeyRoofMeshes.set(s, []);
    }

    // Compute exact per-storey exterior wall bounds so slabs, roofs, walls, balconies & patios are 100% watertight!
    const storeyBounds = new Map<
      number,
      { minX: number; maxX: number; minZ: number; maxZ: number; wallH: number; extThick: number }
    >();
    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity,
        maxH = 0,
        extThick = 0.28;
      for (const w of design.walls) {
        if ((w.storey ?? 0) !== s || !w.isExterior) continue;
        minX = Math.min(minX, w.x1, w.x2);
        maxX = Math.max(maxX, w.x1, w.x2);
        minZ = Math.min(minZ, w.z1, w.z2);
        maxZ = Math.max(maxZ, w.z1, w.z2);
        maxH = Math.max(maxH, w.heightM);
        extThick = Math.max(extThick, w.thicknessM);
      }
      if (!Number.isFinite(minX)) {
        minX = -design.widthM * 0.5;
        maxX = design.widthM * 0.5;
        minZ = -design.depthM * 0.5;
        maxZ = design.depthM * 0.5;
        maxH = design.storeyHeightM - 0.2;
      }
      const isTop = s === Math.max(1, design.storeyCount) - 1;
      const wallH = isTop ? Math.max(3.35, maxH) : design.storeyHeightM - 0.22;
      storeyBounds.set(s, { minX, maxX, minZ, maxZ, wallH, extThick });
    }

    const b0 = storeyBounds.get(0)!;
    const fpW = b0.maxX - b0.minX + b0.extThick;
    const fpD = b0.maxZ - b0.minZ + b0.extThick;
    const fpCx = (b0.minX + b0.maxX) * 0.5;
    const fpCz = (b0.minZ + b0.maxZ) * 0.5;
    const plinthNorthZ = fpCz + fpD * 0.5;

    // 1. STRICTLY STRATIFIED EXTERIOR LAYERS (ZERO GAPS & ZERO Z-FIGHTING!)
    // Real Poly Haven (HDRI Haven) 2K Grass PBR Material (Diffuse + Normal + Roughness)
    const siteW = design.widthM + 42;
    const siteD = design.depthM + 44;
    const siteBase = MeshBuilder.CreateBox('Site_AAA_Estate_Lawn', { width: siteW, height: 0.3, depth: siteD }, this.scene);
    siteBase.position.set(0, -0.35, 1.5); // Top strictly at Y = -0.20m
    siteBase.material = this.matMgr.getMaterial('exterior_lawn');
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Estate Lawn (Poly Haven Grass PBR)', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(siteBase, siteW / 3.2, siteD / 3.2);

    const stoneApron = MeshBuilder.CreateBox(
      'Exterior_Stone_Perimeter_Apron',
      { width: fpW + 3.6, height: 0.095, depth: fpD + (design.hasPool ? 11.2 : 3.6) },
      this.scene
    );
    stoneApron.position.set(fpCx, -0.15, fpCz + (design.hasPool ? 3.8 : 0)); // Bottom -0.1975m, Top -0.1025m
    stoneApron.material = this.matMgr.getMaterial('exterior_stone_paver');
    stoneApron.parent = root;
    stoneApron.receiveShadows = true;
    stoneApron.metadata = { archType: 'exterior', label: 'Exterior Stone Walkway', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(stoneApron, (fpW + 3.6) / 2.2, (fpD + 8) / 2.2);

    const foundationSlab = MeshBuilder.CreateBox(
      'Foundation_Concrete_Slab',
      { width: fpW + 0.02, height: 0.102, depth: fpD + 0.02 },
      this.scene
    );
    foundationSlab.position.set(fpCx, -0.051, fpCz); // Bottom -0.102m (flush with stone!), Top 0.000m (flush with walls!)
    foundationSlab.material = this.matMgr.getMaterial('arch_concrete');
    foundationSlab.parent = root;
    foundationSlab.receiveShadows = true;
    foundationSlab.metadata = { archType: 'exterior', label: 'Foundation Concrete Plinth', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(foundationSlab, fpW / 2.6, fpD / 2.6);
    this.shadowGen.addShadowCaster(foundationSlab, false);

    // 1B. MONOLITHIC INTER-STOREY CONCRETE SLABS & WATERTIGHT ROOF + ARCHITECTURAL PARAPET!
    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      const sb = storeyBounds.get(s)!;
      const parent = this.storeyNodes.get(s) || root;
      const sW = sb.maxX - sb.minX + sb.extThick;
      const sD = sb.maxZ - sb.minZ + sb.extThick;
      const sCx = (sb.minX + sb.maxX) * 0.5;
      const sCz = (sb.minZ + sb.maxZ) * 0.5;

      // Inter-storey structural floor plate bridging storey s-1 wall top (-0.22m) up to storey s floor base (0.00m)!
      if (s >= 1) {
        const interSlab = MeshBuilder.CreateBox(
          `Storey_${s}_Structural_Slab`,
          { width: sW + 0.02, height: 0.224, depth: sD + 0.02 },
          this.scene
        );
        interSlab.position.set(sCx, -0.11, sCz); // Bottom -0.222m (seals L(s-1) wall top!), Top +0.002m
        interSlab.material = this.matMgr.getMaterial('arch_concrete');
        interSlab.parent = parent;
        interSlab.receiveShadows = true;
        interSlab.metadata = { archType: 'floor', storey: s, label: `L${s} Structural Floor Slab`, bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(interSlab, sW / 3.0, sD / 3.0);
        this.shadowGen.addShadowCaster(interSlab, false);
        this.bakeableMeshes.push(interSlab);
      }

      // Top Storey Watertight Full-Footprint Roof Slab + Modern Architectural Parapet Coping!
      if (s === Math.max(1, design.storeyCount) - 1) {
        const roofThick = 0.22;
        const roofSlab = MeshBuilder.CreateBox(
          `Roof_Slab_L${s}`,
          { width: sW + 0.04, height: roofThick, depth: sD + 0.04 },
          this.scene
        );
        roofSlab.position.set(sCx, sb.wallH + roofThick * 0.5, sCz);
        roofSlab.material = this.matMgr.getMaterial('arch_concrete');
        roofSlab.parent = parent;
        roofSlab.receiveShadows = true;
        roofSlab.metadata = { archType: 'ceiling', storey: s, label: `L${s} Architectural Roof Slab`, bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(roofSlab, sW / 3.2, sD / 3.2);
        this.shadowGen.addShadowCaster(roofSlab, false);
        this.bakeableMeshes.push(roofSlab);
        this.roofMeshes.push(roofSlab);
        this.storeyRoofMeshes.get(s)?.push(roofSlab);

        // Sleek 4-sided Parapet Wall Rim around Roof Perimeter (watertight, zero overlap!)
        const pH = 0.34;
        const pT = 0.24;
        const pY = sb.wallH + roofThick + pH * 0.5;
        const pMat = this.matMgr.getMaterial('stucco_plaster');
        const makeParapet = (name: string, w: number, d: number, x: number, z: number) => {
          const pm = MeshBuilder.CreateBox(name, { width: w, height: pH, depth: d }, this.scene);
          pm.position.set(x, pY, z);
          pm.material = pMat;
          pm.parent = parent;
          pm.receiveShadows = true;
          pm.metadata = { archType: 'ceiling', storey: s, label: `L${s} Roof Parapet`, bakeable: true };
          BlueprintGenerator.prepareMeshForBaking(pm, Math.max(1, w / 3), 0.5);
          this.shadowGen.addShadowCaster(pm, false);
          this.roofMeshes.push(pm);
          this.storeyRoofMeshes.get(s)?.push(pm);
        };
        makeParapet(`Parapet_N_L${s}`, sW + 0.04, pT, sCx, sCz + sD * 0.5 + 0.02 - pT * 0.5);
        makeParapet(`Parapet_S_L${s}`, sW + 0.04, pT, sCx, sCz - sD * 0.5 - 0.02 + pT * 0.5);
        const pSideD = Math.max(0.2, sD + 0.04 - pT * 2 - 0.002);
        makeParapet(`Parapet_W_L${s}`, pT, pSideD, sCx - sW * 0.5 - 0.02 + pT * 0.5, sCz);
        makeParapet(`Parapet_E_L${s}`, pT, pSideD, sCx + sW * 0.5 + 0.02 - pT * 0.5, sCz);
      }
    }

    // 2. WATERTIGHT EDGE-TO-EDGE ROOM FLOORS & INTERIOR CEILING SOFFITS (ZERO OPEN-PLAN TRENCHES!)
    for (const room of design.rooms) {
      const s = room.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      const sb = storeyBounds.get(s)!;
      const innerMinX = sb.minX + sb.extThick * 0.5 + 0.001;
      const innerMaxX = sb.maxX - sb.extThick * 0.5 - 0.001;
      const innerMinZ = sb.minZ + sb.extThick * 0.5 + 0.001;
      const innerMaxZ = sb.maxZ - sb.extThick * 0.5 - 0.001;

      // Clamp room tile strictly to exterior wall inner face while keeping open-plan room edges 100% flush!
      const rx1 = Math.max(innerMinX, room.x - room.w * 0.5);
      const rx2 = Math.min(innerMaxX, room.x + room.w * 0.5);
      const rz1 = Math.max(innerMinZ, room.z - room.d * 0.5);
      const rz2 = Math.min(innerMaxZ, room.z + room.d * 0.5);
      const floorW = Math.max(0.4, rx2 - rx1 - 0.002);
      const floorD = Math.max(0.4, rz2 - rz1 - 0.002);
      const floorCx = (rx1 + rx2) * 0.5;
      const floorCz = (rz1 + rz2) * 0.5;

      const floor = MeshBuilder.CreateBox(`Floor_${room.id}`, { width: floorW, height: 0.078, depth: floorD }, this.scene);
      floor.position.set(floorCx, 0.041, floorCz); // Bottom +0.002m (above concrete slab!), Top +0.080m
      floor.material = this.matMgr.getMaterial(room.floorMaterial);
      floor.parent = parent;
      floor.receiveShadows = true;
      floor.metadata = { archType: 'floor', storey: s, roomId: room.id, label: `${room.name} Floor`, bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(floor, floorW / 2.6, floorD / 2.6);
      this.bakeableMeshes.push(floor);

      const ceilH = 0.08;
      const ceilY = sb.wallH - ceilH * 0.5 - 0.002;
      const ceilMatId = room.hasTimberSoffit ? 'timber_slats' : 'stucco_plaster';
      const ceiling = MeshBuilder.CreateBox(`Ceiling_${room.id}`, { width: floorW, height: ceilH, depth: floorD }, this.scene);
      ceiling.position.set(floorCx, ceilY, floorCz);
      ceiling.material = this.matMgr.getMaterial(ceilMatId);
      ceiling.parent = parent;
      ceiling.receiveShadows = true;
      ceiling.metadata = { archType: 'ceiling', storey: s, roomId: room.id, label: `${room.name} Ceiling`, bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(ceiling, floorW / 2.6, floorD / 2.6);
      this.shadowGen.addShadowCaster(ceiling, false);
      this.bakeableMeshes.push(ceiling);
      this.roofMeshes.push(ceiling);
      this.storeyRoofMeshes.get(s)?.push(ceiling);
    }

    // 3. WATERTIGHT BUTT-JOINTED WALLS, CORNERS & FLUSH OPENINGS
    for (const wall of design.walls) {
      const s = wall.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      const sb = storeyBounds.get(s)!;
      this.buildTrimmedWallWithOpenings(wall, parent, s, sb);
    }

    // 4. BUILT-IN JOINERY (CLEAN CLEARANCE FROM WALLS & FLOORS!)
    const s0 = this.storeyNodes.get(0) || root;
    if (design.category === 'residential') {
      const island = MeshBuilder.CreateBox('Kitchen_Calacatta_Island', { width: 3.4, height: 0.92, depth: 1.1 }, this.scene);
      island.position.set(6.0, 0.085 + 0.46, 1.8);
      island.material = this.matMgr.getMaterial('travertine_marble');
      island.parent = s0;
      island.receiveShadows = true;
      island.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Calacatta Island', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(island, 1.5, 1.0);
      this.shadowGen.addShadowCaster(island, false);
      this.bakeableMeshes.push(island);

      // Placed cleanly 45cm north of the interior spine wall so ZERO wall clipping!
      const spineZ = design.id === 'steyn-4bed-double-storey' ? -1.5 : -1.0;
      const cabinets = MeshBuilder.CreateBox('Kitchen_Oak_Cabinetry', { width: 4.2, height: 2.55, depth: 0.58 }, this.scene);
      cabinets.position.set(6.2, 0.085 + 1.275, spineZ + 0.48);
      cabinets.material = this.matMgr.getMaterial('timber_slats');
      cabinets.parent = s0;
      cabinets.receiveShadows = true;
      cabinets.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Cabinetry', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(cabinets, 2.0, 1.2);
      this.shadowGen.addShadowCaster(cabinets, false);
      this.bakeableMeshes.push(cabinets);

      if (design.storeyCount >= 2) {
        const oakMat = this.matMgr.getMaterial('oak_floor');
        for (let step = 0; step < 12; step++) {
          const tread = MeshBuilder.CreateBox(`Floating_Stair_${step}`, { width: 1.3, height: 0.07, depth: 0.28 }, this.scene);
          tread.position.set(1.8, 0.28 + step * 0.28, -0.7 + step * 0.33);
          tread.material = oakMat;
          tread.parent = s0;
          tread.receiveShadows = true;
          this.shadowGen.addShadowCaster(tread, false);
        }
        const s1 = this.storeyNodes.get(1);
        if (s1) {
          const b1 = storeyBounds.get(1)!;
          const balcStartZ = b1.maxZ + b1.extThick * 0.5 + 0.002;
          const balcDepth = 2.1;
          const balcW = b1.maxX - b1.minX + b1.extThick;
          const balc = MeshBuilder.CreateBox('L1_Cantilever_Balcony', { width: balcW, height: 0.16, depth: balcDepth }, this.scene);
          balc.position.set((b1.minX + b1.maxX) * 0.5, -0.08, balcStartZ + balcDepth * 0.5);
          balc.material = this.matMgr.getMaterial('exterior_deck_wood');
          balc.parent = s1;
          balc.receiveShadows = true;
          this.shadowGen.addShadowCaster(balc, false);

          const rail = MeshBuilder.CreateBox('L1_Balcony_Glass_Rail', { width: balcW - 0.12, height: 1.04, depth: 0.04 }, this.scene);
          rail.position.set((b1.minX + b1.maxX) * 0.5, 0.52, balcStartZ + balcDepth - 0.06);
          rail.material = this.glassMat;
          rail.parent = s1;
        }
      }
    } else {
      const desk = MeshBuilder.CreateBox('Reception_Marble_Desk', { width: 4.4, height: 1.06, depth: 1.1 }, this.scene);
      desk.position.set(0.2, 0.085 + 0.53, -2.6);
      desk.material = this.matMgr.getMaterial('travertine_marble');
      desk.parent = s0;
      desk.receiveShadows = true;
      desk.metadata = { archType: 'joinery', storey: 0, label: 'Atrium Reception Desk', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(desk, 2.0, 1.0);
      this.shadowGen.addShadowCaster(desk, false);
      this.bakeableMeshes.push(desk);
    }

    // 5. TIGHT SEAMLESS PATIO DECK (starts flush at plinthNorthZ + 0.002m!) & RECESSED POOL
    if (design.hasPool) {
      const deckDepth = 3.8;
      const deckCz = plinthNorthZ + 0.002 + deckDepth * 0.5;
      const patioDeck = MeshBuilder.CreateBox('Covered_Patio_Deck', { width: fpW + 0.02, height: 0.13, depth: deckDepth }, this.scene);
      patioDeck.position.set(fpCx, -0.036, deckCz); // Bottom -0.101m, Top +0.029m (zero gap, zero overlap!)
      patioDeck.material = this.matMgr.getMaterial('exterior_deck_wood');
      patioDeck.parent = root;
      patioDeck.receiveShadows = true;
      patioDeck.metadata = { archType: 'floor', storey: 0, label: 'Patio Teak Timber Deck', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(patioDeck, 6.5, 2.0);
      this.bakeableMeshes.push(patioDeck);

      const poolCx = -2.2;
      const poolCz = deckCz + deckDepth * 0.5 + 2.1;
      const innerW = 10.4;
      const innerD = 3.0;
      const rimT = 0.44;
      const copingMat = this.matMgr.getMaterial('exterior_stone_paver');

      const makeRim = (name: string, w: number, d: number, x: number, z: number) => {
        const m = MeshBuilder.CreateBox(name, { width: w, height: 0.16, depth: d }, this.scene);
        m.position.set(x, -0.02, z); // Bottom -0.10m, Top +0.06m
        m.material = copingMat;
        m.parent = root;
        m.receiveShadows = true;
        BlueprintGenerator.prepareMeshForBaking(m, Math.max(1, w / 2), Math.max(1, d / 2));
      };
      makeRim('Pool_Rim_North', innerW + rimT * 2, rimT, poolCx, poolCz + innerD * 0.5 + rimT * 0.5);
      makeRim('Pool_Rim_South', innerW + rimT * 2, rimT, poolCx, poolCz - innerD * 0.5 - rimT * 0.5);
      makeRim('Pool_Rim_West', rimT, innerD, poolCx - innerW * 0.5 - rimT * 0.5, poolCz);
      makeRim('Pool_Rim_East', rimT, innerD, poolCx + innerW * 0.5 + rimT * 0.5, poolCz);

      const poolBed = MeshBuilder.CreateBox('Infinity_Pool_Bed', { width: innerW - 0.02, height: 0.04, depth: innerD - 0.02 }, this.scene);
      poolBed.position.set(poolCx, -0.08, poolCz);
      poolBed.material = this.poolBedMat;
      poolBed.parent = root;

      const poolWater = MeshBuilder.CreateBox('Infinity_Pool_Water', { width: innerW - 0.04, height: 0.03, depth: innerD - 0.04 }, this.scene);
      poolWater.position.set(poolCx, 0.02, poolCz);
      poolWater.material = this.poolWaterMat;
      poolWater.parent = root;
    }

    return {
      root,
      storeyNodes: this.storeyNodes,
      storeyRoofMeshes: this.storeyRoofMeshes,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      doors: this.interactiveDoors,
      blueprint: design,
    };
  }

  private buildTrimmedWallWithOpenings(
    wall: WallSegmentSpec,
    parent: TransformNode,
    storey: number,
    sb: { minX: number; maxX: number; minZ: number; maxZ: number; wallH: number; extThick: number }
  ): void {
    let x1 = wall.x1;
    let z1 = wall.z1;
    let x2 = wall.x2;
    let z2 = wall.z2;

    const rawDx = x2 - x1;
    const rawDz = z2 - z1;
    const rawLen = Math.hypot(rawDx, rawDz);
    if (rawLen < 0.2) return;

    const ux = rawDx / rawLen;
    const uz = rawDz / rawLen;
    const isMostlyVertical = Math.abs(rawDz) > Math.abs(rawDx);
    const extHalf = sb.extThick * 0.5;

    // Precision watertight corner & T-junction butt-joints (1mm separation = ZERO gaps AND ZERO Z-fighting!)
    if (wall.isExterior && !isMostlyVertical) {
      x1 -= ux * extHalf;
      z1 -= uz * extHalf;
      x2 += ux * extHalf;
      z2 += uz * extHalf;
    } else if (wall.isExterior && isMostlyVertical) {
      const t = extHalf + 0.001;
      if (rawLen > t * 2 + 0.2) {
        x1 += ux * t;
        z1 += uz * t;
        x2 -= ux * t;
        z2 -= uz * t;
      }
    } else {
      const endTrim = (px: number, pz: number) => {
        const hitsExt =
          Math.abs(px - sb.minX) < 0.35 ||
          Math.abs(px - sb.maxX) < 0.35 ||
          Math.abs(pz - sb.minZ) < 0.35 ||
          Math.abs(pz - sb.maxZ) < 0.35;
        return hitsExt ? extHalf + 0.001 : 0.111;
      };
      const t1 = endTrim(x1, z1);
      const t2 = endTrim(x2, z2);
      if (rawLen > t1 + t2 + 0.2) {
        x1 += ux * t1;
        z1 += uz * t1;
        x2 -= ux * t2;
        z2 -= uz * t2;
      }
    }

    const dx = x2 - x1;
    const dz = z2 - z1;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.1) return;

    // Uniform full-height walls seal hermetically against concrete floor slabs & roof soffit!
    const safeWallH = wall.isExterior ? sb.wallH : Math.min(wall.heightM, sb.wallH - 0.002);

    const angle = -Math.atan2(dz, dx);
    const holder = new TransformNode(`WallGroup_${wall.id}`, this.scene);
    holder.position.set(x1, 0.001, z1);
    holder.rotation.y = angle;
    holder.parent = parent;

    const mat = this.matMgr.getMaterial(wall.material);
    const openings = (wall.openings || []).slice().sort((a, b) => a.tStart - b.tStart);

    const spawnSolidSegment = (startM: number, endM: number, yBot: number, yTop: number, suffix: string) => {
      const segW = endM - startM;
      const segH = yTop - yBot;
      if (segW < 0.04 || segH < 0.04) return;
      const box = MeshBuilder.CreateBox(
        `Wall_${wall.id}_${suffix}`,
        { width: segW, height: segH, depth: wall.thicknessM },
        this.scene
      );
      box.position.set(startM + segW * 0.5, yBot + segH * 0.5, 0);
      box.material = mat;
      box.parent = holder;
      box.receiveShadows = true;
      box.metadata = {
        archType: 'wall',
        storey,
        wallId: wall.id,
        label: `L${storey} ${wall.isExterior ? 'Exterior' : 'Interior'} Wall (${wall.id})`,
        bakeable: true,
      };
      BlueprintGenerator.prepareMeshForBaking(box, Math.max(0.5, segW / 2.4), Math.max(0.5, segH / 2.4));
      this.shadowGen.addShadowCaster(box, false);
      this.bakeableMeshes.push(box);
    };

    let cursor = 0;
    openings.forEach((op, idx) => {
      const opStart = Math.max(cursor, op.tStart * totalLen);
      const opEnd = Math.min(totalLen, op.tEnd * totalLen);
      const opTop = Math.min(op.topM, safeWallH - 0.14);

      spawnSolidSegment(cursor, opStart, 0, safeWallH, `pre_${idx}`);
      if (op.sillM > 0.04) spawnSolidSegment(opStart, opEnd, 0, op.sillM, `sill_${idx}`);
      if (opTop < safeWallH - 0.04) spawnSolidSegment(opStart, opEnd, opTop, safeWallH, `head_${idx}`);

      // Flush glazing, mullions, AND Interactive Hinged/Sliding Doors (1mm inset = ZERO light slits & ZERO Z-fighting!)
      const opW = opEnd - opStart;
      const opH = opTop - op.sillM;
      const inset = 0.001;
      const mDepth = wall.thicknessM * 0.72;

      if (opW > 0.3 && opH > 0.3 && op.kind === 'door') {
        // Architectural Door Frame (charcoal aluminum jambs + header)
        const jambL = MeshBuilder.CreateBox(`DoorJambL_${wall.id}_${idx}`, { width: 0.045, height: opH - inset, depth: wall.thicknessM * 0.92 }, this.scene);
        jambL.position.set(opStart + 0.025, op.sillM + (opH - inset) * 0.5, 0);
        jambL.material = this.mullionMat;
        jambL.parent = holder;

        const jambR = MeshBuilder.CreateBox(`DoorJambR_${wall.id}_${idx}`, { width: 0.045, height: opH - inset, depth: wall.thicknessM * 0.92 }, this.scene);
        jambR.position.set(opEnd - 0.025, op.sillM + (opH - inset) * 0.5, 0);
        jambR.material = this.mullionMat;
        jambR.parent = holder;

        const header = MeshBuilder.CreateBox(`DoorHead_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.05, depth: wall.thicknessM * 0.92 }, this.scene);
        header.position.set(opStart + opW * 0.5, opTop - 0.032, 0);
        header.material = this.mullionMat;
        header.parent = holder;

        // Interactive Hinged Architectural Oak Door Leaf + Brushed Bronze Lever Handles
        const leafW = Math.max(0.45, opW - 0.1);
        const leafH = Math.max(1.8, opH - 0.07);
        const hingePivot = new TransformNode(`DoorHinge_${wall.id}_${idx}`, this.scene);
        hingePivot.position.set(opStart + 0.05, op.sillM + 0.015, 0);
        hingePivot.parent = holder;

        const doorId = `door_${wall.id}_${idx}`;
        const doorLabel = `L${storey} ${wall.isExterior ? 'Entrance' : 'Interior'} Door`;
        const leaf = MeshBuilder.CreateBox(`DoorLeaf_${wall.id}_${idx}`, { width: leafW, height: leafH, depth: 0.046 }, this.scene);
        leaf.position.set(leafW * 0.5, leafH * 0.5, 0);
        leaf.material = this.matMgr.getMaterial('oak_floor');
        leaf.parent = hingePivot;
        leaf.receiveShadows = true;
        leaf.metadata = { archType: 'door', doorId, storey, label: doorLabel };
        BlueprintGenerator.prepareMeshForBaking(leaf, 0.8, 1.8);
        this.shadowGen.addShadowCaster(leaf, false);

        const bronzeMat = this.matMgr.getMaterial('brushed_bronze');
        for (const side of [-1, 1]) {
          const handle = MeshBuilder.CreateBox(
            `DoorHandle_${wall.id}_${idx}_${side}`,
            { width: 0.14, height: 0.025, depth: 0.038 },
            this.scene
          );
          handle.position.set(leafW - 0.12, 1.02, side * 0.042);
          handle.material = bronzeMat;
          handle.parent = hingePivot;
          handle.metadata = { archType: 'door', doorId, storey, label: doorLabel };
        }

        this.interactiveDoors.push({
          id: doorId,
          label: doorLabel,
          kind: 'hinged',
          pivot: hingePivot,
          closedValue: 0,
          openValue: Math.PI * 0.48,
          currentValue: 0,
          targetValue: 0,
          isOpen: false,
        });
      } else if (opW > 0.3 && opH > 0.3 && (op.kind === 'window' || op.kind === 'glass_slider')) {
        const frameTop = MeshBuilder.CreateBox(`MullionTop_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.055, depth: mDepth }, this.scene);
        frameTop.position.set(opStart + opW * 0.5, opTop - 0.036, 0);
        frameTop.material = this.mullionMat;
        frameTop.parent = holder;

        const frameBot = MeshBuilder.CreateBox(`MullionBot_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.05, depth: mDepth }, this.scene);
        frameBot.position.set(opStart + opW * 0.5, op.sillM + 0.034, 0);
        frameBot.material = this.mullionMat;
        frameBot.parent = holder;

        if (op.kind === 'glass_slider') {
          // Outer left & right vertical slider frame jambs flush against masonry (zero edge gaps!)
          const jambL = MeshBuilder.CreateBox(`SliderJambL_${wall.id}_${idx}`, { width: 0.055, height: opH - inset * 2, depth: mDepth }, this.scene);
          jambL.position.set(opStart + 0.028, op.sillM + opH * 0.5, 0);
          jambL.material = this.mullionMat;
          jambL.parent = holder;

          const jambR = MeshBuilder.CreateBox(`SliderJambR_${wall.id}_${idx}`, { width: 0.055, height: opH - inset * 2, depth: mDepth }, this.scene);
          jambR.position.set(opEnd - 0.028, op.sillM + opH * 0.5, 0);
          jambR.material = this.mullionMat;
          jambR.parent = holder;

          // Two-panel architectural sliding glass terrace door: 1 fixed panel + 1 interactive sliding door panel!
          const halfW = (opW - 0.1) * 0.5;
          const paneH = Math.max(0.4, opH - 0.11);

          const fixedGlass = MeshBuilder.CreateBox(
            `GlazingFixed_${wall.id}_${idx}`,
            { width: halfW, height: paneH, depth: 0.022 },
            this.scene
          );
          fixedGlass.position.set(opStart + 0.06 + halfW * 0.5, op.sillM + opH * 0.5, -0.025);
          fixedGlass.material = this.glassMat;
          fixedGlass.parent = holder;
          fixedGlass.isPickable = false;

          const sliderId = `slider_${wall.id}_${idx}`;
          const sliderLabel = `L${storey} Glass Sliding Door`;
          const closedX = opStart + 0.06 + halfW * 1.5;
          const openX = opStart + 0.06 + halfW * 0.56;

          const sliderPivot = new TransformNode(`SliderPivot_${wall.id}_${idx}`, this.scene);
          sliderPivot.position.set(closedX, op.sillM + opH * 0.5, 0.025);
          sliderPivot.parent = holder;

          const slideGlass = MeshBuilder.CreateBox(
            `GlazingSlide_${wall.id}_${idx}`,
            { width: halfW, height: paneH, depth: 0.022 },
            this.scene
          );
          slideGlass.material = this.glassMat;
          slideGlass.parent = sliderPivot;
          slideGlass.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const slideStileL = MeshBuilder.CreateBox(`SlideStileL_${wall.id}_${idx}`, { width: 0.045, height: paneH, depth: 0.048 }, this.scene);
          slideStileL.position.set(-halfW * 0.5 + 0.022, 0, 0);
          slideStileL.material = this.mullionMat;
          slideStileL.parent = sliderPivot;
          slideStileL.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const slideStileR = MeshBuilder.CreateBox(`SlideStileR_${wall.id}_${idx}`, { width: 0.045, height: paneH, depth: 0.048 }, this.scene);
          slideStileR.position.set(halfW * 0.5 - 0.022, 0, 0);
          slideStileR.material = this.mullionMat;
          slideStileR.parent = sliderPivot;
          slideStileR.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const pullHandle = MeshBuilder.CreateBox(`SlidePull_${wall.id}_${idx}`, { width: 0.026, height: 0.42, depth: 0.075 }, this.scene);
          pullHandle.position.set(-halfW * 0.5 + 0.07, -paneH * 0.12, 0);
          pullHandle.material = this.matMgr.getMaterial('brushed_bronze');
          pullHandle.parent = sliderPivot;
          pullHandle.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          this.interactiveDoors.push({
            id: sliderId,
            label: sliderLabel,
            kind: 'slider',
            pivot: sliderPivot,
            closedValue: closedX,
            openValue: openX,
            currentValue: closedX,
            targetValue: closedX,
            isOpen: false,
          });
        } else {
          const glass = MeshBuilder.CreateBox(
            `Glazing_${wall.id}_${idx}`,
            { width: Math.max(0.1, opW - 0.14), height: Math.max(0.1, opH - 0.14), depth: 0.025 },
            this.scene
          );
          glass.position.set(opStart + opW * 0.5, op.sillM + opH * 0.5, 0);
          glass.material = this.glassMat;
          glass.parent = holder;
          glass.isPickable = false;

          const panelCount = Math.max(1, Math.round(opW / 2.2));
          for (let p = 0; p <= panelCount; p++) {
            const frac = p / panelCount;
            const mx = opStart + inset + 0.025 + frac * Math.max(0.05, opW - inset * 2 - 0.05);
            const post = MeshBuilder.CreateBox(`MullionPost_${wall.id}_${idx}_${p}`, { width: 0.045, height: opH - 0.13, depth: mDepth }, this.scene);
            post.position.set(mx, op.sillM + opH * 0.5, 0);
            post.material = this.mullionMat;
            post.parent = holder;
          }
        }
      }
      cursor = opEnd;
    });

    spawnSolidSegment(cursor, totalLen, 0, safeWallH, 'tail');
  }

  /**
   * Replaces the current architectural building shell with a full .GLB building exported from Blender
   * (via the Archviz Studio Pro Blender Add-on Live Bridge or direct .GLB file upload),
   * keeping ALL Blender Principled BSDF PBR materials, textures, shadows, and lawn ground!
   */
  public async loadExternalBuildingGlb(url: string, displayName: string): Promise<GeneratedArchResult> {
    this.clear();

    const root = new TransformNode(`BlenderBuilding_${Date.now()}`, this.scene);
    this.currentRoot = root;
    const s0 = new TransformNode('Storey_0', this.scene);
    s0.parent = root;
    this.storeyNodes.set(0, s0);
    this.storeyRoofMeshes.set(0, []);

    const imported = await SceneLoader.ImportMeshAsync('', '', url, this.scene, undefined, '.glb');
    const modelGroup = new TransformNode('BlenderBuildingMeshGroup', this.scene);
    modelGroup.parent = s0;

    for (const m of imported.meshes) {
      if (!m.parent) m.parent = modelGroup;
      m.receiveShadows = true;
      m.isPickable = true;
      if (m.material instanceof PBRMaterial) {
        sanitizeLeafMaterial(this.scene, m.material, false);
      }
      if (m instanceof Mesh && m.getTotalVertices() > 0) {
        m.metadata = {
          ...(m.metadata || {}),
          archType: 'wall',
          storey: 0,
          label: m.name || displayName,
          bakeable: true,
        };
        this.shadowGen.addShadowCaster(m, true);
        this.bakeableMeshes.push(m);
      }
    }

    // Center horizontally & rest bottom cleanly at Y = 0.00m
    modelGroup.computeWorldMatrix(true);
    const bounds = modelGroup.getHierarchyBoundingVectors(true);
    const size = bounds.max.subtract(bounds.min);
    const cx = (bounds.min.x + bounds.max.x) * 0.5;
    const cz = (bounds.min.z + bounds.max.z) * 0.5;
    modelGroup.position.set(-cx, -bounds.min.y, -cz);

    const wM = Math.max(8, Math.round(size.x * 10) / 10);
    const dM = Math.max(8, Math.round(size.z * 10) / 10);
    const hM = Math.max(3.4, Math.round(size.y * 10) / 10);

    // Surround imported Blender building with the Poly Haven 2K Grass PBR ground plane cleanly at Y = -0.02m
    const siteW = wM + 42;
    const siteD = dM + 42;
    const siteBase = MeshBuilder.CreateBox('Site_AAA_Estate_Lawn', { width: siteW, height: 0.3, depth: siteD }, this.scene);
    siteBase.position.set(0, -0.17, 0);
    siteBase.material = this.matMgr.getMaterial('exterior_lawn');
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Estate Lawn (Poly Haven Grass PBR)', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(siteBase, siteW / 3.2, siteD / 3.2);

    const syntheticDesign: BlueprintDesign = {
      id: `blender-${Date.now()}`,
      name: `${displayName} (Blender Live Sync)`,
      category: 'residential',
      subtitle: `Blender PBR Building • ${wM}m × ${dM}m × ${hM}m`,
      totalAreaSqm: Math.round(wM * dM),
      widthM: wM,
      depthM: dM,
      storeyCount: 1,
      storeyHeightM: Math.min(4.2, hM),
      hasPool: false,
      rooms: [
        {
          id: 'blender-main',
          name: displayName,
          storey: 0,
          x: 0,
          z: 0,
          w: wM,
          d: dM,
          floorMaterial: 'oak_floor',
          ceilingHeightM: hM,
        },
      ],
      walls: [],
      tourStops: [
        { name: 'Exterior Hero View', storey: 0, pos: [wM * 0.72, 2.1, dM * 0.78], look: [0, hM * 0.35, 0] },
        { name: 'Center Interior', storey: 0, pos: [0, 1.65, dM * 0.25], look: [0, 1.5, -dM * 0.2] },
        { name: 'Opposite Facade', storey: 0, pos: [-wM * 0.72, 2.1, -dM * 0.75], look: [0, hM * 0.35, 0] },
      ],
    };
    this.activeDesign = syntheticDesign;

    return {
      root,
      storeyNodes: this.storeyNodes,
      storeyRoofMeshes: this.storeyRoofMeshes,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      doors: this.interactiveDoors,
      blueprint: syntheticDesign,
    };
  }

  public updateInteractiveDoors(dt: number): void {
    const k = 1 - Math.exp(-7.5 * dt);
    for (const d of this.interactiveDoors) {
      if (Math.abs(d.targetValue - d.currentValue) < 0.0005) continue;
      d.currentValue += (d.targetValue - d.currentValue) * k;
      if (d.kind === 'hinged') {
        d.pivot.rotation.y = d.currentValue;
      } else {
        d.pivot.position.x = d.currentValue;
      }
    }
  }

  public getNearestDoor(worldPos: Vector3, maxDistM = 4.2): InteractiveDoorHandle | null {
    let best: InteractiveDoorHandle | null = null;
    let bestDist = maxDistM;
    for (const d of this.interactiveDoors) {
      const p = d.pivot.getAbsolutePosition();
      // Prefer doors on the same storey (vertical diff < 2.2m)
      if (Math.abs(p.y - worldPos.y) > 2.4) continue;
      const dist = Vector3.Distance(worldPos, p);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  public toggleDoor(door: InteractiveDoorHandle): boolean {
    door.isOpen = !door.isOpen;
    door.targetValue = door.isOpen ? door.openValue : door.closedValue;
    return door.isOpen;
  }

  public toggleDoorById(doorId: string): InteractiveDoorHandle | null {
    const d = this.interactiveDoors.find((x) => x.id === doorId);
    if (!d) return null;
    this.toggleDoor(d);
    return d;
  }

  public setActiveStorey(storey: number | 'all'): void {
    this.activeStorey = storey;
    this.applyStoreyVisibilityAndExplode();
  }

  public setDollhouseMode(active: boolean): void {
    this.dollhouseActive = active;
    this.applyStoreyVisibilityAndExplode();
  }

  public setExplodedView(exploded: boolean): void {
    this.explodedActive = exploded;
    this.applyStoreyVisibilityAndExplode();
  }

  private applyStoreyVisibilityAndExplode(): void {
    if (!this.activeDesign) return;
    const h = this.activeDesign.storeyHeightM;
    const explodeGap = this.explodedActive ? 2.6 : 0;

    for (const [s, node] of this.storeyNodes.entries()) {
      const visible = this.activeStorey === 'all' || s <= this.activeStorey;
      node.setEnabled(visible);
      node.position.y = s * (h + explodeGap);

      const roofs = this.storeyRoofMeshes.get(s) || [];
      const hideRoof =
        this.dollhouseActive ||
        this.explodedActive ||
        (this.activeStorey !== 'all' && s === this.activeStorey);
      for (const r of roofs) {
        r.isVisible = !hideRoof;
      }
    }
  }
}
