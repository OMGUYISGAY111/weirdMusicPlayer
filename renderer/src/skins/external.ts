import type { host } from '../bridge/host'
import { DEFAULT_SKIN, isBuiltinSkinId } from './registry'
import { isSkinTarget, MAIN_SKIN } from './types'
import type { ExternalSkinDefinition, ExternalSkinId, Skin, SkinFamily } from './types'
import { DECORATIONS, isAssetPath, type AssetPath, imageFields, layerImage, isHexColor, parseLayout, pngMapSlot } from './layout'
import { compileSkinCss } from './skinCss'
import { BUTTON_ASSETS, TRACK_IMAGES, isArtworkUrl, isGif } from './artwork'

export const ASSET_KEYS = [
  ...BUTTON_ASSETS,
  'background', ...TRACK_IMAGES.map(image => image.key), ...DECORATIONS,
] as const
export type SkinAssets = Partial<Record<typeof ASSET_KEYS[number] | AssetPath, string>>

// 固定用途始终可选；assets/ 下只列出这款皮肤实际提供的图片。
export function assetKeys(assets: Record<string, unknown>): (keyof SkinAssets)[] {
  return [...ASSET_KEYS, ...Object.keys(assets).filter(isAssetPath).sort()]
}

type Scan = Awaited<ReturnType<typeof host.listSkins>>

const COLOR_KEYS = ['Title', 'Artist', 'Icon', 'Accent', 'Overlay', 'OverlayOpacity'] as const
export type SkinColors = Partial<Record<typeof COLOR_KEYS[number], string>>
export const COLOR_VARIABLES = {
  Title: '--mp-skin-title', Artist: '--mp-skin-artist', Icon: '--mp-skin-icon',
  Accent: '--mp-accent', Overlay: '--mp-skin-tint', OverlayOpacity: '--mp-skin-opacity',
} satisfies Record<keyof SkinColors, string>

// 以解析器实际读取的键为准，避免额外维护一份字段名单。
export class IniSection {
  // 包括重复段名和被覆盖的属性。删除整层时保留空行和注释。
  readonly lines: number[] = []
  readonly entries = new Map<string, { key: string; value: string; line: number }>()
  private readonly used = new Set<string>()
  constructor(readonly header: string, readonly line: number) {}
  get(key: string) {
    this.used.add(key)
    return this.entries.get(key)?.value
  }
  at(key?: string) {
    return `第 ${key && this.entries.get(key)?.line || this.line} 行 [${this.header}]`
  }
  unknown() {
    return [...this.entries].filter(([key]) => !this.used.has(key))
  }
}
export type IniSections = Map<string, IniSection>

/** 段名和键忽略大小写，重复段按出现顺序合并。 */
export function readSections(text: string, warn: (message: string) => void, strict = false): IniSections {
  const sections: IniSections = new Map()
  let section: IniSection | undefined
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const lineNo = index + 1
    const line = raw.trim()
    if (!line || /^[;#]/.test(line)) continue
    if (line.startsWith('[')) {
      const header = line.slice(1, -1).trim()
      if (!line.endsWith(']') || !header) {
        warn(`第 ${lineNo} 行 区块名应写成 [名称]`)
        section = undefined
        continue
      }
      const name = header.toLowerCase()
      if (strict && sections.has(name)) warn('重复区块 [' + header + ']')
      section = sections.get(name) ?? new IniSection(header, lineNo)
      section.lines.push(lineNo)
      sections.set(name, section)
      continue
    }
    const split = line.indexOf('=')
    if (!section || split <= 0) {
      warn(`第 ${lineNo} 行 请在区块内填写 属性=值`)
      continue
    }
    const key = line.slice(0, split).trim()
    section.lines.push(lineNo)
    if (strict && section.entries.has(key.toLowerCase())) warn(section.at() + ' 重复属性 ' + key)
    section.entries.set(key.toLowerCase(), { key, value: line.slice(split + 1).trim(), line: lineNo })
  }
  return sections
}

export const externalSkinId = (key: string): ExternalSkinId => `external:${encodeURIComponent(key)}`
export const variantId = (root: ExternalSkinId, key: string): ExternalSkinId =>
  key === MAIN_SKIN ? root : `${root}/${encodeURIComponent(key)}`

export const variantFolder = (parent: string, child: string) => parent + '/variants/' + child
export function variantKey(name: string, options: SkinFamily['options']) {
  const key = name.toLowerCase()
  if (!isSkinTarget(key) || key === MAIN_SKIN || options.some(o => o.value === key)) return
  return key
}
export const VARIANT_NAME_ERROR = '子皮肤 ID 只能使用字母、数字、下划线和短横线，不能重复或使用 main'

export function parseSkinFolders({ folders, warnings }: Scan, previous?: (id: ExternalSkinId) => Skin | undefined) {
  const definitions: ExternalSkinDefinition[] = []
  const issues = [...warnings]
  const seen = new Set<string>()
  function prepare(folder: Scan['folders'][number], parent?: string) {
    const path = parent ? variantFolder(parent, folder.name) : folder.name
    const warn = (message: string) => issues.push(`${path}：${message}`)
    const sections = readSections(folder.ini, warn)
    const skin = sections.get('skin')
    const key = skin?.get('id') || folder.name
    const label = skin?.get('name') || folder.name
    return { folder, path, warn, sections, skin, key, label }
  }

  function parse(entry: ReturnType<typeof prepare>, id: ExternalSkinId, family?: SkinFamily) {
    const { folder, path, warn, sections, skin, label } = entry
    const base = skin?.get('base') || DEFAULT_SKIN
    if (!isBuiltinSkinId(base) || seen.has(id)) {
      const duplicate = seen.has(id)
      warn(`${skin?.at(duplicate ? 'id' : 'base') ?? ''} ${duplicate ? '皮肤 ID 重复' : '未知模板 ' + base}`.trim())
      return
    }
    const assets: SkinAssets = {}
    for (const name of assetKeys(folder.assets)) {
      const url = folder.assets[name]
      if (isArtworkUrl(url)) assets[name] = url
    }
    if (!Object.keys(assets).length && !folder.ini && !folder.css) return
    const colors: SkinColors = {}
    const palette = sections.get('colors')
    for (const key of COLOR_KEYS) {
      const value = palette?.get(key.toLowerCase())
      if (value === undefined) continue
      const opacity = key === 'OverlayOpacity'
      if (opacity ? /^(?:100|[0-9]{1,2})$/.test(value) : isHexColor(value)) {
        colors[key] = opacity ? Number(value) + '%' : value
      } else {
        warn(`${palette!.at(key.toLowerCase())} ${key} 应为${opacity ? ' 0–100 的整数' : ' #RRGGBB 颜色'}，已忽略`)
      }
    }
    const definition: ExternalSkinDefinition = { id, label, base, assets,
      source: { folder: path, css: folder.css ?? '', ini: folder.ini } }
    if (folder.sounds) {
      const sounds = Object.entries(folder.sounds).filter(([key, url]) => key.endsWith('.wav') &&
        isAssetPath(key.slice(0, -4)) && /^skin:\/\/images\/[0-9a-f]{64}\.wav$/.test(url))
      if (sounds.length) definition.source!.sounds = Object.fromEntries(sounds)
    }
    if (family) definition.family = family
    try {
      const layout = parseLayout(sections, warn, family)
      if (layout) {
        definition.layout = layout
        if (layout.alphaClip && isGif(assets.background)) warn('GIF 背景不参与异形裁切，已回退为矩形')
        if (layout.alphaClip && !assets.background) warn('AlphaClip 需要 background.png，已回退为矩形')
        for (const item of layout.items) {
          for (const sound of Object.values(item.sounds ?? {}))
            if (!definition.source?.sounds?.[sound]) warn(item.key + ' 找不到音效 ' + sound)
          if (item.dynamicClip && !layout.alphaClip)
            warn(`${sections.get(item.key)!.at('dynamicclip')} 动态透明裁切需要在 [Window] 开启 AlphaClip=1`)
          for (const field of imageFields()) {
            const key = layerImage(item, field)
            const map = key && pngMapSlot(field)
            if (map && isGif(assets[key])) warn(map[1] + '只支持 PNG，已忽略 ' + key + '.gif')
            if (key && !assets[key]) warn(`${sections.get(item.key)!.at(field.toLowerCase())} 找不到可用的 ${key}.png 或 .gif`)
          }
        }
      }
      for (const [name, section] of sections) {
        if (!layout && name !== 'skin' && name !== 'colors') {
          warn(`${section.at()} 未生效，请检查区块名或补充 [Window]`)
          continue
        }
        if (layout && name !== 'window' && name !== 'skin' && name !== 'colors'
            && !layout.items.some(item => item.key === name)) continue
        for (const [key, field] of section.unknown()) {
          warn(`${section.at(key)} 未知属性 ${field.key}，已忽略`)
        }
      }
    } catch (error) {
      const last = previous?.(id)
      if (last?.kind === 'external' && last.layout) definition.layout = last.layout
      if (family && family.current !== MAIN_SKIN && !definition.layout) {
        warn(String(error) + '，已跳过子皮肤')
        return
      }
      warn(`${error instanceof Error ? error.message : String(error)}，${definition.layout ? '保留上次有效布局' : '已使用基础模板'}`)
    }
    if (folder.css) {
      try {
        definition.css = compileSkinCss(folder.css, warn)
      } catch {
        warn('skin.css 解析失败，已忽略自定义样式')
      }
    }
    if (Object.keys(colors).length) definition.colors = colors
    seen.add(id)
    return definition
  }

  for (const folder of folders) {
    const main = prepare(folder)
    const root = externalSkinId(main.key)
    const options: SkinFamily['options'] = [{ value: MAIN_SKIN, label: '主皮肤' }]
    const children = []
    for (const child of folder.variants ?? []) {
      const entry = prepare(child, folder.name)
      const value = variantKey(entry.key, options)
      if (!value) {
        entry.warn(VARIANT_NAME_ERROR)
        continue
      }
      options.push({ value, label: entry.label })
      children.push({ entry, value })
    }
    const family = children.length ? { root, current: MAIN_SKIN, options } : undefined
    const parent = parse(main, root, family)
    if (!parent) continue
    definitions.push(parent)
    for (const { entry, value } of children) {
      const child = parse(entry, variantId(root, value), { root, current: value, options })
      if (child) definitions.push(child)
      else options.splice(options.findIndex(o => o.value === value), 1)
    }
  }
  return { definitions, issues }
}
