import { BlueprintDesign } from '../blueprint/BlueprintSchema';
import { PlacedFurnitureItem } from '../library/AssetMaterialManager';

export interface CadSnapSettings {
  enabled: boolean;
  gridStepM: number;
}

interface StoreySheetRect {
  storey: number;
  originX: number;
  originY: number;
  pxPerM: number;
}

/**
 * Fully Interactive Technical CAD Floorplan Viewport (works in BOTH Full CAD View & Split View):
 * - When "All" storeys are active on multi-storey buildings (2-Storey Villa / 4-Storey Corporate HQ),
 *   automatically SPREADS OUT all storeys cleanly across an architectural blueprint sheet grid!
 * - Click & drag furniture on ANY storey sheet with live metric grid snapping + crosshairs!
 */
export class BlueprintOverlayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  private zoom = 1.0;
  private panX = 0;
  private panY = 0;

  private lastDesign: BlueprintDesign | null = null;
  private lastFurniture: PlacedFurnitureItem[] = [];
  private selectedUid: string | null = null;
  public activeStorey: number | 'all' = 'all';

  // Cached sheet layouts for multi-storey picking & dragging
  private sheets: StoreySheetRect[] = [];

  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private draggingItem: PlacedFurnitureItem | null = null;
  private draggingSheet: StoreySheetRect | null = null;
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
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
  }

  public setSelectedUid(uid: string | null): void {
    this.selectedUid = uid;
    if (this.lastDesign) this.render(this.lastDesign, this.lastFurniture);
  }

  public frameSelection(): void {
    if (!this.lastDesign) return;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.render(this.lastDesign, this.lastFurniture);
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

      if (e.button === 1 || e.button === 2) {
        this.isPanning = true;
        this.panStartX = e.clientX - this.panX;
        this.panStartY = e.clientY - this.panY;
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0) return;

      // Hit-test across ALL spread-out storey sheets!
      let hit: PlacedFurnitureItem | null = null;
      let hitSheet: StoreySheetRect | null = null;
      let bestPxDist = 24;

      for (const sheet of this.sheets) {
        for (const item of this.lastFurniture) {
          if (!item.visible || item.storey !== sheet.storey) continue;
          const fx = sheet.originX + item.root.position.x * sheet.pxPerM;
          const fy = sheet.originY - item.root.position.z * sheet.pxPerM;
          const d = Math.hypot(fx - sx, fy - sy);
          if (d < bestPxDist) {
            bestPxDist = d;
            hit = item;
            hitSheet = sheet;
          }
        }
      }

      this.selectedUid = hit ? hit.uid : null;
      this.onSelectFurniture?.(hit);

      if (hit && hitSheet && !hit.locked) {
        this.draggingItem = hit;
        this.draggingSheet = hitSheet;
        this.canvas.setPointerCapture(e.pointerId);
      } else if (!hit) {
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

      if (this.draggingItem && this.draggingSheet && this.lastDesign) {
        const rect = this.canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        let x = (sx - this.draggingSheet.originX) / this.draggingSheet.pxPerM;
        let z = -(sy - this.draggingSheet.originY) / this.draggingSheet.pxPerM;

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
      this.draggingSheet = null;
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

    // Deep Technical CAD Navy Background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0c2035');
    bg.addColorStop(1, '#071423');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Determine which storeys to display & spread them cleanly across the CAD sheet!
    const storeysToShow: number[] =
      this.activeStorey === 'all'
        ? Array.from({ length: Math.max(1, design.storeyCount) }, (_, i) => i)
        : [this.activeStorey];

    const count = storeysToShow.length;
    const cols = count === 1 ? 1 : 2;
    const rows = Math.ceil(count / cols);

    const cellW = (w - 40) / cols;
    const cellH = (h - 115) / rows;
    const spanX = design.widthM + 8;
    const spanZ = design.depthM + (design.hasPool ? 11 : 7);
    const basePxPerM = Math.min((cellW * 0.84) / spanX, (cellH * 0.78) / spanZ);
    const pxPerM = basePxPerM * this.zoom;

    // Subtle background metric grid
    ctx.strokeStyle = 'rgba(72, 168, 255, 0.08)';
    ctx.lineWidth = 1;
    const gStep = Math.max(12, pxPerM);
    for (let x = ((this.panX % gStep) + gStep) % gStep; x < w; x += gStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = ((this.panY % gStep) + gStep) % gStep; y < h; y += gStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    this.sheets = [];

    storeysToShow.forEach((s, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = 20 + col * cellW + cellW * 0.5 + this.panX;
      const cy = 54 + row * cellH + cellH * 0.52 + this.panY;

      const sheet: StoreySheetRect = { storey: s, originX: cx, originY: cy, pxPerM };
      this.sheets.push(sheet);

      // Clean sheet frame card for each spread-out storey!
      const frameW = spanX * pxPerM;
      const frameH = spanZ * pxPerM;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - frameW * 0.5, cy - frameH * 0.5, frameW, frameH);

      // Storey Header Pill
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(cx - frameW * 0.5, cy - frameH * 0.5, 148, 20);
      ctx.fillStyle = '#bae6fd';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(
        s === 0 ? 'LEVEL 0 • GROUND PLAN' : `LEVEL ${s} • UPPER FLOOR`,
        cx - frameW * 0.5 + 8,
        cy - frameH * 0.5 + 14
      );

      this.drawSingleStorey(ctx, design, furniture, sheet);
    });

    // Bottom CAD Title Bar
    ctx.fillStyle = 'rgba(9, 23, 39, 0.9)';
    ctx.strokeStyle = 'rgba(96, 185, 255, 0.5)';
    ctx.fillRect(14, h - 98, 344, 40);
    ctx.strokeRect(14, h - 98, 344, 40);
    ctx.fillStyle = '#e0f4ff';
    ctx.textAlign = 'left';
    ctx.font = '700 10.5px Inter, sans-serif';
    ctx.fillText(
      `CAD SHEET (${count > 1 ? `${count} STOREYS SPREAD OUT` : `LEVEL ${storeysToShow[0]}`}): ${design.name.toUpperCase()}`,
      22,
      h - 81
    );
    ctx.fillStyle = '#79c6ff';
    ctx.font = '500 9.5px Inter, sans-serif';
    ctx.fillText(
      `Scroll: Zoom (${Math.round(this.zoom * 100)}%) • Drag Object: Move (Snap ${
        this.snap.enabled ? `${this.snap.gridStepM}m` : 'OFF'
      }) • F: Reset`,
      22,
      h - 66
    );

    ctx.restore();
  }

  private drawSingleStorey(
    ctx: CanvasRenderingContext2D,
    design: BlueprintDesign,
    furniture: PlacedFurnitureItem[],
    sheet: StoreySheetRect
  ): void {
    const toPx = (mx: number, mz: number): [number, number] => [
      sheet.originX + mx * sheet.pxPerM,
      sheet.originY - mz * sheet.pxPerM,
    ];

    // Rooms
    for (const room of design.rooms) {
      if ((room.storey ?? 0) !== sheet.storey) continue;
      const [rx, ry] = toPx(room.x - room.w * 0.5, room.z + room.d * 0.5);
      const rw = room.w * sheet.pxPerM;
      const rh = room.d * sheet.pxPerM;

      ctx.fillStyle = 'rgba(56, 152, 236, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = 'rgba(130, 205, 255, 0.3)';
      ctx.setLineDash([3, 3]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);

      const [cx, cy] = toPx(room.x, room.z);
      ctx.fillStyle = '#bfe6ff';
      ctx.font = '600 9.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(room.name.toUpperCase(), cx, cy - 2);
      ctx.fillStyle = '#6ec2ff';
      ctx.font = '500 8.5px Inter, sans-serif';
      ctx.fillText(`${Math.round(room.w * room.d)} m²`, cx, cy + 10);
    }

    // Pool on Ground floor only
    if (design.hasPool && sheet.storey === 0) {
      const [px, py] = toPx(-2.2 - 5.2, 12.2 + 1.5);
      ctx.fillStyle = 'rgba(28, 178, 232, 0.22)';
      ctx.strokeStyle = '#4ad0ff';
      ctx.lineWidth = 1.4;
      ctx.fillRect(px, py, 10.4 * sheet.pxPerM, 3.0 * sheet.pxPerM);
      ctx.strokeRect(px, py, 10.4 * sheet.pxPerM, 3.0 * sheet.pxPerM);
    }

    // Walls
    for (const wall of design.walls) {
      if ((wall.storey ?? 0) !== sheet.storey) continue;
      const [x1, y1] = toPx(wall.x1, wall.z1);
      const [x2, y2] = toPx(wall.x2, wall.z2);

      ctx.strokeStyle = wall.isExterior ? '#e6f6ff' : '#7ecbff';
      ctx.lineWidth = Math.max(2, wall.thicknessM * sheet.pxPerM);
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
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(ox1, oy1);
        ctx.lineTo(ox2, oy2);
        ctx.stroke();
      }
    }

    // Drag alignment crosshair
    if (this.draggingSheet?.storey === sheet.storey && this.dragGuideX !== null && this.dragGuideZ !== null) {
      const [gx, gy] = toPx(this.dragGuideX, this.dragGuideZ);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx - 80, gy);
      ctx.lineTo(gx + 80, gy);
      ctx.moveTo(gx, gy - 80);
      ctx.lineTo(gx, gy + 80);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Furniture CAD Symbols
    for (const item of furniture) {
      if (!item.visible || item.storey !== sheet.storey) continue;
      const [fx, fy] = toPx(item.root.position.x, item.root.position.z);
      const isSel = item.uid === this.selectedUid;
      const bw = Math.max(10, 1.3 * sheet.pxPerM);
      const bh = Math.max(8, 0.95 * sheet.pxPerM);

      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(-item.root.rotation.y);
      ctx.fillStyle = isSel ? 'rgba(56, 189, 248, 0.45)' : 'rgba(251, 191, 36, 0.24)';
      ctx.strokeStyle = isSel ? '#38bdf8' : '#fbbf24';
      ctx.lineWidth = isSel ? 2.0 : 1.2;
      ctx.fillRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.strokeRect(-bw * 0.5, -bh * 0.5, bw, bh);
      ctx.restore();

      if (isSel || this.zoom >= 1.3) {
        ctx.fillStyle = isSel ? '#ffffff' : '#fde68a';
        ctx.font = '600 8.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.name, fx, fy + bh * 0.5 + 10);
      }
    }
  }
}
