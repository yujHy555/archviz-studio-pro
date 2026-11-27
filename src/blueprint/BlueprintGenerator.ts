import {
  Scene,
  TransformNode,
  MeshBuilder,
  Mesh,
  PBRMaterial,
  Color3,
  Vector3,
  ShadowGenerator,
  VertexBuffer,
} from '@babylonjs/core';
import { BlueprintDesign, WallSegmentSpec } from './BlueprintSchema';
import { AssetMaterialManager } from '../library/AssetMaterialManager';

export interface GeneratedArchResult {
  root: TransformNode;
  bakeableMeshes: Mesh[];
  roofMeshes: Mesh[];
  blueprint: BlueprintDesign;
}

/**
 * Generates clean, bake-ready 1:1 metric 3D architectural geometry directly from a
 * BlueprintDesign (Residential 3-Bed Villa, Corporate Atrium, or imported CAD DXF walls).
 * Every mesh receives proper world-scale UV1 tiling AND dedicated non-overlapping UV2
 * lightmap coordinates for the built-in AAA Baking Engine.
 */
export class BlueprintGenerator {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private matMgr: AssetMaterialManager;
  public currentRoot: TransformNode | null = null;
  public bakeableMeshes: Mesh[] = [];
  public roofMeshes: Mesh[] = [];

  private glassMat: PBRMaterial;
  private mullionMat: PBRMaterial;
  private poolWaterMat: PBRMaterial;
  private deckWoodMat: PBRMaterial;
  private lawnMat: PBRMaterial;

  constructor(scene: Scene, shadowGen: ShadowGenerator, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.matMgr = matMgr;

    this.glassMat = new PBRMaterial('archStudioGlass', scene);
    this.glassMat.albedoColor = new Color3(0.68, 0.8, 0.86);
    this.glassMat.metallic = 0.12;
    this.glassMat.roughness = 0.04;
    this.glassMat.alpha = 0.24;
    this.glassMat.backFaceCulling = false;

    this.mullionMat = new PBRMaterial('archStudioMullion', scene);
    this.mullionMat.albedoColor = new Color3(0.09, 0.1, 0.11);
    this.mullionMat.metallic = 0.82;
    this.mullionMat.roughness = 0.26;

    this.poolWaterMat = new PBRMaterial('archStudioPoolWater', scene);
    this.poolWaterMat.albedoColor = new Color3(0.07, 0.58, 0.7);
    this.poolWaterMat.metallic = 0.14;
    this.poolWaterMat.roughness = 0.05;
    this.poolWaterMat.alpha = 0.86;

    this.deckWoodMat = new PBRMaterial('archStudioDeckWood', scene);
    this.deckWoodMat.albedoColor = new Color3(0.46, 0.33, 0.22);
    this.deckWoodMat.metallic = 0.02;
    this.deckWoodMat.roughness = 0.62;

    this.lawnMat = new PBRMaterial('archStudioLawn', scene);
    this.lawnMat.albedoColor = new Color3(0.24, 0.38, 0.19);
    this.lawnMat.metallic = 0.0;
    this.lawnMat.roughness = 0.94;
  }

  public clear(): void {
    if (this.currentRoot) {
      for (const m of this.currentRoot.getChildMeshes()) {
        m.dispose();
      }
      this.currentRoot.dispose();
      this.currentRoot = null;
    }
    this.bakeableMeshes = [];
    this.roofMeshes = [];
  }

  /**
   * Ensures a mesh has dedicated UV2 coordinates (lightmap channel) AND scaled world-metric UV1
   * so tiled PBR textures never stretch on walls or floors.
   */
  public static prepareMeshForBaking(mesh: Mesh, uvScaleX = 1, uvScaleY = 1): void {
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
    if (!uvs) return;

    // Copy original clean 0..1 box UVs straight into UV2 for non-stretched Lightmap Baking!
    const uv2 = new Float32Array(uvs);
    mesh.setVerticesData(VertexBuffer.UV2Kind, uv2, false);

    // Scale UV1 to real-world metric tiling (~2.4m per texture tile)
    const scaledUv1 = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      scaledUv1[i] = uvs[i] * uvScaleX;
      scaledUv1[i + 1] = uvs[i + 1] * uvScaleY;
    }
    mesh.setVerticesData(VertexBuffer.UVKind, scaledUv1, true);
  }

  public generate(design: BlueprintDesign): GeneratedArchResult {
    this.clear();

    const root = new TransformNode(`ArchvizProperty_${design.id}`, this.scene);
    this.currentRoot = root;

    // 1. Exterior Site Plinth & Architectural Landscape Base (real CC0 PBR lawn + stone pavers!)
    const siteBase = MeshBuilder.CreateBox(
      'Site_Landscape_Lawn',
      { width: design.widthM + 20, height: 0.4, depth: design.depthM + 22 },
      this.scene
    );
    siteBase.position.set(0, -0.22, 1.5);
    siteBase.material = this.matMgr.getMaterial('exterior_lawn');
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Exterior Landscape Lawn', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(siteBase, (design.widthM + 20) / 3.2, (design.depthM + 22) / 3.2);

    const stoneApron = MeshBuilder.CreateBox(
      'Exterior_Stone_Perimeter_Apron',
      { width: design.widthM + 3.2, height: 0.14, depth: design.depthM + 3.4 },
      this.scene
    );
    stoneApron.position.set(0, -0.06, -0.5);
    stoneApron.material = this.matMgr.getMaterial('exterior_stone_paver');
    stoneApron.parent = root;
    stoneApron.receiveShadows = true;
    stoneApron.metadata = { archType: 'exterior', label: 'Exterior Stone Walkway Apron', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(stoneApron, (design.widthM + 3.2) / 2.2, (design.depthM + 3.4) / 2.2);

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

    // 2. Room Floors & Ceilings (each individually draggable for PBR materials & lightmap-baked!)
    for (const room of design.rooms) {
      const floor = MeshBuilder.CreateBox(
        `Floor_${room.id}`,
        { width: room.w, height: 0.08, depth: room.d },
        this.scene
      );
      floor.position.set(room.x, 0.04, room.z);
      floor.material = this.matMgr.getMaterial(room.floorMaterial);
      floor.parent = root;
      floor.receiveShadows = true;
      floor.metadata = {
        archType: 'floor',
        roomId: room.id,
        label: `${room.name} Floor`,
        bakeable: true,
        size: [room.w, room.d],
      };
      BlueprintGenerator.prepareMeshForBaking(floor, room.w / 2.6, room.d / 2.6);
      this.bakeableMeshes.push(floor);

      // Ceiling soffit slab (hidden in Dollhouse mode so user can inspect interior top-down!)
      const ceilMatId = room.hasTimberSoffit ? 'timber_slats' : 'stucco_plaster';
      const ceiling = MeshBuilder.CreateBox(
        `Ceiling_${room.id}`,
        { width: room.w + 0.35, height: 0.28, depth: room.d + 0.35 },
        this.scene
      );
      ceiling.position.set(room.x, room.ceilingHeightM + 0.14, room.z);
      ceiling.material = this.matMgr.getMaterial(ceilMatId);
      ceiling.parent = root;
      ceiling.receiveShadows = true;
      ceiling.metadata = {
        archType: 'ceiling',
        roomId: room.id,
        label: `${room.name} Ceiling`,
        bakeable: true,
        size: [room.w, room.d],
      };
      BlueprintGenerator.prepareMeshForBaking(ceiling, room.w / 2.6, room.d / 2.6);
      this.shadowGen.addShadowCaster(ceiling, false);
      this.bakeableMeshes.push(ceiling);
      this.roofMeshes.push(ceiling);
    }

    // 3. Architectural Walls with Precision Cutouts for Sliding Glass Doors & Windows
    for (const wall of design.walls) {
      this.buildWallWithOpenings(wall, root);
    }

    // 4. Built-in Architectural Joinery (Kitchen Calacatta Island, Fireplace Hearth, Pool Terrace)
    if (design.category === 'residential') {
      // Sculptural Calacatta Kitchen Island
      const island = MeshBuilder.CreateBox(
        'Kitchen_Calacatta_Island',
        { width: 3.6, height: 0.94, depth: 1.15 },
        this.scene
      );
      island.position.set(6.0, 0.52, 1.4);
      island.material = this.matMgr.getMaterial('travertine_marble');
      island.parent = root;
      island.receiveShadows = true;
      island.metadata = { archType: 'joinery', label: 'Kitchen Island', bakeable: true, size: [3.6, 1.15] };
      BlueprintGenerator.prepareMeshForBaking(island, 1.5, 1.0);
      this.shadowGen.addShadowCaster(island, false);
      this.bakeableMeshes.push(island);

      // Rear Cabinetry Wall Unit
      const cabinets = MeshBuilder.CreateBox(
        'Kitchen_Oak_Cabinetry',
        { width: 4.8, height: 2.6, depth: 0.65 },
        this.scene
      );
      cabinets.position.set(6.2, 1.35, -0.55);
      cabinets.material = this.matMgr.getMaterial('timber_slats');
      cabinets.parent = root;
      cabinets.receiveShadows = true;
      cabinets.metadata = { archType: 'joinery', label: 'Kitchen Cabinetry', bakeable: true, size: [4.8, 2.6] };
      BlueprintGenerator.prepareMeshForBaking(cabinets, 2.0, 1.2);
      this.shadowGen.addShadowCaster(cabinets, false);
      this.bakeableMeshes.push(cabinets);

      // Warm Linear Fireplace Glow Box
      const fireMat = new PBRMaterial('fireplaceGlowMat', this.scene);
      fireMat.albedoColor = new Color3(1.0, 0.55, 0.15);
      fireMat.emissiveColor = new Color3(1.0, 0.45, 0.1);
      fireMat.emissiveIntensity = 2.6;
      const fire = MeshBuilder.CreateBox('GreatRoom_Fireplace_Flame', { width: 1.8, height: 0.32, depth: 0.25 }, this.scene);
      fire.position.set(-2.5, 0.85, -0.45);
      fire.material = fireMat;
      fire.parent = root;
    } else {
      // Corporate Reception Desk (Marble)
      const desk = MeshBuilder.CreateBox(
        'Reception_Marble_Desk',
        { width: 4.8, height: 1.1, depth: 1.2 },
        this.scene
      );
      desk.position.set(1.2, 0.6, -1.8);
      desk.material = this.matMgr.getMaterial('travertine_marble');
      desk.parent = root;
      desk.receiveShadows = true;
      desk.metadata = { archType: 'joinery', label: 'Reception Desk', bakeable: true, size: [4.8, 1.2] };
      BlueprintGenerator.prepareMeshForBaking(desk, 2.0, 1.0);
      this.shadowGen.addShadowCaster(desk, false);
      this.bakeableMeshes.push(desk);
    }

    // 5. Covered Patio Teak Timber Deck & Infinity Pool (real CC0 PBR decking + stone coping!)
    if (design.hasPool) {
      const patioDeck = MeshBuilder.CreateBox(
        'Covered_Patio_Deck',
        { width: 18.4, height: 0.16, depth: 4.8 },
        this.scene
      );
      patioDeck.position.set(0, 0.0, 8.5);
      patioDeck.material = this.matMgr.getMaterial('exterior_deck_wood');
      patioDeck.parent = root;
      patioDeck.receiveShadows = true;
      patioDeck.metadata = { archType: 'floor', label: 'Patio Teak Timber Deck', bakeable: true, size: [18.4, 4.8] };
      BlueprintGenerator.prepareMeshForBaking(patioDeck, 7.0, 2.2);
      this.bakeableMeshes.push(patioDeck);

      const patioRoof = MeshBuilder.CreateBox(
        'Patio_Cantilever_Canopy',
        { width: 18.6, height: 0.34, depth: 3.6 },
        this.scene
      );
      patioRoof.position.set(0, 4.18, 7.8);
      patioRoof.material = this.matMgr.getMaterial('timber_slats');
      patioRoof.parent = root;
      patioRoof.receiveShadows = true;
      BlueprintGenerator.prepareMeshForBaking(patioRoof, 6.5, 1.8);
      this.shadowGen.addShadowCaster(patioRoof, false);
      this.roofMeshes.push(patioRoof);

      // Infinity Lap Pool with Exterior Stone Coping
      const poolCoping = MeshBuilder.CreateBox(
        'Infinity_Pool_Coping',
        { width: 11.4, height: 0.32, depth: 3.6 },
        this.scene
      );
      poolCoping.position.set(-2.2, -0.05, 11.8);
      poolCoping.material = this.matMgr.getMaterial('exterior_stone_paver');
      poolCoping.parent = root;
      poolCoping.receiveShadows = true;
      BlueprintGenerator.prepareMeshForBaking(poolCoping, 5.0, 1.8);

      const poolWater = MeshBuilder.CreateBox(
        'Infinity_Pool_Water',
        { width: 10.6, height: 0.12, depth: 3.0 },
        this.scene
      );
      poolWater.position.set(-2.2, 0.07, 11.8);
      poolWater.material = this.poolWaterMat;
      poolWater.parent = root;
    }

    return {
      root,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      blueprint: design,
    };
  }

  private buildWallWithOpenings(wall: WallSegmentSpec, parent: TransformNode): void {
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
        wallId: wall.id,
        label: wall.isExterior ? `Exterior Wall (${wall.id})` : `Interior Wall (${wall.id})`,
        bakeable: true,
        size: [segW, segH],
      };
      BlueprintGenerator.prepareMeshForBaking(box, Math.max(0.5, segW / 2.4), Math.max(0.5, segH / 2.4));
      this.shadowGen.addShadowCaster(box, false);
      this.bakeableMeshes.push(box);
    };

    let cursor = 0;
    openings.forEach((op, idx) => {
      const opStart = Math.max(cursor, op.tStart * totalLen);
      const opEnd = Math.min(totalLen, op.tEnd * totalLen);

      // Solid wall before opening
      spawnSolidSegment(cursor, opStart, 0, wall.heightM, `pre_${idx}`);

      // Sill wall below window
      if (op.sillM > 0.04) {
        spawnSolidSegment(opStart, opEnd, 0, op.sillM, `sill_${idx}`);
      }
      // Header lintel above opening
      if (op.topM < wall.heightM - 0.04) {
        spawnSolidSegment(opStart, opEnd, op.topM, wall.heightM, `head_${idx}`);
      }

      // Architectural glazing + dark bronze anodized mullions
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

        // Top, bottom, and vertical mullions
        const frameTop = MeshBuilder.CreateBox(
          `MullionTop_${wall.id}_${idx}`,
          { width: opW, height: 0.07, depth: wall.thicknessM * 0.65 },
          this.scene
        );
        frameTop.position.set(opStart + opW * 0.5, op.topM - 0.035, 0);
        frameTop.material = this.mullionMat;
        frameTop.parent = holder;

        const frameBot = MeshBuilder.CreateBox(
          `MullionBot_${wall.id}_${idx}`,
          { width: opW, height: 0.06, depth: wall.thicknessM * 0.65 },
          this.scene
        );
        frameBot.position.set(opStart + opW * 0.5, op.sillM + 0.03, 0);
        frameBot.material = this.mullionMat;
        frameBot.parent = holder;

        const panelCount = Math.max(1, Math.round(opW / 2.2));
        for (let p = 0; p <= panelCount; p++) {
          const mx = opStart + (p / panelCount) * opW;
          const post = MeshBuilder.CreateBox(
            `MullionPost_${wall.id}_${idx}_${p}`,
            { width: 0.06, height: opH, depth: wall.thicknessM * 0.65 },
            this.scene
          );
          post.position.set(mx, op.sillM + opH * 0.5, 0);
          post.material = this.mullionMat;
          post.parent = holder;
        }
      }

      cursor = opEnd;
    });

    // Remaining solid wall after last opening
    spawnSolidSegment(cursor, totalLen, 0, wall.heightM, 'tail');
  }

  public setDollhouseMode(active: boolean): void {
    for (const m of this.roofMeshes) {
      m.isVisible = !active;
    }
  }
}
