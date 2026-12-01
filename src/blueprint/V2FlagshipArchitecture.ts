import {
  Scene,
  MeshBuilder,
  TransformNode,
  StandardMaterial,
  Color3,
  PointLight,
  Vector3,
  AbstractMesh,
} from '@babylonjs/core';
import { AssetMaterialManager } from '../library/AssetMaterialManager';
import { BlueprintDesign } from './BlueprintSchema';

/**
 * V2 Flagship Architectural Craftsmanship Layer:
 * Enhances our 2 flagship example projects ("Villa Solis — 4-Bed Cantilevered Residence" &
 * "Atrium One — Biophilic Corporate HQ") with real-world architectural details:
 * - Cantilevered white stucco overhangs with warm cedar soffits & 2700K recessed downlights
 * - Floating travertine entry & poolside terrace steps (zero clipping, true metric rise/run)
 * - Coffered walnut ceiling beams & dry-stack stone fireplace wall
 * - Biophilic corporate atrium: board-formed concrete columns, stepped oak amphitheater,
 *   sunken minimalist tree planters, sculptural diagonal concrete stair wall & warm twilight lobby glow!
 */
export class V2FlagshipArchitecture {
  public static buildHeroDetails(
    scene: Scene,
    matMgr: AssetMaterialManager,
    design: BlueprintDesign,
    root: TransformNode,
    bakeableMeshes: AbstractMesh[]
  ): { duskLights: PointLight[] } {
    const duskLights: PointLight[] = [];
    if (design.isEmptyPlot) return { duskLights };

    if (design.category === 'residential') {
      this.buildVillaSolisDetails(scene, matMgr, design, root, bakeableMeshes, duskLights);
    } else if (design.category === 'corporate') {
      this.buildAtriumOneDetails(scene, matMgr, design, root, bakeableMeshes, duskLights);
    }
    return { duskLights };
  }

  private static createWarmEmissiveMat(scene: Scene, name: string, hex = '#ffd494', intensity = 2.4): StandardMaterial {
    const m = new StandardMaterial(name, scene);
    const c = Color3.FromHexString(hex);
    m.emissiveColor = c.scale(intensity);
    m.diffuseColor = c;
    m.disableLighting = true;
    return m;
  }

  private static buildVillaSolisDetails(
    scene: Scene,
    matMgr: AssetMaterialManager,
    design: BlueprintDesign,
    root: TransformNode,
    bakeableMeshes: AbstractMesh[],
    duskLights: PointLight[]
  ): void {
    const grp = new TransformNode('V2_VillaSolis_HeroDetails', scene);
    grp.parent = root;

    const stuccoMat = matMgr.getMaterial('stucco_plaster');
    const travertineMat = matMgr.getMaterial('travertine_paver_2k');
    const cedarMat = matMgr.getMaterial('cedar_slats_2k');
    const stoneMat = matMgr.getMaterial('stacked_stone_2k');
    const blackMetalMat = matMgr.getMaterial('anodized_black_metal');
    const warmGlowMat = this.createWarmEmissiveMat(scene, 'VillaSolis_Warm2700K', '#ffcf86', 2.2);

    const hw = design.widthM * 0.5;
    const hd = design.depthM * 0.5;
    const sh = design.storeyHeightM;

    // 1. Cantilevered Upper White Stucco Overhang Box (+2.4m projection over poolside South loggia!)
    const overhangD = 2.55;
    const overhangW = design.widthM * 0.62;
    const overhangCx = hw - overhangW * 0.5 + 0.2;
    const overhangCz = hd + overhangD * 0.5 - 0.12;
    const fascia = MeshBuilder.CreateBox(
      'VillaSolis_Cantilever_Fascia',
      { width: overhangW, height: 0.44, depth: overhangD },
      scene
    );
    fascia.position.set(overhangCx, sh * 2 - 0.08, overhangCz);
    fascia.material = stuccoMat;
    fascia.parent = grp;
    fascia.receiveShadows = true;
    fascia.metadata = { archType: 'exterior', label: 'Cantilevered Stucco Overhang Fascia', bakeable: true };
    bakeableMeshes.push(fascia);

    // Warm Cedar Timber Soffit lining the underside of the cantilevered overhang
    const soffit = MeshBuilder.CreateBox(
      'VillaSolis_Cedar_Soffit',
      { width: overhangW - 0.16, height: 0.05, depth: overhangD - 0.16 },
      scene
    );
    soffit.position.set(overhangCx, sh * 2 - 0.31, overhangCz);
    soffit.material = cedarMat;
    soffit.parent = grp;
    soffit.metadata = { archType: 'exterior', label: 'Warm Cedar Overhang Soffit', bakeable: true };

    // Lower Loggia Cantilevered Canopy (+2.2m shaded dining/lounge soffit at L1 slab height)
    const lowCanopy = MeshBuilder.CreateBox(
      'VillaSolis_Loggia_Canopy',
      { width: overhangW, height: 0.28, depth: 2.35 },
      scene
    );
    lowCanopy.position.set(overhangCx, sh + 0.04, hd + 1.08);
    lowCanopy.material = stuccoMat;
    lowCanopy.parent = grp;
    lowCanopy.receiveShadows = true;
    lowCanopy.metadata = { archType: 'exterior', label: 'Poolside Loggia Canopy', bakeable: true };

    const lowSoffit = MeshBuilder.CreateBox(
      'VillaSolis_Loggia_Cedar_Soffit',
      { width: overhangW - 0.14, height: 0.04, depth: 2.22 },
      scene
    );
    lowSoffit.position.set(overhangCx, sh - 0.11, hd + 1.08);
    lowSoffit.material = cedarMat;
    lowSoffit.parent = grp;

    // 6 Warm 2700K Recessed Soffit Downlights along the cantilevered poolside loggia (magical at Blue Hour Dusk!)
    for (let i = 0; i < 6; i++) {
      const lx = overhangCx - overhangW * 0.42 + (i / 5) * (overhangW * 0.84);
      const lz = hd + 1.35;
      const bezel = MeshBuilder.CreateCylinder(`VillaSolis_SoffitSpot_${i}`, { diameter: 0.14, height: 0.03, tessellation: 14 }, scene);
      bezel.position.set(lx, sh - 0.13, lz);
      bezel.material = warmGlowMat;
      bezel.parent = grp;
      bezel.isPickable = false;

      if (i % 2 === 0) {
        const pt = new PointLight(`VillaSolis_WarmLoggiaLight_${i}`, new Vector3(lx, sh - 0.28, lz), scene);
        pt.diffuse = Color3.FromHexString('#ffbe6e');
        pt.specular = Color3.FromHexString('#ffd9a0');
        pt.intensity = 1.65;
        pt.range = 11.5;
        pt.parent = grp;
        duskLights.push(pt);
      }
    }

    // 2. Vertical Cedar Timber Slat Feature Cladding Wall on the Poolside Facade
    const slatPanel = MeshBuilder.CreateBox('VillaSolis_Cedar_FeatureWall', { width: 3.6, height: sh - 0.12, depth: 0.12 }, scene);
    slatPanel.position.set(-hw + 2.2, sh * 0.5, hd + 0.06);
    slatPanel.material = cedarMat;
    slatPanel.parent = grp;
    slatPanel.receiveShadows = true;
    slatPanel.metadata = { archType: 'exterior', label: 'Vertical Cedar Slat Feature Wall', bakeable: true };

    // 3. Dry-Stack Natural Stone Fireplace Hearth Wall inside the Great Room
    const hearth = MeshBuilder.CreateBox('VillaSolis_StackedStone_Hearth', { width: 3.2, height: sh - 0.1, depth: 0.38 }, scene);
    hearth.position.set(-hw + 0.34, sh * 0.5, 0.4);
    hearth.rotation.y = Math.PI * 0.5;
    hearth.material = stoneMat;
    hearth.parent = grp;
    hearth.receiveShadows = true;
    hearth.metadata = { archType: 'wall', storey: 0, label: 'Dry-Stack Stone Fireplace Wall', bakeable: true };

    const fireRibbon = MeshBuilder.CreateBox('VillaSolis_Fireplace_Glow', { width: 1.5, height: 0.18, depth: 0.14 }, scene);
    fireRibbon.position.set(-hw + 0.54, 0.55, 0.4);
    fireRibbon.rotation.y = Math.PI * 0.5;
    fireRibbon.material = this.createWarmEmissiveMat(scene, 'VillaSolis_FireGlow', '#ff9436', 2.8);
    fireRibbon.parent = grp;

    // 4. Coffered Walnut Ceiling Beams inside the Ground-Floor Great Room
    for (let b = 0; b < 5; b++) {
      const bx = -hw + 2.0 + b * 2.2;
      const beam = MeshBuilder.CreateBox(`VillaSolis_CofferBeam_${b}`, { width: 0.18, height: 0.16, depth: 7.4 }, scene);
      beam.position.set(bx, sh - 0.16, 1.2);
      beam.material = cedarMat;
      beam.parent = grp;
      beam.isPickable = false;
    }

    // 5. Three Wide Floating Travertine Arrival Entry Steps (North-West Portico — zero clipping!)
    for (let s = 0; s < 3; s++) {
      const step = MeshBuilder.CreateBox(
        `VillaSolis_EntryStep_${s}`,
        { width: 3.4 + s * 0.25, height: 0.08, depth: 0.42 },
        scene
      );
      step.position.set(-2.4, -0.14 + s * 0.065, -hd - 1.35 + s * 0.42);
      step.material = travertineMat;
      step.parent = grp;
      step.receiveShadows = true;
      step.metadata = { archType: 'exterior', label: `Floating Travertine Entry Step ${s + 1}`, bakeable: false };
    }

    // 6. Architectural Raised Planter Box beside Pool Terrace (ready for ABO Connect palms & tropical shrubs!)
    const planter = MeshBuilder.CreateBox('VillaSolis_Pool_PlanterBox', { width: 4.8, height: 0.46, depth: 1.25 }, scene);
    planter.position.set(-hw + 2.6, 0.03, hd + 3.6);
    planter.material = travertineMat;
    planter.parent = grp;
    planter.receiveShadows = true;
    planter.metadata = { archType: 'exterior', label: 'Travertine Poolside Planter Box', bakeable: false };

    // Sleek black anodized structural column supporting the cantilevered loggia corner
    const col = MeshBuilder.CreateBox('VillaSolis_Loggia_SteelCol', { width: 0.22, height: sh, depth: 0.22 }, scene);
    col.position.set(overhangCx + overhangW * 0.47, sh * 0.5, hd + 2.1);
    col.material = blackMetalMat;
    col.parent = grp;
    col.receiveShadows = true;
  }

  private static buildAtriumOneDetails(
    scene: Scene,
    matMgr: AssetMaterialManager,
    design: BlueprintDesign,
    root: TransformNode,
    bakeableMeshes: AbstractMesh[],
    duskLights: PointLight[]
  ): void {
    const grp = new TransformNode('V2_AtriumOne_HeroDetails', scene);
    grp.parent = root;

    const concreteMat = matMgr.getMaterial('arch_concrete');
    const cedarMat = matMgr.getMaterial('cedar_slats_2k');
    const blackMetalMat = matMgr.getMaterial('anodized_black_metal');
    const warmGlowMat = this.createWarmEmissiveMat(scene, 'AtriumOne_WarmLobbyGlow', '#ffc878', 2.4);

    const hw = design.widthM * 0.5;
    const hd = design.depthM * 0.5;
    const sh = design.storeyHeightM;

    // 1. Large-Format Architectural Grey Concrete Arrival Plaza
    const plaza = MeshBuilder.CreateBox(
      'AtriumOne_Concrete_Plaza',
      { width: design.widthM + 12, height: 0.14, depth: 10.5 },
      scene
    );
    plaza.position.set(0, -0.15, hd + 5.2);
    plaza.material = concreteMat;
    plaza.parent = grp;
    plaza.receiveShadows = true;
    plaza.metadata = { archType: 'exterior', label: 'Atrium One Concrete Arrival Plaza', bakeable: false };

    // 2. Cylindrical Board-Formed Structural Concrete Columns framing the Curtain Wall (1000_F_1126183442)
    for (let i = 0; i < 6; i++) {
      const cx = -hw + 1.4 + (i / 5) * (design.widthM - 2.8);
      const col = MeshBuilder.CreateCylinder(
        `AtriumOne_ConcreteCol_${i}`,
        { diameter: 0.58, height: sh * design.storeyCount, tessellation: 20 },
        scene
      );
      col.position.set(cx, (sh * design.storeyCount) * 0.5, hd + 0.65);
      col.material = concreteMat;
      col.parent = grp;
      col.receiveShadows = true;
      col.metadata = { archType: 'exterior', label: `Board-Formed Concrete Column ${i + 1}`, bakeable: true };
      bakeableMeshes.push(col);
    }

    // 3. Sculptural Diagonal Concrete Entry Stair/Ramp Feature Wing (1000_F_2062621355)
    const diagBeam = MeshBuilder.CreateBox('AtriumOne_Sculptural_RampBeam', { width: 9.2, height: 0.55, depth: 1.6 }, scene);
    diagBeam.position.set(-hw + 5.0, sh * 0.92, hd + 1.15);
    diagBeam.rotation.z = 0.42;
    diagBeam.material = concreteMat;
    diagBeam.parent = grp;
    diagBeam.receiveShadows = true;
    diagBeam.metadata = { archType: 'exterior', label: 'Sculptural Diagonal Concrete Ramp', bakeable: true };

    // Warm 2700K Golden Lobby Feature Glow shining behind the sculptural ramp at twilight!
    const lobbyLight = new PointLight('AtriumOne_TwilightLobbyGlow', new Vector3(-hw + 4.5, 2.4, hd - 0.6), scene);
    lobbyLight.diffuse = Color3.FromHexString('#ffba66');
    lobbyLight.intensity = 2.6;
    lobbyLight.range = 16;
    lobbyLight.parent = grp;
    duskLights.push(lobbyLight);

    // 4. Stepped Oak Timber Amphitheater Seating in the Central Biophilic Atrium (1000_F_1042698480)
    for (let t = 0; t < 5; t++) {
      const tread = MeshBuilder.CreateBox(
        `AtriumOne_OakAmphitheater_Step_${t}`,
        { width: 6.2 - t * 0.3, height: 0.34, depth: 0.68 },
        scene
      );
      tread.position.set(1.8, 0.17 + t * 0.34, -0.8 - t * 0.68);
      tread.material = cedarMat;
      tread.parent = grp;
      tread.receiveShadows = true;
      tread.metadata = { archType: 'floor', storey: 0, label: `Biophilic Atrium Oak Step ${t + 1}`, bakeable: true };
    }

    // 5. Minimalist Concrete Indoor Tree Planter Islands inside the Atrium (ready for indoor ficus/olive trees!)
    for (const [px, pz, label] of [[-3.6, 1.4, 'West Atrium Tree Planter'], [5.4, 1.4, 'East Atrium Tree Planter']] as const) {
      const island = MeshBuilder.CreateBox(`AtriumOne_Planter_${px}`, { width: 2.6, height: 0.42, depth: 2.4 }, scene);
      island.position.set(px, 0.21, pz);
      island.material = concreteMat;
      island.parent = grp;
      island.receiveShadows = true;
      island.metadata = { archType: 'exterior', label, bakeable: false };
    }

    // 6. Overhead Warm Oak Acoustic Skylight Beams + Linear Architectural Light Strips
    for (let b = 0; b < 5; b++) {
      const bx = -hw + 2.8 + b * ((design.widthM - 5.6) / 4);
      const skyBeam = MeshBuilder.CreateBox(`AtriumOne_OakSkylightBeam_${b}`, { width: 0.32, height: 0.48, depth: design.depthM - 1.2 }, scene);
      skyBeam.position.set(bx, sh * design.storeyCount - 0.32, 0);
      skyBeam.material = cedarMat;
      skyBeam.parent = grp;
      skyBeam.isPickable = false;

      const led = MeshBuilder.CreateBox(`AtriumOne_LinearLED_${b}`, { width: 0.08, height: 0.04, depth: design.depthM - 2.4 }, scene);
      led.position.set(bx, sh * design.storeyCount - 0.58, 0);
      led.material = warmGlowMat;
      led.parent = grp;
      led.isPickable = false;
    }

    // Full-height black anodized entrance portal frame
    const portal = MeshBuilder.CreateBox('AtriumOne_EntrancePortal_Header', { width: 5.4, height: 0.28, depth: 0.45 }, scene);
    portal.position.set(0, 3.3, hd + 0.15);
    portal.material = blackMetalMat;
    portal.parent = grp;
  }
}
