import { Material, MaterialTransparencyMode, TextureWrapMode, TextureFilterMode, TextureUnion } from '@dcl/sdk/ecs'
import { Color3, Color4, Vector2 } from '@dcl/sdk/math'
import { Mat } from './util'

// Palette (material space, sRGB-ish). Amber is the player's colour: lure, safe, "yours".
export const AMBER = Color3.create(1.0, 0.7, 0.28)
export const AMBER_HOT = Color3.create(1.0, 0.84, 0.55)
export const SUN_GOLD = Color3.create(1.0, 0.945, 0.757)
const NONE = Color3.Black()

const DIR = 'assets/world/'

function tex(file: string, tiling?: number, tilingV?: number, repeat = true): TextureUnion {
  return Material.Texture.Common({
    src: DIR + file,
    wrapMode: repeat ? TextureWrapMode.TWM_REPEAT : TextureWrapMode.TWM_CLAMP,
    filterMode: TextureFilterMode.TFM_TRILINEAR,
    tiling: tiling !== undefined ? Vector2.create(tiling, tilingV ?? tiling) : undefined
  })
}

const T = {
  rock: tex('rock.jpg'),
  rockTall: tex('rock.jpg', 1, 2),
  cliff: tex('rock.jpg', 28, 1.5),
  plaster: tex('rock.jpg', 8, 1),
  wood: tex('wood.jpg'),
  ground: tex('ground.png', undefined, undefined, false),
  water: tex('water.jpg', 9),
  glints: tex('glints.png', 15),
  foam: tex('foam.png', undefined, undefined, false),
  glow: tex('glow.png', undefined, undefined, false),
  cracked: tex('glass_cracked.png', undefined, undefined, false)
}

const opaque = (m: Mat): Mat => ({ metallic: 0, roughness: 0.9, specularIntensity: 0.5, ...m })
const blend = (m: Mat): Mat => ({
  transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND,
  castShadows: false,
  ...m
})
/** Unlit-looking additive-ish glow: emissive carries the colour, alpha shapes it. */
const glowMat = (color: Color4, emissive: Color3, intensity: number, texture?: TextureUnion): Mat =>
  blend({
    texture: texture ?? T.glow,
    albedoColor: color,
    emissiveColor: emissive,
    emissiveIntensity: intensity,
    metallic: 0,
    roughness: 1,
    specularIntensity: 0,
    directIntensity: 0
  })

export const MAT = {
  // ---- stone / island ----
  ground: (): Mat =>
    opaque({
      texture: T.ground,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_TEST,
      alphaTest: 0.5,
      albedoColor: Color4.create(1, 1, 1, 1),
      roughness: 0.82,
      specularIntensity: 0.35
    }),
  cliff: (): Mat => opaque({ texture: T.cliff, albedoColor: Color4.create(0.2, 0.21, 0.25, 1), roughness: 0.7 }),
  basalt: (): Mat => opaque({ texture: T.rock, albedoColor: Color4.create(0.27, 0.28, 0.32, 1), roughness: 0.88 }),
  basaltWet: (): Mat =>
    opaque({ texture: T.rockTall, albedoColor: Color4.create(0.17, 0.185, 0.22, 1), roughness: 0.45, specularIntensity: 0.8 }),
  column: (): Mat => opaque({ texture: T.rockTall, albedoColor: Color4.create(0.22, 0.23, 0.27, 1), roughness: 0.8 }),
  slab: (): Mat => opaque({ texture: T.rock, albedoColor: Color4.create(0.33, 0.34, 0.37, 1), roughness: 0.92 }),

  // ---- built things ----
  plaster: (): Mat => opaque({ texture: T.plaster, albedoColor: Color4.create(0.84, 0.82, 0.78, 1), roughness: 0.92 }),
  rust: (): Mat => opaque({ texture: T.plaster, albedoColor: Color4.create(0.52, 0.15, 0.1, 1), roughness: 0.85 }),
  iron: (): Mat => opaque({ albedoColor: Color4.create(0.075, 0.08, 0.085, 1), metallic: 0.75, roughness: 0.42, specularIntensity: 1 }),
  wood: (): Mat => opaque({ texture: T.wood, albedoColor: Color4.create(0.42, 0.34, 0.27, 1), roughness: 0.9 }),
  ember: (): Mat =>
    opaque({ albedoColor: Color4.create(0.4, 0.25, 0.1, 1), emissiveColor: AMBER, emissiveIntensity: 0.9, roughness: 0.6 }),

  // ---- lantern glass states ----
  glassCold: (): Mat =>
    blend({
      albedoColor: Color4.create(0.3, 0.4, 0.52, 0.36),
      emissiveColor: Color3.create(0.1, 0.14, 0.22),
      emissiveIntensity: 0.8,
      metallic: 0.15,
      roughness: 0.05,
      specularIntensity: 1
    }),
  glassHint: (): Mat =>
    blend({
      albedoColor: Color4.create(0.85, 0.66, 0.42, 0.42),
      emissiveColor: AMBER,
      emissiveIntensity: 0.55,
      metallic: 0.1,
      roughness: 0.08
    }),
  glassLit: (): Mat =>
    blend({
      albedoColor: Color4.create(1, 0.76, 0.42, 0.46),
      emissiveColor: AMBER,
      emissiveIntensity: 1.5,
      metallic: 0,
      roughness: 0.1
    }),
  glassDead: (): Mat =>
    blend({
      texture: T.cracked,
      albedoColor: Color4.create(1, 1, 1, 1),
      emissiveColor: NONE,
      metallic: 0.25,
      roughness: 0.18,
      specularIntensity: 1
    }),
  flame: (): Mat =>
    opaque({ albedoColor: Color4.create(1, 0.8, 0.5, 1), emissiveColor: AMBER_HOT, emissiveIntensity: 7, castShadows: false }),

  // ---- glows (alpha-shaped, emissive-coloured) ----
  lanternHalo: (): Mat => glowMat(Color4.create(1, 0.7, 0.32, 0.6), AMBER, 1.8),
  lanternPool: (): Mat => glowMat(Color4.create(1, 0.6, 0.24, 0.34), AMBER, 0.9),
  hintHalo: (): Mat => glowMat(Color4.create(1, 0.74, 0.38, 0.45), AMBER, 1.2),
  igniteGlow: (): Mat => glowMat(Color4.create(1, 0.66, 0.28, 0.5), AMBER, 1.4),
  dashOn: (): Mat =>
    opaque({ albedoColor: Color4.create(1, 0.78, 0.4, 1), emissiveColor: AMBER, emissiveIntensity: 3.2, castShadows: false }),
  dashOff: (): Mat =>
    opaque({ albedoColor: Color4.create(0.3, 0.22, 0.12, 1), emissiveColor: AMBER, emissiveIntensity: 0.3, castShadows: false }),
  inlay: (): Mat =>
    opaque({ albedoColor: Color4.create(0.5, 0.36, 0.2, 1), emissiveColor: AMBER, emissiveIntensity: 0.35, castShadows: false }),

  // ---- lighthouse ----
  lampGlass: (): Mat =>
    blend({
      albedoColor: Color4.create(0.55, 0.68, 0.8, 0.22),
      emissiveColor: Color3.create(0.05, 0.08, 0.12),
      emissiveIntensity: 0.5,
      metallic: 0.2,
      roughness: 0.04,
      specularIntensity: 1
    }),
  lens: (): Mat =>
    blend({
      albedoColor: Color4.create(0.6, 0.72, 0.85, 0.5),
      emissiveColor: Color3.create(0.12, 0.17, 0.26),
      emissiveIntensity: 0.6,
      metallic: 0.35,
      roughness: 0.03,
      specularIntensity: 1
    }),
  lensLit: (): Mat =>
    opaque({ albedoColor: Color4.create(1, 0.97, 0.88, 1), emissiveColor: SUN_GOLD, emissiveIntensity: 9, castShadows: false }),
  lampHalo: (): Mat => glowMat(Color4.create(1, 0.95, 0.8, 0.75), SUN_GOLD, 3),
  beamOuter: (): Mat =>
    blend({
      albedoColor: Color4.create(1, 0.95, 0.82, 0.055),
      emissiveColor: SUN_GOLD,
      emissiveIntensity: 1.3,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      directIntensity: 0
    }),
  beamInner: (): Mat =>
    blend({
      albedoColor: Color4.create(1, 0.96, 0.86, 0.11),
      emissiveColor: SUN_GOLD,
      emissiveIntensity: 2.2,
      metallic: 0,
      roughness: 1,
      specularIntensity: 0,
      directIntensity: 0
    }),
  windowDark: (): Mat => opaque({ albedoColor: Color4.create(0.04, 0.05, 0.07, 1), metallic: 0.5, roughness: 0.12, specularIntensity: 1 }),
  windowLit: (): Mat =>
    opaque({ albedoColor: Color4.create(1, 0.8, 0.5, 1), emissiveColor: AMBER, emissiveIntensity: 2.6, castShadows: false }),
  doorHint: (): Mat =>
    opaque({ albedoColor: Color4.create(1, 0.75, 0.4, 1), emissiveColor: AMBER, emissiveIntensity: 2.4, castShadows: false }),
  doorGlow: (): Mat => glowMat(Color4.create(1, 0.7, 0.32, 0.42), AMBER, 1.2),

  // ---- sea ----
  sea: (): Mat =>
    opaque({
      texture: T.water,
      albedoColor: Color4.create(0.5, 0.62, 0.78, 1),
      emissiveColor: Color3.create(0.018, 0.03, 0.062),
      emissiveIntensity: 1,
      metallic: 0.1,
      roughness: 0.14,
      specularIntensity: 1,
      castShadows: false
    }),
  foam: (): Mat =>
    blend({
      texture: T.foam,
      albedoColor: Color4.create(0.66, 0.74, 0.84, 0.55),
      emissiveColor: Color3.create(0.05, 0.065, 0.1),
      emissiveIntensity: 1,
      roughness: 0.8,
      metallic: 0,
      specularIntensity: 0.2
    }),
  /** k 0 = night shimmer (cool, faint), 1 = sunrise sparkle (warm, bright) */
  glints: (k: number): Mat =>
    blend({
      texture: T.glints,
      albedoColor: Color4.create(0.75 + 0.25 * k, 0.85 - 0.05 * k, 1 - 0.35 * k, 0.4 + 0.45 * k),
      emissiveColor: Color3.create(0.3 + 0.7 * k, 0.42 + 0.32 * k, 0.68 - 0.2 * k),
      emissiveIntensity: 0.45 + 2.2 * k,
      metallic: 0,
      roughness: 0.3,
      specularIntensity: 0.5
    })
}

export const GLOW_SRC = DIR + 'glow.png'
