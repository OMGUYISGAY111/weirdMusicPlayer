<script setup lang="ts">
import { computed, inject, ref, watch, type CSSProperties } from 'vue'
import { fontStack, resolvedTypography } from './typography'
import { formDisabled } from './forms'
import { componentProviders, providedBy } from './components'
import FormControl from './FormControl.vue'
import type { MediaSearchSource } from '@/bridge/host'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import VolumeControl from '@/features/VolumeControl.vue'
import { componentPreference, useSettingsStore } from '@/stores/settings'
import type { SkinId } from './types'
import { createLocalState, localConfigs, localVisible, type LocalState } from './localState'
import { supportsRows } from './queueRows'
import { caption } from './textBindings'
import { resolveState, statePosition, type StateValues } from './states'
import { isButtonArt, useArtwork } from './artwork'
import { host } from '@/bridge/host'
import { PART_DEFINITIONS, DRAWER_PROGRESS, VISUALIZERS, PROGRESS_THUMB, hasSeparateMute, isDrawerHandle, isLayoutFeature, type SkinLayout, type SkinPart } from './layout'
import { BIND_SOURCES, musicFrameKey, resolvePose } from './bindings'
import { lifecycleChanges } from './lifecycle'
import { useSkinMotion } from './useSkinMotion'
import { useDrawerDrag } from './useDrawerDrag'
import { ancestors, groupLayers } from './layoutGeometry'
import LayoutLayer from './LayoutLayer.vue'
import PlayerTransport from './PlayerTransport.vue'
import type { SkinPlayer } from './usePlayer'
import { pointerPosition, useProgress } from './useProgress'
import PositionMap from './PositionMap.vue'
import MusicVisualizer from './MusicVisualizer.vue'
import type { FeatureId } from '@/features/registry'
import { useFeatures } from '@/features/context'
import { gestureDirective, type GestureInput } from './gestures'
import { actionSources, activeBindings, matchesCondition, returnsToMain, runActions, type Sequence, type RowSelection } from './interactions'

const { layout, player, editing, preview, skinId, editKey } = defineProps<{
  skinId: SkinId; editKey?: string; layout: SkinLayout; player: SkinPlayer; editing?: boolean; preview?: boolean
}>()
const effects = Object.keys(VISUALIZERS) as (keyof typeof VISUALIZERS)[]
// 状态属于布局实例。按容器键索引而非挂在 DOM 上，换页卸载子图层时仍保留。
const locals = computed(() => {
  const map = new Map<string, LocalState>()
  for (const [scope, config] of localConfigs(layout)) {
    const saved = !editing && !preview && config.remember.length ? componentPreference(skinId, scope).read() : undefined
    map.set(scope, createLocalState(layout.items.filter(p => p.scope === scope), config, effects, saved))
  }
  // 通过图层树进入对应页面，避免编辑时多个页面重叠。导航按钮也预览其目的页。
  const focus = editing && layout.items.find(p => p.key === editKey)
  if (focus) {
    for (const p of [focus, ...ancestors(layout.items, focus)]) {
      const state = map.get(p.scope)!
      const jump = p.bindings?.OnClick?.find(a => a.startsWith('SetPage:'))
      if (p.page || jump) state.page = p.page ?? jump?.split(':')[1]
      if (p.detailWhen) state.details = p.detailWhen === 'open'
    }
  }
  return map
})
const local = (scope = 'window') => locals.value.get(scope)!
watch(locals, (states, _, cleanup) => {
  if (editing || preview) return
  for (const [scope, { remember }] of localConfigs(layout)) {
    if (!remember.length) continue
    const state = states.get(scope)!
    const preference = componentPreference(skinId, scope)
    cleanup(watch(() => Object.fromEntries(remember.map(key => [key, state[key]])), preference.save, { flush: 'sync' }))
  }
}, { immediate: true })
function cycle(step: number, state = local()) {
  state.effect = effects[(effects.indexOf(state.effect) + step + effects.length) % effects.length]
}
function stop() {
  player.pause()
  player.seekTo(0)
}
const expanded = ref(new Set<string>())
const drawer = useDrawerDrag(toggle)
const { dragging } = drawer
const canvas = ref<HTMLElement>()
const motion = useSkinMotion(canvas)

function toggle(key: string, open?: boolean) {
  drawer.cancelGroup(key)
  motion.cancel(key)
  const groups = expanded.value
  if (open ?? !groups.has(key)) groups.add(key)
  else groups.delete(key)
}
watch(() => layout, () => {
  drawer.cancel()
  motion.cancelAll()
  expanded.value.clear()
})
watch(dragging, (drag, before) => {
  if (drag && !before) motion.cancel(drag.group)
}, { flush: 'sync' })

// 自动切歌会在同一轮更新中经过 ended 和 resolving。同步观察完整快照，挂载时不回放。
watch(() => layout.lifecycle && !editing && !preview ? player.phase : undefined, (after, before) => {
  if (!after || !before) return
  for (const event of lifecycleChanges(before, after)) {
    const action = layout.lifecycle?.[event]
    // 只更新本实例的视觉状态，不经过能控制播放器和面板的手势执行器。
    if (action?.kind === 'effect') cycle(1)
    if (action?.kind === 'group') toggle(action.group, action.open)
    if (action?.kind === 'show') {
      toggle(action.group, true)
      motion.scheduleClose(action.group, action.seconds, () => toggle(action.group, false))
    }
  }
}, { flush: 'sync' })

const features = useFeatures()
// 列表是可重复的数据视图，不抢占队列按钮和「更多」的功能位置。
const queuePanel = computed(() => {
  const queue = features.entries().queue
  return queue && 'panel' in queue ? queue.panel : undefined
})
const frame = inject(musicFrameKey)
const sources = computed(() => actionSources(layout.items))
function dispatch(action: Sequence, source: HTMLElement, input?: GestureInput, row?: RowSelection) {
  const key = source.dataset.input ?? source.closest<HTMLElement>('.piece[data-part]')?.dataset.part
  const item = layout.items.find(p => p.key === key)
  if (!item) return
  const state = local(item.scope)
  return runActions(action, {
    switchSkin(key) {
      if (editing || preview) return
      const settings = useSettingsStore()
      if (settings.activeSkin.id === skinId) settings.switchSkin(key)
    },
    local: state, ratio, input, row, groupProgress, sources: sources.value,
    player, stop, toggle, waitDrawer: motion.waitDrawer, nextEffect: () => cycle(1, state),
    search: () => { void features.entries().search?.submitSearch?.(sites.value[item.scope]) },
    openPanel: id => features.openPanel(id, source.querySelector('button') ?? source),
    nextMode(target) {
      const mode = features.entries().mode
      if (!mode || !('run' in mode) || mode.disabled) return
      if (target) mode.setMode?.(target)
      else void mode.run(player)
    },
  })
}
const gestures = gestureDirective(dispatch)
function rowAction(item: SkinPart) {
  if (editing || preview || !item.rows) return
  const action = activeBindings(item, player)?.OnRowActivate
  if (!action) return
  return (row: RowSelection, event: MouseEvent) => {
    const source = event.currentTarget as HTMLElement
    void dispatch(action, source, event.detail ? pointerPosition(source, event) : undefined, row)
  }
}
const art = useArtwork()
const { time, ratio, bufferedSegments, seek } = useProgress(player)
const textContext = { player, time, entries: features.entries, preview: editing || preview }
const sites = ref<Record<string, MediaSearchSource | undefined>>({})
watch(() => layout, () => { sites.value = {} })
function submitted(item: SkinPart) {
  if (editing || preview) return
  // 回车仅关联同一作用域当前显示的搜索按钮，不触发文件操作。
  const submit = item.submit ?? visible.value.find(p => !p.disabled && p.item.scope === item.scope &&
    p.item.submit?.task === 'search' && ancestors(layout.items, p.item).every(parent =>
      visible.value.some(layer => layer.item.key === parent.key && !layer.disabled)))?.item.submit
  if (submit?.openGroup) toggle(submit.openGroup, true)
}
const splitVolume = computed(() => hasSeparateMute(layout))
const progress = computed(() => `${ratio.value * 100}%`)
const BUTTON_TARGET = 36

function groupProgress(group: string) {
  return dragging.value?.group === group ? dragging.value.progress : Number(editing || expanded.value.has(group))
}
const fold = computed(() => {
  const size = layout.fold
  if (!size || editing) return
  return {
    group: size.group,
    dx: layout.width - (size.width ?? layout.width),
    dy: layout.height - (size.height ?? layout.height),
  }
})

function grabDrawer(event: PointerEvent, item: SkinPart) {
  if (!canvas.value || !item.closed || !item.target) return
  const scale = canvas.value.parentElement!.getBoundingClientRect().width / layout.width
  let dx = item.x - item.closed.x
  let dy = item.y - item.closed.y
  // 同组的父容器也会滑动，指针距离要覆盖拨片在画布上的完整行程。
  for (const parent of ancestors(layout.items, item)) {
    if (!parent.closed || parent.group !== item.target || (parent.openWhen && matchesCondition(parent.openWhen, player))) continue
    dx += parent.x - parent.closed.x
    dy += parent.y - parent.closed.y
  }
  if (fold.value?.group === item.target) {
    // 画布水平居中，底部播放条向上长，紧凑模式则上下各长一半。
    dx -= fold.value.dx / 2
    dy -= fold.value.dy * Number(getComputedStyle(canvas.value).getPropertyValue('--mp-anchor-y') || 1)
  }
  // 快速反向时从屏幕上的过渡位置接手，避免跳到上一动作的终点。
  const value = getComputedStyle(event.currentTarget as HTMLElement).getPropertyValue(DRAWER_PROGRESS)
  // 拨片恰好留在原地时仍可点击，也可沿设计方向拖动。
  if (!dx && !dy) { dx = item.x - item.closed.x; dy = item.y - item.closed.y }
  drawer.begin(event, item.target, Number(value), dx * scale, dy * scale)
}

// 按实际 CSS 像素计算，滑杆的透明输入区也算障碍。每对控件在间距较大的轴上各取一半。
function fitButtonTargets(root: HTMLElement) {
  const targets = Array.from(root.querySelectorAll<HTMLElement>('button:not(.embedded-queue button), input, select, [data-interactive]:not(:has(button))'), el => ({
    el, rect: el.getBoundingClientRect(),
  })).filter(t => t.rect.width && t.rect.height)
  for (const { el, rect: r } of targets) {
    if (!(el instanceof HTMLButtonElement) || el.closest('.embedded-queue, .effect-selector')) continue
    let left = Math.max(0, (BUTTON_TARGET - r.width) / 2), right = left
    let top = Math.max(0, (BUTTON_TARGET - r.height) / 2), bottom = top
    for (const { rect: other } of targets) {
      if (other === r) continue
      const dx = Math.max(other.left - r.right, r.left - other.right)
      const dy = Math.max(other.top - r.bottom, r.top - other.bottom)
      if (dx < 0 && dy < 0) {
        left = right = top = bottom = 0
        break
      }
      if (dx >= dy) {
        if (other.left >= r.right) right = Math.min(right, dx / 2)
        else left = Math.min(left, dx / 2)
      } else if (other.top >= r.bottom) bottom = Math.min(bottom, dy / 2)
      else top = Math.min(top, dy / 2)
    }
    const inset = [top, right, bottom, left]
    const expand = inset.some(Boolean) && !el.closest('.hotspot, .rotated')
    el.toggleAttribute('data-expanded-hit', expand)
    el.style.setProperty('--mp-hit-inset', expand ? inset.map(n => -n + 'px').join(' ') : '')
  }
}
watch([canvas, () => layout], ([root], _, cleanup) => {
  if (!root) return
  const observer = new ResizeObserver(() => fitButtonTargets(root))
  observer.observe(root)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
// 容器宽度是唯一缩放基准。命中区、圆角和文字都使用同一套设计坐标。
const units = (value: number) => `${value / layout.width * 100}cqw`
const mask = computed(() => layout.alphaClip ? art.value.background : undefined)
// 保持外层容器宽度作为 cqw 标尺，只有可见画布参与伸缩。
const canvasSize = computed(() => {
  const size = fold.value
  if (!size) return
  const remaining = 1 - groupProgress(size.group)
  return { width: units(layout.width - size.dx * remaining), height: units(layout.height - size.dy * remaining) }
})
const canvasStyle = computed(() => ({
  ...canvasSize.value,
  '--mp-thumb-min': PROGRESS_THUMB.min + 'px',
  '--mp-thumb-ratio': PROGRESS_THUMB.ratio,
  backgroundSize: mask.value ? '100% 100%' : undefined,
  backgroundImage: mask.value ? 'var(--mp-art-background)' : undefined,
  boxShadow: mask.value ? 'none' : undefined,
  backgroundColor: layout.split || mask.value ? 'transparent' : layout.background ?? 'var(--mp-bg)',
  borderRadius: units(layout.split || mask.value ? 0 : layout.radius ?? 14),
}))
function placement(item: SkinPart, state: StateValues): CSSProperties {
  const motion = item.motion
  const { x, y } = statePosition(item, state)
  const textStyle = item.states ? resolvedTypography(item, state) : item
  const palette: CSSProperties = {}
  for (const field of PART_DEFINITIONS[item.kind].colors ?? []) {
    const override = field.key === 'FillColor' || field.key === 'TrackColor' ? state[field.key] : undefined
    const value = override ?? item.colors?.[field.key] ?? ('fallback' in field ? field.fallback : undefined)
    if (value) palette[field.variable] = value
  }
  if (item.rows) palette['--mp-row-height'] = units(item.rows.height)
  if (item.rows?.collection) {
    palette['--mp-row-width'] = units(item.rows.collection.width)
    palette['--mp-row-gap'] = units(item.rows.collection.gap)
  }
  return {
    ...palette,
    left: units(x), top: units(y), width: units(item.width), height: units(item.height),
    borderRadius: item.radius === undefined ? undefined : units(item.radius),
    '--mp-piece-bg': (item.kind === 'play' ? undefined : state.Background ?? item.background) ?? 'transparent', color: state.Color ?? item.color,
    fontSize: `max(${Math.min(11, textStyle.fontSize)}px, ${units(textStyle.fontSize)})`,
    fontFamily: fontStack(textStyle.fontFamily),
    fontWeight: textStyle.fontWeight ?? (item.bold ? 700 : 400), textAlign: textStyle.align,
    fontStyle: textStyle.italic === undefined ? undefined : textStyle.italic ? 'italic' : 'normal',
    fontSynthesis: textStyle.italic || textStyle.fontWeight ? 'weight style' : undefined,
    letterSpacing: textStyle.letterSpacing === undefined ? undefined : units(textStyle.letterSpacing),
    lineHeight: textStyle.lineHeight,
    '--mp-text-leading': textStyle.lineHeight,
    '--mp-text-weight': textStyle.fontWeight,
    zIndex: item.zIndex,
    transformOrigin: motion ? `${units(motion.originX)} ${units(motion.originY)}` : undefined,
    '--mp-transition-duration': motion?.transition ? `${motion.transition}ms` : undefined,
    '--mp-transition-easing': motion?.easing,
    '--mp-skin-icon': state.Color ?? item.color, '--mp-control-size': units(Math.min(item.width, item.height)),
    '--mp-control-radius': item.radius === undefined ? undefined : units(item.radius),
    '--mp-play-bg': item.kind === 'play' ? state.Background ?? item.background : undefined,
    '--mp-spin-duration': item.spinRPM ? `${60 / Math.abs(item.spinRPM)}s` : undefined,
    '--mp-spin-direction': item.spinRPM < 0 ? 'reverse' : undefined,
  }
}
function pose(item: SkinPart, state: StateValues): CSSProperties {
  const { Rotation, Opacity, OffsetX, OffsetY } = resolvePose(item, player, ratio, frame, state)
  return {
    opacity: Opacity,
    transform: Rotation || item.motion ? `rotate(${Rotation}deg)` : undefined,
    '--mp-offset-x': OffsetX ? units(OffsetX) : undefined,
    '--mp-offset-y': OffsetY ? units(OffsetY) : undefined,
  }
}
const drawerGroups = computed(() => new Set(layout.items.filter(isDrawerHandle).map(item => item.group)))
const placed = computed(() => layout.items.map(item => {
  const state = resolveState(item, player).values
  const disabled = state.Enabled === false || (!!(item.field || item.submit) &&
    (editing || preview || formDisabled(item, features.entries())))
  const base = placement(item, state)
  const image = state.Source && art.value[state.Source]
  const buttonArt = isButtonArt(item.kind) && !item.inline && item.states?.some(r => r.values.Source)
  const shown = image && !buttonArt ? { ...item, source: state.Source, closedSource: state.Source } : item
  // 进度更新只重新计算绑定了进度的图层，静态布局和音量表继续沿用原样式。
  const style = computed(() => {
    const heldOpen = item.openWhen && matchesCondition(item.openWhen, player)
    const amount = item.group && !heldOpen ? groupProgress(item.group) : 1
    const closed = item.closed
    return {
      ...base, ...pose(item, state),
      [DRAWER_PROGRESS]: item.group ? amount : undefined,
      translate: closed ? units((closed.x - item.x) * (1 - amount)) + ' ' +
        units((closed.y - item.y) * (1 - amount)) : undefined,
    }
  })
  const bindings = disabled || editing || preview || supportsRows(item.kind) ? undefined : activeBindings(item, player)
  const config = item.input
  const control = config && !disabled && !editing && !preview &&
    (config.output.feedback !== 'progress' || player.hasDuration) ? {
      config, dispatch,
      get track() { return player.phase?.track },
      snapshot() {
        if (config.output.feedback === 'progress') {
          const seconds = player.currentTime
          return () => player.seekTo(seconds)
        }
        const { volume, muted } = player
        return () => {
          player.setVolume(volume)
          if (muted && !player.muted) player.toggleMute()
        }
      },
      get value() { return BIND_SOURCES[config.output.feedback].read(player, ratio) },
    } : undefined
  const clickable = !control && bindings?.OnClick && !['play', 'next', 'previous', 'stop', 'mode', 'mute'].includes(item.kind)
  const handle = !editing && isDrawerHandle(item)
  return {
    item: shown, control, bindings, clickable, handle, disabled, buttonArt, image, fill: state.FillColor,
    get style() { return style.value }, get text() { return caption(item, { ...textContext, local: local(item.scope) }) },
  }
}))
function isClosed(item: SkinPart) {
  return !editing && !!item.group && !expanded.value.has(item.group)
}
function switchArt(item: SkinPart) {
  if (!editing && item.target && !expanded.value.has(item.target) && item.closedSource) {
    return art.value[item.closedSource] ?? (item.source && art.value[item.source])
  }
  return item.source && art.value[item.source]
}
const visible = computed(() => placed.value.filter(({ item }) =>
  localVisible(item, local(item.scope)) && (editing || (!item.hiddenByOpacity && matchesCondition(item.visibleWhen, player))) && (item.closed || !isClosed(item))))
const layers = computed(() => groupLayers(visible.value, row => row.item))
const providers = computed(() => componentProviders(features.entries()))
const clipped = ref(new Set<string>())
watch(() => {
  if (editing || preview) return []
  const entries = features.entries()
  const checkReturn = !!entries.returnMain
  if (!checkReturn && !layout.items.some(p => p.component?.provides.length)) return []
  const active = new Set(visible.value.filter(p => !p.disabled && !clipped.value.has(p.item.key)).map(p => p.item.key))
  const ids: FeatureId[] = []
  for (const { item, bindings } of visible.value) {
    if (!active.has(item.key)) continue
    const home = checkReturn && returnsToMain(item.rows ? activeBindings(item, player) : bindings)
    if (!home && !item.parent) continue
    const path = ancestors(layout.items, item)
    if (!path.every(p => active.has(p.key))) continue
    if (home) ids.push('returnMain')
    const declared = path.find(p => p.component)?.component?.provides
    if (declared?.length) {
      for (const provider of providedBy(item, providers.value, declared)) ids.push(provider.id)
    }
  }
  return ids
}, (ids, _, cleanup) => {
  const release = [...new Set(ids)].map(id => features.supply(id))
  cleanup(() => release.forEach(fn => fn()))
}, { immediate: true })
function fitTargets() {
  if (canvas.value) fitButtonTargets(canvas.value)
}
watch([canvas, visible], ([root], _, cleanup) => {
  fitTargets()
  if (!root || editing || preview || !layout.items.some(p => p.clip)) return
  // overflow: clip 能挡住鼠标，但 Tab 仍能进入画框外的控件。由浏览器合并各级裁切和滑动。
  const parts = root.querySelectorAll<HTMLElement>('.clipped .piece:not([data-container], .drawer-leave-active)')
  const observer = new IntersectionObserver(entries => {
    for (const { target, intersectionRatio } of entries) {
      if (!(target instanceof HTMLElement) || target.classList.contains('drawer-leave-active')) continue
      target.inert = !intersectionRatio
      const key = target.dataset.part!
      if (target.inert) clipped.value.add(key)
      else clipped.value.delete(key)
    }
  }, { root, threshold: 0.001 })
  parts.forEach(el => observer.observe(el))
  cleanup(() => {
    observer.disconnect()
    clipped.value.clear()
    parts.forEach(el => { el.inert = false })
  })
}, { flush: 'post' })
</script>

<template>
  <div class="layout-player" :class="{ folding: !!fold }" :style="{ '--mp-design-width': layout.width + 'px', '--mp-aspect': layout.width / layout.height }">
    <div ref="canvas" class="layout-canvas" :data-group="fold?.group"
      :data-pulling="dragging && dragging.group === fold?.group ? '' : undefined"
      :data-desktop-surface="layout.split ? undefined : ''" :data-desktop-mask="mask" :style="canvasStyle">
      <LayoutLayer :editing="editing" :layers="layers" :gestures="gestures" :drawer-groups="drawerGroups" :pulling="dragging?.group"
        :alpha-clip="layout.alphaClip" :after-leave="fitTargets" v-slot="{ item, text, handle, fill, disabled }">
        <PlayerTransport v-if="item.kind === 'play' || item.kind === 'previous' || item.kind === 'next'"
          :player="player" :part="item.kind" />
        <MusicVisualizer v-else-if="item.effect" :effect="local(item.scope).effect" />
        <FormControl v-else-if="item.field || item.submit" :item="item" :disabled="disabled" :preview="editing || preview"
          v-model:site="sites[item.scope]" @submitted="submitted(item)" />
        <div v-else-if="item.kind === 'effects'" class="effect-selector">
          <button aria-label="上一个效果" type="button" @click="cycle(-1, local(item.scope))">‹</button>
          <span>{{ VISUALIZERS[local(item.scope).effect] }}</span>
          <button aria-label="下一个效果" type="button" @click="cycle(1, local(item.scope))">›</button>
        </div>
        <button v-else-if="item.kind === 'stop'" class="group-switch" type="button" title="停止" aria-label="停止" @click="stop">■</button>
        <button v-else-if="item.kind === 'minimize'" class="group-switch" type="button" title="最小化" aria-label="最小化"
          :disabled="preview" @click="host.minimize()">−</button>
        <button v-else-if="item.kind === 'close'" class="group-switch" type="button" title="关闭播放器" aria-label="关闭播放器"
          :disabled="preview" @click="host.closeWindow()">×</button>
        <template v-else-if="item.kind === 'list'">
          <component v-if="queuePanel" :is="queuePanel" :local="local(item.scope)" :embedded="player" :preview="preview || editing"
            :rows="item.rows" :activate-row="rowAction(item)" />
          <span v-else role="status">此播放器未提供歌单</span>
        </template>
        <FeatureSlot v-else-if="item.inline" v-slot="{ feature }" name="queue">
          <component v-if="'panel' in feature" :is="feature.panel" :local="local(item.scope)" :embedded="player" :preview="preview" :rows="item.rows" :activate-row="rowAction(item)" />
        </FeatureSlot>
        <button v-else-if="item.target" class="group-switch" type="button" :aria-label="item.text || item.key"
          :aria-expanded="expanded.has(item.target)" :title="item.text || item.key" :class="{ handle }"
          @pointerdown="handle && grabDrawer($event, item)" v-on="handle ? drawer.events : {}"
          @click="(!handle || !$event.detail) && toggle(item.target!)">
          <img v-if="switchArt(item)" class="decoration" :src="switchArt(item)" :alt="item.text || item.key" draggable="false" />
          <template v-else-if="!item.hotspot">{{ item.text || (expanded.has(item.target) ? '−' : '+') }}</template>
        </button>
        <img v-else-if="item.source && art[item.source]" class="decoration"
          :src="art[item.source]" alt="" draggable="false" />
        <div v-else-if="item.kind === 'cover'" class="mp-cover" aria-hidden="true">
          <span>♫</span>
          <CoverImage v-if="player.cover" :src="player.cover" />
        </div>
        <div v-else-if="item.kind === 'progress'" class="mp-progress">
          <div class="mp-progress-track">
            <div v-for="(segment, i) in bufferedSegments" :key="i" class="mp-progress-buffered" :style="segment" />
            <div class="mp-progress-fill" :style="{ width: progress }" />
          </div>
          <span v-if="player.hasDuration" class="mp-progress-thumb" :style="{ left: progress }" />
          <input type="range" aria-label="播放进度" :aria-valuetext="time"
            min="0" :max="player.hasDuration ? player.duration : 0" step="0.1"
            :value="player.currentTime" :disabled="!player.hasDuration" @input="seek" />
        </div>
        <FeatureSlot v-else-if="item.kind === 'volume'" name="volume">
          <VolumeControl :player="player" :in-menu="false" :part="splitVolume || item.hotspot ? 'range' : undefined" />
        </FeatureSlot>
        <VolumeControl v-else-if="item.kind === 'mute'" :player="player" :in-menu="false" part="mute" />
        <FeatureSlot v-else-if="isLayoutFeature(item.kind)" :name="item.kind" />
        <span v-else-if="text" class="caption" :title="text"
          :role="item.kind === 'error' ? 'alert' : undefined">{{ text }}</span>
        <PositionMap v-if="!item.input && item.positionMap && art[item.positionMap]" :key="art[item.positionMap]" :fill="fill ?? item.colors?.FillColor"
          :url="art[item.positionMap]!" :ratio="item.kind === 'progress' ? ratio : player.effectiveVolume"
          :disabled="item.kind === 'progress' && !player.hasDuration"
          @change="item.kind === 'progress' ? player.seekTo($event * player.duration) : player.setVolume($event)" />
      </LayoutLayer>
    </div>
  </div>
</template>

<style scoped>
@property --mp-drawer { syntax: '<number>'; inherits: true; initial-value: 0; }
.layout-player {
  container-type: inline-size;
  width: min(100%, calc(var(--mp-design-width) * var(--mp-skin-factor, 1)), calc(var(--mp-layout-limit, 60dvh) * var(--mp-aspect)));
  aspect-ratio: var(--mp-aspect);
  position: relative;
  margin-inline: auto;
  isolation: isolate;
}
.layout-canvas { position: absolute; inset: 0; overflow: hidden; color: var(--mp-text); }
.layout-player.folding { aspect-ratio: auto; }
.folding > .layout-canvas { position: relative; margin-inline: auto; }
.layout-canvas[data-desktop-surface] { box-shadow: var(--mp-shadow); }
.layout-canvas[data-desktop-mask] { box-shadow: none; }
.effect-selector { width: 100%; height: 100%; display: grid; grid-template-columns: 15% 1fr 15%; align-items: center; text-align: center; }
.effect-selector button { background: transparent; color: inherit; border: none; padding: 0; cursor: pointer; }
.group-switch { position: relative; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; cursor: pointer; }
.group-switch .decoration { inset: 0; }
.group-switch.handle { cursor: grab; touch-action: none; user-select: none; }
.group-switch.handle:active { cursor: grabbing; }
@media (prefers-reduced-motion: no-preference) {
  .folding > .layout-canvas:not([data-pulling]) { transition: width 120ms linear, height 120ms linear; }
}
.caption { position: absolute; width: 100%; line-height: var(--mp-text-leading, 1.15); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-cover, .decoration { border-radius: inherit; position: absolute; overflow: hidden; }
.mp-cover { display: grid; place-items: center; background: var(--mp-track); color: var(--mp-accent); font-size: calc(var(--mp-control-size) * .44); }
.mp-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.mp-progress { position: absolute; display: flex; align-items: center; }
.mp-progress-track { position: absolute; inset: 0; background: var(--mp-track); border-radius: 999px; overflow: hidden; }
.mp-progress-fill, .mp-progress-buffered { position: absolute; height: 100%; background: var(--mp-accent); }
.mp-progress-buffered { opacity: .28; }
.mp-progress-thumb {
  position: absolute; width: max(var(--mp-thumb-min), calc(var(--mp-control-size) * var(--mp-thumb-ratio)));
  aspect-ratio: 1; border-radius: 50%; background: var(--mp-accent); transform: translateX(-50%);
}
.mp-progress input { position: absolute; width: 100%; height: max(100%, 22px); padding: 0; border: 0; margin: 0; opacity: 0; cursor: pointer; }
.mp-progress input:disabled { cursor: default; }
.mp-progress:has(:focus-visible) { outline: 2px solid var(--mp-accent); outline-offset: 4px; }
</style>
