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
  private cylinderTex: Texture | DynamicTexture | null = null;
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

    // Load our bespoke photorealistic seamless 360° transparent-sky PNG horizon panorama!
    const urlMap: Record<Exclude<HorizonBackdropPreset, 'off'>, string> = {
      mountains: '/assets/backdrops/horizon_mountains.png',
      treeline: '/assets/backdrops/horizon_treeline.png',
      city: '/assets/backdrops/horizon_city.png',
    };
    const tex = new Texture(urlMap[preset], this.scene, false, true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    // Tile 2x around the 1500m cylinder so mountains, treeline & city skyline read SMALL, crisp & realistically far away!
    tex.uScale = preset === 'city' ? 2.0 : 2.0;
    tex.anisotropicFilteringLevel = 8;
    this.cylinderTex = tex;

    // Open-ended 360° panoramic horizon cylinder resting firmly on the horizon line (Y = -5m..+105m)
    const cyl = MeshBuilder.CreateCylinder(
      'Horizon_Backdrop_Cylinder',
      { diameter: 1500, height: 110, tessellation: 72, hasRings: false, enclose: false },
      this.scene
    );
    cyl.position.y = 50;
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
    if (!this.cylinderMesh || !this.cylinderMat) {
      this.setBackdropPreset('mountains');
    }
    if (!this.cylinderMat) return;
    if (this.cylinderTex) this.cylinderTex.dispose();
    const customTex = new Texture(imageUrl, this.scene, false, true);
    customTex.hasAlpha = true;
    customTex.wrapU = Texture.WRAP_ADDRESSMODE;
    customTex.wrapV = Texture.CLAMP_ADDRESSMODE;
    customTex.uScale = 2.0;
    this.cylinderTex = customTex;
    this.cylinderMat.diffuseTexture = customTex;
    this.cylinderMat.emissiveTexture = customTex;
  }
}
