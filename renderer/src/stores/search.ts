import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { SEARCH_SOURCES, sourcesForMode, type SearchSource } from '@/search/hostSources'
import { searchSongVideos, songKeyword, DEFAULT_LIMIT } from '@/search/songVideoSearch'
import { resolveVideoLink } from '@/search/videoLink'
import type { SearchModeKey } from '@/search/modes'
import {
  hostBridge,
  type MediaSearchItem,
  type MediaSearchResult,
  type MediaSearchSource,
} from '@/bridge/host'

/**
 * 搜索状态：关键词 / 模式 / 每个站点的结果面板 / 链接模式的解析结果。
 *
 * 放在 store 里，是因为**顶部搜索栏属于应用外壳**（App.vue 里的 AppHeader）：
 * 换页面只换中间内容区，搜索栏和搜索结果都不会因为去歌单页转一圈就丢。
 * 组件（VideoSearch）只画结果、把「立即播放 / 加入列表」抛给页面。
 */

type PanelState = 'idle' | 'loading' | 'done' | 'empty' | 'error'

/** 一个站点的结果面板；站点能力全在 source 里，面板只存状态 */
export interface SearchPanel {
  source: SearchSource
  key: MediaSearchSource
  state: PanelState
  items: MediaSearchItem[]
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
  const linkItem = ref<MediaSearchItem | null>(null)
  const linkError = ref('')
  const linkLoading = ref(false)
  let linkSequence = 0
  watch(videoUrl, () => {
    linkSequence += 1
    linkLoading.value = false
    linkItem.value = null
    linkError.value = ''
  }, { flush: 'sync' })
  watch(mode, () => { linkSequence += 1; linkLoading.value = false })

  // ── 每个站点一个面板，顺序即注册表顺序；具体显示哪些由当前模式决定 ──
  const panels = SEARCH_SOURCES.map((source) => reactive(createPanel(source)))
  const activePanels = computed(() => {
    const keys = new Set(sourcesForMode(mode.value).map((source) => source.key))
    return panels.filter((panel) => keys.has(panel.key))
  })

  const requestSeq = ref(0)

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
  async function search(): Promise<void> {
    if (!canSearch.value) return

    if (mode.value === 'link') {
      const seq = ++linkSequence
      linkError.value = ''
      linkItem.value = null
      linkLoading.value = true
      try {
        const item = await resolveVideoLink(videoUrl.value, sourcesForMode('link'))
        if (seq === linkSequence) linkItem.value = item
      } catch (error) {
        if (seq === linkSequence) linkError.value = error instanceof Error ? error.message : String(error)
      } finally {
        if (seq === linkSequence) linkLoading.value = false
      }
      return
    }

    const seq = ++requestSeq.value
    for (const panel of panels) {
      panel.state = 'loading'
      panel.error = ''
      panel.items = []
    }

    await searchSongVideos(
      { song: song.value, artist: artist.value, album: album.value },
      sourcesForMode('song'),
      limit.value,
      (result) => {
        if (seq !== requestSeq.value) return
        const panel = panels.find((entry) => entry.key === result.source)
        if (panel) applyResult(panel, result)
      },
    )
  }

  /** 清空关键词、结果和链接解析状态 */
  function clear(): void {
    requestSeq.value += 1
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
    search, clear,
  }
})
