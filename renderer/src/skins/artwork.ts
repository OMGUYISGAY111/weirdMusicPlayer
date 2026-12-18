import { inject, shallowRef, type InjectionKey, type ShallowRef } from 'vue'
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

export const artworkKey: InjectionKey<ShallowRef<SkinAssets>> = Symbol('skin-artwork')
export function useArtwork() {
  // 公共面板和默认插槽以外的控件不依赖皮肤提供者。
  return inject(artworkKey, () => shallowRef<SkinAssets>({}), true)
}
