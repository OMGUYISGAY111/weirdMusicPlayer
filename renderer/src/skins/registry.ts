import DefaultPlayer from './DefaultPlayer.vue'
import AquaPlayer from './AquaPlayer.vue'
import type { BuiltinSkin, BuiltinSkinId } from './types'

/** 仅注册随应用构建的组件。存档只保存键，禁止从存档加载模块路径。 */
export const PLAYER_SKINS = {
  default: { label: '经典简约', component: DefaultPlayer, desktopWidth: 740 },
  aqua: { label: '蓝色随身听', component: AquaPlayer, desktopWidth: 610 },
} satisfies Record<string, Omit<BuiltinSkin, 'id' | 'kind'>>

export const DEFAULT_SKIN: BuiltinSkinId = 'default'

export function isBuiltinSkinId(value: unknown): value is BuiltinSkinId {
  return typeof value === 'string' && Object.hasOwn(PLAYER_SKINS, value)
}
