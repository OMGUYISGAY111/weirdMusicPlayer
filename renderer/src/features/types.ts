import type { MediaSearchSource } from '@/bridge/host'
import type { Feedback, TaskId } from './tasks'
import type { Component } from 'vue'
import type { PlaybackMode } from '../playlist/modes'
import type { SkinPart } from '../skins/layout'
import type { SkinPlayer } from '../skins/usePlayer'

type FeatureView = Component<{ player: SkinPlayer; inMenu: boolean }>

interface FeatureInfo {
  // 仅匹配图层结构，编辑器在未播放、未输入等状态下也能列出可声明的功能。
  componentProvider?: { matches: (item: SkinPart) => boolean; label?: string }
  label: string
  hint?: string
  readonly sourcePlaylist?: string
  submitSearch?: (site?: MediaSearchSource) => Promise<void>
  feedback?: Record<TaskId, Feedback>
  lookupRow?: (scope: string, id: string) => { title: string; artist?: string } | undefined
  title?: string
  disabled?: boolean
  result?: { ok: boolean; text: string; detail: string } | null
  priority?: number
  onShow?: () => void
}

export type Feature = FeatureInfo & (
  | { control: FeatureView }
  | { paths: readonly string[]; panel: Component; size?: 'large' }
  | { paths: readonly string[]; closeOnRun?: boolean; setMode?: (mode: PlaybackMode) => void; run: (player: SkinPlayer) => void | string | Promise<void> }
)
