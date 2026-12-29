import { artworkFile, artworkStem } from './artwork'
import { STATE_STYLE_FIELDS } from './propertyFields'
import { FONT_FIELDS, readFontField, type TextState } from './typography'
import type { IniSection } from './external'
import type { SkinPlayer } from './usePlayer'
import { conditionNamed, matchesCondition, type Condition } from './interactions'
import { isDecoration, PART_DEFINITIONS, hasTypography, type SkinPart } from './layout'
import { isButtonArt } from './artwork'

export const STATE_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const
export type StateIndex = typeof STATE_SLOTS[number]
export const stateKey = <K extends 'When' | StateField>(index: StateIndex, field: K) => `State${index}${field}` as const

export const stateNumbers = STATE_STYLE_FIELDS.filter(f => f.type === 'number')
export const stateColors = STATE_STYLE_FIELDS.filter(f => f.type === 'color')
export const stateFonts = FONT_FIELDS.filter(f => f.state)
const stateDefinitions = [{ key: 'Source', label: '图片' } as const, ...STATE_STYLE_FIELDS, ...stateFonts,
  { key: 'Enabled', label: '交互' } as const]
export type StateField = typeof stateDefinitions[number]['key']
export const STATE_FIELDS = Object.fromEntries(stateDefinitions.map(f => [f.key, f.label])) as Record<StateField, string>
export const stateFields = stateDefinitions.map(f => f.key)
export type StateValues = TextState & Partial<Record<typeof stateNumbers[number]['key'], number>> &
  Partial<Record<typeof stateColors[number]['key'], string>> & {
    Source?: SkinPart['source']
    Enabled?: boolean
  }
export interface StateRule {
  index: StateIndex
  when: Condition
  values: StateValues
}

export function canUseStates(kind: SkinPart['kind']) {
  return kind !== 'surface' && kind !== 'container'
}

export function supportsState(kind: SkinPart['kind'], field: StateField, inline = false) {
  if (!canUseStates(kind)) return false
  if (stateFonts.some(f => f.key === field)) return hasTypography({ kind, inline })
  if (field === 'Source') return isButtonArt(kind) || !!PART_DEFINITIONS[kind].images?.some(([slot]) => slot === 'source')
  if (field === 'FillColor' || field === 'TrackColor') return PART_DEFINITIONS[kind].colors?.some(c => c.key === field) ?? false
  return kind !== 'play' || !['Enabled', 'OffsetX', 'OffsetY'].includes(field)
}

interface Reader {
  values: IniSection
  number(key: string, min: number, max: number): number
  color(key: string, background?: boolean): string | undefined
  flag(key: string, fallback: boolean): boolean
  invalid(key: string, reason?: string): never
}

export function readStates(kind: SkinPart['kind'], f: Reader, warn?: (message: string) => void, inline = false) {
  const rules: StateRule[] = []
  const section = f.values
  if (![...section.entries.keys()].some(key => /^state\d/.test(key))) return
  for (const index of STATE_SLOTS) {
    const key = stateKey(index, 'When').toLowerCase()
    const raw = section.get(key)
    const fields = stateFields.filter(field => section.get(stateKey(index, field).toLowerCase()))
    if (!raw && !fields.length) continue
    try {
      const when = raw && conditionNamed(raw)
      if (!when || !canUseStates(kind)) f.invalid(key, '需要可用的状态条件')
      const values: StateValues = {}
      for (const field of fields) {
        const name = stateKey(index, field).toLowerCase()
        if (!supportsState(kind, field, inline)) f.invalid(name, '此图层不支持该状态属性')
        if (field === 'Source') {
          const src = artworkStem(section.get(name)!)
          values.Source = isDecoration(src) ? src : f.invalid(name, '请使用装饰图素材')
        } else if (field === 'Enabled') values.Enabled = f.flag(name, true)
        else {
          const text = stateFonts.find(t => t.key === field)
          const number = stateNumbers.find(t => t.key === field)
          const value = text ? readFontField(f, text, name) : number ? f.number(name, number.min, number.max) : f.color(name, field === 'Background')
          if (kind === 'play' && field === 'Opacity' && value === 0) f.invalid(name, '播放必须始终可见')
          Object.assign(values, { [field]: value })
        }
      }
      rules.push({ index, when, values })
    } catch (error) {
      if (!warn) throw error
      warn((error as Error).message + '，已忽略本条状态')
    }
  }
  return rules.length ? rules : undefined
}

// 每个字段独立取最高优先级，不修改原图层。条件退出时自然回退到下一条或基础值。
export function resolveState(item: SkinPart, player: SkinPlayer) {
  const winners: Partial<Record<StateField, StateRule>> = {}
  const values: StateValues = {}
  const active = item.states?.filter(rule => matchesCondition(rule.when, player)) ?? []
  for (const rule of active) {
    for (const field of stateFields) {
      if (winners[field] || rule.values[field] === undefined) continue
      winners[field] = rule
      Object.assign(values, { [field]: rule.values[field] })
    }
  }
  return { winners, values, active }
}

export function statePosition(base: Pick<SkinPart, 'x' | 'y'>, values: StateValues) {
  return { x: base.x + (values.OffsetX ?? 0), y: base.y + (values.OffsetY ?? 0) }
}

export function stateChanges(rules: StateRule[], assets: Record<string, string | undefined> = {}) {
  const changes: Record<string, string> = {}
  for (const index of STATE_SLOTS) {
    const rule = rules[index - 1]
    changes[stateKey(index, 'When')] = rule?.when ?? ''
    for (const field of stateFields) {
      const value = rule?.values[field]
      changes[stateKey(index, field)] = value === undefined ? '' : field === 'Source' ? artworkFile(String(value), assets[String(value)]) : String(value)
    }
  }
  return changes
}
