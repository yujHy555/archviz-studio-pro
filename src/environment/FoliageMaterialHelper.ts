import {
  Scene,
  PBRMaterial,
  DynamicTexture,
  Texture,
  Color3,
} from '@babylonjs/core';

const processedTexCache = new Map<string, DynamicTexture>();

/**
 * Eliminates black leaf card backgrounds & black UV-gutter fringes on ALL botanical leaf textures!
 * Reads the loaded leaf texture onto an offscreen canvas, converts near-black background pixels
 * (RGB < 18) to clean transparent alpha = 0, dilates neighboring leaf RGB colors into transparent
 * edge pixels to eliminate dark mipmap borders, and configures crisp two-sided ALPHATEST + translucency.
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

  // Two-sided sunlit leaf shading with warm botanical translucency (never pitch-black backs!)
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.metallic = 0.0;
  mat.roughness = Math.max(0.48, Math.min(0.82, mat.roughness ?? 0.62));
  mat.subSurface.isTranslucencyEnabled = true;
  mat.subSurface.translucencyIntensity = 0.32;
  mat.subSurface.tintColor = new Color3(0.45, 0.72, 0.28);

  const srcTex = mat.albedoTexture;
  if (!srcTex || !(srcTex instanceof Texture)) return;

  const applyProcessed = (dyn: DynamicTexture) => {
    mat.albedoTexture = dyn;
    mat.albedoTexture.hasAlpha = true;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = 0.52;
    mat.needDepthPrePass = false;
  };

  const cacheKey = `${srcTex.name}_${srcTex.url || mat.name}`;
  const cached = processedTexCache.get(cacheKey);
  if (cached) {
    applyProcessed(cached);
    return;
  }

  const processPixels = () => {
    const size = srcTex.getSize();
    if (!size || size.width <= 0 || size.height <= 0) return;

    srcTex.readPixels()?.then((rawBuf) => {
      if (!rawBuf) return;
      const w = size.width;
      const h = size.height;
      const data = new Uint8ClampedArray(w * h * 4);
      data.set(new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, Math.min(rawBuf.byteLength, data.length)));

      // Detect if image has either real alpha < 240 OR near-black background pixels (RGB < 18)
      let blackOrAlphaCount = 0;
      const totalPx = w * h;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 240 || (data[i] < 18 && data[i + 1] < 18 && data[i + 2] < 18)) {
          blackOrAlphaCount++;
        }
      }

      // Only convert to alpha-cutout if >= 1% of texels are background/transparent
      if (blackOrAlphaCount < totalPx * 0.01) {
        mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
        return;
      }

      // Compute average non-black leaf color for edge dilation (eliminates dark mipmap halos!)
      let sumR = 0,
        sumG = 0,
        sumB = 0,
        validN = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2],
          a = data[i + 3];
        if (a > 200 && (r >= 22 || g >= 22 || b >= 22)) {
          sumR += r;
          sumG += g;
          sumB += b;
          validN++;
        }
      }
      const fillR = validN > 0 ? Math.round(sumR / validN) : 64;
      const fillG = validN > 0 ? Math.round(sumG / validN) : 108;
      const fillB = validN > 0 ? Math.round(sumB / validN) : 48;

      // Key out near-black background pixels AND replace their RGB with leaf color so bilinear/mipmaps never bleed black!
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
          g = data[i + 1],
          b = data[i + 2],
          a = data[i + 3];
        const maxC = Math.max(r, g, b);
        if (a < 140 || maxC < 22) {
          data[i] = fillR;
          data[i + 1] = fillG;
          data[i + 2] = fillB;
          data[i + 3] = 0;
        } else {
          data[i + 3] = 255;
        }
      }

      const dyn = new DynamicTexture(`cleanLeaf_${cacheKey}`, { width: w, height: h }, scene, true);
      const ctx = dyn.getContext();
      const imgData = new ImageData(data, w, h);
      // WebGL readPixels is bottom-up, flip vertically back to standard canvas top-down!
      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      tmp.getContext('2d')!.putImageData(imgData, 0, 0);
      ctx.save();
      ctx.translate(0, h);
      ctx.scale(1, -1);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();

      dyn.update(true);
      dyn.hasAlpha = true;
      dyn.anisotropicFilteringLevel = 8;
      processedTexCache.set(cacheKey, dyn);
      applyProcessed(dyn);
    });
  };

  if (srcTex.isReady()) {
    processPixels();
  } else {
    srcTex.onLoadObservable.addOnce(() => processPixels());
  }
}
