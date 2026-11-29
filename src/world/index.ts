import { WorldHandles } from './api'
import { buildAmbience } from './ambience'
import { buildIsland } from './island'
import { buildLanterns } from './lanterns'
import { buildLighthouse } from './lighthouse'
import { buildSea } from './sea'
import { initSky } from './sky'

export { setNight, setPhaseMood, playDawn, resetSky } from './sky'
export type { WorldHandles, LanternHandle, LighthouseHandle } from './api'

let built: WorldHandles | null = null

/** Creates every world entity once (island, sea, lanterns, lighthouse, sky driver). Idempotent. */
export function buildWorld(): WorldHandles {
  if (built) return built
  const board = buildIsland()
  buildSea()
  buildAmbience()
  const lanterns = buildLanterns()
  const lighthouse = buildLighthouse()
  initSky()
  built = { lanterns, lighthouse, board }
  return built
}
