import {
  Scene,
  AbstractMesh,
  Mesh,
  PBRMaterial,
  MaterialPluginBase,
  MaterialDefines,
  UniformBuffer,
  ShaderLanguage,
  VertexBuffer,
  Vector3,
} from '@babylonjs/core';

export type SmartEdgeProfile = 'round' | 'chamfer' | 'soft_pill' | 'crisp';

export interface SuperDuperSmartEdgeParams {
  enabled: boolean;
  radiusMm: number;         // 2..120 mm (exact physical world-space bevel radius!)
  strength: number;         // 0..1 (normal blend intensity)
  profile: SmartEdgeProfile;
  angleThresholdDeg: number; // 15..80 deg (dihedral angle threshold for hard edges)
  edgeSpecular: number;     // 0..1.5 (bevel catchlight sheen)
  edgeWear: number;         // 0..1.0 (subtle architectural edge highlight/wear)
}

/**
 * Triple-AAA WebGPU (WGSL) + WebGL2 (GLSL) Round-Edge / Smart Bevel MaterialPluginBase:
 * - Zero geometry destruction: uses exact per-triangle perpendicular hard-edge distances (meters)
 *   + corner-averaged smooth normals to bend PBR lighting smoothly around 90° architectural corners!
 */
export class SuperDuperSmartEdgePlugin extends MaterialPluginBase {
  public isEnabled = true;
  public radiusM = 0.018;
  public strength = 0.92;
  public profileExp = 1.0;
  public edgeSpecular = 0.45;
  public edgeWear = 0.08;

  constructor(material: PBRMaterial) {
    super(material, 'SuperDuperSmartEdge', 190, { SD_SMART_EDGE: true });
    this._enable(true);
  }

  public override isCompatible(shaderLanguage: ShaderLanguage): boolean {
    return shaderLanguage === ShaderLanguage.GLSL || shaderLanguage === ShaderLanguage.WGSL;
  }

  public override prepareDefines(defines: MaterialDefines): void {
    defines['SD_SMART_EDGE'] = this.isEnabled;
  }

  public override getClassName(): string {
    return 'SuperDuperSmartEdgePlugin';
  }

  public override getAttributes(attributes: string[]): void {
    if (!this.isEnabled) return;
    attributes.push('smartEdgeN', 'smartEdgeD');
  }

  public override getUniforms(shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL): {
    ubo: Array<{ name: string; size: number; type: string }>;
    fragment?: string;
  } {
    if (shaderLanguage === ShaderLanguage.WGSL) {
      return {
        ubo: [
          { name: 'uSmartEdgeA', size: 4, type: 'vec4' },
          { name: 'uSmartEdgeB', size: 4, type: 'vec4' },
        ],
      };
    }
    return {
      ubo: [
        { name: 'uSmartEdgeA', size: 4, type: 'vec4' },
        { name: 'uSmartEdgeB', size: 4, type: 'vec4' },
      ],
      fragment: `
        #ifdef SD_SMART_EDGE
          uniform vec4 uSmartEdgeA; // x: radiusM, y: strength, z: profileExp, w: edgeSpecular
          uniform vec4 uSmartEdgeB; // x: edgeWear
        #endif
      `,
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    if (!this.isEnabled) return;
    uniformBuffer.updateFloat4('uSmartEdgeA', this.radiusM, this.strength, this.profileExp, this.edgeSpecular);
    uniformBuffer.updateFloat4('uSmartEdgeB', this.edgeWear, 0, 0, 0);
  }

  public override getCustomCode(
    shaderType: string,
    shaderLanguage: ShaderLanguage = ShaderLanguage.GLSL
  ): { [pointName: string]: string } | null {
    if (shaderLanguage === ShaderLanguage.WGSL) {
      if (shaderType === 'vertex') {
        return {
          CUSTOM_VERTEX_DEFINITIONS: `
            #ifdef SD_SMART_EDGE
              attribute smartEdgeN: vec3f;
              attribute smartEdgeD: vec3f;
              varying vSmartEdgeNW: vec3f;
              varying vSmartEdgeD: vec3f;
            #endif
          `,
          CUSTOM_VERTEX_MAIN_END: `
            #ifdef SD_SMART_EDGE
              let seMat3: mat3x3f = mat3x3f(finalWorld[0].xyz, finalWorld[1].xyz, finalWorld[2].xyz);
              vertexOutputs.vSmartEdgeNW = normalize(seMat3 * vertexInputs.smartEdgeN);
              vertexOutputs.vSmartEdgeD = vertexInputs.smartEdgeD;
            #endif
          `,
        };
      }
      if (shaderType === 'fragment') {
        return {
          CUSTOM_FRAGMENT_DEFINITIONS: `
            #ifdef SD_SMART_EDGE
              varying vSmartEdgeNW: vec3f;
              varying vSmartEdgeD: vec3f;
            #endif
          `,
          CUSTOM_FRAGMENT_UPDATE_NORMAL: `
            #ifdef SD_SMART_EDGE
              {
                let seMinD: f32 = min(fragmentInputs.vSmartEdgeD.x, min(fragmentInputs.vSmartEdgeD.y, fragmentInputs.vSmartEdgeD.z));
                let seRad: f32 = max(0.001, uniforms.uSmartEdgeA.x);
                let seRaw: f32 = clamp(1.0 - seMinD / seRad, 0.0, 1.0);
                let seSmooth: f32 = seRaw * seRaw * (3.0 - 2.0 * seRaw);
                let seFactor: f32 = pow(seSmooth, max(0.35, uniforms.uSmartEdgeA.z)) * uniforms.uSmartEdgeA.y;
                if (seFactor > 0.001) {
                  let seTargetN: vec3f = normalize(fragmentInputs.vSmartEdgeNW);
                  normalW = normalize(mix(normalW, seTargetN, seFactor));
                }
              }
            #endif
          `,
          CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
            #ifdef SD_SMART_EDGE
              {
                let seMinD2: f32 = min(fragmentInputs.vSmartEdgeD.x, min(fragmentInputs.vSmartEdgeD.y, fragmentInputs.vSmartEdgeD.z));
                let seRad2: f32 = max(0.001, uniforms.uSmartEdgeA.x);
                let seRaw2: f32 = clamp(1.0 - seMinD2 / seRad2, 0.0, 1.0);
                let seBand: f32 = seRaw2 * seRaw2 * (3.0 - 2.0 * seRaw2) * uniforms.uSmartEdgeA.y;
                if (seBand > 0.002) {
                  let seV: vec3f = normalize(viewDirectionW);
                  let seN: vec3f = normalize(normalW);
                  let seRim: f32 = pow(clamp(1.0 - abs(dot(seN, seV)), 0.0, 1.0), 2.2);
                  let seGlint: f32 = (0.14 + 0.86 * seRim) * seBand * uniforms.uSmartEdgeA.w * 0.28;
                  let seWearAdd: f32 = seBand * uniforms.uSmartEdgeB.x * 0.16;
                  finalColor = vec4f(finalColor.rgb + vec3f(seGlint + seWearAdd), finalColor.a);
                }
              }
            #endif
          `,
        };
      }
      return null;
    }

    // GLSL (WebGL2)
    if (shaderType === 'vertex') {
      return {
        CUSTOM_VERTEX_DEFINITIONS: `
          #ifdef SD_SMART_EDGE
            attribute vec3 smartEdgeN;
            attribute vec3 smartEdgeD;
            varying vec3 vSmartEdgeNW;
            varying vec3 vSmartEdgeD;
          #endif
        `,
        CUSTOM_VERTEX_MAIN_END: `
          #ifdef SD_SMART_EDGE
            vSmartEdgeNW = normalize(mat3(finalWorld) * smartEdgeN);
            vSmartEdgeD = smartEdgeD;
          #endif
        `,
      };
    }
    if (shaderType === 'fragment') {
      return {
        CUSTOM_FRAGMENT_DEFINITIONS: `
          #ifdef SD_SMART_EDGE
            varying vec3 vSmartEdgeNW;
            varying vec3 vSmartEdgeD;
          #endif
        `,
        CUSTOM_FRAGMENT_UPDATE_NORMAL: `
          #ifdef SD_SMART_EDGE
            {
              float seMinD = min(vSmartEdgeD.x, min(vSmartEdgeD.y, vSmartEdgeD.z));
              float seRad = max(0.001, uSmartEdgeA.x);
              float seRaw = clamp(1.0 - seMinD / seRad, 0.0, 1.0);
              float seSmooth = seRaw * seRaw * (3.0 - 2.0 * seRaw);
              float seFactor = pow(seSmooth, max(0.35, uSmartEdgeA.z)) * uSmartEdgeA.y;
              if (seFactor > 0.001) {
                normalW = normalize(mix(normalW, normalize(vSmartEdgeNW), seFactor));
              }
            }
          #endif
        `,
        CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
          #ifdef SD_SMART_EDGE
            {
              float seMinD2 = min(vSmartEdgeD.x, min(vSmartEdgeD.y, vSmartEdgeD.z));
              float seRad2 = max(0.001, uSmartEdgeA.x);
              float seRaw2 = clamp(1.0 - seMinD2 / seRad2, 0.0, 1.0);
              float seBand = seRaw2 * seRaw2 * (3.0 - 2.0 * seRaw2) * uSmartEdgeA.y;
              if (seBand > 0.002) {
                vec3 seV = normalize(viewDirectionW);
                vec3 seN = normalize(normalW);
                float seRim = pow(clamp(1.0 - abs(dot(seN, seV)), 0.0, 1.0), 2.2);
                float seGlint = (0.14 + 0.86 * seRim) * seBand * uSmartEdgeA.w * 0.28;
                float seWearAdd = seBand * uSmartEdgeB.x * 0.16;
                finalColor.rgb += vec3(seGlint + seWearAdd);
              }
            }
          #endif
        `,
      };
    }
    return null;
  }
}

interface SmartEdgeRecord {
  mesh: Mesh;
  plugin: SuperDuperSmartEdgePlugin;
  params: SuperDuperSmartEdgeParams;
  bakedAngleDeg: number;
}

/**
 * Super Duper Smart Edge System:
 * - Analyzes any hard-edged mesh topology in milliseconds, computes exact per-triangle
 *   perpendicular distances in meters to hard architectural edges + corner-averaged smooth normals,
 *   and attaches a WebGPU + WebGL2 MaterialPluginBase to its PBRMaterial.
 * - Exposes ALL controls in BOTH a Draggable Zero-Blur Radial Pie Menu AND the Right-Hand Inspector!
 */
export class SuperDuperSmartEdgeSystem {
  private scene: Scene;
  private records = new WeakMap<AbstractMesh, SmartEdgeRecord>();
  private recordByName = new Map<string, SmartEdgeRecord>();
  private pieEl: HTMLDivElement | null = null;
  private piePos = { x: 0, y: 0, initialized: false };

  public onChanged?: (mesh: AbstractMesh) => void;

  constructor(scene: Scene) {
    this.scene = scene;
  }

  public getRecord(mesh: AbstractMesh | null): SmartEdgeRecord | null {
    if (!mesh) return null;
    return this.records.get(mesh) || this.recordByName.get(mesh.name) || null;
  }

  public hasSmartEdge(mesh: AbstractMesh | null): boolean {
    return Boolean(this.getRecord(mesh));
  }

  private profileToExp(profile: SmartEdgeProfile): number {
    switch (profile) {
      case 'chamfer':
        return 1.65;
      case 'soft_pill':
        return 0.62;
      case 'crisp':
        return 2.35;
      case 'round':
      default:
        return 1.0;
    }
  }

  /**
   * Computes exact world-scaled perpendicular hard-edge distances & corner-averaged smooth normals
   * on every triangle of `mesh` and uploads them as `smartEdgeN` & `smartEdgeD` VertexBuffers.
   */
  private bakeSmartEdgeBuffers(mesh: Mesh, angleThresholdDeg: number): void {
    // Un-index once so every triangle owns 3 independent vertices for exact barycentric edge distances!
    if (mesh.getIndices() && mesh.getTotalIndices() > 0 && mesh.getTotalVertices() !== mesh.getTotalIndices()) {
      mesh.convertToUnIndexedMesh();
    }

    const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!pos || pos.length < 9) return;

    mesh.computeWorldMatrix(true);
    const sx = Math.abs(mesh.scaling.x) || 1;
    const sy = Math.abs(mesh.scaling.y) || 1;
    const sz = Math.abs(mesh.scaling.z) || 1;

    const vertCount = pos.length / 3;
    const triCount = Math.floor(vertCount / 3);
    const cosThresh = Math.cos((angleThresholdDeg * Math.PI) / 180);

    // 1. Spatial vertex hash (1mm precision) to weld split corners across hard edges
    const posKey = (idx: number): string => {
      const x = Math.round(pos[idx * 3] * 1000);
      const y = Math.round(pos[idx * 3 + 1] * 1000);
      const z = Math.round(pos[idx * 3 + 2] * 1000);
      return `${x},${y},${z}`;
    };

    const edgeKey = (ka: string, kb: string): string => (ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`);

    const cornerNormals = new Map<string, Vector3>();
    const edgeFaceNormals = new Map<string, Vector3[]>();
    const triNormals: Vector3[] = new Array(triCount);
    const triKeys: [string, string, string][] = new Array(triCount);

    const p0 = new Vector3();
    const p1 = new Vector3();
    const p2 = new Vector3();
    const e1 = new Vector3();
    const e2 = new Vector3();

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      p0.set(pos[i0 * 3] * sx, pos[i0 * 3 + 1] * sy, pos[i0 * 3 + 2] * sz);
      p1.set(pos[i1 * 3] * sx, pos[i1 * 3 + 1] * sy, pos[i1 * 3 + 2] * sz);
      p2.set(pos[i2 * 3] * sx, pos[i2 * 3 + 1] * sy, pos[i2 * 3 + 2] * sz);
      p1.subtractToRef(p0, e1);
      p2.subtractToRef(p0, e2);
      const cross = Vector3.Cross(e1, e2);
      const area2 = cross.length();
      const nf = area2 > 1e-9 ? cross.scale(1 / area2) : new Vector3(0, 1, 0);
      triNormals[t] = nf;

      const k0 = posKey(i0);
      const k1 = posKey(i1);
      const k2 = posKey(i2);
      triKeys[t] = [k0, k1, k2];

      // Accumulate area-weighted smooth normal at each spatial corner
      const weighted = nf.scale(Math.max(0.0001, area2));
      for (const k of [k0, k1, k2]) {
        const acc = cornerNormals.get(k);
        if (acc) acc.addInPlace(weighted);
        else cornerNormals.set(k, weighted.clone());
      }

      // Register triangle normal on all 3 undirected spatial edges
      for (const ek of [edgeKey(k1, k2), edgeKey(k2, k0), edgeKey(k0, k1)]) {
        let list = edgeFaceNormals.get(ek);
        if (!list) {
          list = [];
          edgeFaceNormals.set(ek, list);
        }
        if (list.length < 4) list.push(nf);
      }
    }

    // Normalize accumulated smooth corner normals
    for (const n of cornerNormals.values()) {
      if (n.lengthSquared() > 1e-8) n.normalize();
      else n.set(0, 1, 0);
    }

    const isHardEdge = (ek: string, nf: Vector3): boolean => {
      const list = edgeFaceNormals.get(ek);
      if (!list || list.length < 2) return false;
      for (const other of list) {
        if (Vector3.Dot(nf, other) < cosThresh) return true;
      }
      return false;
    };

    const outN = new Float32Array(vertCount * 3);
    const outD = new Float32Array(vertCount * 3);
    const FAR = 999.0;

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const [k0, k1, k2] = triKeys[t];
      const nf = triNormals[t];

      // Write smooth corner normals
      const n0 = cornerNormals.get(k0) || nf;
      const n1 = cornerNormals.get(k1) || nf;
      const n2 = cornerNormals.get(k2) || nf;
      outN[i0 * 3] = n0.x; outN[i0 * 3 + 1] = n0.y; outN[i0 * 3 + 2] = n0.z;
      outN[i1 * 3] = n1.x; outN[i1 * 3 + 1] = n1.y; outN[i1 * 3 + 2] = n1.z;
      outN[i2 * 3] = n2.x; outN[i2 * 3 + 1] = n2.y; outN[i2 * 3 + 2] = n2.z;

      // Exact world-scaled perpendicular altitudes h0 (to e12), h1 (to e20), h2 (to e01)
      p0.set(pos[i0 * 3] * sx, pos[i0 * 3 + 1] * sy, pos[i0 * 3 + 2] * sz);
      p1.set(pos[i1 * 3] * sx, pos[i1 * 3 + 1] * sy, pos[i1 * 3 + 2] * sz);
      p2.set(pos[i2 * 3] * sx, pos[i2 * 3 + 1] * sy, pos[i2 * 3 + 2] * sz);
      const area2 = Vector3.Cross(p1.subtract(p0), p2.subtract(p0)).length();
      const l12 = Vector3.Distance(p1, p2);
      const l20 = Vector3.Distance(p2, p0);
      const l01 = Vector3.Distance(p0, p1);
      const h0 = l12 > 1e-5 ? area2 / l12 : FAR;
      const h1 = l20 > 1e-5 ? area2 / l20 : FAR;
      const h2 = l01 > 1e-5 ? area2 / l01 : FAR;

      const hard12 = isHardEdge(edgeKey(k1, k2), nf);
      const hard20 = isHardEdge(edgeKey(k2, k0), nf);
      const hard01 = isHardEdge(edgeKey(k0, k1), nf);

      // Vertex 0: dist to e12 = h0, dist to e20 = 0, dist to e01 = 0
      outD[i0 * 3] = hard12 ? h0 : FAR;
      outD[i0 * 3 + 1] = hard20 ? 0 : FAR;
      outD[i0 * 3 + 2] = hard01 ? 0 : FAR;
      // Vertex 1: dist to e12 = 0, dist to e20 = h1, dist to e01 = 0
      outD[i1 * 3] = hard12 ? 0 : FAR;
      outD[i1 * 3 + 1] = hard20 ? h1 : FAR;
      outD[i1 * 3 + 2] = hard01 ? 0 : FAR;
      // Vertex 2: dist to e12 = 0, dist to e20 = 0, dist to e01 = h2
      outD[i2 * 3] = hard12 ? 0 : FAR;
      outD[i2 * 3 + 1] = hard20 ? 0 : FAR;
      outD[i2 * 3 + 2] = hard01 ? h2 : FAR;
    }

    const engine = this.scene.getEngine();
    mesh.setVerticesBuffer(new VertexBuffer(engine, outN, 'smartEdgeN', true, false, 3));
    mesh.setVerticesBuffer(new VertexBuffer(engine, outD, 'smartEdgeD', true, false, 3));
  }

  private syncPlugin(rec: SmartEdgeRecord): void {
    const p = rec.params;
    if (Math.abs(rec.bakedAngleDeg - p.angleThresholdDeg) > 0.5) {
      this.bakeSmartEdgeBuffers(rec.mesh, p.angleThresholdDeg);
      rec.bakedAngleDeg = p.angleThresholdDeg;
    }
    rec.plugin.isEnabled = p.enabled;
    rec.plugin.radiusM = p.radiusMm / 1000;
    rec.plugin.strength = p.strength;
    rec.plugin.profileExp = this.profileToExp(p.profile);
    rec.plugin.edgeSpecular = p.edgeSpecular;
    rec.plugin.edgeWear = p.edgeWear;
    rec.mesh.material?.markDirty(true);
  }

  public applyToMesh(mesh: AbstractMesh, partial?: Partial<SuperDuperSmartEdgeParams>, openPie = true): SmartEdgeRecord | null {
    if (!(mesh instanceof Mesh) || mesh.getTotalVertices() < 3) return null;
    let rec = this.records.get(mesh);
    if (!rec) {
      // Ensure the mesh owns a PBRMaterial (clone if shared by other meshes so Smart Edge is cleanly per-object!)
      let pbr: PBRMaterial;
      if (mesh.material instanceof PBRMaterial) {
        const sharedCount = this.scene.meshes.filter((m) => m.material === mesh.material).length;
        if (sharedCount > 1) {
          pbr = mesh.material.clone(`${mesh.material.name}_SmartEdge_${Date.now()}`);
          mesh.material = pbr;
        } else {
          pbr = mesh.material;
        }
      } else {
        pbr = new PBRMaterial(`SD_SmartEdgeMat_${mesh.name}_${Date.now()}`, this.scene);
        pbr.roughness = 0.55;
        pbr.metallic = 0.05;
        mesh.material = pbr;
      }

      const params: SuperDuperSmartEdgeParams = {
        enabled: partial?.enabled ?? true,
        radiusMm: partial?.radiusMm ?? 18,
        strength: partial?.strength ?? 0.92,
        profile: partial?.profile ?? 'round',
        angleThresholdDeg: partial?.angleThresholdDeg ?? 32,
        edgeSpecular: partial?.edgeSpecular ?? 0.45,
        edgeWear: partial?.edgeWear ?? 0.08,
      };

      this.bakeSmartEdgeBuffers(mesh, params.angleThresholdDeg);
      const existingPlugin = pbr.pluginManager?.getPlugin('SuperDuperSmartEdge') as SuperDuperSmartEdgePlugin | undefined;
      const plugin = existingPlugin || new SuperDuperSmartEdgePlugin(pbr);

      rec = { mesh, plugin, params, bakedAngleDeg: params.angleThresholdDeg };
      this.records.set(mesh, rec);
      this.recordByName.set(mesh.name, rec);
    } else if (partial) {
      Object.assign(rec.params, partial);
    }

    this.syncPlugin(rec);
    this.onChanged?.(mesh);
    if (openPie) this.openDraggablePie(mesh, rec);
    return rec;
  }

  public removeFromMesh(mesh: AbstractMesh): void {
    const rec = this.getRecord(mesh);
    if (!rec) return;
    rec.params.enabled = false;
    this.syncPlugin(rec);
    this.closePie();
    this.onChanged?.(mesh);
  }

  public closePie(): void {
    if (this.pieEl) {
      this.pieEl.remove();
      this.pieEl = null;
    }
  }

  /**
   * Renders ALL advanced Super Duper Smart Edge controls inside the Right-Hand Inspector Panel!
   */
  public renderInspectorControls(mesh: AbstractMesh, container: HTMLElement): boolean {
    const rec = this.getRecord(mesh);
    if (!rec) return false;
    const p = rec.params;
    container.innerHTML = '';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    head.innerHTML = `<span style="font-size:10px;font-weight:800;color:#a78bfa;letter-spacing:0.05em">✨ SUPER DUPER SMART EDGE</span>`;
    const pieBtn = document.createElement('button');
    pieBtn.type = 'button';
    pieBtn.className = 'chip-btn';
    pieBtn.style.cssText = 'padding:2px 7px;font-size:9px;';
    pieBtn.textContent = '🎛️ Pie';
    pieBtn.addEventListener('click', () => this.openDraggablePie(mesh, rec));
    head.appendChild(pieBtn);
    container.appendChild(head);

    const addToggle = (label: string, val: boolean, onChange: (b: boolean) => void) => {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:10.5px;color:#cbd5e1;cursor:pointer;';
      const sp = document.createElement('span');
      sp.textContent = label;
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = val;
      chk.addEventListener('change', () => onChange(chk.checked));
      row.appendChild(sp); row.appendChild(chk);
      container.appendChild(row);
    };

    const addSelect = (label: string, opts: Array<{ id: string; label: string }>, cur: string, onChange: (v: string) => void) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;font-size:10.5px;';
      const lbl = document.createElement('span');
      lbl.style.color = '#cbd5e1';
      lbl.textContent = label;
      const sel = document.createElement('select');
      sel.style.cssText = 'flex:1;max-width:145px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(167,139,250,0.4);border-radius:6px;padding:3px 5px;font-size:10px;';
      for (const o of opts) {
        const opt = document.createElement('option');
        opt.value = o.id; opt.textContent = o.label;
        if (o.id === cur) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => onChange(sel.value));
      row.appendChild(lbl); row.appendChild(sel);
      container.appendChild(row);
    };

    const addSlider = (label: string, min: number, max: number, step: number, val: number, fmt: (v: number) => string, onChange: (v: number) => void) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin-bottom:5px;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;margin-bottom:2px;';
      const lbl = document.createElement('span');
      lbl.style.color = '#cbd5e1'; lbl.textContent = label;
      const vEl = document.createElement('span');
      vEl.style.cssText = 'color:#c4b5fd;font-weight:700;'; vEl.textContent = fmt(val);
      top.appendChild(lbl); top.appendChild(vEl);
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = String(min); inp.max = String(max); inp.step = String(step); inp.value = String(val);
      inp.style.cssText = 'width:100%;accent-color:#a78bfa;cursor:pointer;';
      inp.addEventListener('input', () => {
        const v = Number(inp.value);
        vEl.textContent = fmt(v);
        onChange(v);
      });
      wrap.appendChild(top); wrap.appendChild(inp);
      container.appendChild(wrap);
    };

    // Quick Archviz Bevel Presets
    const presetRow = document.createElement('div');
    presetRow.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:4px;margin-bottom:6px;';
    const presets: Array<{ label: string; cfg: Partial<SuperDuperSmartEdgeParams> }> = [
      { label: 'Plaster 15mm', cfg: { radiusMm: 15, strength: 0.9, profile: 'round', edgeSpecular: 0.3, edgeWear: 0.06 } },
      { label: 'Concrete 22mm', cfg: { radiusMm: 22, strength: 0.95, profile: 'chamfer', edgeSpecular: 0.4, edgeWear: 0.14 } },
      { label: 'CNC Metal 6mm', cfg: { radiusMm: 6, strength: 1.0, profile: 'crisp', edgeSpecular: 1.0, edgeWear: 0.05 } },
      { label: 'Soft Wood 30mm', cfg: { radiusMm: 30, strength: 0.92, profile: 'soft_pill', edgeSpecular: 0.5, edgeWear: 0.04 } },
    ];
    for (const pr of presets) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip-btn';
      b.style.cssText = 'font-size:9px;padding:3px 5px;';
      b.textContent = pr.label;
      b.addEventListener('click', () => {
        Object.assign(p, pr.cfg, { enabled: true });
        this.syncPlugin(rec);
        this.renderInspectorControls(mesh, container);
      });
      presetRow.appendChild(b);
    }
    container.appendChild(presetRow);

    addToggle('Smart Edge Active', p.enabled, (b) => { p.enabled = b; this.syncPlugin(rec); });
    addSelect(
      'Bevel Profile',
      [
        { id: 'round', label: 'Smooth Round' },
        { id: 'chamfer', label: 'Arch Chamfer' },
        { id: 'soft_pill', label: 'Soft Pill' },
        { id: 'crisp', label: 'Ultra Crisp' },
      ],
      p.profile,
      (v) => { p.profile = v as SmartEdgeProfile; this.syncPlugin(rec); }
    );
    addSlider('Bevel Radius', 2, 120, 1, p.radiusMm, (v) => `${Math.round(v)}mm`, (v) => { p.radiusMm = v; this.syncPlugin(rec); });
    addSlider('Roundness Strength', 0, 1, 0.02, p.strength, (v) => `${Math.round(v * 100)}%`, (v) => { p.strength = v; this.syncPlugin(rec); });
    addSlider('Edge Specular Polish', 0, 1.5, 0.05, p.edgeSpecular, (v) => `${Math.round(v * 100)}%`, (v) => { p.edgeSpecular = v; this.syncPlugin(rec); });
    addSlider('Edge Wear Highlight', 0, 1, 0.02, p.edgeWear, (v) => `${Math.round(v * 100)}%`, (v) => { p.edgeWear = v; this.syncPlugin(rec); });
    addSlider('Hard Edge Angle', 15, 80, 1, p.angleThresholdDeg, (v) => `${Math.round(v)}°`, (v) => { p.angleThresholdDeg = v; this.syncPlugin(rec); });

    return true;
  }

  public openDraggablePie(mesh: AbstractMesh, rec?: SmartEdgeRecord): void {
    this.closePie();
    const active = rec || this.getRecord(mesh);
    if (!active) return;

    if (!this.piePos.initialized) {
      this.piePos = { x: Math.round(window.innerWidth * 0.52), y: Math.round(window.innerHeight * 0.50), initialized: true };
    }

    const wrap = document.createElement('div');
    wrap.id = 'superDuperSmartEdgePie';
    wrap.style.cssText = `position:fixed;left:${this.piePos.x}px;top:${this.piePos.y}px;transform:translate(-50%,-50%);width:460px;height:460px;z-index:9665;pointer-events:none;`;

    const hub = document.createElement('div');
    hub.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:138px;height:138px;border-radius:999px;background:rgba(15,23,42,0.95);border:2px solid #a78bfa;color:#f8fafc;cursor:grab;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;';
    hub.innerHTML = `<span style="font-size:9px;color:#c4b5fd;font-weight:800;letter-spacing:0.06em">SUPER DUPER</span><span style="font-size:11px;font-weight:700">✨ SMART EDGE</span><span style="font-size:9px;color:#94a3b8">✥ Drag to Move</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕ Close';
    closeBtn.style.cssText =
      'margin-top:2px;padding:2px 8px;border-radius:99px;border:1px solid rgba(148,163,184,0.45);background:rgba(30,41,59,0.9);color:#e2e8f0;font-size:9px;cursor:pointer;';
    closeBtn.addEventListener('click', (e) => { e.stopPropagation(); this.closePie(); });
    hub.appendChild(closeBtn);

    let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
    hub.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON') return;
      dragging = true; hub.style.cursor = 'grabbing';
      sx = e.clientX; sy = e.clientY; ox = this.piePos.x; oy = this.piePos.y;
      hub.setPointerCapture(e.pointerId);
    });
    hub.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      this.piePos.x = Math.max(120, Math.min(window.innerWidth - 120, ox + (e.clientX - sx)));
      this.piePos.y = Math.max(120, Math.min(window.innerHeight - 120, oy + (e.clientY - sy)));
      wrap.style.left = `${this.piePos.x}px`; wrap.style.top = `${this.piePos.y}px`;
    });
    hub.addEventListener('pointerup', () => { dragging = false; hub.style.cursor = 'grab'; });
    wrap.appendChild(hub);

    const p = active.params;
    const profiles: SmartEdgeProfile[] = ['round', 'chamfer', 'soft_pill', 'crisp'];

    type Pod =
      | { kind: 'range'; label: string; min: number; max: number; step: number; val: number; fmt: (v: number) => string; onChange: (v: number) => void }
      | { kind: 'cycle'; label: string; val: string; onClick: () => void };

    const pods: Pod[] = [
      { kind: 'range', label: 'Bevel Radius', min: 2, max: 120, step: 1, val: p.radiusMm, fmt: (v) => `${Math.round(v)}mm`, onChange: (v) => { p.radiusMm = v; this.syncPlugin(active); this.onChanged?.(mesh); } },
      { kind: 'range', label: 'Roundness', min: 0, max: 1, step: 0.02, val: p.strength, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.strength = v; this.syncPlugin(active); this.onChanged?.(mesh); } },
      {
        kind: 'cycle',
        label: 'Bevel Profile',
        val: p.profile.replace('_', ' ').toUpperCase(),
        onClick: () => {
          p.profile = profiles[(profiles.indexOf(p.profile) + 1) % profiles.length];
          this.syncPlugin(active);
          this.onChanged?.(mesh);
          this.openDraggablePie(mesh, active);
        },
      },
      { kind: 'range', label: 'Edge Specular', min: 0, max: 1.5, step: 0.05, val: p.edgeSpecular, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.edgeSpecular = v; this.syncPlugin(active); this.onChanged?.(mesh); } },
      { kind: 'range', label: 'Edge Wear', min: 0, max: 1, step: 0.02, val: p.edgeWear, fmt: (v) => `${Math.round(v * 100)}%`, onChange: (v) => { p.edgeWear = v; this.syncPlugin(active); this.onChanged?.(mesh); } },
      { kind: 'range', label: 'Edge Angle', min: 15, max: 80, step: 1, val: p.angleThresholdDeg, fmt: (v) => `${Math.round(v)}°`, onChange: (v) => { p.angleThresholdDeg = v; this.syncPlugin(active); this.onChanged?.(mesh); } },
      {
        kind: 'cycle',
        label: 'Smart Edge',
        val: p.enabled ? 'ACTIVE ✓' : 'BYPASSED',
        onClick: () => {
          p.enabled = !p.enabled;
          this.syncPlugin(active);
          this.onChanged?.(mesh);
          this.openDraggablePie(mesh, active);
        },
      },
    ];

    const rad = 166;
    pods.forEach((pod, i) => {
      const ang = (i / pods.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 230 + Math.cos(ang) * rad;
      const y = 230 + Math.sin(ang) * rad;
      const card = document.createElement('div');
      card.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:128px;padding:7px 9px;border-radius:11px;background:rgba(15,23,42,0.94);border:1px solid rgba(167,139,250,0.5);color:#f8fafc;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,0.45);font-size:10px;`;
      if (pod.kind === 'cycle') {
        card.style.cursor = 'pointer';
        card.innerHTML = `<div style="color:#94a3b8;font-size:9px">${pod.label}</div><div style="font-weight:700;color:#c4b5fd;margin-top:2px">${pod.val} ↻</div>`;
        card.addEventListener('click', pod.onClick);
      } else {
        const valSpan = document.createElement('span');
        valSpan.style.cssText = 'color:#c4b5fd;font-weight:700';
        valSpan.textContent = pod.fmt(pod.val);
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:9.5px';
        head.innerHTML = `<span style="color:#cbd5e1">${pod.label}</span>`;
        head.appendChild(valSpan);
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = String(pod.min); inp.max = String(pod.max); inp.step = String(pod.step); inp.value = String(pod.val);
        inp.style.cssText = 'width:100%;accent-color:#a78bfa;cursor:pointer;';
        inp.addEventListener('input', () => {
          const v = Number(inp.value);
          valSpan.textContent = pod.fmt(v);
          pod.onChange(v);
        });
        card.appendChild(head); card.appendChild(inp);
      }
      wrap.appendChild(card);
    });

    document.body.appendChild(wrap);
    this.pieEl = wrap;
  }

  public exportAll(): Record<string, SuperDuperSmartEdgeParams> {
    const out: Record<string, SuperDuperSmartEdgeParams> = {};
    for (const [name, rec] of this.recordByName.entries()) {
      if (rec.mesh && !rec.mesh.isDisposed() && rec.params.enabled) {
        out[name] = { ...rec.params };
      }
    }
    return out;
  }

  public restoreAll(saved?: Record<string, SuperDuperSmartEdgeParams>): void {
    if (!saved) return;
    for (const [name, params] of Object.entries(saved)) {
      const m = this.scene.getMeshByName(name);
      if (m) this.applyToMesh(m, params, false);
    }
  }
}
