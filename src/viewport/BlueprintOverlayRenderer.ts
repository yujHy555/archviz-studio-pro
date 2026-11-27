import { BlueprintDesign } from '../blueprint/BlueprintSchema';
import { PlacedFurnitureItem } from '../library/AssetMaterialManager';

/**
 * Renders the crisp technical CAD/BIM Architectural Blueprint Schematic overlay
 * used in the Split-View Comparison slider (matching the user's reference mockups!).
 */
export class BlueprintOverlayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for BlueprintOverlayRenderer');
    this.ctx = ctx;
  }

  public render(design: BlueprintDesign, furniture: PlacedFurnitureItem[]): void {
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

    // Deep CAD Blueprint Navy background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0d2238');
    bg.addColorStop(1, '#091727');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Technical metric grid
    const spanX = design.widthM + 10;
    const spanZ = design.depthM + (design.hasPool ? 14 : 10);
    const pxPerM = Math.min((w * 0.76) / spanX, (h * 0.72) / spanZ);
    const originX = w * 0.5;
    const originY = h * 0.52;

    const toPx = (mx: number, mz: number): [number, number] => [
      originX + mx * pxPerM,
      originY - mz * pxPerM,
    ];

    // Minor + Major metric grid lines
    ctx.strokeStyle = 'rgba(72, 168, 255, 0.1)';
    ctx.lineWidth = 1;
    const gridStep = pxPerM;
    for (let x = originX % gridStep; x < w; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = originY % gridStep; y < h; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Room fills & technical room area callouts
    for (const room of design.rooms) {
      const [rx, ry] = toPx(room.x - room.w * 0.5, room.z + room.d * 0.5);
      const rw = room.w * pxPerM;
      const rh = room.d * pxPerM;

      ctx.fillStyle = 'rgba(56, 152, 236, 0.12)';
      ctx.fillRect(rx, ry, rw, rh);

      ctx.strokeStyle = 'rgba(130, 205, 255, 0.35)';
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

    // Infinity Pool schematic (if residential)
    if (design.hasPool) {
      const [px, py] = toPx(-2.2 - 5.3, 11.8 + 1.5);
      ctx.fillStyle = 'rgba(28, 178, 232, 0.22)';
      ctx.strokeStyle = '#4ad0ff';
      ctx.lineWidth = 1.6;
      ctx.fillRect(px, py, 10.6 * pxPerM, 3.0 * pxPerM);
      ctx.strokeRect(px, py, 10.6 * pxPerM, 3.0 * pxPerM);
      ctx.fillStyle = '#8be4ff';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('INFINITY LAP POOL • 10.6 m × 3.0 m', px + 5.3 * pxPerM, py + 1.5 * pxPerM + 4);
    }

    // Structural Walls & Glazing Openings
    for (const wall of design.walls) {
      const [x1, y1] = toPx(wall.x1, wall.z1);
      const [x2, y2] = toPx(wall.x2, wall.z2);

      ctx.strokeStyle = wall.isExterior ? '#e6f6ff' : '#7ecbff';
      ctx.lineWidth = Math.max(2.5, wall.thicknessM * pxPerM);
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Draw blue glazing dashes for windows/sliders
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

    // Placed Furniture CAD symbols
    for (const item of furniture) {
      const [fx, fy] = toPx(item.root.position.x, item.root.position.z);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(fx, fy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Outer Architectural Dimension Callouts
    const [leftX, topY] = toPx(-design.widthM * 0.5, design.depthM * 0.5 + 1.5);
    const [rightX, botY] = toPx(design.widthM * 0.5, -design.depthM * 0.5 - 1.5);

    ctx.strokeStyle = 'rgba(130, 210, 255, 0.7)';
    ctx.lineWidth = 1;
    // Top horizontal dimension line
    ctx.beginPath();
    ctx.moveTo(leftX, topY - 22);
    ctx.lineTo(rightX, topY - 22);
    ctx.stroke();
    ctx.fillStyle = '#d4f0ff';
    ctx.font = '700 11px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`TOTAL WIDTH: ${design.widthM.toFixed(2)} m (1:1 METRIC)`, (leftX + rightX) * 0.5, topY - 28);

    // Bottom CAD Title Stamp
    ctx.fillStyle = 'rgba(9, 23, 39, 0.85)';
    ctx.strokeStyle = 'rgba(96, 185, 255, 0.5)';
    ctx.fillRect(16, h - 58, 290, 42);
    ctx.strokeRect(16, h - 58, 290, 42);
    ctx.fillStyle = '#e0f4ff';
    ctx.textAlign = 'left';
    ctx.font = '700 11px Inter, sans-serif';
    ctx.fillText(`BLUEPRINT: ${design.name.toUpperCase()}`, 26, h - 39);
    ctx.fillStyle = '#79c6ff';
    ctx.font = '500 10px Inter, sans-serif';
    ctx.fillText(`AREA: ${design.totalAreaSqm} m² • UV2 BAKE-READY • SCALE 1:100`, 26, h - 24);

    ctx.restore();
  }
}
