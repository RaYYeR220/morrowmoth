import { Entity, Material, Transform } from '@dcl/sdk/ecs'
import { MAT } from './materials'
import { flat, node, setVisible, v3, Mat } from './util'

const DASHES = 12

export type IgniteRing = {
  /** 0..1 fills the dashes clockwise from the far side; 0 hides the ring */
  set(progress: number): void
}

/**
 * A segmented progress ring on the ground: each of the 12 dashes lights up in turn while the
 * player holds the interact key, over a soft glow that swells with the progress.
 * Writes only happen when the filled-dash count changes.
 */
export function makeIgniteRing(parent: Entity, x: number, z: number, radius: number, startDeg: number): IgniteRing {
  const root = node(parent, v3(x, 0.05, z))
  const glow = flat(root, v3(0, -0.012, 0), 1, 1, MAT.igniteGlow())
  const on: Mat = MAT.dashOn()
  const off: Mat = MAT.dashOff()
  const dashes: Entity[] = []
  const len = ((2 * Math.PI * radius) / DASHES) * 0.62
  for (let i = 0; i < DASHES; i++) {
    // clockwise when seen from above (decreasing math angle)
    const a = startDeg - (i + 0.5) * (360 / DASHES)
    const rad = (a * Math.PI) / 180
    const d = flat(root, v3(Math.cos(rad) * radius, 0, Math.sin(rad) * radius), len, 0.13, off, 90 - a)
    dashes.push(d)
  }
  setVisible(root, false)

  let shown = -1
  return {
    set(progress: number) {
      const p = progress <= 0 ? 0 : progress >= 1 ? 1 : progress
      const filled = p <= 0 ? -1 : Math.min(DASHES, Math.floor(p * DASHES + 0.001))
      if (filled === shown) return
      if (filled < 0) {
        setVisible(root, false)
        shown = -1
        return
      }
      if (shown < 0) setVisible(root, true)
      const from = shown < 0 ? 0 : shown
      const lo = Math.min(from, filled)
      const hi = Math.max(from, filled)
      for (let i = lo; i < hi; i++) Material.setPbrMaterial(dashes[i], i < filled ? on : off)
      if (shown < 0) for (let i = filled; i < DASHES; i++) Material.setPbrMaterial(dashes[i], off)
      const s = radius * (1.2 + 1.3 * (filled / DASHES))
      Transform.getMutable(glow).scale = v3(s, s, 1)
      shown = filled
    }
  }
}
