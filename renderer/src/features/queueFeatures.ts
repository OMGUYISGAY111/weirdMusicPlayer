import { computed, ref, watch } from 'vue'
import { host, hostBridge } from '@/bridge/host'
import { usePlaylistStore } from '@/stores/playlist'
import { useSettingsStore } from '@/stores/settings'
import { PLAYBACK_MODES, type PlaybackMode } from '@/playlist/modes'
import type { Feature } from './types'
import SearchPanel from './SearchPanel.vue'
import QueuePanel from './QueuePanel.vue'
import LibraryPanel from './LibraryPanel.vue'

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
    search: {
      label: '搜索音乐',
      paths: ['M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0', 'm16 16 5 5'],
      panel: SearchPanel,
      size: 'large',
    },
    queue: {
      get label() { return playlist.queueName },
      get sourcePlaylist() { return playlist.queueSource },
      get hint() { return playlist.state.items.length + ' 首' },
      get title() {
        const source = this.sourcePlaylist
        return this.label + '（' + this.hint + '）' + (source ? ' · 从「' + source + '」载入' : '')
      },
      paths: ['M4 6.6h11.2M4 12h11.2M4 17.4h6.6', 'M15.6 14v6l5-3Z'],
      panel: QueuePanel,
    },
    library: {
      label: '歌单管理',
      get hint() { return playlist.playlists.length + ' 份歌单' },
      paths: ['M4 5v14M8 5v14M12 5v14M16 6l4 12'],
      panel: LibraryPanel,
      size: 'large',
    },
    settings: {
      label: '设置',
      paths: ['M3 7h3m5 0h10M3 17h10m5 0h3', 'M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0'],
      closeOnRun: true,
      run: () => settings.show(),
    },
    desktop: {
      get label() { return settings.desktop ? '退出桌面模式' : '桌面模式' },
      get disabled() { return !host.desktopAvailable },
      get hint() { return this.disabled ? '需要桌面客户端' : settings.desktop ? '恢复原窗口' : '无边框 · 可拖动和置顶' },
      paths: ['M4 4h16a1 1 0 0 1 1 1v11H3V5a1 1 0 0 1 1-1Z', 'M9 20h6m-3-4v4M7 9h10m-10 3h5'],
      closeOnRun: true,
      run: () => settings.setDesktop(!settings.desktop),
    },
    compact: {
      get label() { return settings.compact ? '返回完整模式' : '紧凑模式' },
      get disabled() { return !settings.canToggleCompact },
      get hint() {
        if (this.disabled) return '请先退出桌面模式'
        return settings.compact ? '显示原页面' : '只显示播放器'
      },
      get paths() {
        return settings.compact
          ? ['M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5']
          : ['M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5']
      },
      closeOnRun: true,
      run: () => settings.toggleCompact(),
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
    logs: {
      label: '打开日志',
      get disabled() { return !inHost.value },
      paths: ['M6 3h8l4 4v14H6z', 'M14 3v5h4M9 12h6m-6 4h4'],
      run: () => host.openLogFolder(),
    },
  } satisfies Record<string, Feature>
}

export type QueueFeatures = ReturnType<typeof useQueueFeatures>
