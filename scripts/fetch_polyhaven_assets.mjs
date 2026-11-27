import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_ASSETS = 'C:/Users/rorym/OneDrive/Desktop/ARCHVIZ_STUDIO_PRO/public/assets';
const TEX_DIR = path.join(PUBLIC_ASSETS, 'textures');
const HDRI_DIR = path.join(PUBLIC_ASSETS, 'hdri');
const MODEL_DIR = path.join(PUBLIC_ASSETS, 'models');

for (const d of [TEX_DIR, HDRI_DIR, MODEL_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

const HEADERS = { 'User-Agent': 'ArchvizStudioPro/1.0' };

async function fetchJson(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

async function downloadFile(url, destPath) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 200) return;
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`Download failed ${url}: ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(destPath, buf);
}

// 1. Download real South African CC0 HDRIs (Kloofendal Johannesburg + Sunset)
const hdriIds = [
  { id: 'kloofendal_48d_partly_cloudy_puresky', out: 'johannesburg_day.hdr' },
  { id: 'kloppenheim_06_puresky', out: 'golden_hour.hdr' },
];

for (const h of hdriIds) {
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${h.id}`);
    const url = files?.hdri?.['1k']?.hdr?.url;
    if (url) {
      await downloadFile(url, path.join(HDRI_DIR, h.out));
      console.log(`HDRI OK: ${h.out}`);
    }
  } catch (e) {
    console.warn(`HDRI skip ${h.id}:`, e.message);
  }
}

// 2. Download real CC0 Photorealistic PBR Material Sets (Diffuse + Normal + Roughness)
const textureSpecs = [
  { id: 'laminate_floor_02', key: 'oak_floor', label: 'Natural Oak Parquet' },
  { id: 'marble_01', key: 'travertine_marble', label: 'Calacatta Travertine' },
  { id: 'plastered_wall', key: 'stucco_plaster', label: 'Architectural Plaster' },
  { id: 'concrete_wall_008', key: 'arch_concrete', label: 'Fair-Faced Concrete' },
  { id: 'beige_wall_001', key: 'sandstone_cladding', label: 'Honed Sandstone' },
  { id: 'wood_planks_grey', key: 'timber_slats', label: 'Warm Timber Cladding' },
];

const manifestTextures = [];
for (const t of textureSpecs) {
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${t.id}`);
    const diffUrl = files?.Diffuse?.['1k']?.jpg?.url || files?.Diffuse?.['1k']?.png?.url;
    const normUrl = files?.nor_gl?.['1k']?.jpg?.url || files?.nor_gl?.['1k']?.png?.url;
    const roughUrl = files?.Rough?.['1k']?.jpg?.url || files?.Rough?.['1k']?.png?.url;
    if (!diffUrl) continue;

    const dir = path.join(TEX_DIR, t.key);
    await downloadFile(diffUrl, path.join(dir, 'diffuse.jpg'));
    if (normUrl) await downloadFile(normUrl, path.join(dir, 'normal.jpg'));
    if (roughUrl) await downloadFile(roughUrl, path.join(dir, 'roughness.jpg'));
    manifestTextures.push({
      id: t.key,
      name: t.label,
      diffuse: `/assets/textures/${t.key}/diffuse.jpg`,
      normal: normUrl ? `/assets/textures/${t.key}/normal.jpg` : null,
      roughness: roughUrl ? `/assets/textures/${t.key}/roughness.jpg` : null,
    });
    console.log(`PBR Texture OK: ${t.key}`);
  } catch (e) {
    console.warn(`Texture skip ${t.id}:`, e.message);
  }
}

// 3. Query Poly Haven CC0 Furniture Models & Download 6 Real Archviz Assets (glTF + bin + textures)
const furnitureList = await fetchJson('https://api.polyhaven.com/assets?t=models&c=furniture');
const preferredModels = [
  { id: 'sofa_03', label: 'Designer L-Sofa', category: 'Living' },
  { id: 'ArmChair_01', label: 'Lounge Armchair', category: 'Living' },
  { id: 'CoffeeTable_01', label: 'Sculptural Coffee Table', category: 'Living' },
  { id: 'wooden_table_02', label: 'Oak Dining Table', category: 'Dining' },
  { id: 'potted_plant_01', label: 'Indoor Ficus Plant', category: 'Decor' },
  { id: 'modern_arm_chair_01', label: 'Modern Accent Chair', category: 'Living' },
  { id: 'side_table_tall_01', label: 'Bedside Accent Table', category: 'Bedroom' },
  { id: 'GothicBed_01', label: 'King Master Bed', category: 'Bedroom' },
];

// Also pick fallback real furniture IDs if any preferred ID differs in casing
const allKeys = Object.keys(furnitureList);
const findId = (want) => allKeys.find((k) => k.toLowerCase() === want.toLowerCase());

const manifestModels = [];
for (const item of preferredModels) {
  const realId = findId(item.id);
  if (!realId) continue;
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${realId}`);
    const gltfEntry = files?.gltf?.['1k']?.gltf;
    if (!gltfEntry?.url) continue;

    const modelSubDir = path.join(MODEL_DIR, realId);
    const gltfFileName = path.basename(new URL(gltfEntry.url).pathname);
    await downloadFile(gltfEntry.url, path.join(modelSubDir, gltfFileName));

    // Download all referenced .bin and texture files
    const includes = gltfEntry.include || {};
    for (const [relPath, info] of Object.entries(includes)) {
      if (info?.url) {
        await downloadFile(info.url, path.join(modelSubDir, relPath));
      }
    }

    manifestModels.push({
      id: realId,
      name: item.label,
      category: item.category,
      rootUrl: `/assets/models/${realId}/`,
      fileName: gltfFileName,
      thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${realId}.png?width=256`,
    });
    console.log(`3D Model OK: ${realId} (${gltfFileName})`);
  } catch (e) {
    console.warn(`Model skip ${realId}:`, e.message);
  }
}

fs.writeFileSync(
  path.join(PUBLIC_ASSETS, 'library_manifest.json'),
  JSON.stringify({ textures: manifestTextures, models: manifestModels }, null, 2)
);
console.log(`Done! ${manifestTextures.length} PBR materials + ${manifestModels.length} 3D models ready.`);
