import { engine, Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'

// Shared between the client and the Multiplayer Server. Imported statically from index.ts
// so the components and messages exist before the engine seals.

/** Fastest dawns, written only by the server. Times in tenths of a second. */
export const Board = engine.defineComponent('morrowmoth::Board', {
  names: Schemas.Array(Schemas.String),
  times: Schemas.Array(Schemas.Int),
  deaths: Schemas.Array(Schemas.Int),
  runs: Schemas.Int
})

export const Heartbeat = engine.defineComponent('morrowmoth::Heartbeat', {
  at: Schemas.Int64
})

export const room = registerMessages({
  // client → server: intent only; the server keeps the clock
  runStart: Schemas.Map({ v: Schemas.Int }),
  runPhase: Schemas.Map({ phase: Schemas.Int }),
  runDied: Schemas.Map({ v: Schemas.Int }),
  runWon: Schemas.Map({ v: Schemas.Int }),
  // server → one client
  runResult: Schemas.Map({ time: Schemas.Int, best: Schemas.Int, rank: Schemas.Int, accepted: Schemas.Boolean })
})

export const BOARD_SIZE = 8
export const MIN_RUN_DS = 750 // 75 s: faster is not a real fight
export const MAX_RUN_DS = 18000 // 30 min
/** minimum real seconds between checkpoints (start → II → III → dawn) */
export const MIN_LEG_MS = [15000, 15000, 10000] as const
