import { engine, Entity, PlayerIdentityData, AvatarBase, Transform } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { Storage } from '@dcl/sdk/server'
import { ARENA } from '../core/tuning'
import { Board, BOARD_SIZE, Heartbeat, MAX_RUN_DS, MIN_LEG_MS, MIN_RUN_DS, room } from '../shared/net'

// The leaderboard keeper. Clients only report checkpoints (started, reached II, reached III, died, saw dawn);
// the server keeps the clock, enforces plausible gaps between checkpoints, counts deaths itself,
// checks the player is really on the island, and owns the board.

type Row = { name: string; time: number; deaths: number; who: string }

type RunRec = { start: number; legs: number[]; deaths: number }
const runsLive = new Map<string, RunRec>()
const lastWin = new Map<string, number>()
let rows: Row[] = []
let runs = 0
let boardEntity: Entity
let beatEntity: Entity

const log = (...a: unknown[]) => console.log('[SERVER]', ...a)

export function initServer() {
  Board.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)
  Heartbeat.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)

  boardEntity = engine.addEntity()
  Board.create(boardEntity, { names: [], times: [], deaths: [], runs: 0 })
  syncEntity(boardEntity, [Board.componentId], 1)

  beatEntity = engine.addEntity()
  Heartbeat.create(beatEntity, { at: Date.now() })
  syncEntity(beatEntity, [Heartbeat.componentId], 2)

  void loadBoard()

  let acc = 0
  engine.addSystem((dt) => {
    acc += dt
    if (acc < 2) return
    acc = 0
    try {
      const now = Date.now()
      Heartbeat.getMutable(beatEntity).at = now
      // forget abandoned attempts and expired cool-downs
      for (const [k, r] of runsLive) if (now - r.start > MAX_RUN_DS * 100) runsLive.delete(k)
      for (const [k, t] of lastWin) if (now - t > 60_000) lastWin.delete(k)
    } catch (e) {
      log('heartbeat failed', e)
    }
  })

  room.onMessage('runStart', (_d, ctx) => {
    try {
      if (!ctx) return
      runsLive.set(ctx.from.toLowerCase(), { start: Date.now(), legs: [], deaths: 0 })
    } catch (e) {
      log('runStart failed', e)
    }
  })

  room.onMessage('runPhase', (d, ctx) => {
    try {
      if (!ctx) return
      const r = runsLive.get(ctx.from.toLowerCase())
      // checkpoints must arrive in order: phase 2 is leg 0, phase 3 is leg 1
      if (!r || d.phase !== r.legs.length + 2) return
      r.legs.push(Date.now())
    } catch (e) {
      log('runPhase failed', e)
    }
  })

  room.onMessage('runDied', (_d, ctx) => {
    try {
      if (!ctx) return
      const r = runsLive.get(ctx.from.toLowerCase())
      if (r) r.deaths = Math.min(99, r.deaths + 1)
    } catch (e) {
      log('runDied failed', e)
    }
  })

  room.onMessage('runWon', (_d, ctx) => {
    void handleWin(ctx?.from).catch((e) => log('runWon failed', e))
  })
}

async function loadBoard() {
  try {
    const saved = await Storage.get<{ rows: Row[]; runs: number }>('board')
    if (saved && Array.isArray(saved.rows)) {
      rows = saved.rows.filter((r) => typeof r.time === 'number').slice(0, BOARD_SIZE)
      runs = saved.runs | 0
      publish()
    }
  } catch (e) {
    log('board load failed', e)
  }
}

function publish() {
  const b = Board.getMutable(boardEntity)
  b.names = rows.map((r) => r.name)
  b.times = rows.map((r) => r.time)
  b.deaths = rows.map((r) => r.deaths)
  b.runs = runs
}

function playerEntity(address: string): Entity | null {
  for (const [e, id] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (id.address.toLowerCase() === address) return e
  }
  return null
}

/** each leg (start → II → III → dawn) must take at least a plausible real time */
function plausible(r: RunRec, now: number): boolean {
  if (r.legs.length !== 2) return false
  const marks = [r.start, r.legs[0], r.legs[1], now]
  for (let i = 0; i < 3; i++) if (marks[i + 1] - marks[i] < MIN_LEG_MS[i]) return false
  return true
}

async function handleWin(fromRaw?: string) {
  if (!fromRaw) return
  const from = fromRaw.toLowerCase()
  const now = Date.now()
  const rec = runsLive.get(from)
  const reply = (accepted: boolean, time = 0, best = 0, rank = 0) =>
    room.send('runResult', { accepted, time, best, rank }, { to: [fromRaw] })

  if (!rec) return reply(false)
  if (now - (lastWin.get(from) ?? 0) < 60_000) return reply(false)
  const ds = Math.round((now - rec.start) / 100)
  if (ds < MIN_RUN_DS || ds > MAX_RUN_DS || !plausible(rec, now)) {
    log('rejected run', from, ds, rec.legs.length)
    runsLive.delete(from)
    return reply(false, ds)
  }
  // fail closed when the winner isn't in the scene at all
  const pe = playerEntity(from)
  if (pe === null) {
    log('rejected run: winner not in scene', from)
    return reply(false, ds)
  }
  // a player listed without a transform is a known server-side gap (logged, not treated as cheating)
  const tr = Transform.getOrNull(pe)
  if (tr) {
    const d = Math.hypot(tr.position.x - ARENA.center.x, tr.position.z - ARENA.center.z)
    if (d > ARENA.radius + 12) {
      log('rejected run: not on the island', from, d)
      return reply(false, ds)
    }
  } else {
    log('no transform for winner; position not checked', from)
  }
  runsLive.delete(from)
  lastWin.set(from, now)
  runs++

  const deaths = rec.deaths
  const rawName = AvatarBase.getOrNull(pe)?.name || 'Guest'
  const name = rawName.replace(/[^\w .\-#]/g, '').slice(0, 18) || 'Guest'

  // personal best
  let best = ds
  try {
    const prev = await Storage.player.get<number>(from, 'best')
    if (typeof prev === 'number' && prev > 0 && prev < ds) best = prev
    if (best === ds) await Storage.player.set(from, 'best', ds)
  } catch (e) {
    log('player best failed', e)
  }

  // board: one row per wallet, keep the best
  const existing = rows.find((r) => r.who === from)
  if (existing) {
    if (ds < existing.time) {
      existing.time = ds
      existing.deaths = deaths
      existing.name = name
    }
  } else {
    rows.push({ who: from, name, time: ds, deaths })
  }
  rows.sort((a, b) => a.time - b.time || a.deaths - b.deaths)
  rows = rows.slice(0, BOARD_SIZE)
  const rank = rows.findIndex((r) => r.who === from) + 1
  publish()
  try {
    const ok = await Storage.set('board', { rows, runs })
    if (!ok) log('board write not persisted')
  } catch (e) {
    log('board write failed', e)
  }
  reply(true, ds, best, rank)
}
