import {
  Scene,
  DirectionalLight,
  HemisphericLight,
  PointLight,
  ShadowGenerator,
  HDRCubeTexture,
  Vector3,
  Color3,
  Color4,
  DefaultRenderingPipeline,
  SSAO2RenderingPipeline,
  SSRRenderingPipeline,
  Camera,
  Mesh,
  AbstractMesh,
  InstancedMesh,
  Material,
  PBRMaterial,
  StandardMaterial,
} from '@babylonjs/core';
import { BlueprintDesign } from '../blueprint/BlueprintSchema';

export type LightingPresetId = 'daylight' | 'golden' | 'overcast' | 'night';
export type GiMethodId = 'hybrid_rtgi' | 'baked_ssao' | 'realtime_ibl' | 'direct_only';
export type ViewportShadingMode = 'rendered' | 'material' | 'clay' | 'wireframe';

export interface HdriLibraryItem {
  id: string;
  sourceId: string;
  name: string;
  mood: string;
  url: string;
  thumb: string;
}

/**
 * Next-Gen Babylon.js Lighting, Shadows, Raytracing & GI Engine:
 * - Free 2K HDRI Haven Sky Library linked to physical sun direction
 * - Crisp AAA Shadows (PCSS Contact-Hardening + PCF Soft Shadows, tight auto-bounded frustum, 1K/2K/4K)
 * - Real-Time SSAO2 (Screen-Space Ambient Occlusion) + SSR (Screen-Space Reflections) + ACES Filmic Pipeline
 * - Exposed GI Method Selector & Raytracing/GI sliders + toggles
 */
export class HdriSunRig {
  private scene: Scene;
  public sunLight: DirectionalLight;
  public hemiLight: HemisphericLight;
  public shadowGen: ShadowGenerator;
  public interiorLights: PointLight[] = [];
  public pipeline: DefaultRenderingPipeline | null = null;
  public ssaoPipeline: SSAO2RenderingPipeline | null = null;
  public ssrPipeline: SSRRenderingPipeline | null = null;

  public hdriLibrary: HdriLibraryItem[] = [];
  public activeHdriId = 'jhb_partly_cloudy_2k';
  private hdriCache = new Map<string, HDRCubeTexture>();
  private activeHdri: HDRCubeTexture | null = null;
  private skyboxMesh: Mesh | null = null;
  private activeCameras: Camera[] = [];

  // Lighting & Shadow Parameters
  public timeHour = 14.5;
  public sunIntensityScale = 1.15;
  public skyExposure = 1.05;
  public colorTempK = 5300;
  public interiorLumensScale = 1.0;
  public indirectBounce = 1.1;

  // Shadow & Raytracing / GI State (GI & Raytracing OFF by default for instant crisp performance!)
  public giMethod: GiMethodId = 'direct_only';
  public shadowResolution = 2048;
  public shadowPcssEnabled = false; // PCF + transparencyShadow gives guaranteed crisp alpha-leaf tree shadows on all GPUs!
  public shadowDarkness = 0.22; // Lower = darker crisp architectural shadows (0.0..0.8)
  public shadowBias = 0.00045;
  public ssaoEnabled = false;
  public ssaoStrength = 1.15;
  public ssaoRadius = 1.6;
  public ssrEnabled = false;
  public ssrStrength = 0.75;

  // 3D Viewport Shading Mode (Rendered / Material / Clay / Wireframe)
  public shadingMode: ViewportShadingMode = 'rendered';
  private savedMaterials = new Map<AbstractMesh, Material | null>();
  private clayMat: PBRMaterial | null = null;
  private wireframeMat: StandardMaterial | null = null;
  public onShadowGeneratorRebuilt?: (sg: ShadowGenerator) => void;
  public onShadingModeChanged?: (mode: ViewportShadingMode) => void;

  constructor(scene: Scene) {
    this.scene = scene;
    scene.clearColor = new Color4(0.08, 0.1, 0.13, 1);

    this.sunLight = new DirectionalLight('archSunLight', new Vector3(-0.55, -0.68, -0.48), scene);
    this.sunLight.position = new Vector3(26, 32, 22);
    this.sunLight.intensity = 3.6;
    this.sunLight.shadowMinZ = 1;
    this.sunLight.shadowMaxZ = 110;
    this.sunLight.autoCalcShadowZBounds = true;
    this.sunLight.shadowOrthoScale = 0.18;

    this.hemiLight = new HemisphericLight('archHemiFill', new Vector3(0, 1, 0), scene);
    this.hemiLight.intensity = 0.48;
    this.hemiLight.diffuse = new Color3(0.92, 0.95, 1.0);
    this.hemiLight.groundColor = new Color3(0.28, 0.25, 0.21);

    this.shadowGen = this.createShadowGenerator(this.shadowResolution);
    this.updateSunAndHdri();
  }

  private createShadowGenerator(res: number): ShadowGenerator {
    const sg = new ShadowGenerator(res, this.sunLight);
    sg.useContactHardeningShadow = this.shadowPcssEnabled;
    sg.usePercentageCloserFiltering = !this.shadowPcssEnabled;
    sg.filteringQuality = ShadowGenerator.QUALITY_HIGH;
    sg.contactHardeningLightSizeUVRatio = 0.045;
    sg.bias = this.shadowBias;
    sg.normalBias = 0.015;
    sg.transparencyShadow = true; // Cast crisp lacy leaf-cutout shadows from alpha foliage!
    sg.enableSoftTransparentShadow = true;
    sg.setDarkness(this.shadowDarkness);
    return sg;
  }

  public rebuildShadows(resolution: number, usePcss: boolean): void {
    const casters = this.shadowGen.getShadowMap()?.renderList?.slice() || [];
    this.shadowResolution = resolution;
    this.shadowPcssEnabled = usePcss;
    this.shadowGen.dispose();
    this.shadowGen = this.createShadowGenerator(resolution);
    for (const m of casters) {
      this.shadowGen.addShadowCaster(m, false);
    }
    this.onShadowGeneratorRebuilt?.(this.shadowGen);
  }

  private getClayMaterial(): PBRMaterial {
    if (this.clayMat) return this.clayMat;
    const mat = new PBRMaterial('archvizViewportClayMat', this.scene);
    mat.albedoColor = Color3.FromHexString('#dedad2');
    mat.roughness = 0.9;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.55;
    mat.backFaceCulling = false;
    this.clayMat = mat;
    return mat;
  }

  private getWireframeMaterial(): StandardMaterial {
    if (this.wireframeMat) return this.wireframeMat;
    const mat = new StandardMaterial('archvizViewportWireframeMat', this.scene);
    mat.wireframe = true;
    mat.disableLighting = true;
    mat.emissiveColor = Color3.FromHexString('#7dd3fc');
    mat.backFaceCulling = false;
    this.wireframeMat = mat;
    return mat;
  }

  private shouldSkipShadingOverride(m: AbstractMesh): boolean {
    if (!m || m.isDisposed()) return true;
    if (m === this.skyboxMesh) return true;
    const lname = m.name.toLowerCase();
    if (
      lname.includes('skybox') ||
      lname.includes('cloud') ||
      lname.includes('gizmo') ||
      lname.includes('measureline') ||
      lname.includes('placementreticle') ||
      lname.includes('highlight')
    ) {
      return true;
    }
    if (m.material?.name === 'archvizGhostPreviewMat') return true;
    return false;
  }

  /**
   * Ensures newly placed, 3D Warehouse, InstancedMesh foliage, or Blender-imported models immediately match
   * the active 3D viewport shading mode (Clay / Wireframe) and restore cleanly back to PBR!
   */
  public applyActiveShadingToMeshes(meshes: AbstractMesh[], updateSaved = false): void {
    if (this.shadingMode !== 'clay' && this.shadingMode !== 'wireframe') return;
    const overrideMat = this.shadingMode === 'clay' ? this.getClayMaterial() : this.getWireframeMaterial();
    for (const m of meshes) {
      if (!m || m.isDisposed()) continue;
      // InstancedMesh shares its material with sourceMesh; override sourceMesh so trees/instances work too!
      const target: AbstractMesh = m instanceof InstancedMesh ? m.sourceMesh : m;
      if (this.shouldSkipShadingOverride(target)) continue;
      if (target.getTotalVertices() === 0) continue;

      const curMat = target.material;
      const isAlreadyOverride = curMat === this.clayMat || curMat === this.wireframeMat;
      const origMat = isAlreadyOverride ? (this.savedMaterials.get(target) ?? curMat) : curMat;

      // Keep architectural glazing transparent in Clay mode; show ALL geometry edges in Wireframe!
      if (this.shadingMode === 'clay' && origMat instanceof PBRMaterial && origMat.alpha < 0.85) {
        continue;
      }

      if (!isAlreadyOverride && (!this.savedMaterials.has(target) || updateSaved)) {
        this.savedMaterials.set(target, curMat);
      }
      target.material = overrideMat;
    }
  }

  private restoreSavedMaterials(): void {
    for (const [mesh, mat] of this.savedMaterials.entries()) {
      if (!mesh.isDisposed()) {
        mesh.material = mat;
      }
    }
    this.savedMaterials.clear();
  }

  /**
   * Switches 3D Viewport Rendering / Shading Mode:
   * - 'rendered': Full AAA PBR + 2K HDRI + Crisp Sun/Foliage Shadows + Post-Processing
   * - 'material': Clean unshadowed flat PBR material inspection view (true albedo & textures)
   * - 'clay': Architectural matte warm-white clay massing render with real-time sun shadows
   * - 'wireframe': Crisp luminous technical CAD 3D wireframe across ALL architecture & placed models!
   */
  public setViewportShadingMode(mode: ViewportShadingMode): void {
    this.shadingMode = mode;
    this.restoreSavedMaterials();
    this.scene.forceWireframe = false;

    if (mode === 'rendered') {
      this.sunLight.shadowEnabled = true;
      this.updateSunAndHdri();
      if (this.skyboxMesh) this.skyboxMesh.isVisible = true;
      if (this.pipeline) this.pipeline.imageProcessingEnabled = true;
      this.onShadingModeChanged?.(mode);
      return;
    }

    if (mode === 'material') {
      // Uniform studio inspection lighting with shadows off so PBR textures read clearly everywhere
      this.sunLight.shadowEnabled = false;
      this.sunLight.intensity = 1.4;
      this.hemiLight.intensity = 1.15;
      this.scene.environmentIntensity = 1.05;
      if (this.skyboxMesh) this.skyboxMesh.isVisible = true;
      if (this.pipeline) this.pipeline.imageProcessingEnabled = true;
      this.onShadingModeChanged?.(mode);
      return;
    }

    if (mode === 'clay') {
      this.applyActiveShadingToMeshes(this.scene.meshes);
      this.sunLight.shadowEnabled = true;
      this.updateSunAndHdri();
      if (this.skyboxMesh) this.skyboxMesh.isVisible = false;
      this.scene.clearColor = new Color4(0.11, 0.13, 0.17, 1);
      this.onShadingModeChanged?.(mode);
      return;
    }

    if (mode === 'wireframe') {
      this.applyActiveShadingToMeshes(this.scene.meshes);
      this.sunLight.shadowEnabled = false;
      this.hemiLight.intensity = 1.0;
      if (this.skyboxMesh) this.skyboxMesh.isVisible = false;
      this.scene.clearColor = new Color4(0.05, 0.08, 0.13, 1);
      this.onShadingModeChanged?.(mode);
    }
  }

  public setShadowDarkness(darkness: number): void {
    this.shadowDarkness = darkness;
    this.shadowGen.setDarkness(darkness);
  }

  public setShadowBias(bias: number): void {
    this.shadowBias = bias;
    this.shadowGen.bias = bias;
  }

  public async loadHdriLibrary(): Promise<HdriLibraryItem[]> {
    try {
      const resp = await fetch('/assets/hdri/hdri_manifest.json');
      if (resp.ok) {
        this.hdriLibrary = (await resp.json()) as HdriLibraryItem[];
      }
    } catch {
      this.hdriLibrary = [];
    }

    if (this.hdriLibrary.length > 0) {
      this.selectHdriById(this.hdriLibrary[0].id);
    }
    return this.hdriLibrary;
  }

  public selectHdriById(id: string): HdriLibraryItem | undefined {
    const item = this.hdriLibrary.find((h) => h.id === id);
    if (!item) return undefined;
    this.activeHdriId = id;

    let tex = this.hdriCache.get(id);
    if (!tex) {
      tex = new HDRCubeTexture(item.url, this.scene, 512, false, true, false, true);
      this.hdriCache.set(id, tex);
    }

    this.activeHdri = tex;
    this.scene.environmentTexture = tex;
    this.scene.environmentIntensity = this.skyExposure;

    if (this.skyboxMesh) {
      this.skyboxMesh.dispose();
      this.skyboxMesh = null;
    }
    this.skyboxMesh = this.scene.createDefaultSkybox(tex, true, 1200, 0.04, false);
    if (this.skyboxMesh) {
      this.skyboxMesh.isPickable = false;
    }

    this.updateSunAndHdri();
    return item;
  }

  public initPostProcessing(cameras: Camera[]): void {
    this.activeCameras = cameras;
    if (this.pipeline) this.pipeline.dispose();

    this.pipeline = new DefaultRenderingPipeline('archvizAAAPipeline', true, this.scene, cameras);
    this.pipeline.samples = 4;
    this.pipeline.fxaaEnabled = true;
    this.pipeline.imageProcessingEnabled = true;
    this.pipeline.imageProcessing.toneMappingEnabled = true;
    this.pipeline.imageProcessing.toneMappingType = 1; // ACES Filmic
    this.pipeline.imageProcessing.exposure = 1.06;
    this.pipeline.imageProcessing.contrast = 1.15;

    this.pipeline.bloomEnabled = true;
    this.pipeline.bloomThreshold = 0.88;
    this.pipeline.bloomWeight = 0.22;
    this.pipeline.bloomKernel = 48;
    this.pipeline.bloomScale = 0.5;

    this.setSsaoEnabled(this.ssaoEnabled);
  }

  /** Real-time WebGL2 SSAO2 Screen-Space Ambient Occlusion for crisp AAA interior contact shadows! */
  public setSsaoEnabled(enabled: boolean): void {
    this.ssaoEnabled = enabled;
    if (this.ssaoPipeline) {
      this.ssaoPipeline.dispose();
      this.ssaoPipeline = null;
    }
    if (!enabled || this.activeCameras.length === 0) return;

    try {
      const ssao = new SSAO2RenderingPipeline(
        'archvizSSAO2',
        this.scene,
        { ssaoRatio: 0.5, blurRatio: 1.0 },
        this.activeCameras,
        false
      );
      ssao.radius = this.ssaoRadius;
      ssao.totalStrength = this.ssaoStrength;
      ssao.samples = 16;
      ssao.maxZ = 140;
      ssao.expensiveBlur = true;
      this.ssaoPipeline = ssao;
    } catch (err) {
      console.warn('[HdriSunRig] SSAO2 unavailable on this GPU:', err);
    }
  }

  public updateSsaoParams(strength: number, radius: number): void {
    this.ssaoStrength = strength;
    this.ssaoRadius = radius;
    if (this.ssaoPipeline) {
      this.ssaoPipeline.totalStrength = strength;
      this.ssaoPipeline.radius = radius;
    }
  }

  /** Real-time Screen-Space Raytraced Reflections (SSR) for polished marble, glass & infinity pool! */
  public setSsrEnabled(enabled: boolean): void {
    this.ssrEnabled = enabled;
    if (this.ssrPipeline) {
      this.ssrPipeline.dispose();
      this.ssrPipeline = null;
    }
    if (!enabled || this.activeCameras.length === 0) return;

    try {
      const ssr = new SSRRenderingPipeline('archvizSSR', this.scene, this.activeCameras, false);
      ssr.strength = this.ssrStrength;
      ssr.reflectionSpecularFalloffExponent = 1.6;
      ssr.maxSteps = 48;
      ssr.step = 0.6;
      ssr.roughnessFactor = 0.18;
      ssr.blurDispersionStrength = 0.03;
      this.ssrPipeline = ssr;
    } catch (err) {
      console.warn('[HdriSunRig] SSR unavailable on this GPU:', err);
    }
  }

  public setSsrStrength(strength: number): void {
    this.ssrStrength = strength;
    if (this.ssrPipeline) {
      this.ssrPipeline.strength = strength;
    }
  }

  public setGiMethod(method: GiMethodId): { enableBakedGi: boolean } {
    this.giMethod = method;
    if (method === 'hybrid_rtgi') {
      this.setSsaoEnabled(true);
      this.setSsrEnabled(true);
      this.indirectBounce = 1.2;
      this.updateSunAndHdri();
      return { enableBakedGi: true };
    } else if (method === 'baked_ssao') {
      this.setSsaoEnabled(true);
      this.setSsrEnabled(false);
      this.indirectBounce = 1.1;
      this.updateSunAndHdri();
      return { enableBakedGi: true };
    } else if (method === 'realtime_ibl') {
      this.setSsaoEnabled(true);
      this.setSsrEnabled(false);
      this.indirectBounce = 1.0;
      this.updateSunAndHdri();
      return { enableBakedGi: false };
    } else {
      // Direct Sun Only
      this.setSsaoEnabled(false);
      this.setSsrEnabled(false);
      this.indirectBounce = 0.45;
      this.updateSunAndHdri();
      return { enableBakedGi: false };
    }
  }

  public syncInteriorLightsForBlueprint(design: BlueprintDesign): void {
    for (const l of this.interiorLights) l.dispose();
    this.interiorLights = [];

    for (const room of design.rooms) {
      const s = room.storey ?? 0;
      const baseY = s * design.storeyHeightM;
      const pl = new PointLight(
        `RoomLight_${room.id}`,
        new Vector3(room.x, baseY + Math.max(2.5, room.ceilingHeightM - 0.55), room.z),
        this.scene
      );
      const col = room.lightColor || [1.0, 0.9, 0.76];
      pl.diffuse = new Color3(col[0], col[1], col[2]);
      pl.intensity = (room.lightIntensity ?? 1.2) * this.interiorLumensScale;
      pl.range = Math.max(room.w, room.d) * 1.55;
      pl.metadata = { baseIntensity: room.lightIntensity ?? 1.2 };
      this.interiorLights.push(pl);
    }
  }

  public applyPreset(preset: LightingPresetId): void {
    if (preset === 'daylight') {
      this.timeHour = 14.5;
      this.sunIntensityScale = 1.15;
      this.skyExposure = 1.05;
      this.colorTempK = 5400;
      this.interiorLumensScale = 0.85;
      this.selectHdriById('jhb_partly_cloudy_2k');
    } else if (preset === 'golden') {
      this.timeHour = 17.25;
      this.sunIntensityScale = 1.1;
      this.skyExposure = 1.0;
      this.colorTempK = 3700;
      this.interiorLumensScale = 1.45;
      this.selectHdriById('highveld_sunset_2k');
    } else if (preset === 'overcast') {
      this.timeHour = 12.0;
      this.sunIntensityScale = 0.45;
      this.skyExposure = 1.2;
      this.colorTempK = 6200;
      this.interiorLumensScale = 1.15;
      this.selectHdriById('archviz_studio_2k');
    } else {
      this.timeHour = 20.0;
      this.sunIntensityScale = 0.1;
      this.skyExposure = 0.32;
      this.colorTempK = 3200;
      this.interiorLumensScale = 2.15;
      this.selectHdriById('blue_hour_dusk_2k');
    }
    this.updateSunAndHdri();
  }

  public updateSunAndHdri(): void {
    const isNight = this.timeHour >= 18.75 || this.timeHour <= 5.5;
    const progress = Math.max(0, Math.min(1, (this.timeHour - 6.0) / 12.5));
    const elevRad = isNight ? 0.25 : Math.max(0.14, Math.sin(progress * Math.PI) * 1.08);
    const azimRad = (1 - progress) * Math.PI;

    const sunFromOrigin = new Vector3(
      Math.cos(elevRad) * Math.cos(azimRad),
      Math.sin(elevRad),
      Math.cos(elevRad) * Math.sin(azimRad)
    ).normalize();

    this.sunLight.position = sunFromOrigin.scale(38);
    this.sunLight.direction = sunFromOrigin.scale(-1);

    if (this.activeHdri) {
      this.activeHdri.rotationY = azimRad - Math.PI * 0.5;
    }

    const kNorm = Math.max(0, Math.min(1, (this.colorTempK - 3200) / 3300));
    this.sunLight.diffuse = Color3.Lerp(
      new Color3(1.0, 0.72, 0.45),
      new Color3(0.96, 0.98, 1.0),
      kNorm
    );

    const dayFactor = isNight ? 0.08 : 0.5 + Math.sin(progress * Math.PI) * 0.95;
    this.sunLight.intensity = 3.2 * dayFactor * this.sunIntensityScale;
    this.hemiLight.intensity = (0.26 + dayFactor * 0.28) * this.indirectBounce;
    this.scene.environmentIntensity = this.skyExposure;

    for (const l of this.interiorLights) {
      const base = (l.metadata?.baseIntensity as number) ?? 1.2;
      l.intensity = base * this.interiorLumensScale;
    }
  }

  public setSoftShadows(enabled: boolean): void {
    this.sunLight.shadowEnabled = enabled;
  }

  public setDepthOfField(enabled: boolean): void {
    if (!this.pipeline) return;
    this.pipeline.depthOfFieldEnabled = enabled;
    if (enabled) {
      this.pipeline.depthOfField.focalLength = 35;
      this.pipeline.depthOfField.fStop = 2.8;
      this.pipeline.depthOfField.focusDistance = 5500;
    }
  }

  public setExposureEV(ev: number): void {
    if (this.pipeline) {
      this.pipeline.imageProcessing.exposure = ev;
    }
  }
}
