import { TASKS, taskText, type TaskId } from '@/features/tasks'
import { directoryScope, type LocalState } from './localState'
import type { Ref } from 'vue'
import type { FeatureMap } from '../features/registry'
import { formatTimecode } from '../lib/format'
import { cssState, CSS_STATES } from './skinCss'
import type { SkinPlayer } from './usePlayer'
import type { SkinPart } from './layout'

interface TextContext {
  preview?: boolean
  local?: LocalState
  player: SkinPlayer
  time: Readonly<Ref<string>>
  entries: () => FeatureMap
}

function selectedRow(c: TextContext) {
  const row = c.local?.selection
  return row && c.entries().queue?.lookupRow?.(row.scope, row.id)
}

function feedbackSource(task: TaskId) {
  return { name: TASKS[task] + '状态', read: (c: TextContext) => {
    const feedback = !c.preview && c.entries().queue?.feedback?.[task]
    return feedback && feedback.state !== 'idle' ? taskText(feedback) : undefined
  } }
}

// 只读取当前播放器提供的数据。独立播放器没有队列时，使用作者填写的备用文本。
export const TEXT_SOURCES = {
  title: { name: '标题', read: c => c.player.displayTitle },
  artist: { name: '歌手', read: c => c.player.displayArtist },
  currenttime: { name: '当前时间', read: c => formatTimecode(c.player.currentTime) },
  duration: { name: '总时长', read: c => formatTimecode(c.player.duration) },
  time: { name: '时间', read: c => c.time.value },
  state: { name: '播放状态', read: c => CSS_STATES[cssState(c.player)] },
  error: { name: '错误提示', read: c => c.player.errorMessage },
  mode: { name: '播放模式', read: c => c.entries().mode?.hint },
  queuesource: { name: '队列来源歌单', read: c => c.entries().queue?.sourcePlaylist },
  queuesize: { name: '队列歌曲数', read: c => c.entries().queue?.hint },
  localpage: { name: '组件 · 当前页面', read: c => c.local?.page },
  localplaylist: { name: '组件 · 浏览歌单名', read: c => c.local?.playlist && c.entries().queue?.lookupRow?.(directoryScope, c.local.playlist)?.title },
  localtitle: { name: '组件 · 选中项名称', read: c => selectedRow(c)?.title },
  localartist: { name: '组件 · 选中项歌手', read: c => selectedRow(c)?.artist },
  searchstatus: feedbackSource('search'),
  downloadstatus: feedbackSource('download'),
  importstatus: feedbackSource('import'),
  exportstatus: feedbackSource('export'),
  playlistcount: { name: '歌单总数', read: c => c.entries().library?.hint },
} satisfies Record<string, { name: string; read: (context: TextContext) => string | undefined }>
export type TextSource = keyof typeof TEXT_SOURCES
export const textSources = Object.keys(TEXT_SOURCES) as TextSource[]

export function caption(item: SkinPart, context: TextContext) {
  if (item.kind === 'loading') return context.player.loading ? item.text || '加载中…' : ''
  if (item.kind === 'label') return (item.textBind && TEXT_SOURCES[item.textBind].read(context)) || item.text
  if (Object.hasOwn(TEXT_SOURCES, item.kind)) return TEXT_SOURCES[item.kind as TextSource].read(context)
}
