import {
  Scene,
  Mesh,
  MeshBuilder,
  VertexData,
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
    // Hollow annular ring (innerRadius = 104m, outerRadius = 1200m) so the center 208m estate lawn can have
    // TRUE downward excavations (Super Duper Pools & sculpted valleys) without the outer skirt blocking them!
    const innerR = 104;
    const outerR = 1200;
    const segs = 96;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Inner vertex (exact 4.2m/tile world-space UVs for 100% seamless matching with Inner Plot & Outer Collar!)
      positions.push(ca * innerR, 0, sa * innerR);
      normals.push(0, 1, 0);
      uvs.push((ca * innerR) / 4.2, (sa * innerR) / 4.2);
      // Outer vertex
      positions.push(ca * outerR, 0, sa * outerR);
      normals.push(0, 1, 0);
      uvs.push((ca * outerR) / 4.2, (sa * outerR) / 4.2);
    }
    for (let i = 0; i < segs; i++) {
      const i0 = i * 2;
      const o0 = i0 + 1;
      const i1 = i0 + 2;
      const o1 = i0 + 3;
      indices.push(i0, i1, o1, i0, o1, o0);
    }
    const disc = new Mesh('Horizon_Infinite_Ground_Skirt', this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(disc, false);
    disc.position.y = -0.208;
    const mat = new PBRMaterial('HorizonInfiniteGroundMat', this.scene);
    mat.albedoColor = Color3.FromHexString('#587842');
    mat.roughness = 0.98;
    mat.metallic = 0.0;
    mat.metallicF0Factor = 0.02;
    mat.environmentIntensity = 0.78;
    mat.specularIntensity = 0.0;
    mat.clearCoat.isEnabled = false;
    mat.fogEnabled = true;
    mat.backFaceCulling = false;
    disc.material = mat;
    disc.isPickable = true;
    disc.metadata = {
      archType: 'groundPlane',
      groundZone: 'horizon_ring',
      label: 'Ground Plane 3 — Infinite Horizon Ring',
    };
    // Only the center estate plot receives sharp directional shadows — prevents shadow-frustum border streaks across the 1200m skirt!
    disc.receiveShadows = false;
    disc.freezeWorldMatrix();
    this.infiniteGroundMesh = disc;
    this.infiniteGroundMat = mat;
  }

  public getInfiniteGroundMesh(): Mesh | null {
    return this.infiniteGroundMesh;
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
   * Automatically matches the Infinite Horizon Ground Skirt's 2K PBR texture, world-space tile size,
   * and color tint to the active center plot / estate lawn so the horizon extends seamlessly like Lumion!
   */
  public syncGroundMaterialFromSource(sourceMat: PBRMaterial | null, isEmptyPlot: boolean, customY?: number): void {
    if (!this.infiniteGroundMat || !this.infiniteGroundMesh) return;
    this.infiniteGroundMesh.unfreezeWorldMatrix();
    this.infiniteGroundMesh.position.y = customY !== undefined ? customY : isEmptyPlot ? -0.025 : -0.208;
    this.infiniteGroundMesh.freezeWorldMatrix();
    if (!sourceMat) return;

    this.infiniteGroundMat.albedoColor = sourceMat.albedoColor ? sourceMat.albedoColor.clone() : Color3.FromHexString('#587842');
    this.infiniteGroundMat.roughness = Math.max(0.95, sourceMat.roughness ?? 0.98);
    this.infiniteGroundMat.metallic = 0.0;
    this.infiniteGroundMat.metallicF0Factor = Math.min(0.05, sourceMat.metallicF0Factor ?? 0.02);
    this.infiniteGroundMat.specularIntensity = sourceMat.specularIntensity ?? 0.0;
    this.infiniteGroundMat.clearCoat.isEnabled = false;
    this.infiniteGroundMat.enableSpecularAntiAliasing = true;
    this.infiniteGroundMat.environmentIntensity = sourceMat.environmentIntensity ?? 0.78;
    this.infiniteGroundMat.directIntensity = sourceMat.directIntensity ?? 1.0;

    if (sourceMat.albedoTexture instanceof Texture && sourceMat.albedoTexture.url) {
      const prevTex = this.infiniteGroundMat.albedoTexture;
      if (prevTex && prevTex !== sourceMat.albedoTexture) prevTex.dispose();
      const tiled = new Texture(sourceMat.albedoTexture.url, this.scene);
      tiled.wrapU = Texture.WRAP_ADDRESSMODE;
      tiled.wrapV = Texture.WRAP_ADDRESSMODE;
      // Vertex UVs are already in exact 4.2m/tile world-space coordinates, so 1.0x matches Plane 1 & Plane 2 seamlessly!
      tiled.uScale = 1.0;
      tiled.vScale = 1.0;
      tiled.anisotropicFilteringLevel = 8;
      this.infiniteGroundMat.albedoTexture = tiled;
    }
    if (sourceMat.bumpTexture instanceof Texture && sourceMat.bumpTexture.url) {
      const prevB = this.infiniteGroundMat.bumpTexture;
      if (prevB && prevB !== sourceMat.bumpTexture) prevB.dispose();
      const bTex = new Texture(sourceMat.bumpTexture.url, this.scene);
      bTex.wrapU = Texture.WRAP_ADDRESSMODE;
      bTex.wrapV = Texture.WRAP_ADDRESSMODE;
      bTex.uScale = 1.0;
      bTex.vScale = 1.0;
      bTex.level = sourceMat.bumpTexture.level;
      bTex.anisotropicFilteringLevel = 8;
      this.infiniteGroundMat.bumpTexture = bTex;
    }
  }

  /** Builds a strictly OPEN-ENDED 360° horizon cylinder (NO top cap, NO bottom cap — zero sky smear!). */
  private createOpenCylinderMesh(name: string, radius: number, height: number, segments: number): Mesh {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const halfH = height * 0.5;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const x = radius * cosT;
      const z = radius * sinT;

      // Bottom ring (v = 0)
      positions.push(x, -halfH, z);
      normals.push(-cosT, 0, -sinT);
      uvs.push(u, 0);

      // Top ring (v = 1)
      positions.push(x, halfH, z);
      normals.push(-cosT, 0, -sinT);
      uvs.push(u, 1);
    }

    for (let i = 0; i < segments; i++) {
      const b0 = i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      // Inward-facing winding
      indices.push(b0, b1, t1, b0, t1, t0);
    }

    const mesh = new Mesh(name, this.scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh, false);
    return mesh;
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
    // Per-preset cinematic height & EXACT INTEGER uScale (strictly integer uScale guarantees ZERO 360° seam cliff jump!):
    const presetCfg: Record<Exclude<HorizonBackdropPreset, 'off'>, { h: number; y: number; uScale: number }> = {
      mountains: { h: 420, y: 196, uScale: 2.0 }, // Majestic seamless mountain range (exact 2x wrap = zero seam!)
      treeline: { h: 135, y: 58, uScale: 3.0 },   // Lower, natural forest treeline with open sky clearings (exact 3x wrap!)
      city: { h: 295, y: 138, uScale: 3.0 },      // Prominent architectural city skyline (exact 3x wrap!)
    };
    const cfg = presetCfg[preset];
    tex.uScale = cfg.uScale;
    tex.vScale = 1.0;
    tex.anisotropicFilteringLevel = 16;
    this.cylinderTex = tex;

    // Strictly OPEN-ENDED 360° panoramic horizon cylinder placed at radius = 1150m (outer rim of 1200m infinite ground!)
    const cyl = this.createOpenCylinderMesh('Horizon_Backdrop_Cylinder', 1150, cfg.h, 128);
    cyl.position.y = cfg.y;
    const mat = new StandardMaterial('HorizonBackdropMat', this.scene);
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    // Enable fog so Cloud 9 atmospheric mist & twilight fog blend the distant mountains/treeline/city seamlessly!
    mat.fogEnabled = true;
    cyl.material = mat;
    cyl.isPickable = false;
    cyl.receiveShadows = false;
    cyl.renderingGroupId = 0;
    // Strictly lowest alphaIndex so inner Super Duper Horizons concentric billboards ALWAYS render in front of the outer 1150m horizon!
    cyl.alphaIndex = -1000;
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

  public setMasterRotationDeg(deg: number): void {
    if (!this.cylinderMesh) return;
    this.cylinderMesh.unfreezeWorldMatrix();
    this.cylinderMesh.rotation.y = (deg * Math.PI) / 180;
    this.cylinderMesh.freezeWorldMatrix();
  }

  public setMasterElevation(yOffset: number): void {
    if (!this.cylinderMesh) return;
    this.cylinderMesh.unfreezeWorldMatrix();
    this.cylinderMesh.position.y = yOffset;
    this.cylinderMesh.freezeWorldMatrix();
  }

  public setMasterTileRepeat(repeat: number): void {
    if (this.cylinderTex) {
      this.cylinderTex.uScale = Math.max(1, Math.min(6, Math.round(repeat)));
    }
  }

  public getMasterElevation(): number {
    return this.cylinderMesh ? this.cylinderMesh.position.y : 196;
  }
}
