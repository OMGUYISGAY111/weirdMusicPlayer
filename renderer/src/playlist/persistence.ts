import type { PlaybackMode, PlaylistTrack } from './playlist'
import type { PlaylistLibrary } from './library'
import {
  DEFAULT_PLAYLIST_NAME,
  LIBRARY_VERSION,
  createLibrary,
  createPlaylistId,
  isPlaybackMode,
  normalizeItems,
  normalizeRecord,
  parseLibraryText,
  serializeLibrary,
} from './library.ts'

/**
 * 列表库 + 播放队列的存储适配器（localStorage）。
 * 只负责「读出来 / 写回去」，校验和格式都在 playlist/library.ts。
 *
 * 这个文件同时被 node --test 直接加载（类型擦除），运行时的跨模块 import 必须带扩展名。
 */

/** 多列表存档（v2） */
export const PLAYLIST_LIBRARY_STORAGE_KEY = 'music-player.playlists.v2'
/** 旧版单列表存档，只在升级时读取一次 */
export const LEGACY_PLAYLIST_STORAGE_KEY = 'music-player.playlist.v1'
/** 播放队列存档：**独立于歌单**，歌单内容变化不会写到这里，反之亦然 */
export const QUEUE_STORAGE_KEY = 'music-player.queue.v1'

type StorageAccess = () => Pick<Storage, 'getItem' | 'setItem'>

export interface PlaylistLibraryPersistence {
  load(): PlaylistLibrary
  save(library: PlaylistLibrary): void
}

/** 单列表存档（v1）→ 一个名为「我的音乐」的列表 */
function fromLegacyText(text: string): PlaylistLibrary | null {
  const record = normalizeRecord(JSON.parse(text), DEFAULT_PLAYLIST_NAME, createPlaylistId())
  if (!record) return null
  return { playlists: [{ ...record, name: DEFAULT_PLAYLIST_NAME }], activeId: record.id }
}

/** 存储适配器独立于核心；注入 localStorage 或其他同步存储均可。 */
export function createPlaylistLibraryPersistence(
  getStorage: StorageAccess,
  report: (message: string) => void = () => {},
): PlaylistLibraryPersistence {
  function load(): PlaylistLibrary {
    try {
      const storage = getStorage()
      const text = storage.getItem(PLAYLIST_LIBRARY_STORAGE_KEY)
      if (text !== null) return parseLibraryText(text)

      // 从旧版单列表升级：读成功顺手写成 v2，旧键保留（不销毁用户数据）
      const legacy = storage.getItem(LEGACY_PLAYLIST_STORAGE_KEY)
      if (legacy !== null) {
        const migrated = fromLegacyText(legacy)
        if (migrated) {
          try { storage.setItem(PLAYLIST_LIBRARY_STORAGE_KEY, serializeLibrary(migrated)) } catch { /* 写不进去就先用内存里的 */ }
          return migrated
        }
      }

      return createLibrary()
    } catch {
      report('无法读取已保存的播放列表，本次使用空列表。')
      return createLibrary()
    }
  }

  function save(library: PlaylistLibrary): void {
    try {
      getStorage().setItem(PLAYLIST_LIBRARY_STORAGE_KEY, serializeLibrary(library))
      report('')
    } catch {
      report('播放列表保存失败，本次变更可能无法在重启后恢复。')
    }
  }

  return { load, save }
}

/** 存档文件头：导出时带上版本号，导入时也接受旧版单列表 */
export function libraryFileText(library: PlaylistLibrary): string {
  const parsed = JSON.parse(serializeLibrary(library)) as Record<string, unknown>
  return JSON.stringify({ version: LIBRARY_VERSION, exportedAt: new Date().toISOString(), ...parsed }, null, 2)
}

// ── 播放队列（独立于歌单） ──────────────────────────────────────────────

/** 队列存档：条目 / 当前曲目 / 模式 / 历史，外加「从哪份歌单载入」的来源标记 */
export interface SavedQueue {
  /** 队列是从哪份歌单载入的；只用于界面上的 ♪ 和「来源」，歌单删了也不影响队列 */
  sourceListId: string | null
  items: readonly PlaylistTrack[]
  currentId: string | null
  mode: PlaybackMode
  history: readonly string[]
}

export interface QueuePersistence {
  /** 没有存档（第一次用 / 老版本升级）时返回 null，由调用方用「当前歌单」种一份 */
  load(): SavedQueue | null
  save(queue: SavedQueue): void
}

/**
 * 播放队列的 localStorage 适配器。
 * 校验跟歌单一样：坏条目、重复 id、运行期地址（`File` / `blob:` / `stream:`）一律丢掉；
 * 序列化文本没变就不写盘，暂停 / 缓冲这类状态变化不会反复写。
 */
export function createQueuePersistence(
  getStorage: StorageAccess,
  report: (message: string) => void = () => {},
): QueuePersistence {
  let lastText: string | null = null

  function load(): SavedQueue | null {
    try {
      const text = getStorage().getItem(QUEUE_STORAGE_KEY)
      if (text === null) return null
      lastText = text
      const value: unknown = JSON.parse(text)
      if (typeof value !== 'object' || value === null) return null
      const raw = value as Record<string, unknown>
      const items = normalizeItems(raw.items)
      const ids = new Set(items.map((item) => item.id))
      const currentId = typeof raw.currentId === 'string' && ids.has(raw.currentId) ? raw.currentId : null
      const history = Array.isArray(raw.history)
        ? raw.history.filter((id): id is string => typeof id === 'string' && ids.has(id)).slice(-100)
        : []
      if (currentId && history.at(-1) !== currentId) history.push(currentId)
      return {
        sourceListId: typeof raw.sourceListId === 'string' && raw.sourceListId.trim() ? raw.sourceListId : null,
        items,
        currentId,
        mode: isPlaybackMode(raw.mode) ? raw.mode : 'sequential',
        history: history.slice(-100),
      }
    } catch {
      report('无法读取已保存的播放队列，本次从空白队列开始。')
      return null
    }
  }

  function save(queue: SavedQueue): void {
    try {
      const items = normalizeItems(queue.items)
      const ids = new Set(items.map((item) => item.id))
      const text = JSON.stringify({
        version: 1,
        sourceListId: queue.sourceListId,
        items,
        currentId: queue.currentId !== null && ids.has(queue.currentId) ? queue.currentId : null,
        mode: queue.mode,
        history: queue.history.filter((id) => ids.has(id)).slice(-100),
      })
      if (text === lastText) return
      lastText = text
      getStorage().setItem(QUEUE_STORAGE_KEY, text)
      report('')
    } catch {
      report('播放队列保存失败，本次变更可能无法在重启后恢复。')
    }
  }

  return { load, save }
}
