// 这里只登记可直接编辑的样式。图片槽、手势和布局几何仍由各自的编辑器处理。
export interface FieldControl {
  type: 'number' | 'color' | 'select' | 'font' | 'text' | 'image'
  label: string
  options?: Record<string, string>
  min?: number
  max?: number
  step?: number
  optional?: boolean
  transparent?: boolean
  hint?: string
}

export interface FieldDefinition extends FieldControl {
  key: string
  name: string
  example: string
  state: boolean
}

const Rotation = { key: 'Rotation', name: 'rotation', label: '旋转角度', unit: '°', min: -360, max: 360, from: -30, to: 30, initial: 0 } as const
const OffsetX = { key: 'OffsetX', name: 'offsetX', label: '水平位移', unit: 'px', min: -4096, max: 4096, from: 0, to: 50 } as const
const OffsetY = { key: 'OffsetY', name: 'offsetY', label: '垂直位移', unit: 'px', min: -4096, max: 4096, from: 0, to: -50 } as const
const Opacity = { key: 'Opacity', name: 'opacity', label: '不透明度', unit: '', min: 0, max: 1, from: 0, to: 1, initial: 1, step: .05 } as const
const Radius = { key: 'Radius', name: 'radius', label: '圆角', type: 'number', min: 0, max: 4096, optional: true, example: '12', state: false } as const
const SpinRPM = { key: 'SpinRPM', name: 'spinRPM', label: '转速 RPM', type: 'number', min: -120, max: 120, initial: 0, example: '12', state: false } as const

export const NUMERIC_FIELDS = { Rotation, OffsetX, OffsetY, Opacity, Radius, SpinRPM }
export const MOTION_FIELDS = [Rotation, OffsetX, OffsetY, Opacity] as const

export const SLIDER_COLORS = [
  { key: 'FillColor', label: '填充颜色', variable: '--mp-accent' },
  { key: 'TrackColor', label: '轨道颜色', variable: '--mp-track' },
] as const

const motion = MOTION_FIELDS.map(f => ({ ...f, type: 'number', state: true, example: String(f.to) } as const))
export const colorField = { key: 'Color', name: 'color', label: '颜色', type: 'color', example: '#FFFFFF', state: true } as const
export const BASE_FIELDS = [
  Radius,
  { key: 'Background', name: 'background', label: '背景色', type: 'color', transparent: true, example: '#263854', state: true },
  ...motion.filter(f => 'initial' in f),
  SpinRPM,
  colorField,
] as const satisfies readonly (FieldDefinition & { initial?: number })[]

export const STATE_STYLE_FIELDS = [
  ...BASE_FIELDS.filter(f => f.state),
  ...SLIDER_COLORS.map(f => ({ ...f, type: 'color' } as const)),
  ...motion.filter(f => !('initial' in f)),
] as const

export function fieldHint(field: FieldDefinition) {
  const range = field.min === undefined ? '' : field.min + ' 至 ' + field.max
  const binding = MOTION_FIELDS.some(f => f.key === field.key)
  return [field.label, range, '可作为组件参数', field.state && '可设条件', binding && '可绑定数值', field.hint]
    .filter(Boolean).join(' · ')
}
