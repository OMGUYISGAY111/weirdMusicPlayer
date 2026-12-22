import { clamp01, VOLUME_STEP } from '@/playback/levels'
import type { IniSection } from './external'
import { canBind, numericOutputs } from './interactions'
import { canHotspot, type SkinPart } from './layout'

export const INPUT_MODES = {
  Horizontal: '水平拖动', Vertical: '垂直拖动', Circular: '环形拖动',
  Map: '灰度位置图', Wheel: '滚轮', Relative: '相对拖动',
} as const
export const INPUT_HITS = { Box: '整个矩形', Circle: '椭圆内', Alpha: '图片不透明区域' } as const
type Mode = keyof typeof INPUT_MODES
export interface Continuous {
  mode: Mode
  output: typeof numericOutputs[number]
  start: number
  end: number
  hit: keyof typeof INPUT_HITS
  step: number
  gain: number
  maximum: number
}

export function canInput(kind: SkinPart['kind']) {
  return canBind(kind) && !canHotspot(kind)
}
interface Reader {
  values: IniSection
  number(key: string, min: number, max: number, fallback: number): number
  invalid(key: string, reason: string): never
}

export function readContinuous(kind: SkinPart['kind'], f: Reader): Continuous | undefined {
  const raw = f.values.get('input')
  if (!raw) return
  if (!canInput(kind)) f.invalid('input', '此图层已占用输入或不支持手势')
  function choice<T extends string>(fields: Record<T, string>, key: string, value: string) {
    return (Object.keys(fields) as T[]).find(k => k.toLowerCase() === value.toLowerCase()) ??
      f.invalid(key, '可选 ' + Object.keys(fields).join(' / '))
  }
  const mode = choice(INPUT_MODES, 'input', raw)
  const name = f.values.get('output') ?? 'SetVolume'
  const output = numericOutputs.find(o => o.name.toLowerCase() === name.toLowerCase()) ??
    f.invalid('output', '请选择数值动作')
  const start = f.number('inputstart', -360, 360, -135)
  const end = f.number('inputend', -360, 360, 135)
  if (start === end || Math.abs(end - start) > 360) f.invalid('inputend', '角度跨度须大于 0 且不超过 360°')
  const hit = choice(INPUT_HITS, 'inputhit', f.values.get('inputhit') ?? (mode === 'Circular' ? 'Circle' : 'Box'))
  const maximum = output.incremental ? f.number('outputmax', .01, output.unit === '%' ? 100 : 3600, output.maximum) : output.maximum
  return { mode, output, start, end, hit, maximum,
    step: f.number('inputstep', .01, 100, VOLUME_STEP * 100) / 100,
    gain: f.number('inputgain', .01, 10, .25) }
}

// 12 点为零度。按输入方向展开到一圈内，缺口取近端，拖过接缝保持原端点。
export function dialRatio(dx: number, dy: number, start: number, end: number, previous?: number) {
  if (!dx && !dy) return
  const angle = Math.atan2(dx, -dy) * 180 / Math.PI
  const span = Math.abs(end - start)
  let offset = ((angle - start) * Math.sign(end - start) % 360 + 360) % 360
  if (previous !== undefined) {
    const delta = offset - previous * span
    if (Math.abs(delta) > 180) offset -= Math.sign(delta) * 360
  } else if (offset > (360 + span) / 2) offset -= 360
  return clamp01(offset / span)
}
