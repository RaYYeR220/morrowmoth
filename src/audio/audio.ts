import { engine, Entity, Transform, AudioSource } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

// Music layers + a round-robin pool of positional/global one-shots.
// Clips are listed in CLIPS; a missing file simply stays silent.

export const CLIPS: Record<string, { src: string; vol: number; global?: boolean }> = {
  // one-shots
  ignite: { src: 'assets/audio/ignite.mp3', vol: 0.9 },
  flare_throw: { src: 'assets/audio/flare_throw.mp3', vol: 0.55, global: true },
  flare_hit: { src: 'assets/audio/flare_hit.mp3', vol: 1 },
  flare_spark: { src: 'assets/audio/flare_spark.mp3', vol: 0.6 },
  flare_land: { src: 'assets/audio/flare_land.mp3', vol: 0.4 },
  screech: { src: 'assets/audio/screech.mp3', vol: 1, global: true },
  wingbeat: { src: 'assets/audio/wingbeat.mp3', vol: 0.9 },
  dust_warn: { src: 'assets/audio/dust_warn.mp3', vol: 0.7 },
  dust_hit: { src: 'assets/audio/dust_hit.mp3', vol: 0.8 },
  gust_windup: { src: 'assets/audio/gust_windup.mp3', vol: 0.9 },
  gust: { src: 'assets/audio/gust.mp3', vol: 1 },
  swarm: { src: 'assets/audio/swarm.mp3', vol: 0.8 },
  mothling_burn: { src: 'assets/audio/mothling_burn.mp3', vol: 0.7 },
  lock: { src: 'assets/audio/lock.mp3', vol: 0.9, global: true },
  crash: { src: 'assets/audio/crash.mp3', vol: 1 },
  hurt: { src: 'assets/audio/hurt.mp3', vol: 0.9, global: true },
  snuff: { src: 'assets/audio/snuff.mp3', vol: 0.8 },
  lighthouse: { src: 'assets/audio/lighthouse.mp3', vol: 1, global: true },
  sunburst: { src: 'assets/audio/sunburst.mp3', vol: 1, global: true },
  gameover: { src: 'assets/audio/gameover.mp3', vol: 0.9, global: true },
  ui: { src: 'assets/audio/ui.mp3', vol: 0.5, global: true },
  // music beds (looping)
  m_night: { src: 'assets/audio/m_night.mp3', vol: 0.5, global: true },
  m_p1: { src: 'assets/audio/m_p1.mp3', vol: 0.55, global: true },
  m_p2: { src: 'assets/audio/m_p2.mp3', vol: 0.6, global: true },
  m_p3: { src: 'assets/audio/m_p3.mp3', vol: 0.6, global: true },
  m_dawn: { src: 'assets/audio/m_dawn.mp3', vol: 0.7, global: true }
}

const POOL = 10
const pool: Entity[] = []
let next = 0
// wingbeats fire several times a second: keep them out of the shared pool so they never cut other cues
const wingPool: Entity[] = []
let wingNext = 0
let musicA: Entity
let musicB: Entity
let current: Entity | null = null
let currentKey = ''
const fades = new Map<Entity, { to: number; rate: number; stopAtZero: boolean }>()
let muted = false

export function initAudio() {
  for (let i = 0; i < POOL; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(48, 2, 48) })
    pool.push(e)
  }
  for (let i = 0; i < 2; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(48, 2, 48) })
    wingPool.push(e)
  }
  musicA = engine.addEntity()
  Transform.create(musicA, { position: Vector3.create(48, 2, 48) })
  musicB = engine.addEntity()
  Transform.create(musicB, { position: Vector3.create(48, 2, 48) })
  engine.addSystem(fadeSystem)
}

export function sfx(name: string, at?: Vector3, volScale = 1, pitch = 1) {
  const c = CLIPS[name]
  if (!c || muted) return
  let e: Entity
  if (name === 'wingbeat') {
    e = wingPool[wingNext]
    wingNext = (wingNext + 1) % wingPool.length
  } else {
    e = pool[next]
    next = (next + 1) % POOL
  }
  const t = Transform.getMutable(e)
  if (at) t.position = Vector3.create(at.x, at.y + 0.5, at.z)
  AudioSource.createOrReplace(e, { audioClipUrl: c.src, playing: true, loop: false, volume: c.vol * volScale, pitch, global: !!c.global || !at })
}

/** Crossfade to a music bed ('' = silence). */
export function music(key: string, fade = 2) {
  if (key === currentKey) return
  currentKey = key
  const from = current
  if (from) fades.set(from, { to: 0, rate: 1 / Math.max(0.1, fade), stopAtZero: true })
  if (!key) {
    current = null
    return
  }
  const c = CLIPS[key]
  if (!c) return
  const to = from === musicA ? musicB : musicA
  AudioSource.createOrReplace(to, { audioClipUrl: c.src, playing: true, loop: key !== 'm_dawn', volume: 0, global: true })
  fades.set(to, { to: c.vol, rate: c.vol / Math.max(0.1, fade), stopAtZero: false })
  current = to
}

function fadeSystem(dt: number) {
  for (const [e, f] of fades) {
    const a = AudioSource.getMutableOrNull(e)
    if (!a) {
      fades.delete(e)
      continue
    }
    const v = a.volume ?? 0
    const step = f.rate * dt
    const nv = v < f.to ? Math.min(f.to, v + step) : Math.max(f.to, v - step)
    a.volume = nv
    if (Math.abs(nv - f.to) < 1e-3) {
      if (f.stopAtZero && f.to === 0) a.playing = false
      fades.delete(e)
    }
  }
}
