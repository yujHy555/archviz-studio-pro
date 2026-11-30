import {
  Scene,
  Mesh,
  VertexData,
  TransformNode,
  Matrix,
  Vector3,
  PBRMaterial,
  Color3,
  ShadowGenerator,
  AbstractMesh,
} from '@babylonjs/core';

export interface ColladaImportResult {
  root: TransformNode;
  meshes: AbstractMesh[];
  widthM: number;
  depthM: number;
  heightM: number;
}

function parseFloatArray(text: string | null | undefined): number[] {
  if (!text) return [];
  const parts = text.trim().split(/\s+/);
  const out: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const v = parseFloat(parts[i]);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

function parseIntArray(text: string | null | undefined): number[] {
  if (!text) return [];
  const parts = text.trim().split(/\s+/);
  const out: number[] = [];
  for (let i = 0; i < parts.length; i++) {
    const v = parseInt(parts[i], 10);
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

/**
 * Pure-TypeScript Collada (.DAE 1.4 / 1.5) 3D Importer for Archviz Studio Pro:
 * - Reads SketchUp, Blender, Archicad & Revit .DAE exports 100% offline with zero crashes
 * - Automatically handles <unit meter="..."> real-world scaling & Z_UP -> Babylon Y_UP conversion
 * - Supports <triangles>, <polylist>, <polygons> (auto fan-triangulation), normals, UVs, scene hierarchy & PBR materials!
 */
export async function importColladaFile(
  file: File,
  scene: Scene,
  shadowGen: ShadowGenerator
): Promise<ColladaImportResult> {
  const xmlText = await file.text();
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error(`Invalid Collada (.DAE) XML in "${file.name}".`);
  }

  // 1. Read real-world metric unit & up-axis (SketchUp exports inches + Z_UP by default!)
  const unitEl = doc.querySelector('asset > unit');
  const unitMeter = Math.max(0.0001, parseFloat(unitEl?.getAttribute('meter') || '1') || 1);
  const upAxis = (doc.querySelector('asset > up_axis')?.textContent || 'Y_UP').trim().toUpperCase();

  // 2. Parse <library_effects> & <library_materials> into PBRMaterials
  const effectColors = new Map<string, Color3>();
  doc.querySelectorAll('library_effects > effect').forEach((eff) => {
    const id = eff.getAttribute('id');
    if (!id) return;
    const diffCol = eff.querySelector('diffuse > color')?.textContent;
    if (diffCol) {
      const c = parseFloatArray(diffCol);
      if (c.length >= 3) {
        effectColors.set(id, new Color3(Math.min(1, c[0]), Math.min(1, c[1]), Math.min(1, c[2])));
      }
    }
  });

  const materialMap = new Map<string, PBRMaterial>();
  const getOrMakeMat = (matId: string): PBRMaterial => {
    const existing = materialMap.get(matId);
    if (existing) return existing;
    const mat = new PBRMaterial(`DAE_Mat_${matId}_${Date.now()}`, scene);
    mat.albedoColor = new Color3(0.78, 0.77, 0.75);
    mat.roughness = 0.72;
    mat.metallic = 0.05;
    mat.backFaceCulling = false;
    materialMap.set(matId, mat);
    return mat;
  };

  doc.querySelectorAll('library_materials > material').forEach((mEl) => {
    const id = mEl.getAttribute('id') || mEl.getAttribute('name');
    if (!id) return;
    const effUrl = (mEl.querySelector('instance_effect')?.getAttribute('url') || '').replace(/^#/, '');
    const mat = getOrMakeMat(id);
    const col = effectColors.get(effUrl);
    if (col) mat.albedoColor = col;
  });

  // 3. Parse <library_geometries> into reusable primitive descriptors
  interface ParsedPrimitive {
    positions: number[];
    normals: number[];
    uvs: number[];
    indices: number[];
    materialSymbol: string;
  }
  const geoMap = new Map<string, ParsedPrimitive[]>();

  doc.querySelectorAll('library_geometries > geometry').forEach((geoEl) => {
    const geoId = geoEl.getAttribute('id');
    if (!geoId) return;
    const meshEl = geoEl.querySelector('mesh');
    if (!meshEl) return;

    const sources = new Map<string, { data: number[]; stride: number }>();
    meshEl.querySelectorAll(':scope > source').forEach((src) => {
      const sid = src.getAttribute('id');
      if (!sid) return;
      const fa = src.querySelector('float_array');
      const acc = src.querySelector('technique_common > accessor');
      const stride = parseInt(acc?.getAttribute('stride') || '3', 10) || 3;
      sources.set(sid, { data: parseFloatArray(fa?.textContent), stride });
    });

    // Map <vertices id="..."> -> underlying POSITION source id
    const verticesMap = new Map<string, string>();
    meshEl.querySelectorAll(':scope > vertices').forEach((vEl) => {
      const vid = vEl.getAttribute('id');
      const posInp = vEl.querySelector('input[semantic="POSITION"]');
      const srcId = (posInp?.getAttribute('source') || '').replace(/^#/, '');
      if (vid && srcId) verticesMap.set(vid, srcId);
    });

    const prims: ParsedPrimitive[] = [];
    const primNodes = meshEl.querySelectorAll(':scope > triangles, :scope > polylist, :scope > polygons');
    primNodes.forEach((pEl) => {
      const tag = pEl.tagName.toLowerCase();
      const matSym = pEl.getAttribute('material') || 'default';
      const inputs = Array.from(pEl.querySelectorAll(':scope > input'));
      let maxOffset = 0;
      let posOff = -1, posSrcId = '';
      let normOff = -1, normSrcId = '';
      let uvOff = -1, uvSrcId = '';

      for (const inp of inputs) {
        const sem = (inp.getAttribute('semantic') || '').toUpperCase();
        const off = parseInt(inp.getAttribute('offset') || '0', 10) || 0;
        const srcRef = (inp.getAttribute('source') || '').replace(/^#/, '');
        if (off > maxOffset) maxOffset = off;
        if (sem === 'VERTEX') {
          posOff = off;
          posSrcId = verticesMap.get(srcRef) || srcRef;
        } else if (sem === 'POSITION' && posOff < 0) {
          posOff = off;
          posSrcId = srcRef;
        } else if (sem === 'NORMAL' && normOff < 0) {
          normOff = off;
          normSrcId = srcRef;
        } else if (sem === 'TEXCOORD' && uvOff < 0) {
          uvOff = off;
          uvSrcId = srcRef;
        }
      }

      const posSrc = sources.get(posSrcId);
      if (!posSrc || posSrc.data.length < 9) return;
      const normSrc = normOff >= 0 ? sources.get(normSrcId) : undefined;
      const uvSrc = uvOff >= 0 ? sources.get(uvSrcId) : undefined;
      const stride = maxOffset + 1;

      const outPos: number[] = [];
      const outNorm: number[] = [];
      const outUv: number[] = [];
      const outIdx: number[] = [];

      const pushVert = (pIndices: number[], baseIdx: number) => {
        const pi = pIndices[baseIdx + posOff] * posSrc.stride;
        outPos.push(
          (posSrc.data[pi] || 0) * unitMeter,
          (posSrc.data[pi + 1] || 0) * unitMeter,
          (posSrc.data[pi + 2] || 0) * unitMeter
        );
        if (normSrc && normOff >= 0) {
          const ni = pIndices[baseIdx + normOff] * normSrc.stride;
          outNorm.push(normSrc.data[ni] || 0, normSrc.data[ni + 1] || 1, normSrc.data[ni + 2] || 0);
        }
        if (uvSrc && uvOff >= 0) {
          const ui = pIndices[baseIdx + uvOff] * uvSrc.stride;
          outUv.push(uvSrc.data[ui] || 0, uvSrc.data[ui + 1] || 0);
        }
        return outPos.length / 3 - 1;
      };

      if (tag === 'triangles') {
        const pArr = parseIntArray(pEl.querySelector(':scope > p')?.textContent);
        const triVerts = Math.floor(pArr.length / stride);
        for (let t = 0; t + 2 < triVerts; t += 3) {
          const i0 = pushVert(pArr, t * stride);
          const i1 = pushVert(pArr, (t + 1) * stride);
          const i2 = pushVert(pArr, (t + 2) * stride);
          outIdx.push(i0, i1, i2);
        }
      } else if (tag === 'polylist') {
        const vcount = parseIntArray(pEl.querySelector(':scope > vcount')?.textContent);
        const pArr = parseIntArray(pEl.querySelector(':scope > p')?.textContent);
        let cursor = 0;
        for (const vc of vcount) {
          if (vc < 3) { cursor += vc * stride; continue; }
          const polyV: number[] = [];
          for (let k = 0; k < vc; k++) {
            polyV.push(pushVert(pArr, (cursor + k) * stride));
          }
          cursor += vc;
          for (let k = 1; k + 1 < polyV.length; k++) {
            outIdx.push(polyV[0], polyV[k], polyV[k + 1]);
          }
        }
      } else {
        // <polygons> with multiple <p> elements
        pEl.querySelectorAll(':scope > p').forEach((pNode) => {
          const pArr = parseIntArray(pNode.textContent);
          const vc = Math.floor(pArr.length / stride);
          if (vc < 3) return;
          const polyV: number[] = [];
          for (let k = 0; k < vc; k++) polyV.push(pushVert(pArr, k * stride));
          for (let k = 1; k + 1 < polyV.length; k++) outIdx.push(polyV[0], polyV[k], polyV[k + 1]);
        });
      }

      if (outIdx.length >= 3) {
        if (outNorm.length !== outPos.length) {
          const computed: number[] = [];
          VertexData.ComputeNormals(outPos, outIdx, computed);
          prims.push({ positions: outPos, normals: computed, uvs: outUv, indices: outIdx, materialSymbol: matSym });
        } else {
          prims.push({ positions: outPos, normals: outNorm, uvs: outUv, indices: outIdx, materialSymbol: matSym });
        }
      }
    });

    if (prims.length > 0) geoMap.set(geoId, prims);
  });

  // 4. Traverse <library_visual_scenes> to instantiate meshes with world transforms!
  const cleanName = file.name.replace(/\.dae$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'ColladaModel';
  const root = new TransformNode(`DAE_Root_${cleanName}_${Date.now()}`, scene);
  const createdMeshes: AbstractMesh[] = [];
  let meshCounter = 0;

  const computeNodeLocalMatrix = (nodeEl: Element): Matrix => {
    let m = Matrix.Identity();
    for (const child of Array.from(nodeEl.children)) {
      const t = child.tagName.toLowerCase();
      if (t === 'matrix') {
        const vals = parseFloatArray(child.textContent);
        if (vals.length === 16) {
          // Collada matrices are row-major column-vector; transpose for Babylon row-vector convention!
          const cm = Matrix.FromArray([
            vals[0], vals[4], vals[8], vals[12],
            vals[1], vals[5], vals[9], vals[13],
            vals[2], vals[6], vals[10], vals[14],
            vals[3] * unitMeter, vals[7] * unitMeter, vals[11] * unitMeter, vals[15],
          ]);
          m = cm.multiply(m);
        }
      } else if (t === 'translate') {
        const v = parseFloatArray(child.textContent);
        if (v.length >= 3) {
          m = Matrix.Translation(v[0] * unitMeter, v[1] * unitMeter, v[2] * unitMeter).multiply(m);
        }
      } else if (t === 'scale') {
        const v = parseFloatArray(child.textContent);
        if (v.length >= 3) m = Matrix.Scaling(v[0], v[1], v[2]).multiply(m);
      } else if (t === 'rotate') {
        const v = parseFloatArray(child.textContent);
        if (v.length >= 4) {
          m = Matrix.RotationAxis(new Vector3(v[0], v[1], v[2]), (v[3] * Math.PI) / 180).multiply(m);
        }
      }
    }
    return m;
  };

  const visitNode = (nodeEl: Element, parentWorld: Matrix) => {
    const localM = computeNodeLocalMatrix(nodeEl);
    const worldM = localM.multiply(parentWorld);

    nodeEl.querySelectorAll(':scope > instance_geometry').forEach((ig) => {
      const gUrl = (ig.getAttribute('url') || '').replace(/^#/, '');
      const prims = geoMap.get(gUrl);
      if (!prims) return;

      // Resolve material symbol bindings for this instance
      const symToMat = new Map<string, string>();
      ig.querySelectorAll('instance_material').forEach((im) => {
        const sym = im.getAttribute('symbol');
        const tgt = (im.getAttribute('target') || '').replace(/^#/, '');
        if (sym && tgt) symToMat.set(sym, tgt);
      });

      for (const p of prims) {
        const mesh = new Mesh(`${cleanName}_DAE_${meshCounter++}`, scene);
        const vd = new VertexData();
        vd.positions = p.positions;
        vd.normals = p.normals;
        vd.indices = p.indices;
        if (p.uvs.length === (p.positions.length / 3) * 2) vd.uvs = p.uvs;
        vd.transform(worldM);
        vd.applyToMesh(mesh, false);

        const targetMatId = symToMat.get(p.materialSymbol) || p.materialSymbol;
        mesh.material = getOrMakeMat(targetMatId);
        mesh.parent = root;
        mesh.receiveShadows = true;
        mesh.checkCollisions = true;
        mesh.isPickable = true;
        shadowGen.addShadowCaster(mesh, false);
        createdMeshes.push(mesh);
      }
    });

    nodeEl.querySelectorAll(':scope > node').forEach((child) => visitNode(child, worldM));
  };

  const visualScene = doc.querySelector('library_visual_scenes > visual_scene');
  if (visualScene) {
    visualScene.querySelectorAll(':scope > node').forEach((n) => visitNode(n, Matrix.Identity()));
  }

  // Fallback: if visual_scene had no instance_geometry, instantiate all geometries directly
  if (createdMeshes.length === 0) {
    for (const [gid, prims] of geoMap.entries()) {
      for (const p of prims) {
        const mesh = new Mesh(`${cleanName}_${gid}_${meshCounter++}`, scene);
        const vd = new VertexData();
        vd.positions = p.positions;
        vd.normals = p.normals;
        vd.indices = p.indices;
        if (p.uvs.length === (p.positions.length / 3) * 2) vd.uvs = p.uvs;
        vd.applyToMesh(mesh, false);
        mesh.material = getOrMakeMat(p.materialSymbol);
        mesh.parent = root;
        mesh.receiveShadows = true;
        mesh.checkCollisions = true;
        shadowGen.addShadowCaster(mesh, false);
        createdMeshes.push(mesh);
      }
    }
  }

  if (createdMeshes.length === 0) {
    root.dispose();
    throw new Error(`No 3D mesh geometry found inside Collada file "${file.name}".`);
  }

  // Convert SketchUp / Blender Z_UP -> Babylon Y_UP cleanly!
  if (upAxis === 'Z_UP') {
    root.rotation.x = -Math.PI * 0.5;
  }

  // Center XZ at origin and rest bottom cleanly on Y = 0
  root.computeWorldMatrix(true);
  for (const m of createdMeshes) m.computeWorldMatrix(true);
  const bounds = root.getHierarchyBoundingVectors(true);
  const cx = (bounds.min.x + bounds.max.x) * 0.5;
  const cz = (bounds.min.z + bounds.max.z) * 0.5;
  root.position.set(-cx, -bounds.min.y, -cz);
  root.computeWorldMatrix(true);

  return {
    root,
    meshes: createdMeshes,
    widthM: Math.max(0.5, bounds.max.x - bounds.min.x),
    depthM: Math.max(0.5, bounds.max.z - bounds.min.z),
    heightM: Math.max(0.5, bounds.max.y - bounds.min.y),
  };
}
