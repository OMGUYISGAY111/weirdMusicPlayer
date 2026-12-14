import { computed, onScopeDispose, reactive, readonly, ref, shallowRef } from 'vue'
import type { PlaybackController } from '../playback/types'
import { clamp01 } from '../playback/levels.ts'

export interface PlayerProps {
  /** 可注入共享控制器；生命周期由注入方管理。 */
  controller?: PlaybackController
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
export function usePlayer(controller: PlaybackController, props: PlayerProps, emit: Emit) {
  const state = shallowRef(controller.snapshot())
  const sync = () => { state.value = controller.snapshot() }
  const hasSource = computed(() => Boolean(props.file || props.src))
  const displayTitle = computed(() => {
    const fileName = props.file?.name ?? props.src?.split('/').pop() ?? ''
    return props.title || fileName.replace(/\.[a-z0-9]+$/i, '') || '未命名音频'
  })
  const duration = computed(() => state.value.duration)
  const hasDuration = computed(() => controller.capabilities.seek && Number.isFinite(duration.value) && duration.value > 0)
  const effectiveVolume = computed(() => state.value.muted ? 0 : state.value.volume)
  const volumeOff = computed(() => state.value.volume <= 0.001)
  const silent = computed(() => state.value.muted || volumeOff.value)
  const errorMessage = ref('')
  const refresh = () => {
    sync()
    errorMessage.value = state.value.error ?? ''
  }

  async function play(): Promise<void> {
    if (!hasSource.value) return
    errorMessage.value = ''
    await controller.play()
    refresh()
  }

  function pause(): void { controller.pause() }
  function toggle(): void {
    if (state.value.playing) pause()
    else void play()
  }

  function onPlayButton(): void {
    if (!hasSource.value && props.canResume) emit('resume')
    else toggle()
  }

  function seekTo(seconds: number): void {
    if (!hasDuration.value || !Number.isFinite(seconds)) return
    controller.seek(Math.min(Math.max(seconds, 0), duration.value))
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
    controller.on('statechange', refresh),
    controller.on('timeupdate', () => {
      sync()
      emit('timeupdate', state.value.currentTime, duration.value)
    }),
    controller.on('loaded', () => {
      refresh()
      emit('loaded', duration.value)
      if (props.autoplay) void play()
    }),
    controller.on('play', () => emit('play')),
    controller.on('pause', () => emit('pause')),
    controller.on('ended', () => { refresh(); emit('ended') }),
    controller.on('error', () => {
      refresh()
      errorMessage.value ||= '音频加载失败'
      emit('error', errorMessage.value)
    }),
  ]
  refresh()
  onScopeDispose(() => off.forEach(unsubscribe => unsubscribe()))

  return readonly(reactive({
    displayTitle,
    displayArtist: computed(() => props.artist || (props.file ? '本地文件' : '')),
    cover: computed(() => props.cover),
    transport: computed(() => props.transport),
    canPrevious: computed(() => props.canPrevious),
    canNext: computed(() => props.canNext),
    canPlay: computed(() => hasSource.value || !!props.canResume),
    playing: computed(() => state.value.playing),
    loading: computed(() => state.value.loading),
    currentTime: computed(() => state.value.currentTime),
    duration, hasDuration, errorMessage,
    buffered: computed(() => controller.capabilities.buffered ? state.value.buffered : []),
    volume: computed(() => state.value.volume),
    muted: computed(() => state.value.muted),
    effectiveVolume, silent,
    muteLabel: computed(() => silent.value ? '取消静音' : '静音'),
    play, pause, toggle, onPlayButton, seekTo, setVolume, toggleMute,
    previous: () => emit('previous'),
    next: () => emit('next'),
  }))
}

export type SkinPlayer = ReturnType<typeof usePlayer>
