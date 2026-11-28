import { Vector3 } from '@babylonjs/core';
import { BlueprintDesign } from '../blueprint/BlueprintSchema';
import { PlacedFurnitureItem } from '../library/AssetMaterialManager';

export interface MinimapPoiHit {
  kind: 'stop' | 'point';
  stopIdx?: number;
  storey: number;
  worldX: number;
  worldZ: number;
  label: string;
}

/**
 * Interactive Tour Mode Architectural Minimap:
 * - Displays live 2D floorplan of the active storey (walls, rooms, pool, doors, furniture footprints)
 * - Live glowing Camera Position & View Direction FOV cone
 * - Click ANY glowing POI pin OR click ANY spot on the floorplan to smoothly glide there in Tour/Walk mode!
 */
export class TourMinimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private design: BlueprintDesign | null = null;
  private activeStorey = 0;
  private visible = false;

  private minX = -12;
  private maxX = 12;
  private minZ = -10;
  private maxZ = 14;
  private pad = 16;

  private hoveredStopIdx = -1;
  private activeStopIdx = -1;
  private lastCamPos = new Vector3(0, 1.65, 0);
  private lastCamForward = new Vector3(0, 0, -1);

  public onNavigate?: (hit: MinimapPoiHit) => void;
  public onStoreyChange?: (storey: number) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.design) return;
      const pt = this.getCanvasPoint(e);
      const hitStop = this.hitTestStop(pt.x, pt.y);
      this.hoveredStopIdx = hitStop;
      this.canvas.style.cursor = 'pointer';
      if (hitStop >= 0) {
        this.canvas.title = `Click to go to: ${this.design.tourStops[hitStop].name}`;
      } else {
        const w = this.canvasToWorld(pt.x, pt.y);
        this.canvas.title = `Click to teleport to X: ${w.x.toFixed(1)}m, Z: ${w.z.toFixed(1)}m`;
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoveredStopIdx = -1;
    });

    this.canvas.addEventListener('click', (e) => {
      if (!this.design) return;
      const pt = this.getCanvasPoint(e);
      const hitStop = this.hitTestStop(pt.x, pt.y);
      if (hitStop >= 0) {
        const stop = this.design.tourStops[hitStop];
        this.activeStopIdx = hitStop;
        this.onNavigate?.({
          kind: 'stop',
          stopIdx: hitStop,
          storey: stop.storey ?? 0,
          worldX: stop.pos[0],
          worldZ: stop.pos[2],
          label: stop.name,
        });
        return;
      }

      const w = this.canvasToWorld(pt.x, pt.y);
      this.onNavigate?.({
        kind: 'point',
        storey: this.activeStorey,
        worldX: w.x,
        worldZ: w.z,
        label: `Level ${this.activeStorey} (${w.x.toFixed(1)}m, ${w.z.toFixed(1)}m)`,
      });
    });
  }

  public setDesign(design: BlueprintDesign): void {
    this.design = design;
    this.activeStorey = 0;
    this.activeStopIdx = -1;
    this.computeBounds();
  }

  public setVisible(v: boolean): void {
    this.visible = v;
  }

  public setStorey(s: number): void {
    if (!this.design) return;
    this.activeStorey = Math.max(0, Math.min(this.design.storeyCount - 1, s));
  }

  public getStorey(): number {
    return this.activeStorey;
  }

  public setActiveStop(idx: number): void {
    this.activeStopIdx = idx;
  }

  private computeBounds(): void {
    if (!this.design) return;
    const hw = this.design.widthM * 0.5 + 3.2;
    const hd = this.design.depthM * 0.5 + 3.2;
    this.minX = -hw;
    this.maxX = hw + (this.design.hasGarage ? 6.8 : 0);
    this.minZ = -hd - (this.design.hasGarage ? 3.5 : 0);
    this.maxZ = hd + (this.design.hasPool ? 6.5 : 1.0);
  }

  private getCanvasPoint(e: MouseEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.canvas.height,
    };
  }

  private worldToCanvas(wx: number, wz: number): { x: number; y: number } {
    const drawW = this.canvas.width - this.pad * 2;
    const drawH = this.canvas.height - this.pad * 2;
    const spanX = Math.max(1, this.maxX - this.minX);
    const spanZ = Math.max(1, this.maxZ - this.minZ);
    const scale = Math.min(drawW / spanX, drawH / spanZ);
    const cx = this.canvas.width * 0.5;
    const cy = this.canvas.height * 0.5;
    const midX = (this.minX + this.maxX) * 0.5;
    const midZ = (this.minZ + this.maxZ) * 0.5;
    return {
      x: cx + (wx - midX) * scale,
      y: cy - (wz - midZ) * scale, // North (+Z) is UP on the minimap!
    };
  }

  private canvasToWorld(cxPt: number, cyPt: number): { x: number; z: number } {
    const drawW = this.canvas.width - this.pad * 2;
    const drawH = this.canvas.height - this.pad * 2;
    const spanX = Math.max(1, this.maxX - this.minX);
    const spanZ = Math.max(1, this.maxZ - this.minZ);
    const scale = Math.min(drawW / spanX, drawH / spanZ);
    const cx = this.canvas.width * 0.5;
    const cy = this.canvas.height * 0.5;
    const midX = (this.minX + this.maxX) * 0.5;
    const midZ = (this.minZ + this.maxZ) * 0.5;
    return {
      x: midX + (cxPt - cx) / scale,
      z: midZ - (cyPt - cy) / scale,
    };
  }

  private hitTestStop(px: number, py: number): number {
    if (!this.design) return -1;
    for (let i = 0; i < this.design.tourStops.length; i++) {
      const st = this.design.tourStops[i];
      if ((st.storey ?? 0) !== this.activeStorey) continue;
      const p = this.worldToCanvas(st.pos[0], st.pos[2]);
      if (Math.hypot(px - p.x, py - p.y) <= 13) return i;
    }
    return -1;
  }

  public render(camPos: Vector3, camForward: Vector3, furniture: PlacedFurnitureItem[]): void {
    if (!this.visible || !this.design) return;
    this.lastCamPos.copyFrom(camPos);
    this.lastCamForward.copyFrom(camForward);

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.clearRect(0, 0, w, h);

    // Subtle dark architectural radar background + grid
    ctx.fillStyle = '#0c1524';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Pool indicator on Ground Floor
    if (this.design.hasPool && this.activeStorey === 0) {
      const p1 = this.worldToCanvas(-7.4, 13.4);
      const p2 = this.worldToCanvas(3.0, 10.4);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.34)';
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
      ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
    }

    // Double Car Garage footprint on Ground Floor
    if (this.design.hasGarage && this.activeStorey === 0) {
      const g1 = this.worldToCanvas(9.14, -0.4);
      const g2 = this.worldToCanvas(15.54, -7.0);
      ctx.fillStyle = 'rgba(71, 85, 105, 0.42)';
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 2.0;
      ctx.fillRect(g1.x, g1.y, g2.x - g1.x, g2.y - g1.y);
      ctx.strokeRect(g1.x, g1.y, g2.x - g1.x, g2.y - g1.y);
      const gc = this.worldToCanvas(12.34, -3.7);
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = '700 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DOUBLE GARAGE', gc.x, gc.y + 3);
    }

    // Rooms on active storey
    for (const r of this.design.rooms) {
      if ((r.storey ?? 0) !== this.activeStorey) continue;
      const tl = this.worldToCanvas(r.x - r.w * 0.5, r.z + r.d * 0.5);
      const br = this.worldToCanvas(r.x + r.w * 0.5, r.z - r.d * 0.5);
      ctx.fillStyle = 'rgba(30, 58, 95, 0.5)';
      ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

      const center = this.worldToCanvas(r.x, r.z);
      ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
      ctx.font = '600 10.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      const shortName = r.name.replace(/^L\d+\s+/, '').slice(0, 18);
      ctx.fillText(shortName, center.x, center.y + 4);
    }

    // Furniture footprints on active storey
    ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
    for (const f of furniture) {
      if (!f.visible || f.storey !== this.activeStorey || f.category === 'Trees') continue;
      const p = this.worldToCanvas(f.root.position.x, f.root.position.z);
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }

    // Walls + Door ticks
    for (const wall of this.design.walls) {
      if ((wall.storey ?? 0) !== this.activeStorey) continue;
      const a = this.worldToCanvas(wall.x1, wall.z1);
      const b = this.worldToCanvas(wall.x2, wall.z2);
      ctx.strokeStyle = wall.isExterior ? '#93c5fd' : 'rgba(148, 163, 184, 0.78)';
      ctx.lineWidth = wall.isExterior ? 2.6 : 1.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Highlight interactive doors in gold!
      for (const op of wall.openings || []) {
        if (op.kind === 'door' || op.kind === 'glass_slider') {
          const mx = wall.x1 + (wall.x2 - wall.x1) * ((op.tStart + op.tEnd) * 0.5);
          const mz = wall.z1 + (wall.z2 - wall.z1) * ((op.tStart + op.tEnd) * 0.5);
          const dp = this.worldToCanvas(mx, mz);
          ctx.fillStyle = op.kind === 'door' ? '#fbbf24' : '#38bdf8';
          ctx.beginPath();
          ctx.arc(dp.x, dp.y, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Clickable POI pins for tour stops on this storey (enlarged for effortless clicking!)
    this.design.tourStops.forEach((st, idx) => {
      if ((st.storey ?? 0) !== this.activeStorey) return;
      const p = this.worldToCanvas(st.pos[0], st.pos[2]);
      const isHovered = idx === this.hoveredStopIdx;
      const isActive = idx === this.activeStopIdx;

      ctx.beginPath();
      ctx.arc(p.x, p.y, isHovered ? 12 : isActive ? 10.5 : 9, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? '#38bdf8' : isHovered ? '#fbbf24' : 'rgba(212, 176, 106, 0.94)';
      ctx.fill();
      ctx.lineWidth = 2.0;
      ctx.strokeStyle = '#0f172a';
      ctx.stroke();

      ctx.fillStyle = '#0f172a';
      ctx.font = '800 10px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(idx + 1), p.x, p.y + 3.5);
    });

    // Live Camera Position & Viewing Direction FOV Cone!
    const camStorey = Math.max(0, Math.floor(camPos.y / Math.max(1, this.design.storeyHeightM)));
    if (camStorey === this.activeStorey) {
      const cp = this.worldToCanvas(camPos.x, camPos.z);
      // Canvas Y is flipped relative to world +Z
      const yaw = Math.atan2(-camForward.z, camForward.x);
      const coneLen = 28;
      const halfFov = 0.45;

      const grad = ctx.createRadialGradient(cp.x, cp.y, 2, cp.x, cp.y, coneLen);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(cp.x, cp.y);
      ctx.arc(cp.x, cp.y, coneLen, yaw - halfFov, yaw + halfFov);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
    }

    // North compass marker
    ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
    ctx.font = '700 9px Inter, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('N ▲', w - 7, 13);
  }
}
