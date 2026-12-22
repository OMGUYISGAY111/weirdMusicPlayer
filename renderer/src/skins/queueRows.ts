import { TEXT_SOURCES } from './textBindings'
import type { SkinPart } from './layout'
import type { PlaylistRecord } from '@/playlist/library'
import type { PlaylistTrack } from '@/playlist/playlist'
import { formatTimecode } from '@/lib/format'

export function supportsRows(kind: SkinPart['kind']) {
  return kind === 'queue' || kind === 'list'
}

export type RowTrack = Pick<PlaylistTrack, 'id' | 'title' | 'artist' | 'cover'> & { count?: number }
export const COLLECTIONS = { queue: '当前播放队列', playlists: '全部歌单', playlist: '指定歌单中的歌曲', local: '组件正在浏览的歌单', search: '搜索结果' }
export const ROW_DIRECTIONS = { vertical: '纵向', horizontal: '横向' }
export const ROW_WIDTH = { min: 48, max: 640 }
export const ROW_GAP = { min: 0, max: 64 }
export interface Collection {
  source: keyof typeof COLLECTIONS
  playlistId?: string
  direction: keyof typeof ROW_DIRECTIONS
  width: number
  gap: number
  button: boolean
}

export function playlistRow(record: PlaylistRecord): RowTrack {
  return { id: record.id, title: record.name, count: record.items.length, cover: record.items[0]?.cover }
}

interface RowContext {
  playing: boolean
  selected: boolean
  track: RowTrack
  index: number
  status: string
  duration?: number
}
export const ROW_FIELDS = {
  index: { name: '序号', read: row => row.index + 1 },
  title: { name: TEXT_SOURCES.title.name, read: row => row.track.title },
  artist: { name: TEXT_SOURCES.artist.name, read: row => row.track.count === undefined ? row.track.artist || '未知作者' : '' },
  id: { name: '唯一 ID', read: row => row.track.id },
  count: { name: '歌曲数', read: row => row.track.count === undefined ? '' : row.track.count + ' 首' },
  playing: { name: '播放标记', read: row => row.playing ? '♪' : '' },
  selected: { name: '选中标记', read: row => row.selected ? '✓' : '' },
  status: { name: TEXT_SOURCES.state.name, read: row => row.status },
  duration: { name: TEXT_SOURCES.duration.name, read: row => row.duration === undefined ? '' : formatTimecode(row.duration) },
} satisfies Record<string, { name: string; read: (row: RowContext) => string | number }>
export type RowField = keyof typeof ROW_FIELDS
export const ROW_ACTIONS = { single: '单击激活', double: '单击选中，双击激活' }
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
  collection?: Collection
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

function readCollection(f: Fields): Collection {
  function choice<T extends string>(key: string, choices: Record<T, string>, fallback: NoInfer<T>): T {
    const value = f.values.get(key)?.toLowerCase() ?? fallback
    if (!Object.hasOwn(choices, value)) f.invalid(key, '可选 ' + Object.keys(choices).join('、'))
    return value as T
  }
  const source = choice('datasource', COLLECTIONS, 'queue')
  const playlistId = f.values.get('playlistid')
  if (source === 'playlist' && !playlistId) f.invalid('playlistid', '请指定歌单 ID')
  return {
    source, playlistId: source === 'playlist' ? playlistId : undefined,
    direction: choice('direction', ROW_DIRECTIONS, 'vertical'),
    width: f.number('rowwidth', ROW_WIDTH.min, ROW_WIDTH.max, 128),
    gap: f.number('rowgap', ROW_GAP.min, ROW_GAP.max, 4),
    button: f.flag('rowbutton', true),
  }
}

// List 使用固定尺寸窗口。旧 Queue 仍然由 RowLayout 决定是否启用自定义行。
export function readQueueRows(f: Fields, list = false): QueueRows | undefined {
  const collection = list ? readCollection(f) : undefined
  const raw = f.values.get('rowlayout') ?? (collection ? ROW_PRESETS.双行 : undefined)
  const action = f.values.get('rowaction')?.toLowerCase() || 'single'
  const height = f.values.get('rowheight')
  const cover = f.flag('rowcover', !!collection)
  if (!raw) {
    if (collection) f.invalid('rowlayout', '需要列表项模板')
    return
  }
  if (!Object.hasOwn(ROW_ACTIONS, action)) return f.invalid('rowaction', '请使用 ' + Object.keys(ROW_ACTIONS).join('、'))
  const seen = new Set<RowField>()
  const lines = raw.split('|').map(line => line.split(',').map(value => {
    const key = value.trim().toLowerCase() as RowField
    if (!Object.hasOwn(ROW_FIELDS, key)) return f.invalid('rowlayout', '字段可选 ' + Object.keys(ROW_FIELDS).join('、'))
    if (seen.has(key)) return f.invalid('rowlayout', '重复字段 ' + key)
    seen.add(key)
    return key
  }))
  if (lines.length > 2 || (!collection && !seen.has('title'))) return f.invalid('rowlayout', '最多两行，原队列需要标题 Title')
  const automatic = collection ? (collection.direction === 'horizontal' ? 128 : 56) : lines.length === 2 ? 44 : 28
  return {
    ...(collection && { collection }),
    lines, cover, action: action as QueueRows['action'],
    height: height ? f.number('rowheight', ROW_HEIGHT.min, ROW_HEIGHT.max, automatic) : automatic,
  }
}
