// Every gameplay number lives here. Distances in metres, times in seconds.

export const ARENA = {
  center: { x: 48, y: 0, z: 48 },
  radius: 20, // walkable island disc
  spawn: { x: 48, y: 0.2, z: 31 },
  lanternRadius: 11,
  lanternAnglesDeg: [225, 315, 45, 135],
  lighthouse: { x: 48, y: 0, z: 67 },
  lighthouseDoor: { x: 48, y: 0, z: 63.4 },
  lighthouseLampY: 17,
  board: { x: 41.5, y: 0, z: 29 }
} as const

export const CLOCK = {
  minutesPerHit: 10,
  dawnMinutes: 360, // 06:00
  phaseStarts: [0, 120, 240] as const // P1, P2, P3
} as const

export const PLAYER = {
  embers: 5,
  iframes: 1.2,
  flareCooldown: 0.32,
  flareSpeed: 34,
  flareGravity: 9,
  flareLife: 3.2, // seconds a landed flare keeps burning
  flareMaxFlight: 1.6,
  aimAssistDeg: 7,
  aimAssistRadius: 4.5,
  igniteHold: [0.7, 1.1, 0] as const, // per phase (P3 lanterns are dead)
  lighthouseHold: 2.4,
  interactRange: 3.2,
  knockback: 16
} as const

export const MOTH = {
  wingSpan: 16,
  orbitRadius: 15,
  orbitHeight: 12,
  orbitSpeed: 0.22, // rad/s
  flySpeed: 11,
  diveSpeed: 18,
  entranceHeight: 3.4,
  entranceTime: [6.5, 5.5, 0] as const,
  smotherTime: 1.1,
  attackGap: [3.2, 2.4, 2.0] as const, // seconds between attacks in CIRCLE
  eyeHitRadius: 1.9,
  bodyHitRadius: 3.2,
  // P3
  huntTrack: 2.4, // seconds the spotlight follows the player
  huntLock: 0.75, // seconds locked before the dive
  huntDiveTime: 0.9,
  crashExposed: 3.4,
  pinnedTime: 10,
  beamRange: 26
} as const

export const ATTACKS = {
  dustFall: { rings: [3, 5, 4] as const, radius: 2.6, telegraph: 1.25, spread: 6, damageWindow: 0.35 },
  gust: { windup: 1.05, coneDeg: 70, range: 18, force: 28 },
  mothlings: { count: 8, speed: 5.2, hitRadius: 1.1, life: 14, burnRadius: 1.6 },
  slam: { telegraph: 0.9, ringSpeed: 11, maxRadius: 19, ringWidth: 0.9, jumpClear: 0.9 }
} as const

export const LURE = {
  lantern: 3,
  lighthouse: 10,
  flare: 1,
  playerLantern: 0.5
} as const
