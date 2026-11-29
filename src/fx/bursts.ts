import {
  engine,
  Entity,
  Transform,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_SimulationSpace,
  PBParticleSystem
} from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { TEX } from './mat'

// One-shot particle bursts from a tiny pool of emitters (scene budget: ≤ 8 emitters, ≤ 1000 particles).

export type BurstKind = 'spark' | 'dust' | 'ember' | 'sun'

const PRESETS: Record<BurstKind, (count: number) => PBParticleSystem> = {
  spark: (count) => ({
    rate: 0,
    loop: false,
    maxParticles: 110,
    lifetime: 0.7,
    gravity: 0.6,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    initialSize: { start: 0.06, end: 0.18 },
    sizeOverTime: { start: 1, end: 0 },
    initialColor: { start: Color4.create(1, 0.92, 0.6, 1), end: Color4.create(1, 0.6, 0.2, 1) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 0.5, 0.2, 0) },
    initialVelocitySpeed: { start: 4, end: 11 },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Sphere({ radius: 0.3 }),
    texture: { src: TEX.glow }
  }),
  ember: (count) => ({
    rate: 0,
    loop: false,
    maxParticles: 110,
    lifetime: 1.4,
    gravity: -0.25,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    initialSize: { start: 0.08, end: 0.22 },
    sizeOverTime: { start: 1, end: 0.1 },
    initialColor: { start: Color4.create(1, 0.8, 0.4, 1), end: Color4.create(1, 0.55, 0.2, 1) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 0.4, 0.1, 0) },
    initialVelocitySpeed: { start: 1, end: 3.5 },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Sphere({ radius: 0.5 }),
    texture: { src: TEX.glow }
  }),
  dust: (count) => ({
    rate: 0,
    loop: false,
    maxParticles: 90,
    lifetime: 1.3,
    gravity: 0.15,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    initialSize: { start: 0.25, end: 0.7 },
    sizeOverTime: { start: 0.6, end: 1.6 },
    initialColor: { start: Color4.create(0.78, 0.7, 1, 0.75), end: Color4.create(0.9, 0.88, 1, 0.55) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
    initialVelocitySpeed: { start: 1.5, end: 4.5 },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Cone({ angle: 70, radius: 1.2 }),
    texture: { src: TEX.glow }
  }),
  sun: (count) => ({
    rate: 0,
    loop: false,
    maxParticles: 110,
    lifetime: 3.5,
    gravity: -0.05,
    bursts: { values: [{ time: 0, count, cycles: 1, interval: 0.01, probability: 1 }] },
    initialSize: { start: 0.15, end: 0.5 },
    sizeOverTime: { start: 1, end: 0 },
    initialColor: { start: Color4.create(1, 0.95, 0.75, 1), end: Color4.create(1, 0.7, 0.45, 1) },
    colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 0.6, 0.5, 0) },
    initialVelocitySpeed: { start: 3, end: 12 },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
    shape: ParticleSystem.Shape.Sphere({ radius: 1.5 }),
    texture: { src: TEX.glow }
  })
}

class Emitter {
  readonly e: Entity
  busy = 0
  constructor() {
    this.e = engine.addEntity()
    Transform.create(this.e, { position: Vector3.create(0, -40, 0) })
  }
}

const pool: Emitter[] = []

export function initBursts(n = 4) {
  for (let i = 0; i < n; i++) pool.push(new Emitter())
  engine.addSystem((dt) => {
    for (const em of pool) if (em.busy > 0) em.busy -= dt
  })
}

/** Fire a one-shot burst. Dust cones point up from the ground. */
export function burst(kind: BurstKind, at: Vector3, count = 40) {
  let em = pool.find((x) => x.busy <= 0)
  if (!em) em = pool.reduce((a, b) => (a.busy < b.busy ? a : b))
  const cfg = PRESETS[kind](count)
  em.busy = (cfg.lifetime ?? 1) + 0.1
  const t = Transform.getMutable(em.e)
  t.position = Vector3.create(at.x, at.y, at.z)
  t.rotation = kind === 'dust' ? Quaternion.fromEulerDegrees(-90, 0, 0) : Quaternion.Identity()
  ParticleSystem.createOrReplace(em.e, cfg)
}
