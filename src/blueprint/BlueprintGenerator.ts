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
 * Generates multi-storey bake-ready 1:1 metric 3D architectural geometry (Single-Storey,
 * Double-Storey 4-Bed Villa, 4-Storey Corporate Tower, or imported CAD DXF)
 * with Storey Slice & Exploded Axonometric support and Triple-AAA exterior PBR lawn & stone.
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
    this.poolWaterMat.albedoColor = new Color3(0.06, 0.58, 0.72);
    this.poolWaterMat.metallic = 0.16;
    this.poolWaterMat.roughness = 0.04;
    this.poolWaterMat.alpha = 0.86;

    this.aaaLawnMat = ExteriorFoliageSystem.createTripleAaaLawnMaterial(scene);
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

    // Create dedicated storey nodes for clean Storey Slicing & Exploded Axonometric views
    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      const sn = new TransformNode(`Storey_${s}`, this.scene);
      sn.position.y = s * design.storeyHeightM;
      sn.parent = root;
      this.storeyNodes.set(s, sn);
      this.storeyRoofMeshes.set(s, []);
    }

    // 1. Triple-AAA Striped Estate Lawn + Exterior Stone Paver Apron + Concrete Plinth
    const siteBase = MeshBuilder.CreateBox(
      'Site_AAA_Estate_Lawn',
      { width: design.widthM + 34, height: 0.4, depth: design.depthM + 36 },
      this.scene
    );
    siteBase.position.set(0, -0.22, 1.5);
    siteBase.material = this.aaaLawnMat;
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Triple-AAA Estate Lawn', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(siteBase, (design.widthM + 34) / 4.2, (design.depthM + 36) / 4.2);

    const stoneApron = MeshBuilder.CreateBox(
      'Exterior_Stone_Perimeter_Apron',
      { width: design.widthM + 3.4, height: 0.14, depth: design.depthM + 3.6 },
      this.scene
    );
    stoneApron.position.set(0, -0.06, -0.5);
    stoneApron.material = this.matMgr.getMaterial('exterior_stone_paver');
    stoneApron.parent = root;
    stoneApron.receiveShadows = true;
    stoneApron.metadata = { archType: 'exterior', label: 'Exterior Stone Walkway', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(stoneApron, (design.widthM + 3.4) / 2.2, (design.depthM + 3.6) / 2.2);

    const foundationSlab = MeshBuilder.CreateBox(
      'Foundation_Concrete_Slab',
      { width: design.widthM + 0.6, height: 0.25, depth: design.depthM + 0.6 },
      this.scene
    );
    foundationSlab.position.set(0, -0.1, -0.5);
    foundationSlab.material = this.matMgr.getMaterial('arch_concrete');
    foundationSlab.parent = root;
    foundationSlab.receiveShadows = true;
    foundationSlab.metadata = { archType: 'exterior', label: 'Foundation Concrete Plinth', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(foundationSlab, design.widthM / 2.5, design.depthM / 2.5);
    this.shadowGen.addShadowCaster(foundationSlab, false);

    // 2. Room Floors & Ceilings per Storey
    for (const room of design.rooms) {
      const s = room.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;

      const floor = MeshBuilder.CreateBox(
        `Floor_${room.id}`,
        { width: room.w, height: 0.1, depth: room.d },
        this.scene
      );
      floor.position.set(room.x, 0.05, room.z);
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

      const ceilMatId = room.hasTimberSoffit ? 'timber_slats' : 'stucco_plaster';
      const ceiling = MeshBuilder.CreateBox(
        `Ceiling_${room.id}`,
        { width: room.w + 0.4, height: 0.26, depth: room.d + 0.4 },
        this.scene
      );
      ceiling.position.set(room.x, room.ceilingHeightM + 0.13, room.z);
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

    // 3. Architectural Walls with Precision Glazing Cutouts per Storey
    for (const wall of design.walls) {
      const s = wall.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      this.buildWallWithOpenings(wall, parent, s);
    }

    // 4. Built-in Architectural Joinery, Floating Staircases & Glass Balustrades
    const s0 = this.storeyNodes.get(0) || root;
    if (design.category === 'residential') {
      const island = MeshBuilder.CreateBox('Kitchen_Calacatta_Island', { width: 3.6, height: 0.94, depth: 1.15 }, this.scene);
      island.position.set(6.0, 0.52, 1.4);
      island.material = this.matMgr.getMaterial('travertine_marble');
      island.parent = s0;
      island.receiveShadows = true;
      island.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Calacatta Island', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(island, 1.5, 1.0);
      this.shadowGen.addShadowCaster(island, false);
      this.bakeableMeshes.push(island);

      const cabinets = MeshBuilder.CreateBox('Kitchen_Oak_Cabinetry', { width: 4.8, height: 2.6, depth: 0.65 }, this.scene);
      cabinets.position.set(6.2, 1.35, -0.55);
      cabinets.material = this.matMgr.getMaterial('timber_slats');
      cabinets.parent = s0;
      cabinets.receiveShadows = true;
      cabinets.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Cabinetry', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(cabinets, 2.0, 1.2);
      this.shadowGen.addShadowCaster(cabinets, false);
      this.bakeableMeshes.push(cabinets);

      // Warm linear fireplace glow
      const fireMat = new PBRMaterial('fireplaceGlowMat', this.scene);
      fireMat.albedoColor = new Color3(1.0, 0.55, 0.15);
      fireMat.emissiveColor = new Color3(1.0, 0.45, 0.1);
      fireMat.emissiveIntensity = 2.6;
      const fire = MeshBuilder.CreateBox('GreatRoom_Fireplace_Flame', { width: 1.8, height: 0.3, depth: 0.24 }, this.scene);
      fire.position.set(-2.5, 0.82, -0.45);
      fire.material = fireMat;
      fire.parent = s0;

      // Floating Timber Staircase + Upper Cantilever Balcony for Double-Storey 4-Bed Villa!
      if (design.storeyCount >= 2) {
        const oakMat = this.matMgr.getMaterial('oak_floor');
        for (let step = 0; step < 12; step++) {
          const tread = MeshBuilder.CreateBox(`Floating_Stair_${step}`, { width: 1.35, height: 0.08, depth: 0.32 }, this.scene);
          tread.position.set(1.8, 0.3 + step * 0.29, -1.0 + step * 0.32);
          tread.material = oakMat;
          tread.parent = s0;
          tread.receiveShadows = true;
          this.shadowGen.addShadowCaster(tread, false);
        }
        const s1 = this.storeyNodes.get(1);
        if (s1) {
          const balc = MeshBuilder.CreateBox('L1_Cantilever_Balcony', { width: 18.4, height: 0.22, depth: 2.2 }, this.scene);
          balc.position.set(0, 0.02, 6.8);
          balc.material = this.matMgr.getMaterial('exterior_deck_wood');
          balc.parent = s1;
          balc.receiveShadows = true;
          this.shadowGen.addShadowCaster(balc, false);

          const rail = MeshBuilder.CreateBox('L1_Balcony_Glass_Rail', { width: 18.2, height: 1.05, depth: 0.05 }, this.scene);
          rail.position.set(0, 0.65, 7.82);
          rail.material = this.glassMat;
          rail.parent = s1;
        }
      }
    } else {
      // Corporate Reception Marble Desk + Central Glass Elevator Core spanning all 4 storeys!
      const desk = MeshBuilder.CreateBox('Reception_Marble_Desk', { width: 4.8, height: 1.1, depth: 1.2 }, this.scene);
      desk.position.set(0.2, 0.6, -2.6);
      desk.material = this.matMgr.getMaterial('travertine_marble');
      desk.parent = s0;
      desk.receiveShadows = true;
      desk.metadata = { archType: 'joinery', storey: 0, label: 'Atrium Reception Desk', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(desk, 2.0, 1.0);
      this.shadowGen.addShadowCaster(desk, false);
      this.bakeableMeshes.push(desk);

      for (let s = 0; s < design.storeyCount; s++) {
        const sn = this.storeyNodes.get(s);
        if (!sn) continue;
        const elev = MeshBuilder.CreateBox(`Elevator_Glass_Core_L${s}`, { width: 2.8, height: 3.7, depth: 2.6 }, this.scene);
        elev.position.set(1.2, 1.85, -4.6);
        elev.material = this.glassMat;
        elev.parent = sn;
      }
    }

    // 5. Covered Teak Patio Deck & Infinity Pool
    if (design.hasPool) {
      const patioDeck = MeshBuilder.CreateBox('Covered_Patio_Deck', { width: 18.4, height: 0.16, depth: 4.8 }, this.scene);
      patioDeck.position.set(0, 0.0, 8.5);
      patioDeck.material = this.matMgr.getMaterial('exterior_deck_wood');
      patioDeck.parent = root;
      patioDeck.receiveShadows = true;
      patioDeck.metadata = { archType: 'floor', storey: 0, label: 'Patio Teak Timber Deck', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(patioDeck, 7.0, 2.2);
      this.bakeableMeshes.push(patioDeck);

      if (design.storeyCount === 1) {
        const patioRoof = MeshBuilder.CreateBox('Patio_Cantilever_Canopy', { width: 18.6, height: 0.34, depth: 3.6 }, this.scene);
        patioRoof.position.set(0, 4.18, 7.8);
        patioRoof.material = this.matMgr.getMaterial('timber_slats');
        patioRoof.parent = s0;
        patioRoof.receiveShadows = true;
        BlueprintGenerator.prepareMeshForBaking(patioRoof, 6.5, 1.8);
        this.shadowGen.addShadowCaster(patioRoof, false);
        this.roofMeshes.push(patioRoof);
        this.storeyRoofMeshes.get(0)?.push(patioRoof);
      }

      const poolCoping = MeshBuilder.CreateBox('Infinity_Pool_Coping', { width: 11.4, height: 0.32, depth: 3.6 }, this.scene);
      poolCoping.position.set(-2.2, -0.05, 11.8);
      poolCoping.material = this.matMgr.getMaterial('exterior_stone_paver');
      poolCoping.parent = root;
      poolCoping.receiveShadows = true;
      BlueprintGenerator.prepareMeshForBaking(poolCoping, 5.0, 1.8);

      const poolWater = MeshBuilder.CreateBox('Infinity_Pool_Water', { width: 10.6, height: 0.12, depth: 3.0 }, this.scene);
      poolWater.position.set(-2.2, 0.07, 11.8);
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

  private buildWallWithOpenings(wall: WallSegmentSpec, parent: TransformNode, storey: number): void {
    const dx = wall.x2 - wall.x1;
    const dz = wall.z2 - wall.z1;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.05) return;

    const angle = -Math.atan2(dz, dx);
    const holder = new TransformNode(`WallGroup_${wall.id}`, this.scene);
    holder.position.set(wall.x1, 0, wall.z1);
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

      spawnSolidSegment(cursor, opStart, 0, wall.heightM, `pre_${idx}`);
      if (op.sillM > 0.04) spawnSolidSegment(opStart, opEnd, 0, op.sillM, `sill_${idx}`);
      if (op.topM < wall.heightM - 0.04) spawnSolidSegment(opStart, opEnd, op.topM, wall.heightM, `head_${idx}`);

      const opW = opEnd - opStart;
      const opH = op.topM - op.sillM;
      if (opW > 0.2 && opH > 0.2 && (op.kind === 'window' || op.kind === 'glass_slider')) {
        const glass = MeshBuilder.CreateBox(
          `Glazing_${wall.id}_${idx}`,
          { width: opW - 0.06, height: opH - 0.06, depth: 0.04 },
          this.scene
        );
        glass.position.set(opStart + opW * 0.5, op.sillM + opH * 0.5, 0);
        glass.material = this.glassMat;
        glass.parent = holder;
        glass.isPickable = false;

        const frameTop = MeshBuilder.CreateBox(`MullionTop_${wall.id}_${idx}`, { width: opW, height: 0.07, depth: wall.thicknessM * 0.65 }, this.scene);
        frameTop.position.set(opStart + opW * 0.5, op.topM - 0.035, 0);
        frameTop.material = this.mullionMat;
        frameTop.parent = holder;

        const frameBot = MeshBuilder.CreateBox(`MullionBot_${wall.id}_${idx}`, { width: opW, height: 0.06, depth: wall.thicknessM * 0.65 }, this.scene);
        frameBot.position.set(opStart + opW * 0.5, op.sillM + 0.03, 0);
        frameBot.material = this.mullionMat;
        frameBot.parent = holder;

        const panelCount = Math.max(1, Math.round(opW / 2.2));
        for (let p = 0; p <= panelCount; p++) {
          const mx = opStart + (p / panelCount) * opW;
          const post = MeshBuilder.CreateBox(`MullionPost_${wall.id}_${idx}_${p}`, { width: 0.06, height: opH, depth: wall.thicknessM * 0.65 }, this.scene);
          post.position.set(mx, op.sillM + opH * 0.5, 0);
          post.material = this.mullionMat;
          post.parent = holder;
        }
      }
      cursor = opEnd;
    });

    spawnSolidSegment(cursor, totalLen, 0, wall.heightM, 'tail');
  }

  /**
   * Slices the 3D building to inspect any specific storey cleanly (hiding floors above & opening the ceiling)
   * OR displays all storeys together.
   */
  public setActiveStorey(storey: number | 'all'): void {
    this.activeStorey = storey;
    this.applyStoreyVisibilityAndExplode();
  }

  public setDollhouseMode(active: boolean): void {
    this.dollhouseActive = active;
    this.applyStoreyVisibilityAndExplode();
  }

  /** Exploded Axonometric Storey Visualizer: cleanly separates floors vertically for 3D multi-level inspection! */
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
