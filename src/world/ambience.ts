import { Entity, ParticleSystem, PBParticleSystem_BlendMode, PBParticleSystem_SimulationSpace } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { ARENA } from '../core/tuning'
import { GLOW_SRC } from './materials'
import { node, v3 } from './util'

/** 1..3 = night phases, 4 = dawn */
export type MoodKind = 1 | 2 | 3 | 4

type Dust = { rate: number; life: number; rgb: [number, number, number]; alpha: number; wind: [number, number, number]; rise: number }

// Drifting motes over the arena. max 110 live (sea sparkle takes 90 more: 200 total for the world).
const MAX_DUST = 110
const DUST: Record<MoodKind, Dust> = {
  1: { rate: 10, life: 10, rgb: [0.72, 0.8, 1.0], alpha: 0.55, wind: [0.06, 0, 0.03], rise: -0.012 },
  2: { rate: 18, life: 6, rgb: [0.78, 0.74, 0.86], alpha: 0.6, wind: [0.85, 0.04, 0.32], rise: 0.004 },
  3: { rate: 6, life: 9, rgb: [0.5, 0.55, 0.7], alpha: 0.4, wind: [0.04, 0, 0.02], rise: 0.006 },
  4: { rate: 12, life: 9, rgb: [1.0, 0.84, 0.56], alpha: 0.7, wind: [0.05, 0, 0.08], rise: -0.03 }
}

let dust: Entity | undefined
let current: MoodKind | 0 = 0

export function buildAmbience(): void {
  const C = ARENA.center
  dust = node(undefined, v3(C.x, 5, C.z))
  ParticleSystem.create(dust, {
    active: true,
    rate: DUST[1].rate,
    maxParticles: MAX_DUST,
    lifetime: DUST[1].life,
    gravity: DUST[1].rise,
    initialSize: { start: 0.05, end: 0.13 },
    sizeOverTime: { start: 1, end: 0.6 },
    initialVelocitySpeed: { start: 0.03, end: 0.2 },
    texture: { src: GLOW_SRC },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    billboard: true,
    shape: ParticleSystem.Shape.Box({ size: v3(40, 9, 40) }),
    loop: true,
    prewarm: true,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD
  })
  ambienceMood(1)
}

/** Retunes the motes for a phase. Called on mood changes only. */
export function ambienceMood(kind: MoodKind): void {
  if (!dust || kind === current) return
  current = kind
  const d = DUST[kind]
  const ps = ParticleSystem.getMutable(dust)
  ps.rate = d.rate
  ps.lifetime = d.life
  ps.gravity = d.rise
  ps.additionalForce = Vector3.create(d.wind[0], d.wind[1], d.wind[2])
  const [r, g, b] = d.rgb
  ps.initialColor = { start: Color4.create(r, g, b, d.alpha * 0.7), end: Color4.create(r, g, b, d.alpha) }
  ps.colorOverTime = { start: Color4.create(r, g, b, d.alpha), end: Color4.create(r, g, b, 0) }
}
