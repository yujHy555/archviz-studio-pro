import {
  Scene,
  TransformNode,
  MeshBuilder,
  Mesh,
  PBRMaterial,
  Color3,
  ShadowGenerator,
  VertexBuffer,
} from '@babylonjs/core';
import { BlueprintDesign, WallSegmentSpec } from './BlueprintSchema';
import { AssetMaterialManager } from '../library/AssetMaterialManager';
import { ExteriorFoliageSystem } from '../environment/ExteriorFoliageSystem';

export interface GeneratedArchResult {
  root: TransformNode;
  storeyNodes: Map<number, TransformNode>;
  storeyRoofMeshes: Map<number, Mesh[]>;
  bakeableMeshes: Mesh[];
  roofMeshes: Mesh[];
  blueprint: BlueprintDesign;
}

/**
 * Generates clean, ZERO-Z-FIGHTING, non-overlapping bake-ready 1:1 metric 3D architecture:
 * - Strict vertical elevation stratification (Lawn -0.20m < Stone -0.10m < Plinth 0.00m < Floor +0.085m)
 * - Automatic corner & T-junction wall trimming so zero wall boxes intersect or Z-fight during GI baking
 * - Non-overlapping room floors & ceilings cleanly separated from upper-storey slabs
 * - Multi-storey slice + Exploded Axonometric support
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
  private activeDesign: BlueprintDesign | null = null;

  private glassMat: PBRMaterial;
  private mullionMat: PBRMaterial;
  private poolWaterMat: PBRMaterial;
  private poolBedMat: PBRMaterial;
  private aaaLawnMat: PBRMaterial;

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

    this.aaaLawnMat = ExteriorFoliageSystem.createSeamlessAaaLawnMaterial(scene);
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

    // =========================================================================
    // 1. STRICTLY STRATIFIED EXTERIOR LAYERS (ZERO COPLANAR Z-FIGHTING!)
    //    Lawn top = -0.20m | Stone Apron top = -0.10m | Concrete Plinth top = 0.00m
    // =========================================================================
    const siteW = design.widthM + 42;
    const siteD = design.depthM + 44;
    const siteBase = MeshBuilder.CreateBox(
      'Site_AAA_Estate_Lawn',
      { width: siteW, height: 0.3, depth: siteD },
      this.scene
    );
    siteBase.position.set(0, -0.35, 1.5); // Top strictly at Y = -0.20m
    siteBase.material = this.aaaLawnMat;
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Triple-AAA Seamless Estate Lawn', bakeable: false };
    // Map seamless 1024px organic macro-lawn 1x across site with zero block repeats!
    BlueprintGenerator.prepareMeshForBaking(siteBase, 1.0, 1.0);

    const stoneApron = MeshBuilder.CreateBox(
      'Exterior_Stone_Perimeter_Apron',
      { width: design.widthM + 4.0, height: 0.1, depth: design.depthM + 4.4 },
      this.scene
    );
    stoneApron.position.set(0, -0.15, -0.5); // Bottom -0.20m, Top strictly at Y = -0.10m
    stoneApron.material = this.matMgr.getMaterial('exterior_stone_paver');
    stoneApron.parent = root;
    stoneApron.receiveShadows = true;
    stoneApron.metadata = { archType: 'exterior', label: 'Exterior Stone Walkway', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(stoneApron, (design.widthM + 4.0) / 2.2, (design.depthM + 4.4) / 2.2);

    const foundationSlab = MeshBuilder.CreateBox(
      'Foundation_Concrete_Slab',
      { width: design.widthM + 0.5, height: 0.1, depth: design.depthM + 0.5 },
      this.scene
    );
    foundationSlab.position.set(0, -0.05, -0.5); // Bottom -0.10m, Top strictly at Y = 0.00m
    foundationSlab.material = this.matMgr.getMaterial('arch_concrete');
    foundationSlab.parent = root;
    foundationSlab.receiveShadows = true;
    foundationSlab.metadata = { archType: 'exterior', label: 'Foundation Concrete Plinth', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(foundationSlab, design.widthM / 2.6, design.depthM / 2.6);
    this.shadowGen.addShadowCaster(foundationSlab, false);

    // =========================================================================
    // 2. NON-OVERLAPPING ROOM FLOORS & CEILINGS PER STOREY
    // =========================================================================
    for (const room of design.rooms) {
      const s = room.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;

      // Inset floor by 4cm so adjacent room slabs NEVER touch/Z-fight or poke through exterior walls
      const floor = MeshBuilder.CreateBox(
        `Floor_${room.id}`,
        { width: Math.max(0.5, room.w - 0.04), height: 0.08, depth: Math.max(0.5, room.d - 0.04) },
        this.scene
      );
      floor.position.set(room.x, 0.045, room.z); // Bottom +0.005m, Top +0.085m
      floor.material = this.matMgr.getMaterial(room.floorMaterial);
      floor.parent = parent;
      floor.receiveShadows = true;
      floor.metadata = {
        archType: 'floor',
        storey: s,
        roomId: room.id,
        label: `${room.name} Floor`,
        bakeable: true,
      };
      BlueprintGenerator.prepareMeshForBaking(floor, room.w / 2.6, room.d / 2.6);
      this.bakeableMeshes.push(floor);

      // Clean ceiling slab: sits strictly BELOW next storey's floor (zero upper/lower overlap!)
      const ceilH = 0.14;
      const maxCeilBottom = Math.min(room.ceilingHeightM, design.storeyHeightM - ceilH - 0.04);
      const ceilY = s < design.storeyCount - 1 ? maxCeilBottom : room.ceilingHeightM;
      const ceilMatId = room.hasTimberSoffit ? 'timber_slats' : 'stucco_plaster';

      const ceiling = MeshBuilder.CreateBox(
        `Ceiling_${room.id}`,
        { width: Math.max(0.5, room.w - 0.06), height: ceilH, depth: Math.max(0.5, room.d - 0.06) },
        this.scene
      );
      ceiling.position.set(room.x, ceilY + ceilH * 0.5, room.z);
      ceiling.material = this.matMgr.getMaterial(ceilMatId);
      ceiling.parent = parent;
      ceiling.receiveShadows = true;
      ceiling.metadata = {
        archType: 'ceiling',
        storey: s,
        roomId: room.id,
        label: `${room.name} Ceiling`,
        bakeable: true,
      };
      BlueprintGenerator.prepareMeshForBaking(ceiling, room.w / 2.6, room.d / 2.6);
      this.shadowGen.addShadowCaster(ceiling, false);
      this.bakeableMeshes.push(ceiling);
      this.roofMeshes.push(ceiling);
      this.storeyRoofMeshes.get(s)?.push(ceiling);
    }

    // =========================================================================
    // 3. TRIMMED, ZERO-INTERSECTION ARCHITECTURAL WALLS (BAKE-CLEAN CORNERS!)
    // =========================================================================
    for (const wall of design.walls) {
      const s = wall.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      this.buildTrimmedWallWithOpenings(wall, parent, s, design);
    }

    // =========================================================================
    // 4. BUILT-IN JOINERY, FLOATING STAIRS & BALCONIES (CLEAN CLEARANCES)
    // =========================================================================
    const s0 = this.storeyNodes.get(0) || root;
    if (design.category === 'residential') {
      const island = MeshBuilder.CreateBox('Kitchen_Calacatta_Island', { width: 3.6, height: 0.92, depth: 1.15 }, this.scene);
      island.position.set(6.0, 0.09 + 0.46, 1.4);
      island.material = this.matMgr.getMaterial('travertine_marble');
      island.parent = s0;
      island.receiveShadows = true;
      island.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Calacatta Island', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(island, 1.5, 1.0);
      this.shadowGen.addShadowCaster(island, false);
      this.bakeableMeshes.push(island);

      const cabinets = MeshBuilder.CreateBox('Kitchen_Oak_Cabinetry', { width: 4.6, height: 2.55, depth: 0.62 }, this.scene);
      cabinets.position.set(6.1, 0.09 + 1.275, -0.92);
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
          const tread = MeshBuilder.CreateBox(`Floating_Stair_${step}`, { width: 1.35, height: 0.07, depth: 0.3 }, this.scene);
          tread.position.set(1.8, 0.28 + step * 0.28, -0.8 + step * 0.33);
          tread.material = oakMat;
          tread.parent = s0;
          tread.receiveShadows = true;
          this.shadowGen.addShadowCaster(tread, false);
        }
        const s1 = this.storeyNodes.get(1);
        if (s1) {
          // Starts strictly north of L1 north wall (Z > 5.88m) -> ZERO overlap with L1 floors/walls!
          const balc = MeshBuilder.CreateBox('L1_Cantilever_Balcony', { width: 18.0, height: 0.16, depth: 2.0 }, this.scene);
          balc.position.set(0, -0.02, 6.9);
          balc.material = this.matMgr.getMaterial('exterior_deck_wood');
          balc.parent = s1;
          balc.receiveShadows = true;
          this.shadowGen.addShadowCaster(balc, false);

          const rail = MeshBuilder.CreateBox('L1_Balcony_Glass_Rail', { width: 17.9, height: 1.05, depth: 0.04 }, this.scene);
          rail.position.set(0, 0.6, 7.86);
          rail.material = this.glassMat;
          rail.parent = s1;
        }
      }
    } else {
      const desk = MeshBuilder.CreateBox('Reception_Marble_Desk', { width: 4.8, height: 1.08, depth: 1.15 }, this.scene);
      desk.position.set(0.2, 0.09 + 0.54, -2.6);
      desk.material = this.matMgr.getMaterial('travertine_marble');
      desk.parent = s0;
      desk.receiveShadows = true;
      desk.metadata = { archType: 'joinery', storey: 0, label: 'Atrium Reception Desk', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(desk, 2.0, 1.0);
      this.shadowGen.addShadowCaster(desk, false);
      this.bakeableMeshes.push(desk);
    }

    // =========================================================================
    // 5. NON-OVERLAPPING PATIO DECK & RECESSED INFINITY POOL
    // =========================================================================
    if (design.hasPool) {
      // Deck strictly between Z = +6.20m and Z = +10.20m, Y = -0.10..+0.04m (zero overlap with walls or pool!)
      const patioDeck = MeshBuilder.CreateBox('Covered_Patio_Deck', { width: 18.0, height: 0.14, depth: 4.0 }, this.scene);
      patioDeck.position.set(0, -0.03, 8.2);
      patioDeck.material = this.matMgr.getMaterial('exterior_deck_wood');
      patioDeck.parent = root;
      patioDeck.receiveShadows = true;
      patioDeck.metadata = { archType: 'floor', storey: 0, label: 'Patio Teak Timber Deck', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(patioDeck, 6.5, 2.0);
      this.bakeableMeshes.push(patioDeck);

      // Pool built from 4 non-overlapping coping borders + recessed bed + crisp water surface!
      const poolCx = -2.2;
      const poolCz = 12.2;
      const innerW = 10.4;
      const innerD = 3.0;
      const rimT = 0.45;
      const copingMat = this.matMgr.getMaterial('exterior_stone_paver');

      const makeRim = (name: string, w: number, d: number, x: number, z: number) => {
        const m = MeshBuilder.CreateBox(name, { width: w, height: 0.24, depth: d }, this.scene);
        m.position.set(x, -0.06, z); // Top at Y = +0.06m
        m.material = copingMat;
        m.parent = root;
        m.receiveShadows = true;
        BlueprintGenerator.prepareMeshForBaking(m, Math.max(1, w / 2), Math.max(1, d / 2));
      };
      makeRim('Pool_Rim_North', innerW + rimT * 2, rimT, poolCx, poolCz + innerD * 0.5 + rimT * 0.5);
      makeRim('Pool_Rim_South', innerW + rimT * 2, rimT, poolCx, poolCz - innerD * 0.5 - rimT * 0.5);
      makeRim('Pool_Rim_West', rimT, innerD, poolCx - innerW * 0.5 - rimT * 0.5, poolCz);
      makeRim('Pool_Rim_East', rimT, innerD, poolCx + innerW * 0.5 + rimT * 0.5, poolCz);

      const poolBed = MeshBuilder.CreateBox('Infinity_Pool_Bed', { width: innerW, height: 0.05, depth: innerD }, this.scene);
      poolBed.position.set(poolCx, -0.17, poolCz);
      poolBed.material = this.poolBedMat;
      poolBed.parent = root;

      const poolWater = MeshBuilder.CreateBox('Infinity_Pool_Water', { width: innerW - 0.02, height: 0.04, depth: innerD - 0.02 }, this.scene);
      poolWater.position.set(poolCx, 0.01, poolCz); // Cleanly above pool bed (-0.17) and below coping top (+0.06)!
      poolWater.material = this.poolWaterMat;
      poolWater.parent = root;
    }

    return {
      root,
      storeyNodes: this.storeyNodes,
      storeyRoofMeshes: this.storeyRoofMeshes,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      blueprint: design,
    };
  }

  /**
   * Trims wall endpoints cleanly at corners & T-junctions so ZERO wall volumes ever overlap or Z-fight!
   */
  private buildTrimmedWallWithOpenings(
    wall: WallSegmentSpec,
    parent: TransformNode,
    storey: number,
    design: BlueprintDesign
  ): void {
    let x1 = wall.x1;
    let z1 = wall.z1;
    let x2 = wall.x2;
    let z2 = wall.z2;

    const rawDx = x2 - x1;
    const rawDz = z2 - z1;
    const rawLen = Math.hypot(rawDx, rawDz);
    if (rawLen < 0.2) return;

    const isMostlyVertical = Math.abs(rawDz) > Math.abs(rawDx);
    // Trim vertical (North-South) exterior walls & ALL interior walls by 0.155m at each end
    // so they butt cleanly against perpendicular walls with ZERO overlap!
    const trimEnd = !wall.isExterior || isMostlyVertical ? 0.155 : 0.0;
    if (trimEnd > 0 && rawLen > trimEnd * 2 + 0.2) {
      const ux = rawDx / rawLen;
      const uz = rawDz / rawLen;
      x1 += ux * trimEnd;
      z1 += uz * trimEnd;
      x2 -= ux * trimEnd;
      z2 -= uz * trimEnd;
    }

    const dx = x2 - x1;
    const dz = z2 - z1;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.1) return;

    // Cap wall height cleanly below ceiling bottom so zero wall/ceiling overlap!
    const safeWallH =
      storey < design.storeyCount - 1
        ? Math.min(wall.heightM, design.storeyHeightM - 0.2)
        : wall.heightM;

    const angle = -Math.atan2(dz, dx);
    const holder = new TransformNode(`WallGroup_${wall.id}`, this.scene);
    holder.position.set(x1, 0.088, z1); // Starts 3mm cleanly above floor top (+0.085m)!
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
      const opTop = Math.min(op.topM, safeWallH - 0.12);

      spawnSolidSegment(cursor, opStart, 0, safeWallH, `pre_${idx}`);
      if (op.sillM > 0.04) spawnSolidSegment(opStart, opEnd, 0, op.sillM, `sill_${idx}`);
      if (opTop < safeWallH - 0.04) spawnSolidSegment(opStart, opEnd, opTop, safeWallH, `head_${idx}`);

      const opW = opEnd - opStart;
      const opH = opTop - op.sillM;
      if (opW > 0.2 && opH > 0.2 && (op.kind === 'window' || op.kind === 'glass_slider')) {
        const glass = MeshBuilder.CreateBox(
          `Glazing_${wall.id}_${idx}`,
          { width: Math.max(0.1, opW - 0.1), height: Math.max(0.1, opH - 0.1), depth: 0.03 },
          this.scene
        );
        glass.position.set(opStart + opW * 0.5, op.sillM + opH * 0.5, 0);
        glass.material = this.glassMat;
        glass.parent = holder;
        glass.isPickable = false;

        const frameTop = MeshBuilder.CreateBox(`MullionTop_${wall.id}_${idx}`, { width: opW - 0.01, height: 0.06, depth: wall.thicknessM * 0.6 }, this.scene);
        frameTop.position.set(opStart + opW * 0.5, opTop - 0.03, 0);
        frameTop.material = this.mullionMat;
        frameTop.parent = holder;

        const frameBot = MeshBuilder.CreateBox(`MullionBot_${wall.id}_${idx}`, { width: opW - 0.01, height: 0.05, depth: wall.thicknessM * 0.6 }, this.scene);
        frameBot.position.set(opStart + opW * 0.5, op.sillM + 0.025, 0);
        frameBot.material = this.mullionMat;
        frameBot.parent = holder;

        const panelCount = Math.max(1, Math.round(opW / 2.2));
        for (let p = 0; p <= panelCount; p++) {
          const mx = opStart + (p / panelCount) * opW;
          const post = MeshBuilder.CreateBox(`MullionPost_${wall.id}_${idx}_${p}`, { width: 0.05, height: opH - 0.11, depth: wall.thicknessM * 0.6 }, this.scene);
          post.position.set(mx, op.sillM + opH * 0.5, 0);
          post.material = this.mullionMat;
          post.parent = holder;
        }
      }
      cursor = opEnd;
    });

    spawnSolidSegment(cursor, totalLen, 0, safeWallH, 'tail');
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
