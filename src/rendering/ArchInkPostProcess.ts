import {
  Scene,
  Camera,
  FreeCamera,
  ArcRotateCamera,
  PostProcess,
  Effect,
  ShaderStore,
  ShaderLanguage,
  AbstractMesh,
  Vector3,
} from '@babylonjs/core';

export type ArchInkMode = 'off' | 'world_and_player' | 'world_only';

export interface ArchInkSettings {
  mode: ArchInkMode;
  lineThickness: number;   // 0.5 .. 2.5
  lineThreshold: number;   // 0.04 .. 0.35
  paperWarmth: number;     // 0.0 .. 1.0
  shadowDepth: number;     // 0.3 .. 1.0
}

const GLSL_TIANG_JALAR = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uScreenSize;
uniform float uLineThickness;
uniform float uLineThreshold;
uniform float uPaperWarmth;
uniform float uShadowDepth;

float getLuma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main(void) {
  vec2 texel = (1.0 / max(uScreenSize, vec2(1.0))) * uLineThickness;

  vec3 cC  = texture2D(textureSampler, vUV).rgb;
  vec3 cTL = texture2D(textureSampler, vUV + vec2(-texel.x, -texel.y)).rgb;
  vec3 cT  = texture2D(textureSampler, vUV + vec2( 0.0,     -texel.y)).rgb;
  vec3 cTR = texture2D(textureSampler, vUV + vec2( texel.x, -texel.y)).rgb;
  vec3 cL  = texture2D(textureSampler, vUV + vec2(-texel.x,  0.0)).rgb;
  vec3 cR  = texture2D(textureSampler, vUV + vec2( texel.x,  0.0)).rgb;
  vec3 cBL = texture2D(textureSampler, vUV + vec2(-texel.x,  texel.y)).rgb;
  vec3 cB  = texture2D(textureSampler, vUV + vec2( 0.0,      texel.y)).rgb;
  vec3 cBR = texture2D(textureSampler, vUV + vec2( texel.x,  texel.y)).rgb;

  // Dual luminance + chromaticity Sobel edge detector for razor-sharp architectural technical pen lines
  vec3 gx = -cTL - 2.0 * cL - cBL + cTR + 2.0 * cR + cBR;
  vec3 gy = -cTL - 2.0 * cT - cTR + cBL + 2.0 * cB + cBR;
  float edgeColor = length(gx) + length(gy);
  float edgeLuma = abs(getLuma(gx)) + abs(getLuma(gy));
  float edge = max(edgeColor * 0.42, edgeLuma * 0.95);
  float inkLine = smoothstep(uLineThreshold, uLineThreshold + 0.075, edge);

  // Tiang Jalar Architectural Palette:
  // Warm cream drafting paper highlights + soft periwinkle midtones + slate-indigo shadows + cobalt ink linework
  vec3 paperCream = mix(vec3(0.95, 0.96, 0.98), vec3(0.97, 0.955, 0.905), uPaperWarmth);
  vec3 periwinkleMid = vec3(0.70, 0.735, 0.845);
  vec3 slateShadow = mix(vec3(0.56, 0.60, 0.74), vec3(0.41, 0.46, 0.64), uShadowDepth);
  vec3 indigoInk = vec3(0.20, 0.25, 0.47);

  float lum = getLuma(cC);
  // Crisp 3-tier architectural illustration cel-shading with soft anti-aliased transitions
  float tShadow = smoothstep(0.28, 0.34, lum);
  float tHighlight = smoothstep(0.60, 0.67, lum);
  vec3 wash = mix(slateShadow, periwinkleMid, tShadow);
  wash = mix(wash, paperCream, tHighlight);

  // Subtle architectural cross-hatch in deep shadows + fine drafting paper tooth
  vec2 px = vUV * uScreenSize;
  float hatch = sin((px.x + px.y) * 1.15) * 0.5 + 0.5;
  float inDeepShadow = (1.0 - tShadow) * smoothstep(0.18, 0.04, lum);
  wash = mix(wash, slateShadow * 0.86, inDeepShadow * (1.0 - smoothstep(0.35, 0.65, hatch)) * 0.28);

  float grain = fract(sin(dot(floor(px), vec2(12.9898, 78.233))) * 43758.5453);
  wash += (grain - 0.5) * 0.018;

  vec3 finalRgb = mix(wash, indigoInk, inkLine * 0.92);
  gl_FragColor = vec4(finalRgb, 1.0);
}
`;

const WGSL_TIANG_JALAR = /* wgsl */ `
varying vUV: vec2<f32>;
var textureSampler: texture_2d<f32>;
var textureSamplerSampler: sampler;

uniform uScreenSize: vec2<f32>;
uniform uLineThickness: f32;
uniform uLineThreshold: f32;
uniform uPaperWarmth: f32;
uniform uShadowDepth: f32;

fn getLuma(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.299, 0.587, 0.114));
}

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let texel = (vec2<f32>(1.0) / max(uniforms.uScreenSize, vec2<f32>(1.0))) * uniforms.uLineThickness;

  let cC  = textureSample(textureSampler, textureSamplerSampler, input.vUV).rgb;
  let cTL = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>(-texel.x, -texel.y)).rgb;
  let cT  = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>( 0.0,     -texel.y)).rgb;
  let cTR = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>( texel.x, -texel.y)).rgb;
  let cL  = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>(-texel.x,  0.0)).rgb;
  let cR  = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>( texel.x,  0.0)).rgb;
  let cBL = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>(-texel.x,  texel.y)).rgb;
  let cB  = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>( 0.0,      texel.y)).rgb;
  let cBR = textureSample(textureSampler, textureSamplerSampler, input.vUV + vec2<f32>( texel.x,  texel.y)).rgb;

  let gx = -cTL - 2.0 * cL - cBL + cTR + 2.0 * cR + cBR;
  let gy = -cTL - 2.0 * cT - cTR + cBL + 2.0 * cB + cBR;
  let edgeColor = length(gx) + length(gy);
  let edgeLuma = abs(getLuma(gx)) + abs(getLuma(gy));
  let edge = max(edgeColor * 0.42, edgeLuma * 0.95);
  let inkLine = smoothstep(uniforms.uLineThreshold, uniforms.uLineThreshold + 0.075, edge);

  let paperCream = mix(vec3<f32>(0.95, 0.96, 0.98), vec3<f32>(0.97, 0.955, 0.905), uniforms.uPaperWarmth);
  let periwinkleMid = vec3<f32>(0.70, 0.735, 0.845);
  let slateShadow = mix(vec3<f32>(0.56, 0.60, 0.74), vec3<f32>(0.41, 0.46, 0.64), uniforms.uShadowDepth);
  let indigoInk = vec3<f32>(0.20, 0.25, 0.47);

  let lum = getLuma(cC);
  let tShadow = smoothstep(0.28, 0.34, lum);
  let tHighlight = smoothstep(0.60, 0.67, lum);
  var wash = mix(slateShadow, periwinkleMid, tShadow);
  wash = mix(wash, paperCream, tHighlight);

  let px = input.vUV * uniforms.uScreenSize;
  let hatch = sin((px.x + px.y) * 1.15) * 0.5 + 0.5;
  let inDeepShadow = (1.0 - tShadow) * smoothstep(0.18, 0.04, lum);
  wash = mix(wash, slateShadow * 0.86, inDeepShadow * (1.0 - smoothstep(0.35, 0.65, hatch)) * 0.28);

  let grain = fract(sin(dot(floor(px), vec2<f32>(12.9898, 78.233))) * 43758.5453);
  wash = wash + vec3<f32>((grain - 0.5) * 0.018);

  let finalRgb = mix(wash, indigoInk, inkLine * 0.92);
  fragmentOutputs.color = vec4<f32>(finalRgb, 1.0);
}
`;

const WORLD_LAYER_MASK = 0x0fffffff;
const PLAYER_OVERLAY_LAYER_MASK = 0x20000000;

/**
 * Tiang Jalar Architectural Indigo Ink & Cream Paper Post-Processing System (Native WebGPU WGSL + WebGL2 GLSL):
 * - Emulates crisp cobalt-indigo technical pen linework + 3-tone periwinkle/cream drafting paper shading
 * - Supports BOTH:
 *     1) `world_and_player`: Full-scene architectural illustration look
 *     2) `world_only`: World rendered in Tiang Jalar Indigo Ink while 3rd-Person Player stays in standard PBR color!
 */
export class ArchInkPostProcessSystem {
  private scene: Scene;
  private cameras: Camera[];
  private getPlayerMeshes: () => AbstractMesh[];
  private postProcesses = new Map<Camera, PostProcess>();
  private playerOverlayCam: FreeCamera | null = null;
  private taggedPlayerMeshes = new Set<AbstractMesh>();

  public settings: ArchInkSettings = {
    mode: 'off',
    lineThickness: 1.15,
    lineThreshold: 0.12,
    paperWarmth: 0.85,
    shadowDepth: 0.72,
  };

  constructor(scene: Scene, cameras: Camera[], getPlayerMeshes: () => AbstractMesh[]) {
    this.scene = scene;
    this.cameras = cameras;
    this.getPlayerMeshes = getPlayerMeshes;

    if (!Effect.ShadersStore['tiangJalarInkFragmentShader']) {
      Effect.ShadersStore['tiangJalarInkFragmentShader'] = GLSL_TIANG_JALAR;
    }
    if (!ShaderStore.ShadersStoreWGSL['tiangJalarInkFragmentShader']) {
      ShaderStore.ShadersStoreWGSL['tiangJalarInkFragmentShader'] = WGSL_TIANG_JALAR;
    }

    this.scene.onBeforeRenderObservable.add(() => this.syncPerFrame());
  }

  public setSettings(patch: Partial<ArchInkSettings>): void {
    Object.assign(this.settings, patch);
    this.applyMode();
  }

  public applyMode(): void {
    const mode = this.settings.mode;
    const engine = this.scene.getEngine();
    const isWebGpu = (engine as unknown as { isWebGPU?: boolean }).isWebGPU === true;

    // 1. Attach or detach Tiang Jalar Ink PostProcess on every main camera
    if (mode === 'off') {
      for (const [cam, pp] of this.postProcesses.entries()) {
        try {
          cam.detachPostProcess(pp);
          pp.dispose(cam);
        } catch {}
      }
      this.postProcesses.clear();
    } else {
      for (const cam of this.cameras) {
        if (!this.postProcesses.has(cam)) {
          const pp = new PostProcess(
            `TiangJalarInk_${cam.name}`,
            'tiangJalarInk',
            ['uScreenSize', 'uLineThickness', 'uLineThreshold', 'uPaperWarmth', 'uShadowDepth'],
            null,
            1.0,
            cam,
            undefined,
            engine,
            false,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            isWebGpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL
          );
          pp.onApply = (effect) => {
            effect.setFloat2('uScreenSize', pp.width || engine.getRenderWidth(), pp.height || engine.getRenderHeight());
            effect.setFloat('uLineThickness', this.settings.lineThickness);
            effect.setFloat('uLineThreshold', this.settings.lineThreshold);
            effect.setFloat('uPaperWarmth', this.settings.paperWarmth);
            effect.setFloat('uShadowDepth', this.settings.shadowDepth);
          };
          this.postProcesses.set(cam, pp);
        }
      }
    }

    // 2. Manage Standard-Shaded Player Overlay Camera for `world_only` mode
    if (mode === 'world_only') {
      if (!this.playerOverlayCam) {
        this.playerOverlayCam = new FreeCamera('ArchInk_StandardPlayerCam', new Vector3(0, 2, -5), this.scene);
        this.playerOverlayCam.layerMask = PLAYER_OVERLAY_LAYER_MASK;
        this.playerOverlayCam.minZ = 0.1;
        this.playerOverlayCam.maxZ = 500;
      }
      for (const cam of this.cameras) {
        cam.layerMask = WORLD_LAYER_MASK;
      }
      this.syncPlayerLayerMasks(true);
    } else {
      this.syncPlayerLayerMasks(false);
      for (const cam of this.cameras) {
        cam.layerMask = 0x0fffffff;
      }
      if (this.scene.activeCameras && this.playerOverlayCam) {
        this.scene.activeCameras = this.scene.activeCameras.filter((c) => c !== this.playerOverlayCam);
        if (this.scene.activeCameras.length <= 1) {
          this.scene.activeCameras = [];
        }
      }
    }
  }

  private syncPlayerLayerMasks(isolatePlayer: boolean): void {
    // Restore any previously tagged meshes first
    for (const m of this.taggedPlayerMeshes) {
      if (!m.isDisposed()) m.layerMask = WORLD_LAYER_MASK;
    }
    this.taggedPlayerMeshes.clear();

    if (!isolatePlayer) return;
    const playerMeshes = this.getPlayerMeshes();
    for (const m of playerMeshes) {
      if (!m || m.isDisposed()) continue;
      m.layerMask = PLAYER_OVERLAY_LAYER_MASK;
      this.taggedPlayerMeshes.add(m);
    }
  }

  private syncPerFrame(): void {
    if (this.settings.mode !== 'world_only' || !this.playerOverlayCam) return;
    const baseCam = this.scene.activeCamera && this.scene.activeCamera !== this.playerOverlayCam
      ? this.scene.activeCamera
      : this.cameras[0];
    if (!baseCam) return;

    // Keep player meshes tagged in case player character was swapped live
    const playerMeshes = this.getPlayerMeshes();
    for (const m of playerMeshes) {
      if (m && !m.isDisposed() && m.layerMask !== PLAYER_OVERLAY_LAYER_MASK) {
        m.layerMask = PLAYER_OVERLAY_LAYER_MASK;
        this.taggedPlayerMeshes.add(m);
      }
    }

    // Lock overlay camera to exact main camera transform & lens
    this.playerOverlayCam.position.copyFrom(baseCam.globalPosition);
    if (baseCam instanceof ArcRotateCamera) {
      this.playerOverlayCam.setTarget(baseCam.target);
    } else if ('getTarget' in baseCam && typeof (baseCam as FreeCamera).getTarget === 'function') {
      this.playerOverlayCam.setTarget((baseCam as FreeCamera).getTarget());
    }
    this.playerOverlayCam.fov = baseCam.fov;
    this.playerOverlayCam.minZ = baseCam.minZ;
    this.playerOverlayCam.maxZ = Math.min(baseCam.maxZ, 2500);

    // Ensure Babylon renders mainCam (with Ink PP) first, then standard-shaded playerOverlayCam on top!
    if (
      !this.scene.activeCameras ||
      this.scene.activeCameras.length !== 2 ||
      this.scene.activeCameras[0] !== baseCam ||
      this.scene.activeCameras[1] !== this.playerOverlayCam
    ) {
      this.scene.activeCameras = [baseCam, this.playerOverlayCam];
    }
  }
}
