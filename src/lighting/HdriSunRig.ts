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
  Camera,
  Mesh,
} from '@babylonjs/core';
import { BlueprintDesign } from '../blueprint/BlueprintSchema';

export type LightingPresetId = 'daylight' | 'golden' | 'overcast' | 'night';

export interface HdriLibraryItem {
  id: string;
  sourceId: string;
  name: string;
  mood: string;
  url: string;
  thumb: string;
}

/**
 * Advanced Babylon.js 2K HDRI Library + Sun-Linked Physically-Based Lighting Rig.
 * Loads free 2K HDRI Haven skies, links sky rotation to the DirectionalLight sun,
 * drives 2048px PCF soft shadows, Kelvin color temperature, interior lumens, and ACES Filmic post-processing.
 */
export class HdriSunRig {
  private scene: Scene;
  public sunLight: DirectionalLight;
  public hemiLight: HemisphericLight;
  public shadowGen: ShadowGenerator;
  public interiorLights: PointLight[] = [];
  public pipeline: DefaultRenderingPipeline | null = null;

  public hdriLibrary: HdriLibraryItem[] = [];
  public activeHdriId = 'jhb_partly_cloudy_2k';
  private hdriCache = new Map<string, HDRCubeTexture>();
  private activeHdri: HDRCubeTexture | null = null;
  private skyboxMesh: Mesh | null = null;

  // Rig state
  public timeHour = 14.5;
  public sunIntensityScale = 1.05;
  public skyExposure = 1.15;
  public colorTempK = 5400;
  public interiorLumensScale = 1.0;
  public indirectBounce = 1.15;

  constructor(scene: Scene) {
    this.scene = scene;
    scene.clearColor = new Color4(0.08, 0.1, 0.13, 1);

    this.sunLight = new DirectionalLight('archSunLight', new Vector3(-0.5, -0.7, -0.45), scene);
    this.sunLight.position = new Vector3(24, 34, 22);
    this.sunLight.intensity = 3.2;
    this.sunLight.shadowMinZ = 2;
    this.sunLight.shadowMaxZ = 140;

    this.hemiLight = new HemisphericLight('archHemiFill', new Vector3(0, 1, 0), scene);
    this.hemiLight.intensity = 0.55;
    this.hemiLight.diffuse = new Color3(0.92, 0.95, 1.0);
    this.hemiLight.groundColor = new Color3(0.32, 0.29, 0.24);

    this.shadowGen = new ShadowGenerator(2048, this.sunLight);
    this.shadowGen.usePercentageCloserFiltering = true;
    this.shadowGen.filteringQuality = ShadowGenerator.QUALITY_HIGH;
    this.shadowGen.bias = 0.0004;
    this.shadowGen.normalBias = 0.012;

    this.updateSunAndHdri();
  }

  public async loadHdriLibrary(): Promise<HdriLibraryItem[]> {
    try {
      const resp = await fetch('/assets/hdri/hdri_manifest.json');
      if (resp.ok) {
        this.hdriLibrary = (await resp.json()) as HdriLibraryItem[];
      }
    } catch {
      this.hdriLibrary = [
        {
          id: 'johannesburg_day',
          sourceId: 'kloofendal_48d_partly_cloudy_puresky',
          name: 'Johannesburg Sky',
          mood: 'Daylight',
          url: '/assets/hdri/johannesburg_day.hdr',
          thumb: '',
        },
      ];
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
    if (this.pipeline) {
      this.pipeline.dispose();
    }
    this.pipeline = new DefaultRenderingPipeline('archvizAAAPipeline', true, this.scene, cameras);
    this.pipeline.samples = 4;
    this.pipeline.fxaaEnabled = true;
    this.pipeline.imageProcessingEnabled = true;
    this.pipeline.imageProcessing.toneMappingEnabled = true;
    this.pipeline.imageProcessing.toneMappingType = 1; // ACES Filmic
    this.pipeline.imageProcessing.exposure = 1.08;
    this.pipeline.imageProcessing.contrast = 1.12;

    this.pipeline.bloomEnabled = true;
    this.pipeline.bloomThreshold = 0.86;
    this.pipeline.bloomWeight = 0.24;
    this.pipeline.bloomKernel = 48;
    this.pipeline.bloomScale = 0.5;
  }

  public syncInteriorLightsForBlueprint(design: BlueprintDesign): void {
    for (const l of this.interiorLights) l.dispose();
    this.interiorLights = [];

    for (const room of design.rooms) {
      const pl = new PointLight(
        `RoomLight_${room.id}`,
        new Vector3(room.x, Math.max(2.6, room.ceilingHeightM - 0.55), room.z),
        this.scene
      );
      const col = room.lightColor || [1.0, 0.9, 0.76];
      pl.diffuse = new Color3(col[0], col[1], col[2]);
      pl.intensity = (room.lightIntensity ?? 1.2) * this.interiorLumensScale;
      pl.range = Math.max(room.w, room.d) * 1.65;
      pl.metadata = { baseIntensity: room.lightIntensity ?? 1.2 };
      this.interiorLights.push(pl);
    }
  }

  public applyPreset(preset: LightingPresetId): void {
    if (preset === 'daylight') {
      this.timeHour = 14.5;
      this.sunIntensityScale = 1.05;
      this.skyExposure = 1.15;
      this.colorTempK = 5400;
      this.interiorLumensScale = 0.85;
      this.selectHdriById('jhb_partly_cloudy_2k');
    } else if (preset === 'golden') {
      this.timeHour = 17.25;
      this.sunIntensityScale = 0.95;
      this.skyExposure = 1.05;
      this.colorTempK = 3800;
      this.interiorLumensScale = 1.45;
      this.selectHdriById('highveld_sunset_2k');
    } else if (preset === 'overcast') {
      this.timeHour = 12.0;
      this.sunIntensityScale = 0.35;
      this.skyExposure = 1.25;
      this.colorTempK = 6200;
      this.interiorLumensScale = 1.15;
      this.selectHdriById('archviz_studio_2k');
    } else {
      this.timeHour = 20.0;
      this.sunIntensityScale = 0.08;
      this.skyExposure = 0.35;
      this.colorTempK = 3200;
      this.interiorLumensScale = 2.15;
      this.selectHdriById('blue_hour_dusk_2k');
    }
    this.updateSunAndHdri();
  }

  public updateSunAndHdri(): void {
    const isNight = this.timeHour >= 18.75 || this.timeHour <= 5.5;
    const progress = Math.max(0, Math.min(1, (this.timeHour - 6.0) / 12.5));
    const elevRad = isNight ? 0.25 : Math.max(0.1, Math.sin(progress * Math.PI) * 1.12);
    const azimRad = (1 - progress) * Math.PI;

    const sunFromOrigin = new Vector3(
      Math.cos(elevRad) * Math.cos(azimRad),
      Math.sin(elevRad),
      Math.cos(elevRad) * Math.sin(azimRad)
    ).normalize();

    this.sunLight.position = sunFromOrigin.scale(42);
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

    const dayFactor = isNight ? 0.08 : 0.45 + Math.sin(progress * Math.PI) * 0.9;
    this.sunLight.intensity = 2.8 * dayFactor * this.sunIntensityScale;
    this.hemiLight.intensity = (0.3 + dayFactor * 0.35) * this.indirectBounce;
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
