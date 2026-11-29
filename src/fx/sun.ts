import { engine, Entity, Transform, MeshRenderer, Billboard, BillboardMode, LightSource, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector3 } from '@dcl/sdk/math'
import { glowMat, solidMat } from './mat'

// The swallowed sun, set free: bursts out of the moth's belly and climbs into the sky.

export class FreedSun {
  readonly e: Entity
  private halo: Entity
  private t = -1
  private from = Vector3.create()
  private to = Vector3.create(68, 42, 90)

  constructor() {
    this.e = engine.addEntity()
    Transform.create(this.e, { position: Vector3.create(0, -80, 0), scale: Vector3.create(1, 1, 1) })
    MeshRenderer.setSphere(this.e)
    solidMat(this.e, Color4.create(1, 0.97, 0.86, 1), Color3.create(1, 0.93, 0.72), 9, 1)
    this.halo = engine.addEntity()
    Transform.create(this.halo, { parent: this.e, scale: Vector3.create(7, 7, 7) })
    MeshRenderer.setPlane(this.halo)
    Billboard.create(this.halo, { billboardMode: BillboardMode.BM_ALL })
    glowMat(this.halo, Color3.create(1, 0.8, 0.5), 3.5)
    LightSource.create(this.e, { type: LightSource.Type.Point({}), color: Color3.create(1, 0.85, 0.6), intensity: 60000, range: 60, shadow: false, active: false })
    VisibilityComponent.create(this.e, { visible: false })
    VisibilityComponent.create(this.halo, { visible: false })
  }

  release(at: Vector3) {
    this.t = 0
    this.from = Vector3.create(at.x, at.y, at.z)
    VisibilityComponent.getMutable(this.e).visible = true
    VisibilityComponent.getMutable(this.halo).visible = true
    LightSource.getMutable(this.e).active = true
  }

  hide() {
    this.t = -1
    VisibilityComponent.getMutable(this.e).visible = false
    VisibilityComponent.getMutable(this.halo).visible = false
    LightSource.getMutable(this.e).active = false
    Transform.getMutable(this.e).position = Vector3.create(0, -80, 0)
  }

  get position() {
    return Transform.get(this.e).position
  }

  update(dt: number) {
    if (this.t < 0) return
    this.t += dt
    // swell in place, then climb toward the eastern sky and fade into the real sunrise
    const swell = Math.min(1, this.t / 0.9)
    const climb = Math.max(0, Math.min(1, (this.t - 0.9) / 6.5))
    const e = climb * climb * (3 - 2 * climb)
    const tr = Transform.getMutable(this.e)
    tr.position = Vector3.create(
      this.from.x + (this.to.x - this.from.x) * e,
      this.from.y + (this.to.y - this.from.y) * e,
      this.from.z + (this.to.z - this.from.z) * e
    )
    const s = 1 + swell * 2.6 + climb * 2
    tr.scale = Vector3.create(s, s, s)
    const l = LightSource.getMutable(this.e)
    l.intensity = 60000 * (1 - climb * 0.85)
    if (this.t > 9) this.hide()
  }
}
