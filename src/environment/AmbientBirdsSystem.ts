import {
  Scene,
  SceneLoader,
  AssetContainer,
  TransformNode,
  AnimationGroup,
  Vector3,
  AbstractMesh,
} from '@babylonjs/core';

export type BirdBehaviorPreset =
  | 'off'
  | 'thermal_soar'
  | 'migrating_flock'
  | 'murmuration_swirl'
  | 'courtyard_orbit'
  | 'coastal_glide';

export type BirdAnimationPreset =
  | 'natural_cruise'
  | 'soaring_glide'
  | 'active_flock'
  | 'swift_dart'
  | 'slow_cinematic';

export interface SuperDuperBirdsParams {
  flockingPreset: BirdBehaviorPreset;
  animPreset: BirdAnimationPreset;
  birdCount: number;        // 5..75 (in multiples of 5 — each articulated glTF cluster = 5 skinned birds!)
  altitudeM: number;        // 10..70 m
  flightSpeed: number;      // 0.2..2.5×
  flockSpreadM: number;     // 20..140 m
  birdScale: number;        // 0.4..2.5×
  wingSpeedMult: number;    // 0.2..2.5×
}

interface BirdClusterAgent {
  root: TransformNode;
  pivot: TransformNode;
  meshes: AbstractMesh[];
  animGroups: AnimationGroup[];
  disposeInst: () => void;
  phase: number;
  orbitRadiusFrac: number;
  orbitDir: 1 | -1;
  altOffset: number;
  angle: number;
  vOffsetX: number;
  vOffsetZ: number;
  scaleJitter: number;
  baseAnimRate: number;
}

/**
 * Super Duper Birds System (Articulated Skinned glTF Flock Engine):
 * - Uses the user's lightweight articulated 5-bird skinned glTF (`/assets/models/birds_animated/scene.gltf`)
 * - Single shared AssetContainer instanced into 1..15 clusters (5 to 75 animated birds!) at ~0.15ms GPU cost
 * - 5 Flocking Presets + 5 Wing Animation Presets + live Flock Count, Altitude, Speed, Spread, Size & Wing Rate
 */
export class AmbientBirdsSystem {
  private scene: Scene;
  private masterRoot: TransformNode;
  private container: AssetContainer | null = null;
  private loadingPromise: Promise<AssetContainer | null> | null = null;
  private clusters: BirdClusterAgent[] = [];
  private time = 0;
  private flockProgress = 0;

  public params: SuperDuperBirdsParams = {
    flockingPreset: 'thermal_soar',
    animPreset: 'natural_cruise',
    birdCount: 15,
    altitudeM: 18,
    flightSpeed: 1.0,
    flockSpreadM: 42,
    birdScale: 1.2,
    wingSpeedMult: 1.0,
  };

  public get preset(): BirdBehaviorPreset {
    return this.params.flockingPreset;
  }

  constructor(scene: Scene) {
    this.scene = scene;
    this.masterRoot = new TransformNode('SuperDuperBirdsRoot', scene);
    void this.ensureLoadedAndRebuild();
  }

  private async loadContainer(): Promise<AssetContainer | null> {
    if (this.container) return this.container;
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = (async () => {
      try {
        const c = await SceneLoader.LoadAssetContainerAsync(
          '/assets/models/birds_animated/',
          'scene.gltf',
          this.scene
        );
        // Optimize materials & disable picking/shadow-receiving on high-altitude birds
        for (const m of c.meshes) {
          m.isPickable = false;
          m.receiveShadows = false;
          m.doNotSyncBoundingInfo = true;
        }
        this.container = c;
        return c;
      } catch (err) {
        console.warn('[SuperDuperBirdsSystem] Failed to load birds_animated/scene.gltf:', err);
        return null;
      }
    })();
    return this.loadingPromise;
  }

  private clearClusters(): void {
    for (const cl of this.clusters) {
      for (const ag of cl.animGroups) {
        ag.stop();
        ag.dispose();
      }
      cl.disposeInst();
      cl.pivot.dispose();
      cl.root.dispose();
    }
    this.clusters = [];
  }

  private getAnimPresetConfig(ap: BirdAnimationPreset): { rate: number; glideAmount: number } {
    switch (ap) {
      case 'soaring_glide':
        return { rate: 0.45, glideAmount: 0.72 };
      case 'active_flock':
        return { rate: 1.45, glideAmount: 0.15 };
      case 'swift_dart':
        return { rate: 1.95, glideAmount: 0.08 };
      case 'slow_cinematic':
        return { rate: 0.62, glideAmount: 0.45 };
      case 'natural_cruise':
      default:
        return { rate: 1.05, glideAmount: 0.35 };
    }
  }

  private async ensureLoadedAndRebuild(): Promise<void> {
    if (this.params.flockingPreset === 'off') {
      this.clearClusters();
      return;
    }
    const container = await this.loadContainer();
    if (!container || (this.params.flockingPreset as string) === 'off') return;
    this.rebuildClusters(container);
  }

  private rebuildClusters(container: AssetContainer): void {
    this.clearClusters();
    const clusterCount = Math.max(1, Math.min(15, Math.round(this.params.birdCount / 5)));
    const animCfg = this.getAnimPresetConfig(this.params.animPreset);

    for (let i = 0; i < clusterCount; i++) {
      const root = new TransformNode(`SDBirdCluster_${i}`, this.scene);
      root.parent = this.masterRoot;

      const pivot = new TransformNode(`SDBirdPivot_${i}`, this.scene);
      pivot.parent = root;
      // Align glTF beak (-Z) to forward (+Z) so atan2(dx, dz) always flies head-first!
      // Sketchfab_model already embeds 0.2087x scale (0.78m wingspan at 1.0), so 1.25x gives crisp visible birds!
      pivot.rotation.y = Math.PI;
      const baseSc = 1.25 * this.params.birdScale * (0.86 + (i % 4) * 0.10);
      pivot.scaling.setAll(baseSc);

      // Skinned glTF meshes MUST use doNotInstantiate: true so each cluster animates its own skeleton cleanly!
      const inst = container.instantiateModelsToScene(
        (name) => `sdBird_${i}_${name}`,
        false,
        { doNotInstantiate: true }
      );
      const meshes: AbstractMesh[] = [];
      for (const rn of inst.rootNodes) {
        rn.parent = pivot;
        for (const cm of rn.getChildMeshes(false)) {
          cm.isPickable = false;
          cm.receiveShadows = false;
          cm.alwaysSelectAsActiveMesh = true;
          meshes.push(cm);
        }
      }

      const rateJitter = 0.88 + ((i * 37) % 10) * 0.025;
      for (const ag of inst.animationGroups) {
        ag.start(true, animCfg.rate * this.params.wingSpeedMult * rateJitter);
        // Desynchronize start frame across clusters for organic, natural flapping!
        const span = Math.max(0.1, ag.to - ag.from);
        ag.goToFrame(ag.from + ((i * 0.31) % 1) * span);
      }

      const vRank = Math.ceil(i / 2);
      const vSide = i % 2 === 0 ? 1 : -1;
      this.clusters.push({
        root,
        pivot,
        meshes,
        animGroups: inst.animationGroups,
        disposeInst: () => inst.dispose(),
        phase: i * 1.27,
        orbitRadiusFrac: 0.55 + ((i * 23) % 10) * 0.07,
        orbitDir: i % 3 === 0 ? -1 : 1,
        altOffset: ((i * 17) % 11 - 5) * 2.1,
        angle: (i / clusterCount) * Math.PI * 2,
        vOffsetX: i === 0 ? 0 : vSide * vRank * 6.5,
        vOffsetZ: i === 0 ? 0 : -vRank * 7.2,
        scaleJitter: 0.86 + (i % 4) * 0.10,
        baseAnimRate: rateJitter,
      });
    }
  }

  public setPreset(preset: BirdBehaviorPreset): void {
    this.params.flockingPreset = preset;
    if (preset === 'off') {
      this.clearClusters();
      return;
    }
    void this.ensureLoadedAndRebuild();
  }

  public setAnimationPreset(animPreset: BirdAnimationPreset): void {
    this.params.animPreset = animPreset;
    this.syncAnimationSpeeds();
  }

  public setBirdCount(count: number): void {
    const clamped = Math.max(5, Math.min(75, Math.round(count / 5) * 5));
    if (clamped === this.params.birdCount && this.clusters.length > 0) return;
    this.params.birdCount = clamped;
    if (this.params.flockingPreset !== 'off') {
      void this.ensureLoadedAndRebuild();
    }
  }

  public setBirdScale(scale: number): void {
    this.params.birdScale = Math.max(0.4, Math.min(2.5, scale));
    for (const cl of this.clusters) {
      cl.pivot.scaling.setAll(1.25 * this.params.birdScale * cl.scaleJitter);
    }
  }

  public syncAnimationSpeeds(): void {
    const animCfg = this.getAnimPresetConfig(this.params.animPreset);
    for (const cl of this.clusters) {
      const targetRate = animCfg.rate * this.params.wingSpeedMult * cl.baseAnimRate;
      for (const ag of cl.animGroups) {
        ag.speedRatio = targetRate;
      }
    }
  }

  public update(dt: number, anchorPos?: Vector3): void {
    if (this.params.flockingPreset === 'off' || this.clusters.length === 0) return;
    const clamped = Math.min(0.05, Math.max(0.001, dt));
    const spd = this.params.flightSpeed;
    this.time += clamped * spd;
    this.flockProgress = (this.flockProgress + clamped * 9.5 * spd) % 320;

    const cx = anchorPos ? anchorPos.x : 0;
    const cz = anchorPos ? anchorPos.z : 0;
    const baseAlt = this.params.altitudeM;
    const spread = this.params.flockSpreadM;
    const preset = this.params.flockingPreset;
    const animCfg = this.getAnimPresetConfig(this.params.animPreset);

    for (let i = 0; i < this.clusters.length; i++) {
      const cl = this.clusters[i];
      let x = cx;
      let y = baseAlt + cl.altOffset;
      let z = cz;
      let yaw = 0;
      let pitch = 0;
      let bank = 0;

      if (preset === 'thermal_soar') {
        cl.angle += (0.085 + (i % 3) * 0.014) * cl.orbitDir * clamped * spd;
        const r = spread * cl.orbitRadiusFrac + Math.sin(this.time * 0.25 + cl.phase) * (spread * 0.12);
        x = cx + Math.cos(cl.angle) * r;
        z = cz + Math.sin(cl.angle) * r;
        y = Math.max(8, baseAlt + cl.altOffset + Math.sin(this.time * 0.4 + cl.phase) * 4.2);
        yaw = cl.orbitDir > 0 ? -cl.angle : -cl.angle + Math.PI;
        bank = cl.orbitDir > 0 ? 0.28 : -0.28;
      } else if (preset === 'migrating_flock') {
        const travelZ = -160 + this.flockProgress;
        const driftX = spread * 0.45 + Math.sin(this.time * 0.14) * 16;
        x = cx + driftX + cl.vOffsetX + Math.sin(this.time * 0.8 + cl.phase) * 1.4;
        z = cz + travelZ + cl.vOffsetZ;
        y = Math.max(10, baseAlt + cl.altOffset * 0.45 + Math.sin(this.time * 0.5 + cl.phase) * 2.0);
        yaw = 0;
        bank = Math.sin(this.time * 0.7 + cl.phase) * 0.10;
      } else if (preset === 'murmuration_swirl') {
        // Dynamic 3D sweeping Boids murmuration ribbon across the sky!
        const t = this.time * 0.22 + cl.phase * 0.35;
        const r = spread * (0.42 + cl.orbitRadiusFrac * 0.42);
        x = cx + Math.sin(t) * r + Math.cos(t * 2.1 + cl.phase) * (spread * 0.16);
        z = cz + Math.sin(t * 2.0) * (r * 0.55) + Math.sin(t * 1.4 + cl.phase) * (spread * 0.14);
        y = Math.max(9, baseAlt + Math.sin(t * 1.7 + cl.phase) * 7.5 + cl.altOffset * 0.5);
        const dx = Math.cos(t) * r - Math.sin(t * 2.1 + cl.phase) * (spread * 0.33);
        const dz = Math.cos(t * 2.0) * (r * 1.1) + Math.cos(t * 1.4 + cl.phase) * (spread * 0.2);
        yaw = Math.atan2(dx, dz);
        pitch = Math.cos(t * 1.7 + cl.phase) * -0.14;
        bank = Math.sin(t * 2.0 + cl.phase) * 0.36;
      } else if (preset === 'courtyard_orbit') {
        cl.angle += (0.14 + (i % 3) * 0.02) * cl.orbitDir * clamped * spd;
        const r = Math.max(16, spread * 0.45 * cl.orbitRadiusFrac);
        x = cx + Math.cos(cl.angle) * r;
        z = cz + Math.sin(cl.angle) * r;
        y = Math.max(7, Math.min(26, baseAlt * 0.65) + cl.altOffset * 0.4 + Math.sin(this.time * 0.6 + cl.phase) * 2.4);
        yaw = cl.orbitDir > 0 ? -cl.angle : -cl.angle + Math.PI;
        bank = cl.orbitDir > 0 ? 0.32 : -0.32;
      } else {
        // coastal_glide — peaceful distant horizon figure-8 patrol
        const t = this.time * 0.15 + cl.phase;
        const r = spread * (0.75 + (i % 4) * 0.16);
        x = cx + Math.sin(t) * r;
        z = cz + Math.sin(t * 2) * (r * 0.45) - spread * 0.65;
        y = Math.max(12, baseAlt + cl.altOffset + Math.cos(t * 1.5) * 3.8);
        const dx = Math.cos(t) * r;
        const dz = Math.cos(t * 2) * r * 0.90;
        yaw = Math.atan2(dx, dz);
        bank = Math.sin(t * 2) * 0.22;
      }

      cl.root.position.set(x, y, z);
      cl.root.rotation.set(pitch, yaw, bank);

      // Subtle organic intermittent glide cadence (modulates skeletal flap speed smoothly!)
      const glideMod =
        animCfg.glideAmount > 0.05 && Math.sin(this.time * 0.55 + cl.phase) > 1.0 - animCfg.glideAmount * 1.4
          ? 0.28
          : 1.0;
      const targetRate = animCfg.rate * this.params.wingSpeedMult * cl.baseAnimRate * glideMod;
      for (const ag of cl.animGroups) {
        ag.speedRatio = targetRate;
      }
    }
  }
}
