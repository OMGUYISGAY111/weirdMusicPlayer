import type { StateValues } from './states'
import type { InjectionKey, Ref, ShallowRef } from 'vue'
import { MUSIC_CHANNEL_NAMES, MUSIC_CHANNELS, type MusicLevels } from '../playback/music.ts'
import { clamp01 } from '../playback/levels.ts'
import type { SkinPlayer } from './usePlayer'
import type { SkinPart } from './layout'

// 只暴露归一化的只读信号。传入 ref，让音量表不订阅播放时钟。
type Ratio = Readonly<Ref<number>>
export const musicFrameKey: InjectionKey<ShallowRef<MusicLevels | undefined>> = Symbol('skin-music-frame')
type Signal = { label: string; hint: string; read: (p: SkinPlayer, ratio: Ratio, frame?: Readonly<Ref<MusicLevels | undefined>>) => number }
const musicSources = Object.fromEntries(MUSIC_CHANNELS.map(key => [key, {
  label: MUSIC_CHANNEL_NAMES[key],
  hint: MUSIC_CHANNEL_NAMES[key] + ' · 0–1',
  read: (_p, _ratio, frame) => frame?.value?.[key] ?? 0,
} satisfies Signal])) as Record<keyof MusicLevels, Signal>

export const BIND_SOURCES = {
  progress: { label: '播放进度', hint: '播放进度 · 0–1，时长未知时为 0', read: (_p, ratio) => ratio.value },
  volume: { label: '有效音量', hint: '有效音量 · 0–1，静音时为 0', read: p => p.effectiveVolume },
  ...musicSources,
} satisfies Record<string, Signal>
export type BindSource = keyof typeof BIND_SOURCES
export const sourceNames = Object.keys(BIND_SOURCES) as BindSource[]

export const BIND_TARGETS = [
  { name: 'Rotation', label: '旋转', unit: '°', min: -360, max: 360, from: -30, to: 30 },
  { name: 'OffsetX', label: '水平偏移', unit: 'px', min: -4096, max: 4096, from: 0, to: 50 },
  { name: 'OffsetY', label: '垂直偏移', unit: 'px', min: -4096, max: 4096, from: 0, to: -50 },
  { name: 'Opacity', label: '不透明度', unit: '', min: 0, max: 1, from: 0, to: 1 },
] as const
export type BindTarget = typeof BIND_TARGETS[number]['name']
export function bindingKeys(name: BindTarget) {
  return {
    source: name === 'Rotation' ? 'Bind' : name + 'Bind',
    inputFrom: name + 'InputFrom', inputTo: name + 'InputTo',
    from: name + 'From', to: name + 'To',
  }
}
export interface NumericBinding {
  source: BindSource
  inputFrom: number
  inputTo: number
  from: number
  to: number
}
export type MotionBindings = Partial<Record<BindTarget, NumericBinding>>

export function isMusicSource(source: BindSource): source is keyof MusicLevels {
  return Object.hasOwn(musicSources, source)
}
export function usesMusic(item: SkinPart) {
  return !!item.motion && Object.values(item.motion.bindings).some(b => isMusicSource(b.source))
}

export function poseDetails(item: SkinPart, player: SkinPlayer, ratio: Ratio, frame?: Readonly<Ref<MusicLevels | undefined>>, state: StateValues = {}) {
  const motion = item.motion
  const playing = motion && player.playing
  const bindings = motion?.bindings
  function mapped(binding: NumericBinding | undefined) {
    if (!binding) return
    const { source, inputFrom, inputTo, from, to } = binding
    const value = BIND_SOURCES[source].read(player, ratio, frame)
    const fraction = clamp01((value - inputFrom) / (inputTo - inputFrom))
    return from + (to - from) * fraction
  }
  // 有播放角度的唱针暂停时归位，其他仪表继续跟随数值。
  const resting = !playing && motion?.playingRotation !== undefined
  const playAngle = playing ? motion.playingRotation : undefined
  const playOpacity = playing ? motion.playingOpacity : undefined
  const angle = state.Rotation ?? playAngle ?? item.rotation
  const added = resting ? 0 : mapped(bindings?.Rotation) ?? 0
  const boundOpacity = mapped(bindings?.Opacity)
  const pose = {
    Rotation: angle + added,
    OffsetX: mapped(bindings?.OffsetX) ?? 0,
    OffsetY: mapped(bindings?.OffsetY) ?? 0,
    Opacity: state.Opacity ?? boundOpacity ?? playOpacity ?? item.opacity,
  }
  return { pose, resting, angle, added, playAngle, playOpacity, boundOpacity }
}

export function resolvePose(...args: Parameters<typeof poseDetails>) {
  return poseDetails(...args).pose
}
