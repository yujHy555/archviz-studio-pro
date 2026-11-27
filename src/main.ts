import './style.css';
import {
  Engine,
  Scene,
  ArcRotateCamera,
  FreeCamera,
  Vector3,
  PointerEventTypes,
  MeshBuilder,
  LinesMesh,
  Color3,
} from '@babylonjs/core';
import {
  BlueprintDesign,
  RESIDENTIAL_3BED_BLUEPRINT,
  CORPORATE_LOBBY_BLUEPRINT,
} from './blueprint/BlueprintSchema';
import { BlueprintGenerator, GeneratedArchResult } from './blueprint/BlueprintGenerator';
import { parseDxfFloorplan } from './blueprint/CadSketchupImporter';
import { AssetMaterialManager, PlacedFurnitureItem } from './library/AssetMaterialManager';
import { HdriSunRig, LightingPresetId } from './lighting/HdriSunRig';
import { GuidedBakingEngine } from './baking/GuidedBakingEngine';
import { BlueprintOverlayRenderer } from './viewport/BlueprintOverlayRenderer';

class ArchvizStudioProApp {
  private engine: Engine;
  private scene: Scene;
  private canvas: HTMLCanvasElement;
  private orbitCam: ArcRotateCamera;
  private walkCam: FreeCamera;

  private sunRig: HdriSunRig;
  private matMgr: AssetMaterialManager;
  private bpGen: BlueprintGenerator;
  private bakingEngine: GuidedBakingEngine;
  private bpOverlay: BlueprintOverlayRenderer;

  private activeResult: GeneratedArchResult | null = null;
  private activeDesign: BlueprintDesign = RESIDENTIAL_3BED_BLUEPRINT;
  private selectedFurniture: PlacedFurnitureItem | null = null;

  // Interactive modes
  private splitViewEnabled = true;
  private splitPct = 44;
  private dollhouseActive = false;
  private measureMode = false;
  private measureStart: Vector3 | null = null;
  private measureLine: LinesMesh | null = null;
  private autoTourPlaying = false;
  private tourTime = 0;

  constructor() {
    this.canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
    this.engine = new Engine(this.canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);

    this.orbitCam = new ArcRotateCamera(
      'studioOrbitCam',
      -Math.PI * 0.34,
      Math.PI * 0.36,
      24,
      new Vector3(0, 1.8, 0),
      this.scene
    );
    this.orbitCam.attachControl(this.canvas, true);
    this.orbitCam.lowerRadiusLimit = 3.0;
    this.orbitCam.upperRadiusLimit = 68;
    this.orbitCam.wheelDeltaPercentage = 0.06;
    this.orbitCam.minZ = 0.1;

    this.walkCam = new FreeCamera('studioWalkCam', new Vector3(-5.8, 1.68, 0.8), this.scene);
    this.walkCam.speed = 0.25;
    this.walkCam.inertia = 0.72;
    this.walkCam.angularSensibility = 2600;
    this.walkCam.minZ = 0.1;
    this.walkCam.keysUp = [87, 38];
    this.walkCam.keysDown = [83, 40];
    this.walkCam.keysLeft = [65, 37];
    this.walkCam.keysRight = [68, 39];

    this.scene.activeCamera = this.orbitCam;

    this.sunRig = new HdriSunRig(this.scene);
    this.sunRig.initPostProcessing([this.orbitCam, this.walkCam]);

    this.matMgr = new AssetMaterialManager(this.scene, this.sunRig.shadowGen);
    this.bpGen = new BlueprintGenerator(this.scene, this.sunRig.shadowGen, this.matMgr);
    this.bakingEngine = new GuidedBakingEngine(this.scene);
    this.bpOverlay = new BlueprintOverlayRenderer(
      document.getElementById('blueprintCanvas') as HTMLCanvasElement
    );

    this.bindSplitSlider();
    this.bindDragAndDrop();
    this.bindViewportPointer();
    this.bindUI();
    void this.bootStudio();

    this.engine.runRenderLoop(() => {
      this.tickLoop();
      this.scene.render();
    });

    window.addEventListener('resize', () => {
      this.engine.resize();
      this.syncBlueprintOverlayCanvas();
    });
    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        this.engine.resize();
        this.syncBlueprintOverlayCanvas();
      }, 180);
    });
  }

  private toast(msg: string): void {
    const el = document.getElementById('viewportToast');
    if (el) el.textContent = msg;
  }

  private async bootStudio(): Promise<void> {
    await this.matMgr.loadManifest();
    this.renderMaterialLibraryUI();
    this.renderModelLibraryUI();
    await this.loadBlueprint(RESIDENTIAL_3BED_BLUEPRINT, true);
  }

  private async loadBlueprint(design: BlueprintDesign, stageFurniture: boolean): Promise<void> {
    this.activeDesign = design;
    this.selectedFurniture = null;
    this.updateSelectionBar();
    this.bakingEngine.resetSteps();

    this.activeResult = this.bpGen.generate(design);
    this.sunRig.syncInteriorLightsForBlueprint(design);
    this.bpGen.setDollhouseMode(this.dollhouseActive);

    const sub = document.getElementById('projectSubtitle');
    if (sub) sub.textContent = `Project: ${design.name} • ${design.subtitle}`;

    if (stageFurniture && design.category === 'residential') {
      this.toast('Generating 3-Bedroom Villa & staging CC0 photorealistic furniture...');
      await this.matMgr.stageDefault3BedFurniture();
    } else if (!stageFurniture) {
      this.matMgr.clearPlacedFurniture();
    }

    this.renderRoomQuickButtons();
    this.refreshGuidedBakingUI();
    this.syncBlueprintOverlayCanvas();

    // Frame the hero interior Great Room view cleanly
    this.jumpToRoomStop(0);
    this.toast(`${design.name} generated (1:1 Metric • UV2 Ready) — Follow Guided Step 1 or click ⚡ Auto-Bake AAA GI!`);
  }

  private syncBlueprintOverlayCanvas(): void {
    const stage = document.getElementById('viewportStage');
    const bpCanvas = document.getElementById('blueprintCanvas') as HTMLCanvasElement | null;
    if (stage && bpCanvas) {
      bpCanvas.style.width = `${stage.clientWidth}px`;
      this.bpOverlay.render(this.activeDesign, this.matMgr.placedModels);
    }
  }

  private renderMaterialLibraryUI(): void {
    const grid = document.getElementById('materialGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const mat of this.matMgr.materials) {
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.draggable = true;
      card.dataset.dragType = 'material';
      card.dataset.assetId = mat.id;
      const bgStyle = mat.diffuse
        ? `background-image: url('${mat.diffuse}')`
        : `background-color: ${mat.swatchColor}`;
      card.innerHTML = `
        <div class="asset-thumb" style="${bgStyle}">
          <span class="asset-cat">${mat.category}</span>
        </div>
        <div class="asset-meta">
          <div class="asset-title">${mat.name}</div>
        </div>
      `;
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('application/x-archviz', JSON.stringify({ type: 'material', id: mat.id, name: mat.name }));
      });
      grid.appendChild(card);
    }
  }

  private renderModelLibraryUI(): void {
    const grid = document.getElementById('modelGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const m of this.matMgr.models) {
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.draggable = true;
      card.innerHTML = `
        <div class="asset-thumb" style="background-image: url('${m.thumb}'); background-color: #202938;">
          <span class="asset-cat">${m.category}</span>
        </div>
        <div class="asset-meta">
          <div class="asset-title">${m.name}</div>
        </div>
      `;
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('application/x-archviz', JSON.stringify({ type: 'model', id: m.id, name: m.name }));
      });
      // Click-to-place convenience for touchscreens / fast testing
      card.addEventListener('click', async () => {
        const spawned = await this.matMgr.spawnLibraryModel(m.id, new Vector3(0, 0.08, 2.2), 0);
        if (spawned) {
          this.selectedFurniture = spawned;
          this.updateSelectionBar();
          this.syncBlueprintOverlayCanvas();
          this.toast(`Placed ${m.name} into Great Room — Click to rotate/scale or drag new models onto any floor!`);
        }
      });
      grid.appendChild(card);
    }
  }

  private renderRoomQuickButtons(): void {
    const wrap = document.getElementById('roomQuickButtons');
    if (!wrap) return;
    wrap.innerHTML = '';
    this.activeDesign.tourStops.forEach((stop, idx) => {
      const btn = document.createElement('button');
      btn.className = 'cam-btn';
      btn.textContent = stop.name;
      btn.addEventListener('click', () => {
        this.autoTourPlaying = false;
        this.jumpToRoomStop(idx);
      });
      wrap.appendChild(btn);
    });
  }

  private jumpToRoomStop(idx: number): void {
    const stop = this.activeDesign.tourStops[idx];
    if (!stop) return;
    this.orbitCam.detachControl();
    this.scene.activeCamera = this.walkCam;
    this.walkCam.attachControl(this.canvas, true);
    this.walkCam.position.set(stop.pos[0], stop.pos[1], stop.pos[2]);
    this.walkCam.setTarget(new Vector3(stop.look[0], stop.look[1], stop.look[2]));
    document.getElementById('btnCamWalk')?.classList.add('active');
    document.getElementById('btnCamOrbit')?.classList.remove('active');
    this.toast(`Camera: ${stop.name} (WASD + Mouse Drag to explore)`);
  }

  private refreshGuidedBakingUI(): void {
    const next = this.bakingEngine.getNextRecommendedStep();
    const doneCount = this.bakingEngine.steps.filter((s) => s.done).length;

    const countEl = document.getElementById('guidedStepCount');
    const titleEl = document.getElementById('guidedNextTitle');
    const descEl = document.getElementById('guidedNextDesc');
    const btnEl = document.getElementById('btnGuidedNextAction');
    const giEl = document.getElementById('giStatusLabel');

    if (countEl) countEl.textContent = `Step ${Math.min(5, doneCount + 1)} / 5`;
    if (titleEl) titleEl.textContent = next.title;
    if (descEl) descEl.textContent = next.detail;
    if (btnEl) {
      btnEl.textContent = doneCount === 5 ? '✓ All Steps Complete — Export Again' : `▶ Complete Step ${next.step} Now`;
    }
    if (giEl) {
      giEl.textContent = this.bakingEngine.isBaked ? 'HDRI + AAA Baked GI' : 'HDRI + Sun Rig';
    }

    const list = document.getElementById('bakeStepsList');
    if (!list) return;
    list.innerHTML = '';
    for (const s of this.bakingEngine.steps) {
      const div = document.createElement('div');
      div.className = `bake-step-item ${s.done ? 'done' : ''}`;
      div.innerHTML = `
        <div class="bake-step-row">
          <span>${s.title}</span>
          <span>${s.done ? '✓' : '○'}</span>
        </div>
        <div class="bake-step-detail">${s.detail}</div>
      `;
      div.addEventListener('click', () => void this.executeBakingStep(s.step));
      list.appendChild(div);
    }
  }

  private async executeBakingStep(stepNum: number): Promise<void> {
    if (!this.activeResult) return;
    const meshes = this.activeResult.bakeableMeshes;
    const progWrap = document.getElementById('bakeProgressWrap');
    const progTxt = document.getElementById('bakeProgressText');
    const progFill = document.getElementById('bakeProgressFill');

    if (stepNum === 1) {
      this.toast(this.bakingEngine.step1VerifyGeometry(meshes, this.activeDesign));
    } else if (stepNum === 2) {
      this.toast(this.bakingEngine.step2PackUv2(meshes));
    } else if (stepNum === 3) {
      this.toast(this.bakingEngine.step3CalibrateProbes(meshes));
    } else if (stepNum === 4) {
      progWrap?.classList.remove('hidden');
      const msg = await this.bakingEngine.step4BakeLighting(meshes, this.activeDesign, (pct, lbl) => {
        if (progTxt) progTxt.textContent = lbl;
        if (progFill) progFill.style.width = `${pct}%`;
      });
      setTimeout(() => progWrap?.classList.add('hidden'), 1200);
      this.toast(msg);
    } else if (stepNum === 5) {
      this.toast('Packaging 1:1 metric .GLB + Steyn City interactive manifest...');
      const msg = await this.bakingEngine.step5ExportForSteynCity(
        this.activeResult.root,
        this.matMgr.furnitureParent,
        this.activeDesign
      );
      this.toast(msg);
    }
    this.refreshGuidedBakingUI();
  }

  private bindSplitSlider(): void {
    const stage = document.getElementById('viewportStage') as HTMLElement;
    const divider = document.getElementById('splitDivider') as HTMLElement;
    let dragging = false;

    const applyPct = (pct: number) => {
      this.splitPct = Math.max(0, Math.min(100, pct));
      const layer = document.getElementById('blueprintSplitLayer');
      if (layer) layer.style.width = `${this.splitPct}%`;
      divider.style.left = `${this.splitPct}%`;
    };

    divider.addEventListener('pointerdown', (e) => {
      dragging = true;
      divider.setPointerCapture(e.pointerId);
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = stage.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      applyPct(pct);
    });
    window.addEventListener('pointerup', () => {
      dragging = false;
    });
  }

  private setSplitView(enabled: boolean, pct = 44): void {
    this.splitViewEnabled = enabled;
    const layer = document.getElementById('blueprintSplitLayer');
    const divider = document.getElementById('splitDivider');
    layer?.classList.toggle('hidden', !enabled);
    divider?.classList.toggle('hidden', !enabled);
    if (enabled && layer && divider) {
      this.splitPct = pct;
      layer.style.width = `${pct}%`;
      divider.style.left = `${pct}%`;
      this.syncBlueprintOverlayCanvas();
    }
  }

  private bindDragAndDrop(): void {
    const stage = document.getElementById('viewportStage') as HTMLElement;
    const dropInd = document.getElementById('dropIndicator') as HTMLElement;

    stage.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropInd.classList.remove('hidden');
    });
    stage.addEventListener('dragleave', () => {
      dropInd.classList.add('hidden');
    });
    stage.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropInd.classList.add('hidden');
      const raw = e.dataTransfer?.getData('application/x-archviz');
      if (!raw) return;

      const payload = JSON.parse(raw) as { type: 'material' | 'model'; id: string; name: string };
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const pick = this.scene.pick(px, py);

      if (!pick || !pick.hit || !pick.pickedMesh || !pick.pickedPoint) {
        this.toast('Drop directly onto a 3D wall, floor, ceiling, or room surface!');
        return;
      }

      if (payload.type === 'material') {
        this.matMgr.applyMaterialToMesh(pick.pickedMesh, payload.id);
        this.toast(`Applied PBR Material "${payload.name}" → ${pick.pickedMesh.metadata?.label || pick.pickedMesh.name}`);
      } else if (payload.type === 'model') {
        this.toast(`Placing 3D Model "${payload.name}" at 1:1 metric scale...`);
        const placed = await this.matMgr.spawnLibraryModel(payload.id, pick.pickedPoint, 0);
        if (placed) {
          this.selectedFurniture = placed;
          this.updateSelectionBar();
          this.syncBlueprintOverlayCanvas();
          this.toast(`Placed "${payload.name}" at (${pick.pickedPoint.x.toFixed(1)}m, ${pick.pickedPoint.z.toFixed(1)}m)`);
        }
      }
    });
  }

  private bindViewportPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0) return;

      const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
      if (!pick || !pick.hit || !pick.pickedPoint) return;

      // 3D Metric Measure Tool
      if (this.measureMode) {
        if (!this.measureStart) {
          this.measureStart = pick.pickedPoint.clone();
          this.toast('Measure: Click second 3D point to calculate exact metric distance...');
        } else {
          const dist = Vector3.Distance(this.measureStart, pick.pickedPoint);
          if (this.measureLine) this.measureLine.dispose();
          this.measureLine = MeshBuilder.CreateLines(
            'measureLine',
            { points: [this.measureStart, pick.pickedPoint] },
            this.scene
          );
          this.measureLine.color = new Color3(0.22, 0.78, 1.0);
          this.toast(`Measured Distance: ${dist.toFixed(2)} meters (1:1 Metric)`);
          this.measureStart = null;
        }
        return;
      }

      // Select placed furniture for quick Rotate / Scale / Delete
      const uid = pick.pickedMesh?.metadata?.furnitureUid as string | undefined;
      if (uid) {
        this.selectedFurniture = this.matMgr.placedModels.find((f) => f.uid === uid) || null;
        this.updateSelectionBar();
      } else {
        this.selectedFurniture = null;
        this.updateSelectionBar();
      }
    });
  }

  private updateSelectionBar(): void {
    const bar = document.getElementById('selectionBar');
    const nameEl = document.getElementById('selectedItemName');
    if (!this.selectedFurniture) {
      bar?.classList.add('hidden');
      return;
    }
    bar?.classList.remove('hidden');
    if (nameEl) nameEl.textContent = this.selectedFurniture.name;
  }

  private tickLoop(): void {
    const fpsEl = document.getElementById('fpsReadout');
    if (fpsEl) fpsEl.textContent = `${Math.round(this.engine.getFps())} FPS`;

    if (this.autoTourPlaying && this.activeDesign.tourStops.length >= 2) {
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
      this.tourTime += dt * 0.14;
      const stops = this.activeDesign.tourStops;
      const t = this.tourTime % stops.length;
      const i0 = Math.floor(t);
      const i1 = (i0 + 1) % stops.length;
      const f = t - i0;
      const s = f * f * (3 - 2 * f);

      const p0 = Vector3.FromArray(stops[i0].pos);
      const p1 = Vector3.FromArray(stops[i1].pos);
      const l0 = Vector3.FromArray(stops[i0].look);
      const l1 = Vector3.FromArray(stops[i1].look);

      this.walkCam.position.copyFrom(Vector3.Lerp(p0, p1, s));
      this.walkCam.setTarget(Vector3.Lerp(l0, l1, s));
    }
  }

  private bindUI(): void {
    // Workflow mode tabs
    document.querySelectorAll<HTMLButtonElement>('.wf-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.wf-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.dataset.mode;
        if (mode === 'blueprint') this.setSplitView(true, 100);
        else if (mode === 'split') this.setSplitView(true, 44);
        else this.setSplitView(false);

        if (mode === 'baking') this.activateLeftTab('baking');
        else if (mode === 'materials') this.activateLeftTab('materials');
        else if (mode === 'walkthrough') this.jumpToRoomStop(0);
      });
    });

    // Left dock tabs
    document.querySelectorAll<HTMLButtonElement>('.dock-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.activateLeftTab(btn.dataset.ltab || 'materials'));
    });

    // Blueprint presets & CAD / SketchUp importers
    document.getElementById('btnLoad3Bed')?.addEventListener('click', () => {
      document.getElementById('btnLoad3Bed')?.classList.add('active');
      document.getElementById('btnLoadCorporate')?.classList.remove('active');
      void this.loadBlueprint(RESIDENTIAL_3BED_BLUEPRINT, true);
    });
    document.getElementById('btnLoadCorporate')?.addEventListener('click', () => {
      document.getElementById('btnLoadCorporate')?.classList.add('active');
      document.getElementById('btnLoad3Bed')?.classList.remove('active');
      void this.loadBlueprint(CORPORATE_LOBBY_BLUEPRINT, false);
    });

    // CAD .DXF floorplan upload -> automatic 3D extrusion!
    const dxfInput = document.getElementById('dxfUploadInput') as HTMLInputElement;
    dxfInput.addEventListener('change', async () => {
      const f = dxfInput.files?.[0];
      if (!f) return;
      try {
        const text = await f.text();
        const cadDesign = parseDxfFloorplan(text, f.name);
        await this.loadBlueprint(cadDesign, false);
        this.toast(`CAD Floorplan "${f.name}" extruded to 3D (UV2 Bake-Ready)!`);
      } catch (err: any) {
        this.toast(`CAD DXF Error: ${err?.message || 'Invalid ASCII DXF'}`);
      }
      dxfInput.value = '';
    });

    // Custom SketchUp / Chocofur / Blender .GLB / .OBJ import
    const customInput = document.getElementById('customModelUploadInput') as HTMLInputElement;
    customInput.addEventListener('change', async () => {
      const f = customInput.files?.[0];
      if (!f) return;
      try {
        const placed = await this.matMgr.importCustomModelFile(f, new Vector3(0, 0.08, 2.5));
        this.selectedFurniture = placed;
        this.updateSelectionBar();
        this.syncBlueprintOverlayCanvas();
        this.toast(`Imported SketchUp/Chocofur model "${f.name}" into scene!`);
      } catch (err) {
        this.toast(`Could not import ${f.name} — export as .GLB or .OBJ from SketchUp/Blender.`);
      }
      customInput.value = '';
    });

    // Tools: Select / Measure / Dollhouse / Auto-Bake
    document.getElementById('btnToolSelect')?.addEventListener('click', () => {
      this.measureMode = false;
      document.getElementById('btnToolSelect')?.classList.add('active');
      document.getElementById('btnToolMeasure')?.classList.remove('active');
    });
    document.getElementById('btnToolMeasure')?.addEventListener('click', () => {
      this.measureMode = !this.measureMode;
      this.measureStart = null;
      document.getElementById('btnToolMeasure')?.classList.toggle('active', this.measureMode);
      document.getElementById('btnToolSelect')?.classList.toggle('active', !this.measureMode);
      this.toast(this.measureMode ? '3D Metric Measure Active — Click 2 points in the scene' : 'Select Tool Active');
    });
    document.getElementById('btnToolDollhouse')?.addEventListener('click', () => {
      this.dollhouseActive = !this.dollhouseActive;
      this.bpGen.setDollhouseMode(this.dollhouseActive);
      document.getElementById('btnToolDollhouse')?.classList.toggle('active', this.dollhouseActive);
      if (this.dollhouseActive) {
        this.switchToOrbit();
        this.orbitCam.beta = 0.58;
        this.orbitCam.radius = 25;
      }
    });

    // Guided Baking buttons
    document.getElementById('btnGuidedNextAction')?.addEventListener('click', () => {
      const next = this.bakingEngine.getNextRecommendedStep();
      void this.executeBakingStep(next.step);
    });
    const runFullBake = async () => {
      this.activateLeftTab('baking');
      await this.executeBakingStep(4);
    };
    document.getElementById('btnRunFullAutoBake')?.addEventListener('click', () => void runFullBake());
    document.getElementById('btnAutoBakeAll')?.addEventListener('click', () => void runFullBake());

    // Export for Steyn City Estates
    document.getElementById('btnExportSteynCity')?.addEventListener('click', () => {
      void this.executeBakingStep(5);
    });

    // Selection transform controls
    document.getElementById('btnSelRotL')?.addEventListener('click', () => {
      if (this.selectedFurniture) this.selectedFurniture.root.rotation.y -= Math.PI / 4;
    });
    document.getElementById('btnSelRotR')?.addEventListener('click', () => {
      if (this.selectedFurniture) this.selectedFurniture.root.rotation.y += Math.PI / 4;
    });
    document.getElementById('btnSelScaleUp')?.addEventListener('click', () => {
      if (this.selectedFurniture) this.selectedFurniture.root.scaling.scaleInPlace(1.1);
    });
    document.getElementById('btnSelScaleDown')?.addEventListener('click', () => {
      if (this.selectedFurniture) this.selectedFurniture.root.scaling.scaleInPlace(0.9);
    });
    document.getElementById('btnSelDelete')?.addEventListener('click', () => {
      if (!this.selectedFurniture) return;
      for (const m of this.selectedFurniture.meshes) m.dispose();
      this.selectedFurniture.root.dispose();
      this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== this.selectedFurniture);
      this.selectedFurniture = null;
      this.updateSelectionBar();
      this.syncBlueprintOverlayCanvas();
    });

    // Bottom Camera Controls
    document.getElementById('btnCamOrbit')?.addEventListener('click', () => this.switchToOrbit());
    document.getElementById('btnCamWalk')?.addEventListener('click', () => {
      this.autoTourPlaying = false;
      this.jumpToRoomStop(0);
    });
    document.getElementById('btnTourPlayPause')?.addEventListener('click', () => {
      this.autoTourPlaying = !this.autoTourPlaying;
      if (this.autoTourPlaying) {
        this.setSplitView(false);
        this.orbitCam.detachControl();
        this.scene.activeCamera = this.walkCam;
        this.walkCam.attachControl(this.canvas, true);
      }
      const btn = document.getElementById('btnTourPlayPause');
      if (btn) btn.textContent = this.autoTourPlaying ? '⏸ Pause Tour' : '▶ Auto Tour';
    });

    // Right Panel: Lighting Presets & Sun Compass
    const updateDialVisual = (hour: number) => {
      const h = Math.floor(hour);
      const m = Math.round((hour - h) * 60);
      const tEl = document.getElementById('sunDialTime');
      if (tEl) tEl.textContent = `${String(h).padStart(2, '0')}:${String(m === 60 ? 0 : m).padStart(2, '0')}`;
      const arm = document.getElementById('sunDialArm');
      if (arm) {
        const deg = ((hour - 6) / 14.5) * 260 - 130;
        arm.style.transform = `rotate(${deg}deg)`;
      }
    };

    document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.sunRig.applyPreset(btn.dataset.preset as LightingPresetId);
        (document.getElementById('timeOfDaySlider') as HTMLInputElement).value = String(this.sunRig.timeHour);
        updateDialVisual(this.sunRig.timeHour);
      });
    });

    const todSlider = document.getElementById('timeOfDaySlider') as HTMLInputElement;
    todSlider.addEventListener('input', () => {
      this.sunRig.timeHour = parseFloat(todSlider.value);
      updateDialVisual(this.sunRig.timeHour);
      this.sunRig.updateSunAndHdri();
    });

    const bindRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const el = document.getElementById(id) as HTMLInputElement;
      const vEl = document.getElementById(valId);
      el.addEventListener('input', () => {
        const v = parseFloat(el.value);
        if (vEl) vEl.textContent = fmt(v);
        apply(v);
      });
    };

    bindRange('slSunInt', 'valSunInt', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.sunRig.sunIntensityScale = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slSkyExp', 'valSkyExp', (v) => `${v.toFixed(2)} EV`, (v) => {
      this.sunRig.skyExposure = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slColorTemp', 'valColorTemp', (v) => `${Math.round(v)}K`, (v) => {
      this.sunRig.colorTempK = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slLumens', 'valLumens', (v) => `${Math.round(v * 100)}%`, (v) => {
      this.sunRig.interiorLumensScale = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slBounce', 'valBounce', (v) => `${v.toFixed(2)}×`, (v) => {
      this.sunRig.indirectBounce = v;
      this.sunRig.updateSunAndHdri();
    });
    bindRange('slLens', 'valLens', (v) => `${Math.round(v)} mm`, (v) => {
      const fovRad = 2 * Math.atan(24 / (2 * v));
      this.walkCam.fov = fovRad;
      this.orbitCam.fov = fovRad;
    });
    bindRange('slExp', 'valExp', (v) => `${v.toFixed(2)} EV`, (v) => {
      this.sunRig.setExposureEV(v);
    });

    (document.getElementById('togBakedGi') as HTMLInputElement).addEventListener('change', (e) => {
      if (this.activeResult) {
        this.bakingEngine.setBakedGiVisible(
          (e.target as HTMLInputElement).checked,
          this.activeResult.bakeableMeshes
        );
      }
    });
    (document.getElementById('togShadows') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.setSoftShadows((e.target as HTMLInputElement).checked);
    });
    (document.getElementById('togDof') as HTMLInputElement).addEventListener('change', (e) => {
      this.sunRig.setDepthOfField((e.target as HTMLInputElement).checked);
    });
  }

  private activateLeftTab(tabName: string): void {
    document.querySelectorAll('.dock-tab').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.ltab === tabName);
    });
    ['materials', 'models', 'baking'].forEach((id) => {
      document.getElementById(`ltab-${id}`)?.classList.toggle('hidden', id !== tabName);
    });
  }

  private switchToOrbit(): void {
    this.autoTourPlaying = false;
    this.walkCam.detachControl();
    this.scene.activeCamera = this.orbitCam;
    this.orbitCam.attachControl(this.canvas, true);
    document.getElementById('btnCamOrbit')?.classList.add('active');
    document.getElementById('btnCamWalk')?.classList.remove('active');
  }
}

new ArchvizStudioProApp();
