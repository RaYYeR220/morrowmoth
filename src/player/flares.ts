import { engine, Entity, Transform, MeshRenderer, VisibilityComponent, Billboard, BillboardMode } from '@dcl/sdk/ecs'
import { Color3, Vector3 } from '@dcl/sdk/math'
import { ARENA, PLAYER } from '../core/tuning'
import { glowMat } from '../fx/mat'

// Thrown flares: ballistic light. In flight they can strike the moth; on the ground they burn
// for a few seconds as decoys (mothlings fly into them and burn).

export type FlareHitTest = (from: Vector3, to: Vector3) => 'weak' | 'body' | null

type Flare = {
  e: Entity
  core: Entity
  alive: boolean
  flying: boolean
  pos: Vector3.MutableVector3
  vel: Vector3.MutableVector3
  t: number
  burn: number
}

const POOL = 10
const C = ARENA.center

export class Flares {
  private pool: Flare[] = []
  private cooldown = 0
  private prev = Vector3.create()

  constructor() {
    for (let i = 0; i < POOL; i++) {
      const e = engine.addEntity()
      Transform.create(e, { position: Vector3.create(0, -50, 0), scale: Vector3.create(1.1, 1.1, 1.1) })
      MeshRenderer.setPlane(e)
      Billboard.create(e, { billboardMode: BillboardMode.BM_ALL })
      glowMat(e, Color3.create(1, 0.72, 0.3), 4)
      const core = engine.addEntity()
      Transform.create(core, { parent: e, scale: Vector3.create(0.28, 0.28, 0.28) })
      MeshRenderer.setSphere(core)
      glowMat(core, Color3.create(1, 0.95, 0.8), 6)
      VisibilityComponent.create(e, { visible: false })
      VisibilityComponent.create(core, { visible: false })
      this.pool.push({ e, core, alive: false, flying: false, pos: Vector3.create(), vel: Vector3.create(), t: 0, burn: 0 })
    }
  }

  ready() {
    return this.cooldown <= 0
  }

  /** Launch from `start` so the flare passes through `target`. */
  throw(start: Vector3, target: Vector3): boolean {
    if (this.cooldown > 0) return false
    const f = this.pool.find((x) => !x.alive) ?? this.oldestBurning()
    if (!f) return false
    this.cooldown = PLAYER.flareCooldown
    const d = Vector3.subtract(target, start)
    const dist = Vector3.length(d)
    const T = Math.max(0.12, dist / PLAYER.flareSpeed)
    f.vel.x = d.x / T
    f.vel.y = d.y / T + 0.5 * PLAYER.flareGravity * T
    f.vel.z = d.z / T
    f.pos.x = start.x
    f.pos.y = start.y
    f.pos.z = start.z
    f.alive = true
    f.flying = true
    f.t = 0
    f.burn = 0
    VisibilityComponent.getMutable(f.e).visible = true
    VisibilityComponent.getMutable(f.core).visible = true
    Transform.getMutable(f.e).scale = Vector3.create(1.1, 1.1, 1.1)
    this.place(f)
    return true
  }

  private oldestBurning(): Flare | undefined {
    let best: Flare | undefined
    for (const f of this.pool) if (f.alive && !f.flying && (!best || f.burn > best.burn)) best = f
    return best
  }

  /** Burning ground flares (decoys). */
  burning(out: Vector3[]): Vector3[] {
    out.length = 0
    for (const f of this.pool) if (f.alive && !f.flying) out.push(f.pos)
    return out
  }

  /** Extinguish one decoy at index (a mothling flew into it). */
  consumeNear(p: Vector3, r: number): boolean {
    for (const f of this.pool) {
      if (f.alive && !f.flying && Vector3.distance(f.pos, p) < r) {
        f.burn += 0.9 // a mothling burns a chunk of it
        return true
      }
    }
    return false
  }

  clear() {
    for (const f of this.pool) this.kill(f)
  }

  /** Returns events this frame. */
  update(dt: number, hit: FlareHitTest, onHit: (kind: 'weak' | 'body', at: Vector3) => void, onLand: (at: Vector3, inSea: boolean) => void) {
    if (this.cooldown > 0) this.cooldown -= dt
    for (const f of this.pool) {
      if (!f.alive) continue
      f.t += dt
      if (f.flying) {
        this.prev.x = f.pos.x
        this.prev.y = f.pos.y
        this.prev.z = f.pos.z
        f.vel.y -= PLAYER.flareGravity * dt
        f.pos.x += f.vel.x * dt
        f.pos.y += f.vel.y * dt
        f.pos.z += f.vel.z * dt
        const r = hit(this.prev, f.pos)
        if (r) {
          onHit(r, Vector3.clone(f.pos))
          this.kill(f)
          continue
        }
        if (f.pos.y <= 0.15) {
          const inSea = Math.hypot(f.pos.x - C.x, f.pos.z - C.z) > ARENA.radius + 1
          onLand(Vector3.clone(f.pos), inSea)
          if (inSea) {
            this.kill(f)
            continue
          }
          f.flying = false
          f.pos.y = 0.25
          f.burn = 0
        } else if (f.t > PLAYER.flareMaxFlight + 1.5) {
          this.kill(f)
          continue
        }
      } else {
        f.burn += dt
        const left = PLAYER.flareLife - f.burn
        if (left <= 0) {
          this.kill(f)
          continue
        }
        const s = 0.55 + 0.55 * Math.min(1, left / 1.2) * (0.85 + 0.15 * Math.sin(f.t * 23))
        Transform.getMutable(f.e).scale = Vector3.create(s * 1.6, s * 1.6, s * 1.6)
      }
      this.place(f)
    }
  }

  private place(f: Flare) {
    const p = Transform.getMutable(f.e).position
    p.x = f.pos.x
    p.y = f.pos.y
    p.z = f.pos.z
  }

  private kill(f: Flare) {
    f.alive = false
    f.flying = false
    VisibilityComponent.getMutable(f.e).visible = false
    VisibilityComponent.getMutable(f.core).visible = false
    Transform.getMutable(f.e).position = Vector3.create(0, -50, 0)
  }
}

/** Shortest distance from point c to segment ab. */
export function segPointDist(a: Vector3, b: Vector3, c: Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z
  const acx = c.x - a.x, acy = c.y - a.y, acz = c.z - a.z
  const L = abx * abx + aby * aby + abz * abz
  let t = L > 1e-9 ? (acx * abx + acy * aby + acz * abz) / L : 0
  t = Math.max(0, Math.min(1, t))
  const dx = a.x + abx * t - c.x, dy = a.y + aby * t - c.y, dz = a.z + abz * t - c.z
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

