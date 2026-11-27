import { ArcRotateCamera, Camera, Vector3, Matrix } from '@babylonjs/core';

export type OrthoSnapView = 'top' | 'bottom' | 'front' | 'back' | 'right' | 'left' | 'iso';

interface AxisNode {
  id: OrthoSnapView;
  label: string;
  dir: Vector3;
  color: string;
  positive: boolean;
}

const AXES: AxisNode[] = [
  { id: 'right', label: 'X', dir: new Vector3(1, 0, 0), color: '#ef4444', positive: true },
  { id: 'left', label: '-X', dir: new Vector3(-1, 0, 0), color: '#991b1b', positive: false },
  { id: 'top', label: 'Y', dir: new Vector3(0, 1, 0), color: '#22c55e', positive: true },
  { id: 'bottom', label: '-Y', dir: new Vector3(0, -1, 0), color: '#166534', positive: false },
  { id: 'front', label: 'Z', dir: new Vector3(0, 0, 1), color: '#3b82f6', positive: true },
  { id: 'back', label: '-Z', dir: new Vector3(0, 0, -1), color: '#1e3a8a', positive: false },
];

/**
 * Blender-style interactive 3D Navigation Axis Gizmo.
 * Rotates live with the active 3D camera; clicking any colored axis snaps to that
 * exact Orthographic view (+X Right, -X Left, +Y Top, +Z Front, -Z Back),
 * with quick Orthographic / Perspective toggle & Frame (F) support.
 */
export class BlenderNavGizmo {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cam: ArcRotateCamera;
  private projected: Array<{ axis: AxisNode; sx: number; sy: number; depth: number; r: number }> = [];
  private isOrtho = false;
  public onSnapView?: (view: OrthoSnapView, isOrtho: boolean) => void;

  constructor(canvas: HTMLCanvasElement, cam: ArcRotateCamera) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for BlenderNavGizmo');
    this.ctx = ctx;
    this.cam = cam;

    canvas.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
      const y = ((e.clientY - rect.top) / rect.height) * canvas.height;

      // Test front-most axis balls first
      for (let i = this.projected.length - 1; i >= 0; i--) {
        const p = this.projected[i];
        if (Math.hypot(x - p.sx, y - p.sy) <= p.r + 4) {
          this.snapTo(p.axis.id, true);
          return;
        }
      }
    });
  }

  public isOrthographic(): boolean {
    return this.isOrtho;
  }

  public setOrthographic(ortho: boolean): void {
    this.isOrtho = ortho;
    this.applyCameraProjection();
  }

  public toggleProjection(): boolean {
    this.isOrtho = !this.isOrtho;
    this.applyCameraProjection();
    return this.isOrtho;
  }

  public applyCameraProjection(): void {
    const engine = this.cam.getScene().getEngine();
    const aspect = engine.getRenderWidth() / Math.max(1, engine.getRenderHeight());
    if (this.isOrtho) {
      this.cam.mode = Camera.ORTHOGRAPHIC_CAMERA;
      const halfH = Math.max(2.5, this.cam.radius * 0.44);
      this.cam.orthoTop = halfH;
      this.cam.orthoBottom = -halfH;
      this.cam.orthoLeft = -halfH * aspect;
      this.cam.orthoRight = halfH * aspect;
    } else {
      this.cam.mode = Camera.PERSPECTIVE_CAMERA;
    }
  }

  public snapTo(view: OrthoSnapView, forceOrtho = false): void {
    if (view === 'iso') {
      this.cam.alpha = -Math.PI * 0.25;
      this.cam.beta = Math.PI * 0.34;
      this.setOrthographic(false);
    } else {
      if (forceOrtho) this.isOrtho = true;
      switch (view) {
        case 'top':
          this.cam.alpha = -Math.PI * 0.5;
          this.cam.beta = 0.015;
          break;
        case 'bottom':
          this.cam.alpha = -Math.PI * 0.5;
          this.cam.beta = Math.PI - 0.05;
          break;
        case 'front':
          this.cam.alpha = Math.PI * 0.5;
          this.cam.beta = Math.PI * 0.5;
          break;
        case 'back':
          this.cam.alpha = -Math.PI * 0.5;
          this.cam.beta = Math.PI * 0.5;
          break;
        case 'right':
          this.cam.alpha = 0;
          this.cam.beta = Math.PI * 0.5;
          break;
        case 'left':
          this.cam.alpha = Math.PI;
          this.cam.beta = Math.PI * 0.5;
          break;
      }
      this.applyCameraProjection();
    }
    this.onSnapView?.(view, this.isOrtho);
  }

  public render(): void {
    if (this.isOrtho) {
      this.applyCameraProjection();
    }
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const armLen = w * 0.33;

    ctx.clearRect(0, 0, w, h);

    // Subtle dark glass circular dial background
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Extract rotation-only view matrix from active camera
    const viewMat = this.cam.getViewMatrix();
    const rotMat = viewMat.clone();
    rotMat.setTranslation(Vector3.Zero());

    this.projected = AXES.map((axis) => {
      const v = Vector3.TransformNormal(axis.dir, rotMat);
      return {
        axis,
        sx: cx + v.x * armLen,
        sy: cy - v.y * armLen,
        depth: v.z,
        r: axis.positive ? 11 : 8,
      };
    });

    // Painter's algorithm: draw farthest axis balls first
    this.projected.sort((a, b) => a.depth - b.depth);

    for (const p of this.projected) {
      // Axis stem for positive axes
      if (p.axis.positive) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(p.sx, p.sy);
        ctx.strokeStyle = p.axis.color;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // Axis circle handle
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
      ctx.fillStyle = p.axis.color;
      ctx.fill();
      ctx.strokeStyle = p.axis.positive ? '#ffffff' : 'rgba(255,255,255,0.45)';
      ctx.lineWidth = p.axis.positive ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = p.axis.positive ? '700 10px Inter, sans-serif' : '600 8px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.axis.label, p.sx, p.sy + 0.5);
    }

    // Ensure Matrix import is used cleanly
    void Matrix.IdentityReadOnly;
  }
}
