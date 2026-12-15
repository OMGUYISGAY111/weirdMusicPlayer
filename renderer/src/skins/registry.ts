import type { Component } from 'vue'
import DefaultPlayer from './DefaultPlayer.vue'
import AquaPlayer from './AquaPlayer.vue'
import type { SkinPlayer } from './usePlayer'

/** 仅注册随应用构建的组件。存档只保存键，禁止从存档加载模块路径。 */
export const PLAYER_SKINS = {
  default: { label: '经典简约', component: DefaultPlayer, desktopWidth: 740 },
  aqua: { label: '蓝色随身听', component: AquaPlayer, desktopWidth: 610 },
} satisfies Record<string, { label: string; component: Component<{ player: SkinPlayer }>; desktopWidth: number }>

export type SkinId = keyof typeof PLAYER_SKINS
export const DEFAULT_SKIN: SkinId = 'default'

export function isSkinId(value: unknown): value is SkinId {
  return typeof value === 'string' && Object.hasOwn(PLAYER_SKINS, value)
}
