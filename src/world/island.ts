import { Entity, MeshCollider } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { ARENA } from '../core/tuning'
import { MAT } from './materials'
import { box, cyl, euler, flat, node, PHYSICS, polar, rng, sphere, v3, yawTo, Mat } from './util'

const C = ARENA.center
const WALL_R = 21
const WALL_SEGMENTS = 18
const FENCE_ANGLES = [50, 56, 62, 68, 74]
const FENCE_R = 20.55

type KeepOut = { x: number; z: number; r: number }

/** Builds ground, cliff, invisible rim wall, rocks, sea stacks, props and the leaderboard slab. */
export function buildIsland(): Entity {
  const rand = rng(0x6d07)
  const basalt = MAT.basalt()
  const wet = MAT.basaltWet()
  const column = MAT.column()
  const slab = MAT.slab()
  const wood = MAT.wood()

  // ---- ground: alpha-cut basalt plaza on top of a rock drum ----
  flat(undefined, v3(C.x, C.y + 0.02, C.z), 46, 46, MAT.ground())
  cyl(undefined, C.x, C.y - 3.2, C.y - 0.005, C.z, 23.8, 21.7, MAT.cliff())
  const floor = node(undefined, v3(C.x, C.y - 0.48, C.z))
  MeshCollider.setCylinder(floor, 22, 22)

  // ---- invisible wall: a ring of thin boxes so nobody walks into the sea ----
  const segLen = ((2 * Math.PI * WALL_R) / WALL_SEGMENTS) * 1.12
  for (let i = 0; i < WALL_SEGMENTS; i++) {
    const a = (i * 360) / WALL_SEGMENTS
    const p = polar(C.x, C.z, a, WALL_R + 0.2, C.y + 5)
    const w = node(undefined, p, euler(0, 90 - a, 0), v3(segLen, 12, 0.4))
    MeshCollider.setBox(w, PHYSICS)
  }

  // ---- props whose footprint the rocks must respect ----
  const boatAt = polar(C.x, C.z, 292, 19.3)
  const cairnAt = polar(C.x, C.z, 160, 20.2)
  const keepOut: KeepOut[] = [
    { x: ARENA.lighthouse.x, z: ARENA.lighthouse.z, r: 4.9 },
    { x: ARENA.board.x, z: ARENA.board.z, r: 3.4 },
    { x: boatAt.x, z: boatAt.z, r: 2.4 },
    { x: cairnAt.x, z: cairnAt.z, r: 1.6 }
  ]
  for (const a of FENCE_ANGLES) {
    const p = polar(C.x, C.z, a, FENCE_R)
    keepOut.push({ x: p.x, z: p.z, r: 0.9 })
  }
  const blocked = (p: Vector3, pad: number) => keepOut.some((k) => Math.hypot(p.x - k.x, p.z - k.z) < k.r + pad)

  rimRocks(rand, basalt, wet, blocked)
  columns(rand, column)
  seaStacks(rand, basalt, wet)
  boat(boatAt, wood)
  cairn(cairnAt, slab)
  fence(rand, wood)
  return board(slab, basalt)
}

function rimRocks(rand: () => number, basalt: Mat, wet: Mat, blocked: (p: Vector3, pad: number) => boolean) {
  // inner ring: angular boulders on the lip, colliders on (they sit outside the walkable disc)
  const N = 34
  for (let i = 0; i < N; i++) {
    const a = (i + (rand() - 0.5) * 0.6) * (360 / N)
    const r = 21.6 + rand() * 1.4
    const p = polar(C.x, C.z, a, r)
    if (blocked(p, 0.8)) continue
    const pieces = rand() < 0.55 ? 2 : 1
    for (let k = 0; k < pieces; k++) {
      const q = k === 0 ? p : polar(C.x, C.z, a + (rand() - 0.5) * 7, r + 0.7 + rand() * 0.8)
      const sx = 1.2 + rand() * 1.4
      const sy = 0.7 + rand() * 1.5
      const sz = 1.1 + rand() * 1.5
      const rr = Math.hypot(q.x - C.x, q.z - C.z)
      const y = rr > 22 ? -0.35 + sy * 0.22 : sy * 0.2
      box(
        undefined,
        v3(q.x, C.y + y, q.z),
        v3(sx, sy, sz),
        rand() < 0.3 ? wet : basalt,
        euler((rand() - 0.5) * 36, rand() * 360, (rand() - 0.5) * 36),
        true
      )
    }
  }
  // outer skirt at the waterline: wide low slabs that hide the drum's smooth edge
  const S = 16
  for (let i = 0; i < S; i++) {
    const a = (i + rand() * 0.5) * (360 / S)
    const r = 23.4 + rand() * 1.4
    const p = polar(C.x, C.z, a, r, C.y - 0.85)
    if (blocked(p, 0)) continue
    box(undefined, p, v3(3 + rand() * 2.2, 1.3 + rand() * 0.8, 2.4 + rand() * 1.6), wet, euler((rand() - 0.5) * 16, rand() * 360, (rand() - 0.5) * 16))
  }
}

function columns(rand: () => number, mat: Mat) {
  // basalt column stacks framing the arena (left/right of the lighthouse and the shore behind spawn)
  const clusters: [number, number, number][] = [
    [150, 23.7, 6],
    [212, 23.9, 5],
    [338, 23.5, 6],
    [28, 23.7, 5]
  ]
  for (const [a, r, n] of clusters) {
    const c = polar(C.x, C.z, a, r)
    for (let k = 0; k < n; k++) {
      const w = 0.75 + rand() * 0.45
      const h = 1.4 + rand() * 2.2 + (k < 2 ? 2.4 : 0)
      const ox = (rand() - 0.5) * 3.2
      const oz = (rand() - 0.5) * 2.4
      box(
        undefined,
        v3(c.x + ox, C.y + h / 2 - 0.6, c.z + oz),
        v3(w, h, w * (0.85 + rand() * 0.3)),
        mat,
        euler((rand() - 0.5) * 8, rand() * 90, (rand() - 0.5) * 8)
      )
    }
  }
}

function seaStacks(rand: () => number, basalt: Mat, wet: Mat) {
  // tall silhouettes out in the water: depth cues, and they break up the sea's far edge
  const stacks: [number, number, number][] = [
    [18, 37, 9],
    [64, 41, 6.5],
    [124, 35, 12],
    [203, 39, 7.5],
    [262, 39, 8.5],
    [336, 41, 10.5]
  ]
  for (const [a, r, h] of stacks) {
    const c = polar(C.x, C.z, a, r)
    const w = 3.6 + rand() * 1.4
    box(undefined, v3(c.x, C.y + h * 0.3 - 1, c.z), v3(w, h * 0.6 + 1, w * 0.9), wet, euler(rand() * 4 - 2, rand() * 90, rand() * 4 - 2))
    box(
      undefined,
      v3(c.x + (rand() - 0.5) * 0.8, C.y + h * 0.72 - 0.4, c.z + (rand() - 0.5) * 0.8),
      v3(w * 0.66, h * 0.5, w * 0.6),
      basalt,
      euler(rand() * 6 - 3, rand() * 90, rand() * 6 - 3)
    )
    box(
      undefined,
      v3(c.x + 2.6 + rand(), C.y - 0.3, c.z + (rand() - 0.5) * 3),
      v3(2.2, 1.6, 1.8),
      wet,
      euler(rand() * 20, rand() * 90, rand() * 20)
    )
  }
}

function boat(at: Vector3, wood: Mat) {
  // a stove-in rowboat dragged up on the shore, bow toward the sea
  const out = yawTo(at.x - C.x, at.z - C.z)
  const yaw = out + 55
  const b = node(undefined, v3(at.x, C.y, at.z), euler(-4, yaw, 9))
  box(b, v3(0, 0.1, 0), v3(0.9, 0.07, 2.9), wood)
  box(b, v3(-0.52, 0.33, 0), v3(0.07, 0.46, 3.0), wood, euler(0, 0, 16))
  box(b, v3(0.52, 0.3, -0.45), v3(0.07, 0.42, 2.0), wood, euler(0, 0, -16))
  box(b, v3(0, 0.33, -1.48), v3(1.18, 0.46, 0.07), wood)
  box(b, v3(-0.27, 0.36, 1.78), v3(0.07, 0.5, 0.95), wood, euler(0, 32, 10))
  box(b, v3(0.27, 0.36, 1.78), v3(0.07, 0.5, 0.95), wood, euler(0, -32, -10))
  box(b, v3(0, 0.44, 0.25), v3(1.02, 0.05, 0.26), wood)
  const col = node(b, v3(0, 0.3, 0.1), undefined, v3(1.2, 0.6, 3.6))
  MeshCollider.setBox(col, PHYSICS)
  // loose plank and an oar beside it
  box(b, v3(1.25, 0.03, 0.4), v3(0.2, 0.04, 1.7), wood, euler(0, 64, -3))
  box(b, v3(-1.15, 0.04, -0.5), v3(0.06, 0.05, 2.1), wood, euler(0, -22, 2))
  box(b, v3(-1.53, 0.035, 0.42), v3(0.17, 0.025, 0.5), wood, euler(0, -22, 2))
}

function cairn(at: Vector3, slab: Mat) {
  // a small stacked-stone shrine at the edge, the island's only grave marker
  const c = node(undefined, v3(at.x, C.y, at.z), euler(0, 23, 0))
  box(c, v3(0, 0.15, 0), v3(1.0, 0.3, 0.85), slab, euler(0, 0, 2))
  box(c, v3(0.05, 0.42, 0.02), v3(0.78, 0.26, 0.64), slab, euler(3, 24, 0))
  box(c, v3(-0.03, 0.66, 0), v3(0.56, 0.22, 0.46), slab, euler(-2, -18, 3))
  sphere(c, v3(0.02, 0.86, 0), v3(0.36, 0.26, 0.32), slab)
  const col = node(c, v3(0, 0.5, 0), undefined, v3(1.0, 1.0, 0.85))
  MeshCollider.setBox(col, PHYSICS)
}

function fence(rand: () => number, wood: Mat) {
  // a leaning cliff-edge fence on the lighthouse's east flank, one rail fallen
  const angles = FENCE_ANGLES
  const heights = [1.05, 0.9, 1.1, 0.75, 1.0]
  const tops: Vector3[] = []
  angles.forEach((a, i) => {
    const p = polar(C.x, C.z, a, FENCE_R)
    const h = heights[i]
    box(undefined, v3(p.x, C.y + h / 2 - 0.05, p.z), v3(0.13, h, 0.13), wood, euler((rand() - 0.5) * 12, rand() * 90, (rand() - 0.5) * 12), true)
    tops.push(v3(p.x, C.y + h - 0.22, p.z))
  })
  const rail = (a: Vector3, b: Vector3) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    const pitch = (Math.atan2(-dy, len) * 180) / Math.PI
    box(undefined, v3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), v3(0.05, 0.05, Math.hypot(len, dy)), wood, euler(pitch, yawTo(dx, dz), 0))
  }
  rail(tops[0], tops[1])
  rail(tops[1], tops[2])
  rail(tops[2], v3(tops[3].x * 0.4 + tops[2].x * 0.6, C.y + 0.04, tops[3].z * 0.4 + tops[2].z * 0.6))
  rail(tops[3], tops[4])
}

function board(slab: Mat, basalt: Mat): Entity {
  // leaderboard stone: origin on the ground, local +Z faces the island centre
  const B = ARENA.board
  const root = node(undefined, v3(B.x, B.y, B.z), euler(0, yawTo(C.x - B.x, C.z - B.z), 0))
  box(root, v3(0, 0.15, -0.05), v3(5.0, 0.3, 1.15), basalt, undefined, true)
  box(root, v3(0, 1.85, 0), v3(4.4, 3.1, 0.4), slab, undefined, true)
  box(root, v3(0, 3.52, 0), v3(4.75, 0.24, 0.58), basalt)
  const inlay = MAT.inlay()
  box(root, v3(0, 0.5, 0.205), v3(3.9, 0.03, 0.015), inlay)
  box(root, v3(0, 3.24, 0.205), v3(3.9, 0.03, 0.015), inlay)
  return root
}
