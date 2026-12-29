import type { ComponentManifest, ComponentPackage } from '@/bridge/host'
import type { FeatureMap } from '@/features/registry'
import { exposures } from '../components'
import { imageFields, isDecoration, layerImage, repeatablePart, type SkinPart } from '../layout'
import { canvasBox } from '../layoutGeometry'
import { artworkStem, decodeArtwork, inlineArtwork, isGif } from '../artwork'
import type { SkinAssets } from '../external'
import { capabilities, instanceFields, overrideFields } from './componentParts'
import { packageImages, parseTemplate, type SavedTemplate } from './componentTemplates'

export function componentId() {
  return 'local.' + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
}

export function compareVersions(a: string, b: string) {
  const other = b.split('.').map(Number)
  return a.split('.').map(Number).reduce((diff, n, i) => diff || n - other[i], 0)
}

// 旧皮肤可以忽略不认识的字段，分享时不能丢掉效果后仍然声称兼容。
function inspectIni(ini: string, entries: FeatureMap) {
  if (/\0|\r(?!\n)|<\s*script\b|(?:javascript|vbscript)\s*:/i.test(ini)) throw Error('组件只能包含声明式 INI。')
  const template = parseTemplate(ini, true)
  const { layout, sections, root, items } = template
  const warnings = new Set<string>()
  const doc = { layout, sections, text: ini, family: undefined }
  const fields = instanceFields(doc, root).fields
  let count = 0
  for (const item of items) {
    const section = sections.get(item.key)!
    if (item !== root && item.component) throw Error('组件包不能引用或嵌套其他组件。')
    if (/[\[\]\r\n]/.test(item.key)) throw Error('图层名称无效。')
    const exposed = exposures(section)
    if (new Set(exposed.map(e => e[0].toLowerCase())).size !== exposed.length ||
      exposed.some(e => !e[1].trim())) throw Error(section.at() + ' 重复的属性或空名称。')
    count += exposed.length
    for (const field of imageFields()) {
      const raw = section.entries.get(field.toLowerCase())?.value
      if (raw && !layerImage(item, field)) throw Error(section.at() + ' 无效或不支持的图片引用 ' + raw)
    }
    if (item.fontFamily) warnings.add('本机字体 ' + item.fontFamily + '，未安装时使用默认字体。')
    if (item.rows?.collection?.playlistId) warnings.add('绑定了本机歌单，换设备后可能需要重新选择。')
    if (!repeatablePart(item.kind)) warnings.add('[' + item.key + '] 为单例，目标皮肤已有时不能重复插入。')
  }
  if (fields.length !== count || (count && !root.component)) throw Error('存在未支持的对外属性或缺少组件声明。')
  if (fields.length) {
    for (const field of fields) {
      if (field.type === 'image' && field.initial && !isDecoration(artworkStem(field.initial)))
        throw Error('无效的默认图片 ' + field.initial)
    }
    parseTemplate(overrideFields(doc, fields), true)
  }
  const info = capabilities(items, entries)
  const provides = root.component?.provides ?? []
  for (const id of provides) if (!info.provides.has(id)) throw Error('内部图层无法提供声明的能力 ' + id)
  return { template, fields, warnings: [...warnings], info, provides }
}

export function inspectPackage(pack: ComponentPackage, entries: FeatureMap) {
  const { manifest, ini, pictures } = pack
  if (manifest.formatVersion !== 1 || !pictures) throw Error('不兼容或不完整的组件包。')
  const check = inspectIni(ini, entries)
  const { template, info, provides } = check
  for (const key of template.images) {
    if (!inlineArtwork(pictures[key])) throw Error('缺少图片 ' + key)
    if (isGif(pictures[key]) && template.items.some(p => p.positionMap === key)) throw Error('灰度位置图需要 PNG')
  }
  for (const key of Object.keys(pictures))
    if (!isDecoration(key) || !template.images.has(key)) throw Error('组件包含未使用的素材 ' + key)
  const requires = [...new Set([...info.requires, ...(manifest.requires ?? [])])]
  for (const key of requires) {
    if (!Object.hasOwn(entries, key) || !entries[key as keyof FeatureMap]) throw Error('当前播放器缺少能力 ' + key)
  }
  if (manifest.provides && (manifest.provides.length !== provides.length ||
      manifest.provides.some(id => !provides.includes(id)))) throw Error('组件包与布局的能力声明不一致。')
  return { ...check, requires }
}

// 只绘制组件自带的内容。预览图不带当前歌曲、队列或用户的封面。
async function thumbnail(items: SkinPart[], root: SkinPart, pictures: SkinAssets) {
  const canvas = document.createElement('canvas')
  const scale = Math.min(280 / root.width, 160 / root.height)
  canvas.width = Math.ceil(root.width * scale)
  canvas.height = Math.ceil(root.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  for (const part of [...items].sort((a, b) => a.zIndex - b.zIndex)) {
    const { x, y, width, height } = canvasBox(items, part)
    ctx.save()
    ctx.translate(x - root.x, y - root.y)
    ctx.globalAlpha = part.opacity
    ctx.beginPath()
    ctx.roundRect(0, 0, width, height, part.radius ?? 0)
    ctx.clip()
    if (part.background) {
      ctx.fillStyle = part.background
      ctx.fillRect(0, 0, width, height)
    }
    if (part.source && pictures[part.source]) {
      const image = await decodeArtwork(pictures[part.source]!)
      ctx.drawImage(image, 0, 0, width, height)
    } else if (part.text) {
      ctx.fillStyle = part.color ?? '#666'
      ctx.font = part.fontSize + 'px sans-serif'
      ctx.textBaseline = 'middle'
      ctx.fillText(part.text, 0, height / 2, width)
    }
    ctx.restore()
  }
  return canvas.toDataURL('image/png')
}

export async function makePackage(saved: SavedTemplate, assets: SkinAssets, entries: FeatureMap, id = componentId()) {
  const { template, info, provides } = inspectIni(saved.ini, entries)
  const pictures = await packageImages(template, saved.pictures ?? assets)
  const manifest: ComponentManifest = {
    formatVersion: 1, id, version: '1.0.0', name: saved.name, category: saved.category || '未分类',
    author: '', description: '', license: '', requires: info.requires, provides,
  }
  const pack: ComponentPackage = {
    manifest, ini: saved.ini, pictures: pictures as Record<string, string>,
    preview: await thumbnail(template.items, template.root, pictures),
  }
  inspectPackage(pack, entries)
  return pack
}
