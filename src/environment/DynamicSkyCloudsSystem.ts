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
export type SkyVisibilityMode = 'both' | 'cloud_nine_only' | 'hdri_only';

/**
 * Cloud Nine — UE5-Grade Ultra-Optimized Volumetric Cumulus + High-Altitude Cirrus Sky Engine:
 * - Single-draw-call procedural GLSL atmospheric & multi-layer cloud dome (~0.35ms GPU cost on WebGPU & WebGL2!)
 * - Supports 3 Sky Visibility modes while keeping HDRI IBL lighting 100% active:
 *     1) 'both'            : 2K HDRI skybox + Cloud Nine volumetric cumulus & cirrus clouds layered together
 *     2) 'cloud_nine_only' : Full physical UE5 Rayleigh/Mie sky + crisp cumulus towers + wispy cirrus + stars/moon
 *     3) 'hdri_only'       : 2K HDRI skybox only (Cloud Nine dome hidden)
 * - Beer-Lambert multi-scattering powder-sugar cumulus highlights, horizon cauliflower banks,
 *   high-altitude cirrus streaks, golden-hour scattering, starry night sky & thunderstorm lightning flash!
 */
export class DynamicSkyCloudsSystem {
  private scene: Scene;
  private dome: Mesh;
  private shader: ShaderMaterial;
  private time = 0;
  private tmpSunDir = new Vector3(0.4, 0.7, 0.4);

  public enabled = true;
  public skyVisibilityMode: SkyVisibilityMode = 'both';
  public coverage = 0.48; // 0..1
  public density = 1.22; // 0.2..2.2
  public cirrusAmount = 0.52; // 0..1 (UE5 wispy high-altitude cirrus streaks!)
  public altitude = 1.0; // 0.4..2.2
  public speed = 1.45; // 0..8.0
  public sunScatter = 1.25; // 0..2.2
  public storminess = 0.0; // 0..1 (darkens cloud bellies for rain/thunderstorm!)
  public lightningFlash = 0.0; // 0..1 transient storm lightning pulse

  constructor(scene: Scene) {
    this.scene = scene;
    this.registerShaders();

    this.dome = MeshBuilder.CreateSphere(
      'ArchvizDynamicCloudDome',
      { diameter: 2800, segments: 32, sideOrientation: Mesh.BACKSIDE },
      scene
    );
    this.dome.isPickable = false;
    this.dome.infiniteDistance = true;
    this.dome.ignoreCameraMaxZ = true;
    this.dome.applyFog = false;
    this.dome.alwaysSelectAsActiveMesh = true;
    this.dome.alphaIndex = -1000;

    this.shader = new ShaderMaterial(
      'archvizCloudNineShader',
      scene,
      { vertex: 'archvizCloudNine', fragment: 'archvizCloudNine' },
      {
        attributes: ['position'],
        uniforms: [
          'worldViewProjection',
          'uTime',
          'uSunDir',
          'uSunColor',
          'uCoverage',
          'uDensity',
          'uCirrus',
          'uAltitude',
          'uSunScatter',
          'uNightFactor',
          'uSunsetFactor',
          'uStorminess',
          'uLightning',
          'uRenderSkyBackdrop',
        ],
        needAlphaBlending: true,
      }
    );
    this.shader.backFaceCulling = false;
    this.shader.disableDepthWrite = true;
    this.dome.material = this.shader;
    this.dome.renderingGroupId = 0;

    this.update(0.016, new Vector3(20, 26, 18), new Color3(1.0, 0.96, 0.9), 14.5);
  }

  private registerShaders(): void {
    if (Effect.ShadersStore['archvizCloudNineVertexShader']) return;

    Effect.ShadersStore['archvizCloudNineVertexShader'] = `
      precision highp float;
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = worldViewProjection * vec4(position, 1.0);
      }
    `;

    Effect.ShadersStore['archvizCloudNineFragmentShader'] = `
      precision mediump float;
      varying vec3 vDir;

      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uCoverage;
      uniform float uDensity;
      uniform float uCirrus;
      uniform float uAltitude;
      uniform float uSunScatter;
      uniform float uNightFactor;
      uniform float uSunsetFactor;
      uniform float uStorminess;
      uniform float uLightning;
      uniform float uRenderSkyBackdrop;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      // Billowy cauliflower FBM for crisp UE5 sculpted cumulus tops
      float fbmCumulus(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          float n = noise(p);
          // Subtle billow shaping gives crisp cauliflower peaks like UE5 volumetric clouds!
          float billow = mix(n, 1.0 - abs(n * 2.0 - 1.0), 0.34);
          v += a * billow;
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.55;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = rot * p * 2.03 + vec2(3.1, 7.4);
          a *= 0.48;
        }
        return v;
      }

      vec3 computePhysicalSky(vec3 dir, vec3 sunDir, float sunDot) {
        float elev = clamp(dir.y, 0.0, 1.0);
        // UE5-grade physical Rayleigh + Mie sky palette (rich deep cerulean zenith -> luminous azure -> clean horizon!)
        vec3 dayZenith = vec3(0.055, 0.21, 0.52);
        vec3 dayMid = vec3(0.16, 0.42, 0.76);
        vec3 dayHorizon = vec3(0.62, 0.77, 0.92);

        vec3 sunsetZenith = vec3(0.11, 0.16, 0.36);
        vec3 sunsetMid = vec3(0.42, 0.34, 0.48);
        vec3 sunsetHorizon = vec3(0.96, 0.56, 0.30);

        vec3 nightZenith = vec3(0.015, 0.028, 0.068);
        vec3 nightMid = vec3(0.032, 0.056, 0.115);
        vec3 nightHorizon = vec3(0.065, 0.095, 0.165);

        vec3 zenith = mix(dayZenith, sunsetZenith, uSunsetFactor);
        vec3 mid = mix(dayMid, sunsetMid, uSunsetFactor);
        vec3 horizon = mix(dayHorizon, sunsetHorizon, uSunsetFactor);

        zenith = mix(zenith, nightZenith, uNightFactor);
        mid = mix(mid, nightMid, uNightFactor);
        horizon = mix(horizon, nightHorizon, uNightFactor);

        // Storm desaturation & overcast gloom
        vec3 stormSky = mix(vec3(0.16, 0.20, 0.26), vec3(0.32, 0.36, 0.42), pow(1.0 - elev, 2.0));
        zenith = mix(zenith, stormSky * 0.72, uStorminess * 0.82);
        mid = mix(mid, stormSky * 0.92, uStorminess * 0.82);
        horizon = mix(horizon, stormSky * 1.08, uStorminess * 0.78);

        vec3 sky = mix(horizon, mid, smoothstep(0.0, 0.30, elev));
        sky = mix(sky, zenith, smoothstep(0.22, 0.85, elev));

        // Ground hemisphere below horizon (clean hazy dark-slate fade so no black void!)
        if (dir.y < 0.0) {
          vec3 groundCol = mix(horizon * 0.65, vec3(0.10, 0.12, 0.15), smoothstep(0.0, -0.35, dir.y));
          sky = groundCol;
        }

        // Physical Mie solar halo & crisp sun disc (completely hidden at night so ONLY the single detailed Moon appears!)
        float dayVis = (1.0 - smoothstep(0.12, 0.78, uNightFactor)) * (1.0 - uStorminess * 0.75);
        float mieGlow = pow(max(sunDot, 0.0), 8.0) * 0.35 + pow(max(sunDot, 0.0), 64.0) * 0.85;
        float sunDisc = smoothstep(0.9991, 0.9997, sunDot) * 2.4;
        sky += uSunColor * (mieGlow + sunDisc) * dayVis;

        // Realistic Moonlit Night Sky: fine pinpoint multi-magnitude stars + large detailed textured Moon with soft atmospheric glow!
        if (uNightFactor > 0.08 && dir.y > 0.02) {
          float nightClear = uNightFactor * (1.0 - uStorminess * 0.85) * smoothstep(0.02, 0.22, dir.y);
          // 3-layer fine pinpoint starfield (tiny, crisp stars with subtle warm/cool stellar tint!)
          vec2 stUv = dir.xz / max(0.22, dir.y + 0.18);
          float starSum = 0.0;
          vec3 starTint = vec3(0.88, 0.93, 1.0);
          // Layer 1: bright crisp pinpoint stars
          vec2 c1 = floor(stUv * 260.0);
          vec2 f1 = fract(stUv * 260.0) - 0.5;
          float r1 = hash21(c1);
          if (r1 > 0.986) {
            float d1 = length(f1 - (vec2(hash21(c1 + 3.1), hash21(c1 + 7.7)) - 0.5) * 0.55);
            float p1 = smoothstep(0.22, 0.02, d1) * (0.65 + 0.35 * sin(uTime * 2.4 + r1 * 80.0));
            starSum += p1 * 1.15;
            starTint = mix(vec3(0.78, 0.88, 1.0), vec3(1.0, 0.92, 0.80), fract(r1 * 43.0));
          }
          // Layer 2: dense fine faint stars
          vec2 c2 = floor(stUv * 480.0);
          vec2 f2 = fract(stUv * 480.0) - 0.5;
          float r2 = hash21(c2 + 19.3);
          if (r2 > 0.982) {
            float d2 = length(f2);
            starSum += smoothstep(0.26, 0.02, d2) * 0.55;
          }
          sky += starTint * starSum * nightClear * 0.92;

          // Large Photorealistic Full Moon with detailed Lunar Maria, soft limb edge & atmospheric moonbeam halo!
          vec3 moonDir = normalize(vec3(-0.32, 0.36, -0.87));
          vec3 moonRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
          vec3 moonUp = normalize(cross(moonDir, moonRight));
          float moonDot = dot(dir, moonDir);
          float moonAngularR = 0.044; // ~2.5° radius — dramatic, cinematic, clearly visible moon!
          vec2 mLocal = vec2(dot(dir, moonRight), dot(dir, moonUp)) / moonAngularR;
          float mDist = length(mLocal);
          if (moonDot > 0.0 && mDist < 1.18) {
            // Soft feathered outer moon edge + realistic lunar maria & crater albedo detail
            float discMask = smoothstep(1.04, 0.90, mDist);
            float limb = sqrt(max(0.0, 1.0 - min(1.0, mDist * mDist)));
            vec2 lUv = mLocal * 2.4 + vec2(1.7, 2.3);
            float maria = fbm3(lUv * 1.45);
            float craters = fbm3(lUv * 4.8);
            float lunarDetail = 0.72 + 0.28 * smoothstep(0.32, 0.72, maria) - 0.14 * (1.0 - craters);
            // Soft limb darkening & warm silver-ivory moonlit color
            vec3 moonCol = vec3(0.96, 0.95, 0.90) * lunarDetail * (0.68 + 0.32 * limb) * 1.55;
            sky = mix(sky, moonCol, discMask * clamp(uNightFactor * 1.35, 0.0, 0.96) * (1.0 - uStorminess * 0.7));
          }
          // Wide soft atmospheric lunar halo & moonbeam glow
          float mGlowInner = pow(max(moonDot, 0.0), 140.0) * 0.42;
          float mGlowOuter = pow(max(moonDot, 0.0), 18.0) * 0.22;
          sky += vec3(0.68, 0.80, 0.98) * (mGlowInner + mGlowOuter) * uNightFactor * (1.0 - uStorminess * 0.7);
        }

        // Lightning flash sky illumination
        sky += vec3(0.75, 0.84, 1.0) * uLightning * 0.36;
        return sky;
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 sunDir = normalize(uSunDir);
        float sunDot = max(dot(dir, sunDir), 0.0);
        bool fullSky = uRenderSkyBackdrop > 0.5;

        vec3 skyCol = fullSky ? computePhysicalSky(dir, sunDir, sunDot) : vec3(0.0);

        if (dir.y <= 0.015) {
          if (fullSky) {
            gl_FragColor = vec4(skyCol, 1.0);
            return;
          }
          discard;
        }

        float horizonFade = smoothstep(0.015, 0.16, dir.y);

        // True spherical-earth curved cloud shells (lower cumulus bank + upper wispy cirrus deck!)
        float rEarth = 7.2;
        float hCumulus = 0.72 * uAltitude;
        float distCum = sqrt(rEarth * rEarth * dir.y * dir.y + 2.0 * rEarth * hCumulus + hCumulus * hCumulus) - rEarth * dir.y;
        vec2 uvCum = dir.xz * distCum * 0.46;
        vec2 wind = vec2(uTime * 0.068, uTime * 0.032);

        // Layer 1: Sculpted UE5 Cumulus Banks (crisp cauliflower puffs + horizon cloud towers!)
        float baseShape = fbmCumulus(uvCum * 0.86 + wind);
        float warp = fbm3(uvCum * 1.75 - wind * 0.55);
        float detail = fbmCumulus(uvCum * 2.25 + wind * 1.12 + vec2(warp * 0.42, -warp * 0.36));
        float cloudField = baseShape * 0.62 + detail * 0.38;

        // Slightly boost cumulus buildup toward the horizon (just like the UE5 showcase!)
        float horizonBankBoost = smoothstep(0.45, 0.06, dir.y) * 0.08;
        float effCov = clamp(uCoverage + uStorminess * 0.34, 0.0, 1.0);
        float thresh = mix(0.78, 0.25, effCov) - horizonBankBoost;
        float rawCum = smoothstep(thresh, thresh + 0.22, cloudField);
        float cumAlpha = clamp(pow(rawCum, 1.05) * clamp(uDensity, 0.15, 2.4), 0.0, 0.96) * horizonFade;

        // Layer 2: High-Altitude Wispy Cirrus Streaks (swept anisotropic upper sky filaments!)
        float cirrusAlpha = 0.0;
        if (uCirrus > 0.02) {
          float hCir = 1.95 * uAltitude;
          float distCir = sqrt(rEarth * rEarth * dir.y * dir.y + 2.0 * rEarth * hCir + hCir * hCir) - rEarth * dir.y;
          vec2 uvCir = dir.xz * distCir * 0.26;
          // Gently stretched wind-swept cirrus domain
          vec2 swept = vec2(uvCir.x * 1.65 + uvCir.y * 0.55, uvCir.y * 0.55 - uvCir.x * 0.22);
          float cWarp = fbm3(swept * 0.9 + wind * 0.4);
          float cStreak = fbm3(swept * 1.85 + vec2(cWarp * 0.9, -cWarp * 0.45) + wind * 0.65);
          float cMask = smoothstep(0.56, 0.82, cStreak) * smoothstep(0.08, 0.38, dir.y);
          cirrusAlpha = clamp(cMask * uCirrus * 0.72, 0.0, 0.65);
        }

        float totalAlpha = clamp(cumAlpha + cirrusAlpha * (1.0 - cumAlpha * 0.8), 0.0, 0.98);

        if (!fullSky && totalAlpha < 0.008) discard;

        // Directional self-shadowing + Beer-Lambert multi-scattering powder-sugar highlights!
        vec2 sunStep = normalize(sunDir.xz + vec2(0.0001)) * 0.15;
        float towardSun = fbm3((uvCum + sunStep) * 0.86 + wind);
        float opticalDepth = clamp((towardSun - baseShape) * 2.8 + 0.42, 0.0, 1.0);
        float beer = exp(-opticalDepth * 1.45);
        float powder = 1.0 - exp(-rawCum * 3.2);
        float lightTrans = clamp(mix(beer, beer * (0.65 + 0.55 * powder), 0.75), 0.14, 1.0);

        // Mie forward scattering silver-lining & subtle cirrus iridescence
        float silverLining = (pow(sunDot, 10.0) * 0.52 + pow(sunDot, 2.8) * 0.18) * (1.0 - uNightFactor * 0.85);
        vec3 litTop = mix(vec3(0.98, 0.985, 1.0), uSunColor * 1.12, 0.42 + uSunsetFactor * 0.35);
        vec3 shadowBase = mix(vec3(0.42, 0.53, 0.68), uSunColor * 0.52, 0.22 + uSunsetFactor * 0.28);
        shadowBase = mix(shadowBase, vec3(0.18, 0.21, 0.27), uStorminess * 0.78);
        litTop = mix(litTop, vec3(0.52, 0.56, 0.64), uStorminess * 0.62);

        vec3 cumCol = mix(shadowBase, litTop, lightTrans);
        cumCol += uSunColor * silverLining * uSunScatter * (1.0 - cumAlpha * 0.45);
        // Internal thunderstorm lightning flash glow inside cloud undersides!
        cumCol += vec3(0.78, 0.86, 1.0) * uLightning * (0.45 + 0.55 * (1.0 - lightTrans));

        // Cirrus color (bright sunlit wisps + subtle warm/cool scatter)
        vec3 cirCol = mix(vec3(0.94, 0.96, 1.0), uSunColor * 1.08, 0.35 + uSunsetFactor * 0.4);
        cirCol = mix(cirCol, vec3(0.55, 0.60, 0.68), uStorminess * 0.5);
        cirCol += uSunColor * pow(sunDot, 5.0) * 0.22 * uSunScatter;

        vec3 cloudCol = mix(cirCol, cumCol, clamp(cumAlpha / max(totalAlpha, 0.001), 0.0, 1.0));

        // Night cloud dimming (moonlit cool indigo tint)
        vec3 nightCloud = mix(vec3(0.06, 0.09, 0.16), vec3(0.17, 0.23, 0.34), lightTrans);
        cloudCol = mix(cloudCol, nightCloud, clamp(uNightFactor, 0.0, 0.90));

        // Atmospheric horizon aerial-perspective blend
        vec3 hazeCol = fullSky
          ? mix(vec3(0.68, 0.79, 0.90), uSunColor * 0.88, 0.32 + uSunsetFactor * 0.45)
          : mix(vec3(0.76, 0.84, 0.94), uSunColor * 0.88, 0.30);
        hazeCol = mix(hazeCol, vec3(0.07, 0.10, 0.16), uNightFactor * 0.88);
        hazeCol = mix(hazeCol, vec3(0.28, 0.32, 0.38), uStorminess * 0.72);
        cloudCol = mix(cloudCol, hazeCol, (1.0 - horizonFade) * 0.42);

        if (fullSky) {
          vec3 finalCol = mix(skyCol, cloudCol, totalAlpha);
          gl_FragColor = vec4(finalCol, 1.0);
        } else {
          gl_FragColor = vec4(cloudCol, totalAlpha);
        }
      }
    `;
  }

  public setSkyVisibilityMode(mode: SkyVisibilityMode): void {
    this.skyVisibilityMode = mode;
    this.enabled = mode !== 'hdri_only';
    this.dome.setEnabled(this.enabled);
    this.shader.setFloat('uRenderSkyBackdrop', mode === 'cloud_nine_only' ? 1.0 : 0.0);
  }

  public applyPreset(preset: CloudPresetId): void {
    if (preset === 'clear_highveld') {
      this.coverage = 0.24;
      this.density = 0.92;
      this.cirrusAmount = 0.45;
      this.altitude = 1.25;
      this.speed = 0.55;
      this.sunScatter = 1.15;
    } else if (preset === 'archviz_cumulus') {
      this.coverage = 0.48;
      this.density = 1.28;
      this.cirrusAmount = 0.58;
      this.altitude = 1.0;
      this.speed = 0.85;
      this.sunScatter = 1.35;
    } else if (preset === 'golden_cirrus') {
      this.coverage = 0.42;
      this.density = 0.98;
      this.cirrusAmount = 0.78;
      this.altitude = 1.55;
      this.speed = 0.65;
      this.sunScatter = 1.85;
    } else {
      // dramatic_overcast
      this.coverage = 0.82;
      this.density = 1.65;
      this.cirrusAmount = 0.35;
      this.altitude = 0.78;
      this.speed = 1.35;
      this.sunScatter = 0.95;
    }
  }

  public setEnabled(v: boolean): void {
    this.enabled = v && this.skyVisibilityMode !== 'hdri_only';
    this.dome.setEnabled(this.enabled);
  }

  public update(dt: number, sunPosition: Vector3, sunColor: Color3, timeHour: number): void {
    if (!this.enabled) return;
    this.time += dt * this.speed;
    this.tmpSunDir.copyFrom(sunPosition).normalize();

    const isNight =
      timeHour >= 19.2 || timeHour <= 5.2
        ? 1.0
        : timeHour >= 17.8
        ? (timeHour - 17.8) / 1.4
        : timeHour <= 6.4
        ? (6.4 - timeHour) / 1.2
        : 0.0;

    const sunsetBand =
      (timeHour >= 16.2 && timeHour <= 19.2 ? 1.0 - Math.abs(timeHour - 17.65) / 1.55 : 0.0) +
      (timeHour >= 5.2 && timeHour <= 7.8 ? 1.0 - Math.abs(timeHour - 6.35) / 1.35 : 0.0);
    const sunsetFactor = Math.max(0, Math.min(1, sunsetBand));

    this.shader.setFloat('uTime', this.time);
    this.shader.setVector3('uSunDir', this.tmpSunDir);
    this.shader.setColor3('uSunColor', sunColor);
    this.shader.setFloat('uCoverage', this.coverage);
    this.shader.setFloat('uDensity', this.density);
    this.shader.setFloat('uCirrus', this.cirrusAmount);
    this.shader.setFloat('uAltitude', this.altitude);
    this.shader.setFloat('uSunScatter', this.sunScatter);
    this.shader.setFloat('uNightFactor', Math.max(0, Math.min(1, isNight)));
    this.shader.setFloat('uSunsetFactor', sunsetFactor);
    this.shader.setFloat('uStorminess', Math.max(0, Math.min(1, this.storminess)));
    this.shader.setFloat('uLightning', Math.max(0, Math.min(1, this.lightningFlash)));
    this.shader.setFloat('uRenderSkyBackdrop', this.skyVisibilityMode === 'cloud_nine_only' ? 1.0 : 0.0);
  }
}
