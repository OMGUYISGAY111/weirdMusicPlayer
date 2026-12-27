import { watch } from 'vue'
import type { LayoutPlayerProps } from './useLayoutState'
import type { useLayoutGroups } from './useLayoutGroups'
import { isPlaybackActive, type PlaybackPhase } from '../playback/types'
import type { IniSections } from './external'
import type { SkinPart } from './layout'
import { groupOptions, groupsFor, NEXT_EFFECT } from './interactions'

export const LIFECYCLE_EVENTS = {
  OnTrackChange: '切换歌曲', OnPlay: '开始播放', OnPause: '暂停', OnEnded: '播放结束',
  OnBufferStart: '进入缓冲', OnBufferEnd: '结束缓冲', OnError: '播放失败',
}
type EventName = keyof typeof LIFECYCLE_EVENTS
export const SHOW_SECONDS = { min: 0.1, max: 60, initial: 3 }
type VisualAction = { key: string; label: string } & (
  { kind: 'effect' } |
  { kind: 'group'; group: string; open?: boolean } |
  { kind: 'show'; group: string; seconds: number }
)
export type Lifecycle = Partial<Record<EventName, VisualAction>>

// 先清掉上一首的缓冲提示。恢复缓冲不算重新开始播放，切歌、失败和结束也不算暂停。
export function lifecycleChanges(before: PlaybackPhase, after: PlaybackPhase): EventName[] {
  const events: EventName[] = []
  const changed = before.track !== after.track
  const from = before.status, to = after.status
  if (!changed && from === to) return events
  if (from === 'buffering') events.push('OnBufferEnd')
  if (changed && after.track) events.push('OnTrackChange')
  const active = !changed && isPlaybackActive(from)
  if (!active && isPlaybackActive(to)) events.push('OnPlay')
  if (active && to === 'paused') events.push('OnPause')
  if (to === 'buffering') events.push('OnBufferStart')
  if (to === 'ended') events.push('OnEnded')
  if (to === 'error') events.push('OnError')
  return events
}

// 自动切歌会在同一轮更新中经过 ended 和 resolving。同步观察完整快照，挂载时不回放。
export function useLayoutLifecycle(props: LayoutPlayerProps, groups: Pick<ReturnType<typeof useLayoutGroups>, 'toggle' | 'show'>,
  nextEffect: () => void) {
  watch(() => props.layout.lifecycle && !props.editing && !props.preview ? props.player.phase : undefined, (after, before) => {
    if (!after || !before) return
    for (const event of lifecycleChanges(before, after)) {
      const action = props.layout.lifecycle?.[event]
      // 只更新本实例的视觉状态，不经过能控制播放器和面板的手势执行器。
      if (action?.kind === 'effect') nextEffect()
      if (action?.kind === 'group') groups.toggle(action.group, action.open)
      if (action?.kind === 'show') groups.show(action.group, action.seconds)
    }
  }, { flush: 'sync' })
}

export function lifecycleOptions(items: SkinPart[], exampleGroup?: string) {
  const choices: VisualAction[] = []
  if (exampleGroup || items.some(p => p.kind === 'visualizer' && p.scope === 'window')) choices.push({ ...NEXT_EFFECT, kind: 'effect' })
  for (const group of groupsFor(items, exampleGroup)) {
    for (const option of groupOptions(group)) choices.push({ ...option, kind: 'group', group })
    choices.push({
      key: 'ShowGroup:' + group, label: '限时展开 · ' + group, kind: 'show', group, seconds: SHOW_SECONDS.initial,
    })
  }
  return choices
}

export function readLifecycle(items: SkinPart[], sections: IniSections, warn?: (message: string) => void) {
  const frame = sections.get('window')!
  const bindings: Lifecycle = {}
  let choices: VisualAction[] | undefined
  for (const event of Object.keys(LIFECYCLE_EVENTS) as EventName[]) {
    const key = event.toLowerCase()
    const raw = frame.get(key)
    if (!raw) continue
    choices ??= lifecycleOptions(items)
    const token = raw.toLowerCase()
    const action = choices.find(a => a.kind === 'show'
      ? token.startsWith(a.key.toLowerCase() + ':') : token === a.key.toLowerCase())
    if (action?.kind === 'show') {
      const value = token.slice(action.key.length + 1)
      const seconds = Number(value)
      if (/^(?:\d+\.?\d*|\.\d+)$/.test(value) && seconds >= SHOW_SECONDS.min && seconds <= SHOW_SECONDS.max) {
        bindings[event] = { ...action, seconds }
        continue
      }
    } else if (action) {
      bindings[event] = action
      continue
    }
    const message = frame.at(key) + ' 不支持 ' + event + '=' + raw + '，请选择一个可用的视觉动作' +
      (action ? `，限时展开应为 ${SHOW_SECONDS.min}–${SHOW_SECONDS.max} 秒` : '')
    if (!warn) throw new Error(message)
    warn(message + '，已忽略')
  }
  return Object.keys(bindings).length ? bindings : undefined
}
