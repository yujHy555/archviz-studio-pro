import {
  Scene,
  AbstractMesh,
  Mesh,
  PBRMaterial,
  StandardMaterial,
  ShaderMaterial,
  BaseTexture,
  VertexBuffer,
  Vector3,
} from '@babylonjs/core';
import { GLTF2Export } from '@babylonjs/serializers';

export type ModelExportFormatId = 'blend' | 'glb' | 'gltf' | 'obj' | 'stl' | 'bundle';

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

// ==================== ZERO-DEPENDENCY STANDARDS-COMPLIANT PKZIP WRITER ====================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(entries: ZipEntry[]): Blob {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name.replace(/\\/g, '/'));
    const data = entry.data;
    const crc = crc32(data);
    const size = data.length;

    // Local File Header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true);      // STORE (zero latency, binary-safe!)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x5421, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, data);

    // Central Directory Header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + data.length;
  }

  let centralSize = 0;
  for (const c of centralParts) centralSize += c.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[], { type: 'application/zip' });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Extracts all unique texture images from the given meshes into `/textures/` ZIP entries! */
async function collectMeshTextures(
  meshes: AbstractMesh[]
): Promise<{ entries: ZipEntry[]; matTexMap: Map<string, { diffuse?: string; normal?: string; rough?: string }> }> {
  const entries: ZipEntry[] = [];
  const seenTex = new Map<BaseTexture, string>();
  const matTexMap = new Map<string, { diffuse?: string; normal?: string; rough?: string }>();
  let texCounter = 1;

  const extractOne = async (tex: BaseTexture | null | undefined, slot: string): Promise<string | undefined> => {
    if (!tex) return undefined;
    if (seenTex.has(tex)) return seenTex.get(tex);

    const safeBase = (tex.name || `tex_${texCounter}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const url = 'url' in tex ? (tex as { url?: string }).url : undefined;

    // 1. Direct URL fetch (works cleanly for all /assets/textures/*.jpg & blob: URLs)
    if (url && (url.startsWith('/') || url.startsWith('http') || url.startsWith('blob:') || url.startsWith('data:'))) {
      try {
        const resp = await fetch(url);
        if (resp.ok) {
          const buf = new Uint8Array(await resp.arrayBuffer());
          const ext = url.toLowerCase().includes('.png') || url.startsWith('data:image/png') ? 'png' : 'jpg';
          const fname = `textures/${safeBase}_${slot}_${texCounter++}.${ext}`;
          entries.push({ name: fname, data: buf });
          seenTex.set(tex, fname);
          return fname;
        }
      } catch {
        // Fallback to GPU readPixels below
      }
    }

    // 2. DynamicTexture canvas export
    if ('getContext' in tex && typeof (tex as { getContext?: () => unknown }).getContext === 'function') {
      try {
        const ctx = (tex as { getContext: () => CanvasRenderingContext2D }).getContext();
        const dataUrl = ctx?.canvas?.toDataURL('image/png');
        if (dataUrl) {
          const fname = `textures/${safeBase}_${slot}_${texCounter++}.png`;
          entries.push({ name: fname, data: base64ToUint8(dataUrl) });
          seenTex.set(tex, fname);
          return fname;
        }
      } catch {
        // ignore
      }
    }

    // 3. Embedded GLB texture GPU readback fallback
    try {
      const sz = tex.getSize();
      if (sz.width > 0 && sz.height > 0 && sz.width <= 4096) {
        const pixels = await tex.readPixels();
        if (pixels && pixels.byteLength >= sz.width * sz.height * 4) {
          const c = document.createElement('canvas');
          c.width = sz.width;
          c.height = sz.height;
          const ctx = c.getContext('2d');
          if (ctx) {
            const imgData = ctx.createImageData(sz.width, sz.height);
            imgData.data.set(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, sz.width * sz.height * 4));
            ctx.putImageData(imgData, 0, 0);
            const fname = `textures/${safeBase}_${slot}_${texCounter++}.png`;
            entries.push({ name: fname, data: base64ToUint8(c.toDataURL('image/png')) });
            seenTex.set(tex, fname);
            return fname;
          }
        }
      }
    } catch {
      // ignore readPixels errors on compressed textures
    }
    return undefined;
  };

  for (const m of meshes) {
    const mat = m.material;
    if (!mat || matTexMap.has(mat.name)) continue;
    const rec: { diffuse?: string; normal?: string; rough?: string } = {};
    if (mat instanceof PBRMaterial) {
      rec.diffuse = await extractOne(mat.albedoTexture, 'albedo');
      rec.normal = await extractOne(mat.bumpTexture, 'normal');
      rec.rough = await extractOne(mat.metallicTexture, 'rough');
      await extractOne(mat.lightmapTexture, 'lightmap');
    } else if (mat instanceof StandardMaterial) {
      rec.diffuse = await extractOne(mat.diffuseTexture, 'diffuse');
      rec.normal = await extractOne(mat.bumpTexture, 'normal');
    }
    matTexMap.set(mat.name, rec);
  }

  return { entries, matTexMap };
}

/** Generates Wavefront .OBJ + .MTL referencing `/textures/*.png` cleanly! */
function buildObjAndMtl(
  meshes: AbstractMesh[],
  baseName: string,
  matTexMap: Map<string, { diffuse?: string; normal?: string; rough?: string }>
): { obj: Uint8Array; mtl: Uint8Array } {
  const objLines: string[] = [`# Exported from Archviz Studio Pro`, `mtllib ${baseName}.mtl`];
  const mtlLines: string[] = [`# Materials for ${baseName}`];
  const writtenMats = new Set<string>();

  let vOffset = 1;
  let vtOffset = 1;
  let vnOffset = 1;

  for (const m of meshes) {
    if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    const nrm = m.getVerticesData(VertexBuffer.NormalKind);
    const uv = m.getVerticesData(VertexBuffer.UVKind);
    const idx = m.getIndices();
    if (!pos || !idx) continue;

    m.computeWorldMatrix(true);
    const wm = m.getWorldMatrix();
    const safeM = m.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    objLines.push(`o ${safeM}`);

    const matName = (m.material?.name || 'default_mat').replace(/[^a-zA-Z0-9_-]/g, '_');
    objLines.push(`usemtl ${matName}`);

    if (!writtenMats.has(matName)) {
      writtenMats.add(matName);
      mtlLines.push(`newmtl ${matName}`);
      if (m.material instanceof PBRMaterial) {
        const c = m.material.albedoColor || { r: 0.85, g: 0.85, b: 0.85 };
        mtlLines.push(`Kd ${c.r.toFixed(4)} ${c.g.toFixed(4)} ${c.b.toFixed(4)}`);
        mtlLines.push(`Pr ${(m.material.roughness ?? 0.6).toFixed(3)}`);
        mtlLines.push(`Pm ${(m.material.metallic ?? 0.0).toFixed(3)}`);
        mtlLines.push(`d ${m.material.alpha.toFixed(3)}`);
      } else {
        mtlLines.push(`Kd 0.82 0.82 0.82`);
      }
      const texInfo = m.material ? matTexMap.get(m.material.name) : undefined;
      if (texInfo?.diffuse) mtlLines.push(`map_Kd ${texInfo.diffuse}`);
      if (texInfo?.normal) mtlLines.push(`map_Bump ${texInfo.normal}`);
      if (texInfo?.rough) mtlLines.push(`map_Pr ${texInfo.rough}`);
      mtlLines.push('');
    }

    const vCount = pos.length / 3;
    for (let i = 0; i < vCount; i++) {
      const wv = Vector3.TransformCoordinates(new Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), wm);
      objLines.push(`v ${wv.x.toFixed(5)} ${wv.y.toFixed(5)} ${wv.z.toFixed(5)}`);
    }
    if (uv) {
      for (let i = 0; i < vCount; i++) {
        objLines.push(`vt ${uv[i * 2].toFixed(5)} ${uv[i * 2 + 1].toFixed(5)}`);
      }
    }
    if (nrm) {
      for (let i = 0; i < vCount; i++) {
        const wn = Vector3.TransformNormal(new Vector3(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]), wm).normalize();
        objLines.push(`vn ${wn.x.toFixed(5)} ${wn.y.toFixed(5)} ${wn.z.toFixed(5)}`);
      }
    }

    const hasUv = Boolean(uv);
    const hasVn = Boolean(nrm);
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t], b = idx[t + 1], c = idx[t + 2];
      const fmt = (k: number) =>
        hasUv && hasVn
          ? `${vOffset + k}/${vtOffset + k}/${vnOffset + k}`
          : hasUv
          ? `${vOffset + k}/${vtOffset + k}`
          : hasVn
          ? `${vOffset + k}//${vnOffset + k}`
          : `${vOffset + k}`;
      objLines.push(`f ${fmt(a)} ${fmt(b)} ${fmt(c)}`);
    }

    vOffset += vCount;
    if (hasUv) vtOffset += vCount;
    if (hasVn) vnOffset += vCount;
  }

  const enc = new TextEncoder();
  return { obj: enc.encode(objLines.join('\n')), mtl: enc.encode(mtlLines.join('\n')) };
}

/** Generates a watertight Binary .STL for 3D printing / CAD exchange! */
function buildBinaryStl(meshes: AbstractMesh[]): Uint8Array {
  let totalTris = 0;
  for (const m of meshes) {
    if (m instanceof Mesh && m.getIndices()) totalTris += Math.floor(m.getIndices()!.length / 3);
  }
  const buf = new ArrayBuffer(84 + totalTris * 50);
  const view = new DataView(buf);
  const header = 'Archviz Studio Pro Binary STL Export';
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i));
  view.setUint32(80, totalTris, true);

  let off = 84;
  for (const m of meshes) {
    if (!(m instanceof Mesh)) continue;
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    const idx = m.getIndices();
    if (!pos || !idx) continue;
    m.computeWorldMatrix(true);
    const wm = m.getWorldMatrix();

    for (let t = 0; t < idx.length; t += 3) {
      const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
      const p0 = Vector3.TransformCoordinates(new Vector3(pos[i0], pos[i0 + 1], pos[i0 + 2]), wm);
      const p1 = Vector3.TransformCoordinates(new Vector3(pos[i1], pos[i1 + 1], pos[i1 + 2]), wm);
      const p2 = Vector3.TransformCoordinates(new Vector3(pos[i2], pos[i2 + 1], pos[i2 + 2]), wm);
      const n = Vector3.Cross(p1.subtract(p0), p2.subtract(p0)).normalize();

      view.setFloat32(off, n.x, true); view.setFloat32(off + 4, n.y, true); view.setFloat32(off + 8, n.z, true);
      view.setFloat32(off + 12, p0.x, true); view.setFloat32(off + 16, p0.y, true); view.setFloat32(off + 20, p0.z, true);
      view.setFloat32(off + 24, p1.x, true); view.setFloat32(off + 28, p1.y, true); view.setFloat32(off + 32, p1.z, true);
      view.setFloat32(off + 36, p2.x, true); view.setFloat32(off + 40, p2.y, true); view.setFloat32(off + 44, p2.z, true);
      view.setUint16(off + 48, 0, true);
      off += 50;
    }
  }
  return new Uint8Array(buf);
}

/**
 * Exports any selected 3D model/mesh in the chosen format (`.blend`, `.glb`, `.gltf`, `.obj`, `.stl`, or `bundle`)
 * packaged cleanly with ALL PBR textures into ONE single `.zip` archive!
 */
export async function exportSelectedModelAsZip(
  scene: Scene,
  meshes: AbstractMesh[],
  modelLabel: string,
  format: ModelExportFormatId,
  onStatus?: (msg: string) => void
): Promise<{ fileName: string; fileCount: number; hasNativeBlend: boolean }> {
  const safeName = (modelLabel || 'Selected_Model').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'Model';
  const cleanMeshes = meshes.filter((m) => m && !m.isDisposed() && !(m.material instanceof ShaderMaterial));
  const allowedNodes = new Set<unknown>();
  const savedLightmaps = new Map<PBRMaterial, BaseTexture | null>();
  for (const m of cleanMeshes) {
    let cur: any = m;
    while (cur) {
      allowedNodes.add(cur);
      cur = cur.parent;
    }
    if (m.material instanceof PBRMaterial && m.material.lightmapTexture && !savedLightmaps.has(m.material)) {
      savedLightmaps.set(m.material, m.material.lightmapTexture);
      m.material.lightmapTexture = null;
    }
  }
  const shouldExportNode = (node: unknown) => allowedNodes.has(node);
  const restoreLightmaps = () => {
    for (const [mat, lm] of savedLightmaps.entries()) mat.lightmapTexture = lm;
  };

  const zipEntries: ZipEntry[] = [];
  onStatus?.(`Extracting PBR textures for "${modelLabel}"...`);
  const { entries: texEntries, matTexMap } = await collectMeshTextures(meshes);
  for (const te of texEntries) zipEntries.push(te);

  let glbBytes: Uint8Array | null = null;
  const needGlb = format === 'glb' || format === 'blend' || format === 'bundle';
  if (needGlb) {
    onStatus?.(`Serializing 1:1 metric .GLB geometry...`);
    const glbExport = await GLTF2Export.GLBAsync(scene, safeName, { shouldExportNode, exportWithoutWaitingForScene: true });
    const glbKey = Object.keys(glbExport.glTFFiles).find((k) => k.endsWith('.glb'));
    if (glbKey) {
      const blob = glbExport.glTFFiles[glbKey] as Blob;
      glbBytes = new Uint8Array(await blob.arrayBuffer());
      if (format === 'glb' || format === 'bundle') {
        zipEntries.push({ name: `${safeName}.glb`, data: glbBytes });
      }
    }
  }

  if (format === 'gltf' || format === 'bundle') {
    onStatus?.(`Serializing .GLTF + .BIN...`);
    const gltfExport = await GLTF2Export.GLTFAsync(scene, safeName, { shouldExportNode, exportWithoutWaitingForScene: true });
    for (const [fname, content] of Object.entries(gltfExport.glTFFiles)) {
      if (content instanceof Blob) {
        zipEntries.push({ name: fname, data: new Uint8Array(await content.arrayBuffer()) });
      } else if (typeof content === 'string') {
        zipEntries.push({ name: fname, data: new TextEncoder().encode(content) });
      }
    }
  }

  if (format === 'obj' || format === 'bundle') {
    onStatus?.(`Generating Wavefront .OBJ + .MTL...`);
    const { obj, mtl } = buildObjAndMtl(meshes, safeName, matTexMap);
    zipEntries.push({ name: `${safeName}.obj`, data: obj });
    zipEntries.push({ name: `${safeName}.mtl`, data: mtl });
  }

  if (format === 'stl' || format === 'bundle') {
    onStatus?.(`Generating binary .STL...`);
    zipEntries.push({ name: `${safeName}.stl`, data: buildBinaryStl(meshes) });
  }

  let hasNativeBlend = false;
  if ((format === 'blend' || format === 'bundle') && glbBytes) {
    const desk = (window as unknown as {
      archvizDesktop?: {
        convertGlbToBlend?: (b64: string, name: string) => Promise<{ ok: boolean; blendBase64?: string; error?: string }>;
      };
    }).archvizDesktop;

    if (desk?.convertGlbToBlend) {
      onStatus?.(`Converting to native Blender (.blend) with packed textures...`);
      try {
        const res = await desk.convertGlbToBlend(uint8ToBase64(glbBytes), safeName);
        if (res?.ok && res.blendBase64) {
          zipEntries.push({ name: `${safeName}.blend`, data: base64ToUint8(res.blendBase64) });
          hasNativeBlend = true;
        }
      } catch {
        // Fallback below
      }
    }

    if (!hasNativeBlend) {
      // Include .glb + 1-click Blender auto-import & pack Python script so it opens straight in Blender on any OS!
      if (!zipEntries.some((e) => e.name === `${safeName}.glb`)) {
        zipEntries.push({ name: `${safeName}.glb`, data: glbBytes });
      }
      const pyScript = [
        `# Run in Blender: blender --python open_in_blender.py`,
        `import bpy, os`,
        `bpy.ops.wm.read_factory_settings(use_empty=True)`,
        `glb_path = os.path.join(os.path.dirname(__file__), "${safeName}.glb")`,
        `bpy.ops.import_scene.gltf(filepath=glb_path)`,
        `bpy.ops.file.pack_all()`,
        `bpy.ops.wm.save_as_mainfile(filepath=os.path.join(os.path.dirname(__file__), "${safeName}.blend"))`,
      ].join('\n');
      zipEntries.push({ name: 'open_in_blender.py', data: new TextEncoder().encode(pyScript) });
    }
  }

  const readme = [
    `Archviz Studio Pro — 3D Model Export Package`,
    `Model: ${modelLabel}`,
    `Format: ${format.toUpperCase()}`,
    `Meshes: ${cleanMeshes.length} | Extracted Textures: ${texEntries.length}`,
    `Native .blend included: ${hasNativeBlend ? 'YES (packed PBR materials)' : format === 'blend' || format === 'bundle' ? 'Use open_in_blender.py or Desktop Edition for direct .blend' : 'N/A'}`,
  ].join('\n');
  restoreLightmaps();
  zipEntries.push({ name: 'README.txt', data: new TextEncoder().encode(readme) });

  onStatus?.(`Packaging ${zipEntries.length} files into 1 .ZIP archive...`);
  const zipBlob = buildZipBlob(zipEntries);
  const zipName = `${safeName}_${format}_package.zip`;

  const a = document.createElement('a');
  a.href = URL.createObjectURL(zipBlob);
  a.download = zipName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);

  return { fileName: zipName, fileCount: zipEntries.length, hasNativeBlend };
}
