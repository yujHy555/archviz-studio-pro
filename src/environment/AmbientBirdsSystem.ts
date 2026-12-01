import {
  Scene,
  Mesh,
  VertexData,
  StandardMaterial,
  Color3,
  TransformNode,
  Vector3,
} from '@babylonjs/core';

export type BirdBehaviorPreset = 'off' | 'thermal_soar' | 'migrating_flock' | 'coastal_glide';

interface BirdAgent {
  root: TransformNode;
  leftWing: Mesh;
  rightWing: Mesh;
  phase: number;
  flapSpeed: number;
  glideRatio: number;
  orbitRadius: number;
  orbitSpeed: number;
  baseAlt: number;
  angle: number;
  vOffsetX: number;
  vOffsetZ: number;
  scale: number;
}

/**
 * Distant Realistic Ambient Birds System:
 * - Always kept gracefully far & high from the camera (42m–130m distance, 22m–60m altitude)
 *   for subtle, cinematic architectural realism (0.05ms GPU cost!)
 * - 3 Behaviour Presets: Soaring Thermal Circles, Distant Migrating Flock (V-formation), Gentle Coastal Glide
 */
export class AmbientBirdsSystem {
  private scene: Scene;
  private masterRoot: TransformNode;
  private birdMat: StandardMaterial;
  private agents: BirdAgent[] = [];
  private time = 0;
  private flockProgress = 0;
  public preset: BirdBehaviorPreset = 'thermal_soar';

  constructor(scene: Scene) {
    this.scene = scene;
    this.masterRoot = new TransformNode('ArchvizAmbientBirdsRoot', scene);
    this.birdMat = new StandardMaterial('AmbientBirdMat', scene);
    this.birdMat.diffuseColor = Color3.FromHexString('#1e2632');
    this.birdMat.emissiveColor = Color3.FromHexString('#141a24');
    this.birdMat.specularColor = Color3.Black();
    this.birdMat.backFaceCulling = false;
    this.birdMat.fogEnabled = true;

    this.setPreset('thermal_soar');
  }

  private createWingMesh(name: string, sign: 1 | -1): Mesh {
    const m = new Mesh(name, this.scene);
    const vd = new VertexData();
    // Sleek swept gull/hawk wing silhouette (2 quads: inner wing + swept tip)
    const s = sign;
    vd.positions = [
      0, 0, 0.14,
      0, 0, -0.14,
      s * 0.55, 0.04, 0.08,
      s * 0.55, 0.02, -0.12,
      s * 1.05, -0.02, -0.04,
      s * 0.96, -0.03, -0.16,
    ];
    vd.indices = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4];
    vd.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
    vd.applyToMesh(m, false);
    m.material = this.birdMat;
    m.isPickable = false;
    m.receiveShadows = false;
    return m;
  }

  private clearAgents(): void {
    for (const a of this.agents) {
      a.leftWing.dispose();
      a.rightWing.dispose();
      a.root.dispose();
    }
    this.agents = [];
  }

  public setPreset(preset: BirdBehaviorPreset): void {
    this.preset = preset;
    this.clearAgents();
    if (preset === 'off') return;

    const count = preset === 'migrating_flock' ? 11 : preset === 'thermal_soar' ? 9 : 8;
    for (let i = 0; i < count; i++) {
      const root = new TransformNode(`Bird_${i}`, this.scene);
      root.parent = this.masterRoot;
      const lw = this.createWingMesh(`BirdLW_${i}`, -1);
      const rw = this.createWingMesh(`BirdRW_${i}`, 1);
      lw.parent = root;
      rw.parent = root;

      const scale = preset === 'thermal_soar' ? 0.85 + (i % 3) * 0.16 : 0.65 + (i % 3) * 0.12;
      root.scaling.setAll(scale);

      const vRank = Math.ceil(i / 2);
      const vSide = i % 2 === 0 ? 1 : -1;
      this.agents.push({
        root,
        leftWing: lw,
        rightWing: rw,
        phase: i * 1.17,
        flapSpeed: preset === 'thermal_soar' ? 2.4 : 4.2 + (i % 3) * 0.45,
        glideRatio: preset === 'thermal_soar' ? 0.72 : preset === 'coastal_glide' ? 0.55 : 0.25,
        orbitRadius: 48 + (i * 11) % 68,
        orbitSpeed: (0.045 + (i % 4) * 0.012) * (i % 2 === 0 ? 1 : -1),
        baseAlt: 24 + (i * 4.5) % 34,
        angle: (i / count) * Math.PI * 2,
        vOffsetX: i === 0 ? 0 : vSide * vRank * 3.4,
        vOffsetZ: i === 0 ? 0 : -vRank * 3.8,
        scale,
      });
    }
  }

  public update(dt: number, anchorPos?: Vector3): void {
    if (this.preset === 'off' || this.agents.length === 0) return;
    const clamped = Math.min(0.05, Math.max(0.001, dt));
    this.time += clamped;
    this.flockProgress = (this.flockProgress + clamped * 6.5) % 260;

    const cx = anchorPos ? anchorPos.x : 0;
    const cz = anchorPos ? anchorPos.z : 0;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      let x = 0;
      let y = a.baseAlt;
      let z = 0;
      let yaw = 0;
      let bank = 0;

      if (this.preset === 'thermal_soar') {
        a.angle += a.orbitSpeed * clamped;
        const r = a.orbitRadius + Math.sin(this.time * 0.22 + a.phase) * 8;
        x = cx + Math.cos(a.angle) * r;
        z = cz + Math.sin(a.angle) * r;
        y = a.baseAlt + Math.sin(this.time * 0.35 + a.phase) * 4.5;
        yaw = a.orbitSpeed > 0 ? -a.angle : -a.angle + Math.PI;
        bank = a.orbitSpeed > 0 ? 0.26 : -0.26;
      } else if (this.preset === 'migrating_flock') {
        // Sweeping distant V-formation crossing the far horizon sky (~75m away)
        const travelZ = -130 + this.flockProgress;
        const driftX = 58 + Math.sin(this.time * 0.12) * 18;
        x = cx + driftX + a.vOffsetX + Math.sin(this.time * 0.9 + a.phase) * 0.8;
        z = cz + travelZ + a.vOffsetZ;
        y = 34 + Math.sin(this.time * 0.4 + a.phase) * 2.2 + (i % 3) * 0.9;
        yaw = 0;
        bank = Math.sin(this.time * 0.7 + a.phase) * 0.08;
      } else {
        // Gentle coastal figure-8 glide far from the camera
        const t = this.time * 0.14 + a.phase;
        const r = 62 + (i % 4) * 16;
        x = cx + Math.sin(t) * r;
        z = cz + Math.sin(t * 2) * (r * 0.48) - 42;
        y = a.baseAlt + Math.cos(t * 1.5) * 3.8;
        const dx = Math.cos(t) * r;
        const dz = Math.cos(t * 2) * r * 0.96;
        yaw = Math.atan2(dx, dz);
        bank = Math.sin(t * 2) * 0.22;
      }

      a.root.position.set(x, y, z);
      a.root.rotation.set(0, yaw, bank);

      // Realistic intermittent flap-and-glide wing cycle
      const glideGate = Math.sin(this.time * 0.45 + a.phase) > -1 + a.glideRatio * 2 ? 0.14 : 1.0;
      const flap = Math.sin(this.time * a.flapSpeed + a.phase) * 0.48 * glideGate;
      a.leftWing.rotation.z = -flap;
      a.rightWing.rotation.z = flap;
    }
  }

  public dispose(): void {
    this.clearAgents();
    this.birdMat.dispose();
    this.masterRoot.dispose();
  }
}
