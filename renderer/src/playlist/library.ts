import type { PlaylistData, PlaylistTrack } from './playlist'
import { findSourceInfo, remoteTrackId } from '../search/sources.ts'
import { isRemoteSourceKey } from '../search/sourceKeys.ts'
import { DEFAULT_PLAYBACK_MODE, isPlaybackMode, type PlaybackMode } from './modes.ts'

/**
 * 多播放列表的数据层（纯函数，无 Vue / 宿主 / 存储依赖）。
 *
 * - 一份「列表库」= 若干命名列表 + 当前选中的列表
 * - 每个列表记录条目、播放模式、当前曲目和历史；不含播放状态和临时流地址
 * - 存档 / 导入导出都走同一套校验：坏条目、重复条目、运行期地址（blob/stream/File）会被丢掉
 *
 * 这个文件同时被 node --test 直接加载（类型擦除），运行时的跨模块 import 必须带扩展名。
 */

export const LIBRARY_VERSION = 2
export const DEFAULT_PLAYLIST_NAME = '我的音乐'

export interface PlaylistRecord {
  id: string
  name: string
  items: readonly PlaylistTrack[]
  mode: PlaybackMode
  currentId: string | null
  history: readonly string[]
  /** 创建时间（毫秒） */
  createdAt: number
}

export interface PlaylistLibrary {
  playlists: readonly PlaylistRecord[]
  activeId: string
}

/** 界面用的轻量列表信息（「加入列表」时选择目标用） */
export interface PlaylistOption {
  id: string
  name: string
  count: number
  active: boolean
}

/** 列表 id：浏览器和 Node 都有 crypto.randomUUID，缺失时退化成时间戳 */
export function createPlaylistId(): string {
  const uuid = globalThis.crypto?.randomUUID?.()
  if (uuid) return uuid
  return `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function normalizeName(name: unknown, fallback = DEFAULT_PLAYLIST_NAME): string {
  const text = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : ''
  return text ? text.slice(0, 40) : fallback
}

/** 同名时追加「 2」「 3」…，不覆盖已有列表 */
export function uniqueName(existing: readonly string[], desired: string): string {
  const base = normalizeName(desired)
  const taken = new Set(existing.map((name) => name.trim()))
  if (!taken.has(base)) return base
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} ${index}`
    if (!taken.has(candidate)) return candidate
  }
  return `${base} ${Date.now().toString(36)}`
}

export function createRecord(
  id: string,
  name: string,
  options: {
    items?: readonly PlaylistTrack[]
    mode?: PlaybackMode
    currentId?: string | null
    history?: readonly string[]
    createdAt?: number
  } = {},
): PlaylistRecord {
  return {
    id,
    name: normalizeName(name),
    ...normalizeCursor(options.items, options.currentId, options.history),
    mode: isPlaybackMode(options.mode) ? options.mode : DEFAULT_PLAYBACK_MODE,
    createdAt: options.createdAt ?? Date.now(),
  }
}

/** 空库：一个默认列表，直接可用 */
export function createLibrary(name: string = DEFAULT_PLAYLIST_NAME): PlaylistLibrary {
  const record = createRecord(createPlaylistId(), name)
  return { playlists: [record], activeId: record.id }
}

export function activeRecord(library: PlaylistLibrary): PlaylistRecord {
  return library.playlists.find((playlist) => playlist.id === library.activeId) ?? library.playlists[0]!
}

// ── 校验（存档、导入、恢复共用） ────────────────────────────────────────

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stableUrl(value: unknown, protocols = ['http:', 'https:', 'app:', 'file:']): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  try { return protocols.includes(new URL(value).protocol) } catch { return false }
}

/** 单条歌曲：只保留可恢复的字段；运行期 File / blob / stream 地址直接丢弃 */
export function trackFromData(value: unknown): PlaylistTrack | null {
  if (!record(value) || typeof value.id !== 'string' || !value.id.trim() || typeof value.title !== 'string') return null
  const source = value.source
  if (!record(source)) return null
  const kind = source.kind
  if (kind !== 'audio' && !isRemoteSourceKey(kind)) return null
  if (source.file || !stableUrl(source.url, kind === 'audio' ? undefined : ['http:', 'https:'])) return null
  return {
    id: value.id,
    title: value.title,
    artist: typeof value.artist === 'string' ? value.artist : undefined,
    cover: stableUrl(value.cover) ? value.cover : undefined,
    source: { kind, url: source.url },
  }
}

/** 条目数组：丢弃坏条目和重复 id，顺序保留 */
export function normalizeItems(values: unknown, renamed?: Map<string, string>): PlaylistTrack[] {
  const items: PlaylistTrack[] = []
  const ids = new Set<string>()
  for (const entry of Array.isArray(values) ? values : []) {
    const item = trackFromData(entry)
    if (!item) continue
    // 旧版本保存了 ?p=，但 ID 只有站点和 BV。只修正自动生成的 ID，保留自定义 ID。
    const { kind, url } = item.source
    if (kind !== 'audio' && url.includes('?')) {
      const source = findSourceInfo(kind)
      const video = source?.parts && source.matchId(new URL(url))
      if (video && item.id === remoteTrackId(kind, video)) {
        const next = remoteTrackId(kind, video, url)
        if (next !== item.id) renamed?.set(item.id, next)
        item.id = next
      }
    }
    if (ids.has(item.id)) continue
    ids.add(item.id)
    items.push(item)
  }
  return items
}

/** 归一化后的「条目 / 当前曲目 / 历史」三联 */
export interface TrackCursor {
  items: PlaylistTrack[]
  currentId: string | null
  history: string[]
}

/** 历史最多保留多少条 */
const MAX_HISTORY = 100

/**
 * 历史维护的唯一实现：当前曲目不在末尾就追加，并且只保留最近 `MAX_HISTORY` 条。
 * 返回新数组，不修改入参。
 *
 * 「历史末尾必须对应当前曲目」是同一条不变量 —— 随机播放的 `previous()` 靠
 * `history.at(-2)` 回退。存档归一化（`normalizeCursor`）和播放核心启动一首歌时
 * 都走这里，`MAX_HISTORY` 也就只有这一个定义。
 */
export function pushHistory(history: readonly string[], currentId: string | null): string[] {
  const next = currentId !== null && history.at(-1) !== currentId ? [...history, currentId] : [...history]
  return next.slice(-MAX_HISTORY)
}

/**
 * 把「条目 / 当前曲目 / 历史」归一化到同一套不变量（纯函数）。
 *
 * **歌单存档、队列存档的读和写都必须走这里。** 这四条不变量是随机播放
 * `previous()` 正确性的前提（靠 `history.at(-2)` 回退），以前在三处各写一遍，
 * 改一处就会漂。
 *
 *   - 坏条目、重复 id、运行期地址（`File` / `blob:` / `stream:`）一律丢掉
 *   - `currentId` 必须存在于条目里，否则置 `null`
 *   - `history` 只保留仍然存在的 id
 *   - 长度 ≤ `MAX_HISTORY`，且**末尾必须等于 `currentId`**
 */
export function normalizeCursor(
  itemsValue: unknown,
  currentIdValue: unknown,
  historyValue: unknown,
): TrackCursor {
  const renamed = new Map<string, string>()
  const items = normalizeItems(itemsValue, renamed)
  const ids = new Set(items.map((item) => item.id))
  const restoreId = (id: unknown) => typeof id === 'string' ? renamed.get(id) ?? id : null
  const current = restoreId(currentIdValue)
  const currentId = current && ids.has(current) ? current : null
  const history = Array.isArray(historyValue)
    ? historyValue.map(restoreId).filter((id): id is string => id !== null && ids.has(id))
    : []
  return { items, currentId, history: pushHistory(history, currentId) }
}

/** 单条列表记录：修正模式、当前曲目和历史，丢弃指向不存在条目的引用 */
export function normalizeRecord(value: unknown, fallbackName: string, fallbackId: string): PlaylistRecord | null {
  if (!record(value)) return null
  const { items, currentId, history } = normalizeCursor(value.items, value.currentId, value.history)
  return {
    id: typeof value.id === 'string' && value.id.trim() ? value.id : fallbackId,
    name: normalizeName(value.name, fallbackName),
    items,
    mode: isPlaybackMode(value.mode) ? value.mode : DEFAULT_PLAYBACK_MODE,
    currentId,
    history,
    createdAt: typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) ? value.createdAt : Date.now(),
  }
}

/** 列表库：没有可用列表时补一个默认列表；activeId 必须指向存在的列表 */
export function normalizeLibrary(value: unknown): PlaylistLibrary | null {
  if (!record(value) || !Array.isArray(value.playlists)) return null
  const playlists: PlaylistRecord[] = []
  const usedIds = new Set<string>()
  const usedNames: string[] = []
  for (const entry of value.playlists) {
    const candidate = normalizeRecord(entry, '未命名列表', createPlaylistId())
    if (!candidate) continue
    const id = usedIds.has(candidate.id) ? createPlaylistId() : candidate.id
    usedIds.add(id)
    const name = uniqueName(usedNames, candidate.name)
    usedNames.push(name)
    playlists.push({ ...candidate, id, name })
  }
  if (!playlists.length) return createLibrary()
  const activeId = typeof value.activeId === 'string' && usedIds.has(value.activeId)
    ? value.activeId
    : playlists[0]!.id
  return { playlists, activeId }
}

// ── 存档 / 导入导出 ───────────────────────────────────────────────────

export function serializeLibrary(library: PlaylistLibrary): string {
  // 保存前再校验一遍：运行期地址（File / blob / stream）不能写进存档
  const playlists = library.playlists.map((playlist) => {
    const normalized = normalizeRecord(playlist, DEFAULT_PLAYLIST_NAME, playlist.id)!
    return {
      id: playlist.id,
      name: playlist.name,
      items: normalized.items,
      mode: normalized.mode,
      currentId: normalized.currentId,
      history: normalized.history,
      createdAt: playlist.createdAt,
    }
  })
  const activeId = playlists.some((playlist) => playlist.id === library.activeId)
    ? library.activeId
    : playlists[0]?.id ?? ''
  return JSON.stringify({ version: LIBRARY_VERSION, activeId, playlists })
}

/**
 * 解析存档文本。兼容三种来源：
 *   - 本程序导出的整库（version: 2 + playlists）
 *   - 旧版单列表存档（version: 1 + items）
 *   - 只有 items 的裸列表对象
 */
export function parseLibraryText(text: string): PlaylistLibrary {
  const value: unknown = JSON.parse(text)
  if (!record(value)) throw new Error('播放列表文件内容不是对象')

  if (Array.isArray(value.playlists)) {
    if (!value.playlists.length) throw new Error('播放列表文件里没有列表')
    const library = normalizeLibrary(value)
    if (!library) throw new Error('播放列表文件格式不受支持')
    return library
  }

  if (Array.isArray(value.items)) {
    const name = typeof value.name === 'string' && value.name.trim() ? value.name : '导入的列表'
    const item = normalizeRecord({ ...value, id: createPlaylistId(), name }, name, createPlaylistId())
    if (!item) throw new Error('播放列表文件里没有可用歌曲')
    return { playlists: [item], activeId: item.id }
  }

  throw new Error('播放列表文件格式不受支持')
}

/** 把导入的列表并进当前库：新 id、同名自动加序号，返回合并结果 */
export function mergeLibrary(
  target: PlaylistLibrary,
  imported: PlaylistLibrary,
): { library: PlaylistLibrary; names: string[] } {
  const playlists = [...target.playlists]
  const names = playlists.map((playlist) => playlist.name)
  const addedNames: string[] = []
  for (const entry of imported.playlists) {
    const name = uniqueName(names, entry.name)
    names.push(name)
    addedNames.push(name)
    playlists.push({ ...entry, id: createPlaylistId(), name, createdAt: Date.now() })
  }
  const activeId = playlists.some((playlist) => playlist.id === target.activeId)
    ? target.activeId
    : playlists[0]!.id
  return { library: { playlists, activeId }, names: addedNames }
}

/**
 * 只留下指定 id 的列表（导出勾选「只导这几份」用）。
 *
 * - 顺序按原库顺序，不按传入 ids 的顺序；
 * - 不认识的 id 直接忽略；
 * - 一份都没选中返回 null，由调用方提示「没有勾选任何列表」。
 */
export function selectPlaylists(library: PlaylistLibrary, ids: readonly string[]): PlaylistLibrary | null {
  const wanted = new Set(ids)
  const playlists = library.playlists.filter((record) => wanted.has(record.id))
  if (!playlists.length) return null
  return { playlists, activeId: playlists[0]!.id }
}

/** 单条列表转换成播放核心认识的数据结构 */
export function toPlaylistData(record: PlaylistRecord): PlaylistData {
  return { items: record.items, currentId: record.currentId, mode: record.mode, history: record.history }
}

/**
 * 同一首歌再次加入时，把新条目合进队列里已有的那条。
 *
 * 字段优先级**故意不统一**，因为「新值」的可信度不一样：
 *   - `title`：**新值优先**。旧值可能是占位标题（`B站 视频 · BVxxx`），
 *     解析出来的真实标题应该能替换它。
 *   - `artist` / `cover`：**已有值优先**，只补全缺失。队列里已经拿到更完整的信息时，
 *     不能被粗糙的新条目覆盖。
 *
 * 没有任何字段可变时返回原对象（引用不变），调用方可以据此跳过写入。
 */
export function mergeTrackMetadata(item: PlaylistTrack, incoming: PlaylistTrack): PlaylistTrack {
  const next = {
    ...item,
    title: incoming.title || item.title,
    artist: item.artist || incoming.artist,
    cover: item.cover || incoming.cover,
  }
  return next.title === item.title && next.artist === item.artist && next.cover === item.cover ? item : next
}

/**
 * 两个条目数组的 id 顺序是否完全相同（纯函数）。
 *
 * 「追加到播放队列」「下一首播放」用它判断一次操作有没有真的改变队列顺序：
 * 没变就不要 `setItems`，也不要提示「已移动」。
 * 只比 id —— 标题 / 作者 / 封面被补全不算顺序变化。
 */
export function sameOrder(a: readonly PlaylistTrack[], b: readonly PlaylistTrack[]): boolean {
  if (a.length !== b.length) return false
  return a.every((item, index) => item.id === b[index]!.id)
}

/** 以歌曲 ID 定位插入点，null 表示末尾。失效的拖放不改变原列表。 */
export function moveTrackBefore(items: readonly PlaylistTrack[], id: string, before: string | null) {
  const from = items.findIndex(item => item.id === id)
  const at = before === null ? items.length : items.findIndex(item => item.id === before)
  if (from < 0 || at < 0 || from === at || from + 1 === at) return items
  const result = [...items]
  result.splice(from, 1)
  result.splice(at > from ? at - 1 : at, 0, items[from]!)
  return result
}

/** 来源歌单只调整共有歌曲的顺序，保留队列独有的歌曲位置和播放端补齐的元信息。 */
export function orderQueueByList(queue: readonly PlaylistTrack[], list: readonly PlaylistTrack[]) {
  const byId = new Map(queue.map(track => [track.id, track]))
  const shared = list.filter(track => byId.has(track.id))
  const ids = new Set(shared.map(track => track.id))
  let cursor = 0
  return queue.map(track => ids.has(track.id) ? byId.get(shared[cursor++]!.id)! : track)
}

/**
 * 「下一首播放」：把一首歌插到播放队列里**当前曲目**的下一个位置（纯函数）。
 *
 *   - 队列里已经有同一首 → 先把它摘掉再插入，不会出现两条重复；
 *   - 当前曲目自己 → 原样返回（不能把自己挪到自己后面）；
 *   - 没有当前曲目（或它已不在队列里）→ 插到最前面。
 */
export function insertAfterCurrent(
  queueItems: readonly PlaylistTrack[],
  currentId: string | null,
  track: PlaylistTrack,
): { items: PlaylistTrack[]; moved: boolean } {
  if (currentId !== null && track.id === currentId) return { items: [...queueItems], moved: false }
  const existing = queueItems.find((item) => item.id === track.id)
  const rest = queueItems.filter((item) => item.id !== track.id)
  const anchorIndex = currentId === null ? -1 : rest.findIndex((item) => item.id === currentId)
  const at = anchorIndex < 0 ? 0 : anchorIndex + 1
  const inserted = existing ? mergeTrackMetadata(existing, track) : track
  return { items: [...rest.slice(0, at), inserted, ...rest.slice(at)], moved: Boolean(existing) }
}

/**
 * 把一个列表追加到播放队列末尾（纯函数）：
 *
 *   - 队列里**不在**目标列表的条目保持原顺序在前面；
 *   - 目标列表的歌曲按它在列表里的顺序接在后面；
 *   - 同一个 id 在队列里已经有了 → **不重复插入**，而是把已有条目移到新位置上
 *     （保持队列里的标题 / 封面，只用目标列表补全缺的字段）。
 *
 * 返回新条目数组，以及「新增」「被移动」的条数（用来给界面提示）。
 */
export function appendItems(
  queueItems: readonly PlaylistTrack[],
  incomingItems: readonly PlaylistTrack[],
): { items: PlaylistTrack[]; added: number; moved: number } {
  const existing = new Map(queueItems.map((item) => [item.id, item]))
  const incomingIds = new Set(incomingItems.map((item) => item.id))
  const kept = queueItems.filter((item) => !incomingIds.has(item.id))
  let added = 0
  let moved = 0
  const appended = incomingItems.map((incoming) => {
    const found = existing.get(incoming.id)
    if (!found) {
      added += 1
      return incoming
    }
    moved += 1
    return mergeTrackMetadata(found, incoming)
  })
  return { items: [...kept, ...appended], added, moved }
}
