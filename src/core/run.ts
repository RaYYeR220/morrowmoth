import { Phase, applyHit, phaseOf, phaseStart } from './clock'
import { PLAYER } from './tuning'

// One attempt at bringing the morning back. Pure state, no engine.

export type Mode = 'waiting' | 'intro' | 'fight' | 'transition' | 'gameover' | 'dawn' | 'results'

export type RunEvent =
  | { t: 'mode'; mode: Mode }
  | { t: 'hit'; minutes: number }
  | { t: 'phase'; phase: Phase }
  | { t: 'dawn' }
  | { t: 'hurt'; embers: number }
  | { t: 'dead' }
  | { t: 'respawn'; phase: Phase }

export class Run {
  mode: Mode = 'waiting'
  minutes = 0
  embers: number = PLAYER.embers
  deaths = 0
  hits = 0
  /** seconds since the fight began (intro and the dawn cinematic excluded) */
  time = 0
  private invuln = 0
  private modeT = 0
  private checkpoint: Phase = 1

  get phase(): Phase {
    return phaseOf(this.minutes)
  }
  get invulnerable() {
    return this.invuln > 0 || this.mode !== 'fight'
  }
  get modeTime() {
    return this.modeT
  }

  start(): RunEvent[] {
    this.minutes = 0
    this.embers = PLAYER.embers
    this.deaths = 0
    this.hits = 0
    this.time = 0
    this.checkpoint = 1
    return this.set('intro')
  }

  beginFight(): RunEvent[] {
    return this.set('fight')
  }

  tick(dt: number): RunEvent[] {
    this.modeT += dt
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt)
    // wall-clock of the attempt, deaths included (matches the server's clock)
    if (this.mode === 'fight' || this.mode === 'transition' || this.mode === 'gameover') this.time += dt
    return []
  }

  /** A flare struck an exposed eyespot. */
  hitBoss(): RunEvent[] {
    if (this.mode !== 'fight') return []
    const r = applyHit(this.minutes)
    this.minutes = r.minutes
    this.hits++
    const out: RunEvent[] = [{ t: 'hit', minutes: this.minutes }]
    if (r.dawn) {
      out.push({ t: 'dawn' }, ...this.set('dawn'))
    } else if (r.crossed) {
      this.checkpoint = r.crossed
      out.push({ t: 'phase', phase: r.crossed }, ...this.set('transition'))
    }
    return out
  }

  endTransition(): RunEvent[] {
    if (this.mode !== 'transition') return []
    return this.set('fight')
  }

  hurtPlayer(amount = 1): RunEvent[] {
    if (this.invulnerable) return []
    this.embers = Math.max(0, this.embers - amount)
    this.invuln = PLAYER.iframes
    const out: RunEvent[] = [{ t: 'hurt', embers: this.embers }]
    if (this.embers <= 0) {
      this.deaths++
      out.push({ t: 'dead' }, ...this.set('gameover'))
    }
    return out
  }

  /** Retry from the start of the phase the player died in. */
  respawn(): RunEvent[] {
    if (this.mode !== 'gameover') return []
    this.minutes = phaseStart(this.checkpoint)
    this.embers = PLAYER.embers
    this.invuln = 2
    return [{ t: 'respawn', phase: this.checkpoint }, ...this.set('fight')]
  }

  finish(): RunEvent[] {
    return this.set('results')
  }

  private set(mode: Mode): RunEvent[] {
    this.mode = mode
    this.modeT = 0
    return [{ t: 'mode', mode }]
  }
}
