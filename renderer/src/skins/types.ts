import type { Component } from 'vue'
import type { PLAYER_SKINS } from './registry'
import type { SkinPlayer } from './usePlayer'
import type { SkinAssets, SkinColors } from './external'
import type { SkinLayout } from './layout'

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

export const MAIN_SKIN = 'main'
export const isSkinTarget = (key: string) => /^[\p{L}\p{N}_-]+$/u.test(key)
export interface SkinFamily {
  root: ExternalSkinId
  current: string
  options: { value: string; label: string }[]
}

/** 外部来源只能提供已校验的布局数据或模板键。 */
export interface ExternalSkinDefinition extends Omit<SkinMetadata, 'desktopWidth'> {
  id: ExternalSkinId
  base: BuiltinSkinId
  desktopWidth?: number
  family?: SkinFamily
  assets?: SkinAssets
  css?: string
  source?: { sounds?: Record<string, string>; folder: string; css: string; ini: string }
  colors?: SkinColors
  layout?: SkinLayout
}

export interface ExternalSkin extends SkinMetadata, Pick<ExternalSkinDefinition, 'id' | 'assets' | 'colors' | 'layout' | 'css' | 'source' | 'family'> {
  kind: 'external'
  base: BuiltinSkin
}

export type Skin = BuiltinSkin | ExternalSkin
