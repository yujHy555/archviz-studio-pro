import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_ASSETS = 'C:/Users/rorym/OneDrive/Desktop/ARCHVIZ_STUDIO_PRO/public/assets';
const TEX_DIR = path.join(PUBLIC_ASSETS, 'textures');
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
  if (!r.ok) throw new Error(`Download failed ${url}: ${r.status}`);
  fs.writeFileSync(destPath, Buffer.from(await r.arrayBuffer()));
}

// 1. Download Exterior Photorealistic CC0 PBR Materials (Grass Lawn, Timber Deck, Exterior Stone Pavers)
const exteriorTextures = [
  { id: 'leafy_grass', key: 'exterior_lawn', label: 'Lush Exterior Lawn' },
  { id: 'wood_planks_dirt', key: 'exterior_deck_wood', label: 'Teak Patio Decking' },
  { id: 'cobblestone_floor_08', key: 'exterior_stone_paver', label: 'Exterior Stone Pavers' },
];

for (const t of exteriorTextures) {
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
    console.log(`EXT PBR OK: ${t.key}`);
  } catch (e) {
    console.warn(`EXT PBR skip ${t.id}:`, e.message);
  }
}

// 2. Discover & Download Real CC0 Interior Plants + Corporate Office Models from Poly Haven
const allModels = await fetchJson('https://api.polyhaven.com/assets?t=models');
const keys = Object.keys(allModels);
const matchAny = (patterns) =>
  keys.filter((k) => patterns.some((p) => k.toLowerCase().includes(p)));

console.log('Plant candidates:', matchAny(['potted_plant', 'houseplant', 'plant_0', 'monstera', 'fern']).slice(0, 12));
console.log('Corporate candidates:', matchAny(['office', 'desk', 'chair', 'lamp', 'shelf', 'bookcase', 'monitor', 'cabinet', 'stool']).slice(0, 18));
console.log('Bed candidates:', matchAny(['bed']).slice(0, 10));

const desiredModels = [
  // Interior Plants
  { patterns: ['potted_plant_01'], label: 'Architectural Potted Plant', category: 'Plants' },
  { patterns: ['potted_plant_02'], label: 'Indoor Palm Planter', category: 'Plants' },
  { patterns: ['potted_plant_04'], label: 'Minimalist Ceramic Plant', category: 'Plants' },
  // Corporate & Executive Office Models
  { patterns: ['office_chair', 'desk_chair', 'dining_chair_02', 'mid_century_lounge_chair'], label: 'Executive Lounge Chair', category: 'Corporate' },
  { patterns: ['writing_desk', 'school_desk', 'modern_coffee_table_01', 'coffee_table_round_01'], label: 'Corporate Executive Table', category: 'Corporate' },
  { patterns: ['brass_floor_lamp', 'standing_lamp', 'floor_lamp', 'Chandelier_03', 'table_lamp'], label: 'Architectural Floor Lamp', category: 'Lighting' },
  { patterns: ['shelf_01', 'bookshelf', 'wooden_bookshelf', 'cabinet', 'sideboard'], label: 'Executive Credenza / Shelf', category: 'Corporate' },
];

// Load existing manifest so we append cleanly & drop GothicBed_01 in favor of AAA Luxury King Platform Bed
const manifestPath = path.join(PUBLIC_ASSETS, 'library_manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.models = (manifest.models || []).filter((m) => m.id !== 'GothicBed_01');

// Add procedural AAA Modern Luxury Platform Bed & Executive Boardroom Table entries too (built with photorealistic PBR materials!)
const ensureSpecial = (item) => {
  if (!manifest.models.some((m) => m.id === item.id)) manifest.models.push(item);
};
ensureSpecial({
  id: 'aaa_luxury_king_bed',
  name: 'AAA Luxury King Platform Bed',
  category: 'Bedroom',
  rootUrl: 'procedural://',
  fileName: 'aaa_luxury_king_bed',
  thumb: '/assets/textures/oak_floor/diffuse.jpg',
});
ensureSpecial({
  id: 'aaa_exec_boardroom_table',
  name: 'Executive Boardroom Table (8-Seat)',
  category: 'Corporate',
  rootUrl: 'procedural://',
  fileName: 'aaa_exec_boardroom_table',
  thumb: '/assets/textures/travertine_marble/diffuse.jpg',
});
ensureSpecial({
  id: 'aaa_exec_workstation',
  name: 'Corporate Glass Desk & Monitor',
  category: 'Corporate',
  rootUrl: 'procedural://',
  fileName: 'aaa_exec_workstation',
  thumb: '/assets/textures/timber_slats/diffuse.jpg',
});
ensureSpecial({
  id: 'aaa_olive_tree_planter',
  name: 'Designer Indoor Olive Tree',
  category: 'Plants',
  rootUrl: 'procedural://',
  fileName: 'aaa_olive_tree_planter',
  thumb: '/assets/textures/exterior_lawn/diffuse.jpg',
});

for (const want of desiredModels) {
  const realId = keys.find((k) => want.patterns.some((p) => k.toLowerCase().includes(p.toLowerCase())));
  if (!realId || manifest.models.some((m) => m.id === realId)) continue;
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${realId}`);
    const gltfEntry = files?.gltf?.['1k']?.gltf;
    if (!gltfEntry?.url) continue;

    const modelSubDir = path.join(MODEL_DIR, realId);
    const gltfFileName = path.basename(new URL(gltfEntry.url).pathname);
    await downloadFile(gltfEntry.url, path.join(modelSubDir, gltfFileName));

    const includes = gltfEntry.include || {};
    for (const [relPath, info] of Object.entries(includes)) {
      if (info?.url) {
        await downloadFile(info.url, path.join(modelSubDir, relPath));
      }
    }

    manifest.models.push({
      id: realId,
      name: want.label,
      category: want.category,
      rootUrl: `/assets/models/${realId}/`,
      fileName: gltfFileName,
      thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${realId}.png?width=256`,
    });
    console.log(`NEW 3D MODEL OK: ${realId} (${want.label})`);
  } catch (e) {
    console.warn(`Model skip ${realId}:`, e.message);
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`Updated manifest: ${manifest.models.length} total 3D models.`);
