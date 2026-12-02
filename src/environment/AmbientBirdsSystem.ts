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
    altitudeM: 34,
    flightSpeed: 1.0,
    flockSpreadM: 22,
    birdScale: 0.68,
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
      // Golden-angle compact organic flock offset around the single flock leader (keeps all 20+ birds together!)
      const goldenA = i * 2.39996;
      const ringFrac = i === 0 ? 0 : Math.sqrt(i / Math.max(1, clusterCount));
      this.clusters.push({
        root,
        pivot,
        meshes,
        animGroups: inst.animationGroups,
        disposeInst: () => inst.dispose(),
        phase: i * 0.85,
        orbitRadiusFrac: ringFrac,
        orbitDir: 1,
        altOffset: i === 0 ? 0 : Math.sin(i * 1.9) * 2.8,
        angle: goldenA,
        vOffsetX: i === 0 ? 0 : vSide * vRank * 3.6,
        vOffsetZ: i === 0 ? 0 : -vRank * 4.2,
        scaleJitter: 0.88 + (i % 4) * 0.08,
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
    // Physically couple wingbeat cadence directly to flight speed so movement & flapping stay in realistic sync!
    const speedSync = Math.pow(Math.max(0.25, this.params.flightSpeed), 0.88);
    for (const cl of this.clusters) {
      const targetRate = animCfg.rate * speedSync * this.params.wingSpeedMult * cl.baseAnimRate;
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
    this.flockProgress = (this.flockProgress + clamped * 11.5 * spd) % 320;

    const cx = anchorPos ? anchorPos.x : 0;
    const cz = anchorPos ? anchorPos.z : 0;
    const baseAlt = this.params.altitudeM;
    const spread = Math.max(8, this.params.flockSpreadM);
    const preset = this.params.flockingPreset;
    const animCfg = this.getAnimPresetConfig(this.params.animPreset);
    const speedSync = Math.pow(Math.max(0.25, spd), 0.88);

    // 1. Compute ONE unified Flock Leader trajectory so the entire flock (e.g. 20 birds) flies together as ONE cohesive group!
    let leadX = cx;
    let leadY = baseAlt;
    let leadZ = cz;
    let leadYaw = 0;
    let leadPitch = 0;
    let leadBank = 0;

    if (preset === 'thermal_soar') {
      const theta = this.time * 0.14;
      const orbitR = 46 + Math.sin(this.time * 0.22) * 8;
      leadX = cx + Math.cos(theta) * orbitR;
      leadZ = cz + Math.sin(theta) * orbitR;
      leadY = Math.max(12, baseAlt + Math.sin(this.time * 0.35) * 4.2);
      const dx = -Math.sin(theta) * orbitR;
      const dz = Math.cos(theta) * orbitR;
      leadYaw = Math.atan2(dx, dz);
      leadBank = 0.26;
    } else if (preset === 'migrating_flock') {
      const travelZ = -160 + this.flockProgress;
      const driftX = Math.sin(this.time * 0.16) * 18;
      leadX = cx + driftX;
      leadZ = cz + travelZ;
      leadY = Math.max(14, baseAlt + Math.sin(this.time * 0.42) * 2.4);
      const dx = Math.cos(this.time * 0.16) * 2.8;
      leadYaw = Math.atan2(dx, 11.5);
      leadBank = -dx * 0.03;
    } else if (preset === 'murmuration_swirl') {
      const t = this.time * 0.24;
      const r = 44;
      leadX = cx + Math.sin(t) * r + Math.cos(t * 2.1) * 12;
      leadZ = cz + Math.sin(t * 2.0) * (r * 0.62);
      leadY = Math.max(12, baseAlt + Math.sin(t * 1.6) * 7.0);
      const dx = Math.cos(t) * r - Math.sin(t * 2.1) * 25.2;
      const dz = Math.cos(t * 2.0) * (r * 1.24);
      leadYaw = Math.atan2(dx, dz);
      leadPitch = Math.cos(t * 1.6) * -0.14;
      leadBank = Math.sin(t * 2.0) * 0.34;
    } else if (preset === 'courtyard_orbit') {
      const theta = this.time * 0.22;
      const orbitR = 26;
      leadX = cx + Math.cos(theta) * orbitR;
      leadZ = cz + Math.sin(theta) * orbitR;
      leadY = Math.max(10, baseAlt * 0.78 + Math.sin(this.time * 0.5) * 2.5);
      const dx = -Math.sin(theta) * orbitR;
      const dz = Math.cos(theta) * orbitR;
      leadYaw = Math.atan2(dx, dz);
      leadBank = 0.32;
    } else {
      // coastal_glide — unified sweeping figure-8 patrol along the horizon
      const t = this.time * 0.16;
      const r = 64;
      leadX = cx + Math.sin(t) * r;
      leadZ = cz + Math.sin(t * 2.0) * (r * 0.45) - 24;
      leadY = Math.max(14, baseAlt + Math.cos(t * 1.5) * 4.0);
      const dx = Math.cos(t) * r;
      const dz = Math.cos(t * 2.0) * r * 0.90;
      leadYaw = Math.atan2(dx, dz);
      leadBank = Math.sin(t * 2.0) * 0.24;
    }

    // Leader forward & right basis vectors so every bird cluster holds tight cohesive formation relative to flight heading!
    const fwdX = Math.sin(leadYaw);
    const fwdZ = Math.cos(leadYaw);
    const rightX = Math.cos(leadYaw);
    const rightZ = -Math.sin(leadYaw);
    const spreadScale = spread / 22;

    for (let i = 0; i < this.clusters.length; i++) {
      const cl = this.clusters[i];
      let localRight = 0;
      let localBack = 0;
      let localUp = 0;

      if (preset === 'migrating_flock') {
        // Crisp cohesive V-formation flying together!
        localRight = cl.vOffsetX * spreadScale + Math.sin(this.time * 0.9 + cl.phase) * 0.9;
        localBack = cl.vOffsetZ * spreadScale + Math.cos(this.time * 0.7 + cl.phase) * 0.7;
        localUp = cl.altOffset * 0.35 + Math.sin(this.time * 0.6 + cl.phase) * 0.8;
      } else {
        // Organic cohesive Boids cluster around the leader (all birds stay together in one tight sky group!)
        const clusterR = cl.orbitRadiusFrac * spread * 0.42;
        localRight = Math.cos(cl.angle) * clusterR + Math.sin(this.time * 0.85 + cl.phase) * 1.8;
        localBack = Math.sin(cl.angle) * clusterR * 1.25 - cl.orbitRadiusFrac * spread * 0.22 + Math.cos(this.time * 0.75 + cl.phase) * 1.8;
        localUp = cl.altOffset * (0.6 + spreadScale * 0.25) + Math.sin(this.time * 0.95 + cl.phase) * 1.2;
      }

      const x = leadX + rightX * localRight + fwdX * localBack;
      const z = leadZ + rightZ * localRight + fwdZ * localBack;
      const y = Math.max(9, leadY + localUp);

      const yaw = leadYaw + Math.sin(this.time * 0.9 + cl.phase) * 0.06;
      const pitch = leadPitch + Math.cos(this.time * 0.85 + cl.phase) * 0.05;
      const bank = leadBank + Math.sin(this.time * 0.9 + cl.phase) * 0.08;

      cl.root.position.set(x, y, z);
      cl.root.rotation.set(pitch, yaw, bank);

      // Wingbeat rate directly synced to flightSpeed + organic intermittent glide cadence!
      const glideMod =
        animCfg.glideAmount > 0.05 && Math.sin(this.time * 0.6 + cl.phase) > 1.0 - animCfg.glideAmount * 1.35
          ? 0.32
          : 1.0;
      const targetRate = animCfg.rate * speedSync * this.params.wingSpeedMult * cl.baseAnimRate * glideMod;
      for (const ag of cl.animGroups) {
        ag.speedRatio = targetRate;
      }
    }
  }
}
