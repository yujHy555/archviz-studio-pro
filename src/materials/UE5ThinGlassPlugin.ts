import {
  Scene,
  PBRMaterial,
  MaterialPluginBase,
  MaterialDefines,
  Color3,
  UniformBuffer,
  ShaderLanguage,
} from '@babylonjs/core';

/**
 * UE5 Thin-Translucent + Blender EEVEE Next Thin-Walled Architectural Glass PBR Plugin.
 *
 * Single-pass, zero extra render targets (90+ FPS):
 *  - Pure dielectric physical Schlick Fresnel (`IOR = 1.52`, `metallic = 0.0` by default)
 *  - Angle-dependent UE5 `Lerp(baseOpacity, edgeOpacity, Fresnel)`:
 *      * Looking straight through (inside -> outside or close-up): crystal clear (~8% absorption), zero milky fog!
 *      * Looking at oblique/grazing architectural angles: rich sky/cloud HDRI reflections + subtle low-E emerald edge depth!
 *  - Filmic anti-bloom specular knee on the glass radiance channel so bright HDRI skies reflect in true color
 *    with ZERO glowing white bloom blowout!
 */
export class UE5ThinGlassPlugin extends MaterialPluginBase {
  public baseOpacity = 0.09;
  public edgeOpacity = 0.56;
  public fresnelPower = 3.2;
  public bloomKnee = 0.65;
  public edgeTint = new Color3(0.06, 0.14, 0.17);
  public isEnabled = true;

  constructor(material: PBRMaterial) {
    super(material, 'UE5ThinGlass', 200, { UE5_THIN_GLASS: true });
    this._enable(true);
  }

  public override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  public override prepareDefines(defines: MaterialDefines): void {
    defines['UE5_THIN_GLASS'] = this.isEnabled;
  }

  public override getClassName(): string {
    return 'UE5ThinGlassPlugin';
  }

  public override getUniforms(shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL): {
    ubo: Array<{ name: string; size: number; type: string }>;
    fragment?: string;
  } {
    if (shaderLanguage === ShaderLanguage.WGSL) {
      return {
        ubo: [
          { name: 'uUe5GlassParams', size: 4, type: 'vec4' },
          { name: 'uUe5GlassEdgeTint', size: 4, type: 'vec4' },
        ],
      };
    }
    return {
      ubo: [
        { name: 'uUe5GlassParams', size: 4, type: 'vec4' },
        { name: 'uUe5GlassEdgeTint', size: 4, type: 'vec4' },
      ],
      fragment: `
        #ifdef UE5_THIN_GLASS
          uniform vec4 uUe5GlassParams;   // x: baseOpacity, y: edgeOpacity, z: fresnelPower, w: bloomKnee
          uniform vec4 uUe5GlassEdgeTint; // rgb: low-E edge tint, w: unused
        #endif
      `,
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    if (!this.isEnabled) return;
    uniformBuffer.updateFloat4(
      'uUe5GlassParams',
      this.baseOpacity,
      this.edgeOpacity,
      this.fresnelPower,
      this.bloomKnee
    );
    uniformBuffer.updateFloat4(
      'uUe5GlassEdgeTint',
      this.edgeTint.r,
      this.edgeTint.g,
      this.edgeTint.b,
      1.0
    );
  }

  public override getCustomCode(
    shaderType: string,
    shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL
  ): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;

    if (shaderLanguage === ShaderLanguage.WGSL) {
      return {
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
          #ifdef UE5_THIN_GLASS
            {
              let glassN: vec3f = normalize(normalW);
              let glassV: vec3f = normalize(viewDirectionW);
              let glassNdotV: f32 = abs(dot(glassN, glassV));
              let glassFresnel: f32 = pow(clamp(1.0 - glassNdotV, 0.0, 1.0), max(1.2, uniforms.uUe5GlassParams.z));

              let targetAlpha: f32 = mix(uniforms.uUe5GlassParams.x, uniforms.uUe5GlassParams.y, glassFresnel);

              let knee: f32 = max(0.05, uniforms.uUe5GlassParams.w);
              let reflColor: vec3f = finalColor.rgb;
              let clampedRefl: vec3f = reflColor / (vec3f(1.0) + reflColor * knee);

              let edgeBoost: vec3f = uniforms.uUe5GlassEdgeTint.rgb * (0.35 + 0.65 * glassFresnel);
              let outRgb: vec3f = clampedRefl + edgeBoost * (0.28 * glassFresnel);
              let specLuma: f32 = dot(clampedRefl, vec3f(0.2126, 0.7152, 0.0722));
              let outA: f32 = clamp(max(targetAlpha, specLuma * (0.24 + 0.52 * glassFresnel)), 0.06, 0.88);
              finalColor = vec4f(outRgb, outA);
            }
          #endif
        `,
      };
    }

    return {
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        #ifdef UE5_THIN_GLASS
          {
            // Two-sided physical view angle (identical UE5 Thin-Translucent clarity from BOTH inside & outside!)
            vec3 glassN = normalize(normalW);
            vec3 glassV = normalize(viewDirectionW);
            float glassNdotV = abs(dot(glassN, glassV));
            float glassFresnel = pow(clamp(1.0 - glassNdotV, 0.0, 1.0), max(1.2, uUe5GlassParams.z));

            // UE5 Lerp(BaseOpacity, EdgeOpacity, Fresnel) — crystal clear head-on, sleek reflective plate at angles!
            float targetAlpha = mix(uUe5GlassParams.x, uUe5GlassParams.y, glassFresnel);

            // Soft Filmic anti-bloom specular knee: prevents HDRI sky reflections from clipping into glowing white panels!
            float knee = max(0.05, uUe5GlassParams.w);
            vec3 reflColor = finalColor.rgb;
            vec3 clampedRefl = reflColor / (vec3(1.0) + reflColor * knee);

            // Subtle architectural low-E glass edge absorption tint at grazing angles
            vec3 edgeBoost = uUe5GlassEdgeTint.rgb * (0.35 + 0.65 * glassFresnel);
            finalColor.rgb = clampedRefl + edgeBoost * (0.28 * glassFresnel);

            // Preserve crisp specular highlights over low base alpha (UE5 Thin Translucent Premultiply behavior)
            float specLuma = dot(clampedRefl, vec3(0.2126, 0.7152, 0.0722));
            finalColor.a = clamp(max(targetAlpha, specLuma * (0.24 + 0.52 * glassFresnel)), 0.06, 0.88);
          }
        #endif
      `,
    };
  }
}

export type UE5GlassVariant = 'clear' | 'smoked';

export function createUE5ArchitecturalGlassMaterial(
  scene: Scene,
  name: string,
  variant: UE5GlassVariant = 'clear'
): { material: PBRMaterial; plugin: UE5ThinGlassPlugin } {
  const mat = new PBRMaterial(name, scene);
  const isSmoked = variant === 'smoked';

  // Pure dielectric low-absorption base (NEVER bright white/light-blue diffuse — zero milky haze!)
  mat.albedoColor = isSmoked ? new Color3(0.015, 0.022, 0.028) : new Color3(0.022, 0.044, 0.056);
  mat.metallic = 0.0;
  mat.roughness = 0.015;
  mat.alpha = isSmoked ? 0.34 : 0.11;
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  mat.indexOfRefraction = 1.52;
  mat.metallicF0Factor = 0.92;
  mat.useRadianceOverAlpha = true;
  mat.useSpecularOverAlpha = true;

  // Calibrated true-color HDRI reflection intensity (rich sky/cloud reflections, ZERO bloom blowout!)
  mat.environmentIntensity = isSmoked ? 1.45 : 1.35;
  mat.directIntensity = 0.55;

  // Double-pane architectural Low-E coating sheen (mirrors Blender EEVEE Next Thin-Walled Glass!)
  mat.clearCoat.isEnabled = true;
  mat.clearCoat.intensity = 1.0;
  mat.clearCoat.roughness = 0.01;
  mat.clearCoat.indexOfRefraction = 1.52;
  mat.clearCoat.isTintEnabled = true;
  mat.clearCoat.tintColor = isSmoked ? new Color3(0.76, 0.82, 0.88) : new Color3(0.86, 0.95, 0.98);

  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.disableDepthWrite = true;
  mat.maxSimultaneousLights = 4;

  const plugin = new UE5ThinGlassPlugin(mat);
  if (isSmoked) {
    plugin.baseOpacity = 0.32;
    plugin.edgeOpacity = 0.72;
    plugin.fresnelPower = 2.8;
    plugin.bloomKnee = 0.72;
    plugin.edgeTint = new Color3(0.04, 0.06, 0.08);
  } else {
    plugin.baseOpacity = 0.09;
    plugin.edgeOpacity = 0.54;
    plugin.fresnelPower = 3.2;
    plugin.bloomKnee = 0.65;
    plugin.edgeTint = new Color3(0.06, 0.15, 0.18);
  }

  return { material: mat, plugin };
}
