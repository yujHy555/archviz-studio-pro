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

// High-quality real photogrammetry / artist-baked CC0 .glTF models (zero primitive boxes!)
const CATALOG = [
  // === EXTERIOR TREES, BUSHES & SOUTH AFRICAN FLOWERS (Lumion / D5 Quality) ===
  { id: 'jacaranda_tree', name: 'Johannesburg Jacaranda Tree', category: 'Trees', exteriorOnly: true },
  { id: 'island_tree_01', name: 'Architectural Canopy Tree', category: 'Trees', exteriorOnly: true },
  { id: 'tree_small_02', name: 'Estate Ornamental Tree', category: 'Trees', exteriorOnly: true },
  { id: 'searsia_lucida', name: 'South African Estate Bush', category: 'Trees', exteriorOnly: true },
  { id: 'fern_02', name: 'Lush Garden Fern Bush', category: 'Trees', exteriorOnly: true },
  { id: 'flower_gazania', name: 'South African Gazania Flowers', category: 'Trees', exteriorOnly: true },

  // === TRIPLE-AAA BAKED INTERIOR POTPLANTS ===
  { id: 'calathea_orbifolia_01', name: 'Calathea Orbifolia Potplant', category: 'Plants' },
  { id: 'pachira_aquatica_01', name: 'Pachira Aquatica Designer Plant', category: 'Plants' },
  { id: 'anthurium_botany_01', name: 'Anthurium Botanical Planter', category: 'Plants' },
  { id: 'potted_plant_01', name: 'Architectural Potted Plant', category: 'Plants' },
  { id: 'potted_plant_02', name: 'Indoor Palm Planter', category: 'Plants' },
  { id: 'potted_plant_04', name: 'Ceramic Foliage Planter', category: 'Plants' },

  // === LIVING, DINING, OUTDOOR & BEDROOM (Real Baked PBR!) ===
  { id: 'sofa_03', name: 'Contemporary Fabric Sofa', category: 'Living' },
  { id: 'sofa_02', name: 'Designer Luxury Lounge Sofa', category: 'Living' },
  { id: 'mid_century_lounge_chair', name: 'Mid-Century Lounge Chair', category: 'Living' },
  { id: 'ArmChair_01', name: 'Accent Leather Armchair', category: 'Living' },
  { id: 'modern_arm_chair_01', name: 'Modern Bouclé Armchair', category: 'Living' },
  { id: 'Ottoman_01', name: 'Upholstered Lounge Ottoman', category: 'Living' },
  { id: 'modern_coffee_table_01', name: 'Modern Designer Coffee Table', category: 'Living' },
  { id: 'modern_wooden_cabinet', name: 'Modern Oak Media Console', category: 'Living' },
  { id: 'dining_table', name: 'Architectural Dining Table', category: 'Living' },
  { id: 'dining_chair_02', name: 'Designer Dining / Exec Chair', category: 'Living' },
  { id: 'outdoor_table_chair_set_01', name: 'Patio Outdoor Dining Set', category: 'Living' },
  { id: 'side_table_tall_01', name: 'Minimalist Bedside Table', category: 'Bedroom' },

  // === CORPORATE, OFFICE & TECH SCREENS (Real Baked PBR!) ===
  { id: 'metal_office_desk', name: 'Corporate Executive Desk', category: 'Corporate' },
  { id: 'steel_frame_shelves_01', name: 'Architectural Office Shelving', category: 'Corporate' },
  { id: 'coffee_table_round_01', name: 'Executive Lobby Round Table', category: 'Corporate' },
  { id: 'classic_laptop', name: 'Executive Laptop Workstation', category: 'Tech' },
  { id: 'desk_lamp_arm_01', name: 'Architect Task Desk Lamp', category: 'Corporate' },
  { id: 'modern_ceiling_lamp_01', name: 'Modern Architectural Pendant', category: 'Corporate' },
];

const manifestModels = [];

for (const item of CATALOG) {
  try {
    const files = await fetchJson(`https://api.polyhaven.com/files/${item.id}`);
    const gltfEntry = files?.gltf?.['1k']?.gltf;
    if (!gltfEntry?.url) {
      console.warn(`No 1k gltf for ${item.id}`);
      continue;
    }

    const modelSubDir = path.join(MODEL_DIR, item.id);
    const gltfFileName = path.basename(new URL(gltfEntry.url).pathname);
    await downloadFile(gltfEntry.url, path.join(modelSubDir, gltfFileName));

    const includes = gltfEntry.include || {};
    for (const [relPath, info] of Object.entries(includes)) {
      if (info?.url) {
        await downloadFile(info.url, path.join(modelSubDir, relPath));
      }
    }

    manifestModels.push({
      id: item.id,
      name: item.name,
      category: item.category,
      rootUrl: `/assets/models/${item.id}/`,
      fileName: gltfFileName,
      thumb: `https://cdn.polyhaven.com/asset_img/thumbs/${item.id}.png?width=256`,
      exteriorOnly: Boolean(item.exteriorOnly),
    });
    console.log(`AAA MODEL OK: ${item.id}`);
  } catch (e) {
    console.warn(`Model skip ${item.id}:`, e.message);
  }
}

// Keep ONLY our ultra-refined baked-texture Luxury Platform Bed & OLED/LED Screens as supplemental items
manifestModels.push(
  {
    id: 'aaa_luxury_king_bed',
    name: 'AAA Luxury Bouclé King Bed',
    category: 'Bedroom',
    rootUrl: 'procedural://',
    fileName: 'aaa_luxury_king_bed',
    thumb: '/assets/textures/oak_floor/diffuse.jpg',
  },
  {
    id: 'aaa_oled_wall_tv',
    name: '85" Frameless Wall OLED TV',
    category: 'Tech',
    rootUrl: 'procedural://',
    fileName: 'aaa_oled_wall_tv',
    thumb: '/assets/textures/arch_concrete/diffuse.jpg',
  },
  {
    id: 'aaa_corporate_videowall',
    name: '140" Corporate LED Video Wall',
    category: 'Corporate',
    rootUrl: 'procedural://',
    fileName: 'aaa_corporate_videowall',
    thumb: '/assets/textures/arch_concrete/diffuse.jpg',
  }
);

const manifestPath = path.join(PUBLIC_ASSETS, 'library_manifest.json');
const existing = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { textures: [] };
existing.models = manifestModels;
fs.writeFileSync(manifestPath, JSON.stringify(existing, null, 2));
console.log(`ALL DONE! ${manifestModels.length} real AAA baked-texture models in library_manifest.json`);
