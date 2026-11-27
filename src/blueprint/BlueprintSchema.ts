export type ProjectCategory = 'residential' | 'corporate';

export interface RoomSpec {
  id: string;
  name: string;
  /** Center X, Z and Width, Depth in exact meters */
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
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thicknessM: number;
  heightM: number;
  material: string;
  isExterior: boolean;
  /** Opening along wall: normalized start..end (0..1), sillHeightM, topHeightM, kind */
  openings?: Array<{
    tStart: number;
    tEnd: number;
    sillM: number;
    topM: number;
    kind: 'window' | 'door' | 'glass_slider';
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
  hasPool: boolean;
  rooms: RoomSpec[];
  walls: WallSegmentSpec[];
  tourStops: Array<{
    name: string;
    pos: [number, number, number];
    look: [number, number, number];
  }>;
}

/**
 * Default Hero Example: Villa Verano — 3-Bedroom Luxury Contemporary Residence (252 m² + Pool Terrace)
 * Carefully engineered at 1:1 metric scale with clean lightmap-friendly room enclosures,
 * double-volume living pavilion, panoramic north glazing, and 3 distinct bedroom suites.
 */
export const RESIDENTIAL_3BED_BLUEPRINT: BlueprintDesign = {
  id: 'villa-verano-3bed',
  name: 'Villa Verano — 3 Bed Residence',
  category: 'residential',
  subtitle: '3 Bed • 2.5 Bath • Double-Volume Living • 252 m²',
  totalAreaSqm: 252,
  widthM: 18.0,
  depthM: 14.0,
  hasPool: true,
  rooms: [
    {
      id: 'great-room',
      name: 'Great Room & Lounge',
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
      x: 6.0,
      z: 2.5,
      w: 6.0,
      d: 7.0,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 3.4,
      hasTimberSoffit: false,
      lightColor: [1.0, 0.93, 0.82],
      lightIntensity: 1.4,
    },
    {
      id: 'master-suite',
      name: 'Bedroom 1 — Master Suite',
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
      name: 'Bedroom 3 — Guest / Study',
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
    // Perimeter exterior walls (18m wide: -9..+9, 14m deep: -7..+7)
    {
      id: 'ext-north-glass',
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
      x1: 9.0,
      z1: -7.0,
      x2: 9.0,
      z2: 6.0,
      thicknessM: 0.28,
      heightM: 3.6,
      material: 'arch_concrete',
      isExterior: true,
      openings: [
        { tStart: 0.45, tEnd: 0.58, sillM: 0.0, topM: 2.5, kind: 'door' }, // Main entry door
      ],
    },
    // Interior partition wall separating living wing (z > -1) from 3-bedroom private wing (z < -1)
    {
      id: 'int-spine-wall',
      x1: -9.0,
      z1: -1.0,
      x2: 9.0,
      z2: -1.0,
      thicknessM: 0.22,
      heightM: 3.4,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [
        { tStart: 0.24, tEnd: 0.32, sillM: 0.0, topM: 2.4, kind: 'door' }, // Master door
        { tStart: 0.54, tEnd: 0.62, sillM: 0.0, topM: 2.4, kind: 'door' }, // Bed 2 door
        { tStart: 0.78, tEnd: 0.86, sillM: 0.0, topM: 2.4, kind: 'door' }, // Bed 3 door
      ],
    },
    // Interior walls between Bedroom 1, Bedroom 2, and Bedroom 3
    {
      id: 'int-bed1-bed2',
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
      x1: 4.0,
      z1: -7.0,
      x2: 4.0,
      z2: -1.0,
      thicknessM: 0.2,
      heightM: 3.3,
      material: 'stucco_plaster',
      isExterior: false,
    },
    // Feature architectural sandstone fireplace divider in Great Room
    {
      id: 'int-feature-fireplace',
      x1: -4.2,
      z1: -0.8,
      x2: -0.8,
      z2: -0.8,
      thicknessM: 0.65,
      heightM: 4.0,
      material: 'sandstone_cladding',
      isExterior: false,
    },
  ],
  tourStops: [
    { name: 'Great Room & Pool View', pos: [-5.8, 1.68, 0.8], look: [1.5, 1.6, 5.2] },
    { name: 'Kitchen & Calacatta Island', pos: [1.8, 1.68, 3.6], look: [6.8, 1.4, 1.2] },
    { name: 'Master Bedroom Suite', pos: [-7.5, 1.65, -2.5], look: [-4.5, 1.2, -5.6] },
    { name: 'Bedroom 2 — Garden Suite', pos: [-0.8, 1.65, -2.4], look: [2.2, 1.2, -5.5] },
    { name: 'Bedroom 3 — Executive Study', pos: [5.0, 1.65, -2.4], look: [7.6, 1.2, -5.5] },
    { name: 'Infinity Pool Terrace', pos: [6.5, 1.72, 9.6], look: [-2.5, 1.8, 2.0] },
  ],
};

/**
 * Corporate Architecture Preset: Metropolis Plaza — Double-Height Lobby & Executive Suites (420 m²)
 */
export const CORPORATE_LOBBY_BLUEPRINT: BlueprintDesign = {
  id: 'metropolis-corporate-lobby',
  name: 'Metropolis Plaza — Corporate Atrium',
  category: 'corporate',
  subtitle: 'Executive Lobby • Glass Curtain Wall • Boardrooms • 420 m²',
  totalAreaSqm: 420,
  widthM: 24.0,
  depthM: 17.5,
  hasPool: false,
  rooms: [
    {
      id: 'main-atrium',
      name: 'Main Entrance Atrium',
      x: -3.0,
      z: 1.5,
      w: 16.0,
      d: 13.0,
      floorMaterial: 'travertine_marble',
      ceilingHeightM: 6.2,
      hasTimberSoffit: true,
      lightColor: [1.0, 0.95, 0.88],
      lightIntensity: 1.7,
    },
    {
      id: 'boardroom-wing',
      name: 'Executive Boardroom & Reception',
      x: 8.5,
      z: 1.5,
      w: 7.0,
      d: 13.0,
      floorMaterial: 'oak_floor',
      ceilingHeightM: 3.6,
      lightColor: [0.98, 0.94, 0.86],
      lightIntensity: 1.4,
    },
  ],
  walls: [
    {
      id: 'corp-north-curtain',
      x1: -11.0,
      z1: 8.0,
      x2: 12.0,
      z2: 8.0,
      thicknessM: 0.3,
      heightM: 6.2,
      material: 'arch_concrete',
      isExterior: true,
      openings: [{ tStart: 0.06, tEnd: 0.94, sillM: 0.0, topM: 5.7, kind: 'glass_slider' }],
    },
    {
      id: 'corp-south',
      x1: -11.0,
      z1: -5.0,
      x2: 12.0,
      z2: -5.0,
      thicknessM: 0.35,
      heightM: 6.2,
      material: 'arch_concrete',
      isExterior: true,
    },
    {
      id: 'corp-west-curtain',
      x1: -11.0,
      z1: -5.0,
      x2: -11.0,
      z2: 8.0,
      thicknessM: 0.3,
      heightM: 6.2,
      material: 'arch_concrete',
      isExterior: true,
      openings: [{ tStart: 0.1, tEnd: 0.9, sillM: 0.0, topM: 5.7, kind: 'glass_slider' }],
    },
    {
      id: 'corp-east',
      x1: 12.0,
      z1: -5.0,
      x2: 12.0,
      z2: 8.0,
      thicknessM: 0.35,
      heightM: 6.2,
      material: 'sandstone_cladding',
      isExterior: true,
    },
    {
      id: 'corp-boardroom-divider',
      x1: 5.0,
      z1: -5.0,
      x2: 5.0,
      z2: 8.0,
      thicknessM: 0.22,
      heightM: 3.6,
      material: 'stucco_plaster',
      isExterior: false,
      openings: [{ tStart: 0.2, tEnd: 0.78, sillM: 0.0, topM: 3.1, kind: 'glass_slider' }],
    },
  ],
  tourStops: [
    { name: 'Atrium Reception Vista', pos: [-8.5, 1.72, 5.2], look: [4.5, 2.2, -1.5] },
    { name: 'Executive Boardroom', pos: [6.8, 1.7, 4.8], look: [9.5, 1.5, -2.5] },
    { name: 'Curtain Wall Mezzanine', pos: [-6.5, 4.6, -2.8], look: [4.0, 2.2, 5.5] },
  ],
};
