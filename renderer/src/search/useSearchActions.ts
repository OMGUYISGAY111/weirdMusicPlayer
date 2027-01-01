import { computed, ref, watch } from 'vue'
import type { PlaylistOption } from '@/playlist/library'
import type { MediaSearchItem } from '@/bridge/host'
import { useSearchStore } from '@/stores/search'
import { usePlaylistStore } from '@/stores/playlist'
import { trackFromSearch } from '@/playlist/hostAdapter'

export function useSearchActions() {
  const playlist = usePlaylistStore()
  const playlistOptions = computed<PlaylistOption[]>(() => playlist.playlists.map((record) => ({
    id: record.id,
    name: record.name,
    count: record.items.length,
    active: record.id === playlist.activeId,
  })))
  const search = useSearchStore()
  const status = ref('')
  watch([() => search.mode, () => search.searching], () => { status.value = '' })

  function onAdd(items: MediaSearchItem[], playlistId: string | null): void {
    const result = playlist.addTo(playlistId, items.map(trackFromSearch))
    if (items.length > 1) {
      const skipped = items.length - result.added
      status.value = `「${result.playlistName}」新增 ${result.added} 首` + (skipped ? `，已有 ${skipped} 首` : '')
      return
    }
    const item = items[0]!
    status.value = result.existing
      ? `「${result.playlistName}」里已有：${item.title}`
      : `已加入「${result.playlistName}」：${item.title}`
  }

  /**
   * 搜索结果的「立即播放」：只动播放队列 —— 队列里没有就按「下一首播放」插到正在播放的
   * 那首后面再立刻播，已经在队列里就直接跳过去播；不往正在浏览的列表里加东西，也不切队列。
   */
  async function onPlay(item: MediaSearchItem): Promise<void> {
    const track = trackFromSearch(item)
    const scope = search.resultScope
    status.value = ''
    const result = await playlist.playNow(track)
    if (scope === search.resultScope) status.value = result.message
  }
  return { playlist, playlistOptions, status, onAdd, onPlay }
}
