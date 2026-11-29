import { describe, expect, it } from 'vitest'
import { applyHit, formatClock, phaseOf, skySecondsFor } from '../src/core/clock'
import { Run } from '../src/core/run'
import { MothBrain, World, LightInfo, BrainEvent } from '../src/core/brain'
import { ARENA, CLOCK, MOTH, PLAYER } from '../src/core/tuning'
import { angleDiffDeg, rng, v3, wrapDeg } from '../src/core/vec'

const C = ARENA.center

function world(over: Partial<World> = {}): World {
  return { phase: 1, lights: [], player: v3(C.x, 0, C.z - 10), swarmActive: false, beamOn: false, rand: rng(7), ...over }
}

function runFor(b: MothBrain, w: World, seconds: number, dt = 1 / 30): BrainEvent[] {
  const all: BrainEvent[] = []
  for (let t = 0; t < seconds; t += dt) {
    const ev = b.step(dt, w).map((e) => ({ ...e }))
    // the engine snuffs a smothered lantern
    for (const e of ev) if (e.t === 'smother') for (const l of w.lights) if (l.id === e.lightId) l.lit = false
    all.push(...ev)
  }
  return all
}

describe('night clock', () => {
  it('formats and maps phases', () => {
    expect(formatClock(0)).toBe('00:00')
    expect(formatClock(130)).toBe('02:10')
    expect(phaseOf(0)).toBe(1)
    expect(phaseOf(120)).toBe(2)
    expect(phaseOf(359)).toBe(3)
  })

  it('a hit never skips a phase transition', () => {
    const r = applyHit(110, 5)
    expect(r.minutes).toBe(120)
    expect(r.crossed).toBe(2)
  })

  it('reaches dawn exactly at 06:00', () => {
    const r = applyHit(350)
    expect(r.minutes).toBe(CLOCK.dawnMinutes)
    expect(r.dawn).toBe(true)
  })

  it('sky time rises monotonically from deep night to sunrise', () => {
    let prev = -1
    for (let m = 0; m <= 360; m += 10) {
      const s = skySecondsFor(m)
      expect(s).toBeGreaterThan(prev)
      prev = s
    }
    expect(skySecondsFor(0)).toBeLessThan(3600)
    expect(skySecondsFor(360)).toBeGreaterThan(6 * 3600)
  })

  it('a full fight needs 36 eye hits', () => {
    const run = new Run()
    run.start()
    run.beginFight()
    let hits = 0
    while (run.mode !== 'dawn' && hits < 100) {
      run.hitBoss()
      hits++
      if (run.mode === 'transition') run.endTransition()
    }
    expect(hits).toBe(CLOCK.dawnMinutes / CLOCK.minutesPerHit)
  })
})

describe('angles', () => {
  it('shortest difference works for any winding', () => {
    expect(angleDiffDeg(800, 80)).toBeCloseTo(0, 5)
    expect(angleDiffDeg(-700, 30)).toBeCloseTo(10, 5)
    expect(angleDiffDeg(170, -170)).toBeCloseTo(20, 5)
    expect(Math.abs(angleDiffDeg(10, 1000))).toBeLessThanOrEqual(180)
  })
  it('wraps into (-180, 180]', () => {
    for (const a of [-900, -181, -180, 0, 179, 180, 181, 725]) {
      const w = wrapDeg(a)
      expect(w).toBeGreaterThanOrEqual(-180)
      expect(w).toBeLessThan(180.0001)
    }
  })
  it('the moth never pirouettes while circling for minutes', () => {
    const b = new MothBrain()
    b.reset(1)
    const w = world({ phase: 1, calm: true })
    let prev = b.yaw
    let worst = 0
    for (let i = 0; i < 30 * 180; i++) {
      b.step(1 / 30, w)
      worst = Math.max(worst, Math.abs(angleDiffDeg(prev, b.yaw)))
      prev = b.yaw
    }
    expect(worst).toBeLessThan(20)
  })
})

describe('run', () => {
  it('game over restores the phase checkpoint and full embers', () => {
    const run = new Run()
    run.start()
    run.beginFight()
    for (let i = 0; i < 13; i++) {
      run.hitBoss()
      if (run.mode === 'transition') run.endTransition()
    }
    expect(run.phase).toBe(2)
    for (let i = 0; i < PLAYER.embers; i++) {
      run.hurtPlayer()
      run.tick(PLAYER.iframes + 0.01)
    }
    expect(run.mode).toBe('gameover')
    run.respawn()
    expect(run.mode).toBe('fight')
    expect(run.minutes).toBe(120)
    expect(run.embers).toBe(PLAYER.embers)
    expect(run.deaths).toBe(1)
  })

  it('i-frames block double hits', () => {
    const run = new Run()
    run.start()
    run.beginFight()
    run.hurtPlayer()
    run.hurtPlayer()
    expect(run.embers).toBe(PLAYER.embers - 1)
  })

  it('hits outside the fight do nothing', () => {
    const run = new Run()
    run.start()
    expect(run.hitBoss()).toEqual([])
    expect(run.minutes).toBe(0)
  })
})

describe('moth brain', () => {
  it('goes to a lit lantern, is entranced (exposed), then smothers it', () => {
    const b = new MothBrain()
    b.reset(1)
    const lantern: LightInfo = { id: 1, kind: 'lantern', pos: v3(C.x - 8, 0, C.z - 8), lit: true }
    const w = world({ lights: [lantern] })
    const ev = runFor(b, w, 6)
    expect(ev.some((e) => e.t === 'entranced')).toBe(true)
    expect(b.exposed).toBe(true)
    const ev2 = runFor(b, w, MOTH.entranceTime[0] + 0.5)
    expect(ev2.some((e) => e.t === 'smother' && e.lightId === 1)).toBe(true)
    expect(b.exposed).toBe(false)
  })

  it('ignores unlit lanterns and attacks instead', () => {
    const b = new MothBrain()
    b.reset(1)
    const w = world({ lights: [{ id: 1, kind: 'lantern', pos: v3(C.x, 0, C.z), lit: false }] })
    const ev = runFor(b, w, 12)
    expect(ev.some((e) => e.t === 'attack')).toBe(true)
    expect(ev.some((e) => e.t === 'entranced')).toBe(false)
  })

  it('P1 never summons mothlings; P2 does', () => {
    const b1 = new MothBrain()
    b1.reset(1)
    const ev1 = runFor(b1, world({ phase: 1, rand: rng(3) }), 90)
    expect(ev1.some((e) => e.t === 'attack' && e.kind === 'mothlings')).toBe(false)
    const b2 = new MothBrain()
    b2.reset(2)
    const ev2 = runFor(b2, world({ phase: 2, rand: rng(3) }), 90)
    expect(ev2.some((e) => e.t === 'attack' && e.kind === 'mothlings')).toBe(true)
  })

  it('P3 hunts: lock → dive → crash exposes the eyes', () => {
    const b = new MothBrain()
    b.reset(3)
    const w = world({ phase: 3, rand: rng(1) })
    const ev = runFor(b, w, MOTH.huntTrack + MOTH.huntLock + MOTH.huntDiveTime + 0.4)
    const kinds = ev.map((e) => e.t)
    expect(kinds).toContain('huntLock')
    expect(kinds).toContain('huntDive')
    expect(kinds).toContain('crash')
    expect(b.exposed).toBe(true)
  })

  it('P3 lighthouse beam pins it, then it breaks free', () => {
    const b = new MothBrain()
    b.reset(3)
    const w = world({ phase: 3, beamOn: true })
    const ev = runFor(b, w, 8)
    expect(ev.some((e) => e.t === 'pinned')).toBe(true)
    expect(b.exposed).toBe(true)
    const ev2 = runFor(b, w, MOTH.pinnedTime + 0.2)
    expect(ev2.some((e) => e.t === 'beamBreak')).toBe(true)
  })
})
