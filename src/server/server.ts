import { engine, Entity, PlayerIdentityData, AvatarBase, Transform } from '@dcl/sdk/ecs'
import { syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { Storage } from '@dcl/sdk/server'
import { ARENA } from '../core/tuning'
import { Board, BOARD_SIZE, Heartbeat, MAX_RUN_DS, MIN_RUN_DS, room } from '../shared/net'

// The leaderboard keeper. Clients only say "I started" and "I saw dawn";
// the server keeps the clock, checks the player is really on the island, and owns the board.

type Row = { name: string; time: number; deaths: number; who: string }

const starts = new Map<string, number>()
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
      Heartbeat.getMutable(beatEntity).at = Date.now()
    } catch (e) {
      log('heartbeat failed', e)
    }
  })

  room.onMessage('runStart', (_d, ctx) => {
    try {
      if (!ctx) return
      starts.set(ctx.from.toLowerCase(), Date.now())
    } catch (e) {
      log('runStart failed', e)
    }
  })

  room.onMessage('runWon', (d, ctx) => {
    void handleWin(d.deaths, ctx?.from).catch((e) => log('runWon failed', e))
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

async function handleWin(deathsRaw: number, fromRaw?: string) {
  if (!fromRaw) return
  const from = fromRaw.toLowerCase()
  const now = Date.now()
  const started = starts.get(from)
  const reply = (accepted: boolean, time = 0, best = 0, rank = 0) =>
    room.send('runResult', { accepted, time, best, rank }, { to: [fromRaw] })

  if (!started) return reply(false)
  if (now - (lastWin.get(from) ?? 0) < 60_000) return reply(false)
  const ds = Math.round((now - started) / 100)
  if (ds < MIN_RUN_DS || ds > MAX_RUN_DS) {
    log('rejected run', from, ds)
    return reply(false, ds)
  }
  const pe = playerEntity(from)
  const tr = pe !== null ? Transform.getOrNull(pe) : null
  if (tr) {
    const d = Math.hypot(tr.position.x - ARENA.center.x, tr.position.z - ARENA.center.z)
    if (d > ARENA.radius + 12) {
      log('rejected run: not on the island', from, d)
      return reply(false, ds)
    }
  } else {
    log('no transform for winner (accepted)', from)
  }
  starts.delete(from)
  lastWin.set(from, now)
  runs++

  const deaths = Math.max(0, Math.min(99, deathsRaw | 0))
  const rawName = (pe !== null ? AvatarBase.getOrNull(pe)?.name : '') || 'Guest'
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
