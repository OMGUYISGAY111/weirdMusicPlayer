import { SEEK_SECONDS, VOLUME_STEP } from '@/playback/levels'
import type { IniSections } from './external'
import type { SkinPart } from './layout'
import type { SkinPlayer } from './usePlayer'

export const EVENTS = {
  OnClick: '单击', OnDoubleClick: '双击', OnLongPress: '长按',
  OnWheelUp: '滚轮向上', OnWheelDown: '滚轮向下',
}
export type Gesture = keyof typeof EVENTS
export type Bindings = Partial<Record<Gesture, Step[]>>

export const CONDITIONS = {
  Playing: ['播放中', p => p.playing],
  NotPlaying: ['未播放', p => !p.playing],
  Muted: ['已静音', p => p.muted],
  Unmuted: ['未静音', p => !p.muted],
  Loading: ['加载中', p => p.loading],
  Error: ['播放出错', p => !!p.errorMessage],
} satisfies Record<string, [string, (player: SkinPlayer) => boolean]>
export type Condition = keyof typeof CONDITIONS

export function canHide(kind: SkinPart['kind']) {
  return kind !== 'play' && kind !== 'surface'
}

// 拨片本身始终反映可操作的分组行程，条件只提前展开跟随它的图层。
export function canOpenWhen(item: SkinPart) {
  return !!item.closed && !item.target
}

export function matchesCondition(condition: Condition | undefined, player: SkinPlayer) {
  return !condition || CONDITIONS[condition][1](player)
}

export function activeBindings(item: SkinPart, player: SkinPlayer) {
  if (!item.when) return item.bindings
  const active = { ...item.bindings }
  for (const key of Object.keys(item.when) as Gesture[]) {
    if (!matchesCondition(item.when[key], player)) delete active[key]
  }
  return Object.keys(active).length ? active : undefined
}

interface Controls {
  player: SkinPlayer
  nextMode(): void
  stop(): void
  nextEffect(): void
  waitDrawer(group: string): Promise<boolean>
  toggle(group: string, open?: boolean): void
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

export const MAX_ACTIONS = 8
const groupActions = {
  'ToggleGroup:': ['开合分组', undefined],
  'OpenGroup:': ['展开分组', true],
  'CloseGroup:': ['收起分组', false],
} as const
type GroupPrefix = keyof typeof groupActions
type Action = keyof typeof actions | `${GroupPrefix}${string}`
export const WAIT_DRAWER = 'WaitDrawer'
type Step = Action | typeof WAIT_DRAWER
const prefixes = Object.keys(groupActions) as GroupPrefix[]

export function groupPrefix(action: string) {
  return prefixes.find(key => action.startsWith(key))
}

export async function runActions(sequence: Step[], ctx: Controls) {
  for (const [index, action] of sequence.entries()) {
    if (action === WAIT_DRAWER) continue
    const prefix = groupPrefix(action)
    if (prefix) {
      const group = action.slice(prefix.length)
      ctx.toggle(group, groupActions[prefix][1])
      if (sequence[index + 1] === WAIT_DRAWER && !await ctx.waitDrawer(group)) return
    } else actions[action as keyof typeof actions][1](ctx)
  }
}

export function canBind(kind: SkinPart['kind']) {
  return ['cover', 'image', 'shape', 'label', 'artist', 'title', 'time', 'currenttime', 'duration',
    'visualizer', 'play', 'next', 'previous', 'stop', 'mute', 'mode'].includes(kind)
}

export function groupsFor(items: SkinPart[]) {
  return [...new Set(items.flatMap(p => [p.target, p.group]).filter((key): key is string => !!key))]
}

export function actionOptions(items: SkinPart[], exampleGroup?: string) {
  const options = (Object.keys(actions) as (keyof typeof actions)[]).map(key =>
    ({ key: key as Action, label: actions[key][0] }))
  const groups = groupsFor(items)
  if (!groups.length && exampleGroup) groups.push(exampleGroup)
  for (const group of groups) {
    for (const prefix of prefixes)
      options.push({ key: `${prefix}${group}`, label: groupActions[prefix][0] + ' · ' + group })
  }
  return options
}

export function fixedClick(kind: SkinPart['kind'], event: Gesture) {
  return kind === 'play' && event === 'OnClick'
}

export function opensGroup(part: SkinPart, group: string) {
  return part.target === group || Object.values(part.bindings ?? {}).some(sequence =>
    sequence.some(action => prefixes.some(prefix => groupActions[prefix][1] !== false && action === prefix + group)))
}

// 扫描时逐条降级，编辑器则在写入前提示具体行号。
export function readInteractions(items: SkinPart[], sections: IniSections, warn?: (message: string) => void) {
  const allowed = new Map<string, Step>(actionOptions(items).map(({ key }) => [key.toLowerCase(), key]))
  allowed.set(WAIT_DRAWER.toLowerCase(), WAIT_DRAWER)
  for (const item of items) {
    const section = sections.get(item.key)!
    function readCondition(key: string, supported: boolean) {
      const raw = section.get(key)
      if (!raw) return
      const found = (Object.keys(CONDITIONS) as Condition[]).find(name => name.toLowerCase() === raw.toLowerCase())
      if (supported && found) return found
      const message = section.at(key) + ' 不支持 ' + key + '=' + raw
      if (!warn) throw new Error(message)
      warn(message + '，已忽略')
      return false
    }
    const visible = readCondition('visiblewhen', canHide(item.kind))
    if (visible) item.visibleWhen = visible
    const open = readCondition('openwhen', canOpenWhen(item))
    if (open) item.openWhen = open
    for (const event of Object.keys(EVENTS) as Gesture[]) {
      const key = event.toLowerCase()
      const value = section.get(key)
      const condition = readCondition(key + 'when', !!value && !fixedClick(item.kind, event))
      if (!value || condition === false) continue
      const sequence = value.split(',').map(token => allowed.get(token.trim().toLowerCase()))
      if (!canBind(item.kind) || sequence.length > MAX_ACTIONS || !sequence.every(a => a !== undefined) ||
          sequence.some((step, n) => step === WAIT_DRAWER &&
            (!n || n === sequence.length - 1 || !groupPrefix(sequence[n - 1]!))) ||
          (fixedClick(item.kind, event) && (sequence.length !== 1 || sequence[0] !== 'PlayPause'))) {
        const message = `${section.at(key)} 不支持 ${event}=${value}`
        if (!warn) throw new Error(message)
        warn(message + '，已忽略')
        continue
      }
      if (condition) {
        item.when ??= {}
        item.when[event] = condition
      }
      item.bindings ??= {}
      item.bindings[event] = sequence
    }
  }
}
