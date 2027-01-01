import { isButtonArt } from './artwork'
import { isSkinTarget, MAIN_SKIN, type SkinFamily } from './types'
import { directoryScope, pagesFor, selectLocalRow, type LocalState } from './localState'
import { supportsRows } from './queueRows'
import { BADGES } from '@/playlist/presentation'
import { MODE_VIEWS, PANEL_LABELS, type FeatureId, type PanelId } from '@/features/registry'
import { DEFAULT_PLAYBACK_MODE, PLAYBACK_MODES, type PlaybackMode } from '@/playlist/modes'
import { DEFAULT_VOLUME, SEEK_SECONDS, VOLUME_STEP } from '@/playback/levels'
import type { IniSections } from './external'
import type { SkinPart } from './layout'
import type { Ref } from 'vue'
import type { GestureInput } from './gestures'
import { TEXT_SOURCES } from './textBindings'
import { PLAYBACK_VARIABLES } from './skinCss'
import type { SkinPlayer } from './usePlayer'

export const EVENTS = {
  OnClick: '单击', OnDoubleClick: '双击', OnLongPress: '长按',
  OnWheelUp: '滚轮向上', OnWheelDown: '滚轮向下', OnRowActivate: '激活歌曲行',
}
export type Gesture = keyof typeof EVENTS
export type Sequence = Step[]
export type Bindings = Partial<Record<Gesture, Sequence>>

export const CONDITIONS = {
  Playing: ['播放中', p => p.playing],
  NotPlaying: ['未播放', p => !p.playing],
  Muted: ['已静音', p => p.muted],
  Unmuted: ['未静音', p => !p.muted],
  Silent: ['静音或零音量', p => p.volumeIcon === 'mute'],
  VolumeLow: ['低音量（低于 50%）', p => p.volumeIcon === 'low'],
  VolumeHigh: ['高音量（至少 50%）', p => p.volumeIcon === 'high'],
  Resolving: [BADGES.resolving, p => p.phase?.status === 'resolving'],
  Buffering: [BADGES.buffering, p => p.phase?.status === 'buffering'],
  Loading: ['加载中', p => p.loading],
  Error: ['播放出错', p => !!p.errorMessage],
} satisfies Record<string, [string, (player: SkinPlayer) => boolean]>
export type Condition = keyof typeof CONDITIONS

export function conditionNamed(raw: string) {
  return (Object.keys(CONDITIONS) as Condition[]).find(name => name.toLowerCase() === raw.toLowerCase())
}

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
  if (!item.bindings || (!item.when && !supportsRows(item.kind))) return item.bindings
  const active = { ...item.bindings }
  for (const key of Object.keys(active) as Gesture[]) {
    if (!eventVisible(item, key) || !matchesCondition(item.when?.[key], player)) delete active[key]
  }
  return Object.keys(active).length ? active : undefined
}

export function skinTarget(step: string) {
  const colon = step.indexOf(':')
  if (colon >= 0 && step.slice(0, colon).toLowerCase() === 'switchskin') return step.slice(colon + 1).trim()
}

// 切换即结束动作链，后续的 SwitchSkin 不会执行。
export function returnsToMain(bindings?: Bindings) {
  return !!bindings && Object.values(bindings).some(sequence =>
    sequence.map(skinTarget).find(target => target !== undefined) === MAIN_SKIN)
}

export interface RowSelection {
  id: string
  scope: string
  valid(): boolean
  pick(id: string): void
}
interface Controls {
  switchSkin(key: string): void
  local: LocalState
  row?: RowSelection
  player: SkinPlayer
  ratio: Readonly<Ref<number>>
  input?: GestureInput
  groupProgress(group: string): number
  sources: ReadonlyMap<string, ActionSource>
  nextMode(target?: PlaybackMode): void
  search(): void
  openPanel(id: PanelId): void
  stop(): void
  nextEffect(): void
  waitDrawer(group: string): Promise<boolean>
  toggle(group: string, open?: boolean): void
}
type Parameter =
  | { kind: 'row'; label: string; initial: string }
  | { kind: 'choice'; label: string; options: { value: string; label: string }[]; initial: string }
  | { kind: 'number'; feedback: 'volume' | 'progress'; label: string; unit: 'seconds' | 'percent' | 'either'; initial: string; optional?: boolean; positive?: boolean }
type NumericParameter = Extract<Parameter, { kind: 'number' }>
interface ActionSource {
  key: string
  label: string
  unit: 'percent' | 'seconds'
  // 百分比来源沿用播放器的 0–1 比例，只有传给动作时才转为百分数。
  read(ctx: Controls): number | undefined
}

export function actionSources(items: SkinPart[]) {
  const signals = PLAYBACK_VARIABLES
  const sources: ActionSource[] = [
    { key: '@player.progress', label: '播放器 · ' + signals['--mp-progress'].label, unit: 'percent',
      read: c => c.player.hasDuration ? signals['--mp-progress'].read(c.player, c.ratio) : undefined },
    { key: '@player.volume', label: '播放器 · ' + signals['--mp-volume'].label, unit: 'percent', read: c => signals['--mp-volume'].read(c.player) },
    { key: '@player.currenttime', label: '播放器 · ' + TEXT_SOURCES.currenttime.name, unit: 'seconds', read: c => signals['--mp-current-time'].read(c.player) },
    { key: '@player.duration', label: '播放器 · ' + TEXT_SOURCES.duration.name, unit: 'seconds',
      read: c => c.player.hasDuration ? signals['--mp-duration'].read(c.player) : undefined },
    { key: '@input.x', label: '输入 · 指针向右', unit: 'percent', read: c => c.input?.x },
    { key: '@input.y', label: '输入 · 指针向上', unit: 'percent', read: c => c.input?.y },
  ]
  for (const group of groupsFor(items)) {
    sources.push({ key: '@local.drawer.' + group, label: '局部 · 抽屉行程 ' + group, unit: 'percent',
      read: c => c.groupProgress(group) })
  }
  return new Map(sources.map(source => [source.key, source]))
}

function validAmount(param: NumericParameter, value: number, percent: boolean) {
  return Number.isFinite(value) && value >= 0 && value <= (percent ? 100 : Number.MAX_SAFE_INTEGER) &&
    (!param.positive || value > 0)
}

interface ActionDescription {
  label: string
  requires?: FeatureId | ((argument: string) => FeatureId)
  parameter?: Parameter
  run(ctx: Controls, value: string): void
}

const volumeStep = {
  kind: 'number', feedback: 'volume', label: '步长', unit: 'percent', initial: VOLUME_STEP * 100 + '%', optional: true, positive: true,
} as const
const seekStep = {
  kind: 'number', feedback: 'progress', label: '秒数', unit: 'seconds', initial: String(SEEK_SECONDS), optional: true, positive: true,
} as const
const panels = Object.entries(PANEL_LABELS).map(([value, label]) => ({ value, label }))
const percent = (value: string) => parseFloat(value) / 100
export const NEXT_EFFECT = { key: 'NextEffect', label: '切换可视化效果' } as const
const actions = {
  Play: { label: '播放', run: ({ player }) => { if (player.canPlay && !player.canPause) void player.play() } },
  Pause: { label: '暂停', run: ({ player }) => { if (player.canPause) player.pause() } },
  PlayPause: { label: '播放 / 暂停', run: ({ player }) => { if (player.canPlay) void player.onPlayButton() } },
  SwitchSkin: {
    label: '切换子皮肤', parameter: { kind: 'choice' as const, label: '目标皮肤', initial: '', options: [] },
    run: ({ switchSkin }, value) => switchSkin(value),
  },
  SetPage: {
    label: '切换组件页面', parameter: { kind: 'choice' as const, label: '页面', initial: '', options: [] },
    run: ({ local }, value) => { local.page = value },
  },
  OpenDetails: { label: '展开组件详情', run: ({ local }) => { local.details = true } },
  CloseDetails: { label: '收起组件详情', run: ({ local }) => { local.details = false } },
  ToggleDetails: { label: '切换组件详情', run: ({ local }) => { local.details = !local.details } },
  BrowsePlaylist: {
    label: '浏览歌单（不播放）', parameter: { kind: 'row', label: '歌单目录 · 当前歌单 ID', initial: '@item.id' },
    run: ({ local, row }) => { if (row) selectLocalRow(local, row, true) },
  },
  SelectItem: {
    label: '选中当前项（不播放）', parameter: { kind: 'row', label: '当前列表项 · 唯一 ID', initial: '@item.id' },
    run: ({ local, row }) => { if (row) selectLocalRow(local, row, false) },
  },
  PickTrack: {
    label: '选取歌曲', parameter: { kind: 'row', label: '当前列表项 · 歌曲 ID', initial: '@item.id' },
    run: ({ row }) => { if (row) row.pick(row.id) },
  },
  Previous: { label: '上一首', run: ({ player }) => { if (player.transport && player.canPrevious) player.previous() } },
  Next: { label: '下一首', run: ({ player }) => { if (player.transport && player.canNext) player.next() } },
  ToggleMute: { requires: 'volume', label: '切换静音', run: ({ player }) => player.toggleMute() },
  SetVolume: {
    label: '设置音量', parameter: { kind: 'number', feedback: 'volume', label: '目标音量', unit: 'percent', initial: DEFAULT_VOLUME * 100 + '%' },
    run: ({ player }, value) => player.setVolume(percent(value)),
  },
  VolumeUp: {
    label: '增大音量', parameter: volumeStep,
    run: ({ player }, value) => player.setVolume(player.effectiveVolume + percent(value)),
  },
  VolumeDown: {
    label: '减小音量', parameter: volumeStep,
    run: ({ player }, value) => player.setVolume(player.effectiveVolume - percent(value)),
  },
  SeekForward: {
    label: '快进', parameter: seekStep,
    run: ({ player }, value) => player.seekTo(player.currentTime + Number(value)),
  },
  SeekBackward: {
    label: '快退', parameter: seekStep,
    run: ({ player }, value) => player.seekTo(player.currentTime - Number(value)),
  },
  SeekTo: {
    label: '跳转播放', parameter: { kind: 'number', feedback: 'progress', label: '位置', unit: 'either', initial: '0' },
    run: ({ player }, value) => {
      if (player.hasDuration) player.seekTo(value.endsWith('%') ? player.duration * percent(value) : Number(value))
    },
  },
  NextMode: { requires: 'mode', label: '切换播放模式', run: ctx => ctx.nextMode() },
  SetMode: {
    requires: 'mode', label: '设置播放模式',
    parameter: { kind: 'choice', label: '模式', initial: DEFAULT_PLAYBACK_MODE,
      options: PLAYBACK_MODES.map(value => ({ value, label: MODE_VIEWS[value].label })) },
    run: (ctx, value) => ctx.nextMode(value as PlaybackMode),
  },
  RunSearch: { requires: 'search', label: '提交搜索', run: ctx => ctx.search() },
  OpenPanel: {
    requires: value => value as PanelId, label: '打开功能面板',
    parameter: { kind: 'choice', label: '功能', initial: panels[0].value, options: panels },
    run: (ctx, value) => ctx.openPanel(value as PanelId),
  },
  Stop: { label: '停止', run: ctx => ctx.stop() },
  [NEXT_EFFECT.key]: { label: NEXT_EFFECT.label, run: ctx => ctx.nextEffect() },
} satisfies Record<string, ActionDescription>

type ActionName = keyof typeof actions
const names = Object.keys(actions) as ActionName[]
const descriptions: Record<ActionName, ActionDescription> = actions

// 连续输入只从数值动作派生。增量动作在松手时提交一次，避免依赖设备采样率。
export const numericOutputs = names.flatMap(name => {
  const { label, parameter } = descriptions[name]
  if (parameter?.kind !== 'number') return []
  const percent = parameter.unit !== 'seconds'
  return [{
    name, label, feedback: parameter.feedback, incremental: !!parameter.positive,
    unit: percent ? '%' : '秒', maximum: parameter.positive ? parseFloat(parameter.initial) : 100,
    sequence(ratio: number, maximum: number): Sequence {
      const value = ratio * maximum
      return validAmount(parameter, value, percent) ? [`${name}:${value}${percent ? '%' : ''}`] : []
    },
  }]
})

export const MAX_ACTIONS = 8
const groupActions = {
  'ToggleGroup:': ['开合分组', undefined],
  'OpenGroup:': ['展开分组', true],
  'CloseGroup:': ['收起分组', false],
} as const
type GroupPrefix = keyof typeof groupActions
type Action = ActionName | `${ActionName}:${string}` | `${GroupPrefix}${string}`
export const WAIT_DRAWER = 'WaitDrawer'
type Step = Action | typeof WAIT_DRAWER
const prefixes = Object.keys(groupActions) as GroupPrefix[]

// 仅检查已解析的动作。可用性随播放状态改变，不作为安装条件。
export function actionFeature(step: Step) {
  const [name, argument] = step.split(':')
  const action = descriptions[name as ActionName]
  if (action?.parameter?.kind === 'number' && action.parameter.feedback === 'volume') return 'volume'
  return typeof action?.requires === 'function' ? action.requires(argument) : action?.requires
}

export function groupPrefix(action: string) {
  return prefixes.find(key => action.startsWith(key))
}

export async function runActions(sequence: Sequence, ctx: Controls) {
  for (const [index, action] of sequence.entries()) {
    if (action === WAIT_DRAWER) continue
    const prefix = groupPrefix(action)
    if (prefix) {
      const group = action.slice(prefix.length)
      ctx.toggle(group, groupActions[prefix][1])
      if (sequence[index + 1] === WAIT_DRAWER && !await ctx.waitDrawer(group)) return
    } else {
      const colon = action.indexOf(':')
      const name = colon < 0 ? action : action.slice(0, colon)
      const description = descriptions[name as ActionName]
      const param = description.parameter
      let value = colon < 0 ? param?.initial ?? '' : action.slice(colon + 1)
      if (param?.kind === 'number' && value.startsWith('@')) {
        const source = ctx.sources.get(value)
        if (!source) continue
        const raw = source.read(ctx)
        if (raw === undefined) continue
        const ratio = source.unit === 'percent'
        const amount = ratio ? raw * 100 : raw
        if (!validAmount(param, amount, ratio)) continue
        value = String(amount) + (ratio ? '%' : '')
      }
      description.run(ctx, value)
      if (name === 'SwitchSkin') return
    }
  }
}

export function canBind(kind: SkinPart['kind']) {
  return isButtonArt(kind) || ['cover', 'image', 'shape', 'label', 'artist', 'title', 'time', 'currenttime', 'duration',
    'visualizer', 'progress', 'loading', 'error'].includes(kind)
}

function canBindEvent(kind: SkinPart['kind'], event: Gesture) {
  if (event === 'OnRowActivate') return supportsRows(kind)
  // 滑杆的单击和拖动保留原生连续输入，滚轮可逐层配置。
  if (kind === 'volume' || kind === 'progress') return event === 'OnWheelUp' || event === 'OnWheelDown'
  return canBind(kind)
}

// 队列按钮和内嵌队列共用同一区块。切换显示方式时保留另一种方式的绑定。
export function eventVisible(item: SkinPart, event: Gesture) {
  if (event === 'OnRowActivate') return !!(item.inline && item.rows)
  return !item.inline && canBindEvent(item.kind, event)
}

export function groupsFor(items: SkinPart[], exampleGroup?: string) {
  const groups = [...new Set(items.flatMap(p => [p.target, p.group]).filter((key): key is string => !!key))]
  if (!groups.length && exampleGroup) groups.push(exampleGroup)
  return groups
}

export function groupOptions(group: string) {
  return prefixes.map(prefix => {
    const key = prefix + group
    const [label, open] = groupActions[prefix]
    return { key, label: label + ' · ' + group, open }
  })
}

interface ActionOption {
  name: string
  key: string
  label: string
  sources?: ActionSource[]
  parameter?: Parameter
}

export function actionOptions(items: SkinPart[], exampleGroup?: string, item?: SkinPart, family?: SkinFamily): ActionOption[] {
  const targets = family?.options ?? (exampleGroup ? [{ value: 'mini', label: '迷你' }, { value: MAIN_SKIN, label: '主皮肤' }] : [])
  const initial = targets.find(o => o.value !== family?.current)
  const available = [...actionSources(items).values()]
  const pages = pagesFor(items, item?.scope)
  if (!pages.length && exampleGroup) pages.push('info')
  const options: ActionOption[] = names.filter(name =>
    (name !== 'SwitchSkin' || !!initial) &&
    (name !== 'SetPage' || pages.length > 0) &&
    (name !== 'BrowsePlaylist' || !item || item.rows?.collection?.source === directoryScope)
  ).map(name => {
    const { label } = descriptions[name]
    const parameter: Parameter | undefined = name === 'SetPage'
      ? { ...actions.SetPage.parameter, initial: pages[0], options: pages.map(value => ({ value, label: value })) }
      : name === 'SwitchSkin' && initial
        ? { ...actions.SwitchSkin.parameter, initial: initial.value, options: targets }
        : descriptions[name].parameter
    const required = parameter && (parameter.kind !== 'number' || !parameter.optional)
    const sources = parameter?.kind === 'number'
      ? available.filter(s => parameter.unit === 'either' || parameter.unit === s.unit) : undefined
    return { name, label, parameter, sources, key: required ? name + ':' + parameter.initial : name }
  })
  for (const group of groupsFor(items, exampleGroup)) {
    for (const { key, label } of groupOptions(group)) options.push({ name: key, key, label })
  }
  return options
}

export function parameterHint(param: Parameter): string {
  if (param.kind === 'row') return param.label + ' · 仅在激活列表项时使用 ' + param.initial
  if (param.kind === 'choice') return param.label + '可选 ' + param.options.map(item => item.value).join('、')
  if (param.unit === 'either') return '位置应为非负秒数或 0–100%'
  if (param.unit === 'percent') return param.positive ? '步长应大于 0 且不超过 100%' : '目标音量应在 0–100% 之间'
  return '秒数应大于 0'
}

// 原始绑定仍保存为字符串。只有描述表声明的动作可以带参数，分组只允许当前布局中已有的 ID。
function readStep(token: string, allowed: Map<string, ActionOption>, event: Gesture, template: boolean): Step | undefined {
  if (token === WAIT_DRAWER.toLowerCase()) return WAIT_DRAWER
  const colon = token.indexOf(':')
  // 独立组件只校验目标 ID，插入时再对照目标皮肤包的实际目录。
  const target = template ? skinTarget(token) : undefined
  if (target !== undefined) return isSkinTarget(target) ? `SwitchSkin:${target}` : undefined
  const option = allowed.get(token) ?? (colon < 0 ? undefined : allowed.get(token.slice(0, colon)))
  if (!option) return
  const { name, parameter } = option
  if (!parameter) return token === name.toLowerCase() ? name as Step : undefined
  if (colon < 0) return parameter.kind === 'number' && parameter.optional ? name as Step : undefined
  const raw = token.slice(colon + 1).trim()
  if (parameter.kind === 'row') {
    if (event === 'OnRowActivate' && raw === parameter.initial) return option.key as Step
    return
  }
  if (parameter.kind === 'choice') {
    const found = parameter.options.find(item => item.value === raw)
    if (found) return (name + ':' + found.value) as Step
    return
  }
  if (raw.startsWith('@')) {
    const source = option.sources?.find(s => s.key === raw)
    if (source) return (name + ':' + source.key) as Step
    return
  }
  const match = /^(\d+(?:\.\d+)?|\.\d+)(%?)$/.exec(raw)
  if (!match || (match[2] && parameter.unit === 'seconds')) return
  const number = Number(match[1])
  const ratio = parameter.unit === 'percent' || !!match[2]
  if (!validAmount(parameter, number, ratio)) return
  return (name + ':' + match[1] + (ratio ? '%' : '')) as Step
}

export function fixedClick(kind: SkinPart['kind'], event: Gesture) {
  return kind === 'play' && event === 'OnClick'
}

export function opensGroup(part: SkinPart, group: string) {
  // 列表可能为空，歌曲行不能充当抽屉的唯一入口。
  if (part.inline) return false
  return part.target === group || Object.entries(part.bindings ?? {}).some(([event, sequence]) =>
    event !== 'OnRowActivate' && sequence.some(action => prefixes.some(prefix => groupActions[prefix][1] !== false && action === prefix + group)))
}

// 扫描时逐条降级，编辑器则在写入前提示具体行号。
export function readInteractions(items: SkinPart[], sections: IniSections, warn?: (message: string) => void, family?: SkinFamily | 'template') {
  const byScope = new Map<string, Map<string, ActionOption>>()
  for (const item of items) {
    const section = sections.get(item.key)!
    function readCondition(key: string, supported: boolean) {
      const raw = section.get(key)
      if (!raw) return
      const found = conditionNamed(raw)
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
      // 只为实际绑定了手势的作用域生成选项。目录比普通行多一个浏览动作。
      const keyForOptions = item.scope + (item.rows?.collection?.source === directoryScope ? '.directory' : '')
      let allowed = byScope.get(keyForOptions)
      if (!allowed) {
        allowed = new Map(actionOptions(items, undefined, item, family === 'template' ? undefined : family).map(option => [option.name.toLowerCase(), option]))
        byScope.set(keyForOptions, allowed)
      }
      const tokens = value.split(',').map(token => token.trim().toLowerCase())
      const sequence = tokens.map(token => readStep(token, allowed, event, family === 'template'))
      if (!canBindEvent(item.kind, event) || sequence.length > MAX_ACTIONS || !sequence.every(a => a !== undefined) ||
          sequence.some((step, n) => step === WAIT_DRAWER &&
            (!n || n === sequence.length - 1 || !groupPrefix(sequence[n - 1]!))) ||
          (fixedClick(item.kind, event) && (sequence.length !== 1 || sequence[0] !== 'PlayPause'))) {
        const invalid = tokens[sequence.indexOf(undefined)]
        const parameter = invalid && allowed.get(invalid.split(':')[0])?.parameter
        const hint = invalid?.includes(':@') ? '请选用与参数单位匹配的可用来源' : parameter && parameterHint(parameter)
        const message = `${section.at(key)} 不支持 ${event}=${value}` + (hint ? '，' + hint : '')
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
