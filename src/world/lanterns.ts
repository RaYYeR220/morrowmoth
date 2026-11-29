import { engine, Entity, LightSource, Material, MeshCollider } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { ARENA } from '../core/tuning'
import { LanternHandle } from './api'
import { makeIgniteRing } from './ignite'
import { AMBER, MAT } from './materials'
import { box, cyl, flat, halo, node, polar, PHYSICS, popScale, setVisible, sphere, startPulse, stopPulse, v3, yawTo, euler } from './util'

/** Point light of a lit lantern. Tune after the first in-world look. */
export const LANTERN_LIGHT = { intensity: 16000, range: 9 }
const FLAME_Y = 2.5
const FLICKER_HZ = 12
const FLICKER_DEPTH = 0.08

type LanternRig = {
  glass: Entity
  flame: Entity
  litGroup: Entity
  haloE: Entity
  hint: Entity
  light: Entity
  phase: number
  lit: boolean
}

const lit: LanternRig[] = []
let flickerT = 0
let flickerAcc = 0

function flickerSystem(dt: number) {
  if (lit.length === 0) return
  flickerT += dt
  flickerAcc += dt
  if (flickerAcc < 1 / FLICKER_HZ) return
  flickerAcc = 0
  for (let i = 0; i < lit.length; i++) {
    const r = lit[i]
    const t = flickerT + r.phase
    const n = 0.5 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 13.1 + 1.7) + 0.2 * Math.sin(t * 21.9 + 0.4)
    LightSource.getMutable(r.light).intensity = LANTERN_LIGHT.intensity * (1 + FLICKER_DEPTH * n)
  }
}

export function buildLanterns(): LanternHandle[] {
  const glassCold = MAT.glassCold()
  const glassHint = MAT.glassHint()
  const glassLit = MAT.glassLit()
  const glassDead = MAT.glassDead()
  const iron = MAT.iron()
  const stone = MAT.slab()
  const handles: LanternHandle[] = []

  ARENA.lanternAnglesDeg.forEach((deg, id) => {
    const base = polar(ARENA.center.x, ARENA.center.z, deg, ARENA.lanternRadius, ARENA.center.y)
    const yaw = yawTo(ARENA.center.x - base.x, ARENA.center.z - base.z)
    const root = node(undefined, base, euler(0, yaw, 0))

    // body
    const col = node(root, v3(0, 1.3, 0), undefined, v3(0.62, 2.6, 0.62))
    MeshCollider.setCylinder(col, 0.5, 0.5, PHYSICS)
    box(root, v3(0, 0.16, 0), v3(0.74, 0.32, 0.74), stone, euler(0, 45, 0))
    box(root, v3(0, 0.37, 0), v3(0.46, 0.1, 0.46), iron, euler(0, 45, 0))
    box(root, v3(0, 1.28, 0), v3(0.13, 1.82, 0.13), iron)
    box(root, v3(0, 2.19, 0), v3(0.52, 0.06, 0.52), iron)
    for (const [cx, cz] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1]
    ]) {
      box(root, v3(cx * 0.205, FLAME_Y, cz * 0.205), v3(0.045, 0.58, 0.045), iron)
    }
    const glass = box(root, v3(0, FLAME_Y, 0), v3(0.38, 0.56, 0.38), glassCold)
    box(root, v3(0, 2.81, 0), v3(0.52, 0.05, 0.52), iron)
    cyl(root, 0, 2.835, 3.1, 0, 0.37, 0.02, iron)
    sphere(root, v3(0, 3.15, 0), v3(0.1, 0.1, 0.1), iron)

    // lit visuals (hidden until lit)
    const litGroup = node(root, v3(0, 0, 0))
    const flame = sphere(litGroup, v3(0, FLAME_Y - 0.03, 0), v3(0.14, 0.24, 0.14), MAT.flame())
    const haloE = halo(litGroup, v3(0, FLAME_Y, 0), 1.7, MAT.lanternHalo())
    flat(litGroup, v3(0, 0.035, 0), 9, 9, MAT.lanternPool())
    setVisible(litGroup, false)

    const light = node(root, v3(0, FLAME_Y + 0.05, 0))
    LightSource.create(light, {
      type: LightSource.Type.Point({}),
      color: Color3.create(AMBER.r, AMBER.g, AMBER.b),
      intensity: LANTERN_LIGHT.intensity,
      range: LANTERN_LIGHT.range,
      shadow: false,
      active: false
    })

    // onboarding hint: a breathing amber halo around the glass
    const hint = halo(root, v3(0, FLAME_Y, 0), 1.2, MAT.hintHalo())
    setVisible(hint, false)

    const ring = makeIgniteRing(root, 0, 0, 1.32, 90)

    const rig: LanternRig = { glass, flame, litGroup, haloE, hint, light, phase: id * 2.31, lit: false }
    let isLit = false
    let isDead = false
    let isHint = false

    const refreshGlass = () => {
      Material.setPbrMaterial(glass, isDead ? glassDead : isLit ? glassLit : isHint ? glassHint : glassCold)
    }
    const refreshHint = () => {
      const show = isHint && !isDead && !isLit
      setVisible(hint, show)
      if (show) startPulse(hint, v3(1.0, 1.0, 1.0), v3(1.45, 1.45, 1.45), 900)
      else stopPulse(hint, v3(1.2, 1.2, 1.2))
    }
    const applyLit = (on: boolean) => {
      if (on === rig.lit) return
      rig.lit = on
      setVisible(litGroup, on)
      LightSource.getMutable(light).active = on
      if (on) {
        lit.push(rig)
        startPulse(flame, v3(0.13, 0.22, 0.13), v3(0.155, 0.27, 0.155), 420)
        popScale(haloE, v3(0.3, 0.3, 0.3), v3(1.7, 1.7, 1.7), 380)
      } else {
        const k = lit.indexOf(rig)
        if (k >= 0) lit.splice(k, 1)
        stopPulse(flame, v3(0.14, 0.24, 0.14))
        stopPulse(haloE, v3(1.7, 1.7, 1.7))
      }
    }

    handles.push({
      id,
      base: Vector3.clone(base),
      flame: Vector3.create(base.x, base.y + FLAME_Y, base.z),
      setLit(on: boolean) {
        const next = on && !isDead
        if (next === isLit) return
        isLit = next
        applyLit(next)
        refreshGlass()
        refreshHint()
      },
      setIgnite(progress: number) {
        ring.set(isDead ? 0 : progress)
      },
      setHighlight(on: boolean) {
        if (on === isHint) return
        isHint = on
        refreshGlass()
        refreshHint()
      },
      setDead(dead: boolean) {
        if (dead === isDead) return
        isDead = dead
        if (dead) {
          isLit = false
          applyLit(false)
          ring.set(0)
        }
        refreshGlass()
        refreshHint()
      }
    })
  })

  engine.addSystem(flickerSystem, 0, 'world-lantern-flicker')
  return handles
}
