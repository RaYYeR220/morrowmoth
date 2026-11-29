// Tiny allocation-light vector helpers for the pure core (no engine imports).
export type V3 = { x: number; y: number; z: number }

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z })
export const vcopy = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z })
export const vset = (o: V3, x: number, y: number, z: number): V3 => ((o.x = x), (o.y = y), (o.z = z), o)
export const vdist = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const vdistXZ = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.z - b.z)
export const vlerp = (a: V3, b: V3, t: number): V3 => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)

/** Move `p` toward `target` by at most `maxStep`, in place. Returns remaining distance. */
export function moveToward(p: V3, target: V3, maxStep: number): number {
  const dx = target.x - p.x, dy = target.y - p.y, dz = target.z - p.z
  const d = Math.hypot(dx, dy, dz)
  if (d <= maxStep || d < 1e-6) {
    p.x = target.x; p.y = target.y; p.z = target.z
    return 0
  }
  const k = maxStep / d
  p.x += dx * k; p.y += dy * k; p.z += dz * k
  return d - maxStep
}

/** Exponential smoothing toward target (frame-rate independent). */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt)
}

export function dampV(p: V3, target: V3, rate: number, dt: number): V3 {
  const k = Math.exp(-rate * dt)
  p.x = target.x + (p.x - target.x) * k
  p.y = target.y + (p.y - target.y) * k
  p.z = target.z + (p.z - target.z) * k
  return p
}

/** Yaw (degrees) that faces from a to b on the XZ plane. 0° = +Z. */
export function yawTo(a: V3, b: V3): number {
  return (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI
}

/** Shortest signed difference b - a in degrees, in (-180, 180]. Safe for any input range. */
export function angleDiffDeg(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180
}

/** Wrap an angle into (-180, 180]. */
export function wrapDeg(a: number): number {
  return ((((a + 180) % 360) + 360) % 360) - 180
}

/** Mulberry32 — deterministic RNG for tests and replays. */
export function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
