import { skinTarget } from '../interactions'
import { MAIN_SKIN } from '../types'
import { exposures } from '../components'
import { imageDefault } from './componentParts'
import { artVariable, compileSkinCss, mapCssArt } from '../skinCss'
import { artworkFile, artworkStem, decodeArtwork, gifData, inlineArtwork, isGif } from '../artwork'
import { DECORATIONS, isDecoration, type Decoration, imageFields, layerImage, MAX_LAYOUT_SIZE, parseLayout, type SkinPart } from '../layout'
import { appendSection, layerPlacement, newLayerKey, sectionsFor, type LayoutDocument } from '../layoutEdit'
import { parentName, subtree } from '../layoutGeometry'
import { readSections, type IniSections, type SkinAssets } from '../external'
import type { ComponentPackage } from '@/bridge/host'
import meter from './templates/meter.ini?raw'
import cursor from './templates/cursor.ini?raw'
import track from './templates/track.ini?raw'
import pulse from './templates/pulse.ini?raw'
import covers from './templates/covers.ini?raw'
import directory from './templates/directory.ini?raw'
import pages from './templates/pages.ini?raw'
import search from './templates/search.ini?raw'
import linked from './templates/linked.ini?raw'
import retro from './templates/retro.ini?raw'
import queue from './templates/queue.ini?raw'
import lights from './templates/lights.ini?raw'

export const COMPONENT_TEMPLATES = [
  { name: '机械音量表', ini: meter, tip: '单击静音，滚轮调音量。' },
  { name: '进度游标', ini: cursor, tip: '随播放进度从左向右移动。' },
  { name: '曲目信息卡', ini: track, tip: '显示标题、歌手、播放状态和队列来源歌单。' },
  { name: '双行歌单', ini: queue, tip: '单击选中，双击播放。可重复放置，分别设置列表外观。' },
  { name: '复古歌曲列表', ini: retro, tip: '单击选中，双击播放。跟随队列定位当前歌曲。' },
  { name: '横向封面列表', ini: covers, tip: '横向滚动封面。可切换为指定歌单。' },
  { name: '歌单目录', ini: directory, tip: '点击进入歌单，右侧按钮直接播放。' },
  { name: '三页播放器', ini: pages, tip: '切换封面、歌曲信息和歌单。点时间详情展开或收起，封面页可切换可视化效果。' },
  { name: '双栏歌单', ini: linked, tip: '左栏浏览，右栏选中歌曲。独立播放键开始播放，每份组件单独记住选择。' },
  { name: '搜索与下载', ini: search, tip: '按站点搜索，播放或选择歌单加入，下载按钮显示当前歌曲的任务状态。' },
  { name: '节拍灯', ini: pulse, tip: '点模拟播放，观察频段和节拍推动灯光。' },
  { name: '分段音量灯', ini: lights, tip: '每段对应 20% 音量。' },
]
export type SavedTemplate = { name: string; ini: string; category?: string; pictures?: SkinAssets; pack?: ComponentPackage }
export const TEMPLATE_STORAGE = 'music-player.component-templates'

export function readTemplates(raw: string | null): SavedTemplate[] {
  if (raw === null) return []
  const saved = JSON.parse(raw)
  // 本机旧存档只允许内嵌的图片，迁移时不能加载外部 URL 或信任伪造的磁盘记录。
  if (!Array.isArray(saved) || !saved.every(t => typeof t?.name === 'string' && t.name.trim() &&
    typeof t.ini === 'string' && !Object.hasOwn(t, 'pack') &&
    (t.category === undefined || typeof t.category === 'string') &&
    (t.pictures === undefined || (t.pictures && typeof t.pictures === 'object' && !Array.isArray(t.pictures) &&
      Object.values(t.pictures).every(inlineArtwork)))))
    throw new Error('本机组件模板格式错误')
  return saved
}

// 在临时画布上走正式校验。模板只有一个根，不能声明画布或控制其他抽屉。
export function parseTemplate(ini: string, strict = false) {
  const reject = (message: string): never => { throw Error(message) }
  const sections = strict ? readSections(ini, reject, true) : sectionsFor(ini)
  const frame = sectionsFor(`[Window]\nWidth=${MAX_LAYOUT_SIZE}\nHeight=${MAX_LAYOUT_SIZE}`)
  for (const [key, section] of sections) {
    if (frame.has(key) || key === 'skin' || key === 'colors') throw new Error('组件不能包含 [' + key + ']')
    frame.set(key, section)
  }
  const layout = parseLayout(frame, strict ? reject : undefined, 'template')!
  const { items } = layout
  const roots = items.filter(p => !p.parent)
  if (items.length !== sections.size || roots.length !== 1) throw new Error('组件需要一个可见的根图层')
  if (items.some(p => p.group || p.target || p.kind === 'surface')) throw new Error('组件暂不支持抽屉和独立表面')
  const images = new Set(items.flatMap(p => imageFields().map(field => layerImage(p, field))).filter(key => key !== undefined))
  if (layout.componentCss) mapCssArt(layout.componentCss, key => {
    if (isDecoration(key)) images.add(key)
    return undefined
  })
  // 有覆盖图的实例再次保存时，仍要保留恢复默认所需的素材。
  for (const section of sections.values()) {
    const entries = exposures(section)
    for (const field of imageFields()) {
      const initial = imageDefault(entries, field)
      if (isDecoration(initial)) images.add(initial)
    }
  }
  if (strict) {
    for (const section of sections.values()) {
      for (const [key, field] of section.unknown()) reject(section.at(key) + ' 不兼容属性 ' + field.key)
    }
  }
  const root = roots[0]
  return { sections, items, root, images, layout: { ...layout, width: root.width, height: root.height, items } }
}

type Template = ReturnType<typeof parseTemplate>

// 复制有效键，避免重新枚举每种图层的专属属性。尺寸固定为来源布局解析出的值。
function layerFields(sections: IniSections, part: SkinPart) {
  const fields: Record<string, string | number> = Object.create(null)
  for (const [key, entry] of sections.get(part.key)!.entries) {
    if (!['x', 'y', 'width', 'height', 'parent'].includes(key)) fields[entry.key] = entry.value
  }
  return { ...fields, X: part.x, Y: part.y, Width: part.width, Height: part.height, Parent: parentName(part.parent) }
}

export function captureTemplate(doc: LayoutDocument, root: SkinPart, css?: string) {
  let ini = ''
  const members = subtree(doc.layout.items, root)
  for (const part of members) {
    const fields = layerFields(doc.sections, part)
    if (part.key === root.key) {
      Object.assign(fields, { X: 0, Y: 0, Parent: '' })
      const key = doc.sections.get(part.key)!.entries.get('componentcss')?.key ?? 'ComponentCss'
      const props: Record<string, string | number> = fields
      const source = [props[key], css].filter(Boolean).join('\n')
      if (source) {
        const parts = new Map(members.map(p => [p.key, p.key]))
        const style = compileSkinCss(source, () => {}, { parts })
        if (style) props[key] = style
        else delete props[key]
      }
    }
    ini = appendSection(ini, part.key, fields)
  }
  parseTemplate(ini)
  return ini
}

// 皮肤协议地址只在本次扫描中有效。本机组件保存图片数据，不持有源皮肤路径。
export async function packageImages(template: Template, assets: SkinAssets) {
  const pictures: SkinAssets = {}
  for (const key of template.images) {
    const url = assets[key]
    if (!url) throw Error('找不到 ' + key + '.png 或 .gif')
    if (inlineArtwork(url)) pictures[key] = url
    else if (isGif(url)) pictures[key] = await gifData(url)
    else {
      const image = await decodeArtwork(url, true)
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d')!.drawImage(image, 0, 0)
      pictures[key] = canvas.toDataURL('image/png')
    }
  }
  return pictures
}

export function reservedImage(doc: LayoutDocument, css: string | undefined, id: string, layer?: string, slot?: string) {
  return css?.includes(artVariable(id)) || doc.layout.componentCss?.includes(artVariable(id)) || [...doc.sections].some(([key, section]) => {
    const defaults = exposures(section)
    return imageFields().some(field => imageDefault(defaults, field) === id ||
      ((key !== layer || field !== slot) && artworkStem(section.entries.get(field.toLowerCase())?.value ?? '') === id))
  })
}

// 先复用旧皮肤的空位，再自动扩展到独立目录。已存在的文件、隐藏图层和组件默认图都不能覆盖。
export function nextDecoration(assets: SkinAssets, additions: SkinAssets, reserved: (key: string) => boolean): Decoration {
  for (let i = 0; ; i++) {
    const key: Decoration = i < DECORATIONS.length ? DECORATIONS[i] : `assets/art-${i + 1}`
    if (!assets[key] && !additions[key] && !reserved(key)) return key
  }
}

export function insertTemplate(doc: LayoutDocument, current: SkinPart | undefined, assets: SkinAssets, template: Template,
  pictures?: SkinAssets, css?: string) {
  const { root, items, sections, images } = template
  const steps = items.flatMap(part => Object.values(part.bindings ?? {}).flat())
  for (const step of steps) {
    const target = skinTarget(step)
    if (!target || doc.family?.options.some(o => o.value === target)) continue
    throw Error(target === MAIN_SKIN ? '组件需要返回主皮肤，请插入有子皮肤的皮肤包。' : '当前皮肤包缺少组件需要的子皮肤 ' + target)
  }
  const additions: SkinAssets = {}
  const remap = new Map<string, string>()
  for (const image of images) {
    if (!pictures) {
      if (!assets[image]) throw new Error('请先为当前皮肤准备 ' + image + '.png 或 .gif')
      continue
    }
    const data = pictures[image]
    if (!inlineArtwork(data)) throw Error('组件素材缺失或无效')
    const key = nextDecoration(assets, additions, k => reservedImage(doc, css, k))
    additions[key] = data
    remap.set(image, key)
  }
  const placement = layerPlacement(doc.layout, current, root.kind, root.width, root.height, true)
  const used = new Set(doc.sections.keys())
  const keys = new Map<string, string>()
  for (const part of items) {
    const key = newLayerKey(used, part.kind, part.key)
    used.add(key)
    keys.set(part.key, key)
  }
  let text = doc.text
  for (const part of items) {
    const fields = layerFields(sections, part)
    const style = sections.get(part.key)!.entries.get('componentcss')
    if (style) {
      const scoped = compileSkinCss(style.value, () => {}, { parts: keys })
      Object.assign(fields, { [style.key]: mapCssArt(scoped, key => remap.get(key)) })
    }
    if (remap.size) {
      const defaults = exposures(sections.get(part.key)!)
      const patch: Record<string, string | number> = fields
      for (const field of imageFields()) {
        const key = sections.get(part.key)!.entries.get(field.toLowerCase())?.key
        const image = layerImage(part, field)
        if (key && image) patch[key] = artworkFile(remap.get(image)!, pictures?.[image])
        const initial = imageDefault(defaults, field)
        if (isDecoration(initial) && remap.has(initial)) {
          const entry = defaults.find(e => e[0].toLowerCase() === field.toLowerCase())!
          entry[2] = artworkFile(remap.get(initial)!, pictures?.[initial])
        }
      }
      if (defaults.length) patch[sections.get(part.key)!.entries.get('expose')!.key] = JSON.stringify(defaults)
    }
    if (part === root) {
      Object.assign(fields, placement)
      if (root.kind === 'container' && !sections.get(root.key)!.entries.has('localstate')) Object.assign(fields, { LocalState: 1 })
    } else fields.Parent = parentName(keys.get(part.parent!))
    text = appendSection(text, keys.get(part.key)!, fields)
  }
  return { text, key: keys.get(root.key)!, additions }
}
