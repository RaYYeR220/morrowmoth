import { Entity, Material, MaterialTransparencyMode } from '@dcl/sdk/ecs'
import { Color3, Color4 } from '@dcl/sdk/math'

export const TEX = {
  wing: 'assets/textures/wing.png',
  wingGlow: 'assets/textures/wing_glow.png',
  antenna: 'assets/textures/antenna.png',
  glow: 'assets/textures/glow.png',
  ring: 'assets/textures/ring.png'
} as const

export const COL = {
  amber: Color3.create(1, 0.7, 0.28),
  amberHot: Color3.create(1, 0.82, 0.45),
  violet: Color3.create(0.62, 0.48, 1),
  ice: Color3.create(0.75, 0.89, 1),
  sun: Color3.create(1, 0.94, 0.76),
  cream: Color4.create(0.93, 0.89, 0.8, 1),
  soot: Color4.create(0.12, 0.1, 0.09, 1)
} as const

const tex = (src: string) => Material.Texture.Common({ src })

/** Self-lit additive-looking sprite (glow, halo, ring). */
export function glowMat(e: Entity, color: Color3, intensity: number, src: string = TEX.glow, alpha = 1) {
  Material.setPbrMaterial(e, {
    texture: tex(src),
    alphaTexture: tex(src),
    albedoColor: Color4.create(color.r, color.g, color.b, alpha),
    emissiveTexture: tex(src),
    emissiveColor: color,
    emissiveIntensity: intensity,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
    castShadows: false,
    roughness: 1,
    metallic: 0,
    specularIntensity: 0
  })
}

/** Plain solid colour with optional glow. */
export function solidMat(e: Entity, albedo: Color4, emissive?: Color3, intensity = 0, roughness = 0.8, metallic = 0) {
  Material.setPbrMaterial(e, {
    albedoColor: albedo,
    emissiveColor: emissive,
    emissiveIntensity: intensity,
    roughness,
    metallic,
    transparencyMode: albedo.a < 1 ? MaterialTransparencyMode.MTM_ALPHA_BLEND : MaterialTransparencyMode.MTM_OPAQUE
  })
}
