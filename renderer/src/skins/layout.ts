import type { FeatureId } from '../features/registry'

export type IniSections = Map<string, Map<string, string>>
export const isHexColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

// 可直接摆放的功能。行为、可用性和未摆放时的去向仍由功能层决定。
const features = ['volume', 'mode', 'search', 'queue', 'library', 'settings', 'more'] as const satisfies readonly (FeatureId | 'more')[]
const parts = [
  'play', 'previous', 'next', 'cover', 'title', 'artist', 'currenttime', 'duration', 'time',
  'progress', 'mute', 'loading', 'error', 'image', 'label', 'shape', 'surface', ...features,
] as const
type Part = typeof parts[number]
export function isLayoutFeature(kind: Part): kind is typeof features[number] {
  return features.some(name => name === kind)
}
export const DECORATIONS = ['art-1', 'art-2', 'art-3', 'art-4', 'art-5', 'art-6', 'art-7', 'art-8'] as const
type Decoration = typeof DECORATIONS[number]

interface Box {
  width: number
  height: number
  radius?: number
  background?: string
}
export interface SkinPart extends Box {
  key: string
  kind: Part
  x: number
  y: number
  opacity: number
  rotation: number
  zIndex: number
  color?: string
  fontSize: number
  bold: boolean
  align: 'left' | 'center' | 'right'
  text?: string
  source?: Decoration
}
export interface SkinLayout extends Box {
  items: SkinPart[]
  split: boolean
}

/** 配置中的数字是设计稿像素。只接受有限数、枚举和纯色，原始配置不拼进 CSS。 */
export function parseLayout(sections: IniSections): SkinLayout | undefined {
  if (!sections.has('window')) return
  function fields(name: string) {
    const values = sections.get(name)!
    function invalid(key: string): never { throw new Error(`[${name}] ${key} 缺失或无效`) }
    function number(key: string, min: number, max: number, fallback?: number) {
      const raw = values.get(key)
      if (raw === undefined && fallback !== undefined) return fallback
      if (!raw || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(raw)) invalid(key)
      const n = Number(raw)
      return n >= min && n <= max ? n : invalid(key)
    }
    function flag(key: string, fallback: boolean) {
      const raw = values.get(key)?.toLowerCase()
      if (raw === undefined) return fallback
      if (raw === 'true' || raw === '1') return true
      if (raw === 'false' || raw === '0') return false
      return invalid(key)
    }
    function color(key: string) {
      const raw = values.get(key)
      return raw === undefined || isHexColor(raw) ? raw : invalid(key)
    }
    function box(defaultWidth?: number, defaultHeight?: number): Box {
      return {
        width: number('width', 1, 4096, defaultWidth),
        height: number('height', 1, 4096, defaultHeight),
        radius: values.has('radius') ? number('radius', 0, 4096) : undefined,
        background: color('background'),
      }
    }
    return { values, invalid, number, flag, color, box }
  }

  const canvas = fields('window').box()
  const items: SkinPart[] = []
  for (const name of sections.keys()) {
    if (['skin', 'colors', 'window'].includes(name)) continue
    const kind = parts.find(part => part === name.split('.')[0])
    const f = fields(name)
    if (!kind || (name.includes('.') && !['shape', 'label', 'image', 'surface'].includes(kind))) {
      throw new Error(`未知布局区块 [${name}]`)
    }
    if (!f.flag('visible', true)) continue
    const fontSize = f.number('fontsize', 1, 256, kind === 'title' ? 18 : 13)
    const text = ['title', 'artist', 'label', 'time', 'currenttime', 'duration', 'error', 'loading'].includes(kind)
    const width = kind === 'play' ? 48 : kind === 'volume' ? 140 : 36
    const x = f.number('x', 0, canvas.width, 0)
    const y = f.number('y', 0, canvas.height, 0)
    const box = f.box(text || kind === 'progress' ? canvas.width - x : width,
      text ? Math.ceil(fontSize * 1.4) : kind === 'progress' ? 6 : kind === 'play' ? width : 36)
    if (box.width <= 0 || x + box.width > canvas.width || y + box.height > canvas.height) {
      throw new Error(`[${name}] 超出画布，请检查坐标和尺寸`)
    }
    const align = f.values.get('align')?.toLowerCase() ?? 'left'
    if (align !== 'left' && align !== 'right' && align !== 'center') return f.invalid('align')
    const src = f.values.get('source')?.toLowerCase().replace(/\.png$/, '')
    const source = DECORATIONS.find(asset => asset === src)
    if (kind === 'image' && !source) f.invalid('source')
    const rotation = f.number('rotation', -360, 360, 0)
    if (kind === 'surface' && rotation) f.invalid('rotation')
    const opacity = f.number('opacity', 0, 1, 1)
    if (!opacity) continue
    items.push({
      key: name, kind, ...box, x, y, fontSize, align, rotation, opacity, source,
      text: f.values.get('text'), color: f.color('color'), bold: f.flag('bold', kind === 'title'),
      zIndex: Math.trunc(f.number('zindex', 0, 999, kind === 'surface' ? 0 : 1)),
    })
  }
  if (!items.some(item => item.kind === 'play')) throw new Error('自由布局需要可见的 [Play]')
  const surfaces = items.filter(item => item.kind === 'surface')
  if (surfaces.length > 12) throw new Error('独立表面最多 12 块')
  if (surfaces.length) {
    for (const item of items) {
      if (!surfaces.some(s => item.x >= s.x && item.y >= s.y &&
        item.x + item.width <= s.x + s.width && item.y + item.height <= s.y + s.height)) {
        throw new Error(`[${item.key}] 必须放在一个独立表面内`)
      }
    }
  }
  return { ...canvas, items, split: surfaces.length > 0 }
}
