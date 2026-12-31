import { defineComponent, inject, provide, shallowRef, type PropType, type InjectionKey, type ShallowRef } from 'vue'
import type { SkinAssets } from './external'
import type { Decoration } from './layout'

const buttons = [
  'play', 'pause', 'previous', 'next', 'volume', 'mute', 'search', 'queue', 'more', 'mode', 'library', 'settings',
] as const
export type ButtonArt = typeof buttons[number]
export function isButtonArt(key: string): key is ButtonArt {
  return buttons.some(name => name === key)
}

export function buttonKeys(name: ButtonArt) {
  return { normal: name, hover: `${name}-hover`, pressed: `${name}-pressed` } as const
}
export const BUTTON_ASSETS = buttons.flatMap(name => Object.values(buttonKeys(name)))
type ButtonKey = typeof BUTTON_ASSETS[number]
export type PlayImages = Partial<Record<ButtonKey, Decoration>>

// 图层字段、皮肤默认素材和编辑器名称一一对应。
export function buttonSlots(name: ButtonArt, label: string) {
  const keys = buttonKeys(name)
  return [
    [keys.normal, label + ' · 常态', 'Source'],
    [keys.hover, label + ' · 悬停', 'HoverSource'],
    [keys.pressed, label + ' · 按下', 'PressedSource'],
  ] as const
}
export const PLAY_IMAGES = [
  ...buttonSlots('play', '播放').map(([key, label, suffix]) => ({ field: `Play${suffix}` as const, key, label })),
  ...buttonSlots('pause', '暂停').map(([key, label, suffix]) => ({ field: `Pause${suffix}` as const, key, label })),
]
export function playImage(field: string) {
  return PLAY_IMAGES.find(image => image.field === field)
}

export type ArtworkSizes = Partial<Record<keyof SkinAssets, { width: number; height: number; file?: string }>>

export async function decodeArtwork(url: string, mask = false) {
  const image = new Image()
  if (mask) image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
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
type LayerArt = { url?: string; images?: PlayImages }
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
  props: { url: String, images: Object as PropType<PlayImages> },
  setup(props, { slots }) {
    provide(stateArtKey, props)
    return () => slots.default?.()
  },
})
