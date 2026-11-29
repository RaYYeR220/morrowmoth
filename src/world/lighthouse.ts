import { engine, Entity, LightSource, Material, MeshCollider, Transform, Tween, EasingFunction } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { ARENA } from '../core/tuning'
import { LighthouseHandle } from './api'
import { makeIgniteRing } from './ignite'
import { MAT, SUN_GOLD } from './materials'
import { box, cone, cyl, DEG, euler, halo, node, panel, PHYSICS, setVisible, sphere, startPulse, stopPulse, v3, writeYawPitch, Mat } from './util'

/** The lamp's spot light and beam. Tune after the first in-world look. */
export const BEAM = {
  spotIntensity: 600000,
  spotRange: 70,
  spotInner: 7,
  spotOuter: 16,
  length: 44,
  sweepDegPerSec: 20,
  sweepPitchDeg: 7, // nose-down while sweeping, so the cone grazes the sea
  aimRate: 5 // 1/s, how fast the beam swings onto a target
}

const TOWER_H = 15
const R_BASE = 3.35
const R_TOP = 2.3
const LAMP_Y = ARENA.lighthouseLampY
const radiusAt = (y: number) => R_BASE + (R_TOP - R_BASE) * (y / TOWER_H)

let pivot: Entity
let isLit = false
let target: Vector3.MutableVector3 | null = null
let yaw = Math.PI // start facing the island (south)
let pitch = BEAM.sweepPitchDeg * DEG

function wrapPi(a: number) {
  while (a > Math.PI) a -= 2 * Math.PI
  while (a < -Math.PI) a += 2 * Math.PI
  return a
}

function beamSystem(dt: number) {
  if (!isLit) return
  const lx = ARENA.lighthouse.x
  const lz = ARENA.lighthouse.z
  if (target) {
    const dx = target.x - lx
    const dz = target.z - lz
    const dy = target.y - LAMP_Y
    const wantYaw = Math.atan2(dx, dz)
    const h = Math.sqrt(dx * dx + dz * dz)
    let wantPitch = Math.atan2(-dy, Math.max(h, 0.001))
    if (wantPitch > 1.0) wantPitch = 1.0
    if (wantPitch < -0.35) wantPitch = -0.35
    const k = 1 - Math.exp(-BEAM.aimRate * dt)
    yaw = wrapPi(yaw + wrapPi(wantYaw - yaw) * k)
    pitch += (wantPitch - pitch) * k
  } else {
    yaw = wrapPi(yaw + BEAM.sweepDegPerSec * DEG * dt)
    pitch += (BEAM.sweepPitchDeg * DEG - pitch) * (1 - Math.exp(-2 * dt))
  }
  writeYawPitch(Transform.getMutable(pivot).rotation, yaw, pitch)
}

export function buildLighthouse(): LighthouseHandle {
  const L = ARENA.lighthouse
  const root = node(undefined, v3(L.x, L.y, L.z))
  const plaster = MAT.plaster()
  const rust = MAT.rust()
  const iron = MAT.iron()
  const stone = MAT.basalt()
  const windowDark = MAT.windowDark()
  const windowLit = MAT.windowLit()

  // ---- tower ----
  const col = node(root, v3(0, TOWER_H / 2, 0), undefined, v3(1, TOWER_H, 1))
  MeshCollider.setCylinder(col, R_BASE, R_TOP, PHYSICS)
  cyl(root, 0, 0, 0.22, 0, R_BASE + 0.55, R_BASE + 0.45, stone)
  cyl(root, 0, 0.22, 1.25, 0, R_BASE + 0.25, radiusAt(1.25) + 0.15, stone)
  const bands = 6
  const y0 = 1.25
  for (let i = 0; i < bands; i++) {
    const a = y0 + ((TOWER_H - y0) * i) / bands
    const b = y0 + ((TOWER_H - y0) * (i + 1)) / bands
    cyl(root, 0, a, b, 0, radiusAt(a), radiusAt(b), i % 2 === 0 ? plaster : rust)
  }

  // windows climbing the south face, staggered
  const windows: Entity[] = []
  const taper = Math.atan2(R_BASE - R_TOP, TOWER_H) / DEG
  for (const [wy, ang] of [
    [4.3, -14],
    [7.9, 12],
    [11.4, -8]
  ]) {
    const r = radiusAt(wy) - 0.02
    const a = (-90 + ang) * DEG
    const w = box(
      root,
      v3(Math.cos(a) * r, wy, Math.sin(a) * r),
      v3(0.55, 0.95, 0.22),
      windowDark,
      euler(-taper, 90 - (-90 + ang), 0)
    )
    windows.push(w)
  }

  // door porch on the south face, toward the island centre; it stands proud of the base stone
  const front = ARENA.lighthouseDoor.z - L.z - 0.4
  box(root, v3(0, 1.45, front + 0.45), v3(1.9, 2.9, 0.9), plaster, undefined, true)
  box(root, v3(0, 2.95, front + 0.45), v3(2.15, 0.3, 1.0), rust)
  box(root, v3(0, 1.2, front - 0.02), v3(1.15, 2.15, 0.08), MAT.wood())
  box(root, v3(0, 0.08, front - 0.35), v3(2.0, 0.16, 0.7), stone, undefined, true)
  const hintRoot = node(root, v3(0, 0, front - 0.09))
  const hintMat = MAT.doorHint()
  box(hintRoot, v3(-0.64, 1.23, 0), v3(0.07, 2.2, 0.04), hintMat)
  box(hintRoot, v3(0.64, 1.23, 0), v3(0.07, 2.2, 0.04), hintMat)
  box(hintRoot, v3(0, 2.33, 0), v3(1.35, 0.07, 0.04), hintMat)
  const doorGlow = panel(hintRoot, v3(0, 1.3, -0.08), 3.2, 3.2, MAT.doorGlow())
  setVisible(hintRoot, false)

  // ---- gallery ----
  cyl(root, 0, TOWER_H - 0.7, TOWER_H - 0.12, 0, R_TOP, R_TOP + 0.85, iron)
  cyl(root, 0, TOWER_H - 0.12, TOWER_H + 0.12, 0, R_TOP + 0.95, R_TOP + 0.95, iron)
  const posts = 8
  const pr = R_TOP + 0.8
  const seg = 2 * pr * Math.sin(Math.PI / posts)
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * 2 * Math.PI
    box(root, v3(Math.cos(a) * pr, TOWER_H + 0.6, Math.sin(a) * pr), v3(0.06, 0.96, 0.06), iron)
    const m = a + Math.PI / posts
    const rr = pr * Math.cos(Math.PI / posts)
    box(root, v3(Math.cos(m) * rr, TOWER_H + 1.06, Math.sin(m) * rr), v3(seg, 0.05, 0.05), iron, euler(0, 90 - m / DEG, 0))
  }

  // ---- lamp room ----
  const lampBase = TOWER_H + 0.12
  cyl(root, 0, lampBase, lampBase + 0.85, 0, 1.75, 1.75, rust)
  cyl(root, 0, lampBase + 0.85, lampBase + 3.0, 0, 1.6, 1.6, MAT.lampGlass())
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI + Math.PI / 4
    box(root, v3(Math.cos(a) * 1.6, lampBase + 1.92, Math.sin(a) * 1.6), v3(0.07, 2.15, 0.07), iron)
  }
  cyl(root, 0, lampBase + 3.0, lampBase + 3.25, 0, 1.82, 1.82, iron)
  cyl(root, 0, lampBase + 3.25, lampBase + 4.55, 0, 1.95, 0.08, iron)
  sphere(root, v3(0, lampBase + 4.65, 0), v3(0.36, 0.36, 0.36), iron)
  cyl(root, 0, lampBase + 4.8, lampBase + 5.6, 0, 0.035, 0.0, iron)

  // lens + blaze
  const lampLocalY = LAMP_Y - L.y
  const lensCold: Mat = MAT.lens()
  const lensLit: Mat = MAT.lensLit()
  const lens = cyl(root, 0, lampLocalY - 0.75, lampLocalY + 0.75, 0, 0.62, 0.62, lensCold)
  const lensCap = sphere(root, v3(0, lampLocalY + 0.75, 0), v3(1.24, 0.5, 1.24), lensCold)
  const litGroup = node(root, v3(0, lampLocalY, 0))
  const lampHalo = halo(litGroup, v3(0, 0, 0), 9, MAT.lampHalo())
  setVisible(litGroup, false)

  // ---- beam (rotates around the lamp) ----
  pivot = node(undefined, v3(L.x, LAMP_Y, L.z))
  writeYawPitch(Transform.getMutable(pivot).rotation, yaw, pitch)
  LightSource.create(pivot, {
    type: LightSource.Type.Spot({ innerAngle: BEAM.spotInner, outerAngle: BEAM.spotOuter }),
    color: Color3.create(SUN_GOLD.r, SUN_GOLD.g, SUN_GOLD.b),
    intensity: BEAM.spotIntensity,
    range: BEAM.spotRange,
    shadow: true,
    active: false
  })
  const beamRoot = node(pivot, v3(0, 0, 0.4))
  cone(beamRoot, BEAM.length, 0.5, 4.6, MAT.beamOuter())
  cone(beamRoot, BEAM.length * 0.85, 0.22, 1.5, MAT.beamInner())
  setVisible(beamRoot, false)

  // in front of the step (which ends 0.7 m out from the porch)
  const ring = makeIgniteRing(root, 0, front - 2.3, 1.5, 90)

  engine.addSystem(beamSystem, 0, 'world-lighthouse-beam')

  let hint = false
  return {
    door: Vector3.create(ARENA.lighthouseDoor.x, ARENA.lighthouseDoor.y, ARENA.lighthouseDoor.z),
    lamp: Vector3.create(L.x, LAMP_Y, L.z),
    setLit(on: boolean) {
      if (on === isLit) return
      isLit = on
      setVisible(litGroup, on)
      setVisible(beamRoot, on)
      LightSource.getMutable(pivot).active = on
      Material.setPbrMaterial(lens, on ? lensLit : lensCold)
      Material.setPbrMaterial(lensCap, on ? lensLit : lensCold)
      for (const w of windows) Material.setPbrMaterial(w, on ? windowLit : windowDark)
      if (on) {
        Tween.setScale(beamRoot, v3(1, 1, 0.02), v3(1, 1, 1), 900, EasingFunction.EF_EASEOUTCUBIC)
        startPulse(lampHalo, v3(8.2, 8.2, 8.2), v3(10, 10, 10), 1300)
        ring.set(0)
      } else {
        stopPulse(lampHalo, v3(9, 9, 9))
        if (Tween.has(beamRoot)) Tween.deleteFrom(beamRoot)
        Transform.getMutable(beamRoot).scale = v3(1, 1, 1)
      }
    },
    setIgnite(progress: number) {
      ring.set(isLit ? 0 : progress)
    },
    setHighlight(on: boolean) {
      if (on === hint) return
      hint = on
      setVisible(hintRoot, on)
      if (on) startPulse(doorGlow, v3(2.8, 2.8, 1), v3(3.8, 3.8, 1), 950)
      else stopPulse(doorGlow, v3(3.2, 3.2, 1))
    },
    aimBeamAt(t: Vector3 | null) {
      if (t === null) {
        target = null
        return
      }
      if (target === null) target = Vector3.create(t.x, t.y, t.z)
      else {
        target.x = t.x
        target.y = t.y
        target.z = t.z
      }
    }
  }
}
