import { engine, Skybox, Sun, EnvironmentFog, SkyboxTime, TransitionMode, ColorGradient } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { skySecondsFor } from '../core/clock'
import { ambienceMood, MoodKind } from './ambience'
import { seaDawn } from './sea'
import { DEG, lerp, smooth01 } from './util'

// ---------------------------------------------------------------------------------------------
// Sky colour gradients, keyed on normalized time of day (SkyboxTime / 86400). Linear, HDR > 1 ok.
// The night clock maps 00:00..06:00 to sky 00:30..06:40 (t 0.021..0.278), see core/clock.ts.
// Phases live at t: P1 0.02-0.10, P2 0.10-0.20, P3 0.20-0.26, sunrise/dawn 0.27-0.30.
// ---------------------------------------------------------------------------------------------
type RGB = readonly [number, number, number]
const KT = [0.0, 0.12, 0.19, 0.225, 0.25, 0.268, 0.285, 0.33]

const ZENITH: RGB[] = [
  [0.034, 0.044, 0.11],
  [0.034, 0.044, 0.11],
  [0.04, 0.058, 0.15],
  [0.06, 0.1, 0.24],
  [0.1, 0.16, 0.34],
  [0.2, 0.27, 0.5],
  [0.32, 0.44, 0.7],
  [0.42, 0.58, 0.86]
]
const HORIZON: RGB[] = [
  [0.07, 0.085, 0.18],
  [0.07, 0.085, 0.18],
  [0.085, 0.105, 0.23],
  [0.2, 0.2, 0.36],
  [0.62, 0.38, 0.42],
  [1.0, 0.56, 0.44],
  [1.25, 0.84, 0.56],
  [0.95, 0.88, 0.8]
]
const NADIR: RGB[] = [
  [0.05, 0.06, 0.13],
  [0.05, 0.06, 0.13],
  [0.055, 0.068, 0.15],
  [0.08, 0.09, 0.17],
  [0.16, 0.13, 0.18],
  [0.24, 0.17, 0.2],
  [0.3, 0.25, 0.25],
  [0.32, 0.35, 0.42]
]
const RIM: RGB[] = [
  [0.08, 0.1, 0.2],
  [0.08, 0.1, 0.2],
  [0.11, 0.13, 0.27],
  [0.36, 0.3, 0.42],
  [1.2, 0.56, 0.48],
  [1.8, 0.86, 0.48],
  [2.0, 1.25, 0.66],
  [1.3, 1.1, 0.92]
]
const FOG: RGB[] = [
  [0.045, 0.058, 0.13],
  [0.045, 0.058, 0.13],
  [0.05, 0.068, 0.15],
  [0.12, 0.13, 0.22],
  [0.42, 0.3, 0.34],
  [0.75, 0.48, 0.42],
  [0.9, 0.66, 0.52],
  [0.75, 0.75, 0.78]
]
const SUN_KT = [0.0, 0.19, 0.235, 0.26, 0.28, 0.31, 0.36]
const SUN_COLOR: RGB[] = [
  [0.5, 0.6, 0.9],
  [0.5, 0.6, 0.9],
  [0.8, 0.55, 0.5],
  [1.0, 0.55, 0.38],
  [1.0, 0.72, 0.5],
  [1.0, 0.9, 0.72],
  [1.0, 0.95, 0.85]
]

// Readability floors: the sky colours are also the ambient light, so never let them reach black.
const FLOOR_ZENITH: RGB = [0.014, 0.017, 0.036]
const FLOOR_HORIZON: RGB = [0.034, 0.04, 0.082]
const FLOOR_NADIR: RGB = [0.034, 0.04, 0.08]

// ---------------------------------------------------------------------------------------------
// Moods: numeric vectors eased into each other. Indices below.
// ---------------------------------------------------------------------------------------------
const SKY = 0 // gain on the time-keyed sky colours
const TR = 1 // tint colour the sky is pulled toward
const TG = 2
const TB = 3
const TA = 4 // tint amount
const FLOOR = 5 // multiplier on the readability floors
const FOGD = 6 // fog density
const FR = 7 // fog tint
const FG = 8
const FB = 9
const FA = 10 // fog tint amount
const STARS = 11
const CA = 12 // cloud opacity
const CS = 13 // cloud speed
const CR = 14 // cloud colour
const CG = 15
const CB = 16
const SUNI = 17 // sun/moon light intensity multiplier
const DAWN = 18 // 0 night .. 1 sunrise (sun disc visible)
const N = 19

//                 sky   tint rgb             amt   floor fogD   fog tint rgb          amt   stars cloudA cloudS cloud rgb             sun   dawn
const P1 = [1.0, 0, 0, 0, 0, 1, 0.024, 0, 0, 0, 0, 5.0, 0.12, 0.006, 0.05, 0.06, 0.12, 0.9, 0]
const P2 = [0.85, 0.13, 0.11, 0.17, 0.4, 1, 0.032, 0.11, 0.09, 0.15, 0.55, 1.2, 0.7, 0.035, 0.12, 0.1, 0.15, 0.6, 0]
const P3 = [0.5, 0.012, 0.014, 0.03, 0.55, 1, 0.038, 0.018, 0.02, 0.04, 0.7, 0, 0.4, 0.015, 0.025, 0.028, 0.045, 0.3, 0]
const DAWN_MOOD = [1.0, 0, 0, 0, 0, 1, 0.007, 1.0, 0.56, 0.64, 0.22, 0, 0.5, 0.012, 1.1, 0.68, 0.6, 1.5, 1]
const MOODS: Record<1 | 2 | 3, number[]> = { 1: P1, 2: P2, 3: P3 }

const TICK = 0.1 // write at most 10x per second
const MOOD_RATE = 1.4 // 1/s
const MOOD_SETTLE = 4.5 // s until a mood change snaps to its goal
const SKY_RATE = 2.2 // 1/s, easing of the sky clock between hits
const SUNRISE = 24000 // 06:40
const DAWN_OVERSHOOT = 1200 // the victory sweep runs ~20 min past sunrise
const SKY_MAX = 25800
const NIGHT_SUN_AZ = 205 // moonless fill from the south-west, high
const NIGHT_SUN_EL = 52
const DAWN_SUN_AZ = 32 // sunrise in the north-north-east, just right of the lighthouse
const DAWN_SUN_EL0 = 1
const DAWN_SUN_EL1 = 14

const cur = P1.slice()
const goal = P1.slice()
const from = P1.slice()
let moodSettled = true
let moodTimer = 0

let skyCur = skySecondsFor(0)
let skyGoal = skyCur
let skyWritten = -1

let dawnOn = false
let dawnDone = false
let dawnT = 0
let dawnDur = 1
let dawnSkyFrom = 0
let dawnSkyTo = 0
let sunAz = NIGHT_SUN_AZ
let sunEl = NIGHT_SUN_EL

let acc = 0
let ready = false

function keys(times: number[], base: RGB[]): ColorGradient {
  return { keys: times.map((time, i) => ({ time, color: Color4.create(base[i][0], base[i][1], base[i][2], 1) })) }
}

function paintSky(g: ColorGradient | undefined, base: RGB[], floor: RGB | null) {
  if (!g) return
  const gain = cur[SKY]
  const amt = cur[TA]
  const f = cur[FLOOR]
  for (let i = 0; i < g.keys.length; i++) {
    const c = g.keys[i].color
    if (!c) continue
    const b = base[i]
    let r = b[0] * gain
    let gg = b[1] * gain
    let bb = b[2] * gain
    r += (cur[TR] - r) * amt
    gg += (cur[TG] - gg) * amt
    bb += (cur[TB] - bb) * amt
    if (floor) {
      if (r < floor[0] * f) r = floor[0] * f
      if (gg < floor[1] * f) gg = floor[1] * f
      if (bb < floor[2] * f) bb = floor[2] * f
    }
    c.r = r
    c.g = gg
    c.b = bb
  }
}

function paintFog(g: ColorGradient | undefined) {
  if (!g) return
  const gain = cur[SKY]
  const amt = cur[FA]
  for (let i = 0; i < g.keys.length; i++) {
    const c = g.keys[i].color
    if (!c) continue
    const b = FOG[i]
    const r = b[0] * gain
    const gg = b[1] * gain
    const bb = b[2] * gain
    c.r = r + (cur[FR] - r) * amt
    c.g = gg + (cur[FG] - gg) * amt
    c.b = bb + (cur[FB] - bb) * amt
  }
}

function writeSunDir(d: { x: number; y: number; z: number }) {
  const az = sunAz * DEG
  const el = sunEl * DEG
  d.x = -Math.sin(az) * Math.cos(el)
  d.y = -Math.sin(el)
  d.z = -Math.cos(az) * Math.cos(el)
}

function writeMood() {
  const root = engine.RootEntity
  const s = Skybox.getMutable(root)
  const sc = s.skyColors
  if (sc) {
    paintSky(sc.zenith, ZENITH, FLOOR_ZENITH)
    paintSky(sc.horizon, HORIZON, FLOOR_HORIZON)
    paintSky(sc.nadir, NADIR, FLOOR_NADIR)
    paintSky(sc.rim, RIM, null)
  }
  if (s.stars) s.stars.brightness = cur[STARS]
  const cl = s.clouds
  if (cl) {
    cl.opacity = cur[CA]
    cl.speed = cur[CS]
    const c = cl.color?.keys[0]?.color
    if (c) {
      c.r = cur[CR]
      c.g = cur[CG]
      c.b = cur[CB]
    }
  }
  const fog = EnvironmentFog.getMutable(root)
  fog.density = cur[FOGD]
  paintFog(fog.color)

  const sun = Sun.getMutable(root)
  sun.intensity = cur[SUNI]
  sun.visible = cur[DAWN] > 0.1
  if (sun.direction) writeSunDir(sun.direction)
}

function writeTime() {
  const t = SkyboxTime.getMutable(engine.RootEntity)
  t.transitionMode = skyCur >= skyWritten ? TransitionMode.TM_FORWARD : TransitionMode.TM_BACKWARD
  t.fixedTime = Math.round(skyCur)
  skyWritten = skyCur
}

function skySystem(dt: number) {
  acc += dt
  if (acc < TICK) return
  const step = acc
  acc = 0

  let moodDirty = false
  if (dawnOn) {
    dawnT = Math.min(dawnDur, dawnT + step)
    const p = dawnT / dawnDur
    const e = smooth01(p)
    for (let i = 0; i < N; i++) cur[i] = lerp(from[i], DAWN_MOOD[i], e)
    // the fog lifts ahead of the colour
    cur[FOGD] = lerp(from[FOGD], DAWN_MOOD[FOGD], smooth01(p * 1.6))
    skyCur = skyGoal = lerp(dawnSkyFrom, dawnSkyTo, e)
    sunAz = DAWN_SUN_AZ
    sunEl = lerp(DAWN_SUN_EL0, DAWN_SUN_EL1, 1 - (1 - p) * (1 - p))
    seaDawn(e)
    moodDirty = true
    if (p >= 1) {
      dawnOn = false
      dawnDone = true
    }
  } else if (!moodSettled) {
    moodTimer += step
    if (moodTimer >= MOOD_SETTLE) {
      for (let i = 0; i < N; i++) cur[i] = goal[i]
      moodSettled = true
    } else {
      const k = 1 - Math.exp(-MOOD_RATE * step)
      for (let i = 0; i < N; i++) cur[i] += (goal[i] - cur[i]) * k
    }
    moodDirty = true
  }

  if (!dawnOn && skyCur !== skyGoal) {
    skyCur += (skyGoal - skyCur) * (1 - Math.exp(-SKY_RATE * step))
    if (Math.abs(skyGoal - skyCur) < 2) skyCur = skyGoal
  }
  if (Math.abs(skyCur - skyWritten) >= 1) writeTime()
  if (moodDirty) writeMood()
}

/** Creates the environment components on the root entity and starts the driver. Called once. */
export function initSky(): void {
  if (ready) return
  ready = true
  const root = engine.RootEntity
  SkyboxTime.createOrReplace(root, { fixedTime: Math.round(skyCur), transitionMode: TransitionMode.TM_FORWARD })
  skyWritten = skyCur
  Skybox.createOrReplace(root, {
    skyColors: {
      zenith: keys(KT, ZENITH),
      horizon: keys(KT, HORIZON),
      nadir: keys(KT, NADIR),
      rim: keys(KT, RIM)
    },
    clouds: { opacity: 0, speed: 0, color: { keys: [{ time: 0, color: Color4.create(0, 0, 0, 1) }] } },
    stars: { brightness: 0 }
  })
  EnvironmentFog.createOrReplace(root, { color: keys(KT, FOG), density: P1[FOGD] })
  Sun.createOrReplace(root, {
    color: keys(SUN_KT, SUN_COLOR),
    visible: false,
    intensity: P1[SUNI],
    direction: Vector3.create(0, -1, 0)
  })
  writeMood()
  ambienceMood(1)
  seaDawn(0)
  engine.addSystem(skySystem, 0, 'world-sky')
}

export function setNight(minutes: number): void {
  if (dawnOn || dawnDone) return
  skyGoal = skySecondsFor(minutes)
}

export function setPhaseMood(phase: 1 | 2 | 3): void {
  if (dawnOn || dawnDone) return
  const m = MOODS[phase]
  let same = true
  for (let i = 0; i < N; i++) if (goal[i] !== m[i]) same = false
  if (same) return
  for (let i = 0; i < N; i++) goal[i] = m[i]
  moodSettled = false
  moodTimer = 0
  ambienceMood(phase as MoodKind)
}

export function playDawn(durationSec: number): void {
  for (let i = 0; i < N; i++) from[i] = cur[i]
  dawnOn = true
  dawnDone = false
  dawnT = 0
  dawnDur = Math.max(1, durationSec)
  dawnSkyFrom = skyCur
  dawnSkyTo = Math.min(SKY_MAX, Math.max(skyCur, SUNRISE) + DAWN_OVERSHOOT)
  sunAz = DAWN_SUN_AZ
  sunEl = DAWN_SUN_EL0
  ambienceMood(4)
}

export function resetSky(): void {
  dawnOn = false
  dawnDone = false
  for (let i = 0; i < N; i++) {
    cur[i] = P1[i]
    goal[i] = P1[i]
  }
  moodSettled = true
  skyCur = skyGoal = skySecondsFor(0)
  sunAz = NIGHT_SUN_AZ
  sunEl = NIGHT_SUN_EL
  if (!ready) return
  writeTime()
  writeMood()
  ambienceMood(1)
  seaDawn(0)
}
