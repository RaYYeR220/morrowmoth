import { Phase } from './clock'
import { ARENA, LURE, MOTH } from './tuning'
import { V3, dampV, moveToward, v3, vcopy, vdist, vdistXZ, vset, yawTo, angleDiffDeg, wrapDeg } from './vec'

// The moth's mind, engine-free. The engine feeds it a world snapshot each frame,
// applies `pos` / `yaw` / `flap` to the rig and reacts to the events it emits.

export type LightKind = 'lantern' | 'flare' | 'player' | 'lighthouse'
export type LightInfo = { id: number; kind: LightKind; pos: V3; lit: boolean }

export type AttackKind = 'dust' | 'gust' | 'mothlings'

export type MothState =
  | 'idle'
  | 'circle'
  | 'attack'
  | 'toLight'
  | 'entranced'
  | 'smother'
  | 'transition'
  | 'hunt'
  | 'huntLock'
  | 'huntDive'
  | 'crashed'
  | 'rise'
  | 'toBeam'
  | 'pinned'
  | 'dying'

export type BrainEvent =
  | { t: 'state'; from: MothState; to: MothState }
  | { t: 'attack'; kind: AttackKind; target: V3 }
  | { t: 'entranced'; lightId: number }
  | { t: 'smother'; lightId: number }
  | { t: 'huntLock'; at: V3 }
  | { t: 'huntDive'; at: V3 }
  | { t: 'crash'; at: V3 }
  | { t: 'pinned' }
  | { t: 'beamBreak' }

export type World = {
  phase: Phase
  lights: readonly LightInfo[]
  player: V3
  swarmActive: boolean
  beamOn: boolean
  /** onboarding grace: circle without attacking */
  calm?: boolean
  rand: () => number
}

const C = ARENA.center
const lure = (l: LightInfo) => (l.kind === 'lantern' ? LURE.lantern : l.kind === 'lighthouse' ? LURE.lighthouse : l.kind === 'flare' ? LURE.flare : LURE.playerLantern)

export class MothBrain {
  state: MothState = 'idle'
  pos: V3 = v3(C.x, 26, C.z + 30)
  yaw = 180
  /** 0 = wings still, 1 = frantic */
  flap = 0.5
  /** wings folded back (dive) 0..1 */
  fold = 0
  /** eyespots vulnerable */
  exposed = false
  /** target of the hunt spotlight (P3) */
  huntMark: V3 | null = null

  private t = 0
  private orbit = Math.PI * 1.5
  private nextAttack = 2.5
  private attackLen = 0
  private lightId = -1
  private lightPos = v3()
  private diveFrom = v3()
  private diveTo = v3()
  private lastAttack: AttackKind | null = null
  private huntsSinceDust = 0
  private events: BrainEvent[] = []
  private goal = v3()

  /** Called once the intro cinematic hands over control. */
  begin(phase: Phase) {
    this.go(phase === 3 ? 'hunt' : 'circle')
    this.nextAttack = phase === 1 ? 4.5 : 2
  }

  /** Teleport-free reset used by checkpoints. */
  reset(phase: Phase) {
    this.exposed = false
    this.fold = 0
    this.huntMark = null
    this.lightId = -1
    vset(this.pos, C.x, MOTH.orbitHeight + 4, C.z + 18)
    this.begin(phase)
  }

  /** Phase boundary crossed: rise, screech, then come back meaner. */
  transition() {
    this.exposed = false
    this.lightId = -1
    this.huntMark = null
    this.go('transition')
  }

  die() {
    this.exposed = false
    this.huntMark = null
    this.go('dying')
  }

  step(dt: number, w: World): BrainEvent[] {
    this.events.length = 0
    this.t += dt
    switch (this.state) {
      case 'idle':
        this.flap = 0.45
        break
      case 'circle':
        this.circle(dt, w)
        break
      case 'attack':
        this.attack(dt, w)
        break
      case 'toLight':
        this.toLight(dt, w)
        break
      case 'entranced':
        this.entranced(dt, w)
        break
      case 'smother':
        this.smother(dt, w)
        break
      case 'transition':
        this.transitionStep(dt, w)
        break
      case 'hunt':
        this.hunt(dt, w)
        break
      case 'huntLock':
        this.huntLock(dt, w)
        break
      case 'huntDive':
        this.huntDive(dt, w)
        break
      case 'crashed':
        this.crashed(dt, w)
        break
      case 'rise':
        this.rise(dt, w)
        break
      case 'toBeam':
        this.toBeam(dt, w)
        break
      case 'pinned':
        this.pinned(dt, w)
        break
      case 'dying':
        this.flap = 1
        this.exposed = false
        break
    }
    return this.events
  }

  // ---------------------------------------------------------------- states

  private circle(dt: number, w: World) {
    this.flap = 0.5
    this.fold = 0
    this.orbit += MOTH.orbitSpeed * dt
    vset(
      this.goal,
      C.x + Math.cos(this.orbit) * MOTH.orbitRadius,
      MOTH.orbitHeight + Math.sin(this.t * 0.9) * 1.2,
      C.z + Math.sin(this.orbit) * MOTH.orbitRadius
    )
    dampV(this.pos, this.goal, 1.6, dt)
    this.faceAlong(dt, w.player, 0.35)

    const lamp = this.bestLight(w)
    if (lamp) return this.headTo(lamp)

    if (w.calm) return
    this.nextAttack -= dt
    if (this.nextAttack <= 0) this.startAttack(w)
  }

  private startAttack(w: World) {
    const p = w.phase
    let kind: AttackKind
    const r = w.rand()
    if (p === 1) kind = this.lastAttack === 'dust' ? (r < 0.75 ? 'gust' : 'dust') : r < 0.7 ? 'dust' : 'gust'
    else {
      const canSwarm = !w.swarmActive && this.lastAttack !== 'mothlings'
      if (canSwarm && r < 0.42) kind = 'mothlings'
      else kind = this.lastAttack === 'dust' ? 'gust' : r < 0.6 ? 'dust' : 'gust'
    }
    this.lastAttack = kind
    this.attackLen = kind === 'gust' ? 2.0 : kind === 'dust' ? 1.7 : 1.6
    this.go('attack')
    this.events.push({ t: 'attack', kind, target: vcopy(w.player) })
  }

  private attack(dt: number, w: World) {
    this.flap = this.lastAttack === 'gust' ? (this.t < 1.05 ? 0.15 : 1) : 0.8
    // hold position, face the player
    this.faceAlong(dt, w.player, 1)
    if (this.t >= this.attackLen) {
      this.nextAttack = (w.phase === 1 ? 3.2 : 2.4) * (0.85 + w.rand() * 0.3)
      this.go('circle')
    }
  }

  private headTo(l: LightInfo) {
    this.lightId = l.id
    this.lightPos = vcopy(l.pos)
    this.go('toLight')
  }

  private toLight(dt: number, w: World) {
    this.flap = 1
    const l = w.lights.find((x) => x.id === this.lightId)
    if (!l || !l.lit) return this.go('circle')
    vset(this.goal, l.pos.x, l.pos.y + MOTH.entranceHeight + 1.6, l.pos.z)
    this.faceAlong(dt, this.goal, 3)
    const left = moveToward(this.pos, this.goal, MOTH.diveSpeed * dt * Math.min(1, 0.35 + this.t))
    if (left < 0.4) {
      this.exposed = true
      this.go('entranced')
      this.events.push({ t: 'entranced', lightId: this.lightId })
    }
  }

  private entranced(dt: number, w: World) {
    this.flap = 0.3 + 0.1 * Math.sin(this.t * 7)
    const l = this.lightPos
    const a = this.t * 1.1
    vset(this.goal, l.x + Math.cos(a) * 1.4, l.y + MOTH.entranceHeight + 1.6 + Math.sin(this.t * 2.3) * 0.45, l.z + Math.sin(a) * 1.4)
    dampV(this.pos, this.goal, 4, dt)
    // face the flame, nose tipping around it
    this.faceAlong(dt, v3(l.x, this.pos.y, l.z), 2)
    const dur = MOTH.entranceTime[w.phase - 1] || 5
    if (this.t >= dur) {
      this.exposed = false
      this.go('smother')
      this.events.push({ t: 'smother', lightId: this.lightId })
    }
  }

  private smother(dt: number, w: World) {
    // a heavy downward wingbeat onto the flame, then away
    this.flap = this.t < 0.5 ? 1 : 0.7
    const l = this.lightPos
    vset(this.goal, l.x, l.y + (this.t < 0.45 ? 2.8 : 8), l.z)
    dampV(this.pos, this.goal, 5, dt)
    if (this.t >= MOTH.smotherTime) {
      this.lightId = -1
      this.nextAttack = 1.8
      this.go(w.phase === 3 ? 'rise' : 'circle')
    }
  }

  private transitionStep(dt: number, w: World) {
    this.flap = 1
    vset(this.goal, C.x, 18, C.z + 4)
    dampV(this.pos, this.goal, 1.4, dt)
    this.faceAlong(dt, w.player, 1)
    if (this.t >= 3.6) {
      this.nextAttack = 1.5
      this.go(w.phase === 3 ? 'hunt' : 'circle')
    }
  }

  private hunt(dt: number, w: World) {
    this.flap = 0.6
    this.fold = 0
    if (w.beamOn) return this.go('toBeam')
    const p = w.player
    // hang above and slightly behind the player
    vset(this.goal, p.x + Math.sin(this.t * 0.7) * 5, MOTH.orbitHeight + 1, p.z + Math.cos(this.t * 0.7) * 5)
    dampV(this.pos, this.goal, 1.2, dt)
    this.faceAlong(dt, p, 1.5)
    if (!this.huntMark) this.huntMark = v3()
    vset(this.huntMark, p.x, p.y, p.z)
    if (this.t >= MOTH.huntTrack) {
      // every third hunt, rain dust instead of diving (keeps the player moving)
      if (this.huntsSinceDust >= 2 && w.rand() < 0.5) {
        this.huntsSinceDust = 0
        this.lastAttack = 'dust'
        this.attackLen = 1.7
        this.huntMark = null
        this.events.push({ t: 'attack', kind: 'dust', target: vcopy(p) })
        return this.go('rise')
      }
      this.huntsSinceDust++
      this.diveTo = v3(p.x, 1.4, p.z)
      this.huntMark = vcopy(this.diveTo)
      this.go('huntLock')
      this.events.push({ t: 'huntLock', at: vcopy(this.diveTo) })
    }
  }

  private huntLock(dt: number, w: World) {
    this.flap = 0.2
    this.fold = Math.min(1, this.t / MOTH.huntLock)
    this.faceAlong(dt, this.diveTo, 4)
    // rear back
    this.pos.y += dt * 2.2
    if (this.t >= MOTH.huntLock) {
      this.diveFrom = vcopy(this.pos)
      this.go('huntDive')
      this.events.push({ t: 'huntDive', at: vcopy(this.diveTo) })
    }
  }

  private huntDive(dt: number, w: World) {
    this.flap = 0
    this.fold = 1
    const k = Math.min(1, this.t / MOTH.huntDiveTime)
    const e = k * k
    this.pos.x = this.diveFrom.x + (this.diveTo.x - this.diveFrom.x) * e
    this.pos.y = this.diveFrom.y + (this.diveTo.y + 1.2 - this.diveFrom.y) * e
    this.pos.z = this.diveFrom.z + (this.diveTo.z - this.diveFrom.z) * e
    if (k >= 1) {
      this.huntMark = null
      this.exposed = true
      this.go('crashed')
      this.events.push({ t: 'crash', at: vcopy(this.diveTo) })
    }
  }

  private crashed(dt: number, w: World) {
    this.flap = 0.12 + 0.08 * Math.sin(this.t * 11)
    this.fold = Math.max(0, 1 - this.t * 2)
    if (w.beamOn) {
      this.exposed = false
      return this.go('toBeam')
    }
    if (this.t >= MOTH.crashExposed) {
      this.exposed = false
      this.go('rise')
    }
  }

  private rise(dt: number, w: World) {
    this.flap = 0.9
    this.fold = 0
    vset(this.goal, this.pos.x, MOTH.orbitHeight + 1, this.pos.z)
    dampV(this.pos, this.goal, 2.2, dt)
    if (w.beamOn) return this.go('toBeam')
    if (this.t >= 1.4) this.go(w.phase === 3 ? 'hunt' : 'circle')
  }

  private toBeam(dt: number, w: World) {
    this.flap = 1
    this.fold = 0
    this.huntMark = null
    const L = ARENA.lighthouse
    // hover just south of the lamp room, where the beam sweeps
    vset(this.goal, L.x, ARENA.lighthouseLampY - 1.2, L.z - 6.5)
    this.faceAlong(dt, v3(L.x, ARENA.lighthouseLampY, L.z), 3)
    const left = moveToward(this.pos, this.goal, MOTH.flySpeed * 1.4 * dt)
    if (left < 0.5) {
      this.exposed = true
      this.go('pinned')
      this.events.push({ t: 'pinned' })
    }
  }

  private pinned(dt: number, w: World) {
    this.flap = 0.25 + 0.15 * Math.sin(this.t * 9)
    const L = ARENA.lighthouse
    vset(this.goal, L.x + Math.sin(this.t * 1.3) * 1.2, ARENA.lighthouseLampY - 1.2 + Math.sin(this.t * 2.1) * 0.5, L.z - 6.5)
    dampV(this.pos, this.goal, 3, dt)
    if (this.t >= MOTH.pinnedTime || !w.beamOn) {
      this.exposed = false
      this.go('rise')
      this.events.push({ t: 'beamBreak' })
    }
  }

  // ---------------------------------------------------------------- helpers

  private bestLight(w: World): LightInfo | null {
    let best: LightInfo | null = null
    let bestScore = 0
    for (const l of w.lights) {
      if (!l.lit || l.kind !== 'lantern') continue
      const s = lure(l) - vdist(l.pos, this.pos) * 0.01
      if (s > bestScore) (best = l), (bestScore = s)
    }
    return best
  }

  private faceAlong(dt: number, target: V3, rate: number) {
    if (vdistXZ(this.pos, target) < 0.3) return
    const want = yawTo(this.pos, target)
    const d = angleDiffDeg(this.yaw, want)
    this.yaw = wrapDeg(this.yaw + d * (1 - Math.exp(-rate * 2.2 * dt)))
  }

  private go(next: MothState) {
    if (next === this.state) {
      this.t = 0
      return
    }
    this.events.push({ t: 'state', from: this.state, to: next })
    this.state = next
    this.t = 0
  }
}
