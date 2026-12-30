import type { PlaybackSource, PlaybackStatus } from '../playback/types'
import type { RemoteSourceKey } from '../search/sourceKeys'
import { mergeTrackMetadata, pushHistory } from './library.ts'
import { DEFAULT_PLAYBACK_MODE, type PlaybackMode } from './modes.ts'

/** 列表只保存原始来源；视频临时播放地址在播放时解析。 */
export interface PlaylistTrack {
  id: string
  title: string
  artist?: string
  cover?: string
  source: { kind: RemoteSourceKey; url: string } | ({ kind: 'audio' } & PlaybackSource)
}

export interface PlaylistPlayer {
  load(source: PlaybackSource): void
  play(): Promise<void>
  pause(): void
  /** 当前播放进度（秒），重试同一首时用来回到原来的位置。 */
  position?(): number
  seek?(seconds: number): void
}

/** 可恢复的数据，不含播放状态、临时流地址和媒体进度。 */
export interface PlaylistData {
  items: readonly PlaylistTrack[]
  currentId: string | null
  mode: PlaybackMode
  history: readonly string[]
}

export interface PlaylistState {
  items: readonly PlaylistTrack[]
  currentId: string | null
  status: PlaybackStatus
  error: string
  source: PlaybackSource | null
  mode: PlaybackMode
  /** 最近播放记录，随机播放时用于返回上一首。 */
  history: readonly string[]
  /** 排队中的自动重试倒计时（秒）；0 表示没有自动重试。 */
  autoRetryIn: number
}

/** 播放键在准备和播放期间均可暂停，解析阶段的暂停会撤销本次请求。 */
export function isPreparing(status: PlaylistState['status']): boolean {
  return status === 'resolving' || status === 'loading' || status === 'buffering'
}

export function canPausePlayback(status: PlaylistState['status']): boolean {
  return status === 'playing' || isPreparing(status)
}

/** 自动重试的等待秒数：5s、10s、20s，用完就需要用户手动重试。 */
const AUTO_RETRY_DELAYS = [5, 10, 20] as const

/** 无 Vue、宿主或组件依赖。解析器和播放端均由调用方注入。 */
export function createPlaylist(
  resolve: (track: PlaylistTrack, signal: AbortSignal) => Promise<PlaybackSource>,
  options: { random?: () => number; initial?: PlaylistData } = {},
) {
  const initial = options.initial
  let state: PlaylistState = {
    items: initial?.items.map((item) => ({ ...item, source: { ...item.source } })) ?? [],
    currentId: initial?.currentId ?? null,
    status: initial?.currentId ? 'paused' : 'idle',
    error: '', source: null,
    mode: initial?.mode ?? DEFAULT_PLAYBACK_MODE,
    history: initial ? [...initial.history] : [],
    autoRetryIn: 0,
  }
  const random = options.random ?? Math.random
  let player: PlaylistPlayer | null = null
  let playback: AbortController | undefined
  // 同一个信号既撤销宿主请求，也拦住已经返回、尚未应用的旧结果。
  function beginPlayback(): AbortSignal {
    playback?.abort()
    playback = new AbortController()
    return playback.signal
  }

  // 只有队列的暂停命令会挂起音源。媒体自身也可能在报告错误前先发 pause。
  let pausedSource: 'ready' | 'failed' | null = null
  /** 出错时的播放进度；重试同一首时从这里继续（切歌/正常播放/播完后清空）。 */
  let retryAt = 0
  let autoRetryTimer: ReturnType<typeof setInterval> | undefined
  let autoRetryAttempt = 0
  const listeners = new Set<(state: PlaylistState) => void>()
  const patch = (changes: Partial<PlaylistState>) => {
    if (changes.source === null) pausedSource = null
    state = { ...state, ...changes }
    for (const listener of listeners) listener(state)
  }
  const index = () => state.items.findIndex((item) => item.id === state.currentId)

  /** 取消排队中的自动重试；reset 为真时同时清零重试次数（用户手动操作或播放成功）。 */
  function stopAutoRetry(reset = true): void {
    if (autoRetryTimer !== undefined) {
      clearInterval(autoRetryTimer)
      autoRetryTimer = undefined
    }
    if (state.autoRetryIn !== 0) patch({ autoRetryIn: 0 })
    if (reset) autoRetryAttempt = 0
  }

  /** 出错后按 5/10/20 秒自动重试同一首（play() 会 seek 回 retryAt）；用完后保留错误等用户手动重试。 */
  function scheduleAutoRetry(message: string): void {
    stopAutoRetry(false)
    const delay = AUTO_RETRY_DELAYS[autoRetryAttempt]
    if (delay === undefined) {
      patch({ status: 'error', error: message, autoRetryIn: 0 })
      return
    }
    autoRetryAttempt += 1
    let left = delay
    autoRetryTimer = setInterval(() => {
      left -= 1
      if (left > 0) {
        patch({ autoRetryIn: left })
        return
      }
      void startTrack(state.currentId, true)
    }, 1000)
    // 先登记定时器，订阅者在收到错误的同一帧就能取消它。
    patch({ status: 'error', error: message, autoRetryIn: left })
  }

  function add(track: PlaylistTrack): string {
    if (!state.items.some((item) => item.id === track.id)) {
      patch({ items: [...state.items, { ...track, source: { ...track.source } }] })
    }
    return track.id
  }

  /**
   * 用解析到的真实信息补全条目：不复制条目、不改来源。
   *
   * 合并规则只有一份，在 `library.ts` 的 `mergeTrackMetadata`（标题可被新值替换，
   * 作者 / 封面只在缺失时补全）。这里不再自己写一遍优先级。
   */
  function updateMetadata(id: string, metadata: Pick<PlaylistTrack, 'title' | 'artist' | 'cover'>): void {
    const existing = state.items.find((item) => item.id === id)
    if (!existing) return
    const updated = mergeTrackMetadata(existing, { ...existing, ...metadata })
    if (updated === existing) return
    patch({ items: state.items.map((item) => item.id === id ? updated : item) })
  }

  function play(id = state.currentId ?? state.items[0]?.id): Promise<void> {
    return startTrack(id, false)
  }

  async function startTrack(id: string | null | undefined, automatic: boolean): Promise<void> {
    const track = state.items.find((item) => item.id === id)
    if (!track) return
    // 只有这次定时触发的请求保留退避次数。解析期间手动切歌仍然重新计数。
    stopAutoRetry(!automatic)
    // 同一首在出错后重试：回到失败时的进度，而不是从 0 开始。
    // 进度存在 retryAt 里，这样即使重试时解析也失败（比如 60s 超时），下一次重试仍能接上。
    const retry = track.id === state.currentId
      && (state.status === 'error' || !state.source || pausedSource === 'failed')
    if (!retry) retryAt = 0
    const resumeAt = retry ? retryAt : 0
    const signal = beginPlayback()
    const target = player
    const hadSource = !!state.source
    const history = pushHistory(state.history, track.id)
    patch({ currentId: track.id, status: 'resolving', error: '', source: null, history })
    try {
      if (signal.aborted) return
      if (!target) throw new Error('播放器尚未连接')
      // 在等待新音源前卸掉旧音源，清空时间、缓冲和恢复任务。重试位置已独立保存。
      if (hadSource) target.load({})
      const source = await resolve(track, signal)
      if (signal.aborted) return
      if (!source.file && !source.url) throw new Error('没有可播放的音频地址')
      patch({ source, status: 'loading' })
      if (signal.aborted) return
      target.load(source)
      if (signal.aborted) return
      if (resumeAt > 0) target.seek?.(resumeAt)
      await playLoaded(target, signal, resumeAt)
    } catch (error) {
      if (signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      if (!target) patch({ status: 'error', error: message, autoRetryIn: 0 })
      else if (state.source) fail(message)
      else scheduleAutoRetry(message)
    }
  }

  function pause(): void {
    stopAutoRetry(true)
    playback?.abort()
    const failed = state.status === 'error'
    if (state.source && !failed && !pausedSource) {
      pausedSource = 'ready'
      // 媒体失效后 currentTime 可能归零，先记下用户暂停的位置。
      retryAt = player?.position?.() ?? 0
    }
    player?.pause()
    if (failed && state.source) player?.load({})
    patch({ status: state.currentId ? 'paused' : 'idle', error: '', source: failed ? null : state.source })
  }

  /** 初播和继续共用同一条完成路径。媒体错误事件会使这次请求失效。 */
  async function playLoaded(target: PlaylistPlayer, signal: AbortSignal, resumeAt = 0): Promise<void> {
    if (signal.aborted) return
    try {
      await target.play()
      if (signal.aborted || state.status === 'paused' || state.status === 'ended') return
      // 有的流会丢掉加载前设置的起播位置，播起来后校正一次。
      if (resumeAt > 0 && Math.abs((target.position?.() ?? 0) - resumeAt) > 1) target.seek?.(resumeAt)
      if (signal.aborted || state.status === 'buffering') return
      patch({ status: 'playing' })
      retryAt = 0
      stopAutoRetry()
    } catch (error) {
      if (!signal.aborted) fail(error instanceof Error ? error.message : String(error))
    }
  }

  async function resume(): Promise<void> {
    if (canPausePlayback(state.status)) return
    if (!player || !state.source || !state.currentId || state.status === 'error' || state.status === 'ended'
      || pausedSource === 'failed') return play()
    pausedSource = null
    const signal = beginPlayback()
    const target = player
    patch({ status: 'loading' })
    await playLoaded(target, signal)
  }

  async function toggle(): Promise<void> {
    if (canPausePlayback(state.status)) pause()
    else await resume()
  }

  function seek(seconds: number): void {
    if (!state.source || state.status === 'error' || !Number.isFinite(seconds)) return
    if (pausedSource) retryAt = seconds
    player?.seek?.(seconds)
  }

  function setMode(mode: PlaybackMode): void {
    patch({ mode })
  }

  function nextId(): string | undefined {
    if (state.mode === 'shuffle') {
      const candidates = state.items.filter((item) => item.id !== state.currentId)
      if (!candidates.length) return state.items[0]?.id
      return candidates[Math.floor(random() * candidates.length)]?.id
    }
    return state.items[index() + 1]?.id ?? (state.mode !== 'sequential' ? state.items[0]?.id : undefined)
  }

  function previousId(): string | undefined {
    if (state.mode === 'shuffle') return state.history.at(-2)
    if (index() < 0) return undefined
    return state.items[index() - 1]?.id ?? (state.mode !== 'sequential' ? state.items.at(-1)?.id : undefined)
  }

  function canNext(): boolean {
    return state.items.length > 0 && (state.mode !== 'sequential' || index() < state.items.length - 1)
  }

  function canPrevious(): boolean {
    return previousId() !== undefined
  }

  function next(): Promise<void> {
    const id = nextId()
    return id ? play(id) : Promise.resolve()
  }

  function previous(): Promise<void> {
    const id = previousId()
    if (!id) return Promise.resolve()
    if (state.mode === 'shuffle') patch({ history: state.history.slice(0, -1) })
    return play(id)
  }

  async function ended(): Promise<void> {
    if (state.status !== 'playing' && state.status !== 'loading') return
    // 播放端只通知结束；是否重播、随机切歌或停止完全由列表模式决定。
    const id = state.mode === 'repeat-one' ? state.currentId : nextId()
    retryAt = 0
    stopAutoRetry(true)
    patch({ status: 'ended' })
    if (id) await play(id)
  }

  function remove(id: string): void {
    const oldIndex = index()
    const isCurrent = id === state.currentId
    const shouldContinue = canPausePlayback(state.status)
    const items = state.items.filter((item) => item.id !== id)
    const history = state.history.filter((entry) => entry !== id)
    if (!isCurrent) { patch({ items, history }); return }
    playback?.abort()
    retryAt = 0
    stopAutoRetry(true)
    player?.pause()
    player?.load({})
    patch({ items, history, currentId: null, source: null, status: 'idle', error: '' })
    const successor = items[Math.min(oldIndex, items.length - 1)]
    if (successor && shouldContinue) void play(successor.id)
  }

  function clear(): void {
    playback?.abort()
    retryAt = 0
    stopAutoRetry(true)
    player?.pause()
    player?.load({})
    patch({ items: [], history: [], currentId: null, source: null, status: 'idle', error: '' })
  }

  /**
   * 只换条目内容 / 顺序，不动当前曲目、播放状态、解析进度和播放端。
   * 「把别的列表追加到播放队列后面」用它重排重复条目，正在播的歌不会被打断。
   * 调用方负责保证当前曲目仍在 items 里（这个接口不删歌，删歌走 remove / clear）。
   */
  function setItems(items: readonly PlaylistTrack[]): void {
    const ids = new Set(items.map((item) => item.id))
    patch({ items, history: state.history.filter((id) => ids.has(id)) })
  }

  /**
   * 切换到另一份列表内容（多播放列表）：停掉当前播放和自动重试，
   * 换上新的条目 / 当前曲目 / 模式 / 历史；播放端连接保持不变，无需重新 connect。
   */
  function replace(data: PlaylistData): void {
    playback?.abort()
    retryAt = 0
    stopAutoRetry(true)
    player?.pause()
    player?.load({})
    patch({
      items: data.items.map((item) => ({ ...item, source: { ...item.source } })),
      currentId: data.currentId ?? null,
      mode: data.mode,
      history: [...data.history],
      status: data.currentId ? 'paused' : 'idle',
      error: '',
      source: null,
    })
  }

  /** 停掉自动重试定时器并清空订阅（应用关闭/组件卸载时调用）。 */
  function dispose(): void {
    playback?.abort()
    stopAutoRetry(true)
    listeners.clear()
  }

  function connect(target: PlaylistPlayer): () => void {
    player = target
    return () => {
      if (player !== target) return
      pause()
      player = null
      patch({ source: null })
    }
  }

  function fail(error: string): void {
    if (!state.source || state.status === 'error' || state.status === 'ended') return
    if (pausedSource) {
      // 保留暂停时的时间轴，直到用户主动继续才重新解析。
      pausedSource = 'failed'
      return
    }
    // 一次请求可能同时收到 error 事件和 Promise 拒绝，第一条失败通知终结该请求。
    playback?.abort()
    // 断流时记下进度；即使之后重试的解析也失败，再次重试仍回到这里。
    retryAt = Math.max(retryAt, player?.position?.() ?? 0)
    // 先自动重试（5/10/20 秒），成功后从 retryAt 续播；用完后保留错误等用户手动重试。
    scheduleAutoRetry(error)
  }

  function syncPlaying(playing: boolean): void {
    if (!state.source || (playing && pausedSource)) return
    if (['loading', 'buffering', 'playing', 'paused'].includes(state.status) || (playing && state.status === 'ended')) {
      patch({ status: playing ? 'playing' : 'paused' })
    }
  }

  function syncBuffering(loading: boolean, playing: boolean): void {
    if (!state.currentId || !['loading', 'buffering', 'playing'].includes(state.status)) return
    if (loading && playing) patch({ status: 'buffering' })
    else if (!loading && state.status === 'buffering') patch({ status: playing ? 'playing' : 'paused' })
  }

  return {
    snapshot: () => state,
    subscribe(listener: (state: PlaylistState) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    add, updateMetadata, play, pause, resume, toggle, seek, next, previous, ended, remove, clear, replace, setItems, dispose, connect, fail, syncPlaying,
    setMode, canNext, canPrevious, syncBuffering,
  }
}
