import { computed, onScopeDispose, reactive, readonly, ref, shallowRef, watch } from 'vue'
import type { PlaybackController, PlaybackPhase, PlayerPlayback } from '../playback/types'
import { clamp01 } from '../playback/levels.ts'
import { musicSource } from '../playback/music.ts'

export interface PlayerProps {
  /** 可注入共享控制器；生命周期由注入方管理。 */
  controller?: PlaybackController
  /** 队列注入操作和状态。独立播放器默认由控制器直接驱动。 */
  playback?: PlayerPlayback
  /** 音频地址：http(s) / app:// / blob: 都可以 */
  src?: string
  /** 用户本地选中的音频文件，优先级高于 src（内部会 createObjectURL，卸载时释放） */
  file?: File | null
  /** 标题，缺省用文件名 */
  title?: string
  /** 歌手/副标题，缺省显示「本地文件」 */
  artist?: string
  /** 封面图地址，缺省显示音符占位 */
  cover?: string
  /** 初始音量 0~1 */
  defaultVolume?: number
  /** 元数据加载完成后自动播放 */
  autoplay?: boolean
  /** 播放按钮两侧是否显示「上一首 / 下一首」（底部播放条用；单独播放器的演示页不需要） */
  transport?: boolean
  /** 上一首可用；和 transport 一起用时才有效 */
  canPrevious?: boolean
  /** 下一首可用；和 transport 一起用时才有效 */
  canNext?: boolean
  /**
   * 没有音源（例如重启后只恢复了队列）时，播放键是否还能点：
   * 点下去不发 play/pause，而是 emit('resume')，让调用方去解析音源再播。
   */
  canResume?: boolean
}

export type PlayerEvents = {
  play: []
  pause: []
  ended: []
  loaded: [duration: number]
  timeupdate: [currentTime: number, duration: number]
  error: [message: string]
  /** 点「上一首」；切歌逻辑由调用方（播放队列）决定 */
  previous: []
  /** 点「下一首」；切歌逻辑由调用方决定 */
  next: []
  /** 没有音源时点了播放键：调用方负责解析音源并开始播放（canResume 打开时才发） */
  resume: []
}

type Emit = <K extends keyof PlayerEvents>(event: K, ...args: PlayerEvents[K]) => void

/** 每个播放器挂载一次。皮肤只能读取界面状态、调用操作，不持有媒体或负责换源。 */
export function usePlayer(controller: PlaybackController, props: PlayerProps, emit: Emit, previewStatus?: () => PlaybackPhase['status']) {
  const state = shallowRef(controller.snapshot())
  const sync = () => { state.value = controller.snapshot() }
  const hasSource = computed(() => playback.value.hasSource)
  const displayTitle = computed(() => {
    const fileName = props.file?.name ?? props.src?.split('/').pop() ?? ''
    return props.title || fileName.replace(/\.[a-z0-9]+$/i, '') || '未命名音频'
  })
  const currentTime = computed(() => hasSource.value ? state.value.currentTime : 0)
  const duration = computed(() => hasSource.value ? state.value.duration : 0)
  const hasDuration = computed(() => controller.capabilities.seek && !props.playback?.error && Number.isFinite(duration.value) && duration.value > 0)
  const effectiveVolume = computed(() => state.value.muted ? 0 : state.value.volume)
  const volumeOff = computed(() => state.value.volume <= 0.001)
  const silent = computed(() => state.value.muted || volumeOff.value)
  const volumeIcon = computed(() => silent.value ? 'mute' : effectiveVolume.value < 0.5 ? 'low' : 'high')
  const mediaError = ref('')
  const refresh = () => {
    sync()
    mediaError.value = state.value.error ?? ''
  }

  const track = () => props.file || props.src || null
  const phase = shallowRef<PlaybackPhase>({ track: track(), status: 'idle' })
  if (!props.playback) watch(track, value => { phase.value = { track: value, status: 'idle' } })
  function mark(status: PlaybackPhase['status']) {
    if (!props.playback && phase.value.status !== status) phase.value = { track: track(), status }
  }
  function syncPhase() {
    refresh()
    if (state.value.error) mark('error')
    else if (state.value.playing) mark(state.value.loading ? 'buffering' : 'playing')
    // playing 变为 false 可能是卸载旧音源。暂停和结束只认对应的媒体事件。
  }

  const standalone: PlayerPlayback = {
    get phase() { return previewStatus ? { track: track(), status: previewStatus() } : phase.value },
    get hasSource() { return Boolean(props.file || props.src) },
    get canPlay() { return standalone.hasSource || !!props.canResume },
    get canPause() { return standalone.hasSource && state.value.playing },
    get playing() { return state.value.playing },
    get loading() { return state.value.loading },
    get error() { return mediaError.value },
    async play() {
      if (!standalone.hasSource) {
        if (props.canResume) emit('resume')
        return
      }
      mediaError.value = ''
      await controller.play()
      refresh()
    },
    pause: () => controller.pause(),
    async toggle() {
      if (standalone.canPause) standalone.pause()
      else await standalone.play()
    },
    seek: seconds => controller.seek(seconds),
  }

  const playback = computed(() => props.playback ?? standalone)
  const play = () => playback.value.play()
  const pause = () => playback.value.pause()
  const toggle = () => playback.value.toggle()

  function seekTo(seconds: number): void {
    if (!hasDuration.value || !Number.isFinite(seconds)) return
    playback.value.seek(Math.min(Math.max(seconds, 0), duration.value))
    sync()
  }

  function setVolume(value: number): void {
    controller.setVolume(clamp01(value))
    sync()
  }

  function toggleMute(): void {
    if (silent.value) {
      controller.setMuted(false)
      if (volumeOff.value) setVolume(0.5)
    } else controller.setMuted(true)
    sync()
  }

  const off = [
    controller.on('statechange', syncPhase),
    controller.on('timeupdate', () => {
      sync()
      emit('timeupdate', currentTime.value, duration.value)
    }),
    controller.on('loaded', () => {
      refresh()
      emit('loaded', duration.value)
      if (props.autoplay && !props.playback) void play()
    }),
    controller.on('play', () => { syncPhase(); emit('play') }),
    controller.on('pause', () => {
      if (!controller.element?.ended && !state.value.error && phase.value.status !== 'ended') mark('paused')
      emit('pause')
    }),
    controller.on('ended', () => { refresh(); mark('ended'); emit('ended') }),
    controller.on('error', () => {
      refresh()
      mark('error')
      mediaError.value ||= '音频加载失败'
      emit('error', mediaError.value)
    }),
  ]
  syncPhase()
  onScopeDispose(() => off.forEach(unsubscribe => unsubscribe()))

  return readonly(reactive({
    music: controller.capabilities.audioData && controller.element ? musicSource(controller.element) : null,
    phase: computed(() => playback.value.phase),
    displayTitle,
    displayArtist: computed(() => props.artist || (props.file ? '本地文件' : '')),
    cover: computed(() => props.cover),
    transport: computed(() => props.transport),
    canPrevious: computed(() => props.canPrevious),
    canNext: computed(() => props.canNext),
    canPlay: computed(() => playback.value.canPlay),
    canPause: computed(() => playback.value.canPause),
    playing: computed(() => playback.value.playing),
    loading: computed(() => playback.value.loading),
    currentTime, duration, hasDuration,
    errorMessage: computed(() => playback.value.error),
    buffered: computed(() => hasSource.value && controller.capabilities.buffered ? state.value.buffered : []),
    volume: computed(() => state.value.volume),
    muted: computed(() => state.value.muted),
    effectiveVolume, silent, volumeIcon,
    muteLabel: computed(() => silent.value ? '取消静音' : '静音'),
    play, pause, toggle, onPlayButton: toggle, seekTo, setVolume, toggleMute,
    previous: () => emit('previous'),
    next: () => emit('next'),
  }))
}

export type SkinPlayer = ReturnType<typeof usePlayer>
