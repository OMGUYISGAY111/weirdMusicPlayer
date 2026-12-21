import { TEXT_SOURCES } from './textBindings'
import type { PlaylistTrack } from '@/playlist/playlist'
import { formatTimecode } from '@/lib/format'

export type RowTrack = Pick<PlaylistTrack, 'id' | 'title' | 'artist' | 'cover'>
interface RowContext {
  track: RowTrack
  index: number
  status: string
  duration?: number
}
export const ROW_FIELDS = {
  index: { name: '序号', read: row => row.index + 1 },
  title: { name: TEXT_SOURCES.title.name, read: row => row.track.title },
  artist: { name: TEXT_SOURCES.artist.name, read: row => row.track.artist || '未知作者' },
  status: { name: TEXT_SOURCES.state.name, read: row => row.status },
  duration: { name: TEXT_SOURCES.duration.name, read: row => row.duration === undefined ? '' : formatTimecode(row.duration) },
} satisfies Record<string, { name: string; read: (row: RowContext) => string | number }>
export type RowField = keyof typeof ROW_FIELDS
export const ROW_ACTIONS = { single: '单击播放', double: '单击选中，双击播放' }
export const ROW_COLORS = [
  { key: 'CurrentColor', label: '当前曲目文字', variable: '--mp-current-color', fallback: '#65E5CA' },
  { key: 'CurrentBackground', label: '当前曲目底色', variable: '--mp-current-bg', fallback: '#163C3D' },
  { key: 'SelectedColor', doubleOnly: true, label: '选中文字', variable: '--mp-selected-color', fallback: '#F1F6FF' },
  { key: 'SelectedBackground', doubleOnly: true, label: '选中底色', variable: '--mp-selected-bg', fallback: '#354D72' },
] as const
export const ROW_PRESETS = {
  '单行': 'index,title,duration',
  '双行': 'index,title,duration|artist,status',
}
export const ROW_HEIGHT = { min: 18, max: 160 }
export interface QueueRows {
  lines: RowField[][]
  cover: boolean
  action: keyof typeof ROW_ACTIONS
  height: number
}

interface Fields {
  values: { get(key: string): string | undefined }
  invalid(key: string, reason: string): never
  number(key: string, min: number, max: number, fallback: number): number
  flag(key: string, fallback: boolean): boolean
}

// 一首歌共用一个按钮，字段只描述内容和顺序。播放行为仍由 QueuePanel 处理。
export function readQueueRows(f: Fields): QueueRows | undefined {
  const raw = f.values.get('rowlayout')
  const action = f.values.get('rowaction')?.toLowerCase() || 'single'
  const height = f.values.get('rowheight')
  const cover = f.flag('rowcover', false)
  if (!raw) return
  if (!Object.hasOwn(ROW_ACTIONS, action)) return f.invalid('rowaction', '请使用 ' + Object.keys(ROW_ACTIONS).join('、'))
  const seen = new Set<RowField>()
  const lines = raw.split('|').map(line => line.split(',').map(value => {
    const key = value.trim().toLowerCase() as RowField
    if (!Object.hasOwn(ROW_FIELDS, key)) return f.invalid('rowlayout', '字段可选 ' + Object.keys(ROW_FIELDS).join('、'))
    if (seen.has(key)) return f.invalid('rowlayout', '重复字段 ' + key)
    seen.add(key)
    return key
  }))
  if (lines.length > 2 || !seen.has('title')) return f.invalid('rowlayout', '需要标题 Title，最多两行')
  const automatic = lines.length === 2 ? 44 : 28
  return {
    lines, cover, action: action as QueueRows['action'],
    height: height ? f.number('rowheight', ROW_HEIGHT.min, ROW_HEIGHT.max, automatic) : automatic,
  }
}
