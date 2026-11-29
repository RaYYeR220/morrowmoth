import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  VisibilityComponent,
  Billboard,
  BillboardMode,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_SimulationSpace,
  Material
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ARENA, ATTACKS } from '../core/tuning'
import { glowMat, TEX } from '../fx/mat'
import { burst } from '../fx/bursts'

// The moth's attacks. Violet = danger (theirs); amber = light (yours).

export type AttackHooks = {
  player: () => Vector3
  /** chest-height check is done here; return true if the player took the hit */
  hurt: (src: Vector3, knock?: number) => boolean
  push: (dir: Vector3, strength: number) => void
  /** decoys burning on the ground */
  decoys: () => Vector3[]
  burnDecoy: (at: Vector3) => void
  /** P2: snuff lit lanterns inside the gust cone */
  snuff: (origin: Vector3, dir: Vector3, coneDeg: number, range: number) => void
  sfx: (name: string, at?: Vector3) => void
}

const VIOLET = Color3.create(0.62, 0.46, 1)
const HOT = Color3.create(1, 0.42, 0.55)
const FLAT = Quaternion.fromEulerDegrees(90, 0, 0)
const C = ARENA.center
const HIDDEN = Vector3.create(0, -60, 0)

function decal(src: string, color: Color3, intensity: number): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: HIDDEN, rotation: FLAT, scale: Vector3.create(1, 1, 1) })
  MeshRenderer.setPlane(e)
  glowMat(e, color, intensity, src, 0.95)
  VisibilityComponent.create(e, { visible: false })
  return e
}

function show(e: Entity, v: boolean) {
  const vis = VisibilityComponent.getMutable(e)
  if (vis.visible !== v) vis.visible = v
  if (!v) Transform.getMutable(e).position = HIDDEN
}

// ------------------------------------------------------------------ dust fall

type Ring = { decal: Entity; pillar: Entity; at: Vector3.MutableVector3; t: number; live: boolean; struck: boolean; delay: number }

// ------------------------------------------------------------------ mothlings

type Mothling = { e: Entity; pos: Vector3.MutableVector3; vel: Vector3.MutableVector3; t: number; live: boolean; seed: number }

export class Attacks {
  private rings: Ring[] = []
  private gustDecal: Entity
  private gustFx: Entity
  private gustT = -1
  private gustFrom = Vector3.create()
  private gustDir = Vector3.create()
  private slamRing: Entity
  private slamT = -1
  private slamAt = Vector3.create()
  private slamHit = false
  private mark: Entity
  private markOn = false
  private markLocked = false
  private markT = 0
  private swarm: Mothling[] = []

  constructor(private hooks: AttackHooks) {
    for (let i = 0; i < 6; i++) {
      const d = decal(TEX.ring, VIOLET, 1.3)
      const pillar = engine.addEntity()
      Transform.create(pillar, { position: HIDDEN, scale: Vector3.create(1, 1, 1) })
      MeshRenderer.setCylinder(pillar, 1, 0.55)
      glowMat(pillar, Color3.create(0.78, 0.7, 1), 2.4, TEX.glow, 0.55)
      VisibilityComponent.create(pillar, { visible: false })
      this.rings.push({ decal: d, pillar, at: Vector3.create(), t: 0, live: false, struck: false, delay: 0 })
    }
    this.gustDecal = decal('assets/textures/fan.png', VIOLET, 2.4)
    this.gustFx = engine.addEntity()
    Transform.create(this.gustFx, { position: HIDDEN })
    this.slamRing = decal(TEX.ring, Color3.create(0.85, 0.75, 1), 3)
    this.mark = decal(TEX.ring, VIOLET, 3)
    for (let i = 0; i < ATTACKS.mothlings.count; i++) {
      const e = engine.addEntity()
      Transform.create(e, { position: HIDDEN, scale: Vector3.create(0.9, 0.9, 0.9) })
      MeshRenderer.setPlane(e)
      Billboard.create(e, { billboardMode: BillboardMode.BM_ALL })
      Material.setPbrMaterial(e, {
        texture: Material.Texture.Common({ src: TEX.wing }),
        alphaTexture: Material.Texture.Common({ src: TEX.wing }),
        emissiveTexture: Material.Texture.Common({ src: TEX.wing }),
        emissiveColor: Color3.create(0.78, 0.7, 1),
        emissiveIntensity: 1.6,
        transparencyMode: 1,
        alphaTest: 0.3,
        castShadows: false
      })
      VisibilityComponent.create(e, { visible: false })
      this.swarm.push({ e, pos: Vector3.create(), vel: Vector3.create(), t: 0, live: false, seed: i * 1.7 })
    }
  }

  get swarmActive() {
    return this.swarm.some((m) => m.live)
  }

  clear() {
    for (const r of this.rings) {
      r.live = false
      show(r.decal, false)
      show(r.pillar, false)
    }
    this.gustT = -1
    show(this.gustDecal, false)
    if (ParticleSystem.has(this.gustFx)) ParticleSystem.deleteFrom(this.gustFx)
    this.slamT = -1
    show(this.slamRing, false)
    this.huntMark(null, false)
    for (const m of this.swarm) this.killMothling(m, false)
  }

  // ---------------------------------------------------------------- triggers

  dust(target: Vector3, count: number, rand: () => number) {
    const s = ATTACKS.dustFall
    let made = 0
    for (const r of this.rings) {
      if (r.live || made >= count) continue
      // first ring right on the player, the rest scattered around (forces a move, not a guess)
      const a = rand() * Math.PI * 2
      const d = made === 0 ? 0 : s.spread * (0.45 + rand() * 0.55)
      let x = target.x + Math.cos(a) * d
      let z = target.z + Math.sin(a) * d
      const k = Math.hypot(x - C.x, z - C.z)
      if (k > ARENA.radius - 1) {
        x = C.x + ((x - C.x) / k) * (ARENA.radius - 1)
        z = C.z + ((z - C.z) / k) * (ARENA.radius - 1)
      }
      r.at.x = x
      r.at.y = 0.06 + made * 0.004
      r.at.z = z
      r.t = 0
      r.delay = made * 0.18
      r.live = true
      r.struck = false
      made++
    }
    this.hooks.sfx('dust_warn', target)
  }

  gust(from: Vector3, toward: Vector3) {
    this.gustT = 0
    this.gustFrom = Vector3.create(from.x, 0.07, from.z)
    const d = Vector3.create(toward.x - from.x, 0, toward.z - from.z)
    const L = Math.max(0.01, Vector3.length(d))
    this.gustDir = Vector3.create(d.x / L, 0, d.z / L)
    const yaw = (Math.atan2(this.gustDir.x, this.gustDir.z) * 180) / Math.PI
    const len = ATTACKS.gust.range
    const t = Transform.getMutable(this.gustDecal)
    // wedge apex sits under the moth; plane's +V (texture top) points along the gust
    t.position = Vector3.create(this.gustFrom.x + this.gustDir.x * len * 0.5, 0.08, this.gustFrom.z + this.gustDir.z * len * 0.5)
    t.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, yaw, 0), FLAT)
    t.scale = Vector3.create(len * 1.15, len, 1)
    show(this.gustDecal, true)
    this.hooks.sfx('gust_windup', from)
  }

  slam(at: Vector3) {
    this.slamT = 0
    this.slamAt = Vector3.create(at.x, 0.09, at.z)
    this.slamHit = false
    show(this.slamRing, true)
    burst('dust', Vector3.create(at.x, 0.2, at.z), 70)
    this.hooks.sfx('crash', at)
    // the crash itself
    const p = this.hooks.player()
    if (Math.hypot(p.x - at.x, p.z - at.z) < 3.2 && p.y < 2.2) this.hooks.hurt(at, 22)
  }

  mothlings(from: Vector3) {
    let i = 0
    for (const m of this.swarm) {
      if (m.live) continue
      m.live = true
      m.t = 0
      const a = (i / ATTACKS.mothlings.count) * Math.PI * 2
      m.pos.x = from.x + Math.cos(a) * 2.5
      m.pos.y = from.y - 1
      m.pos.z = from.z + Math.sin(a) * 2.5
      m.vel.x = Math.cos(a) * 3
      m.vel.y = -1
      m.vel.z = Math.sin(a) * 3
      VisibilityComponent.getMutable(m.e).visible = true
      i++
    }
    this.hooks.sfx('swarm', from)
  }

  /** P3: the spotlight ring that follows the player, then locks */
  huntMark(at: Vector3 | null, locked: boolean) {
    if (!at) {
      if (this.markOn) show(this.mark, false)
      this.markOn = false
      return
    }
    if (!this.markOn || locked !== this.markLocked) {
      glowMat(this.mark, locked ? HOT : VIOLET, locked ? 4 : 2.6, TEX.ring, 0.95)
      if (locked) this.hooks.sfx('lock', at)
    }
    this.markOn = true
    this.markLocked = locked
    show(this.mark, true)
    const t = Transform.getMutable(this.mark)
    t.position = Vector3.create(at.x, 0.1, at.z)
  }

  // ---------------------------------------------------------------- update

  update(dt: number) {
    const p = this.hooks.player()
    this.updateDust(dt, p)
    this.updateGust(dt, p)
    this.updateSlam(dt, p)
    this.updateSwarm(dt, p)
    if (this.markOn) {
      this.markT += dt
      const s = this.markLocked ? 3.2 + 0.4 * Math.sin(this.markT * 30) : 4.6 + 0.5 * Math.sin(this.markT * 6)
      Transform.getMutable(this.mark).scale = Vector3.create(s, s, 1)
    }
  }

  private updateDust(dt: number, p: Vector3) {
    const s = ATTACKS.dustFall
    for (const r of this.rings) {
      if (!r.live) continue
      r.t += dt
      const t = r.t - r.delay
      if (t < 0) continue
      if (t < s.telegraph) {
        // telegraph: ring closes in from wide to the strike radius
        const k = t / s.telegraph
        const sc = s.radius * 2 * (1.6 - 0.6 * k)
        show(r.decal, true)
        const tr = Transform.getMutable(r.decal)
        tr.position = Vector3.create(r.at.x, r.at.y, r.at.z)
        tr.scale = Vector3.create(sc, sc, 1)
      } else if (!r.struck) {
        r.struck = true
        show(r.pillar, true)
        burst('dust', Vector3.create(r.at.x, 0.2, r.at.z), 26)
        this.hooks.sfx('dust_hit', r.at)
        if (Math.hypot(p.x - r.at.x, p.z - r.at.z) < s.radius && p.y < 2.4) this.hooks.hurt(r.at, 10)
      } else {
        const k = (t - s.telegraph) / 0.5
        if (k >= 1) {
          r.live = false
          show(r.decal, false)
          show(r.pillar, false)
          continue
        }
        const tp = Transform.getMutable(r.pillar)
        const h = 14 * (1 - k * 0.3)
        tp.position = Vector3.create(r.at.x, h / 2, r.at.z)
        tp.scale = Vector3.create(s.radius * 1.6 * (1 - k * 0.6), h, s.radius * 1.6 * (1 - k * 0.6))
        const td = Transform.getMutable(r.decal)
        td.scale = Vector3.create(s.radius * 2 * (1 + k * 0.4), s.radius * 2 * (1 + k * 0.4), 1)
      }
    }
  }

  private updateGust(dt: number, p: Vector3) {
    if (this.gustT < 0) return
    const g = ATTACKS.gust
    const before = this.gustT
    this.gustT += dt
    if (before < g.windup && this.gustT >= g.windup) {
      // release
      const yaw = (Math.atan2(this.gustDir.x, this.gustDir.z) * 180) / Math.PI
      const fx = Transform.getMutable(this.gustFx)
      fx.position = Vector3.create(this.gustFrom.x, 1.2, this.gustFrom.z)
      fx.rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
      ParticleSystem.createOrReplace(this.gustFx, {
        rate: 0,
        loop: false,
        maxParticles: 120,
        lifetime: 1.1,
        bursts: { values: [{ time: 0, count: 120, cycles: 1, interval: 0.01, probability: 1 }] },
        initialSize: { start: 0.08, end: 0.3 },
        sizeOverTime: { start: 1, end: 0.2 },
        initialColor: { start: Color4.create(0.8, 0.72, 1, 0.9), end: Color4.create(0.95, 0.95, 1, 0.8) },
        colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
        initialVelocitySpeed: { start: 12, end: 22 },
        faceTravelDirection: true,
        billboard: false,
        blendMode: PBParticleSystem_BlendMode.PSB_ADD,
        simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
        shape: ParticleSystem.Shape.Cone({ angle: g.coneDeg / 2, radius: 2 }),
        texture: { src: TEX.glow }
      })
      this.hooks.sfx('gust', this.gustFrom)
      this.hooks.snuff(this.gustFrom, this.gustDir, g.coneDeg, g.range)
      // in the cone?
      const dx = p.x - this.gustFrom.x, dz = p.z - this.gustFrom.z
      const dist = Math.hypot(dx, dz)
      if (dist < g.range && dist > 0.01) {
        const cos = (dx * this.gustDir.x + dz * this.gustDir.z) / dist
        if (cos > Math.cos(((g.coneDeg / 2) * Math.PI) / 180)) {
          if (this.hooks.hurt(this.gustFrom, 0)) this.hooks.push(this.gustDir, g.force)
        }
      }
    }
    if (this.gustT >= g.windup + 0.35) {
      show(this.gustDecal, false)
    } else {
      // decal brightens as the wind-up completes
      const k = Math.min(1, this.gustT / g.windup)
      const sc = Transform.getMutable(this.gustDecal).scale
      sc.x = ATTACKS.gust.range * (0.9 + 0.25 * k)
    }
    if (this.gustT > g.windup + 1.4) this.gustT = -1
  }

  private updateSlam(dt: number, p: Vector3) {
    if (this.slamT < 0) return
    const s = ATTACKS.slam
    this.slamT += dt
    const r = 1 + this.slamT * s.ringSpeed
    if (r >= s.maxRadius) {
      this.slamT = -1
      show(this.slamRing, false)
      return
    }
    const t = Transform.getMutable(this.slamRing)
    t.position = Vector3.create(this.slamAt.x, 0.09, this.slamAt.z)
    t.scale = Vector3.create(r * 2, r * 2, 1)
    if (!this.slamHit) {
      const d = Math.hypot(p.x - this.slamAt.x, p.z - this.slamAt.z)
      if (Math.abs(d - r) < s.ringWidth && p.y < s.jumpClear) {
        this.slamHit = this.hooks.hurt(this.slamAt, 14)
      }
    }
  }

  private updateSwarm(dt: number, p: Vector3) {
    const m = ATTACKS.mothlings
    const decoys = this.hooks.decoys()
    for (const b of this.swarm) {
      if (!b.live) continue
      b.t += dt
      if (b.t > m.life) {
        this.killMothling(b, true)
        continue
      }
      // nearest decoy wins over the player (moths to a flame)
      let tx = p.x, ty = p.y + 1.3, tz = p.z
      let toDecoy = false
      let best = 16
      for (const d of decoys) {
        const dd = Math.hypot(d.x - b.pos.x, d.z - b.pos.z)
        if (dd < best) {
          best = dd
          tx = d.x
          ty = d.y + 0.4
          tz = d.z
          toDecoy = true
        }
      }
      const wob = Math.sin(b.t * 5 + b.seed) * 1.6
      const dx = tx - b.pos.x, dy = ty - b.pos.y + Math.sin(b.t * 3 + b.seed) * 0.6, dz = tz - b.pos.z
      const L = Math.max(0.01, Math.hypot(dx, dy, dz))
      const sp = m.speed * (toDecoy ? 1.35 : 1)
      b.vel.x += ((dx / L) * sp - b.vel.x + -dz / L * wob) * Math.min(1, dt * 2.6)
      b.vel.y += ((dy / L) * sp - b.vel.y) * Math.min(1, dt * 2.6)
      b.vel.z += ((dz / L) * sp - b.vel.z + dx / L * wob) * Math.min(1, dt * 2.6)
      b.pos.x += b.vel.x * dt
      b.pos.y += b.vel.y * dt
      b.pos.z += b.vel.z * dt
      const tr = Transform.getMutable(b.e)
      tr.position = Vector3.create(b.pos.x, b.pos.y, b.pos.z)
      const flap = 0.55 + 0.45 * Math.abs(Math.sin(b.t * 18 + b.seed))
      tr.scale = Vector3.create(1.1 * flap, 0.9, 1)
      if (toDecoy && L < m.burnRadius) {
        burst('spark', b.pos, 18)
        this.hooks.burnDecoy(b.pos)
        this.hooks.sfx('mothling_burn', b.pos)
        this.killMothling(b, false)
      } else if (!toDecoy && L < m.hitRadius) {
        this.hooks.hurt(b.pos, 8)
        this.killMothling(b, true)
      }
    }
  }

  private killMothling(b: Mothling, puff: boolean) {
    if (b.live && puff) burst('dust', b.pos, 10)
    b.live = false
    VisibilityComponent.getMutable(b.e).visible = false
    Transform.getMutable(b.e).position = HIDDEN
  }
}
