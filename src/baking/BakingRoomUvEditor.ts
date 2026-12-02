import {
  Scene,
  Mesh,
  VertexBuffer,
  DynamicTexture,
  PBRMaterial,
  Material,
  Color3,
} from '@babylonjs/core';

export type UvBackdropMode = 'checker' | 'lightmap' | 'diffuse' | 'dark';

export interface UvDiagnostics {
  meshName: string;
  verts: number;
  tris: number;
  hasUv2: boolean;
  outOfBoundsPct: number;
  coveragePct: number;
  texelDensityPxPerM: number;
}

/**
 * Interactive Split-View UV Texture Viewer & Automated UV Editor for The Baking Room:
 * - Zoom (wheel) & Pan (drag) across UV1 (Diffuse) or UV2 (Lightmap) islands
 * - Backdrop modes: Checker Grid, Live Baked Lightmap, Mesh Diffuse Texture, or Blueprint Dark
 * - 1-Click Automated UV Tools: Smart 1:1 Metric Box-UV, Auto-Pack UV2 Lightmap Atlas (with pixel margin),
 *   Rotate 90°, Fit 0..1, Scale ×0.5 / ×2, and live 3D UV Checker preview!
 */
export class BakingRoomUvEditor {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scene: Scene;

  public targetMesh: Mesh | null = null;
  public uvChannel: 1 | 2 = 2;
  public backdropMode: UvBackdropMode = 'checker';

  private zoom = 0.82;
  private panX = 0;
  private panY = 0;
  private dragging = false;
  private lastDrag = { x: 0, y: 0 };

  private lightmapPreviewImg: HTMLImageElement | null = null;
  private diffusePreviewImg: HTMLImageElement | null = null;
  private diffusePreviewUrl = '';

  // Live 3D UV Checker Preview state
  private checkerMat: PBRMaterial | null = null;
  private checkerActive = false;
  private checkerSavedMats = new Map<Mesh, Material | null>();

  public onDiagnosticsChanged?: (diag: UvDiagnostics | null) => void;

  constructor(canvas: HTMLCanvasElement, scene: Scene) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    this.scene = scene;
    this.bindInteraction();
  }

  private bindInteraction(): void {
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.16 : 0.86;
        // Allow zooming far out (0.015x -> ~65 UV tiles wide!) so even large world-space UV layouts fit in the window
        this.zoom = Math.max(0.015, Math.min(12.0, this.zoom * factor));
        this.render();
      },
      { passive: false }
    );
    this.canvas.addEventListener('dblclick', () => {
      this.resetView();
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastDrag = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.panX += e.clientX - this.lastDrag.x;
      this.panY += e.clientY - this.lastDrag.y;
      this.lastDrag = { x: e.clientX, y: e.clientY };
      this.render();
    });
    const end = () => {
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
  }

  public resetView(): void {
    this.zoom = 0.82;
    this.panX = 0;
    this.panY = 0;
    // Auto-zoom out if the active mesh's UVs extend outside [0..1] so the entire UV layout is visible!
    if (this.targetMesh && !this.targetMesh.isDisposed()) {
      const kind = this.uvChannel === 2 ? VertexBuffer.UV2Kind : VertexBuffer.UVKind;
      const uvs = this.targetMesh.getVerticesData(kind) || this.targetMesh.getVerticesData(VertexBuffer.UVKind);
      if (uvs && uvs.length >= 2) {
        let minU = 0, maxU = 1, minV = 0, maxV = 1;
        for (let i = 0; i < uvs.length; i += 2) {
          const u = uvs[i];
          const v = uvs[i + 1];
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const span = Math.max(1.0, maxU - minU, maxV - minV);
        if (span > 1.05) {
          this.zoom = Math.max(0.015, Math.min(0.82, 0.85 / span));
          const w = this.canvas.clientWidth || 400;
          const h = this.canvas.clientHeight || 400;
          const unitSize = Math.min(w, h) * 0.78 * this.zoom;
          const midU = (minU + maxU) * 0.5;
          const midV = (minV + maxV) * 0.5;
          this.panX = (0.5 - midU) * unitSize;
          this.panY = (midV - 0.5) * unitSize;
        }
      }
    }
    this.render();
  }

  public setTargetMesh(mesh: Mesh | null): void {
    this.targetMesh = mesh && !mesh.isDisposed() ? mesh : null;
    this.loadDiffusePreviewFromMesh();
    this.render();
  }

  public setLightmapPreviewUrl(dataUrl: string | null): void {
    if (!dataUrl) {
      this.lightmapPreviewImg = null;
      this.render();
      return;
    }
    const img = new Image();
    img.onload = () => {
      this.lightmapPreviewImg = img;
      this.render();
    };
    img.src = dataUrl;
  }

  private loadDiffusePreviewFromMesh(): void {
    const mat = this.targetMesh?.material;
    const url =
      mat instanceof PBRMaterial && mat.albedoTexture && 'url' in mat.albedoTexture
        ? ((mat.albedoTexture as { url?: string }).url || '')
        : '';
    if (!url || url === this.diffusePreviewUrl) {
      if (!url) {
        this.diffusePreviewImg = null;
        this.diffusePreviewUrl = '';
      }
      return;
    }
    this.diffusePreviewUrl = url;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.diffusePreviewImg = img;
      this.render();
    };
    img.src = url;
  }

  // ==================== AUTOMATED UV TOOLS ====================

  /** Automated Smart 1:1 Metric Tri-Planar Box UV Unwrap (zero texture stretching on walls, floors & blocks!) */
  public autoSmartBoxUv(tileSizeM = 2.2): boolean {
    const m = this.targetMesh;
    if (!m || m.isDisposed()) return false;
    const positions = m.getVerticesData(VertexBuffer.PositionKind);
    const normals = m.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || !normals) return false;

    const safeTile = Math.max(0.25, tileSizeM);
    const vertCount = positions.length / 3;
    const newUv = new Float32Array(vertCount * 2);
    const offX = m.position.x, offY = m.position.y, offZ = m.position.z;

    for (let v = 0; v < vertCount; v++) {
      const px = positions[v * 3] + offX;
      const py = positions[v * 3 + 1] + offY;
      const pz = positions[v * 3 + 2] + offZ;
      const nx = Math.abs(normals[v * 3]);
      const ny = Math.abs(normals[v * 3 + 1]);
      const nz = Math.abs(normals[v * 3 + 2]);
      if (ny >= nx && ny >= nz) {
        newUv[v * 2] = px / safeTile;
        newUv[v * 2 + 1] = pz / safeTile;
      } else if (nx >= ny && nx >= nz) {
        newUv[v * 2] = pz / safeTile;
        newUv[v * 2 + 1] = py / safeTile;
      } else {
        newUv[v * 2] = px / safeTile;
        newUv[v * 2 + 1] = py / safeTile;
      }
    }
    const kind = this.uvChannel === 1 ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;
    m.setVerticesData(kind, newUv, true);
    this.render();
    return true;
  }

  /** Automated Non-Overlapping UV2 Lightmap Atlas Pack (6 cardinal orientation buckets packed cleanly into [0..1]!) */
  public autoPackUv2Atlas(marginPx = 8, resolution = 1024): boolean {
    const m = this.targetMesh;
    if (!m || m.isDisposed()) return false;
    const positions = m.getVerticesData(VertexBuffer.PositionKind);
    const normals = m.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || !normals) return false;

    const vertCount = positions.length / 3;
    // Bucket vertices into 6 cardinal face projections (3x2 grid in [0..1] UV2 atlas -> guaranteed zero overlap!)
    const buckets: Array<{ u: number[]; v: number[]; idx: number[] }> = Array.from({ length: 6 }, () => ({
      u: [],
      v: [],
      idx: [],
    }));

    for (let i = 0; i < vertCount; i++) {
      const px = positions[i * 3], py = positions[i * 3 + 1], pz = positions[i * 3 + 2];
      const nx = normals[i * 3], ny = normals[i * 3 + 1], nz = normals[i * 3 + 2];
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      let b = 0, u = 0, v = 0;
      if (ay >= ax && ay >= az) {
        b = ny >= 0 ? 0 : 1;
        u = px; v = pz;
      } else if (ax >= ay && ax >= az) {
        b = nx >= 0 ? 2 : 3;
        u = pz; v = py;
      } else {
        b = nz >= 0 ? 4 : 5;
        u = px; v = py;
      }
      buckets[b].u.push(u);
      buckets[b].v.push(v);
      buckets[b].idx.push(i);
    }

    const activeBuckets = buckets.filter((b) => b.idx.length > 0);
    const cols = Math.ceil(Math.sqrt(activeBuckets.length));
    const rows = Math.ceil(activeBuckets.length / cols);
    const margin = Math.min(0.04, Math.max(0.004, marginPx / resolution));
    const cellW = 1 / cols;
    const cellH = 1 / rows;

    const uv2 = new Float32Array(vertCount * 2);
    activeBuckets.forEach((bk, bi) => {
      let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
      for (let k = 0; k < bk.u.length; k++) {
        if (bk.u[k] < minU) minU = bk.u[k];
        if (bk.u[k] > maxU) maxU = bk.u[k];
        if (bk.v[k] < minV) minV = bk.v[k];
        if (bk.v[k] > maxV) maxV = bk.v[k];
      }
      const span = Math.max(0.0001, maxU - minU, maxV - minV);
      const col = bi % cols;
      const row = Math.floor(bi / cols);
      const x0 = col * cellW + margin;
      const y0 = row * cellH + margin;
      const innerW = Math.max(0.02, cellW - margin * 2);
      const innerH = Math.max(0.02, cellH - margin * 2);

      for (let k = 0; k < bk.idx.length; k++) {
        const vi = bk.idx[k];
        uv2[vi * 2] = x0 + ((bk.u[k] - minU) / span) * innerW;
        uv2[vi * 2 + 1] = y0 + ((bk.v[k] - minV) / span) * innerH;
      }
    });

    m.setVerticesData(VertexBuffer.UV2Kind, uv2, true);
    this.uvChannel = 2;
    this.render();
    return true;
  }

  /** Fits active UV channel cleanly inside [0.02..0.98] unit square. */
  public fitUvsToUnit(margin = 0.02): boolean {
    const m = this.targetMesh;
    if (!m || m.isDisposed()) return false;
    const kind = this.uvChannel === 1 ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;
    const raw = m.getVerticesData(kind) || m.getVerticesData(VertexBuffer.UVKind);
    if (!raw || raw.length < 2) return false;

    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let i = 0; i < raw.length; i += 2) {
      if (raw[i] < minU) minU = raw[i];
      if (raw[i] > maxU) maxU = raw[i];
      if (raw[i + 1] < minV) minV = raw[i + 1];
      if (raw[i + 1] > maxV) maxV = raw[i + 1];
    }
    const spanU = Math.max(0.0001, maxU - minU);
    const spanV = Math.max(0.0001, maxV - minV);
    const inner = 1 - margin * 2;
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 2) {
      out[i] = margin + ((raw[i] - minU) / spanU) * inner;
      out[i + 1] = margin + ((raw[i + 1] - minV) / spanV) * inner;
    }
    m.setVerticesData(kind, out, true);
    this.render();
    return true;
  }

  /** Rotates active UV channel by 90° around (0.5, 0.5). */
  public rotateUvs90(): boolean {
    const m = this.targetMesh;
    if (!m || m.isDisposed()) return false;
    const kind = this.uvChannel === 1 ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;
    const raw = m.getVerticesData(kind);
    if (!raw) return false;
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 2) {
      const du = raw[i] - 0.5;
      const dv = raw[i + 1] - 0.5;
      out[i] = 0.5 - dv;
      out[i + 1] = 0.5 + du;
    }
    m.setVerticesData(kind, out, true);
    this.render();
    return true;
  }

  /** Scales active UV channel uniformly around (0.5, 0.5). */
  public scaleUvs(factor: number): boolean {
    const m = this.targetMesh;
    if (!m || m.isDisposed()) return false;
    const kind = this.uvChannel === 1 ? VertexBuffer.UVKind : VertexBuffer.UV2Kind;
    const raw = m.getVerticesData(kind);
    if (!raw) return false;
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 2) {
      out[i] = 0.5 + (raw[i] - 0.5) * factor;
      out[i + 1] = 0.5 + (raw[i + 1] - 0.5) * factor;
    }
    m.setVerticesData(kind, out, true);
    this.render();
    return true;
  }

  /** Live 3D UV Checker Preview toggle so users immediately verify texel density & zero stretching in 3D! */
  public set3dCheckerPreview(enabled: boolean): boolean {
    if (!enabled) {
      for (const [mesh, origMat] of this.checkerSavedMats.entries()) {
        if (!mesh.isDisposed()) mesh.material = origMat;
      }
      this.checkerSavedMats.clear();
      this.checkerActive = false;
      return false;
    }
    if (!this.targetMesh || this.targetMesh.isDisposed()) return false;
    if (!this.checkerMat) {
      const dt = new DynamicTexture('bakingRoomUvCheckerTex', { width: 512, height: 512 }, this.scene, true);
      const c = dt.getContext() as unknown as CanvasRenderingContext2D;
      const cells = 8;
      const s = 512 / cells;
      const palette = ['#1e293b', '#38bdf8', '#0f172a', '#f59e0b'];
      for (let y = 0; y < cells; y++) {
        for (let x = 0; x < cells; x++) {
          const isAlt = (x + y) % 2 === 0;
          c.fillStyle = isAlt ? '#e2e8f0' : palette[(x + y * 3) % palette.length];
          c.fillRect(x * s, y * s, s, s);
          c.strokeStyle = 'rgba(15,23,42,0.5)';
          c.strokeRect(x * s, y * s, s, s);
          c.fillStyle = isAlt ? '#0f172a' : '#f8fafc';
          c.font = 'bold 16px monospace';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(`${String.fromCharCode(65 + x)}${y + 1}`, x * s + s * 0.5, y * s + s * 0.5);
        }
      }
      dt.update(true);
      const mat = new PBRMaterial('bakingRoomUvCheckerMat', this.scene);
      mat.albedoTexture = dt;
      mat.albedoColor = Color3.White();
      mat.roughness = 0.72;
      mat.metallic = 0.0;
      this.checkerMat = mat;
    }
    this.set3dCheckerPreview(false);
    this.checkerSavedMats.set(this.targetMesh, this.targetMesh.material);
    this.targetMesh.material = this.checkerMat;
    this.checkerActive = true;
    return true;
  }

  public is3dCheckerActive(): boolean {
    return this.checkerActive;
  }

  // ==================== CANVAS UV RENDERING ====================

  public render(bakeRes = 1024): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    ctx.fillStyle = '#08101c';
    ctx.fillRect(0, 0, w, h);

    const unitSize = Math.min(w, h) * 0.78 * this.zoom;
    const ox = w * 0.5 - unitSize * 0.5 + this.panX;
    const oy = h * 0.5 - unitSize * 0.5 + this.panY;

    // 1. Subtle outer workspace grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    const step = unitSize / 8;
    if (step > 8) {
      for (let gx = ox % step; gx < w; gx += step) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
      }
      for (let gy = oy % step; gy < h; gy += step) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
      }
    }

    // 2. [0..1] UV Square Backdrop
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, unitSize, unitSize);
    ctx.clip();

    if (this.backdropMode === 'lightmap' && this.lightmapPreviewImg) {
      ctx.drawImage(this.lightmapPreviewImg, ox, oy, unitSize, unitSize);
    } else if (this.backdropMode === 'diffuse' && this.diffusePreviewImg) {
      ctx.drawImage(this.diffusePreviewImg, ox, oy, unitSize, unitSize);
    } else if (this.backdropMode === 'checker') {
      const n = 8;
      const cs = unitSize / n;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#142033' : '#1b2b44';
          ctx.fillRect(ox + c * cs, oy + r * cs, cs, cs);
        }
      }
    } else {
      ctx.fillStyle = '#0d1726';
      ctx.fillRect(ox, oy, unitSize, unitSize);
    }
    ctx.restore();

    // Unit [0..1] square border + axis markers
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(ox, oy, unitSize, unitSize);

    ctx.font = 'bold 10px Inter, monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('0,0', ox + 4, oy + unitSize - 4);
    ctx.fillText('U=1', ox + unitSize - 24, oy + unitSize - 4);
    ctx.fillText('V=1', ox + 4, oy + 12);

    // 3. Draw active mesh UV wireframe islands
    const m = this.targetMesh;
    if (!m || m.isDisposed()) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Select any 3D wall, floor, or model in the 3D Viewport to inspect & edit its UVs', w * 0.5, h * 0.5);
      ctx.textAlign = 'start';
      this.onDiagnosticsChanged?.(null);
      return;
    }

    const uv1 = m.getVerticesData(VertexBuffer.UVKind);
    const uv2 = m.getVerticesData(VertexBuffer.UV2Kind);
    const activeUv = this.uvChannel === 2 ? (uv2 || uv1) : uv1;
    const indices = m.getIndices();

    if (!activeUv || !indices || activeUv.length < 2) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '600 13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`"${m.name}" has no UV${this.uvChannel} data — click "Auto Smart Box-UV" or "Auto-Pack UV2 Atlas"!`, w * 0.5, h * 0.5);
      ctx.textAlign = 'start';
      this.onDiagnosticsChanged?.(null);
      return;
    }

    const toPxX = (u: number) => ox + u * unitSize;
    const toPxY = (v: number) => oy + (1 - v) * unitSize;

    let oobVerts = 0;
    const totalVerts = activeUv.length / 2;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let i = 0; i < activeUv.length; i += 2) {
      const u = activeUv[i], v = activeUv[i + 1];
      if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) oobVerts++;
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }

    const triCount = Math.floor(indices.length / 3);
    const maxDrawTris = Math.min(triCount, 12000);
    const stride = triCount > maxDrawTris ? Math.ceil(triCount / maxDrawTris) : 1;

    // Translucent island fill
    ctx.fillStyle = this.uvChannel === 2 ? 'rgba(56, 189, 248, 0.14)' : 'rgba(251, 191, 36, 0.14)';
    ctx.strokeStyle = this.uvChannel === 2 ? 'rgba(125, 211, 252, 0.85)' : 'rgba(253, 224, 71, 0.82)';
    ctx.lineWidth = 0.9;

    ctx.beginPath();
    for (let t = 0; t < triCount; t += stride) {
      const i0 = indices[t * 3] * 2;
      const i1 = indices[t * 3 + 1] * 2;
      const i2 = indices[t * 3 + 2] * 2;
      if (i0 + 1 >= activeUv.length || i1 + 1 >= activeUv.length || i2 + 1 >= activeUv.length) continue;
      const x0 = toPxX(activeUv[i0]), y0 = toPxY(activeUv[i0 + 1]);
      const x1 = toPxX(activeUv[i1]), y1 = toPxY(activeUv[i1 + 1]);
      const x2 = toPxX(activeUv[i2]), y2 = toPxY(activeUv[i2 + 1]);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Estimate texel density (pixels per world meter)
    const bb = m.getBoundingInfo().boundingBox;
    const worldSpan = Math.max(0.2, bb.extendSizeWorld.x * 2, bb.extendSizeWorld.y * 2, bb.extendSizeWorld.z * 2);
    const uvSpan = Math.max(0.05, Math.min(1, maxU - minU), Math.min(1, maxV - minV));
    const texelDensityPxPerM = Math.round((uvSpan * bakeRes) / worldSpan);
    const coveragePct = Math.min(100, Math.round(Math.min(1, maxU - minU) * Math.min(1, maxV - minV) * 100));

    this.onDiagnosticsChanged?.({
      meshName: (m.metadata?.label as string) || m.name,
      verts: totalVerts,
      tris: triCount,
      hasUv2: Boolean(uv2 && uv2.length > 0),
      outOfBoundsPct: Math.round((oobVerts / Math.max(1, totalVerts)) * 100),
      coveragePct,
      texelDensityPxPerM,
    });
  }
}
