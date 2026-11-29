import {
  engine,
  Entity,
  Transform,
  MeshRenderer,
  Material,
  MaterialTransparencyMode,
  LightSource,
  ParticleSystem,
  PBParticleSystem_BlendMode,
  PBParticleSystem_SimulationSpace,
  VisibilityComponent,
  Billboard,
  BillboardMode
} from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { COL, TEX, glowMat, solidMat } from '../fx/mat'

// The Morrowmoth: a part-system rig driven by the brain each frame.
// Wings are alpha-tested painted planes on hinges; the swallowed sun glows in the abdomen.

const W = 11 // wing plane size (m); the painted wing fills the inner ~73% of it
const HINGE_X = 0.62
const EYE_LOCAL = Vector3.create(-1.34, 0.04, -1.74) // eyespot, left hinge space (flat wing)
/** flip if the painted wing renders front-to-back */
const WING_FLIP = false

export type RigPose = {
  pos: { x: number; y: number; z: number }
  yaw: number
  flap: number
  fold: number
  exposed: boolean
}

const tex = (src: string) => Material.Texture.Common({ src })

function part(parent: Entity, pos: Vector3, scale: Vector3, rot = Quaternion.Identity()): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: pos, scale, rotation: rot })
  return e
}

export class MothRig {
  readonly root: Entity
  private hingeL: Entity
  private hingeR: Entity
  private wings: Entity[] = []
  private eyes: Entity[] = []
  private sunCore: Entity
  private sunHalo: Entity
  private belly: Entity
  private dust: Entity
  private all: Entity[] = []

  private flapPhase = 0
  private flapAngle = 0
  private foldAngle = 0
  private roll = 0
  private pitch = 0
  private lastYaw = 0
  private rootRot = Quaternion.Identity()
  private exposedK = 0
  private flash = 0
  private flashOn = false
  private sunGlow = 0
  private visible = true

  constructor() {
    this.root = engine.addEntity()
    Transform.create(this.root, { position: Vector3.create(48, 30, 80) })

    const body = part(this.root, Vector3.Zero(), Vector3.One())

    // thorax: dense cream fur
    const thorax = part(body, Vector3.create(0, 0, 0.2), Vector3.create(1.7, 1.45, 2.1))
    MeshRenderer.setSphere(thorax)
    solidMat(thorax, Color4.create(0.86, 0.78, 0.62, 1), Color3.create(0.5, 0.42, 0.3), 0.35, 1)

    // head + eyeshine + antennae
    const head = part(body, Vector3.create(0, 0.05, 1.55), Vector3.create(1.05, 0.95, 0.9))
    MeshRenderer.setSphere(head)
    solidMat(head, Color4.create(0.8, 0.71, 0.55, 1), Color3.create(0.45, 0.36, 0.25), 0.3, 1)
    for (const s of [-1, 1]) {
      const eye = part(body, Vector3.create(0.42 * s, 0.12, 1.86), Vector3.create(0.52, 0.56, 0.5))
      MeshRenderer.setSphere(eye)
      solidMat(eye, Color4.create(0.04, 0.03, 0.03, 1), Color3.create(1, 0.32, 0.12), 1.6, 0.15, 0.2)
      this.all.push(eye)
    }
    const ant = part(body, Vector3.create(0, 0.95, 2.45), Vector3.create(3.2, 1.6, 1), Quaternion.fromEulerDegrees(-35, 0, 0))
    MeshRenderer.setPlane(ant)
    Material.setPbrMaterial(ant, {
      texture: tex(TEX.antenna),
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
      alphaTest: 0.3,
      emissiveTexture: tex(TEX.antenna),
      emissiveColor: Color3.create(0.55, 0.45, 0.3),
      emissiveIntensity: 0.6,
      roughness: 1,
      castShadows: false
    })

    // abdomen: translucent lantern of a belly holding the sun
    this.belly = part(body, Vector3.create(0, -0.1, -2.15), Vector3.create(1.35, 1.2, 3.3))
    MeshRenderer.setSphere(this.belly)
    this.sunCore = part(body, Vector3.create(0, -0.1, -2.1), Vector3.create(0.95, 0.95, 0.95))
    MeshRenderer.setSphere(this.sunCore)
    solidMat(this.sunCore, Color4.create(1, 0.95, 0.8, 1), COL.sun, 4, 1)
    this.sunHalo = part(body, Vector3.create(0, -0.1, -2.1), Vector3.create(5, 5, 5))
    MeshRenderer.setPlane(this.sunHalo)
    Billboard.create(this.sunHalo, { billboardMode: BillboardMode.BM_ALL })
    glowMat(this.sunHalo, Color3.create(1, 0.78, 0.42), 2.2, TEX.glow, 0.7)
    LightSource.create(this.sunCore, {
      type: LightSource.Type.Point({}),
      color: Color3.create(1, 0.72, 0.4),
      intensity: 9000,
      range: 16,
      shadow: false
    })
    this.setSunGlow(0)

    // wings on hinges
    this.hingeL = part(this.root, Vector3.create(-HINGE_X, 0.15, 0), Vector3.One())
    this.hingeR = part(this.root, Vector3.create(HINGE_X, 0.15, 0), Vector3.One())
    const flat = Quaternion.fromEulerDegrees(WING_FLIP ? -90 : 90, 0, 0)
    const wingL = part(this.hingeL, Vector3.create(-W / 2, 0, 0), Vector3.create(W, W, 1), flat)
    const wingR = part(this.hingeR, Vector3.create(W / 2, 0, 0), Vector3.create(-W, W, 1), flat)
    for (const wg of [wingL, wingR]) {
      MeshRenderer.setPlane(wg)
      this.wings.push(wg)
    }
    this.applyWingMaterial(false)

    // eyespot glows (also the visual weak points)
    for (const [hinge, s] of [
      [this.hingeL, 1],
      [this.hingeR, -1]
    ] as const) {
      const eye = part(
        hinge,
        Vector3.create(EYE_LOCAL.x * s, EYE_LOCAL.y, EYE_LOCAL.z * (WING_FLIP ? -1 : 1)),
        Vector3.create(1.6, 1.6, 1),
        Quaternion.fromEulerDegrees(90, 0, 0)
      )
      MeshRenderer.setPlane(eye)
      glowMat(eye, Color3.create(1, 0.8, 0.35), 3, TEX.glow, 0.9)
      this.eyes.push(eye)
    }

    // scale dust shed from the wings, left behind in the air
    this.dust = part(this.root, Vector3.create(0, -0.3, -0.5), Vector3.One())
    ParticleSystem.create(this.dust, {
      rate: 26,
      maxParticles: 150,
      lifetime: 4.5,
      gravity: 0.04,
      initialSize: { start: 0.05, end: 0.14 },
      sizeOverTime: { start: 1, end: 0.2 },
      initialColor: { start: Color4.create(1, 0.93, 0.78, 0.9), end: Color4.create(0.85, 0.8, 1, 0.7) },
      colorOverTime: { start: Color4.create(1, 1, 1, 1), end: Color4.create(1, 1, 1, 0) },
      initialVelocitySpeed: { start: 0.1, end: 0.6 },
      blendMode: PBParticleSystem_BlendMode.PSB_ADD,
      simulationSpace: PBParticleSystem_SimulationSpace.PSS_WORLD,
      shape: ParticleSystem.Shape.Box({ size: Vector3.create(12, 0.6, 5) }),
      texture: { src: TEX.glow }
    })

    this.all.push(this.root, body, thorax, head, ant, this.belly, this.sunCore, this.sunHalo, this.hingeL, this.hingeR, wingL, wingR, ...this.eyes, this.dust)
  }

  private applyWingMaterial(hot: boolean) {
    for (const wg of this.wings) {
      Material.setPbrMaterial(wg, {
        texture: tex(TEX.wing),
        transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
        alphaTest: 0.32,
        // pale wings faintly self-lit so the silhouette reads at night; white-hot on a hit
        emissiveTexture: tex(TEX.wing),
        emissiveColor: hot ? Color3.create(1, 0.95, 0.85) : Color3.create(0.33, 0.31, 0.3),
        emissiveIntensity: hot ? 2.4 : 1,
        roughness: 1,
        metallic: 0,
        specularIntensity: 0,
        castShadows: true
      })
    }
  }

  /** 0 = deep night, 1 = the sun is about to break out */
  setSunGlow(k: number) {
    this.sunGlow = k
    Material.setPbrMaterial(this.belly, {
      albedoColor: Color4.create(1, 0.72 + 0.12 * k, 0.4 + 0.2 * k, 0.42 + 0.2 * k),
      emissiveColor: Color3.create(1, 0.62 + 0.2 * k, 0.28 + 0.25 * k),
      emissiveIntensity: 1.2 + 2.4 * k,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
      roughness: 0.4,
      castShadows: false
    })
    const l = LightSource.getMutable(this.sunCore)
    l.intensity = 7000 + 16000 * k
    l.range = 14 + 8 * k
  }

  flashHit() {
    this.flash = 0.11
    if (!this.flashOn) {
      this.flashOn = true
      this.applyWingMaterial(true)
    }
  }

  setVisible(v: boolean) {
    if (v === this.visible) return
    this.visible = v
    for (const e of this.all) VisibilityComponent.createOrReplace(e, { visible: v })
    LightSource.getMutable(this.sunCore).active = v
    ParticleSystem.getMutable(this.dust).active = v
  }

  /** world-space eyespot centres (approximate, follows flap + fold) */
  eyespots(outL: Vector3.MutableVector3, outR: Vector3.MutableVector3) {
    this.eyeWorld(-1, outL)
    this.eyeWorld(1, outR)
  }

  private eyeWorld(side: -1 | 1, out: Vector3.MutableVector3) {
    // hinge rotation (fold about Y, flap about Z) applied to the eyespot offset
    const hr = this.hingeRot(side)
    const local = Vector3.create(side === -1 ? EYE_LOCAL.x : -EYE_LOCAL.x, EYE_LOCAL.y, EYE_LOCAL.z * (WING_FLIP ? -1 : 1))
    const l2 = Vector3.rotate(local, hr)
    const hp = Vector3.create(HINGE_X * side, 0.15, 0)
    const w = Vector3.rotate(Vector3.add(hp, l2), this.rootRot)
    const p = Transform.get(this.root).position
    out.x = p.x + w.x
    out.y = p.y + w.y
    out.z = p.z + w.z
  }

  /** belly / sun core world position */
  core(out: Vector3.MutableVector3) {
    const w = Vector3.rotate(Vector3.create(0, -0.1, -2.1), this.rootRot)
    const p = Transform.get(this.root).position
    out.x = p.x + w.x
    out.y = p.y + w.y
    out.z = p.z + w.z
  }

  private hingeRot(side: -1 | 1) {
    // left wing (side -1) flaps up with +Z rotation, right with -Z
    return Quaternion.fromEulerDegrees(0, side * this.foldAngle, -side * this.flapAngle)
  }

  update(dt: number, s: RigPose) {
    // flap cycle: frequency + amplitude from the brain's flap intensity
    const freq = 0.9 + s.flap * 3.2
    this.flapPhase += dt * freq * Math.PI * 2
    const amp = (10 + s.flap * 40) * (1 - s.fold * 0.85)
    this.flapAngle = 6 + amp * Math.sin(this.flapPhase)
    this.foldAngle += (s.fold * 58 - this.foldAngle) * (1 - Math.exp(-10 * dt))

    // bank into turns, pitch into dives
    const yawRate = (((s.yaw - this.lastYaw + 540) % 360) - 180) / Math.max(dt, 1e-3)
    this.lastYaw = s.yaw
    const wantRoll = Math.max(-28, Math.min(28, -yawRate * 0.22))
    this.roll += (wantRoll - this.roll) * (1 - Math.exp(-4 * dt))
    const wantPitch = s.fold * 32
    this.pitch += (wantPitch - this.pitch) * (1 - Math.exp(-6 * dt))
    // gentle bob with each downstroke
    const bob = Math.sin(this.flapPhase - 0.6) * 0.18 * (0.4 + s.flap)

    this.rootRot = Quaternion.fromEulerDegrees(this.pitch, s.yaw, this.roll)
    const t = Transform.getMutable(this.root)
    t.position.x = s.pos.x
    t.position.y = s.pos.y + bob
    t.position.z = s.pos.z
    t.rotation = this.rootRot
    Transform.getMutable(this.hingeL).rotation = this.hingeRot(-1)
    Transform.getMutable(this.hingeR).rotation = this.hingeRot(1)

    // exposed: eyespots blaze and throb
    const target = s.exposed ? 1 : 0
    this.exposedK += (target - this.exposedK) * (1 - Math.exp(-8 * dt))
    const throb = 1 + 0.18 * Math.sin(this.flapPhase * 1.7)
    const es = (0.9 + 1.6 * this.exposedK) * throb
    for (const e of this.eyes) {
      const sc = Transform.getMutable(e).scale
      sc.x = es
      sc.y = es
    }

    if (this.flash > 0) {
      this.flash -= dt
      if (this.flash <= 0 && this.flashOn) {
        this.flashOn = false
        this.applyWingMaterial(false)
      }
    }
  }
}
