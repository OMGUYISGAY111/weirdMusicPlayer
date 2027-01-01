import { defineComponent, inject, provide, shallowRef, type PropType, type InjectionKey, type ShallowRef } from 'vue'
import type { SkinAssets } from './external'
import type { Decoration } from './layout'

const buttons = [
  'play', 'pause', 'previous', 'next', 'volume', 'mute', 'search', 'queue', 'more', 'mode', 'library', 'settings', 'stop', 'minimize', 'close',
] as const
export type ButtonArt = typeof buttons[number]
export function isButtonArt(key: string): key is ButtonArt {
  return buttons.some(name => name === key)
}

export function buttonKeys(name: ButtonArt) {
  return { normal: name, hover: `${name}-hover`, pressed: `${name}-pressed` } as const
}
// 同一个映射供布局解析、编辑器、组件打包与运行时回退使用。
const buttonImagesByName = buttons.flatMap(name => {
  const keys = buttonKeys(name)
  const prefix = (name[0].toUpperCase() + name.slice(1)) as Capitalize<ButtonArt>
  const title = ({ play: '播放', pause: '暂停', volume: '音量', mute: '静音' } as Partial<Record<ButtonArt, string>>)[name] ?? '按钮'
  return [
    { name, key: keys.normal, field: `${prefix}Source` as const, label: title + ' · 常态' },
    { name, key: keys.hover, field: `${prefix}HoverSource` as const, label: title + ' · 悬停' },
    { name, key: keys.pressed, field: `${prefix}PressedSource` as const, label: title + ' · 按下' },
  ]
})
export const BUTTON_ASSETS = buttonImagesByName.map(image => image.key)
type ButtonKey = typeof BUTTON_ASSETS[number]
export const TRACK_IMAGES = [
  { name: 'volume', field: 'VolumeTrackSource', key: 'volume-track', label: '音量轨道' },
  { name: 'volume', field: 'VolumeThumbSource', key: 'volume-thumb', label: '音量滑块' },
  { name: 'progress', field: 'ProgressTrackSource', key: 'progress-track', label: '轨道' },
  { name: 'progress', field: 'ProgressFillSource', key: 'progress-fill', label: '填充' },
  { name: 'progress', field: 'ProgressThumbSource', key: 'progress-thumb', label: '滑块' },
  { name: 'cover', field: 'CoverMaskSource', key: 'cover-mask', label: '歌曲封面遮罩' },
] as const
export const LOCAL_IMAGES = [...TRACK_IMAGES, ...buttonImagesByName]
export type LocalImages = Partial<Record<typeof LOCAL_IMAGES[number]['key'], Decoration>>
const byField = new Map<string, typeof LOCAL_IMAGES[number]>(LOCAL_IMAGES.map(image => [image.field, image]))
export function localImage(field: string) { return byField.get(field) }
export function imagesFor(kind: string, withButtons = true) {
  const names = kind === 'play' ? ['play', 'pause'] : kind === 'volume' || kind === 'mute' ? ['volume', 'mute'] : [kind]
  const tracks = TRACK_IMAGES.filter(image => image.name === kind)
  return withButtons ? [...tracks, ...buttonImagesByName.filter(image => names.includes(image.name))] : tracks
}

export type ArtworkSizes = Partial<Record<keyof SkinAssets, { width: number; height: number; file?: string }>>

export async function decodeArtwork(url: string, mask = false) {
  const image = new Image()
  if (mask) image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
}

// 横向等宽 PNG 帧图。先验证尺寸，错误时保留原画布供轨道回退。
export function drawStripFrame(ctx: CanvasRenderingContext2D, image: HTMLImageElement, count: number, index: number) {
  const width = image.naturalWidth / count, height = image.naturalHeight
  if (!width || !height || !Number.isInteger(width) || index < 0 || index >= count) return false
  const el = ctx.canvas
  if (el.width !== width || el.height !== height) {
    el.width = width
    el.height = height
  }
  ctx.save()
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(image, index * width, 0, width, height, 0, 0, width, height)
  ctx.restore()
  return true
}

// 目录中的同一份素材会同时用于播放器和多个预览。共享尺寸请求，不长期持有解码位图。
const assetSizes = new WeakMap<SkinAssets, Map<string, Promise<{ width: number; height: number }>>>()
export function artworkSize(assets: SkinAssets, key: string, url: string) {
  const mask = key === 'cover-mask'
  const read = () => decodeArtwork(url, mask)
    .then(image => ({ width: image.naturalWidth, height: image.naturalHeight }))
  if (!isArtworkUrl(url)) return read()
  let sizes = assetSizes.get(assets)
  if (!sizes) {
    sizes = new Map()
    assetSizes.set(assets, sizes)
  }
  const cacheKey = mask ? 'mask:' + url : url
  const cached = sizes.get(cacheKey)
  if (cached) return cached
  const request = read().catch(error => {
    sizes.delete(cacheKey)
    throw error
  })
  sizes.set(cacheKey, request)
  return request
}

export const PNG_ACCEPT = '.png,image/png'
export const ARTWORK_ACCEPT = PNG_ACCEPT + ',.gif,image/gif'
export const isGif = (url?: string) => !!url && (url.startsWith('data:image/gif;base64,') || url.endsWith('.gif'))
export const artworkFile = (key: string, url?: string) => key + (isGif(url) ? '.gif' : '.png')
export const artworkStem = (name: string) => name.toLowerCase().replace(/\.(png|gif)$/, '')
export const isArtworkUrl = (url: string) => /^skin:\/\/images\/[0-9a-f]{64}(?:\.gif)?$/.test(url)
export const inlineArtwork = (data: unknown) =>
  typeof data === 'string' && /^data:image\/(?:png|gif);base64,/.test(data)

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

// GIF 必须保留原始帧，不能通过 canvas 转存。
export async function gifBlob(url: string, signal?: AbortSignal) {
  if (!isArtworkUrl(url) || !isGif(url)) throw Error('无效的 GIF 素材地址')
  const response = await fetch(url, { signal })
  const blob = await response.blob()
  if (!response.ok || blob.type !== 'image/gif') throw Error('无法读取 GIF 素材，请刷新皮肤。')
  return blob
}

export async function gifData(url: string) {
  return dataUrl(await gifBlob(url))
}

// 动态裁切与开合动画共用解码器和帧时长，计时由各自的播放方式决定。
export async function openGif(url: string, signal: AbortSignal) {
  if (typeof ImageDecoder === 'undefined') throw Error('不支持 GIF 帧解码')
  const blob = inlineArtwork(url) && isGif(url) ? await (await fetch(url, { signal })).blob() : await gifBlob(url, signal)
  const data = await blob.arrayBuffer()
  signal.throwIfAborted()
  const decoder = new ImageDecoder({ data, type: blob.type })
  signal.addEventListener('abort', () => decoder.close(), { once: true })
  await decoder.tracks.ready
  const track = decoder.tracks.selectedTrack
  if (!track?.frameCount) throw Error('GIF 没有可用帧')
  async function draw(ctx: CanvasRenderingContext2D, index: number, current = () => true) {
    const { image } = await decoder.decode({ frameIndex: index })
    try {
      if (signal.aborted || !current()) return
      const el = ctx.canvas
      if (el.width !== image.displayWidth || el.height !== image.displayHeight) {
        el.width = image.displayWidth
        el.height = image.displayHeight
      }
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(image, 0, 0)
      const ms = (image.duration ?? 0) / 1000
      return ms < 20 ? 100 : ms
    } finally { image.close() }
  }
  return { frameCount: track.frameCount, repetitionCount: track.repetitionCount, draw }
}

export async function readArtwork(file: File, pngOnly = false) {
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error()
    const bytes = new DataView(await file.slice(0, 24).arrayBuffer())
    const gif = bytes.getUint32(0) === 0x47494638 && [0x3761, 0x3961].includes(bytes.getUint16(4))
    if (gif) {
      if (pngOnly || (await file.slice(-1).text()) !== ';') throw new Error()
    } else if (bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a) throw new Error()
    const width = gif ? bytes.getUint16(6, true) : bytes.getUint32(16)
    const height = gif ? bytes.getUint16(8, true) : bytes.getUint32(20)
    if (!width || !height || width > 4096 || height > 4096) throw new Error()
    const data = await dataUrl(file.slice(0, file.size, gif ? 'image/gif' : 'image/png'))
    await decodeArtwork(data)
    return data
  } catch {
    throw Error(file.name + ' 需要有效的 ' + (pngOnly ? 'PNG' : 'PNG 或 GIF') + '，最大 8 MiB、4096 × 4096。')
  }
}

export const artworkKey: InjectionKey<ShallowRef<SkinAssets>> = Symbol('skin-artwork')
export function useArtwork() {
  // 公共面板和默认插槽以外的控件不依赖皮肤提供者。
  return inject(artworkKey, () => shallowRef<SkinAssets>({}), true)
}

// 条件图片只覆盖常态，独立状态图缺失或解码失败时逐项沿用皮肤素材。
type LayerArt = { url?: string; images?: LocalImages }
export function buttonImages(name: ButtonArt, art: SkinAssets, layer?: LayerArt) {
  const keys = buttonKeys(name)
  function image(key: ButtonKey) {
    const local = layer?.images?.[key]
    return (local && art[local]) ?? art[key]
  }
  return { normal: layer?.url ?? image(keys.normal), hover: image(keys.hover), pressed: image(keys.pressed) }
}
export const stateArtKey: InjectionKey<LayerArt> = Symbol('state-button')
export const StateButtonArt = defineComponent({
  props: { url: String, images: Object as PropType<LocalImages> },
  setup(props, { slots }) {
    provide(stateArtKey, props)
    return () => slots.default?.()
  },
})
