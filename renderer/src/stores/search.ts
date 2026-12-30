import { computed, reactive, ref, watch } from 'vue'
import type { Feedback } from '@/features/tasks'
import { trackFromSearch } from '@/playlist/hostAdapter'
import { defineStore } from 'pinia'
import { SEARCH_SOURCES, sourcesForMode, type SearchSource } from '@/search/hostSources'
import { searchSongVideos, songKeyword, DEFAULT_LIMIT } from '@/search/songVideoSearch'
import { findSourceInfo } from '@/search/sources'
import { resolveVideoLink } from '@/search/videoLink'
import type { SearchModeKey } from '@/search/modes'
import {
  hostBridge,
  type MediaSearchItem,
  type VideoPart,
  type MediaSearchResult,
  type MediaSearchSource,
} from '@/bridge/host'

/**
 * 搜索状态：关键词 / 模式 / 每个站点的结果面板 / 链接模式的解析结果。
 *
 * 顶部栏和播放条共用输入与结果。切换页面或关闭面板不会销毁状态或中断请求。
 */

type PanelState = 'idle' | 'loading' | 'done' | 'empty' | 'error'

export interface SearchHit extends MediaSearchItem {
  loadingParts?: boolean
  partsError?: string
}

/** 一个站点的结果面板；站点能力全在 source 里，面板只存状态 */
export interface SearchPanel {
  source: SearchSource
  key: MediaSearchSource
  state: PanelState
  items: SearchHit[]
  error: string
}

function createPanel(source: SearchSource): SearchPanel {
  return { source, key: source.key, state: 'idle', items: [], error: '' }
}

export const useSearchStore = defineStore('search', () => {
  // ── 搜索栏绑定的输入 ────────────────────────────────────────────────
  const song = ref('')
  const artist = ref('')
  const album = ref('')
  const videoUrl = ref('')
  const mode = ref<SearchModeKey>('song')
  /** 每个站点最多返回几条（1~30，宿主侧也会夹紧） */
  const limit = ref(DEFAULT_LIMIT)

  // ── 链接模式：解析出的单条视频 ──────────────────────────────────────
  const linkItem = ref<SearchHit | null>(null)
  const linkError = ref('')
  const linkLoading = ref(false)
  let linkSequence = 0
  watch(videoUrl, () => {
    linkSequence += 1
    linkLoading.value = false
    linkItem.value = null
    linkError.value = ''
  }, { flush: 'sync' })
  watch(mode, () => { linkSequence += 1; linkLoading.value = false }, { flush: 'sync' })

  // ── 每个站点一个面板，顺序即注册表顺序；具体显示哪些由当前模式决定 ──
  const panels = SEARCH_SOURCES.map((source) => reactive(createPanel(source)))
  const requestedSite = ref<MediaSearchSource>()
  const activePanels = computed(() => {
    const keys = new Set(sourcesForMode(mode.value).map((source) => source.key))
    return panels.filter((panel) => keys.has(panel.key) && (mode.value !== 'song' || !requestedSite.value || requestedSite.value === panel.key))
  })

  const requestSeq = ref(0)
  const resultScope = computed(() => 'search:' + mode.value + ':' + requestSeq.value)
  const results = computed(() => {
    const items = mode.value === 'link' ? (linkItem.value ? [linkItem.value] : [])
      : activePanels.value.flatMap(p => p.items)
    const rows = new Map<string, { item: MediaSearchItem; track: ReturnType<typeof trackFromSearch> }>()
    for (const item of items) {
      const track = trackFromSearch(item)
      rows.set(track.id, { item, track })
    }
    return rows
  })
  const feedback = computed<Feedback>(() => {
    if (mode.value === 'link') {
      if (linkLoading.value) return { state: 'running' }
      if (linkError.value) return { state: 'failure', detail: linkError.value }
      return { state: linkItem.value ? 'success' : 'idle' }
    }
    const current = activePanels.value
    if (current.some(p => p.state === 'loading')) return { state: 'running' }
    if (current.every(p => p.state === 'idle')) return { state: 'idle' }
    const failed = current.filter(p => p.state === 'error')
    const detail = failed.map(p => p.source.label + ' · ' + p.error).join(' / ')
    if (failed.length === current.length) return { state: 'failure', detail }
    return { state: 'success', detail: [results.value.size + ' 条结果', detail].filter(Boolean).join(' · ') }
  })

  /** 搜索关键词 = 三个输入框里非空的字段，用空格拼起来 */
  const keyword = computed(() => songKeyword({ song: song.value, artist: artist.value, album: album.value }))
  const searching = computed(() => linkLoading.value || panels.some((panel) => panel.state === 'loading'))
  const canSearch = computed(() => (
    (mode.value === 'song' ? song.value.trim() : videoUrl.value.trim()).length > 0 && !searching.value
  ))
  const inHost = computed(() => hostBridge.ready)

  function applyResult(panel: SearchPanel, result: MediaSearchResult): void {
    panel.items = result.items
    panel.error = result.error ?? ''
    if (!result.ok || panel.error) {
      panel.state = 'error'
    } else {
      panel.state = panel.items.length > 0 ? 'done' : 'empty'
    }
  }

  /** 执行一次搜索：歌曲模式并行搜各站点，链接模式只解析这一条链接 */
  async function search(site?: MediaSearchSource): Promise<void> {
    if (!canSearch.value) return

    const targets = sourcesForMode(mode.value).filter(source => !site || source.key === site)
    if (!targets.length) return
    const request = ++requestSeq.value
    if (mode.value === 'link') {
      const seq = ++linkSequence
      linkError.value = ''
      linkItem.value = null
      linkLoading.value = true
      try {
        const item = await resolveVideoLink(videoUrl.value, targets)
        if (seq === linkSequence) linkItem.value = item
      } catch (error) {
        if (seq === linkSequence) linkError.value = error instanceof Error ? error.message : String(error)
      } finally {
        if (seq === linkSequence) linkLoading.value = false
      }
      return
    }

    requestedSite.value = site
    for (const panel of panels) {
      panel.state = targets.some(source => source.key === panel.key) ? 'loading' : 'idle'
      panel.error = ''
      panel.items = []
    }

    await searchSongVideos(
      { song: song.value, artist: artist.value, album: album.value },
      targets,
      limit.value,
      (result) => {
        if (request !== requestSeq.value) return
        const panel = panels.find((entry) => entry.key === result.source)
        if (panel) applyResult(panel, result)
      },
    )
  }

  /** 只给点开的结果查详情。旧请求只能修改原条目，不会覆盖下一次搜索。 */
  async function loadParts(item: SearchHit): Promise<void> {
    if (item.parts || item.loadingParts) return
    item.loadingParts = true
    item.partsError = ''
    try {
      const info = await resolveVideoLink(item.url, SEARCH_SOURCES)
      item.parts = info.parts ?? []
      if (item.parts.length) {
        item.title = info.title
        item.duration = info.duration
      }
    } catch (error) {
      item.partsError = error instanceof Error ? error.message : String(error)
    } finally {
      item.loadingParts = false
    }
  }

  function selectPart(item: SearchHit, part: VideoPart): void {
    const parts = findSourceInfo(item.source)?.parts
    if (!parts) return
    item.url = parts.link(new URL(item.url), part.page)
    item.title = part.title
    item.duration = part.duration
  }

  /** 清空关键词、结果和链接解析状态 */
  function clear(): void {
    requestSeq.value += 1
    requestedSite.value = undefined
    song.value = ''
    artist.value = ''
    album.value = ''
    videoUrl.value = ''
    linkItem.value = null
    linkError.value = ''
    for (const panel of panels) {
      panel.state = 'idle'
      panel.error = ''
      panel.items = []
    }
  }

  return {
    song, artist, album, videoUrl, mode, limit,
    linkItem, linkError, linkLoading,
    panels, activePanels, keyword, searching, canSearch, inHost,
    search, clear, results, resultScope, feedback, loadParts, selectPart,
  }
})
