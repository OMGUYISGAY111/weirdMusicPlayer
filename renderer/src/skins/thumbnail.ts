import { computed, shallowReactive, watch } from 'vue'
import { usePlaylistStore } from '@/stores/playlist'
import type { Skin } from './types'

// CefSharp 的 CanvasDrawElement 尚未进入项目使用的 DOM 类型库。
export interface ThumbnailContext extends CanvasRenderingContext2D {
  drawElementImage(element: HTMLElement, x: number, y: number): void
}

export interface Snapshot {
  src: string
  height: number
  ready: boolean
}

interface Thumbnail {
  key: symbol
  metadata: string
  skin: Skin
  css: boolean
  clients: Set<symbol>
  image?: Snapshot
  failed: boolean
}

const cache = new Map<Skin['id'], Thumbnail>()
const maxThumbnails = 64

// 目录只在配置或素材变化时替换皮肤对象。两个镜框、设置页和再次打开的滑杆共用同一张图。
export function useThumbnail(props: { skin: Skin; css: boolean }) {
  const playlist = usePlaylistStore()
  const client = Symbol()
  const entry = computed(() => {
    const { skin, css } = props
    const track = playlist.currentTrack
    const metadata = JSON.stringify([track?.title, track?.artist, track?.cover])
    let item = cache.get(skin.id)
    cache.delete(skin.id)
    if (!item || item.skin !== skin || item.css !== css || item.metadata !== metadata) {
      item = shallowReactive<Thumbnail>({
        key: Symbol(), skin, css, metadata, clients: shallowReactive(new Set<symbol>()),
        failed: !('drawElementImage' in CanvasRenderingContext2D.prototype),
      })
    }
    cache.set(skin.id, item)
    if (cache.size > maxThumbnails) cache.delete(cache.keys().next().value!)
    return item
  })
  watch(entry, (item, _, cleanup) => {
    if (item.image?.ready) return
    item.clients.add(client)
    cleanup(() => {
      item.clients.delete(client)
      if (!item.clients.size && !item.image?.ready && cache.get(item.skin.id) === item) cache.delete(item.skin.id)
    })
  }, { immediate: true })
  // 只让一个卡位绘制，若它先移出轮播则由仍然可见的卡位接管。
  const capture = computed(() => !entry.value.image?.ready && !entry.value.failed &&
    entry.value.clients.values().next().value === client)
  return { entry, capture }
}
