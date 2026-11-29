import './shared/net'
import { isServer } from '@dcl/sdk/network'

export async function main() {
  if (isServer()) {
    const { initServer } = await import('./server/server')
    initServer()
    return
  }
  const { initClient } = await import('./game/client')
  initClient()
}
