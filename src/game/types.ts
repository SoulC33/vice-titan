export const WORLD_CONFIG = {
  ISLAND_HALF_X: 112,
  ISLAND_HALF_Z: 112,
  BEACH_EAST_END: 146,
  BEACH_SOUTH_END: 140,
  GROUND_Y: 1.6,
  SIDEWALK_Y: 1.74,
  ROAD_Y: 1.63,
  SEA_LEVEL: 0.0,
  ROAD_COORDS: [-90, -30, 30, 90] as readonly number[],
  ROAD_WIDTH: 14,
  LANE_OFFSET: 3.35,
  SIDEWALK_MARGIN: 3.0,
  BLOCK_CENTERS: [-60, 0, 60] as readonly number[],
  WORLD_PLAY_RADIUS: 270,
  MAX_ALTITUDE: 155,
} as const;

export type GamePhase = 'title' | 'playing' | 'wasted';
export type TimeOfDay = 'sunset' | 'night' | 'day';
export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export interface GameSettings {
  // Sound
  muted: boolean;
  masterVolume: number; // 0..100
  sfxVolume: number; // 0..100
  ambientVolume: number; // 0..100
  // Graphics (Video)
  quality: GraphicsQuality;
  shadows: boolean;
  skyProps: boolean;
  postFx: boolean;
  fov: number; // 50..85
  exposure: number; // 0.75..1.4
  // Game
  mouseSensitivity: number; // 0.4..2.0
  invertY: boolean;
  cameraShake: boolean;
  showRadar: boolean;
  autoTurn: boolean;
  godMode: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  muted: false,
  masterVolume: 80,
  sfxVolume: 90,
  ambientVolume: 75,
  quality: 'ultra',
  shadows: true,
  skyProps: true,
  postFx: true,
  fov: 62,
  exposure: 1.08,
  mouseSensitivity: 1.0,
  invertY: false,
  cameraShake: true,
  showRadar: true,
  autoTurn: true,
  godMode: false,
};

export interface RadarBlip {
  x: number;
  z: number;
  kind: 'police' | 'heli' | 'car' | 'boat' | 'ring' | 'jet' | 'orb' | 'beacon' | 'boss';
}

export interface BuildingRadarRect {
  x: number;
  z: number;
  w: number;
  d: number;
  intact: boolean;
}

export interface ActiveChallenge {
  title: string;
  progress: number;
  goal: number;
  reward: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  timeOfDay: TimeOfDay;
  health: number;
  maxHealth: number;
  energy: number;
  maxEnergy: number;
  wantedStars: number;
  wantedHeat: number;
  evading: boolean;
  evadeProgress: number;
  score: number;
  bestScore: number;
  rankTitle: string;
  combo: number;
  comboTimerPct: number;
  ringsCleared: number;
  overchargeTimer: number;
  whirlwindActive: boolean;
  challenge: ActiveChallenge | null;
  bossActive: boolean;
  bossHpPct: number;
  speedKmh: number;
  altitudeM: number;
  isFlying: boolean;
  isBoosting: boolean;
  isFiringLaser: boolean;
  isFreezing: boolean;
  isGrabbingVehicle: boolean;
  canGrabVehicle: boolean;
  buildingsDestroyed: number;
  buildingsTotal: number;
  vehiclesDestroyed: number;
  policeDefeated: number;
  muted: boolean;
  pointerLocked: boolean;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  statusNote: string;
  radarBlips: RadarBlip[];
  buildingRects: BuildingRadarRect[];
}

export function getGroundHeight(x: number, z: number): number {
  const { ISLAND_HALF_X, ISLAND_HALF_Z, BEACH_EAST_END, BEACH_SOUTH_END, GROUND_Y, ROAD_COORDS, ROAD_WIDTH } =
    WORLD_CONFIG;

  const insideCore = Math.abs(x) <= ISLAND_HALF_X && Math.abs(z) <= ISLAND_HALF_Z;
  if (insideCore) {
    // Check if on road surface vs sidewalk/block plaza
    for (let i = 0; i < ROAD_COORDS.length; i++) {
      const rc = ROAD_COORDS[i];
      if (Math.abs(x - rc) <= ROAD_WIDTH * 0.5 || Math.abs(z - rc) <= ROAD_WIDTH * 0.5) {
        return GROUND_Y + 0.03;
      }
    }
    return GROUND_Y + 0.14;
  }

  // East sandy beach slope
  if (x > ISLAND_HALF_X && x <= BEACH_EAST_END && Math.abs(z) <= BEACH_SOUTH_END) {
    const t = Math.min(1, (x - ISLAND_HALF_X) / (BEACH_EAST_END - ISLAND_HALF_X));
    const zEdge =
      Math.abs(z) > ISLAND_HALF_Z
        ? Math.min(1, (Math.abs(z) - ISLAND_HALF_Z) / (BEACH_SOUTH_END - ISLAND_HALF_Z))
        : 0;
    const beachSlope = (1 - t) * 1.45 - t * 1.15;
    const southBlend = Math.max(0, 1 - zEdge * 1.15);
    return Math.max(-2.5, beachSlope * southBlend - (1 - southBlend) * 1.4);
  }

  // South sandy beach slope
  if (z > ISLAND_HALF_Z && z <= BEACH_SOUTH_END && x >= -ISLAND_HALF_X && x <= BEACH_EAST_END) {
    const t = Math.min(1, (z - ISLAND_HALF_Z) / (BEACH_SOUTH_END - ISLAND_HALF_Z));
    return (1 - t) * 1.4 - t * 1.2;
  }

  // Wooden pier on east coast (centered at z = 0, x from 112 to 188, width 10)
  if (x >= ISLAND_HALF_X && x <= 188 && Math.abs(z) <= 5.2) {
    return 2.45;
  }

  // Rocky west/north seawall shelf dropoff
  if (x < -ISLAND_HALF_X && x >= -ISLAND_HALF_X - 10 && Math.abs(z) <= ISLAND_HALF_Z + 10) {
    const t = (-ISLAND_HALF_X - x) / 10;
    return GROUND_Y * (1 - t) - 2.6 * t;
  }
  if (z < -ISLAND_HALF_Z && z >= -ISLAND_HALF_Z - 10 && Math.abs(x) <= ISLAND_HALF_X + 10) {
    const t = (-ISLAND_HALF_Z - z) / 10;
    return GROUND_Y * (1 - t) - 2.6 * t;
  }

  return -4.0;
}

export function isOnLand(x: number, z: number): boolean {
  return getGroundHeight(x, z) > WORLD_CONFIG.SEA_LEVEL + 0.08;
}
