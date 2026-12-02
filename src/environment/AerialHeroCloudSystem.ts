import {
  Scene,
  Mesh,
  MeshBuilder,
  TransformNode,
  StandardMaterial,
  Texture,
  Color3,
  Vector3,
  ShadowGenerator,
  LinesMesh,
} from '@babylonjs/core';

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
  1: { radiusM: 40, defaultAltitudeM: 22, label: 'Ring 1 — Close Hero (40m · Plane 1/2 Edge)' },
  2: { radiusM: 74, defaultAltitudeM: 35, label: 'Ring 2 — Mid Sky (74m)' },
  3: { radiusM: 114, defaultAltitudeM: 50, label: 'Ring 3 — Outer Sky (114m)' },
};

/**
 * Aerial Concentric Circle Hero Cloud Billboard System:
 * - Operates like Super Duper Horizons, elevated into the sky starting around where Ground Plane 1 meets Ground Plane 2
 * - Displays ultra-crisp photographic transparent-PNG hero cumulus clouds on 3 concentric aerial rings
 * - Supports live sky drift, altitude/scale/opacity/rotation controls, custom cloud PNG uploads & optional real-time Cloud Shadows!
 */
export class AerialHeroCloudSystem {
  private scene: Scene;
  private shadowGen: ShadowGenerator | null;
  public root: TransformNode;
  public clouds: AerialHeroCloudItem[] = [];
  private guideRings: LinesMesh[] = [];

  public enabled = true;
  public castShadows = false;
  public showGuides = false;
  public driftSpeed = 0.35;       // deg/sec gentle sky drift
  public altitudeOffsetM = 0;     // -10 .. +40m
  public globalScale = 1.0;       // 0.4 .. 2.5
  public globalOpacity = 0.96;    // 0.1 .. 1.0
  public rotationOffsetDeg = 0;   // 0 .. 360 deg

  private driftAccumDeg = 0;
  private cloudCounter = 0;

  constructor(scene: Scene, shadowGen: ShadowGenerator | null) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.root = new TransformNode('AerialHeroClouds_Root', scene);
    this.buildGuideRings();

    // Auto-place Hero Cumulus Cloud #1 on Concentric Circle 1 so user immediately sees it in action!
    this.addCloud(1, {
      azimuthDeg: 218,
      altitudeM: 21,
      widthM: 38,
      heightM: 22,
      imageUrl: '/assets/clouds/hero_cumulus_1.png',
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
        pts.push(new Vector3(Math.cos(a) * cfg.radiusM, cfg.defaultAltitudeM, Math.sin(a) * cfg.radiusM));
      }
      const line = MeshBuilder.CreateLines(`AerialCloudGuide_Ring${ringNum}`, { points: pts }, this.scene);
      line.color = colors[ringNum];
      line.alpha = 0.55;
      line.isPickable = false;
      line.isVisible = false;
      line.parent = this.root;
      this.guideRings.push(line);
    });
  }

  public addCloud(
    ring: 1 | 2 | 3,
    opts?: {
      azimuthDeg?: number;
      altitudeM?: number;
      widthM?: number;
      heightM?: number;
      opacity?: number;
      imageUrl?: string;
    }
  ): AerialHeroCloudItem {
    const cfg = AERIAL_CLOUD_RINGS[ring];
    const id = `HeroCloud_${++this.cloudCounter}`;
    const azimuthDeg = opts?.azimuthDeg ?? (218 + (this.cloudCounter - 1) * 58) % 360;
    const altitudeM = opts?.altitudeM ?? cfg.defaultAltitudeM;
    const widthM = opts?.widthM ?? (ring === 1 ? 38 : ring === 2 ? 56 : 78);
    const heightM = opts?.heightM ?? widthM * 0.58;
    const opacity = opts?.opacity ?? 0.96;
    const imageUrl = opts?.imageUrl ?? '/assets/clouds/hero_cumulus_1.png';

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

    // Luminous photographic cloud material: un-washed crisp sunlit white & soft cool underside (never muddy grey!)
    const mat = new StandardMaterial(`${id}_Mat`, this.scene);
    mat.diffuseTexture = tex;
    mat.diffuseTexture.hasAlpha = true;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveTexture = tex;
    mat.emissiveColor = new Color3(0.88, 0.91, 0.96);
    mat.diffuseColor = new Color3(0.22, 0.24, 0.28);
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

  public addCustomCloudFile(ring: 1 | 2 | 3, file: File): AerialHeroCloudItem {
    const url = URL.createObjectURL(file);
    return this.addCloud(ring, { imageUrl: url });
  }

  public updateCloudTransforms(): void {
    for (const c of this.clouds) {
      const cfg = AERIAL_CLOUD_RINGS[c.ring];
      const angRad = ((c.azimuthDeg + this.rotationOffsetDeg + this.driftAccumDeg) * Math.PI) / 180;
      const r = cfg.radiusM;
      const y = Math.max(8, c.altitudeM + this.altitudeOffsetM);
      c.mesh.position.set(Math.cos(angRad) * r, y, Math.sin(angRad) * r);
      c.mesh.scaling.set(c.widthM * this.globalScale, c.heightM * this.globalScale, 1);
      // Face cleanly inward toward the villa center at the same altitude (zero awkward tilt!)
      c.mesh.lookAt(new Vector3(0, y, 0));
      c.mat.alpha = Math.max(0.05, Math.min(1.0, c.opacity * this.globalOpacity));
      c.mesh.isVisible = this.enabled;
    }
    for (let i = 0; i < this.guideRings.length; i++) {
      this.guideRings[i].position.y = this.altitudeOffsetM;
      this.guideRings[i].isVisible = this.enabled && this.showGuides;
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
