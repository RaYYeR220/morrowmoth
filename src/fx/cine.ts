import { engine, Entity, Transform, VirtualCamera, MainCamera, InputModifier } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'

// Cinematic cameras. One active virtual camera at a time; the player is frozen while it runs.

const cams: Entity[] = []
let target: Entity
let active = false

export function initCine() {
  target = engine.addEntity()
  Transform.create(target, { position: Vector3.create(48, 8, 48) })
  for (let i = 0; i < 2; i++) {
    const c = engine.addEntity()
    Transform.create(c, { position: Vector3.create(48, 4, 30) })
    cams.push(c)
  }
}

let flip = 0

/** Cut or glide (`blend` seconds) to a camera at `pos` looking at `look` (an entity, or a point). */
export function shot(pos: Vector3, look: Entity | Vector3, blend = 0) {
  flip = 1 - flip
  const c = cams[flip]
  Transform.getMutable(c).position = Vector3.create(pos.x, pos.y, pos.z)
  let lookAt: Entity
  if (typeof look === 'number') {
    lookAt = look
  } else {
    Transform.getMutable(target).position = Vector3.create(look.x, look.y, look.z)
    lookAt = target
  }
  VirtualCamera.createOrReplace(c, {
    lookAtEntity: lookAt,
    fov: 52,
    defaultTransition: { transitionMode: VirtualCamera.Transition.Time(blend) }
  })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: c })
  if (!active) freeze(true)
  active = true
}

/** Move the look-at helper (for slow pans that track a point). */
export function lookPoint(p: Vector3) {
  Transform.getMutable(target).position = Vector3.create(p.x, p.y, p.z)
}

/** Slide the current camera (for slow dolly moves). */
export function dolly(p: Vector3) {
  Transform.getMutable(cams[flip]).position = Vector3.create(p.x, p.y, p.z)
}

export function endShot() {
  if (!active) return
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: undefined })
  freeze(false)
  active = false
}

export function freeze(on: boolean) {
  InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: on }) })
}

export function cineActive() {
  return active
}
