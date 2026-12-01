import {
  Scene,
  TransformNode,
  Mesh,
  MeshBuilder,
  ShaderMaterial,
  PBRMaterial,
  StandardMaterial,
  Color3,
  Vector3,
  AbstractMesh,
  PointLight,
} from '@babylonjs/core';
import { AssetMaterialManager } from '../library/AssetMaterialManager';

export interface SuperDuperPoolParams {
  widthM: number;       // 3..18
  lengthM: number;      // 4..24
  depthM: number;       // 1.0..2.8
  copingWidthM: number; // 0.35..1.4
  copingMatId: string;
  basinStyle: 'teal_mosaic' | 'cobalt_med' | 'resort_slate' | 'turquoise_sand';
  waterClarity: number; // 0.25..0.85
  rippleSpeed: number;  // 0.2..2.2
  nightLedsOn: boolean;
}

export interface PlacedSuperDuperPool {
  id: string;
  root: TransformNode;
  params: SuperDuperPoolParams;
  meshes: AbstractMesh[];
  waterMesh: Mesh | null;
  waterMat: ShaderMaterial | null;
  ledLight: PointLight | null;
  groundY: number;
}

/**
 * Super Duper Parametric Swimming Pool System:
 * - Drops flush into ANY scene or sculpted terrain going DOWNWARDS (CubeGrid-style terrain excavation!)
 * - Full Draggable Zero-Blur Radial Pie Menu with live Width, Length, Depth, Coping Material,
 *   Basin Tile Style, Water Clarity, Ripple Speed & Underwater Night LED controls!
 */
export class SuperDuperPoolSystem {
  private scene: Scene;
  private matMgr: AssetMaterialManager;
  public pools: PlacedSuperDuperPool[] = [];
  private pieEl: HTMLDivElement | null = null;
  private piePos = { x: 0, y: 0, initialized: false };
  private time = 0;

  public onCarveTerrain?: (cx: number, cz: number, widthM: number, lengthM: number, depthM: number, surfaceY: number) => void;

  constructor(scene: Scene, matMgr: AssetMaterialManager) {
    this.scene = scene;
    this.matMgr = matMgr;
  }

  public spawnPoolAt(pos: Vector3, partial?: Partial<SuperDuperPoolParams>): PlacedSuperDuperPool {
    const id = `sd_pool_${Date.now()}_${this.pools.length}`;
    const root = new TransformNode(`SuperDuper_Pool_${id}`, this.scene);
    root.position.set(pos.x, pos.y, pos.z);
    root.metadata = { isSuperDuperPool: true, poolId: id, label: 'Super Duper Parametric Pool' };

    const params: SuperDuperPoolParams = {
      widthM: partial?.widthM ?? 5.5,
      lengthM: partial?.lengthM ?? 11.0,
      depthM: partial?.depthM ?? 1.65,
      copingWidthM: partial?.copingWidthM ?? 0.65,
      copingMatId: partial?.copingMatId ?? 'travertine_paver_2k',
      basinStyle: partial?.basinStyle ?? 'teal_mosaic',
      waterClarity: partial?.waterClarity ?? 0.52,
      rippleSpeed: partial?.rippleSpeed ?? 1.0,
      nightLedsOn: partial?.nightLedsOn ?? true,
    };

    const pool: PlacedSuperDuperPool = {
      id,
      root,
      params,
      meshes: [],
      waterMesh: null,
      waterMat: null,
      ledLight: null,
      groundY: pos.y,
    };
    this.pools.push(pool);
    this.rebuildPoolGeometry(pool);
    this.openDraggablePie(pool);
    return pool;
  }

  public getPoolByMesh(mesh: AbstractMesh | TransformNode | null): PlacedSuperDuperPool | null {
    if (!mesh) return null;
    let cur: TransformNode | AbstractMesh | null = mesh;
    while (cur) {
      if (cur.metadata?.isSuperDuperPool && cur.metadata?.poolId) {
        return this.pools.find((p) => p.id === cur!.metadata.poolId) || null;
      }
      cur = cur.parent as TransformNode | null;
    }
    return null;
  }

  public rebuildPoolGeometry(pool: PlacedSuperDuperPool): void {
    // Clean previous geometry
    for (const m of pool.meshes) m.dispose();
    pool.meshes = [];
    pool.waterMesh = null;
    if (pool.waterMat) { pool.waterMat.dispose(); pool.waterMat = null; }
    if (pool.ledLight) { pool.ledLight.dispose(); pool.ledLight = null; }

    const p = pool.params;
    const W = p.widthM;
    const L = p.lengthM;
    const D = p.depthM;
    const C = p.copingWidthM;

    // 1. CubeGrid-style Terrain Excavation: depress terrain downwards inside pool footprint so ZERO grass pokes through!
    this.onCarveTerrain?.(pool.root.position.x, pool.root.position.z, W + 0.2, L + 0.2, D + 0.25, pool.root.position.y);

    const copingMat = this.matMgr.getMaterial(p.copingMatId);
    const basinMat = this.buildBasinMaterial(p.basinStyle);
    const meta = { isSuperDuperPool: true, poolId: pool.id, label: `Super Duper Pool (${W.toFixed(1)}m × ${L.toFixed(1)}m)` };

    // 2. Flush Perimeter Travertine/Stone Coping Surround (sits +3.5cm above ground going downwards!)
    const addBox = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: PBRMaterial | StandardMaterial) => {
      const b = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
      b.position.set(x, y, z);
      b.material = mat;
      b.parent = pool.root;
      b.receiveShadows = true;
      b.metadata = meta;
      pool.meshes.push(b);
      return b;
    };

    const copH = 0.16;
    const copY = 0.08 - copH * 0.5;
    addBox(`${pool.id}_CopN`, W + C * 2, copH, C, 0, copY, L * 0.5 + C * 0.5, copingMat);
    addBox(`${pool.id}_CopS`, W + C * 2, copH, C, 0, copY, -L * 0.5 - C * 0.5, copingMat);
    addBox(`${pool.id}_CopW`, C, copH, L, -W * 0.5 - C * 0.5, copY, 0, copingMat);
    addBox(`${pool.id}_CopE`, C, copH, L, W * 0.5 + C * 0.5, copY, 0, copingMat);

    // 3. Recessed Underwater Mosaic Basin going DOWNWARDS (-D below ground level!) + Visible Mosaic Floor Deck!
    const wallT = 0.12;
    addBox(`${pool.id}_FloorDeep`, W + wallT * 2, 0.14, L + wallT * 2, 0, -D, 0, basinMat);
    // Crisp mosaic liner right beneath water (+0.02m) so even on un-carved flat planes the pool NEVER clips green grass!
    addBox(`${pool.id}_FloorLiner`, W - 0.02, 0.02, L - 0.02, 0, 0.022, 0, basinMat);
    addBox(`${pool.id}_WallN`, W + wallT * 2, D + 0.08, wallT, 0, -D * 0.5 + 0.04, L * 0.5 + wallT * 0.5, basinMat);
    addBox(`${pool.id}_WallS`, W + wallT * 2, D + 0.08, wallT, 0, -D * 0.5 + 0.04, -L * 0.5 - wallT * 0.5, basinMat);
    addBox(`${pool.id}_WallW`, wallT, D + 0.08, L, -W * 0.5 - wallT * 0.5, -D * 0.5 + 0.04, 0, basinMat);
    addBox(`${pool.id}_WallE`, wallT, D + 0.08, L, W * 0.5 + wallT * 0.5, -D * 0.5 + 0.04, 0, basinMat);

    // 4. Animated Next-Gen Beer-Lambert + Voronoi Caustics Water Surface (flush inside the coping lip at +0.065m!)
    const waterMat = new ShaderMaterial(
      `${pool.id}_WaterShader`,
      this.scene,
      { vertex: 'archvizPoolWater', fragment: 'archvizPoolWater' },
      {
        attributes: ['position', 'uv'],
        uniforms: ['world', 'worldViewProjection', 'uTime', 'uCamPos', 'uSunDir', 'uSunColor', 'uNightFactor'],
        needAlphaBlending: true,
      }
    );
    waterMat.backFaceCulling = false;
    waterMat.disableDepthWrite = true;
    waterMat.setFloat('uTime', 0);
    waterMat.setVector3('uCamPos', this.scene.activeCamera?.globalPosition || new Vector3(0, 6, 12));
    waterMat.setVector3('uSunDir', new Vector3(0.45, 0.72, 0.45).normalize());
    waterMat.setColor3('uSunColor', new Color3(1.0, 0.96, 0.9));
    waterMat.setFloat('uNightFactor', p.nightLedsOn ? 0.18 : 0.0);

    const water = MeshBuilder.CreateGround(`${pool.id}_Water`, { width: W - 0.02, height: L - 0.02, subdivisions: 24 }, this.scene);
    water.position.set(0, 0.065, 0);
    water.material = waterMat;
    water.parent = pool.root;
    water.alphaIndex = 12;
    water.metadata = meta;
    pool.meshes.push(water);
    pool.waterMesh = water;
    pool.waterMat = waterMat;

    // 5. Optional Underwater Night Aqua LED Glow
    if (p.nightLedsOn) {
      const led = new PointLight(`${pool.id}_AquaLED`, new Vector3(0, -0.35, 0), this.scene);
      led.diffuse = Color3.FromHexString('#38e8ff');
      led.intensity = 1.35;
      led.range = Math.max(W, L) * 1.1;
      led.parent = pool.root;
      pool.ledLight = led;
    }
  }

  private buildBasinMaterial(style: SuperDuperPoolParams['basinStyle']): PBRMaterial {
    if (style === 'teal_mosaic') {
      return this.matMgr.getMaterial('pool_mosaic_teal');
    }
    const mat = new PBRMaterial(`SD_PoolBasin_${style}_${Date.now()}`, this.scene);
    const hex =
      style === 'cobalt_med' ? '#13548a' : style === 'resort_slate' ? '#25323a' : '#2ea8a0';
    mat.albedoColor = Color3.FromHexString(hex);
    mat.roughness = 0.26;
    mat.metallic = 0.04;
    return mat;
  }

  public update(dt: number, sunDir: Vector3, sunColor: Color3, timeHour: number): void {
    if (this.pools.length === 0) return;
    this.time += Math.min(0.05, Math.max(0.001, dt));
    const camPos = this.scene.activeCamera?.globalPosition || new Vector3(0, 6, 12);
    const isNight = timeHour >= 18.2 || timeHour <= 6.2 ? 1.0 : 0.0;
    for (const pool of this.pools) {
      if (!pool.waterMat) continue;
      pool.waterMat.setFloat('uTime', this.time * pool.params.rippleSpeed);
      pool.waterMat.setVector3('uCamPos', camPos);
      pool.waterMat.setVector3('uSunDir', sunDir);
      pool.waterMat.setColor3('uSunColor', sunColor);
      pool.waterMat.setFloat('uNightFactor', pool.params.nightLedsOn ? Math.max(isNight, 0.12) : isNight * 0.6);
      if (pool.ledLight) {
        pool.ledLight.setEnabled(pool.params.nightLedsOn && isNight > 0.2);
      }
    }
  }

  public closePie(): void {
    if (this.pieEl) {
      this.pieEl.remove();
      this.pieEl = null;
    }
  }

  public openDraggablePie(pool: PlacedSuperDuperPool): void {
    this.closePie();
    if (!this.piePos.initialized) {
      this.piePos = { x: Math.round(window.innerWidth * 0.52), y: Math.round(window.innerHeight * 0.50), initialized: true };
    }

    const wrap = document.createElement('div');
    wrap.id = 'superDuperPoolPie';
    wrap.style.cssText = `position:fixed;left:${this.piePos.x}px;top:${this.piePos.y}px;transform:translate(-50%,-50%);width:440px;height:440px;z-index:9660;pointer-events:none;`;

    const hub = document.createElement('div');
    hub.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:138px;height:138px;border-radius:999px;background:rgba(15,23,42,0.95);border:2px solid #22d3ee;color:#f8fafc;cursor:grab;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:8px;box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;';
    hub.innerHTML = `<span style="font-size:9px;color:#22d3ee;font-weight:800;letter-spacing:0.06em">SUPER DUPER</span><span style="font-size:11px;font-weight:700">🏊 PARAMETRIC POOL</span><span style="font-size:9px;color:#94a3b8">✥ Drag to Move</span>`;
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

    const p = pool.params;
    const copingOpts = [
      { id: 'travertine_paver_2k', label: 'TRAVERTINE' },
      { id: 'arch_concrete', label: 'GREY CONCRETE' },
      { id: 'cedar_slats_2k', label: 'CEDAR DECK' },
      { id: 'charcoal_slate', label: 'CHARCOAL SLATE' },
      { id: 'travertine_marble', label: 'WHITE PORCELAIN' },
    ];
    const basinOpts: Array<{ id: SuperDuperPoolParams['basinStyle']; label: string }> = [
      { id: 'teal_mosaic', label: 'TEAL MOSAIC 2K' },
      { id: 'cobalt_med', label: 'COBALT BLUE' },
      { id: 'resort_slate', label: 'RESORT SLATE' },
      { id: 'turquoise_sand', label: 'TURQUOISE SAND' },
    ];

    type Pod =
      | { kind: 'range'; label: string; min: number; max: number; step: number; val: number; fmt: (v: number) => string; onChange: (v: number) => void }
      | { kind: 'cycle'; label: string; val: string; onClick: () => void };

    const curCop = copingOpts.find((c) => c.id === p.copingMatId) || copingOpts[0];
    const curBasin = basinOpts.find((b) => b.id === p.basinStyle) || basinOpts[0];

    const pods: Pod[] = [
      { kind: 'range', label: 'Width (m)', min: 3, max: 18, step: 0.5, val: p.widthM, fmt: (v) => `${v.toFixed(1)}m`, onChange: (v) => { p.widthM = v; this.rebuildPoolGeometry(pool); } },
      { kind: 'range', label: 'Length (m)', min: 4, max: 24, step: 0.5, val: p.lengthM, fmt: (v) => `${v.toFixed(1)}m`, onChange: (v) => { p.lengthM = v; this.rebuildPoolGeometry(pool); } },
      { kind: 'range', label: 'Depth (m)', min: 1.0, max: 2.8, step: 0.1, val: p.depthM, fmt: (v) => `${v.toFixed(1)}m`, onChange: (v) => { p.depthM = v; this.rebuildPoolGeometry(pool); } },
      {
        kind: 'cycle',
        label: 'Coping Material',
        val: curCop.label,
        onClick: () => {
          p.copingMatId = copingOpts[(copingOpts.indexOf(curCop) + 1) % copingOpts.length].id;
          this.rebuildPoolGeometry(pool);
          this.openDraggablePie(pool);
        },
      },
      {
        kind: 'cycle',
        label: 'Basin Tile',
        val: curBasin.label,
        onClick: () => {
          p.basinStyle = basinOpts[(basinOpts.indexOf(curBasin) + 1) % basinOpts.length].id;
          this.rebuildPoolGeometry(pool);
          this.openDraggablePie(pool);
        },
      },
      { kind: 'range', label: 'Ripple Speed', min: 0.2, max: 2.2, step: 0.1, val: p.rippleSpeed, fmt: (v) => `${v.toFixed(1)}×`, onChange: (v) => { p.rippleSpeed = v; } },
      {
        kind: 'cycle',
        label: 'Night Aqua LEDs',
        val: p.nightLedsOn ? 'ON' : 'OFF',
        onClick: () => {
          p.nightLedsOn = !p.nightLedsOn;
          this.rebuildPoolGeometry(pool);
          this.openDraggablePie(pool);
        },
      },
    ];

    const rad = 160;
    pods.forEach((pod, i) => {
      const ang = (i / pods.length) * Math.PI * 2 - Math.PI * 0.5;
      const x = 220 + Math.cos(ang) * rad;
      const y = 220 + Math.sin(ang) * rad;
      const card = document.createElement('div');
      card.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:128px;padding:7px 9px;border-radius:11px;background:rgba(15,23,42,0.94);border:1px solid rgba(34,211,238,0.45);color:#f8fafc;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,0.45);font-size:10px;`;
      if (pod.kind === 'cycle') {
        card.style.cursor = 'pointer';
        card.innerHTML = `<div style="color:#94a3b8;font-size:9px">${pod.label}</div><div style="font-weight:700;color:#67e8f9;margin-top:2px">${pod.val} ↻</div>`;
        card.addEventListener('click', pod.onClick);
      } else {
        const valSpan = document.createElement('span');
        valSpan.style.cssText = 'color:#22d3ee;font-weight:700';
        valSpan.textContent = pod.fmt(pod.val);
        const head = document.createElement('div');
        head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:9.5px';
        head.innerHTML = `<span style="color:#cbd5e1">${pod.label}</span>`;
        head.appendChild(valSpan);
        const inp = document.createElement('input');
        inp.type = 'range'; inp.min = String(pod.min); inp.max = String(pod.max); inp.step = String(pod.step); inp.value = String(pod.val);
        inp.style.cssText = 'width:100%;accent-color:#22d3ee;cursor:pointer;';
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

  public exportAll(): Array<{ pos: [number, number, number]; params: Record<string, unknown> }> {
    return this.pools
      .filter((p) => p.root.isEnabled())
      .map((p) => ({
        pos: [
          Math.round(p.root.position.x * 1000) / 1000,
          Math.round(p.root.position.y * 1000) / 1000,
          Math.round(p.root.position.z * 1000) / 1000,
        ],
        params: { ...(p.params as unknown as Record<string, unknown>) },
      }));
  }

  public restoreAll(saved?: Array<{ pos: [number, number, number]; params: Record<string, unknown> }>): void {
    this.clearAll();
    if (!saved || saved.length === 0) return;
    for (const item of saved) {
      const p = this.spawnPoolAt(
        new Vector3(item.pos[0], item.pos[1], item.pos[2]),
        item.params as Partial<SuperDuperPoolParams>
      );
      if (p) this.closePie();
    }
  }

  public clearAll(): void {
    this.closePie();
    for (const pool of this.pools) {
      for (const m of pool.meshes) m.dispose();
      if (pool.waterMat) pool.waterMat.dispose();
      if (pool.ledLight) pool.ledLight.dispose();
      pool.root.dispose();
    }
    this.pools = [];
  }
}
