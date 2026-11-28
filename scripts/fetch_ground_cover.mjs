import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_ASSETS = 'C:/Users/rorym/OneDrive/Desktop/ARCHVIZ_STUDIO_PRO/public/assets';
const MODEL_DIR = path.join(PUBLIC_ASSETS, 'models');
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
  if (!r.ok) throw new Error(`DL ${url}: ${r.status}`);
  fs.writeFileSync(destPath, Buffer.from(await r.arrayBuffer()));
}

const EXTRAS = [
  { id: 'grass_medium_02', name: 'Photogrammetry Grass Ground Cover', category: 'Trees' },
  { id: 'moss_01', name: 'Organic Moss Ground Cover', category: 'Trees' },
  { id: 'boulder_01', name: 'Natural Landscape Garden Boulder', category: 'Trees' },
  { id: 'flower_ursinia', name: 'South African Ursinia Wildflowers', category: 'Trees' },
  { id: 'flower_heliophila', name: 'Blue Heliophila Ground Cover', category: 'Trees' },
  { id: 'didelta_spinosa', name: 'South African Coastal Shrub', category: 'Trees' },
  { id: 'pine_sapling_medium', name: 'Evergreen Pine Sapling', category: 'Trees' },
  { id: 'fir_sapling_medium', name: 'Architectural Fir Sapling', category: 'Trees' },
];

const manifestPath = path.join(PUBLIC_ASSETS, 'library_manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

for (const item of EXTRAS) {
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const gltfEntry = files?.gltf?.['1k']?.gltf;
    if (!gltfEntry?.url) continue;

    // Skip if raw .bin is > 12 MB to keep web/Vercel blazing fast
    const binEntry = Object.entries(gltfEntry.include || {}).find(([k]) => k.endsWith('.bin'));
    if (binEntry && binEntry[1]?.size > 12 * 1024 * 1024) {
      console.log(`Skip oversized ${item.id} (${(binEntry[1].size / 1048576).toFixed(1)} MB)`);
      continue;
    }

    const modelSubDir = path.join(MODEL_DIR, item.id);
    const gltfFileName = path.basename(new URL(gltfEntry.url).pathname);
    await downloadFile(gltfEntry.url, path.join(modelSubDir, gltfFileName));

    for (const [relPath, info] of Object.entries(gltfEntry.include || {})) {
      if (info?.url) await downloadFile(info.url, path.join(modelSubDir, relPath));
    }

    if (!manifest.models.some((m) => m.id === item.id)) {
      manifest.models.push({
        id: item.id,
        name: item.name,
        category: item.category,
        rootUrl: `/assets/models/${item.id}/`,
        fileName: gltfFileName,
        thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${item.id}.png?width=256`,
      });
    }
    console.log(`GROUND COVER / FOLIAGE OK: ${item.id}`);
  } catch (e) {
    console.warn(`Skip ${item.id}:`, e.message);
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`Updated manifest: ${manifest.models.length} total real baked models.`);
