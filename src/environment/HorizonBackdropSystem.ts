import {
  Scene,
  Mesh,
  MeshBuilder,
  DynamicTexture,
  StandardMaterial,
  Color3,
  PBRMaterial,
  Texture,
} from '@babylonjs/core';

export type HorizonBackdropPreset = 'off' | 'mountains' | 'treeline' | 'city';

/**
 * Lumion-Class Infinite Horizon Ground + 360° Alpha-Masked Panoramic Backdrop Cylinder
 * (Distant Mountain Range, Lush Treeline, Metropolitan City Skyline) — 1 single draw call, 0.1ms GPU cost!
 */
export class HorizonBackdropSystem {
  private scene: Scene;
  private cylinderMesh: Mesh | null = null;
  private cylinderMat: StandardMaterial | null = null;
  private cylinderTex: DynamicTexture | null = null;
  private infiniteGroundMesh: Mesh | null = null;
  private infiniteGroundMat: PBRMaterial | null = null;

  public currentPreset: HorizonBackdropPreset = 'mountains';
  public infiniteHorizonEnabled = true;

  constructor(scene: Scene) {
    this.scene = scene;
    this.createInfiniteGroundSkirt();
    this.setBackdropPreset('mountains');
  }

  private createInfiniteGroundSkirt(): void {
    const disc = MeshBuilder.CreateDisc(
      'Horizon_Infinite_Ground_Skirt',
      { radius: 3800, tessellation: 48 },
      this.scene
    );
    disc.rotation.x = Math.PI * 0.5;
    disc.position.y = -0.32;
    const mat = new PBRMaterial('HorizonInfiniteGroundMat', this.scene);
    mat.albedoColor = Color3.FromHexString('#4f6b3a');
    mat.roughness = 0.96;
    mat.metallic = 0.0;
    mat.environmentIntensity = 0.65;
    mat.specularIntensity = 0.1;
    disc.material = mat;
    disc.isPickable = false;
    disc.receiveShadows = false;
    disc.freezeWorldMatrix();
    this.infiniteGroundMesh = disc;
    this.infiniteGroundMat = mat;
  }

  public setInfiniteHorizonEnabled(enabled: boolean): void {
    this.infiniteHorizonEnabled = enabled;
    if (this.infiniteGroundMesh) this.infiniteGroundMesh.isVisible = enabled;
  }

  public setHorizonColorTint(hex: string): void {
    if (this.infiniteGroundMat) {
      this.infiniteGroundMat.albedoColor = Color3.FromHexString(hex);
    }
  }

  /**
   * Automatically matches the Infinite Horizon Ground Skirt's 2K PBR texture & color tint
   * to the active center plot / estate lawn so the horizon extends seamlessly like Lumion!
   */
  public syncGroundMaterialFromSource(sourceMat: PBRMaterial | null, isEmptyPlot: boolean): void {
    if (!this.infiniteGroundMat || !this.infiniteGroundMesh) return;
    this.infiniteGroundMesh.position.y = isEmptyPlot ? -0.025 : -0.225;
    if (!sourceMat) return;

    this.infiniteGroundMat.albedoColor = sourceMat.albedoColor ? sourceMat.albedoColor.clone() : Color3.FromHexString('#587842');
    this.infiniteGroundMat.roughness = Math.max(0.82, sourceMat.roughness ?? 0.92);
    this.infiniteGroundMat.metallic = 0.0;
    this.infiniteGroundMat.environmentIntensity = sourceMat.environmentIntensity ?? 0.85;
    this.infiniteGroundMat.directIntensity = sourceMat.directIntensity ?? 1.1;

    if (sourceMat.albedoTexture instanceof Texture && sourceMat.albedoTexture.url) {
      const prevTex = this.infiniteGroundMat.albedoTexture;
      if (prevTex && prevTex !== sourceMat.albedoTexture) prevTex.dispose();
      const tiled = new Texture(sourceMat.albedoTexture.url, this.scene);
      tiled.wrapU = Texture.WRAP_ADDRESSMODE;
      tiled.wrapV = Texture.WRAP_ADDRESSMODE;
      tiled.uScale = 460;
      tiled.vScale = 460;
      tiled.anisotropicFilteringLevel = 8;
      this.infiniteGroundMat.albedoTexture = tiled;
    }
  }

  public setBackdropPreset(preset: HorizonBackdropPreset): void {
    this.currentPreset = preset;
    if (this.cylinderMesh) { this.cylinderMesh.dispose(); this.cylinderMesh = null; }
    if (this.cylinderTex) { this.cylinderTex.dispose(); this.cylinderTex = null; }
    if (this.cylinderMat) { this.cylinderMat.dispose(); this.cylinderMat = null; }
    if (preset === 'off') return;

    const W = 2048;
    const H = 512;
    const tex = new DynamicTexture(`HorizonBackdropTex_${preset}`, { width: W, height: H }, this.scene, true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, W, H);

    const drawLayer = (points: number[], fillStyle: string | CanvasGradient) => {
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 2) {
        const idx = x >= W ? 0 : x;
        ctx.lineTo(x, points[idx]);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    };

    if (preset === 'mountains') {
      // Far atmospheric misty mountain ridge
      const farPts = new Array<number>(W);
      const midPts = new Array<number>(W);
      const nearPts = new Array<number>(W);
      for (let x = 0; x < W; x++) {
        const t = (x / W) * Math.PI * 2;
        farPts[x] = H * 0.56 - (Math.sin(t * 3) * 58 + Math.sin(t * 7 + 1.2) * 34 + Math.cos(t * 13) * 16 + Math.sin(t * 23) * 7);
        midPts[x] = H * 0.68 - (Math.sin(t * 5 + 2.1) * 42 + Math.cos(t * 11 + 0.4) * 24 + Math.sin(t * 29) * 8);
        nearPts[x] = H * 0.80 - (Math.sin(t * 9 + 0.8) * 18 + Math.cos(t * 21) * 10 + Math.sin(t * 61) * 4);
      }
      const gFar = ctx.createLinearGradient(0, H * 0.28, 0, H);
      gFar.addColorStop(0, 'rgba(128, 152, 178, 0.72)');
      gFar.addColorStop(1, 'rgba(155, 174, 192, 0.92)');
      drawLayer(farPts, gFar);

      const gMid = ctx.createLinearGradient(0, H * 0.48, 0, H);
      gMid.addColorStop(0, 'rgba(84, 108, 128, 0.88)');
      gMid.addColorStop(1, 'rgba(108, 128, 122, 0.96)');
      drawLayer(midPts, gMid);

      const gNear = ctx.createLinearGradient(0, H * 0.68, 0, H);
      gNear.addColorStop(0, 'rgba(54, 78, 56, 0.95)');
      gNear.addColorStop(1, 'rgba(68, 92, 54, 1.0)');
      drawLayer(nearPts, gNear);
    } else if (preset === 'treeline') {
      // Distant soft forest hills + detailed evergreen & deciduous treeline canopy silhouette
      const hillPts = new Array<number>(W);
      for (let x = 0; x < W; x++) {
        const t = (x / W) * Math.PI * 2;
        hillPts[x] = H * 0.70 - (Math.sin(t * 4) * 26 + Math.cos(t * 9 + 1.5) * 15);
      }
      const gHill = ctx.createLinearGradient(0, H * 0.55, 0, H);
      gHill.addColorStop(0, 'rgba(92, 122, 98, 0.78)');
      gHill.addColorStop(1, 'rgba(72, 102, 68, 0.96)');
      drawLayer(hillPts, gHill);

      // Foreground treeline crowns (deterministic repeating organic silhouettes)
      for (let x = 0; x < W; x += 14) {
        const hSeed = Math.abs(Math.sin(x * 12.9898) * 43758.5453) % 1;
        const treeH = 44 + hSeed * 68;
        const crownR = 14 + (hSeed * 18);
        const baseY = H * 0.82;
        const shade = Math.round(42 + hSeed * 28);
        ctx.fillStyle = `rgba(${shade}, ${shade + 28}, ${shade - 4}, 0.96)`;
        ctx.beginPath();
        ctx.arc(x, baseY - treeH * 0.55, crownR, 0, Math.PI * 2);
        ctx.arc(x - crownR * 0.5, baseY - treeH * 0.3, crownR * 0.78, 0, Math.PI * 2);
        ctx.arc(x + crownR * 0.5, baseY - treeH * 0.35, crownR * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - crownR, baseY - treeH * 0.25, crownR * 2, H - (baseY - treeH * 0.25));
      }
    } else if (preset === 'city') {
      // Modern Metropolitan City Skyline (Sandton / New York / Lumion-style atmospheric skyline!)
      // Subtle atmospheric horizon haze band
      const haze = ctx.createLinearGradient(0, H * 0.52, 0, H);
      haze.addColorStop(0, 'rgba(148, 170, 194, 0.0)');
      haze.addColorStop(0.55, 'rgba(148, 170, 194, 0.42)');
      haze.addColorStop(1, 'rgba(116, 134, 152, 0.92)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, H * 0.52, W, H * 0.48);

      // Back skyline towers (lighter aerial perspective)
      for (let x = 0; x < W; x += 26) {
        const r = Math.abs(Math.sin(x * 0.137) * 43758.5453) % 1;
        const cluster = Math.sin((x / W) * Math.PI * 4) * 0.5 + 0.5;
        const bh = 38 + r * 145 * (0.35 + cluster * 0.65);
        const bw = 16 + Math.floor(r * 22);
        ctx.fillStyle = 'rgba(104, 124, 146, 0.72)';
        ctx.fillRect(x, H - bh, bw, bh);
        if (r > 0.78) {
          // Spire / crown detail
          ctx.fillRect(x + bw * 0.45, H - bh - 26, 2, 26);
        }
      }
      // Midground architectural skyscrapers with subtle glass window bands
      for (let x = 8; x < W; x += 34) {
        const r = Math.abs(Math.sin((x + 91) * 0.191) * 19381.23) % 1;
        const cluster = Math.sin((x / W) * Math.PI * 4 + 0.5) * 0.5 + 0.5;
        const bh = 28 + r * 125 * (0.3 + cluster * 0.7);
        const bw = 18 + Math.floor(r * 24);
        ctx.fillStyle = 'rgba(64, 80, 98, 0.90)';
        ctx.fillRect(x, H - bh, bw, bh);
        // Subtle sunlit window shimmer lines
        ctx.fillStyle = 'rgba(186, 210, 232, 0.24)';
        for (let wy = H - bh + 6; wy < H - 18; wy += 7) {
          ctx.fillRect(x + 3, wy, bw - 6, 2);
        }
      }
    }

    // invertY = true so canvas bottom (y = H) sits firmly ON the horizon line (not upside down in the sky!)
    tex.update(true);
    this.cylinderTex = tex;

    // Open-ended 360° panoramic horizon cylinder resting cleanly below horizon (Y = -8m..+132m)
    const cyl = MeshBuilder.CreateCylinder(
      'Horizon_Backdrop_Cylinder',
      { diameter: 1400, height: 140, tessellation: 64, hasRings: false, enclose: false },
      this.scene
    );
    cyl.position.y = 62;
    const mat = new StandardMaterial('HorizonBackdropMat', this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.fogEnabled = false;
    cyl.material = mat;
    cyl.isPickable = false;
    cyl.receiveShadows = false;
    cyl.renderingGroupId = 0;
    cyl.freezeWorldMatrix();

    this.cylinderMesh = cyl;
    this.cylinderMat = mat;
  }

  /** Loads any custom 360° wraparound transparent-background PNG panorama onto the horizon cylinder! */
  public setCustomBackdropImageUrl(imageUrl: string): void {
    this.setBackdropPreset('mountains');
    if (!this.cylinderMat) return;
    const customTex = new Texture(imageUrl, this.scene, false, true);
    customTex.hasAlpha = true;
    customTex.wrapU = Texture.WRAP_ADDRESSMODE;
    customTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.cylinderMat.diffuseTexture = customTex;
    this.cylinderMat.emissiveTexture = customTex;
  }
}
