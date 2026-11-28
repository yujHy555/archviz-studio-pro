import fs from 'node:fs';
import path from 'node:path';

const TMP_BASE = 'C:/Users/rorym/OneDrive/Desktop/ARCHVIZ_STUDIO_PRO/.tmp_trees';
const HEADERS = { 'User-Agent': 'ArchvizStudioPro/1.0' };
const IDS = ['jacaranda_tree', 'tree_small_02', 'island_tree_01', 'searsia_lucida'];

for (const id of IDS) {
  const r = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: HEADERS });
  const files = await r.json();
  const gltfEntry = files?.gltf?.['1k']?.gltf;
  if (!gltfEntry?.url) continue;

  const dir = path.join(TMP_BASE, id);
  fs.mkdirSync(dir, { recursive: true });

  const dl = async (url, dest) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest) && fs.statSync(dest).size > 200) return;
    const dr = await fetch(url, { headers: HEADERS });
    fs.writeFileSync(dest, Buffer.from(await dr.arrayBuffer()));
  };

  await dl(gltfEntry.url, path.join(dir, path.basename(new URL(gltfEntry.url).pathname)));
  for (const [rel, info] of Object.entries(gltfEntry.include || {})) {
    if (info?.url) await dl(info.url, path.join(dir, rel));
  }
  console.log(`Fetched temp alpha source: ${id}`);
}
