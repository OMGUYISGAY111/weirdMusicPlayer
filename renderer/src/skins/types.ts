import type { Component } from 'vue'
import type { PLAYER_SKINS } from './registry'
import type { SkinPlayer } from './usePlayer'
import type { SkinAssets, SkinColors } from './external'

export type BuiltinSkinId = keyof typeof PLAYER_SKINS
export type ExternalSkinId = `external:${string}`
export type SkinId = BuiltinSkinId | ExternalSkinId

interface SkinMetadata {
  label: string
  desktopWidth: number
}

export interface BuiltinSkin extends SkinMetadata {
  kind: 'builtin'
  id: BuiltinSkinId
  component: Component<{ player: SkinPlayer }>
}

/** 运行时来源只能指定已注册的模板，不能提供组件或模块路径。 */
export interface ExternalSkinDefinition extends Omit<SkinMetadata, 'desktopWidth'> {
  id: ExternalSkinId
  base: BuiltinSkinId
  desktopWidth?: number
  assets?: SkinAssets
  colors?: SkinColors
}

export interface ExternalSkin extends SkinMetadata, Pick<ExternalSkinDefinition, 'id' | 'assets' | 'colors'> {
  kind: 'external'
  base: BuiltinSkin
}

export type Skin = BuiltinSkin | ExternalSkin
