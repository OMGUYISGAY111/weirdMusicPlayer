import { computed, ref, watch } from 'vue'
import { host, hostBridge } from '@/bridge/host'
import { directoryScope, playlistScope, queueScope } from '@/skins/localState'
import { playlistRow } from '@/skins/queueRows'
import { useSearchStore } from '@/stores/search'
import { TASKS, type Feedback, type TaskId } from './tasks'
import { usePlaylistStore } from '@/stores/playlist'
import { useSettingsStore } from '@/stores/settings'
import { PLAYBACK_MODES } from '@/playlist/modes'
import { MODE_VIEWS, PANEL_LABELS } from './registry'
import type { Feature } from './types'
import SearchPanel from './SearchPanel.vue'
import QueuePanel from './QueuePanel.vue'
import LibraryPanel from './LibraryPanel.vue'

/** 队列级操作只初始化一次，换肤和收起面板都不重置进行中的下载。 */
export function useQueueFeatures() {
  const playlist = usePlaylistStore()
  const settings = useSettingsStore()
  const search = useSearchStore()
  // 下载目录属于宿主设置，首次需要展示时读取，后续复用设置快照。
  function readDirectory() {
    if (!settings.snapshot && !settings.loading) void settings.refresh()
  }
  const setMode = playlist.setMode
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
    } catch (error) {
      if (track.value?.id === current.id) result.value = { ok: false, text: '下载失败', detail: String(error) }
    } finally {
      downloading.value = false
    }
  }

  return {
    mode: {
      label: '播放模式',
      setMode,
      get hint() { return mode.value.label },
      get paths() { return mode.value.paths },
      get title() { return this.label + '：' + this.hint + '（点击切换）' },
      run() {
        const index = PLAYBACK_MODES.indexOf(playlist.state.mode)
        const next = PLAYBACK_MODES[(index + 1) % PLAYBACK_MODES.length]!
        setMode(next)
        return MODE_VIEWS[next].label
      },
    },
    search: {
      label: '搜索音乐',
      paths: ['M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0', 'm16 16 5 5'],
      panel: SearchPanel,
      componentProvider: {
        get label(): string { return PANEL_LABELS.search },
        matches: (item): boolean => item.submit?.task === 'search',
      },
      // 保留打开搜索面板的能力，仅在当前条件允许尝试搜索时提供提交操作。
      get submitSearch() { return search.canSearch ? search.search : undefined },
      size: 'large',
    },
    queue: {
      componentProvider: {
        get label(): string { return PANEL_LABELS.queue },
        matches: (item): boolean => item.rows?.collection?.source === 'queue',
      },
      get label() { return playlist.queueName },
      get feedback(): Record<TaskId, Feedback> {
        const saved = result.value
        return {
          search: search.feedback,
          download: downloading.value ? { state: 'running' } : !saved ? { state: 'idle' }
            : { state: saved.ok ? 'success' : 'failure', detail: saved.ok ? saved.text : saved.detail },
          ...playlist.transfers,
        }
      },
      lookupRow(scope: string, id: string) {
        if (scope === search.resultScope) return search.results.get(id)?.track
        if (scope === directoryScope) {
          const record = playlist.playlists.find(list => list.id === id)
          return record && playlistRow(record)
        }
        const items = scope === queueScope(playlist.playerListId) ? playlist.state.items :
          playlist.playlists.find(list => playlistScope(list.id) === scope)?.items
        return items?.find(track => track.id === id)
      },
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
      componentProvider: { label: TASKS.download, matches: (item): boolean => item.submit?.task === 'download' },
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
