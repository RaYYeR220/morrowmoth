import { Entity } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

// Contract between the world (island, lanterns, lighthouse, sky) and the game loop.

export type LanternHandle = {
  id: number
  /** ground position of the lantern base (scene coords) */
  base: Vector3
  /** where the flame sits (the moth hovers above this) */
  flame: Vector3
  /** lit = warm flame + point light + glow; unlit = cold, dark glass */
  setLit(lit: boolean): void
  /** 0..1 while the player holds E; 0 hides the ring */
  setIgnite(progress: number): void
  /** soft pulse inviting interaction (onboarding) */
  setHighlight(on: boolean): void
  /** permanently dead (P3): cracked glass, no highlight */
  setDead(dead: boolean): void
}

export type LighthouseHandle = {
  door: Vector3
  lamp: Vector3
  setLit(lit: boolean): void
  setIgnite(progress: number): void
  setHighlight(on: boolean): void
  /** beam yaw follows this target while lit (the moth); null = slow sweep */
  aimBeamAt(target: Vector3 | null): void
}

export type WorldHandles = {
  lanterns: LanternHandle[]
  lighthouse: LighthouseHandle
  /** a stone slab near spawn where the leaderboard TextShape is mounted (local +Z faces the island) */
  board: Entity
}
