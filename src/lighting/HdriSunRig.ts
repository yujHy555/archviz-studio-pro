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
  ColorCurves,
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
export type CinemaLookId = 'ue5_showroom' | 'magazine_bright' | 'golden_luxury' | 'twilight_lumen';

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
  public interiorShadowRigs: Array<{ storey: number; light: DirectionalLight; sg: ShadowGenerator }> = [];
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
  public exposureEv = 1.06;
  public dofEnabled = false;
  public shadowsEnabled = true;
  public interiorLightsOn = true;
  public cinemaLook: CinemaLookId = 'ue5_showroom';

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
    // Use QUALITY_MEDIUM for PCSS to prevent WebGL2 stalls; QUALITY_HIGH for fast PCF
    sg.filteringQuality = this.shadowPcssEnabled ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_HIGH;
    sg.contactHardeningLightSizeUVRatio = 0.035;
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
      lname.includes('placementfootprint') ||
      lname.includes('highlight')
    ) {
      return true;
    }
    if (m.material?.name === 'archvizGhostPreviewMat') return true;
    return false;
  }

  /**
   * Ensures newly placed, App Model Library, InstancedMesh foliage, or Blender-imported models immediately match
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
      this.sunLight.shadowEnabled = this.shadowsEnabled;
      for (const rig of this.interiorShadowRigs) {
        rig.light.setEnabled(true);
        rig.light.shadowEnabled = this.shadowsEnabled;
      }
      this.updateSunAndHdri();
      if (this.skyboxMesh) this.skyboxMesh.isVisible = true;
      if (this.pipeline) this.pipeline.imageProcessingEnabled = true;
      this.onShadingModeChanged?.(mode);
      return;
    }

    if (mode === 'material') {
      // Uniform studio inspection lighting with shadows off so PBR textures read clearly everywhere
      this.sunLight.shadowEnabled = false;
      for (const rig of this.interiorShadowRigs) {
        rig.light.shadowEnabled = false;
        rig.light.intensity = 0.55;
      }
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
      this.sunLight.shadowEnabled = this.shadowsEnabled;
      for (const rig of this.interiorShadowRigs) {
        rig.light.setEnabled(true);
        rig.light.shadowEnabled = this.shadowsEnabled;
      }
      this.updateSunAndHdri();
      if (this.skyboxMesh) this.skyboxMesh.isVisible = false;
      this.scene.clearColor = new Color4(0.11, 0.13, 0.17, 1);
      this.onShadingModeChanged?.(mode);
      return;
    }

    if (mode === 'wireframe') {
      this.applyActiveShadingToMeshes(this.scene.meshes);
      this.sunLight.shadowEnabled = false;
      for (const rig of this.interiorShadowRigs) {
        rig.light.shadowEnabled = false;
      }
      this.hemiLight.intensity = 1.0;
      if (this.skyboxMesh) this.skyboxMesh.isVisible = false;
      this.scene.clearColor = new Color4(0.05, 0.08, 0.13, 1);
      this.onShadingModeChanged?.(mode);
    }
  }

  public setShadowDarkness(darkness: number): void {
    this.shadowDarkness = darkness;
    this.shadowGen.setDarkness(darkness);
    for (const rig of this.interiorShadowRigs) {
      rig.sg.setDarkness(Math.min(0.32, darkness));
    }
  }

  public setShadowBias(bias: number): void {
    this.shadowBias = bias;
    this.shadowGen.bias = bias;
    for (const rig of this.interiorShadowRigs) {
      rig.sg.bias = Math.max(0.0003, bias);
    }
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
    this.rebuildPostProcessChain();
  }

  /**
   * Deterministic, WebGL2-safe Post-Process Chain Builder:
   * - Cleanly disposes & resets GeometryBuffer / PrePass before rebuilding so toggling SSAO2 / SSR / GI
   *   NEVER causes WebGL2 FBO attachment errors or blank black 3D viewports!
   * - Uses lightweight shared GeometryBufferRenderer (`forceGeometryBuffer = true`), half-res SSAO/SSR
   *   downsampling (4x faster), and disables MSAA FBO blit when GeometryBuffer passes are active (using FXAA).
   */
  private rebuildPostProcessChain(): void {
    if (this.ssrPipeline) {
      try {
        this.ssrPipeline.dispose();
      } catch {
        // ignore dispose errors
      }
      this.ssrPipeline = null;
    }
    if (this.ssaoPipeline) {
      try {
        this.ssaoPipeline.dispose();
      } catch {
        // ignore dispose errors
      }
      this.ssaoPipeline = null;
    }
    if (this.pipeline) {
      try {
        this.pipeline.dispose();
      } catch {
        // ignore dispose errors
      }
      this.pipeline = null;
    }

    // Reset internal Babylon geometry/prepass renderers cleanly before recreating
    try {
      this.scene.disableGeometryBufferRenderer();
      this.scene.disablePrePassRenderer();
    } catch {
      // ignore if not active
    }

    if (this.activeCameras.length === 0) return;

    const webgl2 = ((this.scene.getEngine() as { webGLVersion?: number }).webGLVersion ?? 2) >= 2;
    let gbufActive = false;

    // 1. Optional Real-Time SSAO2 Contact Occlusion (fast half-res, shared GeometryBuffer)
    if (this.ssaoEnabled && webgl2) {
      try {
        const ssao = new SSAO2RenderingPipeline(
          'archvizSSAO2',
          this.scene,
          { ssaoRatio: 0.5, blurRatio: 0.5 },
          this.activeCameras,
          true // forceGeometryBuffer: avoids PrePass + DefaultPipeline MSAA blank-screen conflicts!
        );
        ssao.radius = this.ssaoRadius;
        ssao.totalStrength = this.ssaoStrength;
        ssao.samples = 10;
        ssao.maxZ = 75;
        ssao.minZAspect = 0.2;
        ssao.expensiveBlur = false;
        this.ssaoPipeline = ssao;
        gbufActive = true;
      } catch (err) {
        console.warn('[HdriSunRig] SSAO2 unavailable on this GPU:', err);
        this.ssaoEnabled = false;
      }
    }

    // 2. Optional Real-Time Screen-Space Reflections (half-res raymarch, reuses same GeometryBuffer!)
    if (this.ssrEnabled && webgl2) {
      try {
        const ssr = new SSRRenderingPipeline(
          'archvizSSR',
          this.scene,
          this.activeCameras,
          true // forceGeometryBuffer: shares GeometryBuffer with SSAO2 (zero duplicate geometry pass!)
        );
        ssr.strength = this.ssrStrength;
        ssr.reflectionSpecularFalloffExponent = 1.8;
        ssr.ssrDownsample = 1; // Half-resolution raymarch = 4x smoother FPS!
        ssr.blurDownsample = 1;
        ssr.maxSteps = 20;
        ssr.step = 1.4;
        ssr.thickness = 0.15;
        ssr.roughnessFactor = 0.16;
        ssr.blurDispersionStrength = 0.02;
        ssr.enableSmoothReflections = false;
        ssr.enableAutomaticThicknessComputation = false;
        ssr.clipToFrustum = true;
        ssr.attenuateFacingCamera = true;
        ssr.attenuateScreenBorders = true;
        ssr.attenuateIntersectionDistance = true;
        this.ssrPipeline = ssr;
        gbufActive = true;
      } catch (err) {
        console.warn('[HdriSunRig] SSR unavailable on this GPU:', err);
        this.ssrEnabled = false;
      }
    }

    // 3. Final UE5-Grade ACES Filmic Tone-Mapping, Micro-Sharpen, Lens Optics, Bloom, FXAA & Optional DoF
    try {
      this.pipeline = new DefaultRenderingPipeline('archvizAAAPipeline', true, this.scene, this.activeCameras);
      // Avoid MSAA FBO conflicts when GeometryBuffer post-processes (SSAO2/SSR) are active — FXAA stays crisp!
      this.pipeline.samples = gbufActive ? 1 : 4;
      this.pipeline.fxaaEnabled = true;
      this.pipeline.imageProcessingEnabled = true;
      this.pipeline.imageProcessing.toneMappingEnabled = true;
      this.pipeline.imageProcessing.toneMappingType = 1; // ACES Filmic
      this.pipeline.imageProcessing.exposure = this.exposureEv;
      this.pipeline.imageProcessing.contrast = 1.16;

      // UE5-style micro-sharpen makes 2K PBR oak/marble/stucco/glass edges razor crisp!
      this.pipeline.sharpenEnabled = true;
      this.pipeline.sharpen.edgeAmount = 0.26;
      this.pipeline.sharpen.colorAmount = 1.0;

      // Subtle architectural lens chromatic aberration & cinematic vignette
      this.pipeline.chromaticAberrationEnabled = true;
      this.pipeline.chromaticAberration.aberrationAmount = 1.4;
      this.pipeline.chromaticAberration.radialIntensity = 0.72;

      this.pipeline.bloomEnabled = true;
      this.pipeline.bloomThreshold = 0.86;
      this.pipeline.bloomWeight = 0.24;
      this.pipeline.bloomKernel = 56;
      this.pipeline.bloomScale = 0.5;

      this.applyCinemaLookToPipeline();

      if (this.dofEnabled) {
        this.pipeline.depthOfFieldEnabled = true;
        this.pipeline.depthOfField.focalLength = 35;
        this.pipeline.depthOfField.fStop = 2.8;
        this.pipeline.depthOfField.focusDistance = 5500;
      }
    } catch (err) {
      console.warn('[HdriSunRig] DefaultRenderingPipeline fallback:', err);
    }
  }

  /** Applies UE5 Archviz Cinema Color Grading & Lens Profile cleanly to the active rendering pipeline. */
  public setCinemaLook(look: CinemaLookId): void {
    this.cinemaLook = look;
    if (look === 'ue5_showroom') {
      this.exposureEv = 1.08;
      this.applyPreset('daylight');
    } else if (look === 'magazine_bright') {
      this.exposureEv = 1.2;
      this.applyPreset('daylight');
    } else if (look === 'golden_luxury') {
      this.exposureEv = 1.04;
      this.applyPreset('golden');
    } else if (look === 'twilight_lumen') {
      this.exposureEv = 1.12;
      this.applyPreset('night');
    }
    this.applyCinemaLookToPipeline();
  }

  private applyCinemaLookToPipeline(): void {
    if (!this.pipeline) return;
    const ip = this.pipeline.imageProcessing;
    const curves = new ColorCurves();

    if (this.cinemaLook === 'ue5_showroom') {
      ip.exposure = this.exposureEv;
      ip.contrast = 1.16;
      ip.vignetteEnabled = true;
      ip.vignetteWeight = 1.35;
      ip.vignetteStretch = 0.45;
      ip.vignetteColor = new Color4(0.03, 0.04, 0.06, 0);
      curves.globalSaturation = 6;
      curves.highlightsHue = 38;
      curves.highlightsDensity = 12;
      curves.shadowsHue = 215;
      curves.shadowsDensity = 10;
      this.pipeline.bloomWeight = 0.24;
      this.pipeline.sharpen.edgeAmount = 0.28;
    } else if (this.cinemaLook === 'magazine_bright') {
      ip.exposure = this.exposureEv;
      ip.contrast = 1.09;
      ip.vignetteEnabled = true;
      ip.vignetteWeight = 0.75;
      ip.vignetteStretch = 0.5;
      ip.vignetteColor = new Color4(0.05, 0.06, 0.08, 0);
      curves.globalSaturation = 3;
      curves.highlightsDensity = 6;
      curves.shadowsDensity = 4;
      this.pipeline.bloomWeight = 0.18;
      this.pipeline.sharpen.edgeAmount = 0.32;
    } else if (this.cinemaLook === 'golden_luxury') {
      ip.exposure = this.exposureEv;
      ip.contrast = 1.22;
      ip.vignetteEnabled = true;
      ip.vignetteWeight = 1.65;
      ip.vignetteStretch = 0.42;
      ip.vignetteColor = new Color4(0.05, 0.03, 0.02, 0);
      curves.globalSaturation = 12;
      curves.highlightsHue = 32;
      curves.highlightsDensity = 24;
      curves.shadowsHue = 220;
      curves.shadowsDensity = 16;
      this.pipeline.bloomWeight = 0.34;
      this.pipeline.sharpen.edgeAmount = 0.24;
    } else {
      // Twilight Lumen Interior Showcase
      ip.exposure = this.exposureEv;
      ip.contrast = 1.24;
      ip.vignetteEnabled = true;
      ip.vignetteWeight = 1.8;
      ip.vignetteStretch = 0.45;
      ip.vignetteColor = new Color4(0.02, 0.04, 0.09, 0);
      curves.globalSaturation = 10;
      curves.highlightsHue = 34;
      curves.highlightsDensity = 28;
      curves.shadowsHue = 225;
      curves.shadowsDensity = 26;
      this.pipeline.bloomWeight = 0.38;
      this.pipeline.sharpen.edgeAmount = 0.26;
    }

    ip.colorCurvesEnabled = true;
    ip.colorCurves = curves;
  }

  /** Interactive smart-home light switch ([L] in Walkthrough / Tour mode!) */
  public toggleInteriorLights(): boolean {
    this.interiorLightsOn = !this.interiorLightsOn;
    this.updateSunAndHdri();
    return this.interiorLightsOn;
  }

  /** Real-time WebGL2 SSAO2 Screen-Space Ambient Occlusion for crisp AAA interior contact shadows! */
  public setSsaoEnabled(enabled: boolean): void {
    if (this.ssaoEnabled === enabled && (enabled ? !!this.ssaoPipeline : !this.ssaoPipeline)) return;
    this.ssaoEnabled = enabled;
    this.rebuildPostProcessChain();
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
    if (this.ssrEnabled === enabled && (enabled ? !!this.ssrPipeline : !this.ssrPipeline)) return;
    this.ssrEnabled = enabled;
    this.rebuildPostProcessChain();
  }

  public setSsrStrength(strength: number): void {
    this.ssrStrength = strength;
    if (this.ssrPipeline) {
      this.ssrPipeline.strength = strength;
    }
  }

  public setGiMethod(method: GiMethodId): { enableBakedGi: boolean } {
    this.giMethod = method;
    let enableBakedGi = false;
    if (method === 'hybrid_rtgi') {
      this.ssaoEnabled = true;
      this.ssrEnabled = true;
      this.indirectBounce = 1.18;
      enableBakedGi = true;
    } else if (method === 'baked_ssao') {
      this.ssaoEnabled = true;
      this.ssrEnabled = false;
      this.indirectBounce = 1.1;
      enableBakedGi = true;
    } else if (method === 'realtime_ibl') {
      this.ssaoEnabled = true;
      this.ssrEnabled = false;
      this.indirectBounce = 1.05;
      enableBakedGi = false;
    } else {
      // Direct Sun + Crisp Interior Shadows (fast default!)
      this.ssaoEnabled = false;
      this.ssrEnabled = false;
      this.indirectBounce = 0.85;
      enableBakedGi = false;
    }
    this.rebuildPostProcessChain();
    this.updateSunAndHdri();
    return { enableBakedGi };
  }

  /** Ensures every PBRMaterial supports enough simultaneous lights so shadow-casting lights are never dropped. */
  public ensureSceneMaterialsLightLimit(minLights = 8): void {
    for (const mat of this.scene.materials) {
      if (mat instanceof PBRMaterial && mat.maxSimultaneousLights < minLights) {
        mat.maxSimultaneousLights = minLights;
      } else if (mat instanceof StandardMaterial && mat.maxSimultaneousLights < minLights) {
        mat.maxSimultaneousLights = minLights;
      }
    }
  }

  /** Places sunLight, hemiLight, and interiorShadowRigs at the very front of scene.lights so they always evaluate first. */
  private prioritizeShadowLights(): void {
    const priority: Array<DirectionalLight | HemisphericLight> = [
      this.sunLight,
      this.hemiLight,
      ...this.interiorShadowRigs.map((r) => r.light),
    ];
    const rest = this.scene.lights.filter((l) => !priority.includes(l as any));
    this.scene.lights.length = 0;
    for (const l of priority) this.scene.lights.push(l);
    for (const l of rest) this.scene.lights.push(l);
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
      // Gentle warm ambient ceiling fill so per-storey interior floor shadows remain crisp & rich!
      const baseInt = (room.lightIntensity ?? 1.2) * 0.42;
      pl.intensity = baseInt * this.interiorLumensScale;
      pl.range = Math.max(room.w, room.d) * 1.35;
      pl.metadata = { baseIntensity: baseInt };
      this.interiorLights.push(pl);
    }

    this.prioritizeShadowLights();
  }

  /**
   * Builds per-storey real-time interior shadow-casting key lights so ALL furniture, beds, tables,
   * chairs, appliances, stairs, doors & user-placed models cast unmistakable crisp shadows onto
   * interior floors by default — with zero roof occlusion, zero cross-storey bleed, and zero outdoor double-shadows!
   */
  public syncInteriorShadowRigs(
    design: BlueprintDesign,
    archMeshes: AbstractMesh[],
    placedGroups: Array<{ storey: number; meshes: AbstractMesh[] }>
  ): void {
    for (const rig of this.interiorShadowRigs) {
      rig.sg.dispose();
      rig.light.dispose();
    }
    this.interiorShadowRigs = [];

    const storeyCount = Math.max(1, design.storeyCount || 1);
    let cx = 0;
    let cz = 0;
    if (design.rooms.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const r of design.rooms) {
        minX = Math.min(minX, r.x - r.w * 0.5);
        maxX = Math.max(maxX, r.x + r.w * 0.5);
        minZ = Math.min(minZ, r.z - r.d * 0.5);
        maxZ = Math.max(maxZ, r.z + r.d * 0.5);
      }
      cx = (minX + maxX) * 0.5;
      cz = (minZ + maxZ) * 0.5;
    }

    for (let s = 0; s < storeyCount; s++) {
      const baseY = s * (design.storeyHeightM || 3.15);
      const light = new DirectionalLight(
        `InteriorKeyShadow_L${s}`,
        new Vector3(-0.24, -0.94, -0.24).normalize(),
        this.scene
      );
      light.position = new Vector3(cx + 3.2, baseY + 12.5, cz + 3.2);
      light.diffuse = new Color3(1.0, 0.96, 0.91);
      light.specular = new Color3(0.85, 0.82, 0.78);
      light.intensity = 1.45 * this.interiorLumensScale;
      light.shadowMinZ = 1;
      light.shadowMaxZ = 34;
      light.autoCalcShadowZBounds = true;
      light.shadowOrthoScale = 0.14;
      light.shadowEnabled = this.shadowsEnabled && (this.shadingMode === 'rendered' || this.shadingMode === 'clay');

      const sg = new ShadowGenerator(1536, light);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_HIGH;
      sg.bias = 0.0005;
      sg.normalBias = 0.013;
      sg.transparencyShadow = true;
      sg.enableSoftTransparentShadow = true;
      sg.setDarkness(Math.min(0.22, this.shadowDarkness));

      const included: AbstractMesh[] = [];
      for (const m of archMeshes) {
        if (!m || m.isDisposed()) continue;
        const meta = (m.metadata || {}) as { archType?: string; storey?: number };
        const mStorey = meta.storey ?? 0;
        if (mStorey !== s) continue;
        const archType = meta.archType || '';
        const lname = m.name.toLowerCase();
        // Exclude roofs/ceilings and outdoor sky-lit lawn/patio/driveway so only true interior rooms receive this rig!
        if (
          archType === 'ceiling' ||
          archType === 'exterior' ||
          lname.includes('patio') ||
          lname.includes('pool') ||
          lname.includes('driveway') ||
          lname.includes('roof') ||
          lname.includes('parapet')
        ) {
          continue;
        }
        m.receiveShadows = true;
        included.push(m);
        // Interior doors, stairs, counters, kitchen islands & partitions cast shadows onto the interior floor!
        if (
          archType === 'door' ||
          archType === 'stair' ||
          archType === 'fixture' ||
          lname.includes('island') ||
          lname.includes('desk') ||
          lname.includes('stair') ||
          lname.includes('door')
        ) {
          sg.addShadowCaster(m, false);
        }
      }

      for (const group of placedGroups) {
        if (group.storey !== s) continue;
        for (const m of group.meshes) {
          if (!m || m.isDisposed()) continue;
          m.receiveShadows = true;
          included.push(m);
          sg.addShadowCaster(m, false);
        }
      }

      light.includedOnlyMeshes = included;
      this.interiorShadowRigs.push({ storey: s, light, sg });
    }

    this.prioritizeShadowLights();
    this.ensureSceneMaterialsLightLimit(8);
  }

  /**
   * Registers any newly placed/dropped/imported 3D object into its storey's real-time
   * interior shadow rig so it immediately casts a crisp shadow onto the floor!
   */
  public registerInteriorShadowObject(meshes: AbstractMesh[], storey: number): void {
    const rig =
      this.interiorShadowRigs.find((r) => r.storey === storey) || this.interiorShadowRigs[0];
    if (!rig) return;
    for (const m of meshes) {
      if (!m || m.isDisposed()) continue;
      m.receiveShadows = true;
      if (!rig.light.includedOnlyMeshes.includes(m)) {
        rig.light.includedOnlyMeshes.push(m);
      }
      rig.sg.addShadowCaster(m, false);
    }
    this.ensureSceneMaterialsLightLimit(8);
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
    this.hemiLight.intensity = (0.22 + dayFactor * 0.22) * this.indirectBounce;
    this.scene.environmentIntensity = this.skyExposure;

    const intMult = this.interiorLightsOn ? this.interiorLumensScale : 0.14;
    for (const l of this.interiorLights) {
      const base = (l.metadata?.baseIntensity as number) ?? 0.5;
      l.intensity = base * intMult;
    }
    for (const rig of this.interiorShadowRigs) {
      rig.light.intensity = (this.interiorLightsOn ? 1.45 : 0.35) * this.interiorLumensScale;
    }
  }

  public setSoftShadows(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    const allow = enabled && (this.shadingMode === 'rendered' || this.shadingMode === 'clay');
    this.sunLight.shadowEnabled = allow;
    for (const rig of this.interiorShadowRigs) {
      rig.light.shadowEnabled = allow;
    }
  }

  public setDepthOfField(enabled: boolean): void {
    this.dofEnabled = enabled;
    if (!this.pipeline) return;
    this.pipeline.depthOfFieldEnabled = enabled;
    if (enabled) {
      this.pipeline.depthOfField.focalLength = 35;
      this.pipeline.depthOfField.fStop = 2.8;
      this.pipeline.depthOfField.focusDistance = 5500;
    }
  }

  public setExposureEV(ev: number): void {
    this.exposureEv = ev;
    if (this.pipeline) {
      this.pipeline.imageProcessing.exposure = ev;
    }
  }
}
