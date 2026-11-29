import { Entity, Material, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace, Tween } from '@dcl/sdk/ecs'
import { Color4, Vector2 } from '@dcl/sdk/math'
import { ARENA } from '../core/tuning'
import { GLOW_SRC, MAT } from './materials'
import { flat, node, startPulse, v3, lerp } from './util'

export const SEA_Y = -0.6
const SIZE = 96 // the whole scene; anything larger is clipped at the parcel edge anyway

/** Sea sparkle emitter: faint cool twinkles at night, a field of gold glints at sunrise. */
const SPARKLE = { nightRate: 20, dawnRate: 105, max: 90 }

let glints: Entity | undefined
let sparkle: Entity | undefined
let lastK = -1

export function buildSea(): void {
  const C = ARENA.center
  const sea = flat(undefined, v3(C.x, SEA_Y, C.z), SIZE, SIZE, MAT.sea())
  Tween.setTextureMoveContinuous(sea, Vector2.create(0.33, 0.94), 0.012)

  glints = flat(undefined, v3(C.x, SEA_Y + 0.04, C.z), SIZE, SIZE, MAT.glints(0))
  Tween.setTextureMoveContinuous(glints, Vector2.create(-0.91, 0.41), 0.018)

  // surf ring hugging the cliff, breathing like a slow tide
  const foam = flat(undefined, v3(C.x, SEA_Y + 0.07, C.z), 56, 56, MAT.foam())
  startPulse(foam, v3(56, 56, 1), v3(57.4, 57.4, 1), 4200)

  // particles spawn in a thin sheet at the waterline; the ones under the island are hidden by the ground
  sparkle = node(undefined, v3(C.x, SEA_Y + 0.09, C.z))
  ParticleSystem.create(sparkle, {
    active: true,
    rate: SPARKLE.nightRate,
    maxParticles: SPARKLE.max,
    lifetime: 0.9,
    gravity: 0,
    initialSize: { start: 0.07, end: 0.2 },
    sizeOverTime: { start: 1, end: 0.15 },
    initialColor: { start: Color4.create(0.62, 0.75, 1, 0.8), end: Color4.create(0.8, 0.88, 1, 1) },
    colorOverTime: { start: Color4.create(0.7, 0.8, 1, 1), end: Color4.create(0.7, 0.8, 1, 0) },
    initialVelocitySpeed: { start: 0, end: 0.04 },
    texture: { src: GLOW_SRC },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    billboard: true,
    shape: ParticleSystem.Shape.Box({ size: v3(SIZE - 2, 0.02, SIZE - 2) }),
    loop: true,
    prewarm: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
}

/** 0 = night sea, 1 = sunrise sparkle. Writes only on meaningful change. */
export function seaDawn(k: number): void {
  if (!glints || !sparkle) return
  const q = Math.round(k * 20) / 20
  if (q === lastK) return
  lastK = q
  Material.setPbrMaterial(glints, MAT.glints(q))
  const ps = ParticleSystem.getMutable(sparkle)
  ps.rate = lerp(SPARKLE.nightRate, SPARKLE.dawnRate, q)
  ps.initialSize = { start: lerp(0.07, 0.14, q), end: lerp(0.2, 0.42, q) }
  ps.initialColor = {
    start: Color4.create(lerp(0.62, 1, q), lerp(0.75, 0.78, q), lerp(1, 0.45, q), 0.85),
    end: Color4.create(lerp(0.8, 1, q), lerp(0.88, 0.92, q), lerp(1, 0.7, q), 1)
  }
  ps.colorOverTime = {
    start: Color4.create(lerp(0.7, 1, q), lerp(0.8, 0.85, q), lerp(1, 0.55, q), 1),
    end: Color4.create(lerp(0.7, 1, q), lerp(0.8, 0.85, q), lerp(1, 0.55, q), 0)
  }
}
