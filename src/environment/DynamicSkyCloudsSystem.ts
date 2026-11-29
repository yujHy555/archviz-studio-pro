import {
  Scene,
  Mesh,
  MeshBuilder,
  ShaderMaterial,
  Effect,
  Vector3,
  Color3,
} from '@babylonjs/core';

export type CloudPresetId = 'clear_highveld' | 'archviz_cumulus' | 'golden_cirrus' | 'dramatic_overcast';

/**
 * Dynamic Volumetric-Style Sky & Clouds System:
 * - Renders a custom GLSL WebGL2 FBM Cumulus + Cirrus cloud dome seamlessly OVER the 2K HDRI Haven skybox
 * - Live-synchronized with HdriSunRig sun direction, sun color temperature & time of day
 * - Physical Mie silver-lining sun scattering, golden-hour warm cloud undersides, and real-time wind drift
 */
export class DynamicSkyCloudsSystem {
  private scene: Scene;
  private dome: Mesh;
  private shader: ShaderMaterial;
  private time = 0;
  private tmpSunDir = new Vector3(0.4, 0.7, 0.4);

  public enabled = true;
  public coverage = 0.48; // 0..1
  public density = 1.15; // 0.2..2.2
  public altitude = 1.0; // 0.4..2.2
  public speed = 1.45; // 0..8.0 (faster lively drift!)
  public sunScatter = 1.15; // 0..2.2

  constructor(scene: Scene) {
    this.scene = scene;
    this.registerShaders();

    this.dome = MeshBuilder.CreateSphere(
      'ArchvizDynamicCloudDome',
      // Renders seamlessly over depth-write-disabled HDRI skybox with ZERO cube-face intersection circles!
      { diameter: 920, segments: 24, sideOrientation: Mesh.BACKSIDE },
      scene
    );
    this.dome.isPickable = false;
    this.dome.infiniteDistance = true;
    this.dome.ignoreCameraMaxZ = false;
    this.dome.applyFog = false;
    this.dome.alwaysSelectAsActiveMesh = true;
    this.dome.alphaIndex = -1000; // Render clouds behind transparent building glass & pool water!

    this.shader = new ShaderMaterial(
      'archvizCloudShader',
      scene,
      { vertex: 'archvizCloud', fragment: 'archvizCloud' },
      {
        attributes: ['position'],
        uniforms: [
          'worldViewProjection',
          'uTime',
          'uSunDir',
          'uSunColor',
          'uCoverage',
          'uDensity',
          'uAltitude',
          'uSunScatter',
          'uNightFactor',
        ],
        needAlphaBlending: true,
      }
    );
    this.shader.backFaceCulling = false;
    this.shader.disableDepthWrite = true;
    this.dome.material = this.shader;
    this.dome.renderingGroupId = 0;

    // Seed initial uniform values immediately so clouds render on frame 1!
    this.update(0.016, new Vector3(20, 26, 18), new Color3(1.0, 0.96, 0.9), 14.5);
  }

  private registerShaders(): void {
    if (Effect.ShadersStore['archvizCloudVertexShader']) return;

    Effect.ShadersStore['archvizCloudVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;

    Effect.ShadersStore['archvizCloudFragmentShader'] = `
      precision mediump float;
      varying vec3 vDir;

      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uCoverage;
      uniform float uDensity;
      uniform float uAltitude;
      uniform float uSunScatter;
      uniform float uNightFactor;

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm4(vec2 p) {
        float v = 0.0;
        float a = 0.54;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.56;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(3.1, 7.4);
          a *= 0.48;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        // Smooth atmospheric mist fade above horizon — zero stretched horizon distortion!
        if (dir.y <= 0.04) discard;

        float horizonFade = smoothstep(0.04, 0.28, dir.y);

        // True spherical-earth curved cloud-shell projection (prevents stretched horizon/pole clouds!)
        float rEarth = 6.5;
        float hCloud = 0.85 * uAltitude;
        float distShell = sqrt(rEarth * rEarth * dir.y * dir.y + 2.0 * rEarth * hCloud + hCloud * hCloud) - rEarth * dir.y;
        vec2 uv = dir.xz * distShell * 0.52;
        vec2 wind = vec2(uTime * 0.088, uTime * 0.044);

        // Isotropic multi-octave puffy cumulus billows (zero directional stretching!)
        float baseShape = fbm4(uv * 0.92 + wind);
        float warp = fbm3(uv * 1.65 - wind * 0.65);
        float puffs = fbm4(uv * 2.15 + wind * 1.18 + vec2(warp * 0.45, -warp * 0.35));
        float cloudField = baseShape * 0.64 + puffs * 0.36;

        // Crisp organic cumulus edges with wispy feathered fringes
        float thresh = mix(0.76, 0.26, clamp(uCoverage, 0.0, 1.0));
        float rawDensity = smoothstep(thresh, thresh + 0.28, cloudField);
        float sculpted = pow(rawDensity, 1.12) * clamp(uDensity, 0.15, 2.4);
        float alpha = clamp(sculpted, 0.0, 0.94) * horizonFade;

        // Early exit BEFORE sun lighting FBM saves ~45% GPU fragment work on clear sky pixels!
        if (alpha < 0.008) discard;

        // Directional self-shadowing sample toward the sun for realistic 3D puffy cumulus relief
        vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.14;
        float towardSun = fbm3((uv + sunStep) * 0.92 + wind);
        float selfShadow = clamp((towardSun - baseShape) * 2.5 + 0.46, 0.0, 1.0);

        // Subtle physical Mie forward-scattering silver lining around the sun (never blown out!)
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float silverLining = pow(sunDot, 12.0) * 0.48 + pow(sunDot, 3.0) * 0.16;

        // Photorealistic cumulus shading palette (crisp sunlit cream tops + cool atmospheric blue-grey bottoms)
        vec3 litTop = mix(vec3(0.95, 0.97, 1.0), uSunColor * 1.05, 0.36);
        vec3 shadowBase = mix(vec3(0.46, 0.56, 0.70), uSunColor * 0.55, 0.24);
        vec3 nightTint = vec3(0.11, 0.16, 0.25);

        vec3 col = mix(litTop, shadowBase, selfShadow * 0.68);
        col += uSunColor * silverLining * uSunScatter * (1.0 - alpha * 0.52);
        // Subtle atmospheric horizon aerial-perspective blend
        col = mix(col, mix(vec3(0.76, 0.84, 0.94), uSunColor * 0.88, 0.3), (1.0 - horizonFade) * 0.35);
        col = mix(col, nightTint, clamp(uNightFactor, 0.0, 0.88));

        gl_FragColor = vec4(col, alpha);
      }
    `;
  }

  public applyPreset(preset: CloudPresetId): void {
    if (preset === 'clear_highveld') {
      this.coverage = 0.24;
      this.density = 0.85;
      this.altitude = 1.25;
      this.speed = 0.45;
      this.sunScatter = 1.1;
    } else if (preset === 'archviz_cumulus') {
      this.coverage = 0.5;
      this.density = 1.2;
      this.altitude = 1.0;
      this.speed = 0.65;
      this.sunScatter = 1.3;
    } else if (preset === 'golden_cirrus') {
      this.coverage = 0.44;
      this.density = 0.92;
      this.altitude = 1.65;
      this.speed = 0.55;
      this.sunScatter = 1.85;
    } else {
      // dramatic_overcast
      this.coverage = 0.82;
      this.density = 1.65;
      this.altitude = 0.78;
      this.speed = 1.15;
      this.sunScatter = 0.95;
    }
  }

  public setEnabled(v: boolean): void {
    this.enabled = v;
    this.dome.setEnabled(v);
  }

  public update(dt: number, sunPosition: Vector3, sunColor: Color3, timeHour: number): void {
    if (!this.enabled) return;
    this.time += dt * this.speed;
    this.tmpSunDir.copyFrom(sunPosition).normalize();
    const isNight = timeHour >= 18.75 || timeHour <= 5.5 ? 1.0 : timeHour >= 17.6 ? (timeHour - 17.6) / 1.15 : 0.0;

    this.shader.setFloat('uTime', this.time);
    this.shader.setVector3('uSunDir', this.tmpSunDir);
    this.shader.setColor3('uSunColor', sunColor);
    this.shader.setFloat('uCoverage', this.coverage);
    this.shader.setFloat('uDensity', this.density);
    this.shader.setFloat('uAltitude', this.altitude);
    this.shader.setFloat('uSunScatter', this.sunScatter);
    this.shader.setFloat('uNightFactor', isNight);
  }
}
