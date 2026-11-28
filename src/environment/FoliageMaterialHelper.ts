import { Scene, PBRMaterial, Texture } from '@babylonjs/core';

/**
 * Configures photorealistic botanical leaf & foliage PBR materials cleanly:
 * - Preserves the original artist-baked Diffuse / Normal / ARM textures untouched (zero white washout!)
 * - Enables crisp two-sided sunlit shading (backFaceCulling = false, twoSidedLighting = true)
 * - Uses ALPHATEST (alphaCutOff = 0.45) ONLY for true alpha-channel PNG leaf cards (e.g. trees/bushes)
 * - Keeps opaque .jpg 3D-geometry leaf meshes strictly OPAQUE so zero black/white alpha artifacts occur!
 */
export function sanitizeLeafMaterial(_scene: Scene, mat: PBRMaterial, forceLeaf = false): void {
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

  // Crisp two-sided natural leaf shading (no white subsurface blow-out!)
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mat.metallic = 0.0;
  mat.roughness = Math.max(0.46, Math.min(0.84, mat.roughness ?? 0.62));
  mat.subSurface.isTranslucencyEnabled = false;

  const tex = mat.albedoTexture;
  if (!tex) return;

  const texHint = ((tex instanceof Texture ? tex.url : '') || tex.name || '').toLowerCase();
  const isJpeg = texHint.includes('.jpg') || texHint.includes('.jpeg') || texHint.includes('image/jpeg');

  if (hasAlphaMode && !isJpeg) {
    // True 32-bit RGBA PNG leaf cutout cards (Jacaranda, Canopy Tree, Ornamental Tree, Searsia Bush)
    tex.hasAlpha = true;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST;
    mat.alphaCutOff = 0.45;
    mat.needDepthPrePass = false;
  } else {
    // Opaque 3D-geometry leaf meshes with .jpg textures (Calathea, Pachira, Anthurium, Fern, Flowers)
    tex.hasAlpha = false;
    mat.useAlphaFromAlbedoTexture = false;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_OPAQUE;
  }
}
