import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  MeshCollider,
  Material,
  VisibilityComponent,
  Billboard,
  BillboardMode,
  Tween,
  TweenSequence,
  TweenLoop,
  EasingFunction,
  ColliderLayer,
  PBMaterial_PbrMaterial
} from '@dcl/sdk/ecs'
import { Vector3, Quaternion } from '@dcl/sdk/math'

export type Mat = PBMaterial_PbrMaterial

export const DEG = Math.PI / 180
export const PHYSICS = ColliderLayer.CL_PHYSICS

/** Deterministic PRNG (mulberry32) so the island is identical for every player. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const v3 = (x: number, y: number, z: number) => Vector3.create(x, y, z)
export const euler = (x: number, y: number, z: number) => Quaternion.fromEulerDegrees(x, y, z)
export const FLAT = Quaternion.fromEulerDegrees(90, 0, 0)

/** Point on the XZ plane at standard math angle `deg` (x = cos, z = sin) around (cx, cz). */
export function polar(cx: number, cz: number, deg: number, r: number, y = 0): Vector3 {
  return Vector3.create(cx + Math.cos(deg * DEG) * r, y, cz + Math.sin(deg * DEG) * r)
}

/** Yaw (degrees) that turns local +Z toward the direction (dx, dz). */
export const yawTo = (dx: number, dz: number) => Math.atan2(dx, dz) / DEG

export function node(parent: Entity | undefined, pos: Vector3, rot?: Quaternion, scale?: Vector3): Entity {
  const e = engine.addEntity()
  Transform.create(e, {
    position: pos,
    rotation: rot ?? Quaternion.Identity(),
    scale: scale ?? Vector3.One(),
    parent
  })
  return e
}

export function box(parent: Entity | undefined, pos: Vector3, scale: Vector3, mat: Mat, rot?: Quaternion, collide = false): Entity {
  const e = node(parent, pos, rot, scale)
  MeshRenderer.setBox(e)
  Material.setPbrMaterial(e, mat)
  if (collide) MeshCollider.setBox(e, PHYSICS)
  return e
}

/** Cylinder from `y0` to `y1` (local), radii in metres. rTop 0 = cone. */
export function cyl(
  parent: Entity | undefined,
  x: number,
  y0: number,
  y1: number,
  z: number,
  rBottom: number,
  rTop: number,
  mat: Mat,
  collide = false
): Entity {
  const e = node(parent, v3(x, (y0 + y1) / 2, z), undefined, v3(1, y1 - y0, 1))
  MeshRenderer.setCylinder(e, rBottom, rTop)
  Material.setPbrMaterial(e, mat)
  if (collide) MeshCollider.setCylinder(e, rBottom, rTop, PHYSICS)
  return e
}

export function sphere(parent: Entity | undefined, pos: Vector3, scale: Vector3, mat: Mat, rot?: Quaternion): Entity {
  const e = node(parent, pos, rot, scale)
  MeshRenderer.setSphere(e)
  Material.setPbrMaterial(e, mat)
  return e
}

/** A plane lying on the ground (two-sided), `w` along local X, `d` along local Z. */
export function flat(parent: Entity | undefined, pos: Vector3, w: number, d: number, mat: Mat, yawDeg = 0): Entity {
  const e = node(parent, pos, Quaternion.fromEulerDegrees(90, yawDeg, 0), v3(w, d, 1))
  MeshRenderer.setPlane(e)
  Material.setPbrMaterial(e, mat)
  return e
}

/** An upright two-sided plane (local XY), e.g. a glow card in front of a wall. */
export function panel(parent: Entity | undefined, pos: Vector3, w: number, h: number, mat: Mat, rot?: Quaternion): Entity {
  const e = node(parent, pos, rot, v3(w, h, 1))
  MeshRenderer.setPlane(e)
  Material.setPbrMaterial(e, mat)
  return e
}

/** Cylinder laid along local +Z of `parent`, from z = 0 to z = length (rBottom at z = 0). */
export function cone(parent: Entity, length: number, rNear: number, rFar: number, mat: Mat): Entity {
  const e = node(parent, v3(0, 0, length / 2), Quaternion.fromEulerDegrees(90, 0, 0), v3(1, length, 1))
  MeshRenderer.setCylinder(e, rNear, rFar)
  Material.setPbrMaterial(e, mat)
  return e
}

/** A camera-facing glow quad. */
export function halo(parent: Entity | undefined, pos: Vector3, size: number, mat: Mat): Entity {
  const e = node(parent, pos, undefined, v3(size, size, size))
  MeshRenderer.setPlane(e)
  Material.setPbrMaterial(e, mat)
  Billboard.create(e, { billboardMode: BillboardMode.BM_ALL })
  return e
}

export function setVisible(e: Entity, visible: boolean): void {
  const cur = VisibilityComponent.getOrNull(e)
  if (cur && cur.visible === visible) return
  VisibilityComponent.createOrReplace(e, { visible, propagateToChildren: true })
}

/** Endless renderer-side scale breathing between `a` and `b` (no per-frame scene work). */
export function startPulse(e: Entity, a: Vector3, b: Vector3, ms: number): void {
  Tween.setScale(e, a, b, ms, EasingFunction.EF_EASESINE)
  TweenSequence.createOrReplace(e, { sequence: [], loop: TweenLoop.TL_YOYO })
}

export function stopPulse(e: Entity, rest: Vector3): void {
  if (Tween.has(e)) Tween.deleteFrom(e)
  if (TweenSequence.has(e)) TweenSequence.deleteFrom(e)
  Transform.getMutable(e).scale = Vector3.clone(rest)
}

/** One-shot scale pop, e.g. an ignition flourish. */
export function popScale(e: Entity, from: Vector3, to: Vector3, ms: number): void {
  if (TweenSequence.has(e)) TweenSequence.deleteFrom(e)
  Tween.setScale(e, from, to, ms, EasingFunction.EF_EASEOUTBACK)
}

/** Writes yaw (about world Y) then pitch (about local X, + = nose down) into `q` without allocating. */
export function writeYawPitch(q: { x: number; y: number; z: number; w: number }, yaw: number, pitch: number): void {
  const cy = Math.cos(yaw / 2)
  const sy = Math.sin(yaw / 2)
  const cx = Math.cos(pitch / 2)
  const sx = Math.sin(pitch / 2)
  q.x = cy * sx
  q.y = sy * cx
  q.z = -sy * sx
  q.w = cy * cx
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const smooth01 = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
