import type { host } from '../bridge/host'
import { DEFAULT_SKIN, isBuiltinSkinId } from './registry'
import type { ExternalSkinDefinition } from './types'

export const ASSET_KEYS = [
  'background', 'play', 'pause', 'previous', 'next', 'volume', 'mute',
  'search', 'queue', 'more', 'cover-mask', 'progress-track', 'progress-fill', 'progress-thumb',
] as const
export type SkinAssets = Partial<Record<typeof ASSET_KEYS[number], string>>

type Scan = Awaited<ReturnType<typeof host.listSkins>>

const COLOR_KEYS = ['Title', 'Artist', 'Icon', 'Accent', 'Overlay', 'OverlayOpacity'] as const
export type SkinColors = Partial<Record<typeof COLOR_KEYS[number], string>>

/** 分区读取。只将白名单内且校验通过的颜色值交给皮肤。 */
function metadata(text: string) {
  const skin = new Map<string, string>()
  const colors = new Map<string, string>()
  let section: Map<string, string> | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) {
      const header = line.toLowerCase()
      section = header === '[skin]' ? skin : header === '[colors]' ? colors : undefined
      continue
    }
    if (!section || !line || /^[;#]/.test(line)) continue
    const split = line.indexOf('=')
    if (split > 0) section.set(line.slice(0, split).trim().toLowerCase(), line.slice(split + 1).trim())
  }
  return { skin, colors }
}

export function parseSkinFolders({ folders, warnings }: Scan) {
  const definitions: ExternalSkinDefinition[] = []
  const issues = [...warnings]
  const seen = new Set<string>()
  for (const folder of folders) {
    const { skin, colors: rawColors } = metadata(folder.ini)
    const key = skin.get('id') || folder.name
    const id = `external:${encodeURIComponent(key)}` as const
    const base = skin.get('base') || DEFAULT_SKIN
    if (!isBuiltinSkinId(base) || seen.has(id)) {
      issues.push(`${folder.name}：${seen.has(id) ? '皮肤 ID 重复' : '未知模板 ' + base}`)
      continue
    }
    const assets: SkinAssets = {}
    for (const name of ASSET_KEYS) {
      const url = folder.assets[name]
      if (/^skin:\/\/images\/[0-9a-f]{64}$/.test(url)) assets[name] = url
    }
    if (!Object.keys(assets).length && !folder.ini) continue
    seen.add(id)
    const colors: SkinColors = {}
    for (const key of COLOR_KEYS) {
      const value = rawColors.get(key.toLowerCase())
      if (value === undefined) continue
      const opacity = key === 'OverlayOpacity'
      if (opacity ? /^(?:100|[0-9]{1,2})$/.test(value) : /^#[0-9a-f]{6}$/i.test(value)) {
        colors[key] = opacity ? Number(value) + '%' : value
      } else {
        issues.push(`${folder.name}：${key} 应为${opacity ? ' 0–100 的整数' : ' #RRGGBB 颜色'}，已忽略`)
      }
    }
    const definition: ExternalSkinDefinition = { id, label: skin.get('name') || folder.name, base, assets }
    if (Object.keys(colors).length) definition.colors = colors
    definitions.push(definition)
  }
  return { definitions, issues }
}
