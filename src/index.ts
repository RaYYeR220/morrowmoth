import './shared/net'
import { isServer } from '@dcl/sdk/network'
import { initClient } from './game/client'

export async function main() {
  if (isServer()) {
    const { initServer } = await import('./server/server')
    initServer()
    return
  }
  initClient()
}
