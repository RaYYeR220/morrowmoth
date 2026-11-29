import { engine, Entity, Transform, TextShape, Font, TextAlignMode } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { formatRun } from '../core/clock'
import { Board, Heartbeat } from '../shared/net'

// The "fastest dawns" stone: renders the server's board, and tracks server liveness.

const SERIF = 'assets/fonts/CormorantGaramond-SemiBold.ttf'
const SANS = 'assets/fonts/Manrope-SemiBold.ttf'

let lastBeat = 0
let lastBeatSeenAt = 0
let lastSig = ''
let rowsText: Entity
let rowsCache: string[] = []

export function serverAlive(): boolean {
  if (!isStateSyncronized()) return false
  for (const [, hb] of engine.getEntitiesWith(Heartbeat)) {
    if (hb.at !== lastBeat) {
      lastBeat = hb.at
      lastBeatSeenAt = Date.now()
    }
    break
  }
  return lastBeatSeenAt > 0 && Date.now() - lastBeatSeenAt < 7000
}

export function boardRows(): string[] {
  return rowsCache
}

export function initBoard(anchor: Entity) {
  const title = engine.addEntity()
  Transform.create(title, { parent: anchor, position: Vector3.create(0, 2.78, 0.23), rotation: Quaternion.fromEulerDegrees(0, 180, 0) })
  TextShape.create(title, {
    text: 'FASTEST DAWNS',
    fontSize: 2.4,
    textColor: Color4.create(1, 0.72, 0.32, 1),
    font: Font.F_SERIF,
    fontSrc: SERIF,
    textAlign: TextAlignMode.TAM_MIDDLE_CENTER
  })
  rowsText = engine.addEntity()
  Transform.create(rowsText, { parent: anchor, position: Vector3.create(0, 1.7, 0.23), rotation: Quaternion.fromEulerDegrees(0, 180, 0) })
  TextShape.create(rowsText, {
    text: 'The board is waking up…',
    fontSize: 1.25,
    textColor: Color4.create(0.96, 0.92, 0.84, 1),
    outlineColor: Color3.create(0.04, 0.05, 0.1),
    outlineWidth: 0.08,
    font: Font.F_SANS_SERIF,
    fontSrc: SANS,
    textAlign: TextAlignMode.TAM_MIDDLE_CENTER
  })

  let acc = 0
  engine.addSystem((dt) => {
    acc += dt
    if (acc < 1) return
    acc = 0
    for (const [, b] of engine.getEntitiesWith(Board)) {
      const sig = b.names.join('|') + b.times.join(',') + b.runs
      if (sig === lastSig) break
      lastSig = sig
      rowsCache = b.names.map((n, i) => `${i + 1}.  ${n}   ${formatRun(b.times[i] / 10)}${b.deaths[i] ? `   (${b.deaths[i]}†)` : ''}`)
      TextShape.getMutable(rowsText).text = rowsCache.length ? rowsCache.join('\n') : 'No mornings yet.\nBe the first.'
      break
    }
  })
}
