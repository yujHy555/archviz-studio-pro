import {
  Scene,
  Mesh,
  MeshBuilder,
  TransformNode,
  StandardMaterial,
  Texture,
  DynamicTexture,
  Color3,
  Vector3,
  ShadowGenerator,
  LinesMesh,
} from '@babylonjs/core';

export interface HeroCloudAsset {
  id: string;
  name: string;
  url: string;
  aspect: number; // height / width
}

export const HERO_CLOUD_LIBRARY: HeroCloudAsset[] = [
  {
    id: 'hero_cumulus_1',
    name: '☁️ Sunlit Hero Cumulus 1 (Billowing)',
    url: '/assets/clouds/hero_cumulus_1.png',
    aspect: 0.62,
  },
  {
    id: 'hero_cirrus_2',
    name: '🌤️ Fair-Weather Cumulus Cluster 2',
    url: '/assets/clouds/hero_cirrus_2.png',
    aspect: 0.67,
  },
];

export interface AerialHeroCloudItem {
  id: string;
  ring: 1 | 2 | 3;
  azimuthDeg: number;
  altitudeM: number;
  widthM: number;
  heightM: number;
  opacity: number;
  imageUrl: string;
  mesh: Mesh;
  mat: StandardMaterial;
  tex: Texture;
}

export const AERIAL_CLOUD_RINGS: Record<1 | 2 | 3, { radiusM: number; defaultAltitudeM: number; label: string }> = {
  1: { radiusM: 70, defaultAltitudeM: 28, label: 'Ring 1 — Inner Hero (70m)' },
  2: { radiusM: 94, defaultAltitudeM: 39, label: 'Ring 2 — Mid Sky (94m)' },
  3: { radiusM: 132, defaultAltitudeM: 54, label: 'Ring 3 — Outer Sky (132m)' },
};

/**
 * Aerial Concentric Circle Hero 2D Billboard Cloud System:
 * - 3 concentric sky rings positioned well outside the villa property (70m / 94m / 132m) with live Distance slider
 * - Built-in Hero 2D Billboard Clouds Library (Sunlit Cumulus 1 + Feathered Stratocumulus 2 + Custom Uploads)
 * - Pre-places Hero Cumulus 1 on Ring 1 AND Feathered Stratocumulus 2 on Ring 2 by default
 * - Real-time GPU Soften Cloud Edges slider (shared radial feather opacity mask), Drift, Altitude, Scale & Cloud Shadows!
 */
export class AerialHeroCloudSystem {
  private scene: Scene;
  private shadowGen: ShadowGenerator | null;
  public root: TransformNode;
  public clouds: AerialHeroCloudItem[] = [];
  public library: HeroCloudAsset[] = [...HERO_CLOUD_LIBRARY];
  public selectedAssetId = HERO_CLOUD_LIBRARY[0].id;
  private guideRings: Array<{ ring: 1 | 2 | 3; line: LinesMesh }> = [];
  private softEdgeTex: DynamicTexture;

  public enabled = true;
  public castShadows = false;
  public showGuides = false;
  public driftSpeed = 0.25;       // deg/sec gentle sky drift
  public distanceMult = 1.0;      // 0.45 .. 2.20 ring distance multiplier from center
  public altitudeOffsetM = 0;     // -12 .. +45m
  public globalScale = 1.0;       // 0.4 .. 2.5
  public globalOpacity = 0.96;    // 0.15 .. 1.0
  public edgeSoftness = 0.15;     // 0.0 .. 1.0 radial edge feathering
  public rotationOffsetDeg = 0;   // 0 .. 360 deg

  private driftAccumDeg = 0;
  private cloudCounter = 0;

  constructor(scene: Scene, shadowGen: ShadowGenerator | null) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.root = new TransformNode('AerialHeroClouds_Root', scene);
    this.softEdgeTex = new DynamicTexture('AerialCloud_SoftEdgeMask', { width: 128, height: 128 }, scene, false);
    this.softEdgeTex.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.softEdgeTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.softEdgeTex.hasAlpha = true;
    this.loadSavedSettings();
    this.redrawSoftEdgeMask();
    this.buildGuideRings();

    // Pre-add Hero Cloud #1 (Sunlit Cumulus) on Concentric Circle 1 (70m)
    this.addCloud(1, {
      assetId: 'hero_cumulus_1',
      azimuthDeg: 218,
      altitudeM: 28,
      widthM: 54,
      heightM: 34,
    });

    // Pre-add Hero Cloud #2 (Feathered Stratocumulus Band) on Concentric Circle 2 (94m)
    this.addCloud(2, {
      assetId: 'hero_cirrus_2',
      azimuthDeg: 162,
      altitudeM: 40,
      widthM: 86,
      heightM: 45,
    });

    this.scene.onBeforeRenderObservable.add(() => {
      if (!this.enabled || this.clouds.length === 0) return;
      const dt = Math.min(0.05, (this.scene.getEngine().getDeltaTime() || 16) / 1000);
      if (Math.abs(this.driftSpeed) > 0.001) {
        this.driftAccumDeg = (this.driftAccumDeg + this.driftSpeed * dt) % 360;
        this.updateCloudTransforms();
      }
    });
  }

  private redrawSoftEdgeMask(): void {
    const S = 128;
    const ctx = this.softEdgeTex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, S, S);
    const s = Math.max(0, Math.min(1, this.edgeSoftness));
    if (s <= 0.01) {
      ctx.fillStyle = 'rgba(255,255,255,1)';
      ctx.fillRect(0, 0, S, S);
      this.softEdgeTex.update(false);
      return;
    }
    // Smooth radial elliptical vignette that melts outer cloud edges cleanly into the sky
    const innerR = Math.max(4, S * (0.48 - s * 0.36));
    const outerR = S * (0.52 - s * 0.04);
    const g = ctx.createRadialGradient(S * 0.5, S * 0.5, innerR, S * 0.5, S * 0.5, outerR);
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.65, `rgba(255,255,255,${(1.0 - s * 0.25).toFixed(2)})`);
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    this.softEdgeTex.update(false);
  }

  public setEdgeSoftness(v: number): void {
    this.edgeSoftness = Math.max(0, Math.min(1, v));
    this.redrawSoftEdgeMask();
  }

  private buildGuideRings(): void {
    const colors: Record<1 | 2 | 3, Color3> = {
      1: Color3.FromHexString('#38bdf8'),
      2: Color3.FromHexString('#818cf8'),
      3: Color3.FromHexString('#c084fc'),
    };
    ([1, 2, 3] as const).forEach((ringNum) => {
      const cfg = AERIAL_CLOUD_RINGS[ringNum];
      const pts: Vector3[] = [];
      const segs = 72;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new Vector3(Math.cos(a) * cfg.radiusM, 0, Math.sin(a) * cfg.radiusM));
      }
      const line = MeshBuilder.CreateLines(`AerialCloudGuide_Ring${ringNum}`, { points: pts }, this.scene);
      line.color = colors[ringNum];
      line.alpha = 0.58;
      line.isPickable = false;
      line.isVisible = false;
      line.parent = this.root;
      this.guideRings.push({ ring: ringNum, line });
    });
  }

  public getSelectedAsset(): HeroCloudAsset {
    return this.library.find((a) => a.id === this.selectedAssetId) || this.library[0];
  }

  public addCloud(
    ring: 1 | 2 | 3,
    opts?: {
      assetId?: string;
      azimuthDeg?: number;
      altitudeM?: number;
      widthM?: number;
      heightM?: number;
      opacity?: number;
      imageUrl?: string;
    }
  ): AerialHeroCloudItem {
    const cfg = AERIAL_CLOUD_RINGS[ring];
    const asset = opts?.assetId
      ? this.library.find((a) => a.id === opts.assetId) || this.getSelectedAsset()
      : this.getSelectedAsset();
    const id = `HeroCloud_${++this.cloudCounter}`;
    const azimuthDeg = opts?.azimuthDeg ?? (218 + (this.cloudCounter - 1) * 54) % 360;
    const altitudeM = opts?.altitudeM ?? cfg.defaultAltitudeM;
    const widthM = opts?.widthM ?? (ring === 1 ? 54 : ring === 2 ? 82 : 110);
    const heightM = opts?.heightM ?? widthM * (asset.aspect || 0.58);
    const opacity = opts?.opacity ?? 0.96;
    const imageUrl = opts?.imageUrl ?? asset.url;

    const plane = MeshBuilder.CreatePlane(id, { width: 1, height: 1, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    plane.parent = this.root;
    plane.isPickable = false;
    plane.receiveShadows = false;
    plane.checkCollisions = false;

    const tex = new Texture(imageUrl, this.scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 16;

    const mat = new StandardMaterial(`${id}_Mat`, this.scene);
    mat.diffuseTexture = tex;
    mat.diffuseTexture.hasAlpha = true;
    mat.useAlphaFromDiffuseTexture = true;
    mat.opacityTexture = this.softEdgeTex;
    mat.emissiveTexture = tex;
    // Balanced, photographic cloud luminance (disableLighting prevents sun + emissive double-addition blowout!)
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.84, 0.87, 0.92);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
    mat.alpha = opacity * this.globalOpacity;
    plane.material = mat;
    plane.alphaIndex = 200 + (4 - ring) * 10;

    const item: AerialHeroCloudItem = {
      id,
      ring,
      azimuthDeg,
      altitudeM,
      widthM,
      heightM,
      opacity,
      imageUrl,
      mesh: plane,
      mat,
      tex,
    };
    this.clouds.push(item);
    this.updateCloudTransforms();
    this.syncShadowCasters();
    return item;
  }

  public addCustomCloudFile(ring: 1 | 2 | 3, file: File): { item: AerialHeroCloudItem; asset: HeroCloudAsset } {
    const url = URL.createObjectURL(file);
    const asset: HeroCloudAsset = {
      id: `custom_cloud_${Date.now()}`,
      name: `☁️ ${file.name.replace(/\.[^.]+$/, '')}`,
      url,
      aspect: 0.58,
    };
    this.library.push(asset);
    this.selectedAssetId = asset.id;
    const item = this.addCloud(ring, { assetId: asset.id, imageUrl: url });
    return { item, asset };
  }

  public updateCloudTransforms(): void {
    const dm = Math.max(0.45, Math.min(2.2, this.distanceMult));
    for (const c of this.clouds) {
      const cfg = AERIAL_CLOUD_RINGS[c.ring];
      const angRad = ((c.azimuthDeg + this.rotationOffsetDeg + this.driftAccumDeg) * Math.PI) / 180;
      const r = cfg.radiusM * dm;
      const y = Math.max(8, c.altitudeM + this.altitudeOffsetM);
      c.mesh.position.set(Math.cos(angRad) * r, y, Math.sin(angRad) * r);
      c.mesh.scaling.set(c.widthM * this.globalScale, c.heightM * this.globalScale, 1);
      c.mesh.lookAt(new Vector3(0, y, 0));
      c.mat.alpha = Math.max(0.05, Math.min(1.0, c.opacity * this.globalOpacity));
      c.mesh.isVisible = this.enabled;
    }
    for (const g of this.guideRings) {
      const cfg = AERIAL_CLOUD_RINGS[g.ring];
      g.line.position.y = Math.max(8, cfg.defaultAltitudeM + this.altitudeOffsetM);
      g.line.scaling.set(dm, 1, dm);
      g.line.isVisible = this.enabled && this.showGuides;
    }
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    this.updateCloudTransforms();
    this.syncShadowCasters();
  }

  public setCastShadows(on: boolean): void {
    this.castShadows = on;
    this.syncShadowCasters();
  }

  public setShowGuides(on: boolean): void {
    this.showGuides = on;
    this.updateCloudTransforms();
  }

  private syncShadowCasters(): void {
    if (!this.shadowGen) return;
    if (this.castShadows && this.enabled) {
      this.shadowGen.transparencyShadow = true;
      this.shadowGen.enableSoftTransparentShadow = true;
    }
    for (const c of this.clouds) {
      if (this.castShadows && this.enabled) {
        this.shadowGen.addShadowCaster(c.mesh, false);
      } else {
        this.shadowGen.removeShadowCaster(c.mesh, false);
      }
    }
  }

  public saveSettings(): void {
    try {
      localStorage.setItem(
        'archviz_hero_cloud_settings_v1',
        JSON.stringify({
          enabled: this.enabled,
          castShadows: this.castShadows,
          showGuides: this.showGuides,
          driftSpeed: this.driftSpeed,
          distanceMult: this.distanceMult,
          altitudeOffsetM: this.altitudeOffsetM,
          globalScale: this.globalScale,
          globalOpacity: this.globalOpacity,
          edgeSoftness: this.edgeSoftness,
          rotationOffsetDeg: this.rotationOffsetDeg,
        })
      );
    } catch {}
  }

  public loadSavedSettings(): void {
    try {
      const raw = localStorage.getItem('archviz_hero_cloud_settings_v1');
      if (!raw) return;
      const s = JSON.parse(raw) as Partial<{
        enabled: boolean;
        castShadows: boolean;
        showGuides: boolean;
        driftSpeed: number;
        distanceMult: number;
        altitudeOffsetM: number;
        globalScale: number;
        globalOpacity: number;
        edgeSoftness: number;
        rotationOffsetDeg: number;
      }>;
      if (typeof s.enabled === 'boolean') this.enabled = s.enabled;
      if (typeof s.castShadows === 'boolean') this.castShadows = s.castShadows;
      if (typeof s.showGuides === 'boolean') this.showGuides = s.showGuides;
      if (typeof s.driftSpeed === 'number') this.driftSpeed = s.driftSpeed;
      if (typeof s.distanceMult === 'number') this.distanceMult = s.distanceMult;
      if (typeof s.altitudeOffsetM === 'number') this.altitudeOffsetM = s.altitudeOffsetM;
      if (typeof s.globalScale === 'number') this.globalScale = s.globalScale;
      if (typeof s.globalOpacity === 'number') this.globalOpacity = s.globalOpacity;
      if (typeof s.edgeSoftness === 'number') this.edgeSoftness = s.edgeSoftness;
      if (typeof s.rotationOffsetDeg === 'number') this.rotationOffsetDeg = s.rotationOffsetDeg;
    } catch {}
  }

  public clearAll(): void {
    for (const c of this.clouds) {
      this.shadowGen?.removeShadowCaster(c.mesh, false);
      c.mesh.dispose();
      c.mat.dispose();
      c.tex.dispose();
    }
    this.clouds = [];
  }
}
