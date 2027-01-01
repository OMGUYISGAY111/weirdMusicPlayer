import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import type { Feedback } from '@/features/tasks'
import { defineStore } from 'pinia'
import { createPlaylist } from '../playlist/playlist'
import type { PlaylistTrack } from '../playlist/playlist'
import { resolveTrack } from '../playlist/hostAdapter'
import { connectPlaylistPlayback, createQueuePlayback } from '../playlist/playbackAdapter'
import type { PlaybackController } from '../playback/types'
import {
  createPlaylistLibraryPersistence,
  createQueuePersistence,
  libraryFileText,
} from '../playlist/persistence'
import {
  activeRecord,
  appendItems,
  createPlaylistId,
  createRecord,
  insertAfterCurrent,
  mergeLibrary,
  mergeTrackMetadata,
  moveTrackBefore,
  orderQueueByList,
  normalizeName,
  parseLibraryText,
  sameOrder,
  selectPlaylists,
  serializeLibrary,
  toPlaylistData,
  uniqueName,
  type PlaylistLibrary,
} from '../playlist/library'
import { host } from '../bridge/host'

/** 加进列表的结果：界面用它提示「已加入 XX」或「XX 里已有」 */
export interface AddToPlaylistResult {
  playlistId: string
  playlistName: string
  added: number
  /** 本次没有新增曲目，仅补全已有条目的元信息 */
  existing: boolean
}

/** 覆盖 / 追加 / 插队的结果；message 直接拿去显示 */
export interface QueueUpdateResult {
  ok: boolean
  message: string
}

/** 导入 / 导出的结果；message 为空表示用户取消，界面不必提示 */
export interface PlaylistTransferResult {
  ok: boolean
  message: string
}

/**
 * 三份状态分别保存：
 *
 *   - 选中列表（activeId）：界面上正在浏览 / 编辑的歌单，切换它只改选中项，不碰播放器；
 *   - 播放队列（`queue` 核心 + `music-player.queue.v1`）：播放器自己的一份歌曲列表，
 *     **独立于所有歌单**。「下一首播放」「立即播放」「追加到播放队列」「覆盖播放队列」只动它；
 *   - 来源标记（playerListId）：队列是从哪份歌单载入的，供来源提示和手动排序使用。
 *     歌单的内容 / 顺序永远不被播放操作改写；删掉这份歌单也只是摘掉标记，播放不中断。
 *
 * 实现上只有一个播放核心 + 一份歌单库 + 一份队列存档：
 *   - 歌单的内容与顺序写入 `music-player.playlists.v2`；
 *   - 队列的条目 / 当前曲目 / 模式 / 历史只写 `music-player.queue.v1`；
 *   - 从歌单开始播放 = 把那份歌单的歌曲**复制**进队列（`playFrom`），之后再怎么插队 / 追加都与歌单无关。
 */
export const usePlaylistStore = defineStore('playlist', () => {
  const storageError = shallowRef('')
  const persistence = createPlaylistLibraryPersistence(
    () => window.localStorage,
    (message) => { storageError.value = message },
  )
  const queuePersistence = createQueuePersistence(
    () => window.localStorage,
    // 只有失败才报，成功不要去清已经存在的歌单存储错误
    (message) => { if (message) storageError.value = message },
  )

  const library = shallowRef<PlaylistLibrary>(persistence.load())

  // 队列独立存档；第一次用（或从老版本升级）就按「当前选中的歌单」复制一份出来
  const savedQueue = queuePersistence.load()
  const queue = createPlaylist(resolveTrack, {
    initial: savedQueue ?? toPlaylistData(activeRecord(library.value)),
  })
  const state = shallowRef(queue.snapshot())
  const playback = createQueuePlayback(queue, () => state.value)
  /** 队列从哪份歌单载入；用于来源提示和手动排序 */
  const playerListId = ref<string | null>(savedQueue ? savedQueue.sourceListId : library.value.activeId)

  let lastSaved = serializeLibrary(library.value)

  const playlists = computed(() => library.value.playlists)
  const activeId = computed(() => library.value.activeId)
  /** 选中（正在浏览）的歌单 */
  const active = computed(() => activeRecord(library.value))
  /** 队列的来源歌单（可能已经被删） */
  const player = computed(() => library.value.playlists.find((record) => record.id === playerListId.value) ?? null)
  /** 播放队列在界面上的名字：它是一份独立列表，不再借歌单名 */
  const queueName = computed(() => '播放队列')
  /** 来源歌单的名字，没有就是空串 */
  const queueSource = computed(() => player.value?.name ?? '')
  /** 选中歌单的曲目（永远是歌单自己的存档内容，不掺队列） */
  const activeItems = computed(() => active.value.items)
  const currentTrack = computed(() => state.value.items.find((item) => item.id === state.value.currentId))

  /** 写歌单库：内容没变就跳过，避免暂停 / 缓冲这类变化反复写 localStorage */
  function persist(next: PlaylistLibrary): void {
    library.value = next
    const text = serializeLibrary(next)
    if (text === lastSaved) return
    lastSaved = text
    persistence.save(next)
  }

  /** 写队列存档：内容没变时适配器内部会跳过 */
  function saveQueue(): void {
    queuePersistence.save({
      sourceListId: playerListId.value,
      items: state.value.items,
      currentId: state.value.currentId,
      mode: state.value.mode,
      history: state.value.history,
    })
  }

  onScopeDispose(queue.subscribe((value) => {
    state.value = value
    saveQueue()
  }))
  onScopeDispose(() => queue.dispose())

  // ── 歌单管理（只碰歌单库） ──────────────────────────────────────────

  /** 切换正在浏览的歌单：只改选中项，播放器完全不动 */
  function activate(id: string): void {
    if (id === library.value.activeId) return
    if (!library.value.playlists.some((record) => record.id === id)) return
    persist({ ...library.value, activeId: id })
  }

  /** 新建歌单并选中它（不影响正在播放的队列） */
  function create(name?: string): string {
    const record = createRecord(
      createPlaylistId(),
      uniqueName(playlists.value.map((entry) => entry.name), name ?? '新建列表'),
    )
    persist({ ...library.value, playlists: [...library.value.playlists, record], activeId: record.id })
    return record.id
  }

  function rename(id: string, name: string): void {
    const clean = normalizeName(name, '')
    if (!clean) return
    const others = playlists.value.filter((record) => record.id !== id).map((record) => record.name)
    const finalName = uniqueName(others, clean)
    persist({
      ...library.value,
      playlists: library.value.playlists.map((record) => record.id === id ? { ...record, name: finalName } : record),
    })
  }

  /** 删除歌单：只剩一个时不允许删；**不影响播放队列**，只摘掉来源标记 */
  function removePlaylist(id: string): void {
    if (library.value.playlists.length <= 1) return
    if (!library.value.playlists.some((record) => record.id === id)) return
    const remaining = library.value.playlists.filter((record) => record.id !== id)
    persist({
      ...library.value,
      playlists: remaining,
      activeId: library.value.activeId === id ? remaining[0]!.id : library.value.activeId,
    })
    if (playerListId.value === id) {
      playerListId.value = null
      saveQueue()
    }
  }

  // ── 播放 ────────────────────────────────────────────────────────────

  /** 播放器自己的继续 / 重播（底部播放条用），不碰歌单 */
  function play(id?: string): Promise<void> {
    return queue.play(id)
  }

  /**
   * 从某份歌单开始播放：把这份歌单的歌曲**复制**成播放队列（歌单本身不动），再播指定曲目。
   * 队列已经是这份歌单载入的，就不重置队列，只切到（必要时先补进）这一首。
   */
  async function playFrom(listId: string, trackId?: string): Promise<void> {
    const target = library.value.playlists.find((record) => record.id === listId)
    if (!target) throw new Error('播放列表不存在')
    if (listId !== library.value.activeId) persist({ ...library.value, activeId: listId })

    if (listId !== playerListId.value) {
      playerListId.value = listId
      queue.replace(toPlaylistData(target))
      saveQueue()
      await queue.play(trackId)
      return
    }

    // 同一个来源：队列里没有这首（比如之前被移除了）就先插到当前曲目后面再播
    if (trackId && !state.value.items.some((item) => item.id === trackId)) {
      const track = target.items.find((item) => item.id === trackId)
      if (track) {
        queue.setItems(insertAfterCurrent(state.value.items, state.value.currentId, {
          ...track,
          source: { ...track.source },
        }).items)
      }
    }
    await queue.play(trackId)
  }

  /**
   * 用某份歌单覆盖播放队列（队列变成这份歌单的副本）并开始播放。
   * 歌单本身不变；侧边栏的「覆盖播放队列」用它。
   */
  async function replaceQueueAndPlay(id: string): Promise<QueueUpdateResult> {
    const target = library.value.playlists.find((record) => record.id === id)
    if (!target) return { ok: false, message: '播放列表不存在' }
    if (!target.items.length) return { ok: false, message: `「${target.name}」是空列表，没有可播放的歌曲` }

    const wasSource = id === playerListId.value
    if (id !== library.value.activeId) persist({ ...library.value, activeId: id })
    playerListId.value = id
    queue.replace(toPlaylistData(target))
    saveQueue()
    await queue.play()
    return {
      ok: true,
      message: wasSource
        ? `${queueName.value}已按「${target.name}」重新载入（${target.items.length} 首），正在播放`
        : `${queueName.value}已换成「${target.name}」（${target.items.length} 首），正在播放`,
    }
  }

  /**
   * 把某份歌单追加到队列末尾：不打断正在播的歌，只重排队列；
   * 队列里已有的同一首歌被移到新加的位置（见 `appendItems`），歌单本身不变。
   */
  function appendToQueue(id: string): QueueUpdateResult {
    const target = library.value.playlists.find((record) => record.id === id)
    if (!target) return { ok: false, message: '播放列表不存在' }
    if (!target.items.length) return { ok: false, message: `「${target.name}」是空列表，没有可加入的歌曲` }

    const current = state.value.items
    const next = appendItems(current, target.items)
    const unchanged = sameOrder(next.items, current)

    if (unchanged) {
      return { ok: true, message: `「${target.name}」的歌曲已经在${queueName.value}末尾，顺序没有变化` }
    }

    queue.setItems(next.items)
    const parts = [`已把「${target.name}」的 ${target.items.length} 首追加到${queueName.value}末尾`]
    if (next.moved) parts.push(`其中 ${next.moved} 首原本就在队列里，已移到新位置`)
    return { ok: true, message: parts.join('，') }
  }

  /**
   * 「下一首播放」：把一首歌插到**播放队列**里正在播放的下一首。
   * 只动队列（不碰任何歌单）；队列里已有同一首就把它移过去，不重复。
   */
  function insertNext(track: PlaylistTrack): QueueUpdateResult {
    const currentItems = state.value.items
    const playingId = state.value.currentId

    if (playingId !== null && playingId === track.id) {
      return { ok: true, message: `「${track.title}」正在播放，${queueName.value}没有变化` }
    }

    // 复制一份条目，避免两个列表共用同一个对象
    const incoming = { ...track, source: { ...track.source } }
    const next = insertAfterCurrent(currentItems, playingId, incoming)
    const anchor = playingId === null ? undefined : currentItems.find((item) => item.id === playingId)
    const unchanged = sameOrder(next.items, currentItems)

    if (unchanged) {
      return {
        ok: true,
        message: anchor
          ? `「${track.title}」已经在${queueName.value}的下一首，顺序没有变化`
          : `「${track.title}」已经在${queueName.value}最前面，顺序没有变化`,
      }
    }

    queue.setItems(next.items)
    return {
      ok: true,
      message: anchor
        ? `已把「${track.title}」放到「${anchor.title}」后面播放`
        : `已把「${track.title}」放到${queueName.value}最前面`,
    }
  }

  /**
   * 搜索结果「立即播放」：只动**播放队列**，不碰任何歌单。
   *   - 队列里没有这首 → 按「下一首播放」插到正在播放的那首后面，然后立刻播它；
   *   - 队列里已经有 → 直接跳过去播，队列顺序不变。
   */
  async function playNow(track: PlaylistTrack): Promise<QueueUpdateResult> {
    // 复制一份条目，避免和搜索结果 / 歌单共用同一个对象
    const incoming = { ...track, source: { ...track.source } }
    if (!state.value.items.some((item) => item.id === incoming.id)) {
      queue.setItems(insertAfterCurrent(state.value.items, state.value.currentId, incoming).items)
    }
    await queue.play(incoming.id)
    if (state.value.status === 'error') return { ok: false, message: `播放失败：${state.value.error}` }
    return { ok: true, message: `正在播放：${track.title}` }
  }

  /**
   * 连接播放端。播放核心只有一个（换列表只是换内容），
   * 所以整个应用只需要连接一次，不必随列表切换重连。
   */
  function connectPlayer(controller: PlaybackController): () => void {
    return connectPlaylistPlayback(queue, controller)
  }

  /**
   * 从播放队列里移除一首（歌单一个字都不动，也不影响「来源」标记）。
   * 移除正在播的那首时交给播放核心决定：停掉当前播放，当时在播就接着播下一首。
   */
  function removeFromQueue(trackId: string): void {
    if (!state.value.items.some((item) => item.id === trackId)) return
    queue.remove(trackId)
  }

  // ── 歌单条目（只改歌单库，永远不动队列） ────────────────────────────

  /**
   * 加进指定歌单。playlistId 为 null 表示「新建一个歌单并加入」，
   * 新建的歌单不会抢走当前选中，也不会影响正在播放的队列。
   */
  function addTo(playlistId: string | null, input: PlaylistTrack | PlaylistTrack[]): AddToPlaylistResult {
    const tracks = Array.isArray(input) ? input : [input]
    if (!tracks.length) throw new Error('请选择要加入的歌曲')
    const target = playlistId === null
      ? createRecord(createPlaylistId(), uniqueName(playlists.value.map(entry => entry.name), '新建列表'))
      : playlists.value.find(record => record.id === playlistId)
    if (!target) throw new Error('目标播放列表不存在')

    // 歌单里的已有歌曲保留原位置。整批追加只保存一次，不改变队列和当前歌单。
    const byId = new Map(target.items.map(track => [track.id, track]))
    const previousSize = byId.size
    for (const track of tracks) {
      const old = byId.get(track.id)
      byId.set(track.id, old ? mergeTrackMetadata(old, track) : track)
    }
    const updated = { ...target, items: [...byId.values()] }
    persist({
      ...library.value,
      playlists: playlistId === null
        ? [...playlists.value, updated]
        : playlists.value.map(record => record === target ? updated : record),
    })
    const added = byId.size - previousSize
    return { playlistId: target.id, playlistName: target.name, added, existing: added === 0 }
  }

  /**
   * 从某份歌单移除一首（默认当前选中的歌单）：只改歌单，队列里正在播的那份不受影响。
   * 歌单详情页会把地址栏里的歌单 id 显式传进来，避免和「选中列表」不一致时删错地方。
   */
  function removeTrack(trackId: string, listId: string = library.value.activeId): void {
    const record = library.value.playlists.find((entry) => entry.id === listId)
    if (!record || !record.items.some((item) => item.id === trackId)) return
    persist({
      ...library.value,
      playlists: library.value.playlists.map((entry) => entry.id === record.id
        ? {
            ...entry,
            items: entry.items.filter((item) => item.id !== trackId),
            history: entry.history.filter((id) => id !== trackId),
            currentId: entry.currentId === trackId ? null : entry.currentId,
          }
        : entry),
    })
  }

  function moveTrack(listId: string, id: string, before: string | null) {
    const record = playlists.value.find(list => list.id === listId)
    if (!record) return
    const items = moveTrackBefore(record.items, id, before)
    if (items === record.items) return
    persist({
      ...library.value,
      playlists: playlists.value.map(list => list === record ? { ...list, items } : list),
    })
    const queueItems = state.value.items
    if (playerListId.value !== listId || !queueItems.some(track => track.id === id)) return
    const ordered = orderQueueByList(queueItems, items)
    if (!sameOrder(ordered, queueItems)) queue.setItems(ordered)
  }

  /** 清空某份歌单（默认当前选中的歌单）：同上，只影响这一份 */
  function clearActive(listId: string = library.value.activeId): void {
    const record = library.value.playlists.find((entry) => entry.id === listId)
    if (!record) return
    persist({
      ...library.value,
      playlists: library.value.playlists.map((entry) => entry.id === record.id
        ? { ...entry, items: [], currentId: null, history: [] }
        : entry),
    })
  }

  // 按实际宿主调用记录状态，侧栏、导出对话框与皮肤按钮共用同一把锁。
  const transfers = ref<Record<'import' | 'export', Feedback>>({ import: { state: 'idle' }, export: { state: 'idle' } })
  const transferring = computed(() => Object.values(transfers.value).some(t => t.state === 'running'))
  async function transfer(key: keyof typeof transfers.value, run: () => Promise<PlaylistTransferResult>) {
    if (transferring.value) return { ok: false, message: '正在处理歌单文件' }
    transfers.value[key] = { state: 'running' }
    let result: PlaylistTransferResult
    try { result = await run() }
    catch (error) { result = { ok: false, message: String(error) || '文件操作失败' } }
    transfers.value[key] = {
      state: result.ok ? 'success' : result.message ? 'failure' : 'idle', detail: result.message,
    }
    return result
  }

  // ── 导入 / 导出 ─────────────────────────────────────────────────────

  /**
   * 导出播放列表。传 ids 就只导出勾中的那几份（导出对话框用），不传就是整库。
   * 文件格式不变（还是整库 JSON），导入时照样按列表合并。
   */
  async function saveFile(ids?: readonly string[]): Promise<PlaylistTransferResult> {
    const subset = ids === undefined ? library.value : selectPlaylists(library.value, ids)
    if (!subset) return { ok: false, message: '没有勾选任何列表' }
    const result = await host.exportPlaylists(libraryFileText(subset))
    if (!result.ok) return { ok: false, message: result.error || '导出失败' }
    if (result.canceled) return { ok: false, message: '' }
    const names = subset.playlists.map((record) => `「${record.name}」`).join('')
    return { ok: true, message: `已导出 ${subset.playlists.length} 个列表：${names}（${result.path}）` }
  }

  async function readFile(): Promise<PlaylistTransferResult> {
    const result = await host.importPlaylists()
    if (!result.ok) return { ok: false, message: result.error || '导入失败' }
    if (result.canceled || !result.text) return { ok: false, message: '' }
    try {
      const imported = parseLibraryText(result.text)
      const merged = mergeLibrary(library.value, imported)
      persist(merged.library)
      return { ok: true, message: `已导入 ${merged.names.length} 个列表：${merged.names.join('、')}` }
    } catch (error) {
      return { ok: false, message: `导入失败：${error instanceof Error ? error.message : String(error)}` }
    }
  }

  return {
    // 状态
    state, playback, currentTrack, storageError, playlists, activeId, active, library,
    activeItems, player, queueName, queueSource, playerListId,
    // 歌单管理（只影响选中项 / 歌单库）
    activate, create, rename, removePlaylist,
    // 歌单条目
    addTo, moveTrack, removeTrack, clearActive,
    // 播放：play 是播放器自己的操作，playFrom 会把某份歌单载入队列
    play, playFrom, pause: queue.pause, resume: queue.resume, next: queue.next, previous: queue.previous,
    setMode: queue.setMode, canNext: queue.canNext, canPrevious: queue.canPrevious,
    connectPlayer,
    // 用别的歌单覆盖 / 追加当前播放队列
    replaceQueueAndPlay, appendToQueue,
    // 单曲：插到正在播放的下一首 / 只进播放队列并立刻播（搜索结果「立即播放」）
    insertNext, playNow, removeFromQueue,
    // 导入导出
    transfers, transferring,
    exportToFile: (ids?: readonly string[]) => transfer('export', () => saveFile(ids)),
    importFromFile: () => transfer('import', readFile),
  }
})
