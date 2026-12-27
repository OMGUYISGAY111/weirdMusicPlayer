import type { FeatureId, FeatureMap } from '@/features/registry'
import type { SkinPart } from './layout'
import type { IniSection } from './external'

export interface ComponentInfo {
  name: string
  category: string
  provides: string[]
}

// 编辑器、速查表和播放器都从当前注册表读取。INI 中的声明不区分大小写。
export function componentProviders(entries: FeatureMap) {
  return (Object.keys(entries) as FeatureId[]).flatMap(id => {
    const feature = entries[id]
    if (!feature?.componentProvider) return []
    const { matches, label } = feature.componentProvider
    return [{ id, key: id.toLowerCase(), label: label ?? feature.label, matches, feature }]
  })
}

// 编辑时只匹配结构。运行时还要检查实例的声明和播放器的可用性。
export function providedBy(item: SkinPart, providers: ReturnType<typeof componentProviders>, declared?: readonly string[]) {
  return providers.filter(p => (!declared || (declared.includes(p.key) && !p.feature.disabled)) && p.matches(item))
}

export function readComponent(section: IniSection): ComponentInfo | undefined {
  const name = section.get('componentname')
  if (!name) return
  return { name, category: section.get('category') || '未分类',
    provides: section.get('provides')?.toLowerCase().split(',').map(s => s.trim()).filter(Boolean) ?? [] }
}

export type Entry = [field: string, label: string, initial: string]
export function exposures(section: IniSection, warn?: (message: string) => void): Entry[] {
  const raw = section.get('expose')
  if (!raw) return []
  let values: unknown
  try { values = JSON.parse(raw) } catch { values = null }
  if (!Array.isArray(values) || !values.every(row => Array.isArray(row) && row.length === 3 &&
    row.every(s => typeof s === 'string' && !/[\r\n]/.test(s)))) {
    warn?.(section.at('expose') + ' Expose 应为属性、名称与默认值的三列数组，已忽略')
    return []
  }
  return values
}
