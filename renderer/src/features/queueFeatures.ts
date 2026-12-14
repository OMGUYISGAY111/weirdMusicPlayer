import { computed, ref, watch } from 'vue'
import { host, hostBridge } from '@/bridge/host'
import { usePlaylistStore } from '@/stores/playlist'
import { useSettingsStore } from '@/stores/settings'
import { PLAYBACK_MODES, type PlaybackMode } from '@/playlist/modes'
import type { Feature } from './types'
import QueuePanel from './QueuePanel.vue'

/** 每个模式的文案和图标（`<path d>` 列表，24×24 视角，描边用 currentColor 跟随主题色） */
const MODE_VIEWS = {
  // 顺序播放：从上往下依次播
  sequential: {
    label: '顺序播放',
    paths: ['M4 6.5h9M4 12h9M4 17.5h6', 'M17.5 6.5v10.3', 'm15 14.4 2.5 2.5 2.5-2.5'],
  },
  // 列表循环：首尾相接的循环箭头
  'repeat-all': {
    label: '列表循环',
    paths: [
      'M4.5 10.5V9a3 3 0 0 1 3-3h11', 'm15.6 2.9 3 3-3 3',
      'M19.5 13.5V15a3 3 0 0 1-3 3h-11', 'm8.4 21.1-3-3 3-3',
    ],
  },
  // 单曲循环：循环箭头中间一个 1
  'repeat-one': {
    label: '单曲循环',
    paths: [
      'M4.5 10.5V9a3 3 0 0 1 3-3h11', 'm15.6 2.9 3 3-3 3',
      'M19.5 13.5V15a3 3 0 0 1-3 3h-11', 'm8.4 21.1-3-3 3-3',
      'm11.3 10.4 1.7-1.2v5.4',
    ],
  },
  // 随机播放：交叉的两支箭头
  shuffle: {
    label: '随机播放',
    paths: [
      'M15.5 4H20v4.5', 'M4 20 20 4', 'M20 15.5V20h-4.5', 'm14.5 14.5 5.5 5.5', 'M4 4l5 5',
    ],
  },
} satisfies Record<PlaybackMode, { label: string; paths: readonly string[] }>

/** 队列级操作只初始化一次，换肤和收起面板都不重置进行中的下载。 */
export function useQueueFeatures() {
  const playlist = usePlaylistStore()
  const settings = useSettingsStore()
  // 下载目录属于宿主设置，首次需要展示时读取，后续复用设置快照。
  function readDirectory() {
    if (!settings.snapshot && !settings.loading) void settings.refresh()
  }
  const mode = computed(() => MODE_VIEWS[playlist.state.mode])
  const downloading = ref(false)
  const result = ref<{ ok: boolean; text: string; detail: string } | null>(null)
  const inHost = computed(() => hostBridge.ready)
  const track = computed(() => playlist.currentTrack)
  const downloadDirectory = computed(() => settings.snapshot?.download?.directory ?? '')

  /** 本地文件本来就在电脑里，不用下载 */
  const isLocalFile = computed(() => track.value?.source.kind === 'audio')
  const canDownload = computed(() => Boolean(track.value) && !isLocalFile.value && inHost.value)

  const hint = computed(() => {
    if (!track.value) return '先播放一首歌'
    if (isLocalFile.value) return '本地文件不用下载'
    if (!inHost.value) return '浏览器预览模式不支持下载'
    if (!downloadDirectory.value) return '保存到设置里的下载目录'
    return `保存到 ${downloadDirectory.value}`
  })

  watch(() => track.value?.id, () => { result.value = null })

  async function download(): Promise<void> {
    const current = track.value
    if (!current || downloading.value || !canDownload.value) return
    const kind = current.source.kind
    if (kind === 'audio') return

    downloading.value = true
    result.value = null
    try {
      const saved = await host.downloadTrack({
        source: kind,
        url: current.source.url,
        title: current.title,
        artist: current.artist ?? '',
      })
      if (track.value?.id !== current.id) return
      if (!saved.ok) {
        result.value = { ok: false, text: '下载失败', detail: saved.error || '未知错误' }
        return
      }
      result.value = { ok: true, text: `已保存：${saved.fileName}`, detail: saved.path }
    } finally {
      downloading.value = false
    }
  }

  return {
    mode: {
      label: '播放模式',
      get hint() { return mode.value.label },
      get paths() { return mode.value.paths },
      get title() { return this.label + '：' + this.hint + '（点击切换）' },
      run() {
        const index = PLAYBACK_MODES.indexOf(playlist.state.mode)
        const next = PLAYBACK_MODES[(index + 1) % PLAYBACK_MODES.length]!
        playlist.setMode(next)
        return MODE_VIEWS[next].label
      },
    },
    queue: {
      get label() { return playlist.queueName },
      get hint() { return playlist.state.items.length + ' 首' },
      get title() {
        const source = playlist.queueSource
        return this.label + '（' + this.hint + '）' + (source ? ' · 从「' + source + '」载入' : '')
      },
      paths: ['M4 6.6h11.2M4 12h11.2M4 17.4h6.6', 'M15.6 14v6l5-3Z'],
      panel: QueuePanel,
    },
    download: {
      onShow: readDirectory,
      get label() { return downloading.value ? '正在下载…' : '下载这首曲子' },
      get hint() { return hint.value },
      get disabled() { return !canDownload.value || downloading.value },
      get result() { return result.value },
      paths: ['M12 4.5v10m0 0 3.8-3.8M12 14.5l-3.8-3.8M5.5 16.5v1.2a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-1.2'],
      run: download,
    },
    folder: {
      onShow: readDirectory,
      label: '打开下载文件夹',
      get hint() { return downloadDirectory.value || '保存位置在设置里改' },
      get disabled() { return !inHost.value },
      paths: ['M4 7.5a2 2 0 0 1 2-2h3l1.6 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z'],
      run: () => host.openDownloadFolder(),
    },
  } satisfies Record<string, Feature>
}

export type QueueFeatures = ReturnType<typeof useQueueFeatures>
