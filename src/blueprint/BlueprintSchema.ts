export type ProjectCategory = 'residential' | 'corporate';

export interface RoomSpec {
  id: string;
  name: string;
  storey?: number; // 0 = Ground, 1 = L1, 2 = L2, 3 = L3
  x: number;
  z: number;
  w: number;
  d: number;
  floorMaterial: string;
  ceilingHeightM: number;
  hasTimberSoffit?: boolean;
  lightColor?: [number, number, number];
  lightIntensity?: number;
}

export interface WallSegmentSpec {
  id: string;
  storey?: number;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thicknessM: number;
  heightM: number;
  material: string;
  isExterior: boolean;
  openings?: Array<{
    tStart: number;
    tEnd: number;
    sillM: number;
    topM: number;
    kind: 'window' | 'door' | 'glass_slider' | 'garage_door';
  }>;
}

export interface BlueprintDesign {
  id: string;
  name: string;
  category: ProjectCategory;
  subtitle: string;
  totalAreaSqm: number;
  widthM: number;
  depthM: number;
  storeyCount: number;
  storeyHeightM: number;
  hasPool: boolean;
  hasGarage?: boolean;
  isEmptyPlot?: boolean;
  plotWidthM?: number;
  plotDepthM?: number;
  plotGroundMaterial?: string;
  showPlotBoundary?: boolean;
  rooms: RoomSpec[];
  walls: WallSegmentSpec[];
  tourStops: Array<{
    name: string;
    storey?: number;
    pos: [number, number, number];
    look: [number, number, number];
  }>;
}

export const RESIDENTIAL_3BED_BLUEPRINT: BlueprintDesign = {
  id: 'villa-verano-3bed',
  name: 'Villa Verano — 3 Bed Residence',
  category: 'residential',
  subtitle: '3 Bed • Double Garage • Single Storey • 293 m²',
  totalAreaSqm: 293,
  widthM: 18.0,
  depthM: 14.0,
  storeyCount: 1,
  storeyHeightM: 3.6,
  hasPool: true,
  hasGarage: true,
  rooms: [
    {
      id: 'great-room',
      name: 'Great Room & Lounge',
      storey: 0,
      x: -2.0,
      z: 2.5,
      w: 10.0,
      d: 7.0,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 4.1,
      hasTimberSoffit: true,
      lightColor: [1.0, 0.9, 0.76],
      lightIntensity: 1.5,
    },
    {
      id: 'kitchen-dining',
      name: 'Open-Plan Kitchen & Dining',
      storey: 0,
      x: 6.0,
      z: 2.5,
      w: 6.0,
      d: 7.0,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.93, 0.82],
      lightIntensity: 1.4,
    },
    {
      id: 'master-suite',
      name: 'Bedroom 1 — Master Suite',
      storey: 0,
      x: -5.5,
      z: -4.0,
      w: 7.0,
      d: 6.0,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.3,
      lightColor: [1.0, 0.86, 0.7],
      lightIntensity: 1.15,
    },
    {
      id: 'bedroom-2',
      name: 'Bedroom 2 — Garden Suite',
      storey: 0,
      x: 1.0,
      z: -4.0,
      w: 6.0,
      d: 6.0,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.3,
      lightColor: [1.0, 0.88, 0.74],
      lightIntensity: 1.1,
    },
    {
      id: 'bedroom-3',
      name: 'Bedroom 3 — Executive Study',
      storey: 0,
      x: 6.5,
      z: -4.0,
      w: 5.0,
      d: 6.0,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.3,
      lightColor: [1.0, 0.9, 0.78],
      lightIntensity: 1.1,
    },
  ],
  walls: [
    {
      id: 'ext-north-glass',
      storey: 0,
      x1: -9.0,
      z1: 6.0,
      x2: 9.0,
      z2: 6.0,
      thicknessM: 0.28,
      heightM: 4.1,
      material: 'stucco_plaster',
      isExterior: true,
      openings: [
        { tStart: 0.08, tEnd: 0.56, sillM: 0.0, topM: 3.55, kind: 'glass_slider' },
        { tStart: 0.64, tEnd: 0.92, sillM: 0.0, topM: 3.1, kind: 'glass_slider' },
      ],
    },
    {
      id: 'ext-south',
      storey: 0,
      x1: -9.0,
      z1: -7.0,
      x2: 9.0,
      z2: -7.0,
      thicknessM: 0.28,
      heightM: 3.5,
      material: 'sandstone_cladding',
      isExterior: true,
      openings: [
        { tStart: 0.1, tEnd: 0.28, sillM: 0.85, topM: 2.6, kind: 'window' },
        { tStart: 0.44, tEnd: 0.6, sillM: 0.85, topM: 2.6, kind: 'window' },
        { tStart: 0.76, tEnd: 0.9, sillM: 0.85, topM: 2.6, kind: 'window' },
      ],
    },
    {
      id: 'ext-west',
      storey: 0,
      x1: -9.0,
      z1: -7.0,
      x2: -9.0,
      z2: 6.0,
      thicknessM: 0.28,
      heightM: 4.1,
      material: 'sandstone_cladding',
      isExterior: true,
      openings: [
        { tStart: 0.15, tEnd: 0.36, sillM: 0.4, topM: 2.7, kind: 'window' },
        { tStart: 0.58, tEnd: 0.88, sillM: 0.0, topM: 3.4, kind: 'window' },
      ],
    },
    {
      id: 'ext-east',
      storey: 0,
      x1: 9.0,
      z1: -7.0,
      x2: 9.0,
      z2: 6.0,
      thicknessM: 0.28,
      heightM: 3.6,
      material: 'arch_concrete',
      isExterior: true,
      openings: [{ tStart: 0.72, tEnd: 0.84, sillM: 0.0, topM: 2.5, kind: 'door' }],
    },
    {
      id: 'int-spine-wall',
      storey: 0,
      x1: -9.0,
      z1: -1.0,
      x2: 9.0,
      z2: -1.0,
      thicknessM: 0.22,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [
        { tStart: 0.24, tEnd: 0.32, sillM: 0.0, topM: 2.4, kind: 'door' },
        { tStart: 0.54, tEnd: 0.62, sillM: 0.0, topM: 2.4, kind: 'door' },
        { tStart: 0.72, tEnd: 0.79, sillM: 0.0, topM: 2.4, kind: 'door' },
      ],
    },
    {
      id: 'int-bed1-bed2',
      storey: 0,
      x1: -2.0,
      z1: -7.0,
      x2: -2.0,
      z2: -1.0,
      thicknessM: 0.2,
      heightM: 3.3,
      material: 'stucco_plaster',
      isExterior: false,
    },
    {
      id: 'int-bed2-bed3',
      storey: 0,
      x1: 4.0,
      z1: -7.0,
      x2: 4.0,
      z2: -1.0,
      thicknessM: 0.2,
      heightM: 3.3,
      material: 'stucco_plaster',
      isExterior: false,
    },
    {
      id: 'int-feature-fireplace',
      storey: 0,
      x1: -2.85,
      z1: -0.78,
      x2: -0.05,
      z2: -0.78,
      thicknessM: 0.42,
      heightM: 3.4,
      material: 'sandstone_cladding',
      isExterior: false,
    },
  ],
  tourStops: [
    { name: 'Great Room & OLED Lounge', storey: 0, pos: [-6.8, 1.65, 4.4], look: [-1.5, 1.3, 0.5] },
    { name: 'Kitchen & Appliances', storey: 0, pos: [1.8, 1.65, 4.6], look: [6.4, 1.25, 1.2] },
    { name: 'Master Bedroom Suite', storey: 0, pos: [-7.8, 1.6, -2.2], look: [-5.2, 0.85, -5.0] },
    { name: 'Infinity Pool Terrace', storey: 0, pos: [7.8, 1.78, 10.6], look: [-2.0, 1.9, 2.5] },
    { name: 'Double Car Garage', storey: 0, pos: [12.3, 1.68, -10.8], look: [12.3, 1.5, -4.5] },
  ],
};

/**
 * NEW: Double-Storey 4-Bedroom Luxury Villa (390 m²)
 * Ground Floor: Great Room, Kitchen/Dining, Guest Suite 4, Pool Terrace
 * Level 1: Cantilevered Master Suite, Bedroom 2, Bedroom 3, Pyjama Lounge + Balcony
 */
export const RESIDENTIAL_4BED_DOUBLE_BLUEPRINT: BlueprintDesign = {
  id: 'steyn-4bed-double-storey',
  name: 'The Horizon — 4 Bed Double-Storey',
  category: 'residential',
  subtitle: '4 Bed • 4.5 Bath • Spacious Open Plan • Double Garage • 528 m²',
  totalAreaSqm: 528,
  widthM: 22.0,
  depthM: 15.6,
  storeyCount: 2,
  storeyHeightM: 3.55,
  hasPool: true,
  hasGarage: true,
  rooms: [
    // GROUND FLOOR (Storey 0 — Spacious 22m × 15m plan with wide open stair foyer!)
    {
      id: 'gf-great-room',
      name: 'L0 Great Room & Cinema',
      storey: 0,
      x: -3.5,
      z: 2.6,
      w: 15.0,
      d: 8.8,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 3.4,
      hasTimberSoffit: true,
      lightColor: [1.0, 0.9, 0.76],
      lightIntensity: 1.5,
    },
    {
      id: 'gf-kitchen',
      name: 'L0 Chef Kitchen & Dining',
      storey: 0,
      x: 7.5,
      z: 2.6,
      w: 7.0,
      d: 8.8,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.94, 0.84],
      lightIntensity: 1.4,
    },
    {
      id: 'gf-guest-bed4',
      name: 'L0 Bedroom 4 (Guest Suite)',
      storey: 0,
      x: -6.2,
      z: -4.7,
      w: 9.6,
      d: 5.8,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.88, 0.74],
      lightIntensity: 1.2,
    },
    {
      id: 'gf-home-office',
      name: 'L0 Executive Study & Foyer',
      storey: 0,
      x: 4.8,
      z: -4.7,
      w: 12.4,
      d: 5.8,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.92, 0.8],
      lightIntensity: 1.25,
    },
    // UPPER LEVEL 1 (Storey 1 — Generous open Pyjama Lounge & wide 3m stairwell gallery!)
    {
      id: 'l1-master',
      name: 'L1 Master Suite & Balcony',
      storey: 1,
      x: -6.4,
      z: 2.5,
      w: 9.2,
      d: 8.6,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      hasTimberSoffit: true,
      lightColor: [1.0, 0.88, 0.72],
      lightIntensity: 1.35,
    },
    {
      id: 'l1-pyjama',
      name: 'L1 Pyjama Lounge & Stair Gallery',
      storey: 1,
      x: 4.6,
      z: 2.5,
      w: 12.8,
      d: 8.6,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.91, 0.78],
      lightIntensity: 1.25,
    },
    {
      id: 'l1-bed2',
      name: 'L1 Bedroom 2 Suite',
      storey: 1,
      x: -5.5,
      z: -4.7,
      w: 11.0,
      d: 5.8,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.89, 0.75],
      lightIntensity: 1.15,
    },
    {
      id: 'l1-bed3',
      name: 'L1 Bedroom 3 Suite',
      storey: 1,
      x: 5.5,
      z: -4.7,
      w: 11.0,
      d: 5.8,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.4,
      lightColor: [1.0, 0.9, 0.76],
      lightIntensity: 1.15,
    },
  ],
  walls: [
    // STOREY 0 WALLS (-11..+11 X, -7.6..+7.0 Z)
    {
      id: 'ds0-north',
      storey: 0,
      x1: -11.0,
      z1: 7.0,
      x2: 11.0,
      z2: 7.0,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: true,
      openings: [
        { tStart: 0.05, tEnd: 0.56, sillM: 0.0, topM: 3.05, kind: 'glass_slider' },
        { tStart: 0.64, tEnd: 0.94, sillM: 0.0, topM: 3.05, kind: 'glass_slider' },
      ],
    },
    {
      id: 'ds0-south',
      storey: 0,
      x1: -11.0,
      z1: -7.6,
      x2: 11.0,
      z2: -7.6,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'sandstone_cladding',
      isExterior: true,
      openings: [
        { tStart: 0.14, tEnd: 0.34, sillM: 0.8, topM: 2.55, kind: 'window' },
        { tStart: 0.62, tEnd: 0.84, sillM: 0.8, topM: 2.55, kind: 'window' },
      ],
    },
    {
      id: 'ds0-west',
      storey: 0,
      x1: -11.0,
      z1: -7.6,
      x2: -11.0,
      z2: 7.0,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'sandstone_cladding',
      isExterior: true,
      openings: [{ tStart: 0.52, tEnd: 0.88, sillM: 0.0, topM: 3.0, kind: 'window' }],
    },
    {
      id: 'ds0-east',
      storey: 0,
      x1: 11.0,
      z1: -7.6,
      x2: 11.0,
      z2: 7.0,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'arch_concrete',
      isExterior: true,
      openings: [{ tStart: 0.72, tEnd: 0.84, sillM: 0.0, topM: 2.5, kind: 'door' }],
    },
    {
      id: 'ds0-spine',
      storey: 0,
      x1: -11.0,
      z1: -1.8,
      x2: 11.0,
      z2: -1.8,
      thicknessM: 0.22,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [
        { tStart: 0.24, tEnd: 0.33, sillM: 0.0, topM: 2.4, kind: 'door' },
        { tStart: 0.64, tEnd: 0.72, sillM: 0.0, topM: 2.4, kind: 'door' },
      ],
    },
    {
      id: 'ds0-guest-div',
      storey: 0,
      x1: -1.4,
      z1: -7.6,
      x2: -1.4,
      z2: -1.8,
      thicknessM: 0.2,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
    },
    // STOREY 1 WALLS
    {
      id: 'ds1-north',
      storey: 1,
      x1: -11.0,
      z1: 6.8,
      x2: 11.0,
      z2: 6.8,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: true,
      openings: [
        { tStart: 0.05, tEnd: 0.42, sillM: 0.0, topM: 3.0, kind: 'glass_slider' },
        { tStart: 0.54, tEnd: 0.93, sillM: 0.0, topM: 3.0, kind: 'glass_slider' },
      ],
    },
    {
      id: 'ds1-south',
      storey: 1,
      x1: -11.0,
      z1: -7.6,
      x2: 11.0,
      z2: -7.6,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: true,
      openings: [
        { tStart: 0.16, tEnd: 0.36, sillM: 0.75, topM: 2.6, kind: 'window' },
        { tStart: 0.64, tEnd: 0.84, sillM: 0.75, topM: 2.6, kind: 'window' },
      ],
    },
    {
      id: 'ds1-west',
      storey: 1,
      x1: -11.0,
      z1: -7.6,
      x2: -11.0,
      z2: 6.8,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'timber_slats',
      isExterior: true,
      openings: [{ tStart: 0.55, tEnd: 0.86, sillM: 0.3, topM: 2.8, kind: 'window' }],
    },
    {
      id: 'ds1-east',
      storey: 1,
      x1: 11.0,
      z1: -7.6,
      x2: 11.0,
      z2: 6.8,
      thicknessM: 0.28,
      heightM: 3.4,
      material: 'sandstone_cladding',
      isExterior: true,
    },
    {
      id: 'ds1-spine',
      storey: 1,
      x1: -11.0,
      z1: -1.8,
      x2: 11.0,
      z2: -1.8,
      thicknessM: 0.2,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [
        { tStart: 0.24, tEnd: 0.32, sillM: 0.0, topM: 2.4, kind: 'door' },
        { tStart: 0.68, tEnd: 0.76, sillM: 0.0, topM: 2.4, kind: 'door' },
      ],
    },
    {
      id: 'ds1-mid-front',
      storey: 1,
      x1: -1.8,
      z1: -1.8,
      x2: -1.8,
      z2: 6.8,
      thicknessM: 0.2,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [{ tStart: 0.14, tEnd: 0.32, sillM: 0.0, topM: 2.4, kind: 'door' }],
    },
    {
      id: 'ds1-mid-back',
      storey: 1,
      x1: 0.0,
      z1: -7.6,
      x2: 0.0,
      z2: -1.8,
      thicknessM: 0.2,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
    },
  ],
  tourStops: [
    { name: 'L0 Great Room & Cinema', storey: 0, pos: [-8.2, 1.65, 5.0], look: [-2.2, 1.3, 0.2] },
    { name: 'L0 Kitchen & Pool Deck', storey: 0, pos: [2.5, 1.65, 5.4], look: [7.5, 1.25, 1.6] },
    { name: 'L1 Master Suite Panorama', storey: 1, pos: [-8.8, 5.15, 4.8], look: [-5.2, 4.3, 0.5] },
    { name: 'L1 Pyjama Lounge & Stairs', storey: 1, pos: [-0.4, 5.15, 5.2], look: [5.4, 4.55, 1.6] },
    { name: 'Double Car Garage', storey: 0, pos: [14.3, 1.68, -11.4], look: [14.3, 1.5, -4.5] },
    { name: 'Exterior Double-Storey Vista', storey: 0, pos: [15.5, 3.4, 19.2], look: [0.0, 3.4, 1.0] },
  ],
};

/**
 * NEW: Corporate 4-Storey Executive Headquarters (1,120 m²)
 * Level 0: Grand Atrium & Reception
 * Level 1: Tech & Design Studio Floor
 * Level 2: Executive Boardrooms & LED Video Wall Suite
 * Level 3: Penthouse C-Suite & Sky Lounge
 */
function buildCorporate4StoreyBlueprint(): BlueprintDesign {
  const rooms: RoomSpec[] = [];
  const walls: WallSegmentSpec[] = [];
  const floorNames = [
    ['L0 Grand Atrium Lobby', 'L0 Concierge & Lounge'],
    ['L1 Collaborative Tech Studio', 'L1 Breakout Media Wing'],
    ['L2 Executive Boardroom Suite', 'L2 Client Briefing Lounge'],
    ['L3 C-Suite Penthouse Office', 'L3 Sky Bar & Executive Terrace'],
  ];

  for (let s = 0; s < 4; s++) {
    rooms.push(
      {
        id: `c4-l${s}-west`,
        name: floorNames[s][0],
        storey: s,
        x: -4.0,
        z: 0.5,
        w: 14.0,
        d: 14.0,
        floorMaterial: s === 0 ? 'travertine_marble' : 'oak_floor',
        ceilingHeightM: 3.7,
        hasTimberSoffit: s === 0 || s === 3,
        lightColor: [0.98, 0.95, 0.9],
        lightIntensity: 1.45,
      },
      {
        id: `c4-l${s}-east`,
        name: floorNames[s][1],
        storey: s,
        x: 7.0,
        z: 0.5,
        w: 8.0,
        d: 14.0,
        floorMaterial: s === 2 ? 'travertine_marble' : 'oak_floor',
        ceilingHeightM: 3.7,
        lightColor: [0.98, 0.94, 0.88],
        lightIntensity: 1.35,
      }
    );

    walls.push(
      {
        id: `c4-l${s}-north`,
        storey: s,
        x1: -11.0,
        z1: 7.5,
        x2: 11.0,
        z2: 7.5,
        thicknessM: 0.3,
        heightM: 3.7,
        material: 'arch_concrete',
        isExterior: true,
        // Ground floor has terrace sliders; upper tower floors L1-L3 have sealed floor-to-ceiling panoramic curtain-wall windows!
        openings: [{ tStart: 0.05, tEnd: 0.95, sillM: 0.0, topM: 3.35, kind: s === 0 ? 'glass_slider' : 'window' }],
      },
      {
        id: `c4-l${s}-south`,
        storey: s,
        x1: -11.0,
        z1: -6.5,
        x2: 11.0,
        z2: -6.5,
        thicknessM: 0.32,
        heightM: 3.7,
        material: s % 2 === 0 ? 'arch_concrete' : 'sandstone_cladding',
        isExterior: true,
        openings:
          s === 0
            ? [
                { tStart: 0.08, tEnd: 0.38, sillM: 0.6, topM: 3.1, kind: 'window' },
                { tStart: 0.44, tEnd: 0.56, sillM: 0.0, topM: 3.0, kind: 'door' },
                { tStart: 0.62, tEnd: 0.92, sillM: 0.6, topM: 3.1, kind: 'window' },
              ]
            : [
                { tStart: 0.1, tEnd: 0.42, sillM: 0.6, topM: 3.1, kind: 'window' },
                { tStart: 0.58, tEnd: 0.9, sillM: 0.6, topM: 3.1, kind: 'window' },
              ],
      },
      {
        id: `c4-l${s}-west`,
        storey: s,
        x1: -11.0,
        z1: -6.5,
        x2: -11.0,
        z2: 7.5,
        thicknessM: 0.3,
        heightM: 3.7,
        material: 'arch_concrete',
        isExterior: true,
        openings: [{ tStart: 0.08, tEnd: 0.92, sillM: 0.0, topM: 3.35, kind: s === 0 ? 'glass_slider' : 'window' }],
      },
      {
        id: `c4-l${s}-east`,
        storey: s,
        x1: 11.0,
        z1: -6.5,
        x2: 11.0,
        z2: 7.5,
        thicknessM: 0.32,
        heightM: 3.7,
        material: 'sandstone_cladding',
        isExterior: true,
        openings:
          s === 0
            ? [
                { tStart: 0.1, tEnd: 0.32, sillM: 0.5, topM: 3.1, kind: 'window' },
                { tStart: 0.72, tEnd: 0.86, sillM: 0.0, topM: 3.0, kind: 'door' },
              ]
            : [{ tStart: 0.15, tEnd: 0.85, sillM: 0.5, topM: 3.1, kind: 'window' }],
      },
      {
        id: `c4-l${s}-divider`,
        storey: s,
        x1: 3.0,
        z1: -6.5,
        x2: 3.0,
        z2: 7.5,
        thicknessM: 0.2,
        heightM: 3.7,
        material: 'stucco_plaster',
        isExterior: false,
        // Real-world framed office partition: solid walls + 2 wide hinged doors (South -> Elevator Lobby, North -> Private Office Wing) + visible acoustic window!
        openings: [
          { tStart: 0.18, tEnd: 0.32, sillM: 0.0, topM: 2.65, kind: 'door' },
          { tStart: 0.38, tEnd: 0.64, sillM: 0.85, topM: 2.85, kind: 'window' },
          { tStart: 0.70, tEnd: 0.84, sillM: 0.0, topM: 2.65, kind: 'door' },
        ],
      }
    );
  }

  return {
    id: 'metropolis-corporate-4storey',
    name: 'Metropolis HQ — 4-Storey Tower',
    category: 'corporate',
    subtitle: '4 Storeys • Curtain Wall • Boardrooms & C-Suite • 1,232 m²',
    totalAreaSqm: 1232,
    widthM: 22.0,
    depthM: 14.0,
    storeyCount: 4,
    storeyHeightM: 3.9,
    hasPool: false,
    rooms,
    walls,
    tourStops: [
      { name: 'L0 Grand Atrium Lobby', storey: 0, pos: [-9.2, 1.72, 5.4], look: [-3.8, 1.5, -1.5] },
      { name: 'L1 Tech Studio Floor', storey: 1, pos: [-9.0, 5.6, 5.2], look: [-3.8, 4.8, 1.5] },
      { name: 'L2 Executive Boardroom', storey: 2, pos: [-8.8, 9.5, 5.0], look: [-4.2, 8.8, -0.5] },
      { name: 'L3 C-Suite Penthouse', storey: 3, pos: [-8.8, 13.4, 5.0], look: [-3.5, 12.6, -1.0] },
    ],
  };
}

export const CORPORATE_4STOREY_TOWER_BLUEPRINT: BlueprintDesign = buildCorporate4StoreyBlueprint();

export const BLUEPRINT_PRESETS: BlueprintDesign[] = [
  RESIDENTIAL_3BED_BLUEPRINT,
  RESIDENTIAL_4BED_DOUBLE_BLUEPRINT,
  CORPORATE_4STOREY_TOWER_BLUEPRINT,
];

export interface EmptyPlotOptions {
  name: string;
  widthM: number;
  depthM: number;
  groundMaterial: string;
  showBoundary: boolean;
}

/**
 * Generates a clean empty land parcel BlueprintDesign at exact 1:1 metric scale
 * with zero pre-built walls/buildings so the user can populate or import freely.
 */
export function createEmptyPlotBlueprint(opts: EmptyPlotOptions): BlueprintDesign {
  const w = Math.max(8, Math.min(300, Number(opts.widthM) || 25));
  const d = Math.max(8, Math.min(300, Number(opts.depthM) || 40));
  const area = Math.round(w * d);
  const safeName = (opts.name || 'Custom Land Plot').trim();
  const safeId = `custom-plot-${w}x${d}-${Date.now().toString(36)}`;
  const halfW = w * 0.5;
  const halfD = d * 0.5;

  return {
    id: safeId,
    name: safeName,
    category: 'residential',
    subtitle: `Clean Plot • ${w.toFixed(1)} m × ${d.toFixed(1)} m (${area.toLocaleString()} m²)`,
    totalAreaSqm: area,
    widthM: w,
    depthM: d,
    storeyCount: 1,
    storeyHeightM: 3.4,
    hasPool: false,
    hasGarage: false,
    isEmptyPlot: true,
    plotGroundMaterial: opts.groundMaterial || 'garden_lawn_pbr',
    showPlotBoundary: opts.showBoundary !== false,
    rooms: [],
    walls: [],
    tourStops: [
      {
        name: 'Front Stand Entry',
        storey: 0,
        pos: [0, 1.72, -halfD * 0.85],
        look: [0, 1.5, 0],
      },
      {
        name: 'Center Plot (Eye-Level)',
        storey: 0,
        pos: [-halfW * 0.25, 1.72, -halfD * 0.15],
        look: [halfW * 0.2, 1.4, halfD * 0.2],
      },
      {
        name: 'North-East Corner View',
        storey: 0,
        pos: [halfW * 0.72, 1.72, halfD * 0.72],
        look: [0, 1.3, 0],
      },
      {
        name: 'Elevated Stand Overview',
        storey: 0,
        pos: [-halfW * 0.78, Math.max(5.5, Math.min(18, Math.max(w, d) * 0.28)), -halfD * 0.78],
        look: [0, 0.5, 0],
      },
    ],
  };
}
