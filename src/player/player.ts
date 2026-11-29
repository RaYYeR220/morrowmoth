import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  AvatarAttach,
  AvatarAnchorPointType,
  LightSource,
  inputSystem,
  InputAction,
  PointerEventType,
  PointerLock,
  PrimaryPointerInfo,
  Physics,
  KnockbackFalloff,
  AvatarLocomotionSettings,
  VisibilityComponent
} from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { isMobile } from '@dcl/sdk/platform'
import { ARENA, PLAYER } from '../core/tuning'
import { glowMat, solidMat } from '../fx/mat'

// The player: reads input, aims flares through the camera ray, carries a small hand lantern.

const _cam = Vector3.create()
const _dir = Vector3.create()

export class PlayerCtl {
  readonly pos = Vector3.create(ARENA.spawn.x, 0, ARENA.spawn.z)
  private lantern: Entity
  private lanternGlow: Entity
  private lanternLight: Entity
  private holdE = false
  private throwQueuedAt = 0
  inputEnabled = false

  constructor() {
    // small hand lantern in the left hand (what the moth hunts in the dark)
    this.lantern = engine.addEntity()
    AvatarAttach.create(this.lantern, { anchorPointId: AvatarAnchorPointType.AAPT_LEFT_HAND })
    const frame = engine.addEntity()
    Transform.create(frame, { parent: this.lantern, position: Vector3.create(0, -0.16, 0.02), scale: Vector3.create(0.11, 0.16, 0.11) })
    MeshRenderer.setBox(frame)
    solidMat(frame, Color4.create(0.12, 0.1, 0.08, 1), undefined, 0, 0.5, 0.6)
    this.lanternGlow = engine.addEntity()
    Transform.create(this.lanternGlow, { parent: this.lantern, position: Vector3.create(0, -0.16, 0.02), scale: Vector3.create(0.085, 0.12, 0.085) })
    MeshRenderer.setSphere(this.lanternGlow)
    glowMat(this.lanternGlow, Color3.create(1, 0.75, 0.35), 5)
    this.lanternLight = engine.addEntity()
    Transform.create(this.lanternLight, { parent: this.lantern, position: Vector3.create(0, -0.1, 0.1) })
    LightSource.create(this.lanternLight, {
      type: LightSource.Type.Point({}),
      color: Color3.create(1, 0.7, 0.36),
      intensity: 1400,
      range: 5.5,
      shadow: false
    })

    PrimaryPointerInfo.getOrCreateMutable(engine.RootEntity)
    // nimble enough to dance under a moth
    AvatarLocomotionSettings.createOrReplace(engine.PlayerEntity, {
      runSpeed: 9.2,
      jogSpeed: 6.4,
      jumpHeight: 1.45,
      runJumpHeight: 1.65,
      doubleJumpHeight: 1.35,
      hardLandingCooldown: 0
    })
  }

  setHandLantern(on: boolean) {
    VisibilityComponent.createOrReplace(this.lanternGlow, { visible: on })
    LightSource.getMutable(this.lanternLight).active = on
  }

  /** Poll input once per frame (call before game logic). */
  poll() {
    const p = Transform.getOrNull(engine.PlayerEntity)
    if (p) {
      this.pos.x = p.position.x
      this.pos.y = p.position.y
      this.pos.z = p.position.z
    }
    this.holdE = this.inputEnabled && inputSystem.isPressed(InputAction.IA_PRIMARY)
    if (!this.inputEnabled) return
    // desktop: a click on a free cursor only grabs the mouse; on mobile every tap throws
    const locked = isMobile() || (PointerLock.getOrNull(engine.CameraEntity)?.isPointerLocked ?? false)
    if (inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)) this.throwQueuedAt = Date.now()
    if (locked && inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)) this.throwQueuedAt = Date.now()
  }

  /** Grab the mouse so the first click already throws (desktop only). */
  lockPointer() {
    if (isMobile()) return
    PointerLock.createOrReplace(engine.CameraEntity, { isPointerLocked: true })
  }

  get holdingE() {
    return this.holdE
  }

  /** Consume a pending throw request (buffered for a quarter second, so clicks during cooldown still land). */
  takeThrow(): boolean {
    const t = this.throwQueuedAt > 0 && Date.now() - this.throwQueuedAt < 250
    this.throwQueuedAt = 0
    return t
  }

  /** Where the flare leaves the hand. */
  hand(out: Vector3.MutableVector3) {
    out.x = this.pos.x
    out.y = this.pos.y + 1.55
    out.z = this.pos.z
    return out
  }

  /**
   * Aim point along the camera ray, snapped to the nearest candidate within the assist cone.
   * `candidates` are exposed weak points.
   */
  aim(candidates: readonly Vector3[], out: Vector3.MutableVector3): Vector3 {
    const cam = Transform.getOrNull(engine.CameraEntity)
    const info = PrimaryPointerInfo.getOrNull(engine.RootEntity)
    if (cam) {
      _cam.x = cam.position.x
      _cam.y = cam.position.y
      _cam.z = cam.position.z
    } else {
      this.hand(_cam)
    }
    const rd = info?.worldRayDirection
    if (rd && (rd.x !== 0 || rd.y !== 0 || rd.z !== 0)) {
      _dir.x = rd.x
      _dir.y = rd.y
      _dir.z = rd.z
    } else if (cam) {
      const f = Vector3.rotate(Vector3.Forward(), cam.rotation)
      _dir.x = f.x
      _dir.y = f.y
      _dir.z = f.z
    } else {
      _dir.x = 0
      _dir.y = 0.3
      _dir.z = 1
    }
    const n = Vector3.normalize(_dir)
    let best: Vector3 | null = null
    let bestAng: number = PLAYER.aimAssistDeg
    for (const c of candidates) {
      const to = Vector3.subtract(c, _cam)
      const dist = Vector3.length(to)
      if (dist < 0.5) continue
      const cos = Vector3.dot(n, Vector3.scale(to, 1 / dist))
      const ang = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
      // perpendicular miss distance also counts (big targets up close)
      const miss = Math.sin((ang * Math.PI) / 180) * dist
      if ((ang < bestAng || miss < PLAYER.aimAssistRadius) && ang < 25) {
        bestAng = Math.min(bestAng, ang)
        best = c
      }
    }
    if (best) {
      out.x = best.x
      out.y = best.y
      out.z = best.z
    } else {
      // free throw: 38 m down the ray
      out.x = _cam.x + n.x * 38
      out.y = _cam.y + n.y * 38
      out.z = _cam.z + n.z * 38
    }
    return out
  }

  knockFrom(src: Vector3, strength: number = PLAYER.knockback) {
    Physics.applyKnockbackToPlayer(Vector3.create(src.x, Math.min(src.y, this.pos.y + 0.2), src.z), strength, 30, KnockbackFalloff.CONSTANT)
  }

  push(dir: Vector3, strength: number) {
    Physics.applyImpulseToPlayer(Vector3.normalize(Vector3.create(dir.x, 0.35, dir.z)), strength)
  }

  respawnAt(p: { x: number; y: number; z: number }, look: { x: number; y: number; z: number }) {
    void movePlayerTo({ newRelativePosition: Vector3.create(p.x, p.y, p.z), cameraTarget: Vector3.create(look.x, look.y, look.z) })
  }
}
