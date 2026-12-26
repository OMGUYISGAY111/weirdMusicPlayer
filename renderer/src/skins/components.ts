import type { SkinPart } from './layout'
import type { IniSection } from './external'

export interface ComponentInfo {
  name: string
  category: string
  provides: string[]
}

// 声明只对具备相应操作的可见图层生效，不能通过写功能名获得播放器权限。
export function providedBy(item: SkinPart) {
  if (item.input?.output.feedback === 'volume' || item.field === 'volume') return 'volume' as const
  if (item.submit?.task === 'download') return 'download' as const
  if (item.submit?.task === 'search') return 'search' as const
  if (item.rows?.collection?.source === 'queue') return 'queue' as const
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
