import { CLOCK } from './tuning'

// The boss's health is the night itself: 00:00 (full night) → 06:00 (dawn, dead moth).

export type Phase = 1 | 2 | 3

export function phaseOf(minutes: number): Phase {
  if (minutes >= CLOCK.phaseStarts[2]) return 3
  if (minutes >= CLOCK.phaseStarts[1]) return 2
  return 1
}

export function phaseStart(p: Phase): number {
  return CLOCK.phaseStarts[p - 1]
}

export function clampMinutes(m: number): number {
  return Math.max(0, Math.min(CLOCK.dawnMinutes, m))
}

/** "03:40" */
export function formatClock(minutes: number): string {
  const m = Math.floor(clampMinutes(minutes))
  const h = Math.floor(m / 60)
  const mm = m % 60
  return `0${h}:${mm < 10 ? '0' : ''}${mm}`
}

/** "3:12" for a run time in seconds */
export function formatRun(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${r < 10 ? '0' : ''}${r}`
}

/**
 * Map the night clock to the World's sky clock (seconds of day, 0..86400).
 * Night 00:00 → sky 00:30 (deep night); 06:00 → sky 06:40 (sunrise).
 * Eased so the first hits barely move the sky and the last hour floods it with colour.
 */
export function skySecondsFor(minutes: number): number {
  const t = clampMinutes(minutes) / CLOCK.dawnMinutes
  const eased = t * t * (3 - 2 * t) * 0.35 + t * 0.65
  const from = 0.5 * 3600
  const to = 6.67 * 3600
  return from + (to - from) * eased
}

/** fraction 0..1 of the night that is over */
export function dawnProgress(minutes: number): number {
  return clampMinutes(minutes) / CLOCK.dawnMinutes
}

/** Apply a hit: returns the new minutes and whether a phase boundary was crossed. */
export function applyHit(minutes: number, hits = 1): { minutes: number; crossed: Phase | null; dawn: boolean } {
  const before = phaseOf(minutes)
  // never skip a phase in one burst: clamp to the next phase start so the transition always plays
  let next = clampMinutes(minutes + hits * CLOCK.minutesPerHit)
  const nextStart = before < 3 ? phaseStart((before + 1) as Phase) : CLOCK.dawnMinutes
  if (next > nextStart) next = nextStart
  const after = phaseOf(next)
  return { minutes: next, crossed: after !== before ? after : null, dawn: next >= CLOCK.dawnMinutes }
}
