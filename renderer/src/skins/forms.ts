import { hostBridge } from '@/bridge/host'
import type { FeatureMap } from '@/features/registry'
import { usePlaylistStore } from '@/stores/playlist'
import { useSearchStore } from '@/stores/search'
import type { SkinPart } from './layout'
import { TASKS, type TaskId } from '@/features/tasks'
import { MAX_LIMIT } from '@/search/songVideoSearch'
import type { IniSection } from './external'

export const FORM_FIELDS = {
  keyword: '文本 · 歌名或视频链接',
  artist: '文本 · 歌手',
  album: '文本 · 专辑',
  mode: '下拉 · 搜索模式',
  site: '下拉 · 搜索站点',
  limit: '数值 · 每站条数（1–' + MAX_LIMIT + '）',
  volume: '数值 · 音量（0–100）',
  mute: '复选框 · 静音',
}
export type FormField = keyof typeof FORM_FIELDS
export interface Submission {
  task: TaskId
  openGroup?: string
  running?: string
  success?: string
  failure?: string
}

// 按钮与「更多」共用当前表单的可操作性。空关键词只阻止提交，不禁用搜索面板。
export function formDisabled(item: Pick<SkinPart, 'field' | 'submit'>, entries: FeatureMap): boolean {
  const { field, submit } = item
  if (field === 'volume' || field === 'mute') return false
  if (!entries.queue) return true
  if (!submit) return (field === 'artist' || field === 'album' || field === 'limit') && useSearchStore().mode !== 'song'
  if (entries.queue.feedback?.[submit.task]?.state === 'running') return true
  switch (submit.task) {
    case 'search': return !entries.search?.submitSearch || !!entries.search.disabled
    case 'download': return !entries.download || entries.download.disabled || !('run' in entries.download)
    case 'import': case 'export': return !hostBridge.ready || usePlaylistStore().transferring
  }
}

function choice<T extends string>(section: IniSection, key: string, choices: Record<T, string>, fallback: NoInfer<T>) {
  const value = section.get(key)?.toLowerCase() ?? fallback
  if (!Object.hasOwn(choices, value)) throw new Error(section.at(key) + ' ' + key + ' 请使用 ' + Object.keys(choices).join('、'))
  return value as T
}

export function readForm(kind: string, section: IniSection): { field?: FormField; submit?: Submission } {
  if (kind === 'field') return { field: choice(section, 'fieldbind', FORM_FIELDS, 'keyword') }
  if (kind !== 'submit') return {}
  const task = choice(section, 'task', TASKS, 'search')
  return { submit: {
    task, openGroup: section.get('opengroup')?.toLowerCase(),
    running: section.get('runningtext'), success: section.get('successtext'), failure: section.get('failuretext'),
  } }
}
