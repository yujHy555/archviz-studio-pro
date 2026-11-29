import { Scene, PBRMaterial, Texture, DynamicTexture } from '@babylonjs/core';

const keyedLeafTexCache = new Map<string, DynamicTexture>();

/**
 * Configures photorealistic botanical leaf & foliage PBR materials cleanly:
 * - Crisp two-sided matte sunlit leaf shading (low specular, zero white blowout!)
 * - Proper ALPHATEST alpha clipping (`alphaCutOff = 0.52`) for PNG/GLB leaf cards
 * - Automatically keys out dark/black UV background borders on foliage textures so zero black/green boxes show!
 */
export function sanitizeLeafMaterial(scene: Scene, mat: PBRMaterial, forceLeaf = false): void {
  const lname = mat.name.toLowerCase();
  const isBarkOrPot =
    lname.includes('pot') ||
    lname.includes('ceramic') ||
    lname.includes('soil') ||
    lname.includes('dirt') ||
    lname.includes('bark') ||
    lname.includes('trunk') ||
    lname.includes('branch') ||
    lname.includes('rock') ||
    lname.includes('boulder');

  if (isBarkOrPot) return;

  const hasAlphaMode =
    mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST ||
    mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND ||
    mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATESTANDBLEND;

  const isLeaf =
    forceLeaf ||
    hasAlphaMode ||
    lname.includes('leaf') ||
    lname.includes('leaves') ||
    lname.includes('foliage') ||
    lname.includes('blossom') ||
    lname.includes('flower') ||
    lname.includes('fern') ||
    lname.includes('twig') ||
    lname.includes('grass') ||
    lname.includes('calathea') ||
    lname.includes('anthurium') ||
    lname.includes('pachira');

  if (!isLeaf) return;

  // Crisp two-sided matte botanical leaf shading (no specular glare or white blow-out!)
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.metallic = 0.0;
  mat.metallicF0Factor = 0.08;
  mat.roughness = Math.max(0.62, Math.min(0.92, mat.roughness ?? 0.76));
  mat.environmentIntensity = 0.45;
  mat.subSurface.isTranslucencyEnabled = false;

  const tex = mat.albedoTexture;
  if (!tex) return;

  const texHint = ((tex instanceof Texture ? tex.url : '') || tex.name || '').toLowerCase();
  const isJpeg = texHint.includes('.jpg') || texHint.includes('.jpeg') || texHint.includes('image/jpeg');

  if (!isJpeg || hasAlphaMode) {
    // True RGBA PNG / embedded GLB leaf cutout cards -> strict ALPHATEST clipping (eliminates black/green halos!)
    tex.hasAlpha = true;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = 0.54;
    mat.needDepthPrePass = false;
    return;
  }

  // For .jpg foliage cards (e.g. ferns/flowers with dark UV border gutters), cleanly key out near-black background pixels once!
  if (tex instanceof Texture && tex.url) {
    const cacheKey = tex.url;
    const cached = keyedLeafTexCache.get(cacheKey);
    if (cached) {
      mat.albedoTexture = cached;
      mat.useAlphaFromAlbedoTexture = true;
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
      mat.alphaCutOff = 0.5;
      mat.needDepthPrePass = false;
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.min(512, img.naturalWidth || 512);
        const h = Math.min(512, img.naturalHeight || 512);
        const dt = new DynamicTexture(`keyedLeaf_${mat.name}`, { width: w, height: h }, scene, true);
        const ctx = dt.getContext() as unknown as CanvasRenderingContext2D;
        ctx.drawImage(img, 0, 0, w, h);
        const id = ctx.getImageData(0, 0, w, h);
        const d = id.data;
        let keyedCount = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          // Clip solid black / very dark background gutter pixels cleanly to alpha = 0
          if (r < 20 && g < 22 && b < 20) {
            d[i + 3] = 0;
            keyedCount++;
          }
        }
        if (keyedCount > w * h * 0.02) {
          ctx.putImageData(id, 0, 0);
          dt.hasAlpha = true;
          dt.update(true);
          keyedLeafTexCache.set(cacheKey, dt);
          if (scene.materials.includes(mat)) {
            mat.albedoTexture = dt;
            mat.useAlphaFromAlbedoTexture = true;
            mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
            mat.alphaCutOff = 0.5;
            mat.needDepthPrePass = false;
          }
        } else {
          dt.dispose();
        }
      } catch {
        // fallback cleanly to opaque if canvas tainted
      }
    };
    img.src = tex.url;
  }
}
