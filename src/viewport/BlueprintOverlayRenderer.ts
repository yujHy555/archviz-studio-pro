import { BlueprintDesign } from '../blueprint/BlueprintSchema';
import { PlacedFurnitureItem } from '../library/AssetMaterialManager';

export interface CadSnapSettings {
  enabled: boolean;
  gridStepM: number; // 0.1, 0.25, 0.5, 1.0
}

/**
 * Fully Interactive Technical 2D CAD / BIM Floorplan Viewport (works in BOTH Full CAD View & Split View).
 * Supports Mouse-Wheel Zoom, Right/Middle-Drag Pan, Click-to-Select Furniture & Rooms,
 * Direct Drag-to-Move with live Metric Grid Snapping + Alignment Guides, and `F` to Frame!
 */
export class BlueprintOverlayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  // Interactive CAD camera state
  private zoom = 1.0;
  private panX = 0;
  private panY = 0;

  // Cached screen transform for pointer picking
  private lastDesign: BlueprintDesign | null = null;
  private lastFurniture: PlacedFurnitureItem[] = [];
  private selectedUid: string | null = null;
  public activeStorey: number | 'all' = 'all';
  private pxPerM = 20;
  private originX = 300;
  private originY = 250;

  // Pointer interaction state
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private draggingItem: PlacedFurnitureItem | null = null;
  private dragGuideX: number | null = null;
  private dragGuideZ: number | null = null;

  public snap: CadSnapSettings = { enabled: true, gridStepM: 0.25 };
  public onSelectFurniture?: (item: PlacedFurnitureItem | null) => void;
  public onFurnitureMoved?: (item: PlacedFurnitureItem) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for BlueprintOverlayRenderer');
    this.ctx = ctx;
    this.bindPointerEvents();
  }

  public setActiveStorey(storey: number | 'all'): void {
    this.activeStorey = storey;
    if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
  }

  public setSelectedUid(uid: string | null): void {
    this.selectedUid = uid;
    if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
  }

  /** Frames the selected object (or full floorplan if none selected) — triggered by pressing `F`! */
  public frameSelection(): void {
    if (!this.lastDesign) return;
    const sel = this.lastFurniture.find((f) => f.uid === this.selectedUid);
    if (sel) {
      this.zoom = 2.2;
      const rect = this.canvas.getBoundingClientRect();
      const basePx = this.computeBasePxPerM(this.lastDesign, rect.width, rect.height) * this.zoom;
      this.panX = -sel.root.position.x * basePx;
      this.panY = sel.root.position.z * basePx;
    } else {
      this.zoom = 1.0;
      this.panX = 0;
      this.panY = 0;
    }
    this.render(this.lastDesign, this.lastFurniture);
  }

  private computeBasePxPerM(design: BlueprintDesign, w: number, h: number): number {
    const spanX = design.widthM + 10;
    const spanZ = design.depthM + (design.hasPool ? 14 : 10);
    return Math.min((w * 0.74) / spanX, (h * 0.7) / spanZ);
  }

  private screenToMetric(sx: number, sy: number): { x: number; z: number } {
    return {
      x: (sx - this.originX) / this.pxPerM,
      z: -(sy - this.originY) / this.pxPerM,
    };
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        this.zoom = Math.max(0.45, Math.min(5.0, this.zoom * factor));
        if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      // Right or middle mouse drag -> Pan CAD viewport
      if (e.button === 1 || e.button === 2) {
        this.isPanning = true;
        this.panStartX = e.clientX - this.panX;
        this.panStartY = e.clientY - this.panY;
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      if (e.button !== 0) return;

      // Hit-test furniture symbols on the active CAD storey
      const cadStorey = this.activeStorey === 'all' ? 0 : this.activeStorey;
      const { x: mx, z: mz } = this.screenToMetric(sx, sy);
      let hit: PlacedFurnitureItem | null = null;
      let bestDist = 1.15;
      for (const item of this.lastFurniture) {
        if (!item.visible) continue;
        if (this.activeStorey !== 'all' && item.storey !== cadStorey) continue;
        const d = Math.hypot(item.root.position.x - mx, item.root.position.z - mz);
        if (d < bestDist) {
          bestDist = d;
          hit = item;
        }
      }

      this.selectedUid = hit ? hit.uid : null;
      this.onSelectFurniture?.(hit);

      if (hit && !hit.locked) {
        this.draggingItem = hit;
        this.canvas.setPointerCapture(e.pointerId);
      } else if (!hit) {
        // Left-drag on empty CAD background also pans smoothly!
        this.isPanning = true;
        this.panStartX = e.clientX - this.panX;
        this.panStartY = e.clientY - this.panY;
        this.canvas.setPointerCapture(e.pointerId);
      }

      if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.isPanning) {
        this.panX = e.clientX - this.panStartX;
        this.panY = e.clientY - this.panStartY;
        if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
        return;
      }

      if (this.draggingItem && this.lastDesign) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        let { x, z } = this.screenToMetric(sx, sy);

        if (this.snap.enabled) {
          const step = this.snap.gridStepM;
          x = Math.round(x / step) * step;
          z = Math.round(z / step) * step;
        }

        this.draggingItem.root.position.x = x;
        this.draggingItem.root.position.z = z;
        this.dragGuideX = x;
        this.dragGuideZ = z;
        this.onFurnitureMoved?.(this.draggingItem);
        this.render(this.lastDesign, this.lastFurniture);
      }
    });

    this.canvas.addEventListener('pointerup', () => {
      this.isPanning = false;
      this.draggingItem = null;
      this.dragGuideX = null;
      this.dragGuideZ = null;
      if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
    });
  }

  public render(design: BlueprintDesign, furniture: PlacedFurnitureItem[]): void {
    this.lastDesign = design;
    this.lastFurniture = furniture;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));

    if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Deep Technical CAD Blueprint Navy Background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0c2035');
    bg.addColorStop(1, '#071423');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    this.pxPerM = this.computeBasePxPerM(design, w, h) * this.zoom;
    this.originX = w * 0.5 + this.panX;
    this.originY = h * 0.52 + this.panY;

    const toPx = (mx: number, mz: number): [number, number] => [
      this.originX + mx * this.pxPerM,
      this.originY - mz * this.pxPerM,
    ];

    // Adaptive metric CAD grid (1.0m major + snap-step minor when zoomed in)
    const majorStep = this.pxPerM;
    ctx.strokeStyle = 'rgba(72, 168, 255, 0.13)';
    ctx.lineWidth = 1;
    const startX = ((this.originX % majorStep) + majorStep) % majorStep;
    const startY = ((this.originY % majorStep) + majorStep) % majorStep;
    for (let x = startX; x < w; x += majorStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = startY; y < h; y += majorStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Room fills & technical metric area callouts (filtered cleanly to active CAD storey!)
    const displayStorey = this.activeStorey === 'all' ? 0 : this.activeStorey;
    for (const room of design.rooms) {
      if ((room.storey ?? 0) !== displayStorey) continue;
      const [rx, ry] = toPx(room.x - room.w * 0.5, room.z + room.d * 0.5);
      const rw = room.w * this.pxPerM;
      const rh = room.d * this.pxPerM;

      ctx.fillStyle = 'rgba(56, 152, 236, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);

      ctx.strokeStyle = 'rgba(130, 205, 255, 0.32)';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);

      const [cx, cy] = toPx(room.x, room.z);
      ctx.fillStyle = '#bfe6ff';
      ctx.font = '600 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(room.name.toUpperCase(), cx, cy - 3);
      ctx.fillStyle = '#6ec2ff';
      ctx.font = '500 10px Inter, sans-serif';
      ctx.fillText(`${Math.round(room.w * room.d)} m² • H: ${room.ceilingHeightM.toFixed(1)}m`, cx, cy + 12);
    }

    // Infinity Pool schematic
    if (design.hasPool) {
      const [px, py] = toPx(-2.2 - 5.3, 11.8 + 1.5);
      ctx.fillStyle = 'rgba(28, 178, 232, 0.22)';
      ctx.strokeStyle = '#4ad0ff';
      ctx.lineWidth = 1.6;
      ctx.fillRect(px, py, 10.6 * this.pxPerM, 3.0 * this.pxPerM);
      ctx.strokeRect(px, py, 10.6 * this.pxPerM, 3.0 * this.pxPerM);
      ctx.fillStyle = '#8be4ff';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('INFINITY LAP POOL • 10.6 m × 3.0 m', px + 5.3 * this.pxPerM, py + 1.5 * this.pxPerM + 4);
    }

    // Structural Walls & Glazing Openings for active CAD storey
    for (const wall of design.walls) {
      if ((wall.storey ?? 0) !== displayStorey) continue;
      const [x1, y1] = toPx(wall.x1, wall.z1);
      const [x2, y2] = toPx(wall.x2, wall.z2);

      ctx.strokeStyle = wall.isExterior ? '#e6f6ff' : '#7ecbff';
      ctx.lineWidth = Math.max(2.5, wall.thicknessM * this.pxPerM);
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      for (const op of wall.openings || []) {
        const ox1 = x1 + (x2 - x1) * op.tStart;
        const oy1 = y1 + (y2 - y1) * op.tStart;
        const ox2 = x1 + (x2 - x1) * op.tEnd;
        const oy2 = y1 + (y2 - y1) * op.tEnd;
        ctx.strokeStyle = op.kind === 'door' ? '#fbbf24' : '#38bdf8';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(ox1, oy1);
        ctx.lineTo(ox2, oy2);
        ctx.stroke();
      }
    }

    // Live CAD Snap Alignment Crosshairs while dragging furniture
    if (this.dragGuideX !== null && this.dragGuideZ !== null) {
      const [gx, gy] = toPx(this.dragGuideX, this.dragGuideZ);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#091727';
      ctx.fillRect(gx + 10, gy - 26, 132, 20);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(gx + 10, gy - 26, 132, 20);
      ctx.fillStyle = '#bae6fd';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`X:${this.dragGuideX.toFixed(2)}m  Z:${this.dragGuideZ.toFixed(2)}m`, gx + 15, gy - 12);
    }

    // Interactive Placed Furniture CAD Blocks for active CAD storey
    for (const item of furniture) {
      if (!item.visible || item.storey !== displayStorey) continue;
      const [fx, fy] = toPx(item.root.position.x, item.root.position.z);
      const isSel = item.uid === this.selectedUid;
      const bw = Math.max(14, 1.4 * this.pxPerM);
      const bh = Math.max(10, 1.0 * this.pxPerM);

      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(-item.root.rotation.y);

      ctx.fillStyle = isSel ? 'rgba(56, 189, 248, 0.42)' : 'rgba(251, 191, 36, 0.22)';
      ctx.strokeStyle = isSel ? '#38bdf8' : '#fbbf24';
      ctx.lineWidth = isSel ? 2.2 : 1.3;
      ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);

      // Front orientation notch
      ctx.beginPath();
      ctx.moveTo(0, -bh * 0.5);
      ctx.lineTo(0, -bh * 0.5 - 5);
      ctx.stroke();

      ctx.restore();

      if (isSel || this.zoom >= 1.25) {
        ctx.fillStyle = isSel ? '#ffffff' : '#fde68a';
        ctx.font = '600 9.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.name, fx, fy + bh * 0.5 + 11);
      }
    }

    // Outer Architectural Dimension Callout
    const [leftX, topY] = toPx(-design.widthM * 0.5, design.depthM * 0.5 + 1.5);
    const [rightX] = toPx(design.widthM * 0.5, -design.depthM * 0.5 - 1.5);
    ctx.strokeStyle = 'rgba(130, 210, 255, 0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(leftX, topY - 22);
    ctx.lineTo(rightX, topY - 22);
    ctx.stroke();
    ctx.fillStyle = '#d4f0ff';
    ctx.font = '700 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`TOTAL WIDTH: ${design.widthM.toFixed(2)} m (1:1 METRIC)`, (leftX + rightX) * 0.5, topY - 28);

    // Bottom CAD Title & Interactive Hint Stamp
    ctx.fillStyle = 'rgba(9, 23, 39, 0.88)';
    ctx.strokeStyle = 'rgba(96, 185, 255, 0.5)';
    ctx.fillRect(14, h - 104, 326, 44);
    ctx.strokeRect(14, h - 104, 326, 44);
    ctx.fillStyle = '#e0f4ff';
    ctx.textAlign = 'left';
    ctx.font = '700 10.5px Inter, sans-serif';
    ctx.fillText(
      `CAD FLOORPLAN [LEVEL ${displayStorey}]: ${design.name.toUpperCase()}`,
      24,
      h - 85
    );
    ctx.fillStyle = '#79c6ff';
    ctx.font = '500 9.5px Inter, sans-serif';
    ctx.fillText(
      `Scroll: Zoom (${Math.round(this.zoom * 100)}%) • Drag Object: Move (Snap ${
        this.snap.enabled ? `${this.snap.gridStepM}m` : 'OFF'
      }) • F: Frame`,
      24,
      h - 69
    );

    ctx.restore();
  }
}
