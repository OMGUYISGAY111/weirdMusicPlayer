import { reactive } from 'vue'
import type { SkinLayout, SkinPart } from './layout'
import type { IniSection } from './external'
import type { RowSelection } from './interactions'

export const directoryScope = 'playlists'
export const playlistScope = (id: string) => 'playlist:' + id
export const queueScope = (id: string | null) => 'queue:' + (id ?? '')

export const LOCAL_FIELDS = {
  page: '当前页面', playlist: '浏览歌单', selection: '选中项', details: '展开详情', effect: '可视化效果',
} as const satisfies Record<keyof LocalState, string>
export type LocalField = keyof typeof LOCAL_FIELDS
export const DETAIL_WHEN = { open: '详情展开时', closed: '详情收起时' }
export interface LocalConfig {
  initialPage?: string
  remember: LocalField[]
}

export interface LocalState {
  page?: string
  playlist?: string
  selection?: { scope: string; id: string }
  details: boolean
  effect: NonNullable<SkinPart['effect']>
}

export function readPage(section: IniSection, key: string) {
  const value = section.get(key)?.toLowerCase()
  if (!value) return
  if (!/^[\p{L}\p{N}_-]{1,40}$/u.test(value))
    throw new Error(section.at(key) + ' 页面名限 1–40 个文字、数字、下划线或短横线')
  return value
}

export function readLocalConfig(section: IniSection): LocalConfig {
  const raw = section.get('remember')
  const remember = raw ? raw.toLowerCase().split(',').map(key => key.trim()) : []
  if (!remember.every(key => Object.hasOwn(LOCAL_FIELDS, key)))
    throw new Error(section.at('remember') + ' Remember 可选 ' + Object.keys(LOCAL_FIELDS).join('、'))
  return { initialPage: readPage(section, 'initialpage'), remember: [...new Set(remember)] as LocalField[] }
}

export function pagesFor(items: SkinPart[], scope?: string) {
  return [...new Set(items.flatMap(p => p.page && (!scope || p.scope === scope) ? [p.page] : []))]
}

export function localVisible(item: SkinPart, state: LocalState) {
  return (!item.page || item.page === state.page) &&
    (!item.detailWhen || (item.detailWhen === 'open') === state.details)
}

// 只恢复显式勾选的键。歌单和歌曲按 ID 在当前库中查找，不保存标题、封面或媒体地址。
export function createLocalState(items: SkinPart[], config: LocalConfig, effects: LocalState['effect'][], saved?: unknown) {
  const pages = pagesFor(items)
  const state: LocalState = {
    page: config.initialPage ?? pages[0], details: false,
    effect: items.find(p => p.effect)?.effect ?? effects[0],
  }
  if (saved && typeof saved === 'object') {
    const data = saved as Partial<LocalState>
    const has = (key: LocalField) => config.remember.includes(key)
    if (has('page') && data.page && pages.includes(data.page)) state.page = data.page
    if (has('effect') && data.effect && effects.includes(data.effect)) state.effect = data.effect
    if (has('details') && data.details === true) state.details = true
    if (has('playlist') && typeof data.playlist === 'string') state.playlist = data.playlist
    const row = data.selection
    if (has('selection') && row && typeof row.scope === 'string' && typeof row.id === 'string')
      state.selection = { scope: row.scope, id: row.id }
  }
  return reactive(state)
}

export function localConfigs(layout: Pick<SkinLayout, 'items' | 'local'>) {
  const scopes = new Map([['window', layout.local]])
  for (const item of layout.items) if (item.local) scopes.set(item.key, item.local)
  return scopes
}

export function selectLocalRow(state: LocalState, row: RowSelection, browse: boolean) {
  if (!row.valid()) return
  if (browse) {
    if (row.scope !== directoryScope) return
    if (state.playlist !== row.id) state.selection = undefined
    state.playlist = row.id
  } else state.selection = { id: row.id, scope: row.scope }
}
