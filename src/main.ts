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
  GizmoManager,
  Node,
  AbstractMesh,
  TransformNode,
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
import { BlenderNavGizmo, OrthoSnapView } from './viewport/BlenderNavGizmo';

type GizmoMode = 'select' | 'move' | 'rotate' | 'scale';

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
  private navGizmo: BlenderNavGizmo;
  private gizmoMgr: GizmoManager;

  private activeResult: GeneratedArchResult | null = null;
  private activeDesign: BlueprintDesign = RESIDENTIAL_3BED_BLUEPRINT;
  private selectedFurniture: PlacedFurnitureItem | null = null;
  private selectedNode: Node | null = null;
  private lockedMeshIds = new Set<number>();

  // Transform & Snap settings
  private gizmoMode: GizmoMode = 'select';
  private snapEnabled = true;
  private snapGridM = 0.25;
  private activeModelCategory = 'All';

  // Interactive viewport state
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
    this.orbitCam.lowerRadiusLimit = 2.5;
    this.orbitCam.upperRadiusLimit = 72;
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
    this.navGizmo = new BlenderNavGizmo(
      document.getElementById('blenderNavGizmo') as HTMLCanvasElement,
      this.orbitCam
    );

    // Industry-standard Babylon.js 3D Transform Gizmos (Move / Rotate / Scale) with Metric Snapping
    this.gizmoMgr = new GizmoManager(this.scene);
    this.gizmoMgr.usePointerToAttachGizmos = false;
    this.gizmoMgr.clearGizmoOnEmptyPointerEvent = false;
    this.setGizmoMode('select');

    // Sync CAD interactive selection & dragging back to 3D viewport + Gizmo + Outliner!
    this.bpOverlay.onSelectFurniture = (item) => {
      this.selectFurnitureItem(item);
    };
    this.bpOverlay.onFurnitureMoved = (item) => {
      this.toast(
        `CAD Snapped "${item.name}" → X: ${item.root.position.x.toFixed(2)}m, Z: ${item.root.position.z.toFixed(2)}m`
      );
    };
    this.navGizmo.onSnapView = (view, isOrtho) => {
      this.switchToOrbit();
      const btn = document.getElementById('btnToggleOrtho');
      if (btn) {
        btn.textContent = isOrtho ? 'Ortho' : 'Persp';
        btn.classList.toggle('active', isOrtho);
      }
      this.toast(`Camera snapped to ${view.toUpperCase()} (${isOrtho ? 'Orthographic' : 'Perspective'})`);
    };

    this.bindSplitSlider();
    this.bindDragAndDrop();
    this.bindViewportPointer();
    this.bindKeyboardShortcuts();
    this.bindUI();
    void this.bootStudio();

    this.engine.runRenderLoop(() => {
      this.tickLoop();
      this.scene.render();
      this.navGizmo.render();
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
    await Promise.all([this.matMgr.loadManifest(), this.sunRig.loadHdriLibrary()]);
    this.renderHdriLibraryUI();
    this.renderMaterialLibraryUI();
    this.renderModelLibraryUI();
    await this.loadBlueprint(RESIDENTIAL_3BED_BLUEPRINT, true);
  }

  private async loadBlueprint(design: BlueprintDesign, stageFurniture: boolean): Promise<void> {
    this.activeDesign = design;
    this.clearSelection();
    this.bakingEngine.resetSteps();

    this.activeResult = this.bpGen.generate(design);
    this.sunRig.syncInteriorLightsForBlueprint(design);
    this.bpGen.setDollhouseMode(this.dollhouseActive);

    const sub = document.getElementById('projectSubtitle');
    if (sub) sub.textContent = `Project: ${design.name} • ${design.subtitle}`;

    if (stageFurniture) {
      if (design.category === 'residential') {
        this.toast('Generating 3-Bed Villa with AAA Luxury Beds, Indoor Plants & Exterior PBR...');
        await this.matMgr.stageDefault3BedFurniture();
      } else {
        this.toast('Generating Corporate Atrium with Executive Boardroom, Workstations & Planters...');
        await this.matMgr.stageCorporateLobbyFurniture();
      }
    } else {
      this.matMgr.clearPlacedFurniture();
    }

    this.renderRoomQuickButtons();
    this.renderOutlinerTree();
    this.refreshGuidedBakingUI();
    this.syncBlueprintOverlayCanvas();

    this.switchToOrbit();
    this.frameSelectionOrScene();
    this.toast(
      `${design.name} ready • Press F to Frame • Q/W/E/R for 3D Gizmos • Click CAD objects to inspect & move!`
    );
  }

  private syncBlueprintOverlayCanvas(): void {
    const stage = document.getElementById('viewportStage');
    const bpCanvas = document.getElementById('blueprintCanvas') as HTMLCanvasElement | null;
    if (stage && bpCanvas) {
      bpCanvas.style.width = `${stage.clientWidth}px`;
      this.bpOverlay.snap = { enabled: this.snapEnabled, gridStepM: this.snapGridM };
      this.bpOverlay.render(this.activeDesign, this.matMgr.placedModels);
    }
  }

  /**
   * Industry-standard `F` to Frame in ALL views (3D Orbit, Orthographic, Walk, AND Technical CAD View)!
   */
  public frameSelectionOrScene(): void {
    // 1. Frame Technical CAD Viewport
    this.bpOverlay.frameSelection();

    // 2. Compute world bounding center & radius of selected object (or entire building!)
    let center = new Vector3(0, 1.8, 0);
    let radius = Math.max(this.activeDesign.widthM, this.activeDesign.depthM) * 1.15;

    if (this.selectedFurniture) {
      this.selectedFurniture.root.computeWorldMatrix(true);
      const b = this.selectedFurniture.root.getHierarchyBoundingVectors(true);
      center = Vector3.Center(b.min, b.max);
      radius = Math.max(3.6, Vector3.Distance(b.min, b.max) * 1.45);
    } else if (this.selectedNode instanceof AbstractMesh) {
      const bi = this.selectedNode.getBoundingInfo().boundingBox;
      center = bi.centerWorld.clone();
      radius = Math.max(4.5, bi.extendSizeWorld.length() * 2.6);
    }

    if (this.scene.activeCamera === this.walkCam) {
      this.walkCam.setTarget(center);
      this.toast(`Framed "${this.getSelectedLabel()}" in Walkthrough Camera`);
    } else {
      this.orbitCam.setTarget(center);
      this.orbitCam.radius = radius;
      if (this.navGizmo.isOrthographic()) {
        this.navGizmo.applyCameraProjection();
      }
      this.toast(`Framed "${this.getSelectedLabel()}" (F) across 3D & CAD Views`);
    }
  }

  private getSelectedLabel(): string {
    if (this.selectedFurniture) return this.selectedFurniture.name;
    if (this.selectedNode instanceof AbstractMesh) {
      return (this.selectedNode.metadata?.label as string) || this.selectedNode.name;
    }
    return this.activeDesign.name;
  }

  /**
   * Configures Babylon.js Move / Rotate / Scale 3D Gizmos with live metric grid & angle snapping!
   */
  private setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    this.measureMode = false;

    this.gizmoMgr.positionGizmoEnabled = mode === 'move';
    this.gizmoMgr.rotationGizmoEnabled = mode === 'rotate';
    this.gizmoMgr.scaleGizmoEnabled = mode === 'scale';

    this.applySnapToGizmos();

    if (this.selectedNode && mode !== 'select') {
      this.gizmoMgr.attachToNode(this.selectedNode);
    } else if (mode === 'select') {
      this.gizmoMgr.attachToNode(null);
    }

    ['Select', 'Move', 'Rotate', 'Scale'].forEach((k) => {
      document.getElementById(`btnGizmo${k}`)?.classList.toggle('active', mode === k.toLowerCase());
    });
    document.getElementById('btnToolMeasure')?.classList.remove('active');
  }

  private applySnapToGizmos(): void {
    const posG = this.gizmoMgr.gizmos.positionGizmo;
    const rotG = this.gizmoMgr.gizmos.rotationGizmo;
    const sclG = this.gizmoMgr.gizmos.scaleGizmo;

    if (posG) {
      posG.snapDistance = this.snapEnabled ? this.snapGridM : 0;
      posG.onDragEndObservable.clear();
      posG.onDragEndObservable.add(() => {
        if (this.selectedFurniture && this.snapEnabled) {
          // Keep furniture cleanly snapped to metric grid & floor surface
          const p = this.selectedFurniture.root.position;
          p.x = Math.round(p.x / this.snapGridM) * this.snapGridM;
          p.z = Math.round(p.z / this.snapGridM) * this.snapGridM;
          p.y = Math.max(0.08, p.y);
        }
        this.syncBlueprintOverlayCanvas();
      });
    }
    if (rotG) {
      rotG.snapDistance = this.snapEnabled ? Math.PI / 12 : 0; // 15° snap
      rotG.onDragEndObservable.clear();
      rotG.onDragEndObservable.add(() => this.syncBlueprintOverlayCanvas());
    }
    if (sclG) {
      sclG.snapDistance = this.snapEnabled ? 0.1 : 0;
      sclG.onDragEndObservable.clear();
      sclG.onDragEndObservable.add(() => this.syncBlueprintOverlayCanvas());
    }
    this.bpOverlay.snap = { enabled: this.snapEnabled, gridStepM: this.snapGridM };
  }

  private selectFurnitureItem(item: PlacedFurnitureItem | null): void {
    this.selectedFurniture = item;
    this.selectedNode = item ? item.root : null;
    this.bpOverlay.setSelectedUid(item ? item.uid : null);

    if (item && !item.locked) {
      if (this.gizmoMode === 'select') {
        this.setGizmoMode('move');
      } else {
        this.gizmoMgr.attachToNode(item.root);
      }
    } else {
      this.gizmoMgr.attachToNode(null);
    }

    this.updateSelectionBar();
    this.renderOutlinerTree();
  }

  private selectArchMesh(mesh: AbstractMesh | null): void {
    this.selectedFurniture = null;
    this.selectedNode = mesh;
    this.bpOverlay.setSelectedUid(null);

    if (mesh && !this.lockedMeshIds.has(mesh.uniqueId) && this.gizmoMode !== 'select') {
      this.gizmoMgr.attachToNode(mesh);
    } else {
      this.gizmoMgr.attachToNode(null);
    }
    this.updateSelectionBar();
    this.renderOutlinerTree();
  }

  private clearSelection(): void {
    this.selectedFurniture = null;
    this.selectedNode = null;
    this.gizmoMgr.attachToNode(null);
    this.bpOverlay.setSelectedUid(null);
    this.updateSelectionBar();
  }

  private renderHdriLibraryUI(): void {
    const grid = document.getElementById('hdriGrid');
    if (!grid) return;
    grid.innerHTML = '';

    for (const h of this.sunRig.hdriLibrary) {
      const card = document.createElement('div');
      card.className = `hdri-card ${h.id === this.sunRig.activeHdriId ? 'active' : ''}`;
      card.innerHTML = `
        <div class="hdri-thumb" style="background-image: url('${h.thumb}'); background-color: #1e293b;"></div>
        <div class="hdri-label">${h.name}</div>
      `;
      card.addEventListener('click', () => {
        this.sunRig.selectHdriById(h.id);
        this.renderHdriLibraryUI();
        this.toast(`Loaded 2K HDRI Haven Sky: ${h.name} (Sun Linked)`);
      });
      grid.appendChild(card);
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
        e.dataTransfer?.setData(
          'application/x-archviz',
          JSON.stringify({ type: 'material', id: mat.id, name: mat.name })
        );
      });
      // Click convenience: apply to currently selected architectural mesh!
      card.addEventListener('click', () => {
        if (this.selectedNode instanceof AbstractMesh) {
          this.matMgr.applyMaterialToMesh(this.selectedNode, mat.id);
          this.toast(`Applied "${mat.name}" to ${this.getSelectedLabel()}`);
        } else {
          this.toast(`Drag "${mat.name}" onto any 3D wall, floor, ceiling, or exterior surface!`);
        }
      });
      grid.appendChild(card);
    }
  }

  private renderModelLibraryUI(): void {
    const grid = document.getElementById('modelGrid');
    if (!grid) return;
    grid.innerHTML = '';

    const filtered = this.matMgr.models.filter(
      (m) => this.activeModelCategory === 'All' || m.category === this.activeModelCategory
    );

    for (const m of filtered) {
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
        e.dataTransfer?.setData(
          'application/x-archviz',
          JSON.stringify({ type: 'model', id: m.id, name: m.name })
        );
      });
      card.addEventListener('click', async () => {
        const spawned = await this.matMgr.spawnLibraryModel(m.id, new Vector3(0, 0.08, 2.2), 0);
        if (spawned) {
          this.selectFurnitureItem(spawned);
          this.syncBlueprintOverlayCanvas();
          this.toast(`Placed ${m.name} — Move with 3D Gizmo [W] or drag on CAD view!`);
        }
      });
      grid.appendChild(card);
    }
  }

  /**
   * Industry-standard hierarchical Scene Outliner (works identically across Technical CAD & 3D Views)
   * with search filter, click-to-select, Frame (🎯), Visibility (👁), and Lock (🔒) controls.
   */
  private renderOutlinerTree(): void {
    const tree = document.getElementById('outlinerTree');
    if (!tree) return;
    const filter = ((document.getElementById('outlinerSearch') as HTMLInputElement)?.value || '')
      .trim()
      .toLowerCase();

    tree.innerHTML = '';

    const archMeshes = this.activeResult ? this.activeResult.root.getChildMeshes() : [];
    const floors = archMeshes.filter((m) => m.metadata?.archType === 'floor');
    const wallsAndShell = archMeshes.filter(
      (m) => m.metadata?.archType === 'wall' || m.metadata?.archType === 'ceiling' || m.metadata?.archType === 'exterior' || m.metadata?.archType === 'joinery'
    );

    const buildGroup = (
      title: string,
      entries: Array<{
        id: string;
        label: string;
        selected: boolean;
        visible: boolean;
        locked: boolean;
        onSelect: () => void;
        onFrame: () => void;
        onToggleVis: () => void;
        onToggleLock: () => void;
      }>
    ) => {
      const matching = entries.filter((e) => !filter || e.label.toLowerCase().includes(filter));
      if (matching.length === 0 && filter) return;

      const grp = document.createElement('div');
      grp.className = 'outliner-group';
      grp.innerHTML = `<div class="outliner-group-head"><span>▾ ${title}</span><span>${matching.length}</span></div>`;
      const body = document.createElement('div');
      body.className = 'outliner-group-items';

      for (const e of matching) {
        const row = document.createElement('div');
        row.className = `outliner-row ${e.selected ? 'selected' : ''}`;
        row.innerHTML = `
          <span class="outliner-label" title="${e.label}">${e.label}</span>
          <div class="outliner-actions">
            <button class="out-act-btn act-frame" title="Frame (F)">🎯</button>
            <button class="out-act-btn act-vis ${e.visible ? '' : 'dim'}" title="Toggle Visibility">${e.visible ? '👁' : '◌'}</button>
            <button class="out-act-btn act-lock ${e.locked ? '' : 'dim'}" title="Lock Transform">${e.locked ? '🔒' : '🔓'}</button>
          </div>
        `;
        row.addEventListener('click', () => e.onSelect());
        row.addEventListener('dblclick', () => {
          e.onSelect();
          e.onFrame();
        });
        row.querySelector('.act-frame')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onSelect();
          e.onFrame();
        });
        row.querySelector('.act-vis')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onToggleVis();
        });
        row.querySelector('.act-lock')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          e.onToggleLock();
        });
        body.appendChild(row);
      }

      grp.appendChild(body);
      tree.appendChild(grp);
    };

    // 1. Furniture, Plants & Corporate Assets
    buildGroup(
      'Furniture, Plants & Corporate',
      this.matMgr.placedModels.map((item) => ({
        id: item.uid,
        label: `${item.name}`,
        selected: this.selectedFurniture?.uid === item.uid,
        visible: item.visible,
        locked: item.locked,
        onSelect: () => this.selectFurnitureItem(item),
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          item.visible = !item.visible;
          item.root.setEnabled(item.visible);
          this.syncBlueprintOverlayCanvas();
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          item.locked = !item.locked;
          if (item.locked && this.selectedFurniture?.uid === item.uid) {
            this.gizmoMgr.attachToNode(null);
          }
          this.renderOutlinerTree();
        },
      }))
    );

    // 2. Rooms & Floors
    buildGroup(
      'Rooms & Floor Slabs',
      floors.map((m) => ({
        id: String(m.uniqueId),
        label: (m.metadata?.label as string) || m.name,
        selected: this.selectedNode === m,
        visible: m.isVisible,
        locked: this.lockedMeshIds.has(m.uniqueId),
        onSelect: () => this.selectArchMesh(m),
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          m.isVisible = !m.isVisible;
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          if (this.lockedMeshIds.has(m.uniqueId)) this.lockedMeshIds.delete(m.uniqueId);
          else this.lockedMeshIds.add(m.uniqueId);
          this.renderOutlinerTree();
        },
      }))
    );

    // 3. Architectural Shell, Joinery & Exterior PBR Site
    buildGroup(
      'Architectural Shell & Exterior',
      wallsAndShell.slice(0, 42).map((m) => ({
        id: String(m.uniqueId),
        label: (m.metadata?.label as string) || m.name,
        selected: this.selectedNode === m,
        visible: m.isVisible,
        locked: this.lockedMeshIds.has(m.uniqueId),
        onSelect: () => this.selectArchMesh(m),
        onFrame: () => this.frameSelectionOrScene(),
        onToggleVis: () => {
          m.isVisible = !m.isVisible;
          this.renderOutlinerTree();
        },
        onToggleLock: () => {
          if (this.lockedMeshIds.has(m.uniqueId)) this.lockedMeshIds.delete(m.uniqueId);
          else this.lockedMeshIds.add(m.uniqueId);
          this.renderOutlinerTree();
        },
      }))
    );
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
    this.toast(`Camera: ${stop.name} (WASD + Mouse Drag • F to Frame)`);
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
      giEl.textContent = this.bakingEngine.isBaked ? '2K HDRI + AAA Baked GI' : '2K HDRI + Sun Rig';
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
    const navDock = document.getElementById('navGizmoDock');
    layer?.classList.toggle('hidden', !enabled);
    divider?.classList.toggle('hidden', !enabled || pct >= 99);
    navDock?.classList.toggle('hidden', enabled && pct >= 99);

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
        this.toast('Drop directly onto a 3D wall, floor, ceiling, or exterior surface!');
        return;
      }

      if (payload.type === 'material') {
        this.matMgr.applyMaterialToMesh(pick.pickedMesh, payload.id);
        this.toast(`Applied PBR Material "${payload.name}" → ${pick.pickedMesh.metadata?.label || pick.pickedMesh.name}`);
      } else if (payload.type === 'model') {
        const pt = pick.pickedPoint.clone();
        if (this.snapEnabled) {
          pt.x = Math.round(pt.x / this.snapGridM) * this.snapGridM;
          pt.z = Math.round(pt.z / this.snapGridM) * this.snapGridM;
        }
        this.toast(`Placing 3D Model "${payload.name}" at 1:1 metric scale...`);
        const placed = await this.matMgr.spawnLibraryModel(payload.id, pt, 0);
        if (placed) {
          this.selectFurnitureItem(placed);
          this.syncBlueprintOverlayCanvas();
          this.toast(`Placed "${payload.name}" at (${pt.x.toFixed(2)}m, ${pt.z.toFixed(2)}m)`);
        }
      }
    });
  }

  private bindViewportPointer(): void {
    this.scene.onPointerObservable.add((info) => {
      if (info.type !== PointerEventTypes.POINTERDOWN || info.event.button !== 0) return;

      const pick = this.scene.pick(this.scene.pointerX, this.scene.pointerY);
      if (!pick || !pick.hit || !pick.pickedPoint || !pick.pickedMesh) {
        this.clearSelection();
        return;
      }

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

      // 1. Check if user clicked a placed Furniture / Plant / Corporate asset
      const uid = pick.pickedMesh.metadata?.furnitureUid as string | undefined;
      if (uid) {
        const item = this.matMgr.placedModels.find((f) => f.uid === uid) || null;
        this.selectFurnitureItem(item);
        return;
      }

      // 2. Otherwise select the architectural mesh itself (walls, floors, islands, exterior — ALL transformable!)
      if (pick.pickedMesh.metadata?.archType) {
        this.selectArchMesh(pick.pickedMesh);
      } else {
        this.clearSelection();
      }
    });
  }

  private bindKeyboardShortcuts(): void {
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        this.frameSelectionOrScene();
      } else if (key === 'q') {
        this.setGizmoMode('select');
      } else if (key === 'w' && this.scene.activeCamera !== this.walkCam) {
        this.setGizmoMode('move');
      } else if (key === 'e' && this.scene.activeCamera !== this.walkCam) {
        this.setGizmoMode('rotate');
      } else if (key === 'r' && this.scene.activeCamera !== this.walkCam) {
        this.setGizmoMode('scale');
      } else if (key === 'delete' || key === 'backspace') {
        if (this.selectedFurniture) {
          this.deleteSelectedFurniture();
        }
      }
    });
  }

  private deleteSelectedFurniture(): void {
    if (!this.selectedFurniture) return;
    for (const m of this.selectedFurniture.meshes) m.dispose();
    this.selectedFurniture.root.dispose();
    this.matMgr.placedModels = this.matMgr.placedModels.filter((x) => x !== this.selectedFurniture);
    this.clearSelection();
    this.syncBlueprintOverlayCanvas();
    this.renderOutlinerTree();
  }

  private updateSelectionBar(): void {
    const bar = document.getElementById('selectionBar');
    const nameEl = document.getElementById('selectedItemName');
    const delBtn = document.getElementById('btnSelDelete');
    if (!this.selectedNode) {
      bar?.classList.add('hidden');
      return;
    }
    bar?.classList.remove('hidden');
    if (nameEl) nameEl.textContent = this.getSelectedLabel();
    if (delBtn) delBtn.classList.toggle('hidden', !this.selectedFurniture);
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
        if (mode === 'blueprint') {
          this.setSplitView(true, 100);
          this.activateLeftTab('outliner');
        } else if (mode === 'split') {
          this.setSplitView(true, 44);
        } else {
          this.setSplitView(false);
        }

        if (mode === 'baking') this.activateLeftTab('baking');
        else if (mode === 'materials') this.activateLeftTab('materials');
        else if (mode === 'walkthrough') this.jumpToRoomStop(0);
      });
    });

    // Left dock tabs
    document.querySelectorAll<HTMLButtonElement>('.dock-tab').forEach((btn) => {
      btn.addEventListener('click', () => this.activateLeftTab(btn.dataset.ltab || 'outliner'));
    });

    // Outliner live filter
    document.getElementById('outlinerSearch')?.addEventListener('input', () => this.renderOutlinerTree());

    // Model category filter pills (All | Living | Bedroom | Plants | Corporate)
    document.querySelectorAll<HTMLButtonElement>('.filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeModelCategory = btn.dataset.cat || 'All';
        this.renderModelLibraryUI();
      });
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
      void this.loadBlueprint(CORPORATE_LOBBY_BLUEPRINT, true);
    });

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

    const customInput = document.getElementById('customModelUploadInput') as HTMLInputElement;
    customInput.addEventListener('change', async () => {
      const f = customInput.files?.[0];
      if (!f) return;
      try {
        const placed = await this.matMgr.importCustomModelFile(f, new Vector3(0, 0.08, 2.5));
        this.selectFurnitureItem(placed);
        this.syncBlueprintOverlayCanvas();
        this.toast(`Imported SketchUp/Chocofur model "${f.name}" — ready to transform!`);
      } catch {
        this.toast(`Could not import ${f.name} — export as .GLB or .OBJ from SketchUp/Blender.`);
      }
      customInput.value = '';
    });

    // Transform Gizmo Buttons (Q / W / E / R)
    document.getElementById('btnGizmoSelect')?.addEventListener('click', () => this.setGizmoMode('select'));
    document.getElementById('btnGizmoMove')?.addEventListener('click', () => this.setGizmoMode('move'));
    document.getElementById('btnGizmoRotate')?.addEventListener('click', () => this.setGizmoMode('rotate'));
    document.getElementById('btnGizmoScale')?.addEventListener('click', () => this.setGizmoMode('scale'));

    // Metric Snapping Controls
    document.getElementById('btnSnapToggle')?.addEventListener('click', () => {
      this.snapEnabled = !this.snapEnabled;
      const btn = document.getElementById('btnSnapToggle');
      if (btn) {
        btn.textContent = this.snapEnabled ? '🧲 Snap: ON' : '🧲 Snap: OFF';
        btn.classList.toggle('active', this.snapEnabled);
      }
      this.applySnapToGizmos();
      this.syncBlueprintOverlayCanvas();
    });

    (document.getElementById('snapGridSelect') as HTMLSelectElement).addEventListener('change', (e) => {
      this.snapGridM = parseFloat((e.target as HTMLSelectElement).value);
      this.applySnapToGizmos();
      this.syncBlueprintOverlayCanvas();
      this.toast(`Metric Grid Snapping set to ${this.snapGridM.toFixed(2)} m`);
    });

    document.getElementById('btnFrameSelection')?.addEventListener('click', () => this.frameSelectionOrScene());

    // Measure & Dollhouse
    document.getElementById('btnToolMeasure')?.addEventListener('click', () => {
      this.measureMode = !this.measureMode;
      this.measureStart = null;
      document.getElementById('btnToolMeasure')?.classList.toggle('active', this.measureMode);
      this.toast(this.measureMode ? '3D Metric Measure Active — Click 2 points in 3D' : 'Measure Tool Off');
    });
    document.getElementById('btnToolDollhouse')?.addEventListener('click', () => {
      this.dollhouseActive = !this.dollhouseActive;
      this.bpGen.setDollhouseMode(this.dollhouseActive);
      document.getElementById('btnToolDollhouse')?.classList.toggle('active', this.dollhouseActive);
      if (this.dollhouseActive) {
        this.switchToOrbit();
        this.orbitCam.beta = 0.56;
        this.orbitCam.radius = 25;
      }
    });

    // Orthographic Quick Snap & Projection Toggle
    document.querySelectorAll<HTMLButtonElement>('.ortho-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = btn.dataset.snap as OrthoSnapView;
        this.navGizmo.snapTo(snap, snap !== 'iso');
      });
    });
    document.getElementById('btnToggleOrtho')?.addEventListener('click', () => {
      this.switchToOrbit();
      const ortho = this.navGizmo.toggleProjection();
      const btn = document.getElementById('btnToggleOrtho');
      if (btn) {
        btn.textContent = ortho ? 'Ortho' : 'Persp';
        btn.classList.toggle('active', ortho);
      }
      this.toast(`Projection switched to ${ortho ? 'Orthographic CAD' : 'Perspective 3D'}`);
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

    // Selection Quick Bar
    document.getElementById('btnSelFocus')?.addEventListener('click', () => this.frameSelectionOrScene());
    document.getElementById('btnSelRotL')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.rotation.y -= Math.PI / 12;
        this.syncBlueprintOverlayCanvas();
      }
    });
    document.getElementById('btnSelRotR')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) {
        target.rotation.y += Math.PI / 12;
        this.syncBlueprintOverlayCanvas();
      }
    });
    document.getElementById('btnSelScaleUp')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) target.scaling.scaleInPlace(1.1);
    });
    document.getElementById('btnSelScaleDown')?.addEventListener('click', () => {
      const target = this.selectedFurniture ? this.selectedFurniture.root : (this.selectedNode as TransformNode | null);
      if (target) target.scaling.scaleInPlace(0.9);
    });
    document.getElementById('btnSelDelete')?.addEventListener('click', () => this.deleteSelectedFurniture());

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

    // Right Panel: Sun Compass & Lighting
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
        this.renderHdriLibraryUI();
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
    ['outliner', 'materials', 'models', 'baking'].forEach((id) => {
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
