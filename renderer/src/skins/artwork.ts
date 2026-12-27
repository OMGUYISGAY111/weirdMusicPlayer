import { defineComponent, inject, provide, shallowRef, toRef, type Ref, type InjectionKey, type ShallowRef } from 'vue'
import type { SkinAssets } from './external'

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
export type ArtworkSizes = Partial<Record<keyof SkinAssets, { width: number; height: number }>>

export async function decodeArtwork(url: string, mask = false) {
  const image = new Image()
  if (mask) image.crossOrigin = 'anonymous'
  image.src = url
  await image.decode()
  return image
}

// 单图换图和素材库批量导入执行相同的尺寸检查与真实解码。
export async function readPng(png: File) {
  try {
    if (png.size > 8 * 1024 * 1024) throw new Error()
    const bytes = new DataView(await png.slice(0, 24).arrayBuffer())
    if (bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a ||
        bytes.getUint32(16) > 4096 || bytes.getUint32(20) > 4096) throw new Error()
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(png.slice(0, png.size, 'image/png'))
    })
    await decodeArtwork(data)
    return data
  } catch {
    throw Error(png.name + ' 需要有效 PNG，最大 8 MiB、4096 × 4096。')
  }
}

export const artworkKey: InjectionKey<ShallowRef<SkinAssets>> = Symbol('skin-artwork')
export function useArtwork() {
  // 公共面板和默认插槽以外的控件不依赖皮肤提供者。
  return inject(artworkKey, () => shallowRef<SkinAssets>({}), true)
}

// 只替换当前图层的按钮常态图，悬停、按下和原生可用性仍由原按钮处理。
export const stateArtKey: InjectionKey<Readonly<Ref<string | undefined>>> = Symbol('state-button')
export const StateButtonArt = defineComponent({
  props: { url: String },
  setup(props, { slots }) {
    provide(stateArtKey, toRef(props, 'url'))
    return () => slots.default?.()
  },
})
