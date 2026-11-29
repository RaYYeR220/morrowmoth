import { engine, inputSystem, InputAction, PointerEventType, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { triggerEmote } from '~system/RestrictedActions'
import { dawnProgress, formatClock, formatRun, Phase } from '../core/clock'
import { MothBrain, LightInfo, BrainEvent } from '../core/brain'
import { Run, RunEvent } from '../core/run'
import { ARENA, ATTACKS, MOTH, PLAYER } from '../core/tuning'
import { rng } from '../core/vec'
import { MothRig } from '../boss/moth'
import { Attacks } from '../boss/attacks'
import { Flares, segPointDist } from '../player/flares'
import { PlayerCtl } from '../player/player'
import { initBursts, burst } from '../fx/bursts'
import { initCine, shot, endShot, lookPoint, dolly, freeze } from '../fx/cine'
import { FreedSun } from '../fx/sun'
import { initAudio, sfx, music } from '../audio/audio'
import { ui, setupHud } from '../ui/hud'
import { buildWorld, setNight, setPhaseMood, playDawn, resetSky } from '../world'
import { WorldHandles } from '../world/api'
import { initBoard, boardRows, serverAlive } from './board'
import { room } from '../shared/net'
import { getRealm } from '~system/Runtime'
import { executeTask } from '@dcl/sdk/ecs'

// The game loop: wires the run, the moth's brain, its rig, the attacks, the player and the world.

const C = ARENA.center
const CENTER = Vector3.create(C.x, C.y, C.z)
const SPAWN = ARENA.spawn

let world: WorldHandles
let brain: MothBrain
let rig: MothRig
let attacks: Attacks
let flares: Flares
let player: PlayerCtl
let sun: FreedSun
const run = new Run()
const rand = rng(Date.now() & 0xffff)

const lit = [false, false, false, false]
const dead = [false, false, false, false]
let beamOn = false
let holdT = 0
let holdTarget = -1 // lantern index, or 9 = lighthouse
let firstLanternLit = false
let firstEntrance = false
let firstHit = false
let introT = 0
let dawnT = 0
let waitT = 0
type Outgoing = { k: 'runStart' } | { k: 'runPhase'; phase: number } | { k: 'runDied' } | { k: 'runWon' }
const outbox: Outgoing[] = []
let replay = false
let resultLine = ''
let flapSfxT = 0

const lights: LightInfo[] = []
const eyeL = Vector3.create()
const eyeR = Vector3.create()
const core = Vector3.create()
const hand = Vector3.create()
const aimAt = Vector3.create()
const candidates: Vector3[] = [eyeL, eyeR, core]
const decoyBuf: Vector3[] = []

export function initClient() {
  initAudio()
  initBursts(4)
  initCine()
  world = buildWorld()
  rig = new MothRig()
  brain = new MothBrain()
  flares = new Flares()
  player = new PlayerCtl()
  sun = new FreedSun()
  attacks = new Attacks({
    player: () => player.pos,
    hurt: hurt,
    push: (dir, s) => player.push(dir, s),
    decoys: () => flares.burning(decoyBuf),
    burnDecoy: (at) => flares.consumeNear(at, ATTACKS.mothlings.burnRadius + 0.6),
    snuff: snuffCone,
    sfx: (n, at) => sfx(n, at)
  })
  world.lanterns.forEach((l, i) => lights.push({ id: i, kind: 'lantern', pos: { x: l.flame.x, y: l.flame.y, z: l.flame.z }, lit: false }))
  initBoard(world.board)
  setupHud()
  setNight(0)
  setPhaseMood(1)
  rig.setSunGlow(0)
  rig.setVisible(false)

  room.onMessage('runResult', (d, ctx) => {
    if (ctx && ctx.from !== AUTH_SERVER_PEER_ID) return
    if (!d.accepted) {
      resultLine = ''
      return
    }
    // show the server's own clock so the time and the best always agree
    ui.winTime = formatRun(d.time / 10)
    resultLine = d.rank > 0 ? `#${d.rank} on the island   ·   best ${formatRun(d.best / 10)}` : `best ${formatRun(d.best / 10)}`
  })

  engine.addSystem(loop)
  executeTask(async () => {
    const r = await getRealm({})
    qa = !!r.realmInfo?.isPreview
  })
}

// ---------------------------------------------------------------- preview-only QA keys
// 1: walk to the next unlit lantern · 2: +60 min · 3: lighthouse door · 4: refill embers

let qa = false
function qaStep() {
  const k = (a: InputAction) => inputSystem.isTriggered(a, PointerEventType.PET_DOWN)
  if (k(InputAction.IA_ACTION_3)) {
    const i = lit.findIndex((x, j) => !x && !dead[j])
    if (i >= 0) {
      const b = world.lanterns[i].base
      player.respawnAt({ x: b.x + (C.x - b.x) * 0.15, y: 0.2, z: b.z + (C.z - b.z) * 0.15 }, { x: b.x, y: 2, z: b.z })
    }
  }
  if (k(InputAction.IA_ACTION_4)) for (let i = 0; i < 6; i++) if (run.mode === 'fight') handle(run.hitBoss())
  if (k(InputAction.IA_ACTION_5)) player.respawnAt({ x: world.lighthouse.door.x, y: 0.2, z: world.lighthouse.door.z - 2.5 }, world.lighthouse.door)
  if (k(InputAction.IA_ACTION_6)) {
    run.embers = PLAYER.embers
    ui.embers = run.embers
  }
  ui.qa = `${run.mode} · ${brain.state} · ${brain.exposed ? 'EXPOSED' : ''} · t=${run.time.toFixed(0)}s · deaths ${run.deaths} · E=${player.holdingE ? 1 : 0} hold=${holdT.toFixed(2)} tgt=${holdTarget}`
}

// ---------------------------------------------------------------- main loop

function loop(dt: number) {
  dt = Math.min(dt, 0.1)
  player.poll()
  run.tick(dt)
  sun.update(dt)
  netSync()
  fadeUi(dt)

  switch (run.mode) {
    case 'waiting':
      waitT += dt
      if (waitT > 2.5 && Transform.getOrNull(engine.PlayerEntity)) startIntro()
      break
    case 'intro':
      introStep(dt)
      break
    case 'fight':
    case 'transition':
      fightStep(dt)
      break
    case 'gameover':
      gameOverStep(dt)
      break
    case 'dawn':
      dawnStep(dt)
      break
    case 'results':
      ui.win = Math.min(1, ui.win + dt * 1.5)
      ui.winLine = resultLine ? `${ui.winTime}   ·   ${resultLine}` : ui.winTime
      const rows = boardRows()
      ui.winBoardTitle = rows.length ? 'FASTEST DAWNS' : serverAlive() ? '' : 'the board is waking up…'
      if (ui.winBoard.length !== Math.min(5, rows.length) || ui.winBoard[0] !== rows[0]) ui.winBoard = rows.slice(0, 5)
      if (inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) restart()
      break
  }
}

// ---------------------------------------------------------------- intro

function startIntro() {
  resultLine = ''
  world.lighthouse.setHighlight(false)
  handle(run.start())
  introT = 0
  rig.setVisible(true)
  brain.state = 'idle'
  brain.pos.x = C.x
  brain.pos.y = 34
  brain.pos.z = C.z + 46
  brain.yaw = 180
  player.inputEnabled = false
  player.setHandLantern(true)
  music('m_night', 1.5)
  if (replay) {
    // short version on replay: one glide, no title
    shot(Vector3.create(C.x - 9, 3.2, C.z - 20), rig.root, 0)
    introT = 6.2
  } else {
    shot(Vector3.create(C.x + 2, 2.4, SPAWN.z - 7), Vector3.create(C.x, 12, ARENA.lighthouse.z), 0)
    ui.titleSub = 'It swallowed the sun. It goes to the light.'
  }
}

function introStep(dt: number) {
  introT += dt
  const t = introT
  // the moth sails in over the lighthouse and settles above the island
  const k = Math.min(1, t / 6.5)
  const e = k * k * (3 - 2 * k)
  brain.pos.x = C.x + Math.sin(t * 0.6) * 4 * (1 - e)
  brain.pos.y = 34 - 20 * e
  brain.pos.z = C.z + 46 - 40 * e
  brain.yaw = 180
  brain.flap = 0.55
  rig.update(dt, brain)
  if (!replay) {
    ui.title = t < 1 ? t : t > 5.6 ? Math.max(0, 1 - (t - 5.6) * 1.5) : 1
    if (t > 1.6 && t - dt <= 1.6) shot(Vector3.create(C.x - 10, 3.5, SPAWN.z - 2), rig.root, 3.2)
    if (t > 4.4 && t - dt <= 4.4) sfx('screech')
  }
  const skip = inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN) && t > 0.5
  if (t > 7.2 || skip) {
    ui.title = 0
    endShot()
    brain.reset(1)
    player.inputEnabled = true
    handle(run.beginFight())
    ui.controls = 1
    player.lockPointer()
    ui.show = true
    music('m_p1', 2)
    outbox.length = 0
    outbox.push({ k: 'runStart' })
  }
}

// ---------------------------------------------------------------- fight

function fightStep(dt: number) {
  const phase = run.phase
  // world snapshot for the brain
  for (let i = 0; i < lights.length; i++) lights[i].lit = lit[i] && !dead[i]
  const events = brain.step(dt, {
    phase,
    lights,
    player: player.pos,
    swarmActive: attacks.swarmActive,
    beamOn,
    calm: phase === 1 && !firstLanternLit && run.time < 30,
    rand
  })
  for (const ev of events) onBrain(ev)
  if (qa) qaStep()
  rig.update(dt, brain)
  attacks.huntMark(brain.huntMark, brain.state === 'huntLock' || brain.state === 'huntDive')
  attacks.update(dt)
  if (beamOn) world.lighthouse.aimBeamAt(brain.state === 'pinned' || brain.state === 'toBeam' ? (brain.pos as Vector3) : null)

  // wingbeats
  flapSfxT -= dt
  if (flapSfxT <= 0 && brain.flap > 0.55) {
    flapSfxT = 1 / (0.9 + brain.flap * 3.2)
    sfx('wingbeat', brain.pos, 0.5 + brain.flap * 0.5)
  }

  // flares
  rig.eyespots(eyeL, eyeR)
  rig.core(core)
  if (run.mode === 'fight' && flares.ready() && player.takeThrow()) {
    player.hand(hand)
    player.aim(brain.exposed ? candidates : [], aimAt)
    if (flares.throw(hand, aimAt)) sfx('flare_throw', undefined, 1, 0.9 + rand() * 0.2)
  }
  flares.update(dt, flareHitTest, onFlareHit, (at, inSea) => sfx(inSea ? 'snuff' : 'flare_land', at))

  interactions(dt)
  prompts(dt)

  // out of bounds (fell into the sea)
  if (player.pos.y < -2.5 || Math.hypot(player.pos.x - C.x, player.pos.z - C.z) > ARENA.radius + 9) {
    player.respawnAt(SPAWN, CENTER)
    hurt(CENTER, 0)
  }

  if (run.mode === 'transition' && brain.state !== 'transition') handle(run.endTransition())
  ui.controls = Math.max(0, ui.controls - (run.time > 22 ? dt * 0.8 : 0))
}

function flareHitTest(a: Vector3, b: Vector3): 'weak' | 'body' | null {
  if (brain.state === 'dying' || brain.state === 'idle') return null
  if (brain.exposed) {
    if (segPointDist(a, b, eyeL) < MOTH.eyeHitRadius || segPointDist(a, b, eyeR) < MOTH.eyeHitRadius || segPointDist(a, b, core) < 1.8)
      return 'weak'
  }
  const root = Transform.get(rig.root).position
  if (segPointDist(a, b, root) < MOTH.bodyHitRadius || segPointDist(a, b, eyeL) < 1.4 || segPointDist(a, b, eyeR) < 1.4) return brain.exposed ? 'weak' : 'body'
  return null
}

function onFlareHit(kind: 'weak' | 'body', at: Vector3) {
  if (kind === 'body') {
    burst('spark', at, 14)
    sfx('flare_spark', at)
    return
  }
  burst('spark', at, 36)
  rig.flashHit()
  sfx('flare_hit', at, 1, 0.92 + rand() * 0.16)
  ui.hitPop = 0.9
  firstHit = true
  handle(run.hitBoss())
}

function onBrain(ev: BrainEvent) {
  switch (ev.t) {
    case 'attack': {
      if (ev.kind === 'dust') attacks.dust(player.pos, ATTACKS.dustFall.rings[run.phase - 1], rand)
      else if (ev.kind === 'gust') attacks.gust(brain.pos, player.pos)
      else attacks.mothlings(brain.pos)
      break
    }
    case 'entranced':
      if (!firstEntrance) firstEntrance = true
      sfx('screech', undefined, 0.45, 1.25)
      break
    case 'smother': {
      const i = ev.lightId
      if (i >= 0 && i < 4 && lit[i]) {
        lit[i] = false
        world.lanterns[i].setLit(false)
        burst('dust', world.lanterns[i].base, 30)
        sfx('snuff', world.lanterns[i].flame)
      }
      break
    }
    case 'crash':
      attacks.slam(ev.at)
      break
    case 'huntDive':
      sfx('screech', undefined, 0.7, 0.85)
      break
    case 'pinned':
      sfx('screech', undefined, 0.8, 1.1)
      break
    case 'beamBreak':
      beamOn = false
      world.lighthouse.setLit(false)
      world.lighthouse.aimBeamAt(null)
      sfx('snuff', world.lighthouse.lamp)
      banner('It tore free. Light it again.', 2.5)
      break
  }
}

function snuffCone(origin: Vector3, dir: Vector3, coneDeg: number, range: number) {
  if (run.phase !== 2) return
  const cosHalf = Math.cos(((coneDeg / 2) * Math.PI) / 180)
  world.lanterns.forEach((l, i) => {
    if (!lit[i]) return
    const dx = l.base.x - origin.x, dz = l.base.z - origin.z
    const d = Math.hypot(dx, dz)
    if (d > range || d < 0.01) return
    if ((dx * dir.x + dz * dir.z) / d > cosHalf) {
      lit[i] = false
      l.setLit(false)
      sfx('snuff', l.flame)
    }
  })
}

// ---------------------------------------------------------------- lanterns + lighthouse

function interactions(dt: number) {
  const phase = run.phase
  let target = -1
  let best: number = PLAYER.interactRange
  if (phase < 3) {
    world.lanterns.forEach((l, i) => {
      if (lit[i] || dead[i]) return
      const d = Math.hypot(player.pos.x - l.base.x, player.pos.z - l.base.z)
      if (d < best) {
        best = d
        target = i
      }
    })
  } else if (!beamOn) {
    const d = Math.hypot(player.pos.x - world.lighthouse.door.x, player.pos.z - world.lighthouse.door.z)
    if (d < PLAYER.interactRange + 1.2) target = 9
  }

  // onboarding: the nearest lantern breathes until the first one is lit
  world.lanterns.forEach((l, i) => l.setHighlight(!firstLanternLit && !lit[i] && !dead[i] && i === 0))
  world.lighthouse.setHighlight(phase === 3 && !beamOn)

  if (target !== holdTarget) {
    if (holdTarget >= 0 && holdTarget < 4) world.lanterns[holdTarget].setIgnite(0)
    if (holdTarget === 9) world.lighthouse.setIgnite(0)
    holdTarget = target
    holdT = 0
  }
  if (target < 0 || run.mode !== 'fight') {
    ui.hold = 0
    return
  }
  const need = target === 9 ? PLAYER.lighthouseHold : PLAYER.igniteHold[phase - 1]
  if (player.holdingE) holdT += dt
  else holdT = Math.max(0, holdT - dt * 2)
  const p = Math.min(1, holdT / need)
  ui.hold = p
  if (target === 9) world.lighthouse.setIgnite(p)
  else world.lanterns[target].setIgnite(p)
  if (p >= 1) {
    holdT = 0
    ui.hold = 0
    if (target === 9) {
      beamOn = true
      world.lighthouse.setIgnite(0)
      world.lighthouse.setLit(true)
      sfx('lighthouse')
      burst('ember', world.lighthouse.door, 50)
      banner('The lighthouse burns.', 2)
    } else {
      lit[target] = true
      firstLanternLit = true
      const l = world.lanterns[target]
      l.setIgnite(0)
      l.setLit(true)
      sfx('ignite', l.flame)
      burst('ember', l.flame, 40)
    }
  }
}

function prompts(dt: number) {
  ui.hint = ''
  ui.prompt = ''
  ui.promptKey = ''
  if (run.mode !== 'fight') return
  const phase = run.phase
  if (holdTarget === 9) {
    ui.prompt = 'Hold to light the lighthouse'
    ui.promptKey = 'E'
  } else if (holdTarget >= 0) {
    ui.prompt = 'Hold to light the lantern'
    ui.promptKey = 'E'
    if (!firstLanternLit) ui.hint = 'It goes to the light.'
  } else if (brain.exposed) {
    ui.prompt = brain.state === 'pinned' ? 'Burn it — it cannot move' : 'Entranced — throw flares at its glowing eyes'
    ui.promptKey = 'Click / F'
    if (!firstHit) ui.hint = 'Click the screen to aim with the mouse.'
  } else if (!firstLanternLit && phase === 1) {
    ui.hint = 'It goes to the light.'
    ui.prompt = 'Walk to the glowing lantern'
  } else if (phase === 3 && !beamOn) {
    ui.hint = brain.state === 'huntLock' ? 'Move!' : 'It hunts your light. Dodge the dive, then strike.'
    ui.prompt = 'Reach the lighthouse'
  } else if (phase < 3 && !lit.some((x) => x) && brain.state === 'circle') {
    ui.prompt = 'Light a lantern to lure it down'
  }
}

// ---------------------------------------------------------------- damage

function hurt(src: Vector3, knock: number = PLAYER.knockback): boolean {
  if (run.invulnerable) return false
  const evs = run.hurtPlayer()
  if (!evs.length) return false
  ui.hurt = 1
  sfx('hurt')
  if (knock > 0) player.knockFrom(src, knock)
  // a hit while channelling the lighthouse breaks it
  if (holdTarget === 9) holdT = 0
  handle(evs)
  return true
}

// ---------------------------------------------------------------- run events

function handle(evs: RunEvent[]) {
  for (const ev of evs) {
    switch (ev.t) {
      case 'hit':
        ui.clock = formatClock(ev.minutes)
        ui.dawn = dawnProgress(ev.minutes)
        setNight(ev.minutes)
        rig.setSunGlow(dawnProgress(ev.minutes))
        break
      case 'phase':
        enterPhase(ev.phase)
        break
      case 'hurt':
        ui.embers = ev.embers
        break
      case 'dead':
        onDeath()
        break
      case 'respawn':
        onRespawn(ev.phase)
        break
      case 'dawn':
        onDawn()
        break
      case 'mode':
        break
    }
  }
}

function enterPhase(p: Phase) {
  ui.phase = p
  outbox.push({ k: 'runPhase', phase: p })
  brain.transition()
  attacks.clear()
  setPhaseMood(p)
  sfx('screech')
  if (p === 2) {
    banner('II  ·  The dust storm', 2.6)
    music('m_p2', 2)
  } else {
    banner('III  ·  Eclipse', 2.6)
    music('m_p3', 2)
    for (let i = 0; i < 4; i++) {
      lit[i] = false
      dead[i] = true
      world.lanterns[i].setLit(false)
      world.lanterns[i].setDead(true)
    }
  }
}

function onDeath() {
  outbox.push({ k: 'runDied' })
  ui.over = 0
  ui.show = false
  player.inputEnabled = false
  freeze(true)
  attacks.clear()
  flares.clear()
  music('', 1)
  sfx('gameover')
  ui.overLine = `Back at ${formatClock(run.phase === 1 ? 0 : run.phase === 2 ? 120 : 240)}…`
}

function gameOverStep(dt: number) {
  ui.over = Math.min(1, ui.over + dt * 1.6)
  brain.step(dt, { phase: run.phase, lights, player: player.pos, swarmActive: false, beamOn: false, rand })
  rig.update(dt, brain)
  if (run.modeTime > 3.4) handle(run.respawn())
}

function onRespawn(p: Phase) {
  ui.over = 0
  ui.show = true
  ui.embers = run.embers
  ui.clock = formatClock(run.minutes)
  ui.dawn = dawnProgress(run.minutes)
  setNight(run.minutes)
  setPhaseMood(p)
  rig.setSunGlow(dawnProgress(run.minutes))
  beamOn = false
  world.lighthouse.setLit(false)
  world.lighthouse.aimBeamAt(null)
  for (let i = 0; i < 4; i++) {
    lit[i] = false
    dead[i] = p === 3
    world.lanterns[i].setLit(false)
    world.lanterns[i].setDead(p === 3)
  }
  brain.reset(p)
  player.respawnAt(SPAWN, CENTER)
  freeze(false)
  player.inputEnabled = true
  music(p === 1 ? 'm_p1' : p === 2 ? 'm_p2' : 'm_p3', 1.5)
}

// ---------------------------------------------------------------- dawn

function onDawn() {
  dawnT = 0
  world.lighthouse.setHighlight(false)
  ui.show = false
  player.inputEnabled = false
  attacks.clear()
  flares.clear()
  brain.die()
  beamOn = false
  outbox.push({ k: 'runWon' })
  music('', 0.6)
  sfx('sunburst')
  ui.winTime = `${formatRun(run.time)}`
  shot(Vector3.create(C.x - 6, 2.6, C.z + 2), rig.root, 0.8)
}

function dawnStep(dt: number) {
  dawnT += dt
  const t = dawnT
  // the moth convulses where it was pinned, then bursts
  brain.flap = 1
  brain.pos.y += Math.sin(t * 30) * 0.02
  if (t < 1.6) rig.update(dt, brain)
  if (t > 1.6 && t - dt <= 1.6) {
    rig.core(core)
    sun.release(core)
    burst('sun', core, 110)
    burst('ember', core, 90)
    rig.setVisible(false)
    world.lighthouse.setLit(false)
    ui.white = 0.9
    playDawn(7)
    music('m_dawn', 0.5)
    shot(Vector3.create(C.x - 4, 1.8, C.z - 14), sun.e, 1.2)
  }
  if (t > 2.4 && t < 9) {
    const p = sun.position
    lookPoint(p)
    dolly(Vector3.create(C.x - 4 + (t - 2.4) * 0.4, 1.8 + (t - 2.4) * 0.12, C.z - 14 - (t - 2.4) * 0.5))
  }
  if (t > 8.5 && t - dt <= 8.5) {
    endShot()
    void triggerEmote({ predefinedEmote: 'raiseHand' })
  }
  if (t > 9) handle(run.finish())
}

function restart() {
  replay = true
  ui.win = 0
  resultLine = ''
  sun.hide()
  resetSky()
  setPhaseMood(1)
  for (let i = 0; i < 4; i++) {
    lit[i] = false
    dead[i] = false
    world.lanterns[i].setLit(false)
    world.lanterns[i].setDead(false)
  }
  ui.clock = '00:00'
  ui.dawn = 0
  ui.phase = 1
  ui.embers = PLAYER.embers
  rig.setSunGlow(0)
  player.respawnAt(SPAWN, CENTER)
  startIntro()
}

// ---------------------------------------------------------------- misc

let bannerT = 0
let bannerLen = 0
function banner(text: string, seconds: number) {
  ui.banner = text
  bannerT = 0
  bannerLen = seconds
}

function fadeUi(dt: number) {
  ui.hitPop = Math.max(0, ui.hitPop - dt)
  ui.hurt = Math.max(0, ui.hurt - dt * 2.2)
  ui.white = Math.max(0, ui.white - dt * 0.6)
  if (bannerLen > 0) {
    bannerT += dt
    ui.bannerA = bannerT < 0.4 ? bannerT / 0.4 : bannerT > bannerLen - 0.6 ? Math.max(0, (bannerLen - bannerT) / 0.6) : 1
    if (bannerT >= bannerLen) bannerLen = 0
  } else ui.bannerA = 0
}

function netSync() {
  if (!outbox.length || !isStateSyncronized() || !serverAlive()) return
  for (const m of outbox) {
    if (m.k === 'runPhase') room.send('runPhase', { phase: m.phase })
    else room.send(m.k, { v: 1 })
  }
  outbox.length = 0
}
