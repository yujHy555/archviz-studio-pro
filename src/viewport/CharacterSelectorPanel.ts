import {
  Engine,
  Scene,
  ArcRotateCamera,
  Vector3,
  Color3,
  Color4,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  MeshBuilder,
  PBRMaterial,
  SceneLoader,
  TransformNode,
  AnimationGroup,
  AbstractMesh,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { BlenderNavGizmo } from './BlenderNavGizmo';

export interface CharacterSpec {
  id: string;
  name: string;
  subtitle: string;
  rootUrl: string;
  fileName: string;
  heightM: number;
  facingOffsetRad?: number;
}

export const CHARACTER_ROSTER: CharacterSpec[] = [
  {
    id: 'man_01',
    name: 'Alex — Casual Archviz',
    subtitle: 'Mixamo Rig • 65 Bones • Idle & Walk • 2K Diffuse',
    rootUrl: '/assets/characters/',
    fileName: 'man_01.glb',
    heightM: 1.82,
    facingOffsetRad: 0,
  },
];

/**
 * Interactive 3D Character Selector Tab with Studio Turntable, Mixamo Idle/Walk Preview,
 * and embedded Blender-style 3D Navigation Gizmo!
 */
export class CharacterSelectorPanel {
  private canvas: HTMLCanvasElement;
  private gizmoCanvas: HTMLCanvasElement;
  private rosterEl: HTMLElement;
  private statusEl: HTMLElement;
  private useBtn: HTMLButtonElement;
  private animToggleBtn: HTMLButtonElement;
  private spinToggleBtn: HTMLButtonElement;

  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private camera: ArcRotateCamera | null = null;
  private navGizmo: BlenderNavGizmo | null = null;
  private shadowGen: ShadowGenerator | null = null;
  private turntableRoot: TransformNode | null = null;
  private loadedCharRoot: TransformNode | null = null;
  private loadedMeshes: AbstractMesh[] = [];
  private animGroups: AnimationGroup[] = [];

  private visible = false;
  private spinning = true;
  private previewAnim: 'Idle' | 'Walk' = 'Idle';
  public selectedChar: CharacterSpec = CHARACTER_ROSTER[0];
  public playerTourActive = false;

  public onUsePlayerForTour?: (spec: CharacterSpec, active: boolean) => void;

  constructor(container: HTMLElement) {
    this.canvas = container.querySelector('#charTurntableCanvas') as HTMLCanvasElement;
    this.gizmoCanvas = container.querySelector('#charNavGizmo') as HTMLCanvasElement;
    this.rosterEl = container.querySelector('#charRosterList') as HTMLElement;
    this.statusEl = container.querySelector('#charPreviewStatus') as HTMLElement;
    this.useBtn = container.querySelector('#btnUsePlayerForTour') as HTMLButtonElement;
    this.animToggleBtn = container.querySelector('#btnCharPreviewAnim') as HTMLButtonElement;
    this.spinToggleBtn = container.querySelector('#btnCharSpinToggle') as HTMLButtonElement;

    this.renderRoster();

    this.useBtn?.addEventListener('click', () => {
      this.playerTourActive = !this.playerTourActive;
      this.syncUseButtonUI();
      this.onUsePlayerForTour?.(this.selectedChar, this.playerTourActive);
    });

    this.animToggleBtn?.addEventListener('click', () => {
      this.previewAnim = this.previewAnim === 'Idle' ? 'Walk' : 'Idle';
      this.animToggleBtn.textContent = this.previewAnim === 'Idle' ? '🚶 Preview Walk' : '🧍 Preview Idle';
      this.playPreviewAnimation(this.previewAnim);
    });

    this.spinToggleBtn?.addEventListener('click', () => {
      this.spinning = !this.spinning;
      this.spinToggleBtn.classList.toggle('active', this.spinning);
      this.spinToggleBtn.textContent = this.spinning ? '⟳ Turntable: ON' : '⟳ Turntable: OFF';
    });
  }

  public setPlayerTourActive(active: boolean): void {
    this.playerTourActive = active;
    this.syncUseButtonUI();
  }

  private syncUseButtonUI(): void {
    if (!this.useBtn) return;
    this.useBtn.classList.toggle('active-player', this.playerTourActive);
    this.useBtn.textContent = this.playerTourActive
      ? '✓ Player Active in Walkthrough (Click to Exit)'
      : '🎮 Use Player for Walkthrough Tour';
  }

  private renderRoster(): void {
    if (!this.rosterEl) return;
    this.rosterEl.innerHTML = '';
    for (const c of CHARACTER_ROSTER) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `char-card ${c.id === this.selectedChar.id ? 'active' : ''}`;
      card.innerHTML = `
        <div class="char-avatar-badge">🧑</div>
        <div class="char-card-info">
          <strong>${c.name}</strong>
          <span>${c.subtitle}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.selectedChar = c;
        this.renderRoster();
        void this.loadCharacterOnTurntable(c);
        if (this.playerTourActive) {
          this.onUsePlayerForTour?.(c, true);
        }
      });
      this.rosterEl.appendChild(card);
    }
  }

  public setVisible(v: boolean): void {
    this.visible = v;
    if (v) {
      this.ensureInitialized();
      setTimeout(() => {
        this.engine?.resize();
      }, 30);
    }
  }

  public resize(): void {
    if (this.visible && this.engine) {
      this.engine.resize();
    }
  }

  private ensureInitialized(): void {
    if (this.engine && this.scene) return;

    this.engine = new Engine(this.canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      antialias: true,
      powerPreference: 'high-performance',
    });

    const scene = new Scene(this.engine);
    scene.clearColor = new Color4(0.055, 0.08, 0.125, 1.0);
    this.scene = scene;

    const cam = new ArcRotateCamera(
      'charStudioCam',
      -Math.PI * 0.5,
      Math.PI * 0.45,
      3.15,
      new Vector3(0, 0.96, 0),
      scene
    );
    cam.attachControl(this.canvas, true);
    cam.lowerRadiusLimit = 1.25;
    cam.upperRadiusLimit = 6.5;
    cam.lowerBetaLimit = 0.15;
    cam.upperBetaLimit = Math.PI * 0.49;
    cam.wheelDeltaPercentage = 0.05;
    cam.inertia = 0.78;
    cam.minZ = 0.08;
    this.camera = cam;

    // Embedded Blender-style 3D Navigation Gizmo inside the Character Selector viewport!
    if (this.gizmoCanvas) {
      this.navGizmo = new BlenderNavGizmo(this.gizmoCanvas, cam);
    }

    // 3-Point Architectural Character Studio Lighting
    const hemi = new HemisphericLight('charStudioHemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.95;
    hemi.diffuse = new Color3(0.95, 0.97, 1.0);
    hemi.groundColor = new Color3(0.22, 0.26, 0.34);

    const key = new DirectionalLight('charStudioKey', new Vector3(-0.45, -0.78, 0.42).normalize(), scene);
    key.position = new Vector3(3.5, 5.2, -3.2);
    key.intensity = 2.1;
    key.diffuse = new Color3(1.0, 0.96, 0.9);

    const rim = new DirectionalLight('charStudioRim', new Vector3(0.55, -0.35, -0.75).normalize(), scene);
    rim.position = new Vector3(-3.0, 3.2, 4.0);
    rim.intensity = 1.05;
    rim.diffuse = new Color3(0.55, 0.84, 1.0);

    this.shadowGen = new ShadowGenerator(1024, key);
    this.shadowGen.usePercentageCloserFiltering = true;
    this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadowGen.setDarkness(0.32);

    // Sleek Turntable Plinth + Glowing Cyan Accent Ring
    const ttRoot = new TransformNode('charTurntableRoot', scene);
    this.turntableRoot = ttRoot;

    const plinth = MeshBuilder.CreateCylinder(
      'turntablePlinth',
      { diameter: 1.72, height: 0.12, tessellation: 48 },
      scene
    );
    plinth.position.y = -0.06;
    plinth.parent = ttRoot;
    plinth.receiveShadows = true;
    const plinthMat = new PBRMaterial('turntablePlinthMat', scene);
    plinthMat.albedoColor = Color3.FromHexString('#182232');
    plinthMat.roughness = 0.38;
    plinthMat.metallic = 0.25;
    plinth.material = plinthMat;

    const ring = MeshBuilder.CreateTorus(
      'turntableRim',
      { diameter: 1.74, thickness: 0.022, tessellation: 64 },
      scene
    );
    ring.position.y = 0.002;
    ring.parent = ttRoot;
    const ringMat = new PBRMaterial('turntableRimMat', scene);
    ringMat.albedoColor = Color3.FromHexString('#38bdf8');
    ringMat.emissiveColor = Color3.FromHexString('#0ea5e9');
    ringMat.emissiveIntensity = 1.35;
    ringMat.roughness = 0.2;
    ring.material = ringMat;

    const floor = MeshBuilder.CreateDisc('studioBackdropFloor', { radius: 8, tessellation: 48 }, scene);
    floor.rotation.x = Math.PI * 0.5;
    floor.position.y = -0.121;
    floor.receiveShadows = true;
    const floorMat = new PBRMaterial('studioFloorMat', scene);
    floorMat.albedoColor = Color3.FromHexString('#0c1320');
    floorMat.roughness = 0.72;
    floorMat.metallic = 0.1;
    floor.material = floorMat;

    this.engine.runRenderLoop(() => {
      if (!this.visible || !this.scene) return;
      const dt = Math.min(0.05, this.engine!.getDeltaTime() / 1000);
      if (this.spinning && this.turntableRoot) {
        this.turntableRoot.rotation.y += dt * 0.36;
      }
      this.scene.render();
      this.navGizmo?.render();
    });

    void this.loadCharacterOnTurntable(this.selectedChar);
  }

  private async loadCharacterOnTurntable(spec: CharacterSpec): Promise<void> {
    if (!this.scene || !this.turntableRoot) return;
    if (this.statusEl) this.statusEl.textContent = `Loading ${spec.name}...`;

    // Dispose previous character cleanly
    for (const ag of this.animGroups) ag.dispose();
    this.animGroups = [];
    for (const m of this.loadedMeshes) m.dispose();
    this.loadedMeshes = [];
    if (this.loadedCharRoot) {
      this.loadedCharRoot.dispose();
      this.loadedCharRoot = null;
    }

    try {
      const result = await SceneLoader.ImportMeshAsync('', spec.rootUrl, spec.fileName, this.scene);
      const holder = new TransformNode(`preview_${spec.id}`, this.scene);
      holder.parent = this.turntableRoot;
      this.loadedCharRoot = holder;

      for (const m of result.meshes) {
        if (!m.parent) m.parent = holder;
        m.receiveShadows = true;
        this.shadowGen?.addShadowCaster(m, true);
        this.loadedMeshes.push(m);
      }

      // Compute vertical bounds so feet rest cleanly at Y = 0.000 on turntable
      holder.computeWorldMatrix(true);
      let minY = Infinity;
      let maxY = -Infinity;
      for (const m of result.meshes) {
        if (m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bb.minimumWorld.y);
        maxY = Math.max(maxY, bb.maximumWorld.y);
      }
      if (Number.isFinite(minY) && Number.isFinite(maxY) && maxY - minY > 0.1) {
        const span = maxY - minY;
        const sc = spec.heightM / span;
        holder.scaling.setAll(sc);
        holder.position.y = -minY * sc;
      }

      this.animGroups = result.animationGroups || [];
      for (const ag of this.animGroups) {
        ag.stop();
      }
      this.playPreviewAnimation(this.previewAnim);

      const animNames = this.animGroups.map((a) => a.name).join(' • ') || 'Static';
      if (this.statusEl) {
        this.statusEl.textContent = `${spec.name} • Animations: ${animNames} • Drag to orbit`;
      }
    } catch (err) {
      console.warn('[CharacterSelectorPanel] Failed to load character:', err);
      if (this.statusEl) this.statusEl.textContent = `Could not load ${spec.fileName}`;
    }
  }

  private playPreviewAnimation(targetName: 'Idle' | 'Walk'): void {
    if (this.animGroups.length === 0) return;
    const match =
      this.animGroups.find((a) => a.name.toLowerCase().includes(targetName.toLowerCase())) ||
      this.animGroups[0];
    for (const ag of this.animGroups) {
      if (ag === match) {
        ag.start(true, 1.0, ag.from, ag.to, false);
      } else {
        ag.stop();
      }
    }
  }
}
