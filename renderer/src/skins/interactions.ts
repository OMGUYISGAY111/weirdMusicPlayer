import { SEEK_SECONDS, VOLUME_STEP } from '@/playback/levels'
import type { IniSections } from './external'
import type { SkinPart } from './layout'
import type { SkinPlayer } from './usePlayer'

export const EVENTS = {
  OnClick: '单击', OnDoubleClick: '双击', OnLongPress: '长按',
  OnWheelUp: '滚轮向上', OnWheelDown: '滚轮向下',
}
export type Gesture = keyof typeof EVENTS
export type Bindings = Partial<Record<Gesture, Action>>

interface Controls {
  player: SkinPlayer
  nextMode(): void
  stop(): void
  nextEffect(): void
  toggle(group: string): void
}
const actions = {
  PlayPause: ['播放 / 暂停', ({ player }) => { if (player.canPlay) void player.onPlayButton() }],
  Previous: ['上一首', ({ player }) => { if (player.transport && player.canPrevious) player.previous() }],
  Next: ['下一首', ({ player }) => { if (player.transport && player.canNext) player.next() }],
  ToggleMute: ['切换静音', ({ player }) => player.toggleMute()],
  VolumeUp: [`音量 +${VOLUME_STEP * 100}%`, ({ player }) => player.setVolume(player.effectiveVolume + VOLUME_STEP)],
  VolumeDown: [`音量 −${VOLUME_STEP * 100}%`, ({ player }) => player.setVolume(player.effectiveVolume - VOLUME_STEP)],
  SeekForward: [`快进 ${SEEK_SECONDS} 秒`, ({ player }) => player.seekTo(player.currentTime + SEEK_SECONDS)],
  SeekBackward: [`快退 ${SEEK_SECONDS} 秒`, ({ player }) => player.seekTo(player.currentTime - SEEK_SECONDS)],
  NextMode: ['切换播放模式', ctx => ctx.nextMode()],
  Stop: ['停止', ctx => ctx.stop()],
  NextEffect: ['切换可视化效果', ctx => ctx.nextEffect()],
} satisfies Record<string, [string, (ctx: Controls) => void]>

const groupPrefix = 'ToggleGroup:'
type Action = keyof typeof actions | `${typeof groupPrefix}${string}`
export function runAction(action: Action, ctx: Controls) {
  if (action.startsWith(groupPrefix)) ctx.toggle(action.slice(groupPrefix.length))
  else actions[action as keyof typeof actions][1](ctx)
}

export function canBind(kind: SkinPart['kind']) {
  return ['cover', 'image', 'shape', 'label', 'artist', 'title', 'time', 'currenttime', 'duration',
    'visualizer', 'play', 'next', 'previous', 'stop', 'mute', 'mode'].includes(kind)
}

export function groupsFor(items: SkinPart[]) {
  return [...new Set(items.flatMap(p => [p.target, p.group]).filter((key): key is string => !!key))]
}

export function actionOptions(items: SkinPart[]) {
  const options = (Object.keys(actions) as (keyof typeof actions)[]).map(key =>
    ({ key: key as Action, label: actions[key][0] }))
  for (const group of groupsFor(items)) {
    options.push({ key: `${groupPrefix}${group}`, label: '开合分组 · ' + group })
  }
  return options
}

export function fixedClick(kind: SkinPart['kind'], event: Gesture) {
  return kind === 'play' && event === 'OnClick'
}

export function opensGroup(part: SkinPart, group: string) {
  return part.target === group || Object.values(part.bindings ?? {}).includes(`${groupPrefix}${group}`)
}

// 扫描时逐条降级，编辑器则在写入前提示具体行号。
export function readInteractions(items: SkinPart[], sections: IniSections, warn?: (message: string) => void) {
  const allowed = new Map(actionOptions(items).map(({ key }) => [key.toLowerCase(), key]))
  for (const item of items) {
    const section = sections.get(item.key)!
    for (const event of Object.keys(EVENTS) as Gesture[]) {
      const key = event.toLowerCase()
      const value = section.get(key)
      if (!value) continue
      const action = allowed.get(value.toLowerCase())
      if (!canBind(item.kind) || !action || (fixedClick(item.kind, event) && action !== 'PlayPause')) {
        const message = `${section.at(key)} 不支持 ${event}=${value}`
        if (!warn) throw new Error(message)
        warn(message + '，已忽略')
        continue
      }
      item.bindings ??= {}
      item.bindings[event] = action
    }
  }
}
