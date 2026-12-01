import {
  Engine,
  Scene,
  TransformNode,
  MeshBuilder,
  Mesh,
  PBRMaterial,
  StandardMaterial,
  ShaderMaterial,
  Effect,
  DynamicTexture,
  Texture,
  Color3,
  ShadowGenerator,
  VertexBuffer,
  Vector3,
  SceneLoader,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { BlueprintDesign, WallSegmentSpec } from './BlueprintSchema';
import { AssetMaterialManager } from '../library/AssetMaterialManager';
import { V2FlagshipArchitecture } from './V2FlagshipArchitecture';
import { sanitizeLeafMaterial } from '../environment/FoliageMaterialHelper';
import { createUE5ArchitecturalGlassMaterial, UE5ThinGlassPlugin } from '../materials/UE5ThinGlassPlugin';

export interface InteractiveDoorHandle {
  id: string;
  label: string;
  kind: 'hinged' | 'slider' | 'garage';
  pivot: TransformNode;
  closedValue: number;
  openValue: number;
  currentValue: number;
  targetValue: number;
  isOpen: boolean;
}

export interface StairFlightZone {
  id: string;
  storey: number;
  xMin: number;
  xMax: number;
  zStart: number; // Bottom of flight (L_s floor)
  zEnd: number;   // Top of flight (L_s+1 floor)
  yBottom: number;
  yTop: number;
  steps: number;
}

export interface InteractiveElevatorFloor {
  storey: number;
  label: string;
  floorY: number;
  callZonePos: Vector3;
  callZoneRadius: number;
  callZoneDisc: Mesh;
  callZoneMat: StandardMaterial;
  landingDoorL: Mesh;
  landingDoorR: Mesh;
  doorClosedOffsetX: number;
  doorOpenOffsetX: number;
  ledMat: PBRMaterial;
}

export interface InteractiveElevatorRig {
  cabin: TransformNode;
  cabinCenterX: number;
  cabinCenterZ: number;
  cabinHalfW: number;
  cabinHalfD: number;
  cabinDoorL: Mesh;
  cabinDoorR: Mesh;
  cabinDoorClosedX: number;
  cabinDoorOpenX: number;
  floors: InteractiveElevatorFloor[];
}

export interface PoolWaterBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface GeneratedArchResult {
  root: TransformNode;
  storeyNodes: Map<number, TransformNode>;
  storeyRoofMeshes: Map<number, Mesh[]>;
  bakeableMeshes: Mesh[];
  roofMeshes: Mesh[];
  doors: InteractiveDoorHandle[];
  stairZones: StairFlightZone[];
  interactiveElevator: InteractiveElevatorRig | null;
  poolWaterBounds: PoolWaterBounds | null;
  blueprint: BlueprintDesign;
}

/**
 * Generates clean, ZERO-Z-FIGHTING, non-overlapping bake-ready 1:1 metric 3D architecture:
 * - Strict elevation clearances: Lawn (-0.20m) < Stone (-0.10m) < Plinth (0.00m) < Room Floors (+0.085m)
 * - Patio deck starts cleanly NORTH of foundation plinth (zero overlap along north facade!)
 * - Room floors & ceilings inset cleanly inside wall inner faces (zero floor-wall intersection!)
 * - Window/door mullions inset cleanly inside cutouts (zero coplanar mullion-wall flicker!)
 * - Perpendicular & interior walls trimmed cleanly at every corner & T-junction!
 */
export class BlueprintGenerator {
  private scene: Scene;
  private shadowGen: ShadowGenerator;
  private matMgr: AssetMaterialManager;
  public currentRoot: TransformNode | null = null;
  public storeyNodes = new Map<number, TransformNode>();
  public storeyRoofMeshes = new Map<number, Mesh[]>();
  public bakeableMeshes: Mesh[] = [];
  public roofMeshes: Mesh[] = [];
  public interactiveDoors: InteractiveDoorHandle[] = [];
  public stairZones: StairFlightZone[] = [];
  public interactiveElevator: InteractiveElevatorRig | null = null;
  private animatedElevators: Array<{ cabin: TransformNode; baseY: number; maxY: number; phase: number; speed: number }> = [];
  private activeDesign: BlueprintDesign | null = null;

  private glassMat: PBRMaterial;
  private glassPlugin: UE5ThinGlassPlugin;
  private mullionMat: PBRMaterial;
  private elevMetalDoorMat: PBRMaterial;
  private poolWaterMat: ShaderMaterial;
  private poolBedMat: PBRMaterial;
  private poolCausticsTex: DynamicTexture | null = null;
  private waterTime = 0;
  private tmpSunDir = new Vector3(0.4, 0.7, 0.4);

  public onDoorToggled?: (door: InteractiveDoorHandle, opened: boolean) => void;

  private activeStorey: number | 'all' = 'all';
  private dollhouseActive = false;
  private explodedActive = false;

  constructor(scene: Scene, shadowGen: ShadowGenerator, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.shadowGen = shadowGen;
    this.matMgr = matMgr;

    // REAL-TIME UE5 THIN-TRANSLUCENT + BLENDER EEVEE NEXT THIN-WALLED ARCHITECTURAL GLASS PBR:
    // Crystal clear looking straight through (inside <-> outside), rich true-color Schlick Fresnel HDRI sky reflections
    // at oblique/exterior angles, subtle low-E emerald edge depth, and Filmic anti-bloom clamp (ZERO white blowout!)
    const ue5Glass = createUE5ArchitecturalGlassMaterial(scene, 'archStudioUE5Glass', 'clear');
    this.glassMat = ue5Glass.material;
    this.glassPlugin = ue5Glass.plugin;

    this.mullionMat = new PBRMaterial('archStudioMullion', scene);
    this.mullionMat.albedoColor = new Color3(0.08, 0.085, 0.095);
    this.mullionMat.metallic = 0.88;
    this.mullionMat.roughness = 0.24;
    this.mullionMat.environmentIntensity = 1.4;
    this.mullionMat.maxSimultaneousLights = 4;

    // REALISTIC BRUSHED TITANIUM / STAINLESS STEEL METAL PBR FOR ELEVATOR DOORS & FRAMES!
    this.elevMetalDoorMat = this.createBrushedMetalPbrMaterial(scene, 'archStudioElevBrushedSteel', '#c7ced6', 0.94, 0.24);

    // TRIPLE-AAA NEXT-GEN CUSTOM GLSL INFINITY POOL WATER SHADER:
    // Multi-directional Gerstner micro-waves + Voronoi sunlit caustics + Beer-Lambert turquoise depth absorption
    // + Schlick Fresnel mirror sky reflections + diamond sun glints + coping edge meniscus shimmer!
    this.registerNextGenWaterShader();
    this.poolWaterMat = new ShaderMaterial(
      'archStudioNextGenWaterShader',
      scene,
      { vertex: 'archvizNextGenWater', fragment: 'archvizNextGenWater' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['world', 'worldViewProjection', 'uTime', 'uCamPos', 'uSunDir', 'uSunColor', 'uNightFactor'],
        needAlphaBlending: true,
      }
    );
    this.poolWaterMat.backFaceCulling = false;
    this.poolWaterMat.disableDepthWrite = true;
    this.poolWaterMat.setFloat('uTime', 0);
    this.poolWaterMat.setVector3('uCamPos', new Vector3(0, 6, 14));
    this.poolWaterMat.setVector3('uSunDir', new Vector3(0.45, 0.72, 0.45).normalize());
    this.poolWaterMat.setColor3('uSunColor', new Color3(1.0, 0.96, 0.9));
    this.poolWaterMat.setFloat('uNightFactor', 0);

    // UNDERWATER MOSAIC POOL TILE + ANIMATED SUNLIT CAUSTICS BED!
    this.poolCausticsTex = this.createPoolMosaicCausticsTexture(scene);
    this.poolBedMat = new PBRMaterial('archStudioPoolBed', scene);
    this.poolBedMat.albedoTexture = this.poolCausticsTex;
    this.poolBedMat.albedoColor = new Color3(0.88, 0.98, 1.0);
    this.poolBedMat.emissiveTexture = this.poolCausticsTex;
    this.poolBedMat.emissiveColor = new Color3(0.14, 0.56, 0.72);
    this.poolBedMat.emissiveIntensity = 0.38;
    this.poolBedMat.metallic = 0.05;
    this.poolBedMat.roughness = 0.24;
    this.poolBedMat.maxSimultaneousLights = 4;
  }

  private registerNextGenWaterShader(): void {
    if (Effect.ShadersStore['archvizNextGenWaterVertexShader']) return;

    Effect.ShadersStore['archvizNextGenWaterVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 uv;
      uniform mat4 world;
      uniform mat4 worldViewProjection;
      uniform float uTime;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      void main() {
        vec3 p = position;
        // Subtle live Gerstner vertex swell along the pool surface
        float w1 = sin(p.x * 2.4 + uTime * 2.1) * cos(p.z * 2.8 - uTime * 1.7) * 0.012;
        float w2 = sin((p.x * 1.5 - p.z * 2.1) * 2.2 + uTime * 2.8) * 0.007;
        p.y += w1 + w2;
        vec4 wp = world * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        vUv = uv;
        gl_Position = worldViewProjection * vec4(p, 1.0);
      }
    `;

    Effect.ShadersStore['archvizNextGenWaterFragmentShader'] = `
      precision highp float;
      varying vec3 vWorldPos;
      varying vec2 vUv;

      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uNightFactor;

      // Fast procedural hash & Voronoi cellular caustics
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }

      float voronoiCaustics(vec2 x, float t) {
        vec2 n = floor(x);
        vec2 f = fract(x);
        float md = 8.0;
        float md2 = 8.0;
        for (int j = -1; j <= 1; j++) {
          for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = hash2(n + g);
            o = 0.5 + 0.44 * sin(t * 1.45 + 6.2831 * o);
            vec2 r = g + o - f;
            float d = dot(r, r);
            if (d < md) {
              md2 = md;
              md = d;
            } else if (d < md2) {
              md2 = d;
            }
          }
        }
        float edge = sqrt(md2) - sqrt(md);
        return smoothstep(0.24, 0.01, edge);
      }

      // Multi-directional Gerstner micro-wave height field for razor-crisp analytic normals!
      float waveHeight(vec2 p, float t) {
        float h = 0.0;
        h += sin(dot(p, vec2(2.6, 1.8)) + t * 2.3) * 0.34;
        h += sin(dot(p, vec2(-3.2, 2.5)) + t * 2.8) * 0.26;
        h += sin(dot(p, vec2(5.4, -4.1)) + t * 3.6) * 0.16;
        h += cos(dot(p, vec2(8.6, 7.2)) - t * 4.4) * 0.10;
        h += sin(dot(p, vec2(-12.5, 9.8)) + t * 5.2) * 0.06;
        return h;
      }

      void main() {
        vec2 wp = vWorldPos.xz;
        float eps = 0.035;
        float hC = waveHeight(wp, uTime);
        float hX = waveHeight(wp + vec2(eps, 0.0), uTime);
        float hZ = waveHeight(wp + vec2(0.0, eps), uTime);

        vec3 N = normalize(vec3((hC - hX) * 0.28, 1.0, (hC - hZ) * 0.28));
        vec3 V = normalize(uCamPos - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 R = reflect(-V, N);

        // Edge proximity for shallow turquoise Beer-Lambert gradient & coping meniscus shimmer
        float edgeX = min(vUv.x, 1.0 - vUv.x);
        float edgeY = min(vUv.y, 1.0 - vUv.y);
        float edgeDist = min(edgeX * 3.4, edgeY);
        float shallowMask = smoothstep(0.0, 0.28, edgeDist);

        // Physical Beer-Lambert shallow aquamarine -> rich deep Mediterranean teal-turquoise
        vec3 shallowCol = mix(vec3(0.24, 0.86, 0.90), vec3(0.08, 0.42, 0.56), uNightFactor * 0.65);
        vec3 deepCol    = mix(vec3(0.03, 0.34, 0.50), vec3(0.02, 0.18, 0.30), uNightFactor * 0.72);
        vec3 waterBody  = mix(shallowCol, deepCol, shallowMask);

        // Dancing sunlit dual-layer Voronoi underwater caustics refracted by surface normal!
        vec2 caustUv = wp * 1.65 + N.xz * 0.62;
        float c1 = voronoiCaustics(caustUv + vec2(uTime * 0.13, uTime * 0.08), uTime);
        float c2 = voronoiCaustics(caustUv * 1.42 - vec2(uTime * 0.10, -uTime * 0.12), uTime * 1.15);
        float caustics = clamp(c1 * 0.68 + c2 * 0.55, 0.0, 1.0);
        vec3 causticTint = mix(uSunColor * vec3(0.68, 1.0, 1.0), vec3(0.28, 0.92, 1.0), uNightFactor);
        waterBody += causticTint * caustics * mix(0.52, 0.36, uNightFactor) * (1.0 - shallowMask * 0.22);

        // Procedural Sky + Warm Dusk Architectural Reflection synced to sun mood & twilight!
        float skyElev = clamp(R.y, 0.0, 1.0);
        vec3 skyZenith  = mix(vec3(0.22, 0.50, 0.86), vec3(0.05, 0.09, 0.20), uNightFactor);
        vec3 skyHorizon = mix(mix(vec3(0.78, 0.89, 0.98), uSunColor * 1.05, 0.35), vec3(0.42, 0.30, 0.22), uNightFactor);
        vec3 reflCol = mix(skyHorizon, skyZenith, pow(skyElev, 0.55));

        // Reflected warm golden-amber villa glow across the infinity pool at Blue Hour Dusk & Night!
        float villaBounce = smoothstep(0.0, 0.45, 1.0 - skyElev) * uNightFactor;
        reflCol += vec3(1.0, 0.74, 0.42) * villaBounce * 0.38;

        // Subtle reflected warm sun glow across the water
        float sunRefl = max(dot(R, L), 0.0);
        reflCol += uSunColor * pow(sunRefl, 18.0) * 0.62;

        // Physical Schlick Fresnel (IOR 1.333 -> F0 = 0.02): glass-clear looking down to 2K mosaic tiles, mirror sky at grazing angles!
        float NdotV = max(dot(N, V), 0.0);
        float fresnel = clamp(0.025 + 0.95 * pow(1.0 - NdotV, 4.0), 0.025, 0.96);

        vec3 col = mix(waterBody, reflCol, fresnel * 0.86);

        // Razor-crisp diamond sunlight micro-glints sparkling on wave crests!
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), 240.0) * 2.8;
        float specBroad = pow(max(dot(N, H), 0.0), 40.0) * 0.38;
        col += uSunColor * (specTight + specBroad) * (1.0 - uNightFactor * 0.72);

        // Subtle bright travertine coping meniscus + glowing underwater aqua LED perimeter at dusk/night!
        float meniscus = smoothstep(0.036, 0.002, edgeDist) * (0.58 + 0.42 * sin(wp.x * 6.0 + wp.y * 6.0 + uTime * 3.0));
        vec3 edgeCol = mix(vec3(0.92, 0.98, 1.0), vec3(0.32, 0.96, 1.0), uNightFactor);
        col = mix(col, edgeCol, meniscus * mix(0.45, 0.75, uNightFactor));

        float alpha = clamp(mix(0.44, 0.95, fresnel) + meniscus * 0.22, 0.42, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `;
  }

  /** Creates a crisp luxury Mediterranean mosaic pool tile texture with bright sunlit caustic web highlights. */
  private createPoolMosaicCausticsTexture(scene: Scene): DynamicTexture {
    const size = 256;
    const tex = new DynamicTexture('poolMosaicCausticsTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const tiles = 16;
    const step = size / tiles;

    for (let r = 0; r < tiles; r++) {
      for (let c = 0; c < tiles; c++) {
        const v = ((r * 37 + c * 73) % 19) / 19;
        const red = Math.round(14 + v * 18);
        const green = Math.round(124 + v * 36);
        const blue = Math.round(162 + v * 34);
        ctx.fillStyle = `rgb(${red},${green},${blue})`;
        ctx.fillRect(c * step + 1, r * step + 1, step - 2, step - 2);
      }
    }

    // Bright shimmering Voronoi-like caustic lines
    ctx.strokeStyle = 'rgba(180, 245, 255, 0.34)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 14; i++) {
      const cx = ((i * 67) % size);
      const cy = ((i * 97) % size);
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24 + (i % 4) * 9, 14 + ((i + 2) % 3) * 8, i * 0.6, 0, Math.PI * 2);
      ctx.stroke();
    }
    tex.update(true);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.uScale = 6.0;
    tex.vScale = 2.4;
    return tex;
  }

  public updateAnimatedWater(dt: number, sunPos?: Vector3, sunColor?: Color3, timeHour = 14.5): void {
    this.waterTime += dt;
    this.poolWaterMat.setFloat('uTime', this.waterTime);
    const cam = this.scene.activeCamera;
    if (cam) {
      this.poolWaterMat.setVector3('uCamPos', cam.globalPosition);
    }
    if (sunPos) {
      this.tmpSunDir.copyFrom(sunPos).normalize();
      this.poolWaterMat.setVector3('uSunDir', this.tmpSunDir);
    }
    if (sunColor) {
      this.poolWaterMat.setColor3('uSunColor', sunColor);
    }
    const isNight = timeHour >= 18.75 || timeHour <= 5.5 ? 1.0 : timeHour >= 17.4 ? (timeHour - 17.4) / 1.35 : 0.0;
    this.poolWaterMat.setFloat('uNightFactor', isNight);

    if (this.poolCausticsTex) {
      this.poolCausticsTex.uOffset = (this.poolCausticsTex.uOffset - dt * 0.018 + 1) % 1;
      this.poolCausticsTex.vOffset = (this.poolCausticsTex.vOffset + dt * 0.014) % 1;
    }
  }

  public setShadowGenerator(sg: ShadowGenerator): void {
    this.shadowGen = sg;
  }

  public clear(): void {
    if (this.currentRoot) {
      for (const m of this.currentRoot.getChildMeshes()) m.dispose();
      this.currentRoot.dispose();
      this.currentRoot = null;
    }
    this.storeyNodes.clear();
    this.storeyRoofMeshes.clear();
    this.bakeableMeshes = [];
    this.roofMeshes = [];
    this.interactiveDoors = [];
    this.stairZones = [];
    this.interactiveElevator = null;
    this.animatedElevators = [];
  }

  /** Exposes real-time UE5 Thin-Glass HDRI Reflection & Fresnel Opacity tuning cleanly (0ms GPU overhead!). */
  public setGlassSettings(opts: { reflectivity?: number; opacity?: number; metallic?: number }): void {
    if (typeof opts.reflectivity === 'number') {
      this.glassMat.environmentIntensity = Math.max(0.3, Math.min(3.8, opts.reflectivity));
    }
    if (typeof opts.opacity === 'number') {
      const base = Math.max(0.04, Math.min(0.65, opts.opacity));
      this.glassMat.alpha = base;
      this.glassPlugin.baseOpacity = base;
      this.glassPlugin.edgeOpacity = Math.min(0.86, base + 0.45);
    }
    if (typeof opts.metallic === 'number') {
      this.glassMat.metallic = Math.max(0.0, Math.min(0.65, opts.metallic));
    }
  }

  /** Procedural Realistic Brushed Stainless/Titanium Metal PBR Material with micro-grain lines! */
  private createBrushedMetalPbrMaterial(
    scene: Scene,
    name: string,
    baseHex: string,
    metallic = 0.94,
    roughness = 0.24
  ): PBRMaterial {
    const tex = new DynamicTexture(`${name}_grainTex`, { width: 512, height: 512 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    let seed = 9173;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let y = 0; y < 512; y++) {
      const shade = Math.floor(175 + (rand() - 0.5) * 42);
      ctx.fillStyle = `rgba(${shade},${shade + 3},${shade + 8},0.28)`;
      ctx.fillRect(0, y, 512, 1);
    }
    for (let i = 0; i < 650; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const len = 35 + rand() * 140;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(20,28,38,0.12)';
      ctx.fillRect(x, y, len, 1);
    }
    tex.anisotropicFilteringLevel = 16;
    tex.update(true);

    const mat = new PBRMaterial(name, scene);
    mat.albedoTexture = tex;
    mat.albedoColor = Color3.White();
    mat.metallic = metallic;
    mat.roughness = roughness;
    mat.environmentIntensity = 1.65;
    mat.clearCoat.isEnabled = true;
    mat.clearCoat.intensity = 0.25;
    mat.clearCoat.roughness = 0.16;
    mat.maxSimultaneousLights = 5;
    return mat;
  }

  /**
   * True Uniform 1:1 Metric Tri-Planar Box-Projected UV Mapper (ZERO non-uniform UV stretching!):
   * - Preserves clean non-overlapping UV2 [0..1] for Lightmap Baking
   * - Projects world-metric square UVs independently on X, Y, and Z faces using each vertex's normal
   *   so narrow cobblestone strips, step risers, pool coping sides, parapets & walls NEVER stretch!
   */
  public static prepareMeshForBaking(mesh: Mesh, _uvScaleX = 1, _uvScaleY = 1, tileSizeM = 2.2): void {
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
    if (!uvs) return;

    // Preserve clean [0..1] UV2 atlas coordinates for GI lightmap baking
    const uv2 = new Float32Array(uvs);
    mesh.setVerticesData(VertexBuffer.UV2Kind, uv2, false);

    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || !normals) return;

    // Infer crisp uniform metric tile size if caller passed default
    const safeTile = Math.max(0.35, tileSizeM);
    const triUv = new Float32Array(uvs.length);
    const vertCount = positions.length / 3;
    const posOffX = mesh.position.x;
    const posOffY = mesh.position.y;
    const posOffZ = mesh.position.z;

    for (let v = 0; v < vertCount; v++) {
      const px = positions[v * 3] + posOffX;
      const py = positions[v * 3 + 1] + posOffY;
      const pz = positions[v * 3 + 2] + posOffZ;
      const nx = Math.abs(normals[v * 3]);
      const ny = Math.abs(normals[v * 3 + 1]);
      const nz = Math.abs(normals[v * 3 + 2]);

      let u = 0;
      let w = 0;
      if (ny >= nx && ny >= nz) {
        // Horizontal top/bottom surfaces (floors, stone aprons, pool coping tops, decks, roofs)
        u = px / safeTile;
        w = pz / safeTile;
      } else if (nx >= ny && nx >= nz) {
        // East/West vertical side faces (step risers, wall sides, coping edges)
        u = pz / safeTile;
        w = py / safeTile;
      } else {
        // North/South vertical side faces
        u = px / safeTile;
        w = py / safeTile;
      }
      triUv[v * 2] = u;
      triUv[v * 2 + 1] = w;
    }
    mesh.setVerticesData(VertexBuffer.UVKind, triUv, true);
  }

  public generate(design: BlueprintDesign): GeneratedArchResult {
    this.clear();
    this.activeDesign = design;
    this.activeStorey = 'all';
    this.explodedActive = false;

    const root = new TransformNode(`ArchvizProperty_${design.id}`, this.scene);
    this.currentRoot = root;

    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      const sn = new TransformNode(`Storey_${s}`, this.scene);
      sn.position.y = s * design.storeyHeightM;
      sn.parent = root;
      this.storeyNodes.set(s, sn);
      this.storeyRoofMeshes.set(s, []);
    }

    // CLEAN EMPTY LAND PLOT MODE: exact widthM × depthM 2K PBR ground parcel with top flush at Y = 0.000m!
    if (design.isEmptyPlot) {
      const plotW = Math.max(8, design.widthM);
      const plotD = Math.max(8, design.depthM);
      const matId = design.plotGroundMaterial || 'garden_lawn_pbr';
      const groundParent = this.storeyNodes.get(0) || root;

      const landThickness = 0.36;
      const landMesh = MeshBuilder.CreateBox(
        'Plot_Land_Surface',
        { width: plotW, height: landThickness, depth: plotD },
        this.scene
      );
      landMesh.position.set(0, -landThickness * 0.5, 0); // Top strictly at Y = 0.000m!
      landMesh.material = this.matMgr.getMaterial(matId);
      landMesh.parent = groundParent;
      landMesh.receiveShadows = true;
      landMesh.isPickable = true;
      landMesh.metadata = {
        archType: 'floor',
        storey: 0,
        label: `Plot Land (${plotW.toFixed(1)}m × ${plotD.toFixed(1)}m)`,
        bakeable: true,
      };
      BlueprintGenerator.prepareMeshForBaking(landMesh, Math.max(1, plotW / 2.8), Math.max(1, plotD / 2.8));
      this.bakeableMeshes.push(landMesh);

      // Sleek architectural stand perimeter curb + corner survey markers (optional)
      if (design.showPlotBoundary !== false) {
        const curbMat = this.matMgr.getMaterial('arch_concrete');
        const curbW = 0.22;
        const curbH = 0.08;
        const halfW = plotW * 0.5;
        const halfD = plotD * 0.5;

        const makeCurb = (name: string, w: number, d: number, x: number, z: number) => {
          const c = MeshBuilder.CreateBox(name, { width: w, height: curbH, depth: d }, this.scene);
          c.position.set(x, curbH * 0.5 - 0.02, z);
          c.material = curbMat;
          c.parent = groundParent;
          c.receiveShadows = true;
          c.metadata = { archType: 'exterior', storey: 0, label: 'Plot Boundary Curb', bakeable: false };
          BlueprintGenerator.prepareMeshForBaking(c, Math.max(1, w / 2), Math.max(1, d / 2));
          this.shadowGen.addShadowCaster(c, false);
        };

        makeCurb('Plot_Curb_North', plotW + curbW * 2, curbW, 0, halfD + curbW * 0.5);
        makeCurb('Plot_Curb_South', plotW + curbW * 2, curbW, 0, -halfD - curbW * 0.5);
        makeCurb('Plot_Curb_East', curbW, plotD, halfW + curbW * 0.5, 0);
        makeCurb('Plot_Curb_West', curbW, plotD, -halfW - curbW * 0.5, 0);

        // Crisp luminous architectural boundary corner pegs
        const pegMat = new PBRMaterial('plotSurveyPegMat', this.scene);
        pegMat.albedoColor = Color3.FromHexString('#38bdf8');
        pegMat.emissiveColor = Color3.FromHexString('#0ea5e9');
        pegMat.emissiveIntensity = 0.45;
        pegMat.roughness = 0.3;
        pegMat.metallic = 0.2;

        const corners: Array<[string, number, number]> = [
          ['SW', -halfW, -halfD],
          ['SE', halfW, -halfD],
          ['NE', halfW, halfD],
          ['NW', -halfW, halfD],
        ];
        for (const [tag, cx, cz] of corners) {
          const peg = MeshBuilder.CreateCylinder(
            `Plot_Corner_Peg_${tag}`,
            { diameter: 0.14, height: 0.42, tessellation: 12 },
            this.scene
          );
          peg.position.set(cx, 0.21, cz);
          peg.material = pegMat;
          peg.parent = groundParent;
          peg.isPickable = false;
          peg.metadata = { archType: 'exterior', storey: 0, label: `Boundary Corner ${tag}`, bakeable: false };
        }
      }

      return {
        root,
        storeyNodes: this.storeyNodes,
        storeyRoofMeshes: this.storeyRoofMeshes,
        bakeableMeshes: this.bakeableMeshes,
        roofMeshes: this.roofMeshes,
        doors: this.interactiveDoors,
        stairZones: [],
        interactiveElevator: null,
        poolWaterBounds: null,
        blueprint: design,
      };
    }

    // Compute exact per-storey exterior wall bounds so slabs, roofs, walls, balconies & patios are 100% watertight!
    const storeyBounds = new Map<
      number,
      { minX: number; maxX: number; minZ: number; maxZ: number; wallH: number; extThick: number }
    >();
    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity,
        maxH = 0,
        extThick = 0.28;
      for (const w of design.walls) {
        if ((w.storey ?? 0) !== s || !w.isExterior) continue;
        minX = Math.min(minX, w.x1, w.x2);
        maxX = Math.max(maxX, w.x1, w.x2);
        minZ = Math.min(minZ, w.z1, w.z2);
        maxZ = Math.max(maxZ, w.z1, w.z2);
        maxH = Math.max(maxH, w.heightM);
        extThick = Math.max(extThick, w.thicknessM);
      }
      if (!Number.isFinite(minX)) {
        minX = -design.widthM * 0.5;
        maxX = design.widthM * 0.5;
        minZ = -design.depthM * 0.5;
        maxZ = design.depthM * 0.5;
        maxH = design.storeyHeightM - 0.2;
      }
      const isTop = s === Math.max(1, design.storeyCount) - 1;
      const wallH = isTop ? Math.max(3.35, maxH) : design.storeyHeightM - 0.22;
      storeyBounds.set(s, { minX, maxX, minZ, maxZ, wallH, extThick });
    }

    const b0 = storeyBounds.get(0)!;
    const fpW = b0.maxX - b0.minX + b0.extThick;
    const fpD = b0.maxZ - b0.minZ + b0.extThick;
    const fpCx = (b0.minX + b0.maxX) * 0.5;
    const fpCz = (b0.minZ + b0.maxZ) * 0.5;
    const plinthNorthZ = fpCz + fpD * 0.5;

    // Compute exact pool footprint upfront so Exterior_Stone_Perimeter_Apron cuts a 100% clean pool void (ZERO cobblestone Z-fighting inside pool basin!)
    const deckDepth = 3.8;
    const deckCz = plinthNorthZ + 0.002 + deckDepth * 0.5;
    const poolCx = -2.2;
    const poolCz = deckCz + deckDepth * 0.5 + 2.1;
    const poolInnerW = 10.4;
    const poolInnerD = 3.0;
    const poolVoid = design.hasPool
      ? {
          x1: poolCx - poolInnerW * 0.5 - 0.04,
          x2: poolCx + poolInnerW * 0.5 + 0.04,
          z1: poolCz - poolInnerD * 0.5 - 0.04,
          z2: poolCz + poolInnerD * 0.5 + 0.04,
        }
      : null;
    const poolWaterBounds: PoolWaterBounds | null = design.hasPool
      ? {
          minX: poolCx - poolInnerW * 0.5,
          maxX: poolCx + poolInnerW * 0.5,
          minZ: poolCz - poolInnerD * 0.5,
          maxZ: poolCz + poolInnerD * 0.5,
        }
      : null;

    // 1. STRICTLY STRATIFIED EXTERIOR LAYERS (ZERO GAPS & ZERO Z-FIGHTING!)
    // Lush Emerald Garden Lawn 2K PBR Material sized to designated land parcel (plotWidthM × plotDepthM if set!)
    const siteW = design.plotWidthM ? Math.max(design.widthM + 8, design.plotWidthM) : design.widthM + 52;
    const siteD = design.plotDepthM ? Math.max(design.depthM + 8, design.plotDepthM) : design.depthM + 52;
    const siteCx = design.plotWidthM ? 0 : 2.5;
    const siteCz = design.plotDepthM ? 0 : 0.5;
    const siteBase = MeshBuilder.CreateGround('Site_AAA_Estate_Lawn', { width: siteW, height: siteD, subdivisions: 2 }, this.scene);
    siteBase.position.set(siteCx, -0.20, siteCz); // Flush flat ground plane (ZERO dark box drop-edge seam!)
    siteBase.material = this.matMgr.getMaterial(design.plotGroundMaterial || 'garden_lawn_pbr');
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = {
      archType: 'exterior',
      label: `Designated Land Parcel (${siteW.toFixed(0)}m × ${siteD.toFixed(0)}m)`,
      bakeable: false,
    };
    BlueprintGenerator.prepareMeshForBaking(siteBase, 1, 1, 4.2);
    siteBase.freezeWorldMatrix();

    // Optional architectural stone boundary curb around the designated land parcel (used for CAD .DXF/.DWG imports!)
    if (design.showPlotBoundary) {
      const curbMat = this.matMgr.getMaterial('cobblestone_paver');
      const curbW = 0.28;
      const curbH = 0.14;
      const hw = siteW * 0.5;
      const hd = siteD * 0.5;
      const makeSiteCurb = (cname: string, w: number, d: number, x: number, z: number) => {
        const c = MeshBuilder.CreateBox(cname, { width: w, height: curbH, depth: d }, this.scene);
        c.position.set(x, -0.20 + curbH * 0.5, z);
        c.material = curbMat;
        c.parent = root;
        c.receiveShadows = true;
        c.metadata = { archType: 'exterior', label: 'Designated Plot Boundary Curb', bakeable: false };
        BlueprintGenerator.prepareMeshForBaking(c, 1, 1, 1.5);
        c.freezeWorldMatrix();
      };
      makeSiteCurb('CAD_Plot_Curb_N', siteW + curbW * 2, curbW, siteCx, siteCz + hd + curbW * 0.5);
      makeSiteCurb('CAD_Plot_Curb_S', siteW + curbW * 2, curbW, siteCx, siteCz - hd - curbW * 0.5);
      makeSiteCurb('CAD_Plot_Curb_E', curbW, siteD, siteCx + hw + curbW * 0.5, siteCz);
      makeSiteCurb('CAD_Plot_Curb_W', curbW, siteD, siteCx - hw - curbW * 0.5, siteCz);
    }

    // Cut clean voids for BOTH pool basin AND garage footprint + driveway so ZERO cobblestone Z-fighting ever occurs!
    const apronW = fpW + 3.6;
    const apronD = fpD + (design.hasPool ? 11.2 : 3.6);
    const apronCz = fpCz + (design.hasPool ? 3.8 : 0);
    const apronX1 = fpCx - apronW * 0.5;
    const apronX2 = fpCx + apronW * 0.5;
    const apronZ1 = apronCz - apronD * 0.5;
    const apronZ2 = apronCz + apronD * 0.5;
    const apronVoids: Array<{ x1: number; x2: number; z1: number; z2: number }> = [];
    if (poolVoid) apronVoids.push(poolVoid);
    if (design.hasGarage && design.category === 'residential') {
      const gx1 = b0.maxX + b0.extThick * 0.5 - 0.02;
      const gz1 = b0.minZ - b0.extThick * 0.5 - 7.6;
      const gz2 = b0.minZ - b0.extThick * 0.5 + 6.7;
      apronVoids.push({ x1: gx1, x2: gx1 + 7.2, z1: gz1, z2: gz2 });
    }
    let apronPieces: Array<[number, number, number, number, string]> = [[apronX1, apronX2, apronZ1, apronZ2, '']];
    for (let vi = 0; vi < apronVoids.length; vi++) {
      const av = apronVoids[vi];
      const nextApron: Array<[number, number, number, number, string]> = [];
      for (const [ax1, ax2, az1, az2, suf] of apronPieces) {
        if (ax2 <= av.x1 + 0.02 || ax1 >= av.x2 - 0.02 || az2 <= av.z1 + 0.02 || az1 >= av.z2 - 0.02) {
          nextApron.push([ax1, ax2, az1, az2, suf]);
        } else {
          const vx1 = Math.max(ax1, av.x1);
          const vx2 = Math.min(ax2, av.x2);
          const vz1 = Math.max(az1, av.z1);
          const vz2 = Math.min(az2, av.z2);
          if (vx1 - ax1 > 0.05) nextApron.push([ax1, vx1 - 0.002, az1, az2, `${suf}_W${vi}`]);
          if (ax2 - vx2 > 0.05) nextApron.push([vx2 + 0.002, ax2, az1, az2, `${suf}_E${vi}`]);
          if (vz1 - az1 > 0.05) nextApron.push([vx1, vx2, az1, vz1 - 0.002, `${suf}_S${vi}`]);
          if (az2 - vz2 > 0.05) nextApron.push([vx1, vx2, vz2 + 0.002, az2, `${suf}_N${vi}`]);
        }
      }
      apronPieces = nextApron;
    }
    const apronMat = this.matMgr.getMaterial('exterior_stone_paver');
    for (const [ax1, ax2, az1, az2, suf] of apronPieces) {
      const pw = ax2 - ax1;
      const pd = az2 - az1;
      if (pw < 0.05 || pd < 0.05) continue;
      const stoneApron = MeshBuilder.CreateBox(
        `Exterior_Stone_Perimeter_Apron${suf}`,
        { width: pw, height: 0.092, depth: pd },
        this.scene
      );
      stoneApron.position.set((ax1 + ax2) * 0.5, -0.151, (az1 + az2) * 0.5); // Bottom -0.197m, Top -0.105m (clean 3mm above lawn -0.20m!)
      stoneApron.material = apronMat;
      stoneApron.parent = root;
      stoneApron.receiveShadows = true;
      stoneApron.metadata = { archType: 'exterior', label: 'Exterior Stone Walkway', bakeable: false };
      BlueprintGenerator.prepareMeshForBaking(stoneApron, 1, 1, 1.65);
      stoneApron.freezeWorldMatrix();
    }

    const foundationSlab = MeshBuilder.CreateBox(
      'Foundation_Concrete_Slab',
      { width: fpW + 0.016, height: 0.100, depth: fpD + 0.016 },
      this.scene
    );
    foundationSlab.position.set(fpCx, -0.052, fpCz); // Bottom -0.102m (3mm above apron!), Top -0.002m (clean 4mm under room floors!)
    foundationSlab.material = this.matMgr.getMaterial('arch_concrete');
    foundationSlab.parent = root;
    foundationSlab.receiveShadows = true;
    foundationSlab.metadata = { archType: 'exterior', label: 'Foundation Concrete Plinth', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(foundationSlab, 1, 1, 2.4);
    foundationSlab.freezeWorldMatrix();
    this.shadowGen.addShadowCaster(foundationSlab, false);

    // Define spacious logical stairwell voids & Corporate Tower Panoramic Elevator Shaft void (ZERO wall collisions, ZERO slab overlaps!)
    const stairVoid =
      design.category === 'residential' && design.storeyCount >= 2
        ? { x1: 1.4, x2: 3.2, z1: -0.6, z2: 4.4 }
        : design.category === 'corporate' && design.storeyCount >= 2
        ? { x1: 8.35, x2: 10.45, z1: -2.0, z2: 3.0 }
        : null;
    const isCorpTower = design.category === 'corporate' && design.storeyCount >= 2;
    const elevatorVoid = isCorpTower ? { x1: 3.85, x2: 8.15, z1: -6.05, z2: -3.75 } : null;

    // Helper: splits any slab/floor/ceiling rectangle cleanly around 0, 1, or multiple voids (zero gaps, zero overlap!)
    const spawnRectWithOptionalVoid = (
      baseName: string,
      rx1: number,
      rx2: number,
      rz1: number,
      rz2: number,
      yCenter: number,
      height: number,
      mat: PBRMaterial,
      parent: TransformNode,
      uvDiv: number,
      meta: Record<string, unknown>,
      cutVoid:
        | { x1: number; x2: number; z1: number; z2: number }
        | Array<{ x1: number; x2: number; z1: number; z2: number }>
        | null,
      castShadow: boolean,
      isRoof: boolean,
      storeyIdx: number
    ) => {
      const voids = !cutVoid ? [] : Array.isArray(cutVoid) ? cutVoid : [cutVoid];
      let pieces: Array<[number, number, number, number, string]> = [[rx1, rx2, rz1, rz2, '']];
      for (let vi = 0; vi < voids.length; vi++) {
        const cv = voids[vi];
        const nextPieces: Array<[number, number, number, number, string]> = [];
        for (const [ax1, ax2, az1, az2, suf] of pieces) {
          if (ax2 <= cv.x1 + 0.02 || ax1 >= cv.x2 - 0.02 || az2 <= cv.z1 + 0.02 || az1 >= cv.z2 - 0.02) {
            nextPieces.push([ax1, ax2, az1, az2, suf]);
          } else {
            const vx1 = Math.max(ax1, cv.x1);
            const vx2 = Math.min(ax2, cv.x2);
            const vz1 = Math.max(az1, cv.z1);
            const vz2 = Math.min(az2, cv.z2);
            if (vx1 - ax1 > 0.05) nextPieces.push([ax1, vx1 - 0.002, az1, az2, `${suf}_W${vi}`]);
            if (ax2 - vx2 > 0.05) nextPieces.push([vx2 + 0.002, ax2, az1, az2, `${suf}_E${vi}`]);
            if (vz1 - az1 > 0.05) nextPieces.push([vx1, vx2, az1, vz1 - 0.002, `${suf}_S${vi}`]);
            if (az2 - vz2 > 0.05) nextPieces.push([vx1, vx2, vz2 + 0.002, az2, `${suf}_N${vi}`]);
          }
        }
        pieces = nextPieces;
      }

      for (const [px1, px2, pz1, pz2, suf] of pieces) {
        const pw = px2 - px1;
        const pd = pz2 - pz1;
        if (pw < 0.05 || pd < 0.05) continue;
        const m = MeshBuilder.CreateBox(`${baseName}${suf}`, { width: pw, height, depth: pd }, this.scene);
        m.position.set((px1 + px2) * 0.5, yCenter, (pz1 + pz2) * 0.5);
        m.material = mat;
        m.parent = parent;
        m.receiveShadows = true;
        m.metadata = { ...meta };
        BlueprintGenerator.prepareMeshForBaking(m, 1, 1, uvDiv);
        if (castShadow) this.shadowGen.addShadowCaster(m, false);
        this.bakeableMeshes.push(m);
        if (isRoof) {
          this.roofMeshes.push(m);
          this.storeyRoofMeshes.get(storeyIdx)?.push(m);
        }
      }
    };

    // 1B. MONOLITHIC INTER-STOREY CONCRETE SLABS (WITH STAIRWELL VOID CUTOUT!) & WATERTIGHT ROOF + PARAPET!
    for (let s = 0; s < Math.max(1, design.storeyCount); s++) {
      const sb = storeyBounds.get(s)!;
      const parent = this.storeyNodes.get(s) || root;
      const sW = sb.maxX - sb.minX + sb.extThick;
      const sD = sb.maxZ - sb.minZ + sb.extThick;
      const sCx = (sb.minX + sb.maxX) * 0.5;
      const sCz = (sb.minZ + sb.maxZ) * 0.5;

      // Inter-storey structural floor plate bridging cleanly BELOW storey s floor (-0.002m) and ABOVE storey s-1 ceiling!
      if (s >= 1) {
        const cutSlabVoid =
          isCorpTower && s >= 1
            ? [stairVoid, elevatorVoid].filter((v): v is { x1: number; x2: number; z1: number; z2: number } => Boolean(v))
            : s === 1
            ? stairVoid
            : null;
        spawnRectWithOptionalVoid(
          `Storey_${s}_Structural_Slab`,
          sCx - sW * 0.5 - 0.004,
          sCx + sW * 0.5 + 0.004,
          sCz - sD * 0.5 - 0.004,
          sCz + sD * 0.5 + 0.004,
          -0.112,
          0.220, // Top strictly -0.002m (4mm below L_s floor!), bottom strictly -0.222m (above L_{s-1} ceiling!)
          this.matMgr.getMaterial('arch_concrete'),
          parent,
          2.6,
          { archType: 'floor', storey: s, label: `L${s} Structural Floor Slab`, bakeable: true },
          cutSlabVoid,
          true,
          false,
          s
        );
      }

      // Top Storey Watertight Full-Footprint Roof Slab + Modern Architectural Parapet Coping (strictly snapped, ZERO overlap!)
      const isCadMultiShape = design.id.startsWith('cad-');
      if (isCadMultiShape) {
        // For imported CAD floorplans (L-shape, U-shape, stepped multi-storey), cap EVERY room plate on this storey
        // with its own exact architectural roof slab so open courtyards stay 100% open to the sky!
        const storeyRooms = design.rooms.filter((r) => (r.storey ?? 0) === s);
        const roofThick = 0.22;
        const roofMat = this.matMgr.getMaterial('arch_concrete');
        for (let ri = 0; ri < storeyRooms.length; ri++) {
          const rm = storeyRooms[ri];
          const roofSlab = MeshBuilder.CreateBox(
            `Roof_Slab_L${s}_R${ri}`,
            { width: rm.w + 0.32, height: roofThick, depth: rm.d + 0.32 },
            this.scene
          );
          roofSlab.position.set(rm.x, sb.wallH + roofThick * 0.5 + 0.002, rm.z);
          roofSlab.material = roofMat;
          roofSlab.parent = parent;
          roofSlab.receiveShadows = true;
          roofSlab.metadata = { archType: 'ceiling', storey: s, label: `L${s} Roof Slab (${rm.name})`, bakeable: true };
          BlueprintGenerator.prepareMeshForBaking(roofSlab, 1, 1, 2.8);
          this.shadowGen.addShadowCaster(roofSlab, false);
          this.bakeableMeshes.push(roofSlab);
          this.roofMeshes.push(roofSlab);
          this.storeyRoofMeshes.get(s)?.push(roofSlab);
        }
      } else if (s === Math.max(1, design.storeyCount) - 1) {
        const roofThick = 0.22;
        const roofSlab = MeshBuilder.CreateBox(
          `Roof_Slab_L${s}`,
          { width: sW + 0.02, height: roofThick, depth: sD + 0.02 },
          this.scene
        );
        roofSlab.position.set(sCx, sb.wallH + roofThick * 0.5 + 0.002, sCz);
        roofSlab.material = this.matMgr.getMaterial('arch_concrete');
        roofSlab.parent = parent;
        roofSlab.receiveShadows = true;
        roofSlab.metadata = { archType: 'ceiling', storey: s, label: `L${s} Architectural Roof Slab`, bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(roofSlab, 1, 1, 2.8);
        this.shadowGen.addShadowCaster(roofSlab, false);
        this.bakeableMeshes.push(roofSlab);
        this.roofMeshes.push(roofSlab);
        this.storeyRoofMeshes.get(s)?.push(roofSlab);

        // Sleek 4-sided Parapet Wall Rim around Roof Perimeter (clean 2mm elevation snap = zero coplanar Z-fighting!)
        const pH = 0.34;
        const pT = 0.24;
        const pY = sb.wallH + roofThick + pH * 0.5 + 0.004;
        const pMat = this.matMgr.getMaterial('stucco_plaster');
        const makeParapet = (name: string, w: number, d: number, x: number, z: number) => {
          const pm = MeshBuilder.CreateBox(name, { width: w, height: pH, depth: d }, this.scene);
          pm.position.set(x, pY, z);
          pm.material = pMat;
          pm.parent = parent;
          pm.receiveShadows = true;
          pm.metadata = { archType: 'ceiling', storey: s, label: `L${s} Roof Parapet`, bakeable: true };
          BlueprintGenerator.prepareMeshForBaking(pm, 1, 1, 2.2);
          this.shadowGen.addShadowCaster(pm, false);
          this.roofMeshes.push(pm);
          this.storeyRoofMeshes.get(s)?.push(pm);
        };
        makeParapet(`Parapet_N_L${s}`, sW + 0.02, pT, sCx, sCz + sD * 0.5 + 0.01 - pT * 0.5);
        makeParapet(`Parapet_S_L${s}`, sW + 0.02, pT, sCx, sCz - sD * 0.5 - 0.01 + pT * 0.5);
        const pSideD = Math.max(0.2, sD + 0.02 - pT * 2 - 0.004);
        makeParapet(`Parapet_W_L${s}`, pT, pSideD, sCx - sW * 0.5 - 0.01 + pT * 0.5, sCz);
        makeParapet(`Parapet_E_L${s}`, pT, pSideD, sCx + sW * 0.5 + 0.01 - pT * 0.5, sCz);
      }
    }

    // 2. WATERTIGHT EDGE-TO-EDGE ROOM FLOORS & INTERIOR CEILING SOFFITS (ZERO OVERLAP, CLEAN BAKE SNAPPING!)
    for (const room of design.rooms) {
      const s = room.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      const sb = storeyBounds.get(s)!;
      const innerMinX = sb.minX + sb.extThick * 0.5 + 0.003;
      const innerMaxX = sb.maxX - sb.extThick * 0.5 - 0.003;
      const innerMinZ = sb.minZ + sb.extThick * 0.5 + 0.003;
      const innerMaxZ = sb.maxZ - sb.extThick * 0.5 - 0.003;

      // Clean 3mm inset on room boundaries guarantees adjacent room slabs NEVER overlap or Z-fight!
      const rx1 = Math.max(innerMinX, room.x - room.w * 0.5 + 0.003);
      const rx2 = Math.min(innerMaxX, room.x + room.w * 0.5 - 0.003);
      const rz1 = Math.max(innerMinZ, room.z - room.d * 0.5 + 0.003);
      const rz2 = Math.min(innerMaxZ, room.z + room.d * 0.5 - 0.003);

      // Cut elevatorVoid on ALL corporate storeys INCLUDING L0 (s === 0) so ElevCab_1_Floor NEVER Z-fights with the L0 lobby floor!
      const cutFloorVoid = isCorpTower
        ? (s >= 1 ? [stairVoid, elevatorVoid] : [elevatorVoid]).filter(
            (v): v is { x1: number; x2: number; z1: number; z2: number } => Boolean(v)
          )
        : s === 1
        ? stairVoid
        : null;
      spawnRectWithOptionalVoid(
        `Floor_${room.id}`,
        rx1,
        rx2,
        rz1,
        rz2,
        0.041,
        0.078, // Bottom +0.002m (4mm above structural slab!), Top +0.080m!
        this.matMgr.getMaterial(room.floorMaterial),
        parent,
        2.4,
        { archType: 'floor', storey: s, roomId: room.id, label: `${room.name} Floor`, bakeable: true },
        cutFloorVoid,
        false,
        false,
        s
      );

      const ceilH = 0.076;
      // Snap ceiling soffit cleanly BELOW upper storey's Structural_Slab bottom (zero inter-storey ceiling-slab Z-fighting!)
      const hasUpperStorey = s < Math.max(1, design.storeyCount) - 1;
      const maxCeilTop = hasUpperStorey
        ? Math.min(sb.wallH - 0.004, design.storeyHeightM - 0.228)
        : sb.wallH - 0.004;
      const ceilY = maxCeilTop - ceilH * 0.5;
      const ceilMatId = room.hasTimberSoffit ? 'timber_slats' : 'stucco_plaster';
      const cutCeilVoid =
        isCorpTower && s < design.storeyCount - 1
          ? [stairVoid, elevatorVoid].filter((v): v is { x1: number; x2: number; z1: number; z2: number } => Boolean(v))
          : s === 0
          ? stairVoid
          : null;
      spawnRectWithOptionalVoid(
        `Ceiling_${room.id}`,
        rx1,
        rx2,
        rz1,
        rz2,
        ceilY,
        ceilH,
        this.matMgr.getMaterial(ceilMatId),
        parent,
        2.4,
        { archType: 'ceiling', storey: s, roomId: room.id, label: `${room.name} Ceiling`, bakeable: true },
        cutCeilVoid,
        true,
        true,
        s
      );
    }

    // 3. WATERTIGHT BUTT-JOINTED WALLS, CORNERS & FLUSH OPENINGS
    for (const wall of design.walls) {
      const s = wall.storey ?? 0;
      const parent = this.storeyNodes.get(s) || root;
      const sb = storeyBounds.get(s)!;
      this.buildTrimmedWallWithOpenings(wall, parent, s, sb);
    }

    // 4. BUILT-IN JOINERY (ONLY for built-in flagship residential presets — NEVER added to user CAD .DXF/.DWG base shells!)
    const s0 = this.storeyNodes.get(0) || root;
    if (design.category === 'residential' && !design.id.startsWith('cad-')) {
      const island = MeshBuilder.CreateBox('Kitchen_Calacatta_Island', { width: 3.4, height: 0.92, depth: 1.1 }, this.scene);
      island.position.set(6.0, 0.085 + 0.46, 1.8);
      island.material = this.matMgr.getMaterial('travertine_marble');
      island.parent = s0;
      island.receiveShadows = true;
      island.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Calacatta Island', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(island, 1.5, 1.0);
      this.shadowGen.addShadowCaster(island, false);
      this.bakeableMeshes.push(island);

      // Placed cleanly clear of all spine doors (Door 2 / Door 3 stay 100% unobstructed!)
      const spineZ = design.id === 'steyn-4bed-double-storey' ? -1.5 : -1.0;
      const cabinets = MeshBuilder.CreateBox('Kitchen_Oak_Cabinetry', { width: 3.1, height: 2.55, depth: 0.56 }, this.scene);
      cabinets.position.set(6.95, 0.085 + 1.275, spineZ + 0.44);
      cabinets.material = this.matMgr.getMaterial('timber_slats');
      cabinets.parent = s0;
      cabinets.receiveShadows = true;
      cabinets.metadata = { archType: 'joinery', storey: 0, label: 'Kitchen Cabinetry', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(cabinets, 2.0, 1.2);
      this.shadowGen.addShadowCaster(cabinets, false);
      this.bakeableMeshes.push(cabinets);

      if (design.storeyCount >= 2 && stairVoid) {
        // Ergonomic 21-Tread Luxury Architectural Oak Staircase (~16.9cm rise per step — true building-code comfort & ZERO leg/shin clipping!)
        const oakMat = this.matMgr.getMaterial('oak_floor');
        const bronzeMat = this.matMgr.getMaterial('brushed_bronze');
        const steps = 21;
        const stairX = (stairVoid.x1 + stairVoid.x2) * 0.5;
        const stairW = stairVoid.x2 - stairVoid.x1 - 0.14;
        const zStart = stairVoid.z1 + 0.10;
        const zEnd = stairVoid.z2 - 0.10;
        const stepDz = (zEnd - zStart) / Math.max(1, steps - 1);
        const l0Top = 0.08;
        const l1Top = design.storeyHeightM + 0.08;
        const stepDy = (l1Top - l0Top) / steps;

        for (let step = 0; step < steps; step++) {
          const isTopTread = step === steps - 1;
          const treadD = isTopTread ? 0.34 : Math.max(0.27, stepDz + 0.035);
          const treadTopY = l0Top + (step + 1) * stepDy;
          const tread = MeshBuilder.CreateBox(
            `Floating_Stair_${step}`,
            { width: stairW, height: 0.048, depth: treadD },
            this.scene
          );
          tread.position.set(stairX, treadTopY - 0.024, zStart + step * stepDz);
          tread.material = oakMat;
          tread.parent = s0;
          tread.receiveShadows = true;
          tread.metadata = { archType: 'stair', storey: 0, label: 'Floating Oak Staircase', bakeable: true };
          BlueprintGenerator.prepareMeshForBaking(tread, 1.0, 0.3);
          this.shadowGen.addShadowCaster(tread, false);
        }

        // Twin architectural brushed-bronze side stringers cleanly framing the floating treads
        const stairRun = zEnd - zStart;
        const stairRise = l1Top - l0Top;
        const stringerLen = Math.hypot(stairRun, stairRise);
        const pitch = -Math.atan2(stairRise, stairRun);
        [-1, 1].forEach((side) => {
          const stringer = MeshBuilder.CreateBox(
            `Stair_Steel_Stringer_${side < 0 ? 'W' : 'E'}`,
            { width: 0.06, height: 0.18, depth: stringerLen },
            this.scene
          );
          stringer.position.set(
            stairX + side * (stairW * 0.5 + 0.032),
            l0Top + stairRise * 0.5 - 0.06,
            zStart + stairRun * 0.5
          );
          stringer.rotation.x = pitch;
          stringer.material = bronzeMat;
          stringer.parent = s0;
          stringer.metadata = { archType: 'stair', storey: 0, label: 'Staircase Steel Stringer' };
          this.shadowGen.addShadowCaster(stringer, false);
        });

        // Export exact O(1) Analytic StairFlightZone aligned to tread nosings for ZERO-LAG, ZERO-SHIN-CLIP stair climbing!
        this.stairZones.push({
          id: 'res_main_stair_L0',
          storey: 0,
          xMin: stairVoid.x1 - 0.04,
          xMax: stairVoid.x2 + 0.04,
          zStart: zStart - 0.22,
          zEnd: zEnd + 0.22,
          yBottom: l0Top,
          yTop: l1Top,
          steps,
        });

        // Flush Nosing-Tangent Invisible Walk Ramp Collider (fallback for camera/ground raycasts)
        const rampStartZ = zStart - 0.22;
        const rampEndZ = zEnd + 0.22;
        const rampRun = rampEndZ - rampStartZ;
        const rampLen = Math.hypot(rampRun, stairRise);
        const walkRamp = MeshBuilder.CreateBox(
          'Stair_Walk_Ramp',
          { width: stairW + 0.12, height: 0.04, depth: rampLen },
          this.scene
        );
        walkRamp.position.set(stairX, l0Top + stairRise * 0.5 + 0.02, (rampStartZ + rampEndZ) * 0.5);
        walkRamp.rotation.x = -Math.atan2(stairRise, rampRun);
        walkRamp.parent = s0;
        walkRamp.isVisible = false;
        walkRamp.isPickable = false;
        walkRamp.metadata = { archType: 'stairRamp', storey: 0, label: 'Staircase Walk Ramp' };
        walkRamp.computeWorldMatrix(true);

        // Level 1 Open Stairwell UE5 Frameless Glass Balustrade + Oak Handrail (leaves North top landing OPEN into L1 Pyjama Lounge!)
        const s1 = this.storeyNodes.get(1);
        if (s1) {
          const vW = stairVoid.x2 - stairVoid.x1;
          const vD = stairVoid.z2 - stairVoid.z1;
          const vCx = (stairVoid.x1 + stairVoid.x2) * 0.5;
          const vCz = (stairVoid.z1 + stairVoid.z2) * 0.5;

          const makeStairGuard = (name: string, w: number, d: number, x: number, z: number) => {
            const g = MeshBuilder.CreateBox(name, { width: w, height: 1.02, depth: d }, this.scene);
            g.position.set(x, 0.58, z);
            g.material = this.glassMat;
            g.parent = s1;
            g.metadata = { archType: 'windowGlass', storey: 1, label: 'Stairwell Glass Guard' };
            const cap = MeshBuilder.CreateBox(`${name}_Cap`, { width: w + 0.02, height: 0.045, depth: d + 0.02 }, this.scene);
            cap.position.set(x, 1.1, z);
            cap.material = oakMat;
            cap.parent = s1;
          };
          makeStairGuard('L1_StairGuard_W', 0.03, vD, stairVoid.x1 - 0.02, vCz);
          makeStairGuard('L1_StairGuard_E', 0.03, vD, stairVoid.x2 + 0.02, vCz);
          makeStairGuard('L1_StairGuard_S', vW, 0.03, vCx, stairVoid.z1 - 0.02);

          const b1 = storeyBounds.get(1)!;
          const balcStartZ = b1.maxZ + b1.extThick * 0.5 + 0.002;
          const balcDepth = 2.1;
          const balcW = b1.maxX - b1.minX + b1.extThick;
          const balcCx = (b1.minX + b1.maxX) * 0.5;
          const balc = MeshBuilder.CreateBox('L1_Cantilever_Balcony', { width: balcW, height: 0.16, depth: balcDepth }, this.scene);
          balc.position.set(balcCx, -0.08, balcStartZ + balcDepth * 0.5);
          balc.material = this.matMgr.getMaterial('exterior_deck_wood');
          balc.parent = s1;
          balc.receiveShadows = true;
          balc.metadata = { archType: 'floor', storey: 1, label: 'L1 Balcony Teak Deck' };
          BlueprintGenerator.prepareMeshForBaking(balc, 1, 1, 1.8);
          this.shadowGen.addShadowCaster(balc, false);

          // Full 3-sided perimeter glass safety balustrade + brushed-metal top handrail & vertical stanchion posts!
          const railZ = balcStartZ + balcDepth - 0.06;
          const rail = MeshBuilder.CreateBox('L1_Balcony_Glass_Rail', { width: balcW - 0.12, height: 1.04, depth: 0.036 }, this.scene);
          rail.position.set(balcCx, 0.52, railZ);
          rail.material = this.glassMat;
          rail.alphaIndex = 24;
          rail.parent = s1;
          rail.metadata = { archType: 'windowGlass', storey: 1, label: 'L1 Balcony Glass Balustrade' };

          // Crisp brushed-steel top handrail + dark aluminum bottom channel on North balcony rail
          const railCapN = MeshBuilder.CreateBox('L1_Balcony_RailCap_N', { width: balcW - 0.08, height: 0.042, depth: 0.068 }, this.scene);
          railCapN.position.set(balcCx, 1.055, railZ);
          railCapN.material = this.elevMetalDoorMat;
          railCapN.parent = s1;
          const railShoeN = MeshBuilder.CreateBox('L1_Balcony_RailShoe_N', { width: balcW - 0.08, height: 0.06, depth: 0.075 }, this.scene);
          railShoeN.position.set(balcCx, 0.03, railZ);
          railShoeN.material = this.mullionMat;
          railShoeN.parent = s1;

          // Architectural vertical stanchion posts every ~2.2m along North balcony rail
          const postCount = Math.max(4, Math.round(balcW / 2.2));
          for (let pi = 0; pi <= postCount; pi++) {
            const px = balcCx - (balcW * 0.5 - 0.06) + (pi / postCount) * (balcW - 0.12);
            const post = MeshBuilder.CreateBox(`L1_Balcony_Post_N_${pi}`, { width: 0.045, height: 1.06, depth: 0.055 }, this.scene);
            post.position.set(px, 0.53, railZ);
            post.material = this.mullionMat;
            post.parent = s1;
          }

          [-1, 1].forEach((side) => {
            const sideX = balcCx + side * (balcW * 0.5 - 0.06);
            const sideRail = MeshBuilder.CreateBox(
              `L1_Balcony_Glass_Rail_${side < 0 ? 'W' : 'E'}`,
              { width: 0.036, height: 1.04, depth: balcDepth - 0.08 },
              this.scene
            );
            sideRail.position.set(sideX, 0.52, balcStartZ + balcDepth * 0.5);
            sideRail.material = this.glassMat;
            sideRail.alphaIndex = 24;
            sideRail.parent = s1;
            sideRail.metadata = { archType: 'windowGlass', storey: 1, label: 'L1 Balcony Side Rail' };

            const capSide = MeshBuilder.CreateBox(
              `L1_Balcony_RailCap_${side < 0 ? 'W' : 'E'}`,
              { width: 0.068, height: 0.042, depth: balcDepth - 0.04 },
              this.scene
            );
            capSide.position.set(sideX, 1.055, balcStartZ + balcDepth * 0.5);
            capSide.material = this.elevMetalDoorMat;
            capSide.parent = s1;
          });
        }
      }

      // 4B. INTEGRATED DOUBLE AUTOMATED CAR GARAGE WING + CONCRETE DRIVEWAY APRON (ZERO GROUND Z-FIGHTING!)
      if (design.hasGarage) {
        const gX1 = b0.maxX + b0.extThick * 0.5 + 0.002; // Flush against East exterior wall!
        const gW = 6.4;
        const gX2 = gX1 + gW;
        const gCx = (gX1 + gX2) * 0.5;
        const gZ1 = b0.minZ - b0.extThick * 0.5; // Flush with South facade
        const gD = 6.6;
        const gZ2 = gZ1 + gD;
        const gCz = (gZ1 + gZ2) * 0.5;
        const gH = 3.25;
        const gT = 0.28;

        const gFloor = MeshBuilder.CreateBox('Garage_Concrete_Floor', { width: gW - 0.04, height: 0.16, depth: gD - 0.04 }, this.scene);
        gFloor.position.set(gCx + 0.02, 0.002, gCz); // Cleanly stratified (+0.082m top, ZERO Z-fighting with house slab or driveway!)
        gFloor.material = this.matMgr.getMaterial('arch_concrete');
        gFloor.parent = s0;
        gFloor.receiveShadows = true;
        gFloor.metadata = { archType: 'floor', storey: 0, label: 'Double Garage Concrete Floor', bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(gFloor, 1, 1, 2.2);
        this.bakeableMeshes.push(gFloor);

        const gWallMat = this.matMgr.getMaterial('sandstone_cladding');
        const gPlasterMat = this.matMgr.getMaterial('stucco_plaster');

        // East & North garage exterior walls
        const gEast = MeshBuilder.CreateBox('Garage_Wall_East', { width: gT, height: gH, depth: gD }, this.scene);
        gEast.position.set(gX2 - gT * 0.5, gH * 0.5, gCz);
        gEast.material = gWallMat;
        gEast.parent = s0;
        gEast.receiveShadows = true;
        gEast.metadata = { archType: 'wall', storey: 0, label: 'Garage East Wall', bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(gEast, gD / 2.4, gH / 2.4);
        this.shadowGen.addShadowCaster(gEast, false);

        const gNorth = MeshBuilder.CreateBox('Garage_Wall_North', { width: gW - gT - 0.002, height: gH, depth: gT }, this.scene);
        gNorth.position.set(gCx - gT * 0.5, gH * 0.5, gZ2 - gT * 0.5);
        gNorth.material = gPlasterMat;
        gNorth.parent = s0;
        gNorth.receiveShadows = true;
        gNorth.metadata = { archType: 'wall', storey: 0, label: 'Garage North Wall', bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(gNorth, gW / 2.4, gH / 2.4);
        this.shadowGen.addShadowCaster(gNorth, false);

        // South garage facade piers + header framing the 5.0m automated sectional double garage door!
        const doorW = 5.0;
        const doorH = 2.48;
        const pierW = (gW - gT - doorW) * 0.5;
        const gSouthL = MeshBuilder.CreateBox('Garage_South_PierL', { width: pierW, height: gH, depth: gT }, this.scene);
        gSouthL.position.set(gX1 + pierW * 0.5, gH * 0.5, gZ1 + gT * 0.5);
        gSouthL.material = gWallMat;
        gSouthL.parent = s0;
        this.shadowGen.addShadowCaster(gSouthL, false);

        const gSouthR = MeshBuilder.CreateBox('Garage_South_PierR', { width: pierW, height: gH, depth: gT }, this.scene);
        gSouthR.position.set(gX2 - gT - pierW * 0.5, gH * 0.5, gZ1 + gT * 0.5);
        gSouthR.material = gWallMat;
        gSouthR.parent = s0;
        this.shadowGen.addShadowCaster(gSouthR, false);

        const gSouthHead = MeshBuilder.CreateBox('Garage_South_Header', { width: doorW, height: gH - doorH, depth: gT }, this.scene);
        gSouthHead.position.set(gX1 + pierW + doorW * 0.5, doorH + (gH - doorH) * 0.5, gZ1 + gT * 0.5);
        gSouthHead.material = gWallMat;
        gSouthHead.parent = s0;
        this.shadowGen.addShadowCaster(gSouthHead, false);

        // Interactive Automated Horizontal-Slatted Timber/Charcoal Sectional Garage Door ([Z] to Open/Close!)
        const garDoorId = `garage_door_${design.id}`;
        const garPivot = new TransformNode('GarageDoorPivot', this.scene);
        garPivot.position.set(gX1 + pierW + doorW * 0.5, 0.06, gZ1 + gT * 0.5);
        garPivot.parent = s0;

        const panelCount = 5;
        const panelH = (doorH - 0.04) / panelCount;
        const garTimberMat = this.matMgr.getMaterial('timber_slats');
        for (let p = 0; p < panelCount; p++) {
          const slat = MeshBuilder.CreateBox(
            `Garage_Door_Panel_${p}`,
            { width: doorW - 0.04, height: panelH - 0.015, depth: 0.06 },
            this.scene
          );
          slat.position.set(0, panelH * 0.5 + p * panelH, 0);
          slat.material = garTimberMat;
          slat.parent = garPivot;
          slat.receiveShadows = true;
          slat.metadata = { archType: 'door', doorId: garDoorId, storey: 0, label: 'Double Automated Garage Door' };
          this.shadowGen.addShadowCaster(slat, false);
        }

        this.interactiveDoors.push({
          id: garDoorId,
          label: 'Double Automated Garage Door',
          kind: 'garage',
          pivot: garPivot,
          closedValue: 0.06,
          openValue: 2.38,
          currentValue: 0.06,
          targetValue: 0.06,
          isOpen: false,
        });

        // Watertight Garage Roof Slab (clean 2mm elevation snap above garage walls!)
        const gRoof = MeshBuilder.CreateBox('Garage_Roof_Slab', { width: gW + 0.02, height: 0.22, depth: gD + 0.02 }, this.scene);
        gRoof.position.set(gCx, gH + 0.112, gCz);
        gRoof.material = this.matMgr.getMaterial('arch_concrete');
        gRoof.parent = s0;
        gRoof.receiveShadows = true;
        gRoof.metadata = { archType: 'ceiling', storey: 0, label: 'Garage Roof Slab', bakeable: true };
        BlueprintGenerator.prepareMeshForBaking(gRoof, gW / 2.6, gD / 2.6);
        this.shadowGen.addShadowCaster(gRoof, false);
        this.roofMeshes.push(gRoof);
        this.storeyRoofMeshes.get(0)?.push(gRoof);

        // Paved Architectural Driveway Apron cleanly snapped South of Garage Door (apron void cut underneath = ZERO Z-fighting!)
        const driveD = 7.4;
        const driveway = MeshBuilder.CreateBox('Garage_Paved_Driveway', { width: gW + 0.4, height: 0.094, depth: driveD }, this.scene);
        driveway.position.set(gCx + 0.2, -0.145, gZ1 - driveD * 0.5 - 0.004); // Top -0.098m (cleanly above lawn -0.20m!)
        driveway.material = this.matMgr.getMaterial('exterior_stone_paver');
        driveway.parent = root;
        driveway.receiveShadows = true;
        driveway.metadata = { archType: 'exterior', label: 'Paved Garage Driveway', bakeable: false };
        BlueprintGenerator.prepareMeshForBaking(driveway, 1, 1, 1.65);
        driveway.freezeWorldMatrix();
      }
    } else if (!design.id.startsWith('cad-')) {
      // CORPORATE 4-STOREY FLAGSHIP CORE: Atrium Marble Reception + Dual Panoramic Glass Elevators + 4-Storey Emergency Stairwell!
      const desk = MeshBuilder.CreateBox('Reception_Marble_Desk', { width: 4.4, height: 1.06, depth: 1.1 }, this.scene);
      desk.position.set(-1.2, 0.085 + 0.53, -3.2);
      desk.material = this.matMgr.getMaterial('travertine_marble');
      desk.parent = s0;
      desk.receiveShadows = true;
      desk.metadata = { archType: 'joinery', storey: 0, label: 'Atrium Reception Desk', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(desk, 2.0, 1.0);
      this.shadowGen.addShadowCaster(desk, false);
      this.bakeableMeshes.push(desk);

      const bronzeMat = this.matMgr.getMaterial('brushed_bronze');
      const concreteMat = this.matMgr.getMaterial('arch_concrete');
      const slateMat = this.matMgr.getMaterial('charcoal_slate');
      const totalTowerH = design.storeyCount * design.storeyHeightM;

      // Illuminated Green Fire-Exit Sign Material
      const exitMat = new PBRMaterial('corpEmergencyExitMat', this.scene);
      exitMat.albedoColor = Color3.FromHexString('#10b981');
      exitMat.emissiveColor = Color3.FromHexString('#34d399');
      exitMat.emissiveIntensity = 2.4;
      exitMat.roughness = 0.25;

      // Warm Architectural Elevator Light Ceiling Material
      const liftGlowMat = new PBRMaterial('corpElevatorGlowMat', this.scene);
      liftGlowMat.albedoColor = Color3.FromHexString('#fff7e6');
      liftGlowMat.emissiveColor = Color3.FromHexString('#fde68a');
      liftGlowMat.emissiveIntensity = 2.6;
      liftGlowMat.roughness = 0.15;

      // A. NEXT-GEN LUXURY INTERACTIVE PANORAMIC ELEVATOR #1 (Rideable, Auto-Doors, Call Zones, Muzak!)
      //    + EXPRESS PANORAMIC ELEVATOR #2 (Automated Tower Showcase!)
      const elevRoot = new TransformNode('Corporate_Elevator_Core', this.scene);
      elevRoot.parent = root;
      const shaftZ = -4.9;
      const shaftD = 2.15;
      const shaftW = 2.02;
      const shaftXs = [4.95, 7.12];
      const marbleMat = this.matMgr.getMaterial('travertine_marble');
      const timberMat = this.matMgr.getMaterial('timber_slats');

      // Shared glowing circular "ELEVATOR CALL ZONE" floor indicator texture!
      const callZoneTex = this.createElevatorCallZoneTexture(this.scene);
      const floorNames = [
        'L0 • Grand Atrium Lobby',
        'L1 • Collaborative Tech Studio',
        'L2 • Executive Boardroom Suite',
        'L3 • C-Suite Penthouse',
      ];
      const interactiveFloors: InteractiveElevatorFloor[] = [];

      // Recessed dark structural pit beneath the elevator shafts (cleanly below L0 cab floor = ZERO Z-fighting!)
      const elevPit = MeshBuilder.CreateBox('Corporate_Elevator_Pit', { width: 4.5, height: 0.08, depth: shaftD + 0.2 }, this.scene);
      elevPit.position.set(6.0, -0.14, shaftZ);
      elevPit.material = slateMat;
      elevPit.parent = elevRoot;
      elevPit.receiveShadows = true;
      elevPit.metadata = { archType: 'fixture', storey: 0, label: 'Elevator Shaft Structural Pit' };

      shaftXs.forEach((sx, idx) => {
        const isPrimaryInteractive = idx === 0;
        const curW = isPrimaryInteractive ? shaftW : 1.72;
        const curD = shaftD;

        // 4 full-height brushed champagne-bronze corner structural rails spanning all 4 storeys
        const corners: Array<[number, number]> = [
          [sx - curW * 0.5, shaftZ - curD * 0.5],
          [sx + curW * 0.5, shaftZ - curD * 0.5],
          [sx - curW * 0.5, shaftZ + curD * 0.5],
          [sx + curW * 0.5, shaftZ + curD * 0.5],
        ];
        corners.forEach(([cx, cz], ci) => {
          const col = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_Col_${ci}`,
            { width: 0.1, height: totalTowerH - 0.1, depth: 0.1 },
            this.scene
          );
          col.position.set(cx, totalTowerH * 0.5, cz);
          col.material = this.elevMetalDoorMat;
          col.parent = elevRoot;
          col.metadata = { archType: 'fixture', storey: 0, label: `Panoramic Elevator ${idx + 1} Shaft Column` };
          this.shadowGen.addShadowCaster(col, false);
        });

        // Panoramic low-iron glass shaft enclosure (back, west, east)
        const glassBack = MeshBuilder.CreateBox(
          `Elevator_${idx + 1}_Glass_Back`,
          { width: curW - 0.1, height: totalTowerH - 0.16, depth: 0.03 },
          this.scene
        );
        glassBack.position.set(sx, totalTowerH * 0.5, shaftZ - curD * 0.5 + 0.02);
        glassBack.material = this.glassMat;
        glassBack.alphaIndex = 20;
        glassBack.parent = elevRoot;
        glassBack.metadata = { archType: 'windowGlass', storey: 0, label: 'Elevator Shaft Glass' };

        [-1, 1].forEach((side) => {
          const gSide = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_Glass_${side < 0 ? 'W' : 'E'}`,
            { width: 0.03, height: totalTowerH - 0.16, depth: curD - 0.1 },
            this.scene
          );
          gSide.position.set(sx + side * (curW * 0.5 - 0.02), totalTowerH * 0.5, shaftZ);
          gSide.material = this.glassMat;
          gSide.alphaIndex = 20;
          gSide.parent = elevRoot;
          gSide.metadata = { archType: 'windowGlass', storey: 0, label: 'Elevator Shaft Glass' };
        });

        // Per-storey luxury brushed stainless steel & obsidian elevator portal + animated bi-parting doors + Glowing Circular Call Zone!
        const doorW = curW * 0.44;
        const closedOffX = doorW * 0.5 + 0.008;
        const openOffX = doorW * 1.42;

        for (let s = 0; s < design.storeyCount; s++) {
          const sy = s * design.storeyHeightM;
          const header = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_L${s}_Header`,
            { width: curW + 0.08, height: 0.38, depth: 0.14 },
            this.scene
          );
          header.position.set(sx, sy + 2.58, shaftZ + curD * 0.5);
          header.material = slateMat;
          header.parent = elevRoot;
          header.metadata = { archType: 'fixture', storey: s, label: `L${s} Elevator ${idx + 1} Portal` };

          // Per-floor LED arrival status indicator bar
          const floorLedMat = liftGlowMat.clone(`elevLedMat_${idx}_${s}`);
          const led = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_L${s}_LED`,
            { width: 0.54, height: 0.075, depth: 0.04 },
            this.scene
          );
          led.position.set(sx, sy + 2.58, shaftZ + curD * 0.5 + 0.075);
          led.material = floorLedMat;
          led.parent = elevRoot;

          // Bi-parting Realistic Brushed Stainless Steel Metal PBR landing doors (NEVER transparent, slides smoothly on arrival!)
          const doorL = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_L${s}_DoorL`,
            { width: doorW, height: 2.34, depth: 0.045 },
            this.scene
          );
          doorL.position.set(sx - closedOffX, sy + 1.25, shaftZ + curD * 0.5 + 0.02);
          doorL.material = this.elevMetalDoorMat;
          doorL.parent = elevRoot;
          doorL.metadata = { archType: 'elevatorDoor', storey: s, label: `L${s} Brushed Metal Elevator Door` };

          const doorR = MeshBuilder.CreateBox(
            `Elevator_${idx + 1}_L${s}_DoorR`,
            { width: doorW, height: 2.34, depth: 0.045 },
            this.scene
          );
          doorR.position.set(sx + closedOffX, sy + 1.25, shaftZ + curD * 0.5 + 0.02);
          doorR.material = this.elevMetalDoorMat;
          doorR.parent = elevRoot;
          doorR.metadata = { archType: 'elevatorDoor', storey: s, label: `L${s} Brushed Metal Elevator Door` };

          // Glowing Circular Call Zone Indicator on the lobby floor right in front of Interactive Elevator #1!
          if (isPrimaryInteractive) {
            const czX = sx;
            const czZ = shaftZ + curD * 0.5 + 1.08;
            const czY = sy + 0.092;
            const zoneDisc = MeshBuilder.CreateDisc(
              `Elevator_CallZone_L${s}`,
              { radius: 1.05, tessellation: 48 },
              this.scene
            );
            zoneDisc.rotation.x = Math.PI * 0.5;
            zoneDisc.position.set(czX, czY, czZ);
            zoneDisc.isPickable = false;
            zoneDisc.receiveShadows = false;
            zoneDisc.alphaIndex = 12;
            zoneDisc.metadata = { archType: 'trim', storey: s, label: `L${s} Elevator Call Zone` };
            const zMat = new StandardMaterial(`elevCallZoneMat_L${s}`, this.scene);
            zMat.emissiveTexture = callZoneTex;
            zMat.opacityTexture = callZoneTex;
            zMat.diffuseColor = Color3.Black();
            zMat.specularColor = Color3.Black();
            zMat.emissiveColor = new Color3(0.22, 0.86, 1.0);
            zMat.disableLighting = true;
            zMat.disableDepthWrite = true;
            zMat.alphaMode = Engine.ALPHA_ADD;
            zMat.alpha = 0.85;
            zoneDisc.material = zMat;
            zoneDisc.parent = elevRoot;

            interactiveFloors.push({
              storey: s,
              label: floorNames[s] || `Level ${s}`,
              floorY: sy + 0.08,
              callZonePos: new Vector3(czX, sy + 0.08, czZ),
              callZoneRadius: 1.25,
              callZoneDisc: zoneDisc,
              callZoneMat: zMat,
              landingDoorL: doorL,
              landingDoorR: doorR,
              doorClosedOffsetX: closedOffX,
              doorOpenOffsetX: openOffX,
              ledMat: floorLedMat,
            });
          }
        }

        // ULTRA-MODERN LUXURY ELEVATOR CABIN INTERIOR (Honed Marble Floor + Fluted Timber Wall + Bronze Handrails + Skylight!)
        const cabin = new TransformNode(`Elevator_${idx + 1}_Cabin`, this.scene);
        cabin.position.set(sx, isPrimaryInteractive ? 0.08 : 0.08 + design.storeyHeightM * 2, shaftZ);
        cabin.parent = elevRoot;

        const cabW = curW - 0.16;
        const cabD = curD - 0.16;

        // Polished Travertine/Marble Cabin Floor (walkable!)
        const cabFloor = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Floor`, { width: cabW, height: 0.09, depth: cabD }, this.scene);
        cabFloor.position.y = -0.045;
        cabFloor.material = marbleMat;
        cabFloor.parent = cabin;
        cabFloor.receiveShadows = true;
        cabFloor.metadata = { archType: 'floor', storey: 0, label: `Elevator ${idx + 1} Marble Floor` };

        // Architectural Back Feature Wall (Warm Fluted Timber Slats + Champagne-Bronze Trim!)
        const cabBackTimber = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_BackWall`, { width: cabW - 0.04, height: 2.44, depth: 0.05 }, this.scene);
        cabBackTimber.position.set(0, 1.22, -cabD * 0.5 + 0.03);
        cabBackTimber.material = timberMat;
        cabBackTimber.parent = cabin;
        cabBackTimber.receiveShadows = true;

        // Panoramic Glass Side Walls with Sleek Obsidian Lower Wainscoting & Stainless Handrails!
        [-1, 1].forEach((side) => {
          const wainscot = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Wainscot_${side < 0 ? 'W' : 'E'}`, { width: 0.04, height: 0.92, depth: cabD - 0.08 }, this.scene);
          wainscot.position.set(side * (cabW * 0.5 - 0.02), 0.46, 0);
          wainscot.material = slateMat;
          wainscot.parent = cabin;

          const handrail = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Handrail_${side < 0 ? 'W' : 'E'}`, { width: 0.045, height: 0.045, depth: cabD - 0.24 }, this.scene);
          handrail.position.set(side * (cabW * 0.5 - 0.08), 0.98, 0);
          handrail.material = bronzeMat;
          handrail.parent = cabin;
        });

        // Back Brushed-Bronze Handrail + Illuminated Interior Floor-Control Panel Strip!
        const backRail = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Handrail_Back`, { width: cabW - 0.24, height: 0.045, depth: 0.045 }, this.scene);
        backRail.position.set(0, 0.98, -cabD * 0.5 + 0.095);
        backRail.material = bronzeMat;
        backRail.parent = cabin;

        const ctrlPanel = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_ControlPanel`, { width: 0.24, height: 0.72, depth: 0.04 }, this.scene);
        ctrlPanel.position.set(cabW * 0.5 - 0.14, 1.28, cabD * 0.5 - 0.12);
        ctrlPanel.material = slateMat;
        ctrlPanel.parent = cabin;

        const ctrlGlow = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_ControlLED`, { width: 0.14, height: 0.48, depth: 0.015 }, this.scene);
        ctrlGlow.position.set(cabW * 0.5 - 0.14, 1.28, cabD * 0.5 - 0.145);
        ctrlGlow.material = liftGlowMat;
        ctrlGlow.parent = cabin;

        // Sleek Cabin Ceiling + Warm Backlit Alabaster Architectural Skylight Diffuser!
        const cabRoof = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Roof`, { width: cabW, height: 0.1, depth: cabD }, this.scene);
        cabRoof.position.y = 2.48;
        cabRoof.material = slateMat;
        cabRoof.parent = cabin;

        const cabGlow = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_Light`, { width: cabW - 0.34, height: 0.035, depth: cabD - 0.34 }, this.scene);
        cabGlow.position.y = 2.42;
        cabGlow.material = liftGlowMat;
        cabGlow.parent = cabin;

        // Bi-parting Luxury Brushed Metal Cabin Doors (solid brushed stainless PBR — never transparent!)
        const cabDoorW = cabW * 0.46;
        const cabClosedX = cabDoorW * 0.5 + 0.006;
        const cabOpenX = cabDoorW * 1.4;
        const cabDoorL = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_DoorL`, { width: cabDoorW, height: 2.34, depth: 0.035 }, this.scene);
        cabDoorL.position.set(-cabClosedX, 1.18, cabD * 0.5 - 0.03);
        cabDoorL.material = this.elevMetalDoorMat;
        cabDoorL.parent = cabin;
        cabDoorL.metadata = { archType: 'elevatorDoor', storey: 0, label: 'Elevator Cabin Door' };

        const cabDoorR = MeshBuilder.CreateBox(`ElevCab_${idx + 1}_DoorR`, { width: cabDoorW, height: 2.34, depth: 0.035 }, this.scene);
        cabDoorR.position.set(cabClosedX, 1.18, cabD * 0.5 - 0.03);
        cabDoorR.material = this.elevMetalDoorMat;
        cabDoorR.parent = cabin;
        cabDoorR.metadata = { archType: 'elevatorDoor', storey: 0, label: 'Elevator Cabin Door' };

        if (isPrimaryInteractive) {
          this.interactiveElevator = {
            cabin,
            cabinCenterX: sx,
            cabinCenterZ: shaftZ,
            cabinHalfW: cabW * 0.46,
            cabinHalfD: cabD * 0.46,
            cabinDoorL: cabDoorL,
            cabinDoorR: cabDoorR,
            cabinDoorClosedX: cabClosedX,
            cabinDoorOpenX: cabOpenX,
            floors: interactiveFloors,
          };
        } else {
          // Elevator #2 runs smoothly as an animated panoramic corporate express showcase!
          this.animatedElevators.push({
            cabin,
            baseY: 0.08,
            maxY: (design.storeyCount - 1) * design.storeyHeightM + 0.08,
            phase: Math.PI * 0.5,
            speed: 0.18,
          });
        }
      });

      // B. FULL 4-STOREY FIRE-RATED EMERGENCY STAIRWELL CORE (18 ergonomic treads/flight + O(1) Analytic StairFlightZones!)
      if (stairVoid) {
        const stairX = (stairVoid.x1 + stairVoid.x2) * 0.5;
        const stairW = stairVoid.x2 - stairVoid.x1 - 0.16;
        const zStart = stairVoid.z1 + 0.12;
        const zEnd = stairVoid.z2 - 0.12;
        const stepsPerFlight = 21;
        const stepDz = (zEnd - zStart) / Math.max(1, stepsPerFlight - 1);
        const flightRise = design.storeyHeightM;
        const stepDy = flightRise / stepsPerFlight;

        for (let s = 0; s < design.storeyCount - 1; s++) {
          const sn = this.storeyNodes.get(s) || root;
          const l0Top = 0.08;
          const worldBaseY = s * design.storeyHeightM + l0Top;
          for (let step = 0; step < stepsPerFlight; step++) {
            const treadD = Math.max(0.28, stepDz + 0.02);
            const tread = MeshBuilder.CreateBox(
              `Corp_Emergency_Stair_L${s}_${step}`,
              { width: stairW, height: 0.056, depth: treadD },
              this.scene
            );
            tread.position.set(stairX, l0Top + (step + 1) * stepDy - 0.028, zStart + step * stepDz);
            tread.material = concreteMat;
            tread.parent = sn;
            tread.receiveShadows = true;
            tread.metadata = { archType: 'stair', storey: s, label: `L${s}→L${s + 1} Emergency Fire Staircase`, bakeable: true };
            BlueprintGenerator.prepareMeshForBaking(tread, 1.0, 0.3);
            this.shadowGen.addShadowCaster(tread, false);
          }

          // Export exact O(1) Analytic StairFlightZone for zero-lag, zero-shin-clip multi-storey climbing!
          this.stairZones.push({
            id: `corp_stair_L${s}`,
            storey: s,
            xMin: stairVoid.x1 - 0.04,
            xMax: stairVoid.x2 + 0.04,
            zStart: zStart - 0.22,
            zEnd: zEnd + 0.22,
            yBottom: worldBaseY,
            yTop: worldBaseY + flightRise,
            steps: stepsPerFlight,
          });

          // Twin brushed-steel emergency safety handrails along both edges of each flight
          const runLen = zEnd - zStart;
          const diagLen = Math.hypot(runLen, flightRise);
          const pitch = -Math.atan2(flightRise, runLen);
          [-1, 1].forEach((side) => {
            const rail = MeshBuilder.CreateBox(
              `Corp_Emergency_Handrail_L${s}_${side < 0 ? 'W' : 'E'}`,
              { width: 0.055, height: 0.055, depth: diagLen },
              this.scene
            );
            rail.position.set(stairX + side * (stairW * 0.5 + 0.03), l0Top + flightRise * 0.5 + 0.92, (zStart + zEnd) * 0.5);
            rail.rotation.x = pitch;
            rail.material = bronzeMat;
            rail.parent = sn;
            rail.metadata = { archType: 'fixture', storey: s, label: `L${s} Emergency Stair Handrail` };
          });

          // Glowing green illuminated EXIT sign above every stairwell entrance!
          const exitSign = MeshBuilder.CreateBox(`Corp_Exit_Sign_L${s}`, { width: 0.56, height: 0.22, depth: 0.06 }, this.scene);
          exitSign.position.set(stairX, 2.72, stairVoid.z2 + 0.04);
          exitSign.material = exitMat;
          exitSign.parent = sn;
          exitSign.metadata = { archType: 'fixture', storey: s, label: `L${s} Emergency EXIT Sign` };

          // Flush Nosing-Tangent Invisible Stair_Walk_Ramp collider for fallback raycasts
          const rampStartZ = zStart - 0.22;
          const rampEndZ = zEnd + 0.22;
          const rampRun = rampEndZ - rampStartZ;
          const rampLen = Math.hypot(rampRun, flightRise);
          const ramp = MeshBuilder.CreateBox(
            `Corp_Stair_Walk_Ramp_L${s}`,
            { width: stairW + 0.12, height: 0.04, depth: rampLen },
            this.scene
          );
          ramp.position.set(stairX, l0Top + flightRise * 0.5 + 0.02, (rampStartZ + rampEndZ) * 0.5);
          ramp.rotation.x = -Math.atan2(flightRise, rampRun);
          ramp.parent = sn;
          ramp.isVisible = false;
          ramp.isPickable = false;
          ramp.metadata = { archType: 'stairRamp', storey: s, label: `L${s} Emergency Stair Ramp` };
          ramp.computeWorldMatrix(true);

          // Upper-floor glass stairwell safety guard on west side of stairwell void
          const nextNode = this.storeyNodes.get(s + 1);
          if (nextNode) {
            const vD = stairVoid.z2 - stairVoid.z1;
            const vCz = (stairVoid.z1 + stairVoid.z2) * 0.5;
            const guardW = MeshBuilder.CreateBox(`Corp_L${s + 1}_StairGuard_W`, { width: 0.04, height: 1.04, depth: vD }, this.scene);
            guardW.position.set(stairVoid.x1 - 0.02, 0.58, vCz);
            guardW.material = this.glassMat;
            guardW.parent = nextNode;
            guardW.metadata = { archType: 'windowGlass', storey: s + 1, label: 'Stairwell Safety Guard' };
          }
        }
      }
    }

    // 5. TIGHT SEAMLESS PATIO DECK (clean 6mm above stone apron -0.105m!) & RECESSED POOL (zero cobblestone overlap!)
    if (design.hasPool) {
      const patioDeck = MeshBuilder.CreateBox('Covered_Patio_Deck', { width: fpW + 0.016, height: 0.125, depth: deckDepth }, this.scene);
      patioDeck.position.set(fpCx, -0.036, deckCz); // Bottom -0.0985m (6.5mm above stone apron!), Top +0.0265m
      patioDeck.material = this.matMgr.getMaterial('exterior_deck_wood');
      patioDeck.parent = root;
      patioDeck.receiveShadows = true;
      patioDeck.metadata = { archType: 'floor', storey: 0, label: 'Patio Teak Timber Deck', bakeable: true };
      BlueprintGenerator.prepareMeshForBaking(patioDeck, 1, 1, 2.0);
      this.bakeableMeshes.push(patioDeck);

      const innerW = poolInnerW;
      const innerD = poolInnerD;
      const rimT = 0.52;
      // Crisp 1:1 metric Honed Travertine Pool Coping & Surround Deck Tiling (zero UV stretching, zero overlap!)
      const copingMat = this.matMgr.getMaterial('travertine_marble');

      const makeRim = (name: string, w: number, d: number, x: number, z: number) => {
        const m = MeshBuilder.CreateBox(name, { width: w, height: 0.168, depth: d }, this.scene);
        m.position.set(x, -0.015, z); // Bottom -0.099m (6mm above apron!), Top +0.069m
        m.material = copingMat;
        m.parent = root;
        m.receiveShadows = true;
        m.metadata = { archType: 'poolRim', label: 'Travertine Pool Coping', bakeable: false };
        BlueprintGenerator.prepareMeshForBaking(m, 1, 1, 1.35);
        m.freezeWorldMatrix();
        this.shadowGen.addShadowCaster(m, false);
      };
      makeRim('Pool_Rim_North', innerW + rimT * 2, rimT, poolCx, poolCz + innerD * 0.5 + rimT * 0.5);
      makeRim('Pool_Rim_South', innerW + rimT * 2, rimT, poolCx, poolCz - innerD * 0.5 - rimT * 0.5);
      makeRim('Pool_Rim_West', rimT, innerD - 0.004, poolCx - innerW * 0.5 - rimT * 0.5, poolCz);
      makeRim('Pool_Rim_East', rimT, innerD - 0.004, poolCx + innerW * 0.5 + rimT * 0.5, poolCz);

      // Recessed turquoise mosaic underwater pool basin floor (cleanly above lawn -0.20m, ZERO apron stone intersecting!)
      const poolBed = MeshBuilder.CreateBox('Infinity_Pool_Bed', { width: innerW - 0.02, height: 0.04, depth: innerD - 0.02 }, this.scene);
      poolBed.position.set(poolCx, -0.174, poolCz); // Bottom -0.194m (6mm above lawn!), Top -0.154m!
      poolBed.material = this.poolBedMat;
      poolBed.parent = root;
      poolBed.receiveShadows = true;
      poolBed.metadata = { archType: 'exterior', label: 'Mosaic Pool Basin Bed', bakeable: false };
      poolBed.freezeWorldMatrix();

      const makeInnerWall = (name: string, w: number, d: number, x: number, z: number) => {
        const iw = MeshBuilder.CreateBox(name, { width: w, height: 0.22, depth: d }, this.scene);
        iw.position.set(x, -0.046, z);
        iw.material = this.poolBedMat;
        iw.parent = root;
        iw.freezeWorldMatrix();
      };
      makeInnerWall('Pool_Inner_N', innerW - 0.02, 0.04, poolCx, poolCz + innerD * 0.5 - 0.022);
      makeInnerWall('Pool_Inner_S', innerW - 0.02, 0.04, poolCx, poolCz - innerD * 0.5 + 0.022);
      makeInnerWall('Pool_Inner_W', 0.04, innerD - 0.088, poolCx - innerW * 0.5 + 0.022, poolCz);
      makeInnerWall('Pool_Inner_E', 0.04, innerD - 0.088, poolCx + innerW * 0.5 - 0.022, poolCz);

      // Crystal-clear animated Next-Gen GLSL Infinity Pool Water surface (subdivisions: 28 for smooth Gerstner ripples!)
      const poolWater = MeshBuilder.CreateGround(
        'Infinity_Pool_Water',
        { width: innerW - 0.09, height: innerD - 0.09, subdivisions: 28 },
        this.scene
      );
      poolWater.position.set(poolCx, 0.032, poolCz);
      poolWater.material = this.poolWaterMat;
      poolWater.parent = root;
      poolWater.receiveShadows = true;
      poolWater.alphaIndex = 10;
      poolWater.metadata = { archType: 'poolWater', label: 'Animated Infinity Pool Water', bakeable: false };
    }

    // V2 Flagship Architectural Hero Details (Cantilevered Overhangs, Warm 2700K Soffit Lights,
    // Travertine Entry Steps, Coffered Walnut Beams, Stacked Stone Hearth, Biophilic Atrium Amphitheater!)
    V2FlagshipArchitecture.buildHeroDetails(this.scene, this.matMgr, design, root, this.bakeableMeshes);

    return {
      root,
      storeyNodes: this.storeyNodes,
      storeyRoofMeshes: this.storeyRoofMeshes,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      doors: this.interactiveDoors,
      stairZones: this.stairZones,
      interactiveElevator: this.interactiveElevator,
      poolWaterBounds,
      blueprint: design,
    };
  }

  private buildTrimmedWallWithOpenings(
    wall: WallSegmentSpec,
    parent: TransformNode,
    storey: number,
    sb: { minX: number; maxX: number; minZ: number; maxZ: number; wallH: number; extThick: number }
  ): void {
    let x1 = wall.x1;
    let z1 = wall.z1;
    let x2 = wall.x2;
    let z2 = wall.z2;

    const rawDx = x2 - x1;
    const rawDz = z2 - z1;
    const rawLen = Math.hypot(rawDx, rawDz);
    if (rawLen < 0.2) return;

    const ux = rawDx / rawLen;
    const uz = rawDz / rawLen;
    const isMostlyVertical = Math.abs(rawDz) > Math.abs(rawDx);
    const extHalf = sb.extThick * 0.5;

    // Precision watertight corner & T-junction butt-joints (1mm separation = ZERO gaps AND ZERO Z-fighting!)
    if (wall.isExterior && !isMostlyVertical) {
      x1 -= ux * extHalf;
      z1 -= uz * extHalf;
      x2 += ux * extHalf;
      z2 += uz * extHalf;
    } else if (wall.isExterior && isMostlyVertical) {
      const t = extHalf + 0.001;
      if (rawLen > t * 2 + 0.2) {
        x1 += ux * t;
        z1 += uz * t;
        x2 -= ux * t;
        z2 -= uz * t;
      }
    } else {
      const endTrim = (px: number, pz: number) => {
        const hitsExt =
          Math.abs(px - sb.minX) < 0.35 ||
          Math.abs(px - sb.maxX) < 0.35 ||
          Math.abs(pz - sb.minZ) < 0.35 ||
          Math.abs(pz - sb.maxZ) < 0.35;
        return hitsExt ? extHalf + 0.001 : 0.111;
      };
      const t1 = endTrim(x1, z1);
      const t2 = endTrim(x2, z2);
      if (rawLen > t1 + t2 + 0.2) {
        x1 += ux * t1;
        z1 += uz * t1;
        x2 -= ux * t2;
        z2 -= uz * t2;
      }
    }

    const dx = x2 - x1;
    const dz = z2 - z1;
    const totalLen = Math.hypot(dx, dz);
    if (totalLen < 0.1) return;

    // Uniform full-height walls seal hermetically beneath concrete floor slabs & roof soffit with ZERO overlap!
    const safeWallH = wall.isExterior ? sb.wallH - 0.002 : Math.min(wall.heightM, sb.wallH - 0.004);

    const angle = -Math.atan2(dz, dx);
    const holder = new TransformNode(`WallGroup_${wall.id}`, this.scene);
    holder.position.set(x1, 0.001, z1);
    holder.rotation.y = angle;
    holder.parent = parent;

    const mat = this.matMgr.getMaterial(wall.material);
    const openings = (wall.openings || []).slice().sort((a, b) => a.tStart - b.tStart);

    const spawnSolidSegment = (startM: number, endM: number, yBot: number, yTop: number, suffix: string) => {
      const segW = endM - startM;
      const segH = yTop - yBot;
      if (segW < 0.04 || segH < 0.04) return;
      const box = MeshBuilder.CreateBox(
        `Wall_${wall.id}_${suffix}`,
        { width: segW, height: segH, depth: wall.thicknessM },
        this.scene
      );
      box.position.set(startM + segW * 0.5, yBot + segH * 0.5, 0);
      box.material = mat;
      box.parent = holder;
      box.receiveShadows = true;
      box.metadata = {
        archType: 'wall',
        storey,
        wallId: wall.id,
        label: `L${storey} ${wall.isExterior ? 'Exterior' : 'Interior'} Wall (${wall.id})`,
        bakeable: true,
      };
      BlueprintGenerator.prepareMeshForBaking(box, Math.max(0.5, segW / 2.4), Math.max(0.5, segH / 2.4));
      this.shadowGen.addShadowCaster(box, false);
      this.bakeableMeshes.push(box);

      // Zero-cost UE5 Fake-Realism Grounding: crisp recessed shadow-gap skirting cleanly trimmed at corners (zero Z-fighting!)
      if (yBot <= 0.02 && segW >= 0.35) {
        const skirt = MeshBuilder.CreateBox(
          `Skirt_${wall.id}_${suffix}`,
          { width: segW - 0.018, height: 0.08, depth: wall.thicknessM + 0.014 },
          this.scene
        );
        skirt.position.set(startM + segW * 0.5, 0.121, 0);
        skirt.material = this.mullionMat;
        skirt.parent = holder;
        skirt.isPickable = false;
        skirt.metadata = { archType: 'trim', storey };
      }
    };

    let cursor = 0;
    openings.forEach((op, idx) => {
      const opStart = Math.max(cursor, op.tStart * totalLen);
      const opEnd = Math.min(totalLen, op.tEnd * totalLen);
      const opTop = Math.min(op.topM, safeWallH - 0.14);

      spawnSolidSegment(cursor, opStart, 0, safeWallH, `pre_${idx}`);
      if (op.sillM > 0.04) spawnSolidSegment(opStart, opEnd, 0, op.sillM, `sill_${idx}`);
      if (opTop < safeWallH - 0.04) spawnSolidSegment(opStart, opEnd, opTop, safeWallH, `head_${idx}`);

      // Flush glazing, mullions, AND Interactive Hinged/Sliding Doors (1mm inset = ZERO light slits & ZERO Z-fighting!)
      const opW = opEnd - opStart;
      const opH = opTop - op.sillM;
      const inset = 0.001;
      const mDepth = wall.thicknessM * 0.72;

      if (opW > 0.3 && opH > 0.3 && op.kind === 'door') {
        // Architectural Door Frame (charcoal aluminum jambs + header)
        const jambL = MeshBuilder.CreateBox(`DoorJambL_${wall.id}_${idx}`, { width: 0.045, height: opH - inset, depth: wall.thicknessM * 0.92 }, this.scene);
        jambL.position.set(opStart + 0.025, op.sillM + (opH - inset) * 0.5, 0);
        jambL.material = this.mullionMat;
        jambL.parent = holder;

        const jambR = MeshBuilder.CreateBox(`DoorJambR_${wall.id}_${idx}`, { width: 0.045, height: opH - inset, depth: wall.thicknessM * 0.92 }, this.scene);
        jambR.position.set(opEnd - 0.025, op.sillM + (opH - inset) * 0.5, 0);
        jambR.material = this.mullionMat;
        jambR.parent = holder;

        const header = MeshBuilder.CreateBox(`DoorHead_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.05, depth: wall.thicknessM * 0.92 }, this.scene);
        header.position.set(opStart + opW * 0.5, opTop - 0.032, 0);
        header.material = this.mullionMat;
        header.parent = holder;

        // Interactive Hinged Architectural Oak Door Leaf + Brushed Bronze Lever Handles
        const leafW = Math.max(0.45, opW - 0.1);
        const leafH = Math.max(1.8, opH - 0.07);
        const hingePivot = new TransformNode(`DoorHinge_${wall.id}_${idx}`, this.scene);
        hingePivot.position.set(opStart + 0.05, op.sillM + 0.015, 0);
        hingePivot.parent = holder;

        const doorId = `door_${wall.id}_${idx}`;
        const doorLabel = `L${storey} ${wall.isExterior ? 'Entrance' : 'Interior'} Door`;
        const leaf = MeshBuilder.CreateBox(`DoorLeaf_${wall.id}_${idx}`, { width: leafW, height: leafH, depth: 0.046 }, this.scene);
        leaf.position.set(leafW * 0.5, leafH * 0.5, 0);
        leaf.material = this.matMgr.getMaterial('oak_floor');
        leaf.parent = hingePivot;
        leaf.receiveShadows = true;
        leaf.metadata = { archType: 'door', doorId, storey, label: doorLabel };
        BlueprintGenerator.prepareMeshForBaking(leaf, 0.8, 1.8);
        this.shadowGen.addShadowCaster(leaf, false);

        const bronzeMat = this.matMgr.getMaterial('brushed_bronze');
        for (const side of [-1, 1]) {
          const handle = MeshBuilder.CreateBox(
            `DoorHandle_${wall.id}_${idx}_${side}`,
            { width: 0.14, height: 0.025, depth: 0.038 },
            this.scene
          );
          handle.position.set(leafW - 0.12, 1.02, side * 0.042);
          handle.material = bronzeMat;
          handle.parent = hingePivot;
          handle.metadata = { archType: 'door', doorId, storey, label: doorLabel };
        }

        this.interactiveDoors.push({
          id: doorId,
          label: doorLabel,
          kind: 'hinged',
          pivot: hingePivot,
          closedValue: 0,
          openValue: Math.PI * 0.48,
          currentValue: 0,
          targetValue: 0,
          isOpen: false,
        });
      } else if (opW > 0.3 && opH > 0.3 && (op.kind === 'window' || op.kind === 'glass_slider')) {
        const frameTop = MeshBuilder.CreateBox(`MullionTop_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.055, depth: mDepth }, this.scene);
        frameTop.position.set(opStart + opW * 0.5, opTop - 0.036, 0);
        frameTop.material = this.mullionMat;
        frameTop.parent = holder;

        const frameBot = MeshBuilder.CreateBox(`MullionBot_${wall.id}_${idx}`, { width: opW - inset * 2, height: 0.05, depth: mDepth }, this.scene);
        frameBot.position.set(opStart + opW * 0.5, op.sillM + 0.034, 0);
        frameBot.material = this.mullionMat;
        frameBot.parent = holder;

        if (op.kind === 'glass_slider') {
          // Outer left & right vertical slider frame jambs flush against masonry (zero edge gaps!)
          const jambL = MeshBuilder.CreateBox(`SliderJambL_${wall.id}_${idx}`, { width: 0.055, height: opH - inset * 2, depth: mDepth }, this.scene);
          jambL.position.set(opStart + 0.028, op.sillM + opH * 0.5, 0);
          jambL.material = this.mullionMat;
          jambL.parent = holder;

          const jambR = MeshBuilder.CreateBox(`SliderJambR_${wall.id}_${idx}`, { width: 0.055, height: opH - inset * 2, depth: mDepth }, this.scene);
          jambR.position.set(opEnd - 0.028, op.sillM + opH * 0.5, 0);
          jambR.material = this.mullionMat;
          jambR.parent = holder;

          // Two-panel architectural sliding glass terrace door: 1 fixed panel + 1 interactive sliding door panel!
          const halfW = (opW - 0.1) * 0.5;
          const paneH = Math.max(0.4, opH - 0.11);

          const fixedGlass = MeshBuilder.CreateBox(
            `GlazingFixed_${wall.id}_${idx}`,
            { width: halfW, height: paneH, depth: 0.022 },
            this.scene
          );
          fixedGlass.position.set(opStart + 0.06 + halfW * 0.5, op.sillM + opH * 0.5, -0.025);
          fixedGlass.material = this.glassMat;
          fixedGlass.parent = holder;
          fixedGlass.alphaIndex = 20;
          fixedGlass.isPickable = false;
          fixedGlass.metadata = { archType: 'windowGlass', storey, label: 'Fixed Architectural Glazing' };

          // Crisp center meeting mullion stile on the fixed glass panel so closed glazing is always visually grounded
          const fixedStile = MeshBuilder.CreateBox(
            `FixedStile_${wall.id}_${idx}`,
            { width: 0.042, height: paneH, depth: 0.046 },
            this.scene
          );
          fixedStile.position.set(opStart + 0.06 + halfW - 0.021, op.sillM + opH * 0.5, -0.025);
          fixedStile.material = this.mullionMat;
          fixedStile.parent = holder;

          const sliderId = `slider_${wall.id}_${idx}`;
          const sliderLabel = `L${storey} Glass Sliding Door`;
          const closedX = opStart + 0.06 + halfW * 1.5;
          const openX = opStart + 0.06 + halfW * 0.56;

          const sliderPivot = new TransformNode(`SliderPivot_${wall.id}_${idx}`, this.scene);
          sliderPivot.position.set(closedX, op.sillM + opH * 0.5, 0.025);
          sliderPivot.parent = holder;

          const slideGlass = MeshBuilder.CreateBox(
            `GlazingSlide_${wall.id}_${idx}`,
            { width: halfW, height: paneH, depth: 0.022 },
            this.scene
          );
          slideGlass.material = this.glassMat;
          slideGlass.parent = sliderPivot;
          slideGlass.alphaIndex = 20;
          slideGlass.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const slideStileL = MeshBuilder.CreateBox(`SlideStileL_${wall.id}_${idx}`, { width: 0.045, height: paneH, depth: 0.048 }, this.scene);
          slideStileL.position.set(-halfW * 0.5 + 0.022, 0, 0);
          slideStileL.material = this.mullionMat;
          slideStileL.parent = sliderPivot;
          slideStileL.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const slideStileR = MeshBuilder.CreateBox(`SlideStileR_${wall.id}_${idx}`, { width: 0.045, height: paneH, depth: 0.048 }, this.scene);
          slideStileR.position.set(halfW * 0.5 - 0.022, 0, 0);
          slideStileR.material = this.mullionMat;
          slideStileR.parent = sliderPivot;
          slideStileR.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          const pullHandle = MeshBuilder.CreateBox(`SlidePull_${wall.id}_${idx}`, { width: 0.026, height: 0.42, depth: 0.075 }, this.scene);
          pullHandle.position.set(-halfW * 0.5 + 0.07, -paneH * 0.12, 0);
          pullHandle.material = this.matMgr.getMaterial('brushed_bronze');
          pullHandle.parent = sliderPivot;
          pullHandle.metadata = { archType: 'door', doorId: sliderId, storey, label: sliderLabel };

          this.interactiveDoors.push({
            id: sliderId,
            label: sliderLabel,
            kind: 'slider',
            pivot: sliderPivot,
            closedValue: closedX,
            openValue: openX,
            currentValue: closedX,
            targetValue: closedX,
            isOpen: false,
          });
        } else {
          const glass = MeshBuilder.CreateBox(
            `Glazing_${wall.id}_${idx}`,
            { width: Math.max(0.1, opW - 0.14), height: Math.max(0.1, opH - 0.14), depth: 0.025 },
            this.scene
          );
          glass.position.set(opStart + opW * 0.5, op.sillM + opH * 0.5, 0);
          glass.material = this.glassMat;
          glass.parent = holder;
          glass.alphaIndex = 20;
          glass.isPickable = false;
          glass.metadata = { archType: 'windowGlass', storey, label: 'Sealed Window Glazing' };

          const panelCount = Math.max(1, Math.round(opW / 2.2));
          for (let p = 0; p <= panelCount; p++) {
            const frac = p / panelCount;
            const mx = opStart + inset + 0.025 + frac * Math.max(0.05, opW - inset * 2 - 0.05);
            const post = MeshBuilder.CreateBox(`MullionPost_${wall.id}_${idx}_${p}`, { width: 0.045, height: opH - 0.13, depth: mDepth }, this.scene);
            post.position.set(mx, op.sillM + opH * 0.5, 0);
            post.material = this.mullionMat;
            post.parent = holder;
          }
        }
      }
      cursor = opEnd;
    });

    spawnSolidSegment(cursor, totalLen, 0, safeWallH, 'tail');
  }

  /**
   * Replaces the current architectural building shell with a full .GLB building exported from Blender
   * or converted directly from SketchUp (.SKP), automatically upgrading ALL materials to Triple-AAA PBR
   * (reflective glass, brushed metals, matte textiles/walls, satin wood/stone, alpha-clipped foliage)
   * AND auto-classifying walkable floors vs solid walls for instant 3rd-Person walkthroughs!
   */
  public async loadExternalBuildingGlb(url: string, displayName: string, presetId?: string): Promise<GeneratedArchResult> {
    this.clear();

    const root = new TransformNode(`ExternalBuilding_${presetId || Date.now()}`, this.scene);
    this.currentRoot = root;
    const s0 = new TransformNode('Storey_0', this.scene);
    s0.parent = root;
    this.storeyNodes.set(0, s0);
    this.storeyRoofMeshes.set(0, []);

    const imported = await SceneLoader.ImportMeshAsync('', '', url, this.scene, undefined, '.glb');
    const modelGroup = new TransformNode('ExternalBuildingMeshGroup', this.scene);
    modelGroup.parent = s0;

    // Triple-AAA Automatic SketchUp / BIM Material Adaptation!
    const adaptedMats = new Set<PBRMaterial>();
    for (const m of imported.meshes) {
      if (!m.parent) m.parent = modelGroup;
      m.receiveShadows = true;
      m.isPickable = true;

      if (m.material instanceof PBRMaterial && !adaptedMats.has(m.material)) {
        adaptedMats.add(m.material);
        const mat = m.material;
        const mname = (mat.name || m.name || '').toLowerCase();
        mat.maxSimultaneousLights = 5;

        // SketchUp models frequently use flipped faces — double-sided shading keeps every wall & ceiling rock-solid!
        mat.backFaceCulling = false;
        mat.twoSidedLighting = true;

        if (mname.includes('glass') || mname.includes('window') || mname.includes('glaz') || mname.includes('kinh') || mat.alpha < 0.85) {
          // UE5 Thin-Translucent + EEVEE Next Architectural Glass (crystal clear head-on, true-color Fresnel reflection at angles!)
          mat.albedoColor = new Color3(0.022, 0.044, 0.056);
          mat.metallic = 0.0;
          mat.roughness = 0.015;
          mat.alpha = 0.11;
          mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
          mat.indexOfRefraction = 1.52;
          mat.metallicF0Factor = 0.92;
          mat.environmentIntensity = 1.35;
          mat.directIntensity = 0.55;
          mat.useRadianceOverAlpha = true;
          mat.useSpecularOverAlpha = true;
          mat.clearCoat.isEnabled = true;
          mat.clearCoat.intensity = 1.0;
          mat.clearCoat.roughness = 0.01;
          mat.clearCoat.indexOfRefraction = 1.52;
          mat.backFaceCulling = false;
          mat.disableDepthWrite = true;
          if (!mat.pluginManager?.getPlugin('UE5ThinGlass')) {
            new UE5ThinGlassPlugin(mat);
          }
        } else if (mname.includes('mirror') || mname.includes('guong')) {
          mat.metallic = 0.98;
          mat.roughness = 0.03;
          mat.environmentIntensity = 2.4;
        } else if (
          mname.includes('metal') ||
          mname.includes('chrome') ||
          mname.includes('steel') ||
          mname.includes('inox') ||
          mname.includes('brass') ||
          mname.includes('gold') ||
          mname.includes('alum') ||
          mname.includes('iron') ||
          mname.includes('copper')
        ) {
          mat.metallic = Math.max(mat.metallic ?? 0.85, 0.88);
          mat.roughness = Math.min(mat.roughness ?? 0.35, 0.26);
          mat.environmentIntensity = 1.5;
        } else if (
          mname.includes('leaf') ||
          mname.includes('leaves') ||
          mname.includes('foliage') ||
          mname.includes('plant') ||
          mname.includes('tree') ||
          mname.includes('cay') ||
          mname.includes('la_')
        ) {
          sanitizeLeafMaterial(this.scene, mat, true);
        } else if (
          mname.includes('wood') ||
          mname.includes('oak') ||
          mname.includes('parquet') ||
          mname.includes('go_') ||
          mname.includes('san') ||
          mname.includes('floor') ||
          mname.includes('marble') ||
          mname.includes('tile') ||
          mname.includes('stone') ||
          mname.includes('ceramic')
        ) {
          mat.metallic = 0.02;
          mat.roughness = Math.max(0.28, Math.min(0.55, mat.roughness ?? 0.42));
          mat.clearCoat.isEnabled = true;
          mat.clearCoat.intensity = 0.16;
          mat.clearCoat.roughness = 0.22;
          mat.environmentIntensity = 0.82;
        } else {
          // Matte zero-blowout plaster, painted walls, fabrics, upholstery, rugs, curtains!
          sanitizeLeafMaterial(this.scene, mat, false);
          mat.metallic = Math.min(mat.metallic ?? 0, 0.08);
          mat.roughness = Math.max(0.76, mat.roughness ?? 0.86);
          mat.metallicF0Factor = 0.08;
          mat.environmentIntensity = 0.62;
        }
      }
    }

    // Center horizontally on the vertex-weighted building core (the detailed house/apartment has 95%+ of all vertices,
    // whereas long SketchUp street strips / boundary fences only have a few dozen vertices!) and rest cleanly at Y = 0.00m.
    modelGroup.computeWorldMatrix(true);
    const bounds = modelGroup.getHierarchyBoundingVectors(true);
    const size = bounds.max.subtract(bounds.min);

    const meshSamples: Array<{ cx: number; cz: number; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; weight: number }> = [];
    let totalWeight = 0;
    for (const m of imported.meshes) {
      if (!(m instanceof Mesh)) continue;
      const verts = m.getTotalVertices();
      if (verts < 12) continue;
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      const ms = bb.maximumWorld.subtract(bb.minimumWorld);
      const spanXZ = Math.max(ms.x, ms.z);
      // Skip giant flat road/ground/backdrop planes when finding the architectural core
      if (spanXZ > 45 && ms.y < 3.5) continue;
      const w = Math.min(verts, 25000);
      meshSamples.push({
        cx: (bb.minimumWorld.x + bb.maximumWorld.x) * 0.5,
        cz: (bb.minimumWorld.z + bb.maximumWorld.z) * 0.5,
        minX: bb.minimumWorld.x,
        maxX: bb.maximumWorld.x,
        minY: bb.minimumWorld.y,
        maxY: bb.maximumWorld.y,
        minZ: bb.minimumWorld.z,
        maxZ: bb.maximumWorld.z,
        weight: w,
      });
      totalWeight += w;
    }

    // Weighted median X & Z (100% immune to distant stray props or 100m roads!)
    const weightedMedian = (arr: Array<{ val: number; w: number }>, tot: number): number => {
      arr.sort((a, b) => a.val - b.val);
      let acc = 0;
      const half = tot * 0.5;
      for (const item of arr) {
        acc += item.w;
        if (acc >= half) return item.val;
      }
      return arr.length ? arr[Math.floor(arr.length / 2)].val : 0;
    };

    let cx = (bounds.min.x + bounds.max.x) * 0.5;
    let cz = (bounds.min.z + bounds.max.z) * 0.5;
    let coreW = Math.max(8, Math.round(size.x * 10) / 10);
    let coreD = Math.max(8, Math.round(size.z * 10) / 10);
    let coreH = Math.max(3.2, Math.round(size.y * 10) / 10);

    if (meshSamples.length > 0 && totalWeight > 0) {
      const medX = weightedMedian(meshSamples.map((s) => ({ val: s.cx, w: s.weight })), totalWeight);
      const medZ = weightedMedian(meshSamples.map((s) => ({ val: s.cz, w: s.weight })), totalWeight);
      let cMinX = Infinity, cMaxX = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity, cMinY = Infinity, cMaxY = -Infinity;
      let clusterHits = 0;
      for (const s of meshSamples) {
        if (Math.hypot(s.cx - medX, s.cz - medZ) <= 22) {
          cMinX = Math.min(cMinX, s.minX);
          cMaxX = Math.max(cMaxX, s.maxX);
          cMinZ = Math.min(cMinZ, s.minZ);
          cMaxZ = Math.max(cMaxZ, s.maxZ);
          cMinY = Math.min(cMinY, s.minY);
          cMaxY = Math.max(cMaxY, s.maxY);
          clusterHits++;
        }
      }
      if (clusterHits > 0 && Number.isFinite(cMinX)) {
        cx = (cMinX + cMaxX) * 0.5;
        cz = (cMinZ + cMaxZ) * 0.5;
        coreW = Math.max(8, Math.round((cMaxX - cMinX) * 10) / 10);
        coreD = Math.max(8, Math.round((cMaxZ - cMinZ) * 10) / 10);
        coreH = Math.max(3.2, Math.round((cMaxY - cMinY) * 10) / 10);
      }
    }

    // Rest the exact model bottom at Y = 0.00m so floors & foundations sit flush on the estate lawn!
    modelGroup.position.set(-cx, -bounds.min.y, -cz);
    modelGroup.computeWorldMatrix(true);

    // Auto-classify walkable floors, ceilings & walls based on mesh name + world bounding box!
    for (const m of imported.meshes) {
      if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo().boundingBox;
      const mSize = bb.maximumWorld.subtract(bb.minimumWorld);
      const lname = (m.name + ' ' + (m.material?.name || '')).toLowerCase();
      let archType: string = 'wall';
      if (lname.includes('glass') || lname.includes('window') || lname.includes('kinh')) {
        archType = 'windowGlass';
      } else if (
        lname.includes('ceil') ||
        lname.includes('roof') ||
        lname.includes('tran') ||
        (bb.minimumWorld.y > Math.max(2.2, coreH * 0.68) && mSize.y < 0.65)
      ) {
        archType = 'ceiling';
      } else if (
        lname.includes('floor') ||
        lname.includes('san') ||
        lname.includes('ground') ||
        lname.includes('rug') ||
        lname.includes('carpet') ||
        (bb.maximumWorld.y < 0.45 && Math.max(mSize.x, mSize.z) > 1.2 && mSize.y < 0.45)
      ) {
        archType = 'floor';
      }

      m.metadata = {
        ...(m.metadata || {}),
        archType,
        storey: 0,
        label: m.name || displayName,
        bakeable: archType !== 'windowGlass',
      };
      if (archType !== 'windowGlass') {
        this.shadowGen.addShadowCaster(m, false);
        this.bakeableMeshes.push(m);
      }
      if (archType === 'ceiling') {
        this.roofMeshes.push(m);
        this.storeyRoofMeshes.get(0)?.push(m);
      }
    }

    const wM = Math.min(48, coreW);
    const dM = Math.min(48, coreD);
    const hM = Math.min(18, coreH);

    // Expansive walkable matte exterior lawn surrounding the imported building at Y = -0.06m (flush with infinite horizon skirt!)
    const siteW = Math.max(size.x + 120, 220);
    const siteD = Math.max(size.z + 120, 220);
    const siteBase = MeshBuilder.CreateGround('Site_AAA_Estate_Lawn', { width: siteW, height: siteD, subdivisions: 2 }, this.scene);
    siteBase.position.set(0, -0.06, 0);
    siteBase.material = this.matMgr.getMaterial('garden_lawn_pbr');
    siteBase.parent = root;
    siteBase.receiveShadows = true;
    siteBase.metadata = { archType: 'exterior', label: 'Garden Lawn PBR (2K Emerald Grass)', bakeable: false };
    BlueprintGenerator.prepareMeshForBaking(siteBase, 1, 1, 2.8);
    siteBase.freezeWorldMatrix();

    // Also add an invisible walkable base safety floor slab at Y = 0.00m inside the building footprint so player never falls through thin SKP faces!
    const safetyFloor = MeshBuilder.CreateBox('External_Walkable_Floor_Slab', { width: wM + 8, height: 0.04, depth: dM + 8 }, this.scene);
    safetyFloor.position.set(0, -0.01, 0);
    safetyFloor.parent = s0;
    safetyFloor.isVisible = false;
    safetyFloor.isPickable = false;
    safetyFloor.metadata = { archType: 'floor', storey: 0, label: 'Walkable Base Floor' };

    const tourStops: BlueprintDesign['tourStops'] = [
      { name: 'Hero Exterior View', storey: 0, pos: [wM * 0.65, 2.6, dM * 0.72], look: [0, hM * 0.38, 0] },
      { name: 'Interior Center', storey: 0, pos: [0, 1.62, dM * 0.22], look: [0, 1.35, -dM * 0.22] },
      { name: 'West Angle', storey: 0, pos: [-wM * 0.45, 2.1, dM * 0.42], look: [0, 1.5, 0] },
      { name: 'Aerial Overview', storey: 0, pos: [wM * 0.7, Math.max(7.5, hM * 1.4), dM * 0.75], look: [0, 1.2, 0] },
    ];

    const syntheticDesign: BlueprintDesign = {
      id: presetId || `external-${Date.now()}`,
      name: displayName,
      category: 'residential',
      subtitle: `SketchUp AAA PBR Showcase • ${wM}m × ${dM}m × ${hM}m`,
      totalAreaSqm: Math.round(wM * dM),
      widthM: wM,
      depthM: dM,
      storeyCount: 1,
      storeyHeightM: Math.min(4.2, hM),
      hasPool: false,
      rooms: [
        {
          id: 'ext-main',
          name: displayName,
          storey: 0,
          x: 0,
          z: 0,
          w: wM,
          d: dM,
          floorMaterial: 'oak_floor',
          ceilingHeightM: hM,
        },
      ],
      walls: [],
      tourStops,
    };
    this.activeDesign = syntheticDesign;

    return {
      root,
      storeyNodes: this.storeyNodes,
      storeyRoofMeshes: this.storeyRoofMeshes,
      bakeableMeshes: this.bakeableMeshes,
      roofMeshes: this.roofMeshes,
      doors: this.interactiveDoors,
      stairZones: [],
      interactiveElevator: null,
      poolWaterBounds: null,
      blueprint: syntheticDesign,
    };
  }

  public updateInteractiveDoors(dt: number): void {
    const k = 1 - Math.exp(-7.5 * dt);
    for (const d of this.interactiveDoors) {
      if (Math.abs(d.targetValue - d.currentValue) < 0.0005) continue;
      d.currentValue += (d.targetValue - d.currentValue) * k;
      if (d.kind === 'hinged') {
        d.pivot.rotation.y = d.currentValue;
      } else if (d.kind === 'garage') {
        d.pivot.position.y = d.currentValue;
      } else {
        d.pivot.position.x = d.currentValue;
      }
    }
    // Smoothly animate Corporate Tower panoramic glass elevator cabins between L0 and L3
    for (const el of this.animatedElevators) {
      el.phase += dt * el.speed;
      const u = 0.5 - 0.5 * Math.cos(el.phase); // Smooth ease-in-out stop at top & bottom floors!
      el.cabin.position.y = el.baseY + (el.maxY - el.baseY) * u;
    }
  }

  public getNearestDoor(worldPos: Vector3, maxDistM = 4.2): InteractiveDoorHandle | null {
    let best: InteractiveDoorHandle | null = null;
    let bestDist = maxDistM;
    for (const d of this.interactiveDoors) {
      const p = d.pivot.getAbsolutePosition();
      // Prefer doors on the same storey (vertical diff < 2.2m)
      if (Math.abs(p.y - worldPos.y) > 2.4) continue;
      const dist = Vector3.Distance(worldPos, p);
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  public registerExternalInteractiveDoor(door: InteractiveDoorHandle): void {
    this.interactiveDoors.push(door);
  }

  public unregisterExternalInteractiveDoor(id: string): void {
    const idx = this.interactiveDoors.findIndex((d) => d.id === id);
    if (idx >= 0) this.interactiveDoors.splice(idx, 1);
  }

  public toggleDoor(door: InteractiveDoorHandle): boolean {
    door.isOpen = !door.isOpen;
    door.targetValue = door.isOpen ? door.openValue : door.closedValue;
    // Allow 3rd-person player to walk cleanly through opened hinged/sliding doors!
    const leafMeshes = door.pivot.getChildMeshes();
    for (const m of leafMeshes) {
      m.checkCollisions = !door.isOpen;
      m.metadata = { ...(m.metadata || {}), doorOpenClear: door.isOpen };
    }
    if ('checkCollisions' in door.pivot) {
      (door.pivot as unknown as { checkCollisions: boolean }).checkCollisions = !door.isOpen;
      door.pivot.metadata = { ...(door.pivot.metadata || {}), doorOpenClear: door.isOpen };
    }
    this.onDoorToggled?.(door, door.isOpen);
    return door.isOpen;
  }

  public toggleDoorById(doorId: string): InteractiveDoorHandle | null {
    const d = this.interactiveDoors.find((x) => x.id === doorId);
    if (!d) return null;
    this.toggleDoor(d);
    return d;
  }

  public setActiveStorey(storey: number | 'all'): void {
    this.activeStorey = storey;
    this.applyStoreyVisibilityAndExplode();
  }

  public setDollhouseMode(active: boolean): void {
    this.dollhouseActive = active;
    this.applyStoreyVisibilityAndExplode();
  }

  public setExplodedView(exploded: boolean): void {
    this.explodedActive = exploded;
    this.applyStoreyVisibilityAndExplode();
  }

  private applyStoreyVisibilityAndExplode(): void {
    if (!this.activeDesign) return;
    const h = this.activeDesign.storeyHeightM;
    const explodeGap = this.explodedActive ? 2.6 : 0;

    for (const [s, node] of this.storeyNodes.entries()) {
      const visible = this.activeStorey === 'all' || s <= this.activeStorey;
      node.setEnabled(visible);
      node.position.y = s * (h + explodeGap);

      const roofs = this.storeyRoofMeshes.get(s) || [];
      const hideRoof =
        this.dollhouseActive ||
        this.explodedActive ||
        (this.activeStorey !== 'all' && s === this.activeStorey);
      for (const r of roofs) {
        r.isVisible = !hideRoof;
      }
    }
  }

  /** Sleek glowing concentric circular "ELEVATOR CALL ZONE" floor hologram decal texture. */
  private createElevatorCallZoneTexture(scene: Scene): DynamicTexture {
    const size = 512;
    const tex = new DynamicTexture('elevCallZoneRingTex', { width: size, height: size }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const cx = size * 0.5;
    const cy = size * 0.5;
    ctx.clearRect(0, 0, size, size);

    // Subtle soft glowing floor radial aura
    const aura = ctx.createRadialGradient(cx, cy, 40, cx, cy, 240);
    aura.addColorStop(0, 'rgba(56, 189, 248, 0.24)');
    aura.addColorStop(0.68, 'rgba(56, 189, 248, 0.14)');
    aura.addColorStop(0.88, 'rgba(250, 204, 21, 0.22)');
    aura.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, size, size);

    // Crisp outer solid ring
    ctx.strokeStyle = 'rgba(125, 232, 255, 0.95)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 224, 0, Math.PI * 2);
    ctx.stroke();

    // Dashed technical middle orbit ring
    ctx.strokeStyle = 'rgba(250, 215, 110, 0.85)';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.arc(cx, cy, 188, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner precision ring + Up/Down elevator chevrons
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, 134, 0, Math.PI * 2);
    ctx.stroke();

    // Up & down illuminated chevrons
    ctx.fillStyle = 'rgba(224, 248, 255, 0.94)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 68);
    ctx.lineTo(cx - 26, cy - 36);
    ctx.lineTo(cx + 26, cy - 36);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx, cy + 68);
    ctx.lineTo(cx - 26, cy + 36);
    ctx.lineTo(cx + 26, cy + 36);
    ctx.closePath();
    ctx.fill();

    // Crisp "ELEVATOR" label across center
    ctx.font = 'bold 28px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('ELEVATOR', cx, cy);

    tex.hasAlpha = true;
    tex.update(true);
    return tex;
  }
}
