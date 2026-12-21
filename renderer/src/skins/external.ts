import type { host } from '../bridge/host'
import { DEFAULT_SKIN, isBuiltinSkinId } from './registry'
import type { ExternalSkinDefinition, ExternalSkinId, Skin } from './types'
import { DECORATIONS, imageFields, layerImage, isHexColor, parseLayout } from './layout'
import { compileSkinCss } from './skinCss'
import { BUTTON_ASSETS } from './artwork'

export const ASSET_KEYS = [
  ...BUTTON_ASSETS,
  'background', 'cover-mask', 'volume-track', 'volume-thumb', 'progress-track', 'progress-fill', 'progress-thumb', ...DECORATIONS,
] as const
export type SkinAssets = Partial<Record<typeof ASSET_KEYS[number], string>>

type Scan = Awaited<ReturnType<typeof host.listSkins>>

const COLOR_KEYS = ['Title', 'Artist', 'Icon', 'Accent', 'Overlay', 'OverlayOpacity'] as const
export type SkinColors = Partial<Record<typeof COLOR_KEYS[number], string>>
export const COLOR_VARIABLES = {
  Title: '--mp-skin-title', Artist: '--mp-skin-artist', Icon: '--mp-skin-icon',
  Accent: '--mp-accent', Overlay: '--mp-skin-tint', OverlayOpacity: '--mp-skin-opacity',
} satisfies Record<keyof SkinColors, string>

// 以解析器实际读取的键为准，避免额外维护一份字段名单。
export class IniSection {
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
export function readSections(text: string, warn: (message: string) => void): IniSections {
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
      section = sections.get(name) ?? new IniSection(header, lineNo)
      sections.set(name, section)
      continue
    }
    const split = line.indexOf('=')
    if (!section || split <= 0) {
      warn(`第 ${lineNo} 行 请在区块内填写 属性=值`)
      continue
    }
    const key = line.slice(0, split).trim()
    section.entries.set(key.toLowerCase(), { key, value: line.slice(split + 1).trim(), line: lineNo })
  }
  return sections
}

export const externalSkinId = (key: string): ExternalSkinId => `external:${encodeURIComponent(key)}`

export function parseSkinFolders({ folders, warnings }: Scan, previous?: (id: ExternalSkinId) => Skin | undefined) {
  const definitions: ExternalSkinDefinition[] = []
  const issues = [...warnings]
  const seen = new Set<string>()
  for (const folder of folders) {
    const warn = (message: string) => issues.push(`${folder.name}：${message}`)
    const sections = readSections(folder.ini, warn)
    const skin = sections.get('skin')
    const key = skin?.get('id') || folder.name
    const id = externalSkinId(key)
    const base = skin?.get('base') || DEFAULT_SKIN
    if (!isBuiltinSkinId(base) || seen.has(id)) {
      const duplicate = seen.has(id)
      warn(`${skin?.at(duplicate ? 'id' : 'base') ?? ''} ${duplicate ? '皮肤 ID 重复' : '未知模板 ' + base}`.trim())
      continue
    }
    const assets: SkinAssets = {}
    for (const name of ASSET_KEYS) {
      const url = folder.assets[name]
      if (/^skin:\/\/images\/[0-9a-f]{64}$/.test(url)) assets[name] = url
    }
    if (!Object.keys(assets).length && !folder.ini && !folder.css) continue
    seen.add(id)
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
    const definition: ExternalSkinDefinition = { id, label: skin?.get('name') || folder.name, base, assets,
      source: { folder: folder.name, css: folder.css ?? '', ini: folder.ini } }
    try {
      const layout = parseLayout(sections, warn)
      if (layout) {
        definition.layout = layout
        if (layout.alphaClip && !assets.background) warn('AlphaClip 需要 background.png，已回退为矩形')
        for (const item of layout.items) {
          for (const field of imageFields()) {
            const key = layerImage(item, field)
            if (key && !assets[key]) warn(`${sections.get(item.key)!.at(field.toLowerCase())} 找不到可用的 ${key}.png`)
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
    definitions.push(definition)
  }
  return { definitions, issues }
}
