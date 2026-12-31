import type { SkinFamily } from './types'
import { bindingKeys } from './bindings'
import { FONT_FIELDS } from './typography'
import { NUMERIC_FIELDS } from './propertyFields'
import { stateKey } from './states'
import { buttonKeys, isButtonArt, type ArtworkSizes, type ButtonArt } from './artwork'
import { readSections, type IniSections } from './external'
import { allowsOverflow, ancestors, canHaveChildren, groupLayers, canvasBox, parentKey, parentName, partExtent } from './layoutGeometry'
import { isLayerSection, hasTypography, positionMapSlot, imageFields, layerImage, type ImageField, type ImageSlot, PART_DEFINITIONS, PART_NAMES, repeatablePart, MAX_LAYOUT_SIZE, PROGRESS_THUMB, hasSeparateMute, parseLayout, type SkinLayout, type SkinPart } from './layout'

// 起始布局也经过播放器校验，保存的是普通 INI。
const starter = `[Window]
Width=640
Height=144
Radius=18

[Cover]
X=20
Y=20
Width=104
Height=104
Radius=14

[Title]
X=144
Y=26
Width=228
Height=28

[Artist]
X=144
Y=58
Width=220
Height=22

[Previous]
X=380
Y=36

[Play]
X=432
Y=24
Width=60
Height=60

[Next]
X=508
Y=36

[More]
X=580
Y=36

[Progress]
X=144
Y=108
Width=470
Height=8
`
const newline = (text: string) => text.includes('\r\n') ? '\r\n' : '\n'

export function sectionsFor(text: string) {
  return readSections(text, message => { throw new Error(message) })
}

export function startLayout(text: string) {
  if (sectionsFor(text).has('window')) return text
  const eol = newline(text)
  return text + (text ? eol + eol : '') + starter.replaceAll('\n', eol)
}

export function layoutDocument(text: string, family?: SkinFamily) {
  const sections = sectionsFor(text)
  const layout = parseLayout(sections, undefined, family)
  if (!layout) throw new Error('缺少 [Window] 画布。')
  return { text, sections, layout, family }
}
export type LayoutDocument = ReturnType<typeof layoutDocument>
type Changes = Record<string, string | number>

// 普通添加和模板插入都要避开隐藏区块，保留单例控件原有的功能占位。
export function newLayerKey(used: Set<string>, kind: SkinPart['kind'], preferred?: string) {
  if (!repeatablePart(kind)) {
    if (used.has(kind)) throw new Error('已有「' + PART_NAMES[kind] + '」图层，无法重复添加')
    return kind
  }
  if (!preferred && ['cover', 'visualizer', 'effects', 'more', 'play'].includes(kind) && !used.has(kind)) return kind
  if (preferred && !used.has(preferred)) return preferred
  let index = 1
  const prefix = preferred && preferred !== kind && !/^[^.]+\.\d+$/.test(preferred)
    ? preferred.replace(/-\d+$/, '') + '-' : kind + '.'
  while (used.has(prefix + index)) index++
  return prefix + index
}

export function layerPlacement(layout: SkinLayout, selected: SkinPart | undefined, kind: SkinPart['kind'],
  w: number, h: number, fixedSize = false) {
  const container = kind !== 'surface' && selected && canHaveChildren(selected) ? selected : undefined
  const parent = container ?? (selected?.kind === 'surface' ? selected : layout.items.find(p => p.kind === 'surface'))
  const area = parent ?? layout
  if (fixedSize && (w > area.width || h > area.height))
    throw new Error(`组件需要 ${w} × ${h}，请选择更大的容器或画布`)
  const width = Math.min(area.width, w)
  const height = Math.min(area.height, h)
  const fields: Changes = {
    X: (container ? 0 : parent?.x ?? 0) + Math.floor((area.width - width) / 2),
    Y: (container ? 0 : parent?.y ?? 0) + Math.floor((area.height - height) / 2), Width: width, Height: height,
  }
  if (container) fields.Parent = parentName(container.key)
  if (kind === 'surface' && !parent) Object.assign(fields, { X: 0, Y: 0, Width: layout.width, Height: layout.height })
  return fields
}

export function appendSection(text: string, name: string, changes: Changes) {
  const eol = newline(text)
  const lines = Object.entries(changes).map(([key, value]) => key + '=' + value)
  return text + eol + '[' + name + ']' + eol + lines.join(eol) + eol
}

// 只覆盖实际生效的那一行。未编辑的区块、注释、缩进、大小写、BOM 和换行保持原样。
export function editSection(doc: { text: string; sections: IniSections }, name: string, changes: Record<string, string | number | null>) {
  const section = doc.sections.get(name)
  if (!section) {
    const values = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== null)) as Changes
    return Object.keys(values).length ? appendSection(doc.text, name, values) : doc.text
  }
  const lines = doc.text.split(/(?<=\n)/)
  patchLines(lines, section, changes, newline(doc.text))
  return lines.join('')
}

// 隐藏层不在 layout.items 内，按原始 Parent 建树，包含折叠或隐藏的所有后代。
export function removeLayers(doc: LayoutDocument, selection: string[]) {
  const children = new Map<string, string[]>()
  for (const [key, section] of doc.sections) {
    const parent = parentKey(section.entries.get('parent')?.value)
    if (!parent || !isLayerSection(key)) continue
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent)!.push(key)
  }
  const keys = new Set(selection.filter(key => isLayerSection(key) && doc.sections.has(key)))
  const lines = doc.text.split(/(?<=\n)/)
  for (const key of keys) {
    for (const child of children.get(key) ?? []) keys.add(child)
    for (const n of doc.sections.get(key)!.lines)
      lines[n - 1] = n === 1 && lines[0].startsWith('\uFEFF') ? '\uFEFF' : ''
  }
  return { text: lines.join(''), count: keys.size }
}

function patchLines(lines: string[], section: NonNullable<ReturnType<IniSections['get']>>,
  changes: Record<string, string | number | null>, eol: string) {
  const added = []
  for (const [key, value] of Object.entries(changes)) {
    const entry = section.entries.get(key.toLowerCase())
    if (value === null) {
      if (entry) lines[entry.line - 1] = ''
    } else if (entry) {
      const index = entry.line - 1
      const line = lines[index]
      const prefix = line.match(/^[^=]*=[ \t]*/)![0]
      lines[index] = prefix + value + (line.slice(prefix.length).match(/\s*$/)?.[0] ?? '')
    } else added.push(key + '=' + value)
  }
  if (!added.length) return
  const index = section.line - 1
  if (!lines[index].endsWith('\n')) lines[index] += eol
  lines.splice(index + 1, 0, added.join(eol) + eol)
}

export type Handle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
function snapEdge(value: number, delta: number, step: number, min: number, max: number) {
  // 步长为 0 时保留参考线给出的精确位置，例如奇数宽度的中心。
  return delta ? Math.min(max, Math.max(min, step ? Math.round((value + delta) / step) * step : value + delta)) : value
}

// 画布没有父容器。保持各图层的设计坐标，缩小到最外侧控件就停下。
export function dragCanvas(doc: LayoutDocument, handle: Handle, dx: number, dy: number, step: number) {
  const { width, height, items, fold } = doc.layout
  const bounds = items.filter(p => !p.parent).map(p => partExtent(p))
  const minWidth = Math.max(fold?.width ?? 0, ...bounds.map(p => p.width))
  const minHeight = Math.max(fold?.height ?? 0, ...bounds.map(p => p.height))
  const w = snapEdge(width, handle.includes('w') ? -dx : handle.includes('e') ? dx : 0, step, minWidth, MAX_LAYOUT_SIZE)
  const h = snapEdge(height, handle.includes('n') ? -dy : handle.includes('s') ? dy : 0, step, minHeight, MAX_LAYOUT_SIZE)
  const changes: Changes = {}
  if (width !== w) changes.Width = w
  if (height !== h) changes.Height = h
  return editSection(doc, 'window', changes)
}

export function dragBox(canvas: SkinLayout, item: SkinPart, handle: Handle, dx: number, dy: number, step: number, stretch = false) {
  const snap = (value: number, delta: number, min: number, max: number) =>
    snapEdge(value, delta, step, min, max)
  const { x, y, width, height } = item
  const parent = item.parent ? canvas.items.find(p => p.key === item.parent) : undefined
  const area = parent ?? canvas
  const crop = allowsOverflow(parent, item.kind)
  const minX = crop ? -width : 0, minY = crop ? -height : 0
  if (handle === 'move') {
    return { x: snap(x, dx, minX, crop ? area.width : area.width - width),
      y: snap(y, dy, minY, crop ? area.height : area.height - height), width, height }
  }
  const children = !(stretch && item.kind === 'container') && canHaveChildren(item) && !item.clip
    ? canvas.items.filter(p => p.parent === item.key).map(p => partExtent(p)) : []
  const minW = Math.max(1, ...children.map(p => p.width))
  const minH = Math.max(1, ...children.map(p => p.height))
  const left = handle.includes('w') ? snap(x, dx, crop ? x + width - MAX_LAYOUT_SIZE : 0, x + width - minW) : x
  const top = handle.includes('n') ? snap(y, dy, crop ? y + height - MAX_LAYOUT_SIZE : 0, y + height - minH) : y
  const right = handle.includes('e') ? snap(x + width, dx, x + minW, crop ? x + MAX_LAYOUT_SIZE : area.width) : x + width
  const bottom = handle.includes('s') ? snap(y + height, dy, y + minH, crop ? y + MAX_LAYOUT_SIZE : area.height) : y + height
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function canReparent(items: SkinPart[], moving: SkinPart[], target?: SkinPart) {
  if (!moving.length || moving.some(p => p.kind === 'surface')) return false
  return !target || (canHaveChildren(target) && !moving.includes(target) &&
    !ancestors(items, target).some(p => moving.includes(p)))
}

// 换父级时尽量保持在画布上的位置，抽屉两端一起换算。最终仍由 parseLayout 校验。
export function reparent(doc: LayoutDocument, selection: SkinPart | SkinPart[], parent?: SkinPart) {
  const moving = Array.isArray(selection) ? selection : [selection]
  const { items } = doc.layout
  if (!canReparent(items, moving, parent)) return doc.text
  // 已选父层负责移动整个子树，子层的局部坐标不需要再次修改。
  const roots = moving.filter(p => !ancestors(items, p).some(a => moving.includes(a)))
  if (roots.every(p => p.parent === parent?.key)) return doc.text
  const area = parent ?? doc.layout
  const origin = parent ? canvasBox(items, parent) : { x: 0, y: 0 }
  const boxes = roots.map(p => canvasBox(items, p))
  function offset(axis: 'x' | 'y', size: 'width' | 'height') {
    const start = Math.min(...boxes.map(b => b[axis]))
    const end = Math.max(...boxes.map(b => b[axis] + b[size]))
    if (end - start > area[size] + 1e-7) {
      if (parent?.clip && roots.every(p => allowsOverflow(parent, p.kind)))
        return Math.max(area[size] - end, Math.min(-origin[axis], -start))
      throw Error('所选图层超出目标范围，请扩大目标或分开拖入。')
    }
    // 同一批图层使用相同的平移量，贴边时保持相对间距。
    return Math.max(-start, Math.min(-origin[axis], area[size] - end))
  }
  const dx = offset('x', 'width'), dy = offset('y', 'height')
  const patches = new Map<SkinPart, Changes>()
  roots.forEach((item, i) => {
    const box = boxes[i]
    const patch: Changes = { Parent: parentName(parent?.key),
      X: +(box.x + dx).toFixed(4), Y: +(box.y + dy).toFixed(4), Width: item.width }
    if (item.closed) {
      const entries = doc.sections.get(item.key)!.entries
      for (const axis of ['x', 'y'] as const) {
        if (!entries.get('closed' + axis)?.value) continue
        const size = axis === 'x' ? 'width' : 'height'
        const crop = allowsOverflow(parent, item.kind)
        const value = box[axis] - item[axis] + item.closed[axis] - origin[axis]
        patch[axis === 'x' ? 'ClosedX' : 'ClosedY'] = +Math.min(crop ? area[size] : area[size] - item[size],
          Math.max(crop ? -item[size] : 0, value)).toFixed(4)
      }
    }
    patches.set(item, patch)
  })
  return patchLayers(doc, patches)
}

// 从原文一次计算整个子树。先缩放两端再相减，贴边的相邻图层共享同一个边界。
function stretchContainer(doc: LayoutDocument, root: SkinPart, rootChanges: Changes, width: number, height: number) {
  const groups = groupLayers(doc.layout.items, p => p)
  const patches = new Map([[root, rootChanges]])
  const round = (value: number) => Math.round(value * 1024) / 1024
  const font = FONT_FIELDS.find(f => f.name === 'fontSize')!
  function resize(part: SkinPart, w: number, h: number) {
    const sx = w / part.width, sy = h / part.height
    const patch = patches.get(part)!
    const entries = doc.sections.get(part.key)!.entries
    const ratio = Math.min(sx, sy)
    if (part.radius !== undefined && ratio !== 1)
      patch.Radius = Math.min(NUMERIC_FIELDS.Radius.max, round(part.radius * ratio))
    if (hasTypography(part) && sy !== 1)
      patch.FontSize = Math.min(font.max!, Math.max(font.min!, round(part.fontSize * sy)))
    for (const [axis, scale] of [['X', sx], ['Y', sy]] as const) {
      if (scale === 1) continue
      const offset = axis === 'X' ? 'OffsetX' : 'OffsetY'
      const keys = bindingKeys(offset)
      for (const key of ['Origin' + axis, keys.from, keys.to, ...(part.states ?? []).map(s => stateKey(s.index, offset))]) {
        const value = entries.get(key.toLowerCase())?.value
        if (value) patch[key] = round(Number(value) * scale)
      }
    }
    for (const child of groups.get(part.key) ?? []) {
      const changes: Changes = {}
      const crop = allowsOverflow(part, child.kind)
      for (const [axis, size, scale, edge, closed] of [
        ['x', 'width', sx, w, 'ClosedX'], ['y', 'height', sy, h, 'ClosedY'],
      ] as const) {
        if (scale === 1) continue
        const start = round(child[axis] * scale)
        const end = round((child[axis] + child[size]) * scale)
        const length = Math.max(1, end - start)
        const extent = crop ? length : Math.min(edge, length)
        changes[size] = extent
        const limit = (v: number) => Math.min(crop ? edge : edge - extent, v)
        changes[axis] = limit(start)
        if (child.closed && doc.sections.get(child.key)!.entries.get(closed.toLowerCase())?.value)
          changes[closed] = limit(round(child.closed[axis] * scale))
      }
      patches.set(child, changes)
      resize(child, Number(changes.width ?? child.width), Number(changes.height ?? child.height))
    }
  }
  resize(root, width, height)
  return patchLayers(doc, patches)
}

function patchLayers(doc: LayoutDocument, patches: Map<SkinPart, Changes>) {
  // 按区块逆序插入缺省键，避免新增行使后续区块的行号错位。
  const lines = doc.text.split(/(?<=\n)/)
  const eol = newline(doc.text)
  const edits = [...patches].map(([p, changes]) => ({ section: doc.sections.get(p.key)!, changes }))
  for (const { section, changes } of edits.sort((a, b) => b.section.line - a.section.line))
    patchLines(lines, section, changes, eol)
  return lines.join('')
}

export function placePart(doc: LayoutDocument, item: SkinPart, box: ReturnType<typeof dragBox>, stretch = false) {
  const changes: Changes = {}
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (Math.abs(box[key] - item[key]) > 1e-7) changes[key] = +box[key].toFixed(4)
  }
  // 省略宽度的文字和进度默认占满剩余空间。平移时固定原宽度。
  if (changes.x !== undefined && changes.width === undefined && !doc.sections.get(item.key)?.entries.has('width'))
    changes.width = item.width
  if (stretch && item.kind === 'container' && (box.width !== item.width || box.height !== item.height) &&
    box.width >= 1 && box.height >= 1) return stretchContainer(doc, item, changes, box.width, box.height)
  return editSection(doc, item.key, changes)
}

export type Slot = ImageSlot[0]
export function isImageField(slot: Slot): slot is ImageField {
  return imageFields().some(field => field === slot)
}
export function slotAsset(slot: Slot, item?: SkinPart) {
  return isImageField(slot) ? layerImage(item, slot) : slot
}
function button(name: ButtonArt, label: string): ImageSlot[] {
  const keys = buttonKeys(name)
  return [[keys.normal, label + ' · 常态'], [keys.hover, label + ' · 悬停'], [keys.pressed, label + ' · 按下']]
}
export function imageSlots(layout: SkinLayout, item?: SkinPart): ImageSlot[] {
  if (!item) return layout.split ? [] : [['background', '画布背景']]
  if (item.inline) return []
  const { kind } = item
  const slots = [...(PART_DEFINITIONS[kind].images ?? [])]
  if (item.input?.mode === 'Map') slots.push(positionMapSlot)
  if (item.hotspot) return slots.filter(([field]) => field === 'positionMap')
  if (kind === 'play') return [...button('play', '播放'), ...button('pause', '暂停')]
  if (kind === 'volume' || kind === 'mute') {
    if (kind === 'mute' || !hasSeparateMute(layout)) slots.push(...button('volume', '音量'), ...button('mute', '静音'))
  } else if (isButtonArt(kind)) slots.push(...button(kind, '按钮'))
  return slots
}

// 按正式播放的设计倍率估算，编辑器缩放和临时窗口限宽不影响结果。
export function checkArtwork(layout: SkinLayout, sizes: ArtworkSizes, factor: number, dpr: number) {
  function allSlots(item?: SkinPart) {
    const slots = imageSlots(layout, item)
    for (const rule of item?.states ?? []) {
      if (rule.values.Source) slots.push([stateKey(rule.index, 'Source'), '状态图片'])
    }
    return slots
  }
  return [undefined, ...layout.items].flatMap(item => allSlots(item).flatMap(([slot]) => {
    const key = slotAsset(slot, item)
    if (slot === 'closedSource' && key === item?.source) return []
    const image = key && sizes[key]
    if (!image || !key || (item?.source && key === 'cover-mask')) return []
    const box = item ?? layout
    let width = box.width * factor, height = box.height * factor
    if (key === 'volume-thumb') width = height
    else if (slot !== 'positionMap' && key !== 'volume-track' && (item?.kind === 'volume' || item?.kind === 'mute')) width = Math.min(width, height)
    if (key === 'progress-thumb') width = height = Math.max(PROGRESS_THUMB.min, Math.min(width, height) * PROGRESS_THUMB.ratio)
    if (key === 'background' || key === 'progress-thumb' || (slot !== 'positionMap' && item && isButtonArt(item.kind))) {
      const fit = key === 'background' ? Math.max : Math.min
      const scale = fit(width / image.width, height / image.height)
      width = image.width * scale
      height = image.height * scale
    }
    const w = Math.ceil(width * dpr - 1e-6), h = Math.ceil(height * dpr - 1e-6)
    return [{ layer: item?.key ?? 'window', key, image, w, h, low: image.width < w || image.height < h }]
  }))
}
