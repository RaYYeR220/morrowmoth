import ReactEcs, { ReactEcsRenderer, UiEntity, Label } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'

// Screen-space HUD. The game loop writes into `ui`; the renderer only reads.

const SERIF = 'assets/fonts/CormorantGaramond-SemiBold.ttf'
const SANS = 'assets/fonts/Manrope-SemiBold.ttf'

export const ui = {
  show: false, // fight HUD (clock, embers, crosshair)
  clock: '00:00',
  dawn: 0, // 0..1
  phase: 1,
  embers: 5,
  maxEmbers: 5,
  prompt: '',
  promptKey: '',
  hold: 0, // 0..1 progress under the prompt
  hint: '', // small line above the prompt
  hitPop: 0, // seconds left on the "+10 min" pop
  hurt: 0, // 0..1 vignette
  white: 0, // 0..1 full-screen flash (dawn)
  title: 0, // 0..1 title card opacity
  titleSub: '',
  over: 0, // game over card opacity
  overLine: '',
  win: 0, // victory card opacity
  winTime: '',
  winLine: '',
  winBoard: [] as string[],
  winBoardTitle: '',
  controls: 0, // controls card opacity
  banner: '', // phase banner text
  bannerA: 0,
  qa: '' // preview-only debug line
}

const ink = (a: number) => Color4.create(0.043, 0.051, 0.102, a)
const amber = (a: number) => Color4.create(1, 0.7, 0.28, a)
const cream = (a: number) => Color4.create(0.98, 0.94, 0.86, a)
const violetHurt = (a: number) => Color4.create(0.45, 0.12, 0.35, a)

function ClockBar() {
  const W = 620
  const fill = Math.max(0.001, Math.min(1, ui.dawn))
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 28, left: '50%' }, margin: { left: -W / 2 }, width: W, height: 92, flexDirection: 'column', alignItems: 'center' }}
    >
      <UiEntity uiTransform={{ width: W, height: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end' }}>
        <Label value="NIGHT" fontSize={15} color={cream(0.55)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 70, height: 28 }} textAlign="bottom-right" />
        <Label value={ui.clock} fontSize={40} color={cream(0.96)} fontSrc={SERIF} font="serif" textWrap="nowrap" uiTransform={{ width: 130, height: 44 }} textAlign="bottom-center" />
        <Label value={ui.hitPop > 0 ? '+10 min' : ''} fontSize={17} color={amber(Math.min(1, ui.hitPop * 3))} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 70, height: 28 }} textAlign="bottom-left" />
      </UiEntity>
      <UiEntity uiTransform={{ width: W, height: 10, margin: { top: 10 }, flexDirection: 'row' }} uiBackground={{ color: cream(0.1) }}>
        <UiEntity uiTransform={{ width: `${fill * 100}%`, height: '100%' }} uiBackground={{ color: amber(0.85) }} />
      </UiEntity>
      <UiEntity uiTransform={{ width: W, height: 24, flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label value="00:00" fontSize={13} color={cream(0.45)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 60, height: 22 }} textAlign="middle-left" />
        <Label value={ui.phase === 1 ? 'I · lanterns' : ui.phase === 2 ? 'II · dust storm' : 'III · eclipse'} fontSize={13} color={cream(0.6)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 200, height: 22 }} textAlign="middle-center" />
        <Label value="06:00 dawn" fontSize={13} color={amber(0.8)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 100, height: 22 }} textAlign="middle-right" />
      </UiEntity>
    </UiEntity>
  )
}

function Embers() {
  const dots = []
  for (let i = 0; i < ui.maxEmbers; i++) {
    const lit = i < ui.embers
    dots.push(
      <UiEntity
        key={`e${i}`}
        uiTransform={{ width: 22, height: 22, margin: { right: 10 }, borderRadius: 11, borderWidth: 2, borderColor: amber(lit ? 1 : 0.35) }}
        uiBackground={{ color: lit ? amber(0.95) : ink(0.3) }}
      />
    )
  }
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 44, left: 48 }, width: 260, height: 60, flexDirection: 'column' }}>
      <Label value="EMBERS" fontSize={13} color={cream(0.5)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 120, height: 22 }} textAlign="middle-left" />
      <UiEntity uiTransform={{ width: 260, height: 26, flexDirection: 'row', alignItems: 'center' }}>{dots}</UiEntity>
    </UiEntity>
  )
}

function Prompt() {
  if (!ui.prompt && !ui.hint) return null
  const W = 640
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 150, left: '50%' }, margin: { left: -W / 2 }, width: W, height: 110, flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end' }}>
      <Label value={ui.hint} fontSize={19} color={cream(0.85)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: W, height: 30 }} textAlign="middle-center" />
      {ui.prompt ? (
        <UiEntity uiTransform={{ width: 600, height: 52, margin: { top: 8 }, padding: { left: 18, right: 18 }, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 26 }} uiBackground={{ color: ink(0.72) }}>
          {ui.promptKey ? (
            <UiEntity uiTransform={{ width: 104, height: 34, margin: { right: 12 }, borderRadius: 8, borderWidth: 2, borderColor: amber(0.9), justifyContent: 'center', alignItems: 'center' }}>
              <Label value={ui.promptKey} fontSize={16} color={amber(1)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 100, height: 30 }} textAlign="middle-center" />
            </UiEntity>
          ) : null}
          <Label value={ui.prompt} fontSize={20} color={cream(0.96)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: ui.promptKey ? 440 : 560, height: 40 }} textAlign={ui.promptKey ? 'middle-left' : 'middle-center'} />
        </UiEntity>
      ) : null}
      {ui.hold > 0 ? (
        <UiEntity uiTransform={{ width: 300, height: 6, margin: { top: 8 }, borderRadius: 3 }} uiBackground={{ color: cream(0.15) }}>
          <UiEntity uiTransform={{ width: `${Math.min(100, ui.hold * 100)}%`, height: '100%', borderRadius: 3 }} uiBackground={{ color: amber(1) }} />
        </UiEntity>
      ) : null}
    </UiEntity>
  )
}

function Crosshair() {
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '50%', left: '50%' }, margin: { top: -9, left: -9 }, width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: cream(0.7) }}>
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 6, left: 6 }, width: 2, height: 2, borderRadius: 1 }} uiBackground={{ color: amber(1) }} />
    </UiEntity>
  )
}

function Card(props: { a: number; big: string; sub: string; extra?: string[]; extraTitle?: string; foot?: string; size?: number }) {
  if (props.a <= 0.01) return null
  const a = props.a
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }} uiBackground={{ color: ink(0.55 * a) }}>
      <Label value={props.big} fontSize={props.size ?? 132} color={cream(a)} fontSrc={SERIF} font="serif" textWrap="nowrap" uiTransform={{ width: 1400, height: 160 }} textAlign="middle-center" />
      <Label value={props.sub} fontSize={26} color={cream(0.8 * a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 1400, height: 44 }} textAlign="middle-center" />
      {props.extraTitle ? (
        <Label value={props.extraTitle} fontSize={16} color={amber(0.9 * a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 600, height: 30, margin: { top: 26 } }} textAlign="middle-center" />
      ) : null}
      {(props.extra ?? []).map((row, i) => (
        <Label key={`r${i}`} value={row} fontSize={19} color={cream(0.85 * a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 600, height: 28 }} textAlign="middle-center" />
      ))}
      {props.foot ? (
        <Label value={props.foot} fontSize={17} color={cream(0.55 * a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 900, height: 30, margin: { top: 30 } }} textAlign="middle-center" />
      ) : null}
    </UiEntity>
  )
}

function Controls() {
  if (ui.controls <= 0.01) return null
  const a = ui.controls
  const rows = [
    ['WASD', 'move   ·   Space ×2  double jump   ·   Shift  run'],
    ['E', 'hold near a lantern to light it'],
    ['Click / F', 'throw a flare (click the screen first to aim)']
  ]
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 44, right: 48 }, width: 560, height: 132, flexDirection: 'column', padding: { top: 14, left: 18, right: 18, bottom: 10 }, borderRadius: 14 }} uiBackground={{ color: ink(0.6 * a) }}>
      {rows.map(([k, v], i) => (
        <UiEntity key={`c${i}`} uiTransform={{ width: 524, height: 34, flexDirection: 'row', alignItems: 'center' }}>
          <Label value={k} fontSize={15} color={amber(a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 96, height: 30 }} textAlign="middle-left" />
          <Label value={v} fontSize={15} color={cream(0.85 * a)} fontSrc={SANS} font="sans-serif" textWrap="nowrap" uiTransform={{ width: 420, height: 30 }} textAlign="middle-left" />
        </UiEntity>
      ))}
    </UiEntity>
  )
}

function Banner() {
  if (ui.bannerA <= 0.01) return null
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '30%', left: 0 }, width: '100%', height: 90, justifyContent: 'center', alignItems: 'center' }}>
      <Label value={ui.banner} fontSize={54} color={cream(ui.bannerA)} fontSrc={SERIF} font="serif" textWrap="nowrap" uiTransform={{ width: 1400, height: 80 }} textAlign="middle-center" />
    </UiEntity>
  )
}

function Hud() {
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute' }}>
      {ui.hurt > 0.01 ? <UiEntity uiTransform={{ positionType: 'absolute', width: '100%', height: '100%', borderWidth: 70, borderColor: violetHurt(0.55 * ui.hurt) }} /> : null}
      {ui.show ? <ClockBar /> : null}
      {ui.show ? <Embers /> : null}
      {ui.show ? <Crosshair /> : null}
      {ui.show ? <Prompt /> : null}
      <Banner />
      <Controls />
      <Card a={ui.title} big="MORROWMOTH" sub={ui.titleSub} foot="E  skip" />
      <Card a={ui.over} big="GAME OVER" sub="The night goes on." foot={ui.overLine} />
      <Card a={ui.win} big="MORNING" size={120} sub={ui.winLine} extraTitle={ui.winBoardTitle} extra={ui.winBoard} foot="E  play again" />
      {ui.qa ? <Label value={ui.qa} fontSize={14} color={cream(0.7)} font="monospace" textWrap="nowrap" uiTransform={{ positionType: 'absolute', position: { top: 130, left: 60 }, width: 900, height: 24 }} textAlign="middle-left" /> : null}
      {ui.white > 0.01 ? <UiEntity uiTransform={{ positionType: 'absolute', width: '100%', height: '100%' }} uiBackground={{ color: Color4.create(1, 0.96, 0.88, ui.white) }} /> : null}
    </UiEntity>
  )
}

export function setupHud() {
  ReactEcsRenderer.setUiRenderer(Hud, { virtualWidth: 1920, virtualHeight: 1080 })
}
