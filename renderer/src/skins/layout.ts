import { artworkStem, isButtonArt, LOCAL_IMAGES, imagesFor, localImage, type LocalImages } from './artwork'
import { BASE_FIELDS, NUMERIC_FIELDS, SLIDER_COLORS } from './propertyFields'
import { readTypography, type Typography } from './typography'
import { exposures, readComponent, type ComponentInfo } from './components'
import { readForm, type FormField, type Submission } from './forms'
import { DETAIL_WHEN, readLocalConfig, readPage, localConfigs, pagesFor, type LocalConfig } from './localState'
import { readContinuous, type Continuous } from './continuous'
import { canUseStates, STATE_SLOTS, stateKey, readStates, type StateRule, type StateIndex } from './states'
import { readLifecycle, type Lifecycle } from './lifecycle'
import { supportsRows, readQueueRows, ROW_COLORS, type QueueRows } from './queueRows'
import { TEXT_SOURCES, textSources, type TextSource } from './textBindings'
import { BIND_TARGETS, bindingKeys, sourceNames, type MotionBindings } from './bindings'
import { allowsOverflow, ancestors, parentKey, partExtent, subtree } from './layoutGeometry'
import { compileSkinCss } from './skinCss'
import { PANEL_LABELS, type FeatureId } from '../features/registry'
import { MAIN_SKIN, type SkinFamily } from './types'
import type { IniSections, SkinAssets } from './external'
import { canHide, opensGroup, readInteractions, type Bindings, type Condition, type Gesture } from './interactions'

export const isHexColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value)
const MAX_CONTAINERS = 8
export const MAX_LAYOUT_SIZE = 4096
export const PROGRESS_THUMB = { min: 10, ratio: 1.6 } as const
export const SOUND_FIELDS = { ClickSound: '点击音效', OpenSound: '展开音效', CloseSound: '收起音效' } as const
export type SoundField = keyof typeof SOUND_FIELDS
export const DRAWER_PROGRESS = '--mp-drawer'

export const VISUALIZERS = { bars: '律动条', vortex: '旋涡' } as const

export const FRAME_FIELDS = {
  frameCount: { key: 'FrameCount', label: 'PNG 横向帧数', min: 1, max: 256, initial: 1 },
  frameMs: { key: 'FrameMs', label: 'PNG 帧间隔 (ms)', min: 16, max: 60000, initial: 100 },
  openDelay: { key: 'OpenDelay', label: '展开延时 (ms)', min: 0, max: 60000, initial: 0 },
  closeDelay: { key: 'CloseDelay', label: '收起延时 (ms)', min: 0, max: 60000, initial: 0 },
} as const

export { SLIDER_COLORS }
type ColorField = typeof SLIDER_COLORS[number] | typeof ROW_COLORS[number]
type PartColors = Partial<Record<ColorField['key'], string>>

export const IMAGE_FIELDS = ['source', 'closedSource', 'positionMap', 'hitMap'] as const
export type ImageField = typeof IMAGE_FIELDS[number] | typeof LOCAL_IMAGES[number]['field'] | `State${StateIndex}Source`
let allImageFields: readonly ImageField[] | undefined
export function imageFields() {
  return allImageFields ??= [...IMAGE_FIELDS, ...LOCAL_IMAGES.map(image => image.field), ...STATE_SLOTS.map(n => stateKey(n, 'Source'))]
}
export function layerImage(item: SkinPart | undefined, field: ImageField) {
  if (field === 'source' || field === 'closedSource' || field === 'positionMap' || field === 'hitMap') return item?.[field]
  const image = localImage(field)
  if (image) return item?.localImages?.[image.key]
  return item?.states?.find(rule => stateKey(rule.index, 'Source') === field)?.values.Source
}
export type ImageSlot = [keyof SkinAssets | ImageField, string]
const layerImages: ImageSlot[] = [['source', '图层图片']]
export const positionMapSlot = ['positionMap', '灰度位置图'] satisfies ImageSlot
export const hitMapSlot = ['hitMap', '彩色热区图'] satisfies ImageSlot
export const PNG_MAPS = [positionMapSlot, hitMapSlot]
export function pngMapSlot(field: string) {
  return PNG_MAPS.find(([key]) => key === field)
}

interface PartDefinition {
  colors?: readonly ColorField[]
  name: string
  text?: boolean
  animate?: boolean
  hotspot?: boolean
  requiresImage?: boolean
  // 仅用于新增图层，旧配置的缺省尺寸仍由 parseLayout 决定。
  size?: [number, number]
  images?: readonly ImageSlot[]
}

// 可直接摆放的功能。行为、可用性和未摆放时的去向仍由功能层决定。
const features = {
  volume: {
    name: '音量', size: [144, 40], colors: SLIDER_COLORS,
    images: [positionMapSlot],
  },
  mode: { name: TEXT_SOURCES.mode.name },
  search: { name: PANEL_LABELS.search },
  queue: { name: PANEL_LABELS.queue, colors: ROW_COLORS },
  library: { name: PANEL_LABELS.library },
  settings: { name: '设置' },
  more: { name: '更多' },
} satisfies Partial<Record<FeatureId | 'more', PartDefinition>>

const parts = {
  play: { name: '播放' },
  previous: { name: '上一首' },
  next: { name: '下一首' },
  cover: { name: '封面', animate: true, images: [['source', '固定封面']] },
  title: { name: TEXT_SOURCES.title.name, text: true, images: layerImages },
  artist: { name: TEXT_SOURCES.artist.name, text: true, images: layerImages },
  currenttime: { name: TEXT_SOURCES.currenttime.name, text: true, images: layerImages },
  duration: { name: TEXT_SOURCES.duration.name, text: true, images: layerImages },
  time: { name: TEXT_SOURCES.time.name, text: true, images: layerImages },
  progress: {
    name: '进度', hotspot: true, size: [144, 8], colors: SLIDER_COLORS,
    images: [positionMapSlot],
  },
  mute: { name: '静音' },
  loading: { name: '加载提示', text: true, images: layerImages },
  error: { name: TEXT_SOURCES.error.name, text: true, images: layerImages },
  image: { name: '图片', animate: true, requiresImage: true, images: layerImages },
  label: { name: '文本', text: true, images: layerImages },
  shape: { name: '色块', animate: true, images: layerImages },
  field: { name: '表单输入', size: [166, 34] },
  submit: { name: '提交按钮', size: [98, 34] },
  list: { name: '列表', size: [300, 168], colors: ROW_COLORS },
  container: { name: '容器', size: [160, 96], images: layerImages },
  surface: { name: '独立表面', images: layerImages },
  visualizer: { name: '音乐可视化' },
  toggle: {
    name: '分组开关', hotspot: true,
    images: [['source', '展开图'], ['closedSource', '收起图']],
  },
  effects: { name: '效果选择' },
  stop: { name: '停止' },
  minimize: { name: '最小化' },
  close: { name: '关闭窗口' },
  ...features,
} satisfies Record<string, PartDefinition>
type Part = keyof typeof parts
export const PART_DEFINITIONS: Readonly<Record<Part, PartDefinition>> = parts
export const LAYOUT_PARTS = Object.keys(parts) as Part[]
export const PART_NAMES = Object.fromEntries(LAYOUT_PARTS.map(k => [k, parts[k].name])) as Record<Part, string>
export function supportsPositionMap(kind: Part) {
  return !!PART_DEFINITIONS[kind].images?.some(([field]) => field === 'positionMap')
}
export function textPart(kind: Part) { return !!PART_DEFINITIONS[kind].text }
export function hasTypography({ kind, inline }: Pick<SkinPart, 'kind' | 'inline'>) {
  return textPart(kind) || !!inline || kind === 'field' || kind === 'submit' || kind === 'toggle'
}

// 普通图层和组件封装使用同一份可编辑性规则。滑杆的图层底色与填充/轨道分开。
export function appearanceFields(item: SkinPart, layout: SkinLayout) {
  return BASE_FIELDS.filter(f => {
    if (f.key === 'Rotation') return item.kind !== 'surface' && item.kind !== 'container'
    if (f.key === 'SpinRPM') return canAnimate(item.kind)
    if (f.key === 'Color') return !PART_DEFINITIONS[item.kind].requiresImage && (!supportsPositionMap(item.kind) ||
      (item.kind === 'volume' && showVolumeButton(layout, item) && !item.positionMap))
    return true
  })
}
export function partColorFields(part: SkinPart) {
  const fields = PART_DEFINITIONS[part.kind].colors
  if (!fields || part.hotspot || (part.kind === 'queue' && (!part.inline || !part.rows))) return []
  return fields.filter(field => !('doubleOnly' in field) || part.rows?.action === 'double' || part.kind === 'list')
}
export function canAnimate(kind: Part) { return !!PART_DEFINITIONS[kind].animate }
export function canHotspot(kind: Part) { return !!PART_DEFINITIONS[kind].hotspot || isButtonArt(kind) }
export function canHitMap(kind: Part, inline?: boolean, input?: Continuous) {
  return !inline && !input && (kind === 'image' || kind === 'shape' || (canHotspot(kind) && !supportsPositionMap(kind)))
}
export function canDynamicClip(kind: Part) { return kind === 'image' }
export function isLayoutFeature(kind: Part): kind is keyof typeof features {
  return Object.hasOwn(features, kind)
}
export const DECORATIONS = ['art-1', 'art-2', 'art-3', 'art-4', 'art-5', 'art-6', 'art-7', 'art-8'] as const
export type AssetPath = `assets/${string}`
export type Decoration = typeof DECORATIONS[number] | AssetPath

// 素材键统一省去图片扩展名，使用小写和正斜杠。宿主在文件系统边界独立复核。
export function isAssetPath(key: string): key is AssetPath {
  if (!key.startsWith('assets/') || key.length > 160) return false
  const parts = key.split('/')
  return parts.length <= 10 && parts.slice(1).every(part =>
    /^[a-z0-9_\-\u4e00-\u9fff]+$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(part))
}
export function isDecoration(key: string | undefined): key is Decoration {
  return !!key && (DECORATIONS.some(k => k === key) || isAssetPath(key))
}

export const EASINGS = ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'] as const
interface Motion {
  originX: number
  originY: number
  playingRotation?: number
  playingOpacity?: number
  transition: number
  easing: typeof EASINGS[number]
  bindings: MotionBindings
}

interface Box {
  width: number
  height: number
  radius?: number
  background?: string
}
export interface SkinPart extends Box, Typography {
  component?: ComponentInfo
  hiddenByOpacity?: boolean
  scope: string
  local?: LocalConfig
  page?: string
  detailWhen?: keyof typeof DETAIL_WHEN
  parent?: string
  clip?: boolean
  bindings?: Bindings
  states?: StateRule[]
  input?: Continuous
  field?: FormField
  submit?: Submission
  autoOpen?: boolean
  sounds?: Partial<Record<SoundField, string>>
  visibleWhen?: Condition
  openWhen?: Condition
  when?: Partial<Record<Gesture, Condition>>
  inline?: boolean
  rows?: QueueRows
  group?: string
  target?: string
  closed?: { x: number; y: number }
  localImages?: LocalImages
  closedSource?: Decoration
  frameCount: number
  frameMs?: number
  openDelay?: number
  closeDelay?: number
  effect?: keyof typeof VISUALIZERS
  key: string
  kind: Part
  x: number
  y: number
  opacity: number
  showMute?: boolean
  hotspot: boolean
  dynamicClip?: boolean
  rotation: number
  spinRPM: number
  motion?: Motion
  zIndex: number
  color?: string
  bold: boolean
  text?: string
  textBind?: TextSource
  positionMap?: Decoration
  hitMap?: Decoration
  hitColor?: string
  colors?: PartColors
  source?: Decoration
}
export interface SkinLayout extends Box {
  componentCss?: string
  local: LocalConfig
  lifecycle?: Lifecycle
  items: SkinPart[]
  split: boolean
  alphaClip: boolean
  fold?: { group: string; width?: number; height?: number }
}
export function showVolumeButton(layout: SkinLayout, item: SkinPart) {
  return !item.hotspot && (item.showMute ?? !layout.items.some(p => p.kind === 'mute'))
}

export function isDrawerHandle(item: SkinPart) {
  return !!item.target && item.target === item.group && !!item.closed &&
    (item.closed.x !== item.x || item.closed.y !== item.y)
}

export function isLayerSection(name: string) {
  return !['skin', 'colors', 'window'].includes(name)
}

/** 配置中的数字是设计稿像素。只接受有限数、枚举和纯色，原始配置不拼进 CSS。 */
export function parseLayout(sections: IniSections, warn?: (message: string) => void, family?: SkinFamily | 'template'): SkinLayout | undefined {
  if (!sections.has('window')) return
  function fields(name: string) {
    const values = sections.get(name)!
    function invalid(key: string, reason = '缺失或无效'): never {
      throw new Error(`${values.at(key)} ${key} ${reason}`)
    }
    function number(key: string, min: number, max: number, fallback?: number) {
      const raw = values.get(key)
      if (raw === undefined && fallback !== undefined) return fallback
      if (!raw || !/^-?(?:\d+\.?\d*|\.\d+)$/.test(raw)) invalid(key)
      const n = Number(raw)
      return n >= min && n <= max ? n : invalid(key, `应在 ${min} 到 ${max} 之间`)
    }
    function numeric(field: { key: string; min: number; max: number; initial: number }) {
      return number(field.key.toLowerCase(), field.min, field.max, field.initial)
    }
    function flag(key: string, fallback: boolean) {
      const raw = values.get(key)?.toLowerCase()
      if (raw === undefined) return fallback
      if (raw === 'true' || raw === '1') return true
      if (raw === 'false' || raw === '0') return false
      return invalid(key)
    }
    function color(key: string, background = false) {
      const raw = values.get(key)
      if (background && raw === 'transparent') return raw
      return raw === undefined || isHexColor(raw) ? raw : invalid(key)
    }
    function box(defaultWidth?: number, defaultHeight?: number): Box {
      return {
        width: number('width', 1, MAX_LAYOUT_SIZE, defaultWidth),
        height: number('height', 1, MAX_LAYOUT_SIZE, defaultHeight),
        radius: values.get('radius') !== undefined ? number('radius', NUMERIC_FIELDS.Radius.min, NUMERIC_FIELDS.Radius.max) : undefined,
        background: color('background', true),
      }
    }
    function motion(kind: Part, size: Box): Motion | undefined {
      let configured = false
      function read(key: string) {
        const value = values.get(key)
        if (value !== undefined) {
          if (!canAnimate(kind) && !(canUseStates(kind) && ['transition', 'easing'].includes(key))) invalid(key, '仅支持 Image、Cover 和 Shape')
          configured = true
        }
        return value
      }
      function optional(key: string, min: number, max: number) {
        return read(key) === undefined ? undefined : number(key, min, max)
      }
      const originX = optional('originx', -4096, 4096) ?? size.width / 2
      const originY = optional('originy', -4096, 4096) ?? size.height / 2
      const playingRotation = optional('playingrotation', NUMERIC_FIELDS.Rotation.min, NUMERIC_FIELDS.Rotation.max)
      const playingOpacity = optional('playingopacity', NUMERIC_FIELDS.Opacity.min, NUMERIC_FIELDS.Opacity.max)
      const transition = optional('transition', 0, 60000) ?? 0
      const raw = read('easing')?.toLowerCase() ?? 'ease'
      const bindings: MotionBindings = {}
      for (const target of BIND_TARGETS) {
        const keys = bindingKeys(target.name)
        const key = keys.source.toLowerCase()
        const from = keys.from.toLowerCase(), to = keys.to.toLowerCase()
        const start = keys.inputFrom.toLowerCase(), end = keys.inputTo.toLowerCase()
        const sourceName = values.get(key)?.toLowerCase()
        // 编辑器清空键以保留原始行和注释。整组为空时不启用动画。
        if (!sourceName) {
          const extra = [from, to, start, end].find(field => values.get(field))
          if (extra) return invalid(extra, '需要指定 ' + keys.source)
          continue
        }
        read(key)
        const source = sourceNames.find(name => name === sourceName)
        if (!source) return invalid(key, '请使用 ' + sourceNames.join(' 或 '))
        if (!values.get(from) || !values.get(to))
          return invalid(key, '请同时填写 ' + keys.from + ' 和 ' + keys.to)
        const inputFrom = values.get(start) ? number(start, 0, 1) : 0
        const inputTo = values.get(end) ? number(end, 0, 1) : 1
        if (inputFrom === inputTo) return invalid(values.get(end) ? end : start, '输入起点和终点不能相同')
        bindings[target.name] = {
          source, inputFrom, inputTo,
          from: number(from, target.min, target.max),
          to: number(to, target.min, target.max),
        }
      }
      if (!configured) return
      const easing = EASINGS.find(value => value === raw || value.replaceAll('-', '') === raw)
      if (!easing) return invalid('easing', `请使用 ${EASINGS.join('、')}`)
      return { originX, originY, playingRotation, playingOpacity, transition, easing, bindings }
    }
    return { values, invalid, number, numeric, flag, color, box, motion }
  }

  const frame = fields('window')
  const canvas = frame.box()
  const alphaClip = frame.flag('alphaclip', false)
  const group = frame.values.get('group')?.toLowerCase()
  const width = frame.values.get('closedwidth') ? frame.number('closedwidth', 1, canvas.width) : undefined
  const height = frame.values.get('closedheight') ? frame.number('closedheight', 1, canvas.height) : undefined
  if ((width || height) && !group) frame.invalid('group', '收起画布需要指定 Group')
  const fold = group ? { group, width, height } : undefined
  // 先解出父容器的尺寸，同层的绘制顺序仍按配置文件排列。
  const parsed = new Map<string, SkinPart | undefined>()
  const visiting = new Set<string>()
  function resolve(name: string): SkinPart | undefined {
    if (parsed.has(name)) return parsed.get(name)
    visiting.add(name)
    const item = readPart(name)
    visiting.delete(name)
    parsed.set(name, item)
    return item
  }
  function readPart(name: string): SkinPart | undefined {
    const kind = LAYOUT_PARTS.find(part => part === name.split('.')[0])
    const f = fields(name)
    if (!kind) {
      throw new Error(`${f.values.at()} 未知布局区块`)
    }
    if (kind === 'container' && !/^container\.[^.\s]+$/.test(name)) f.invalid('parent', '容器需要名称，例如 [Container.body]')
    if (!f.flag('visible', true)) return
    const owner = f.values.get('parent')
    const parent = parentKey(owner)
    let container: SkinPart | undefined
    if (parent) {
      if (kind === 'surface') f.invalid('parent', '独立表面必须位于根画布')
      if (!sections.has(parent)) f.invalid('parent', '找不到父容器 ' + owner)
      if (visiting.has(parent)) f.invalid('parent', '容器不能循环嵌套')
      if (visiting.size > MAX_CONTAINERS) f.invalid('parent', '容器嵌套过深')
      container = resolve(parent)
      if (!container) return
    }
    const area = container ?? canvas
    const crop = allowsOverflow(container, kind)
    const clip = kind === 'container' ? f.flag('clip', false) : undefined
    const typography = readTypography(f, kind === 'title', warn)
    const text = textPart(kind)
    const width = kind === 'play' ? 48 : kind === 'volume' ? 140 : 36
    const x = f.number('x', crop ? -MAX_LAYOUT_SIZE : 0, area.width, 0)
    const y = f.number('y', crop ? -MAX_LAYOUT_SIZE : 0, area.height, 0)
    const box = kind === 'container' ? f.box() : f.box(text || kind === 'progress' ? area.width - x : width,
      text ? Math.ceil(typography.fontSize * 1.4) : kind === 'progress' ? 6 : kind === 'play' ? width : 36)
    const boundary = parent ? '父容器' : '画布'
    if (box.width <= 0 || (!crop && x + box.width > area.width))
      f.invalid('x', '与宽度超出' + boundary + '，右边界 ' + (x + box.width) + '，' + boundary + '宽 ' + area.width)
    if (!crop && y + box.height > area.height)
      f.invalid('y', '与高度超出' + boundary + '，下边界 ' + (y + box.height) + '，' + boundary + '高 ' + area.height)
    const colors: PartColors = {}
    const configured = PART_DEFINITIONS[kind].colors?.filter(({ key }) => f.values.get(key.toLowerCase()))
    let rows: QueueRows | undefined
    try {
      if (supportsRows(kind)) rows = readQueueRows(f, kind === 'list')
      for (const { key } of configured ?? []) colors[key] = f.color(key.toLowerCase())
    } catch (error) {
      if (!warn || !supportsRows(kind)) throw error
      if (kind === 'list') {
        warn(String(error) + '，已停用此列表')
        return
      }
      rows = undefined
      warn((error instanceof Error ? error.message : String(error)) + '，已使用原始列表行')
    }
    let input: Continuous | undefined
    try { input = readContinuous(kind, f) }
    catch (error) {
      if (!warn) throw error
      warn(String(error) + '，已忽略连续输入')
    }
    const pngKey = (key: string) => f.values.get(key)?.toLowerCase().replace(/\.png$/, '')
    const map = pngKey('positionmap')
    const positionMap = (supportsPositionMap(kind) || input?.mode === 'Map') && isDecoration(map) ? map : undefined
    if (map && !positionMap) {
      const reason = '仅限进度、音量和灰度输入，请选择装饰图 PNG'
      if (!warn) f.invalid('positionmap', reason)
      else warn(`${f.values.at('positionmap')} PositionMap ${reason}`)
    }
    const inline = kind === 'list' || (kind === 'queue' && f.flag('inline', false))
    const hitImage = pngKey('hitmap')
    const rgb = f.values.get('hitcolor')
    let hitMap: Decoration | undefined, hitColor: string | undefined
    if (hitImage || rgb) {
      if (!canHitMap(kind, inline, input)) f.invalid('hitmap', '仅支持按钮和未开启连续输入的 Image、Shape')
      if (!isDecoration(hitImage)) return f.invalid('hitmap', '请指定彩色热区 PNG')
      if (!rgb || !isHexColor(rgb)) return f.invalid('hitcolor', '请指定热区颜色 #RRGGBB')
      hitMap = hitImage
      hitColor = rgb
    }
    const requestedText = f.values.get('textbind')?.toLowerCase()
    const textBind = kind === 'label' ? textSources.find(key => key === requestedText) : undefined
    if (requestedText && !textBind) {
      const reason = kind === 'label' ? '未知文本来源 ' + requestedText : '仅支持 Label'
      if (!warn) f.invalid('textbind', reason)
      else warn(`${f.values.at('textbind')} TextBind ${reason}，已忽略`)
    }
    let localImages: LocalImages | undefined
    for (const { field, key } of imagesFor(kind)) {
      const raw = f.values.get(field.toLowerCase())
      if (!raw) continue
      const image = artworkStem(raw)
      if (!isDecoration(image)) {
        if (!warn) f.invalid(field.toLowerCase(), '请使用装饰图素材')
        else warn(`${f.values.at(field.toLowerCase())} ${field} 图片路径无效，已沿用皮肤默认图`)
        continue
      }
      localImages ??= {}
      localImages[key] = image
    }
    const src = artworkStem(f.values.get('source') ?? '') || undefined
    const hotspot = f.flag('hotspot', false)
    const dynamicClip = f.flag('dynamicclip', false)
    if (dynamicClip && !canDynamicClip(kind)) f.invalid('dynamicclip', '仅支持 Image 装饰图')
    if (hotspot && !canHotspot(kind)) f.invalid('hotspot', '仅支持按钮、进度和音量')
    const source = (kind !== 'toggle' && canHotspot(kind)) || kind === 'visualizer' ? undefined : isDecoration(src) ? src : undefined
    if (PART_DEFINITIONS[kind].requiresImage && !source) f.invalid('source')
    const rotation = f.numeric(NUMERIC_FIELDS.Rotation)
    if ((kind === 'surface' || kind === 'container') && rotation) f.invalid('rotation')
    const spinRPM = f.numeric(NUMERIC_FIELDS.SpinRPM)
    if (spinRPM && (!canAnimate(kind) || Math.abs(spinRPM) < 0.1)) {
      f.invalid('spinrpm', '仅支持 Image、Cover 和 Shape，转速应为 ±0.1–120 或 0')
    }
    const opacity = f.numeric(NUMERIC_FIELDS.Opacity)
    const motion = f.motion(kind, box)
    const states = readStates(kind, f, warn, inline)
    const hiddenByOpacity = !opacity && !motion?.playingOpacity && !motion?.bindings.Opacity && (kind === 'play' || !states?.some(r => r.values.Opacity))
    // 保留暴露属性的零透明度图层供编辑器恢复。播放时仍按隐藏处理。
    const exposed = exposures(f.values, warn)
    if (hiddenByOpacity && (kind === 'play' || !exposed.length)) return
    const target = kind === 'toggle' ? f.values.get('target')?.toLowerCase() ?? name.slice(kind.length + 1) : undefined
    const closedX = f.values.get('closedx')
    const closedY = f.values.get('closedy')
    const sliding = !!(closedX || closedY)
    const group = f.values.get('group')?.toLowerCase() || (sliding ? target : undefined)
    if (target === '') f.invalid('group', '开关需要组名，例如 [Toggle.left]')
    if (group && kind === 'play') f.invalid('group', '播放必须始终可见')
    if (sliding && !group) f.invalid('group', '滑动图层需指定 Group')
    const closed = sliding ? {
      x: closedX ? f.number('closedx', crop ? -MAX_LAYOUT_SIZE : 0, crop ? area.width : area.width - box.width) : x,
      y: closedY ? f.number('closedy', crop ? -MAX_LAYOUT_SIZE : 0, crop ? area.height : area.height - box.height) : y,
    } : undefined
    const groupedImage = kind === 'image' && closed
    const alternate = target || groupedImage ? artworkStem(f.values.get('closedsource') ?? '') : undefined
    const closedSource = isDecoration(alternate) ? alternate : undefined
    if (alternate && !closedSource) f.invalid('closedsource')
    const frameCount = supportsPositionMap(kind) || kind === 'image' ? f.numeric(FRAME_FIELDS.frameCount) : FRAME_FIELDS.frameCount.initial
    if (!Number.isInteger(frameCount)) f.invalid('framecount', '应为整数')
    if (kind === 'image' && frameCount > 1 && !groupedImage) f.invalid('framecount', '需填写 Group 和收起坐标 ClosedX 或 ClosedY')
    const timing = groupedImage && (closedSource || frameCount > 1 ||
      Object.values(FRAME_FIELDS).some(field => f.values.get(field.key.toLowerCase()))) ? {
        frameMs: f.numeric(FRAME_FIELDS.frameMs),
        openDelay: f.numeric(FRAME_FIELDS.openDelay),
        closeDelay: f.numeric(FRAME_FIELDS.closeDelay),
      } : undefined
    if (timing && dynamicClip && frameCount > 1) f.invalid('dynamicclip', '横向帧图不支持动态透明裁切')
    let sounds: SkinPart['sounds']
    for (const field of Object.keys(SOUND_FIELDS) as SoundField[]) {
      const key = field.toLowerCase()
      const sound = f.values.get(key)?.toLowerCase()
      if (!sound) continue
      if (!sound.endsWith('.wav') || !isAssetPath(sound.slice(0, -4))) {
        if (!warn) f.invalid(key, '请指定 assets/ 下的 WAV 文件')
        else warn(f.values.at(key) + ' 音效路径无效')
        continue
      }
      sounds ??= {}
      sounds[field] = sound
    }
    const requested = kind === 'visualizer' ? f.values.get('effect')?.toLowerCase() ?? 'bars' : undefined
    const effect = kind === 'visualizer' ? (Object.keys(VISUALIZERS) as (keyof typeof VISUALIZERS)[]).find(k => k === requested) : undefined
    if (kind === 'visualizer' && !effect) return f.invalid('effect', '请使用 ' + Object.keys(VISUALIZERS).join('、'))
    const local = kind === 'container' && f.flag('localstate', false) ? readLocalConfig(f.values) : undefined
    if (kind === 'container' && !local) {
      for (const key of ['remember', 'initialpage']) {
        if (f.values.get(key)) f.invalid(key, '请先为容器开启 LocalState=1')
      }
    }
    let form: ReturnType<typeof readForm>
    try { form = readForm(kind, f.values) }
    catch (error) {
      if (!warn) throw error
      warn(String(error) + '，已停用此表单控件')
      return
    }
    const page = readPage(f.values, 'page')
    const detail = f.values.get('detailwhen')?.toLowerCase()
    const detailWhen = detail ? (Object.keys(DETAIL_WHEN) as (keyof typeof DETAIL_WHEN)[]).find(k => k === detail) : undefined
    if (detail && !detailWhen) f.invalid('detailwhen', '请使用 Open 或 Closed')
    if (!canHide(kind) && (page || detailWhen)) f.invalid(page ? 'page' : 'detailwhen', '此图层必须始终可见')
    return {
      ...form,
      ...typography, sounds,
      autoOpen: target ? f.flag('autoopen', false) : undefined,
      parent, clip, states, input, hiddenByOpacity, dynamicClip,
      scope: container?.local ? container.key : container?.scope ?? 'window',
      local, page, detailWhen, component: local ? readComponent(f.values) : undefined,
      rows, inline,
      group, target, closed, closedSource, localImages, effect,
      frameCount, ...timing,
      showMute: kind === 'volume' && f.values.get('showmute') ? f.flag('showmute', false) : undefined,
      hitMap, hitColor,
      positionMap, colors: Object.keys(colors).length ? colors : undefined,
      key: name, kind, ...box, x, y, rotation, spinRPM, opacity, motion, source, hotspot,
      textBind, text: f.values.get('text'), color: f.color('color'), bold: f.flag('bold', kind === 'title'),
      zIndex: Math.trunc(f.number('zindex', 0, 999, kind === 'surface' ? 0 : 1)),
    }
  }
  const items: SkinPart[] = []
  for (const name of sections.keys()) {
    if (!isLayerSection(name)) continue
    const item = resolve(name)
    if (item) items.push(item)
  }
  if ((!family || (family !== 'template' && family.current === MAIN_SKIN)) && !items.some(item => item.kind === 'play'))
    throw new Error(`${(sections.get('play') ?? sections.get('window')!).at()} 自由布局需要可见的 [Play]`)
  const layout = { ...canvas, items, local: readLocalConfig(frame.values), alphaClip, fold }
  for (const [key, config] of localConfigs(layout)) {
    if (config.initialPage && !pagesFor(items, key).includes(config.initialPage))
      fields(key).invalid('initialpage', '本组件没有该页面 ' + config.initialPage)
  }
  readInteractions(items, sections, warn, family)
  const lifecycle = readLifecycle(items, sections, warn)
  for (const item of items) {
    if (!item.parent) continue
    const path = ancestors(items, item)
    if (path.length + Number(item.kind === 'container') > MAX_CONTAINERS)
      fields(item.key).invalid('parent', '容器嵌套过深')
    if (item.kind !== 'play') continue
    // 父级可以滑动，但任一端的播放键都不能被更外层的裁切框遮住。
    let left = item.x, top = item.y, right = left + item.width, bottom = top + item.height
    for (const p of path) {
      if (p.page || p.detailWhen || p.visibleWhen || (p.group && !p.closed) ||
          (p.clip && (left < 0 || top < 0 || right > p.width || bottom > p.height)))
        fields(item.key).invalid('parent', '播放必须始终可见')
      left += Math.min(p.x, p.closed?.x ?? p.x)
      top += Math.min(p.y, p.closed?.y ?? p.y)
      right += Math.max(p.x, p.closed?.x ?? p.x)
      bottom += Math.max(p.y, p.closed?.y ?? p.y)
    }
  }
  function checkOpening(key: string, group?: string) {
    if (lifecycle && Object.values(lifecycle).some(a =>
      a.kind !== 'effect' && a.group === group && (a.kind === 'show' || a.open !== false))) return
    if (group && !items.some(p => opensGroup(p, group) && [p, ...ancestors(items, p)].every(a => !a.group || a.closed)))
      fields(key).invalid('group', '缺少开关 [Toggle.' + group + ']')
  }
  for (const item of items) {
    checkOpening(item.key, item.group)
    const group = item.submit?.openGroup
    if (group && !items.some(p => p.group === group)) fields(item.key).invalid('opengroup', '找不到分组 ' + group)
  }
  const surfaces = items.filter(item => item.kind === 'surface')
  if (fold) {
    if (surfaces.length && !alphaClip) frame.invalid('group', '独立表面需开启 AlphaClip 后才能伸缩画布')
    checkOpening('window', fold.group)
    for (const item of items) {
      if (item.parent) continue
      // 同组普通图层只在展开后出现。纯装饰允许从画布边缘探出。
      if (item.group === fold.group && !item.closed) continue
      if (!item.bindings && !item.input && (item.kind === 'shape' || item.kind === 'image')) continue
      const extent = partExtent(item, fold.group)
      if (width && extent.width > width) frame.invalid('closedwidth', `收起后 [${item.key}] 需要至少 ${extent.width} 像素宽`)
      if (height && extent.height > height) frame.invalid('closedheight', `收起后 [${item.key}] 需要至少 ${extent.height} 像素高`)
    }
  }
  if (surfaces.length > 12) throw new Error(`${sections.get(surfaces[12].key)!.at()} 独立表面最多 12 块`)
  if (surfaces.length && !alphaClip) {
    for (const item of items) {
      if (item.closed && !item.parent) fields(item.key).invalid('group', '使用独立表面时滑动图层需开启 AlphaClip')
      if (item.parent) continue
      if (!surfaces.some(s => (!s.group || s.group === item.group) && item.x >= s.x && item.y >= s.y &&
        item.x + item.width <= s.x + s.width && item.y + item.height <= s.y + s.height)) {
        throw new Error(`${sections.get(item.key)!.at()} 必须放在一个独立表面内`)
      }
    }
  }
  // 不信任归档或手写 INI。每次只允许本层及其当前子树，移出容器后自动失效。
  const styles: string[] = []
  for (const item of items) {
    const section = sections.get(item.key)!
    const source = section.get('componentcss')
    if (!source) continue
    const parts = new Map(subtree(items, item).map(p => [p.key, p.key]))
    const css = compileSkinCss(source, message => warn?.(section.at('componentcss') + ' ComponentCss ' + message),
      { parts, instance: styles.length })
    if (css) styles.push(css)
  }
  return { ...layout, split: !alphaClip && surfaces.length > 0, fold, lifecycle,
    ...(styles.length && { componentCss: styles.join('\n') }) }
}
