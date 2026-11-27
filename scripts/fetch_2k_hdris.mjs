import fs from 'node:fs';
import path from 'node:path';

const HDRI_DIR = 'C:/Users/rorym/OneDrive/Desktop/ARCHVIZ_STUDIO_PRO/public/assets/hdri';
fs.mkdirSync(HDRI_DIR, { recursive: true });
const HEADERS = { 'User-Agent': 'ArchvizStudioPro/1.0' };

const HDRIS = [
  { id: 'kloofendal_48d_partly_cloudy_puresky', key: 'jhb_partly_cloudy_2k', name: 'Johannesburg Sky (2K)', mood: 'Daylight' },
  { id: 'kloppenheim_06_puresky', key: 'highveld_sunset_2k', name: 'Highveld Golden Hour (2K)', mood: 'Golden Hour' },
  { id: 'qwantani_dusk_2_puresky', key: 'blue_hour_dusk_2k', name: 'Blue Hour Twilight (2K)', mood: 'Twilight' },
  { id: 'citrus_orchard_road_puresky', key: 'crisp_midday_2k', name: 'Crisp Midday Sun (2K)', mood: 'Midday' },
  { id: 'syferfontein_18d_clear_puresky', key: 'clear_highveld_2k', name: 'Clear Highveld Blue (2K)', mood: 'Clear Sky' },
  { id: 'studio_small_09', key: 'archviz_studio_2k', name: 'Archviz Softbox Studio (2K)', mood: 'Studio' },
];

const list = [];
for (const h of HDRIS) {
  try {
    const r = await fetch(`https://api.polyhaven.com/files/${h.id}`, { headers: HEADERS });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const files = await r.json();
    const url = files?.hdri?.['2k']?.hdr?.url || files?.hdri?.['1k']?.hdr?.url;
    if (!url) continue;

    const outPath = path.join(HDRI_DIR, `${h.key}.hdr`);
    if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1000) {
      const dr = await fetch(url, { headers: HEADERS });
      if (!dr.ok) throw new Error(`DL ${dr.status}`);
      fs.writeFileSync(outPath, Buffer.from(await dr.arrayBuffer()));
    }

    const thumbUrl = `https://cdn.polyhaven.com/asset_img/thumbs/${h.id}.png?width=320`;
    const thumbPath = path.join(HDRI_DIR, `${h.key}.png`);
    if (!fs.existsSync(thumbPath)) {
      const tr = await fetch(thumbUrl, { headers: HEADERS });
      if (tr.ok) fs.writeFileSync(thumbPath, Buffer.from(await tr.arrayBuffer()));
    }

    list.push({
      id: h.key,
      sourceId: h.id,
      name: h.name,
      mood: h.mood,
      url: `/assets/hdri/${h.key}.hdr`,
      thumb: `/assets/hdri/${h.key}.png`,
    });
    console.log(`2K HDRI OK: ${h.key}.hdr (${(fs.statSync(outPath).size / 1024 / 1024).toFixed(2)} MB)`);
  } catch (e) {
    console.warn(`HDRI skip ${h.id}:`, e.message);
  }
}

fs.writeFileSync(path.join(HDRI_DIR, 'hdri_manifest.json'), JSON.stringify(list, null, 2));
console.log(`HDRI Library ready: ${list.length} 2K HDRIs.`);
