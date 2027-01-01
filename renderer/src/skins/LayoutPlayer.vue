<script setup lang="ts">
import { computed, inject, ref, watch, type CSSProperties } from 'vue'
import { fontStack, resolvedTypography } from './typography'
import { formDisabled } from './forms'
import FormControl from './FormControl.vue'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import VolumeControl from '@/features/VolumeControl.vue'
import { caption } from './textBindings'
import { resolveState, statePosition, type StateValues } from './states'
import ButtonArtwork from './ButtonArtwork.vue'
import { artVariable } from './skinCss'
import { isButtonArt, isGif, TRACK_IMAGES, useArtwork } from './artwork'
import { host } from '@/bridge/host'
import { PART_DEFINITIONS, DRAWER_PROGRESS, VISUALIZERS, PROGRESS_THUMB, showVolumeButton, isDrawerHandle, isLayoutFeature, type SkinPart } from './layout'
import { musicFrameKey, resolvePose } from './bindings'
import LayoutLayer from './LayoutLayer.vue'
import DynamicGif from './DynamicGif.vue'
import GroupAnimation from './GroupAnimation.vue'
import PlayerTransport from './PlayerTransport.vue'
import { useProgress } from './useProgress'
import PositionMap from './PositionMap.vue'
import MusicVisualizer from './MusicVisualizer.vue'
import { useFeatures } from '@/features/context'
import { localVisible } from './localState'
import { useLayoutLifecycle } from './lifecycle'
import { useLayoutState, type LayoutPlayerProps } from './useLayoutState'
import { useLayoutGroups } from './useLayoutGroups'
import { useLayoutActions } from './useLayoutActions'
import { useSkinSounds } from './useSkinSounds'
import { useLayoutSupply } from './useLayoutSupply'
import { useLayoutTargets } from './useLayoutTargets'
import { groupLayers } from './layoutGeometry'
import { actionFeature, matchesCondition } from './interactions'

const props = defineProps<LayoutPlayerProps>()
const canvas = ref<HTMLElement>()
const features = useFeatures()
const art = useArtwork()
const frame = inject(musicFrameKey)
const { time, ratio, bufferedSegments, seek } = useProgress(props.player)
const progress = computed(() => `${ratio.value * 100}%`)
const textContext = { player: props.player, time, entries: features.entries, preview: props.editing || props.preview }

const { playCue, clickCue } = useSkinSounds(props)
const instance = useLayoutState(props)
const { local, cycle, sites } = instance
const groups = useLayoutGroups(props, canvas)
const { expanded, drawerEvents, dragging, fold, drawerGroups, grabDrawer, groupProgress, isClosed, toggle } = groups
// 等首批图片挂载后再打开，让各轨从闭合帧开始。编辑和缩略图不触发自动开合。
watch(() => props.layout, (layout, _, cleanup) => {
  if (props.editing || props.preview) return
  const targets = layout.items.filter(p => p.autoOpen && p.target)
  if (!targets.length) return
  function open() { for (const item of targets) toggle(item.target!, true) }
  if (Object.keys(art.value).length || !layout.items.some(p => p.frameMs))
    open()
  else cleanup(watch(art, open, { once: true, flush: 'post' }))
}, { immediate: true, flush: 'post' })
useLayoutLifecycle(props, groups, () => cycle(1))
const { gestures, layerActions, stop, rowAction, submitted } = useLayoutActions(props, instance, groups, ratio)

// 列表是可重复的数据视图，不抢占队列按钮和「更多」的功能位置。
const queuePanel = computed(() => {
  const queue = features.entries().queue
  return queue && 'panel' in queue ? queue.panel : undefined
})
// 容器宽度是唯一缩放基准。命中区、圆角和文字都使用同一套设计坐标。
const units = (value: number) => `${value / props.layout.width * 100}cqw`
const mask = computed(() => props.layout.alphaClip && !isGif(art.value.background) ? art.value.background : undefined)
const clipImages = computed(() => !!(mask.value && props.desktop && !props.editing && !props.preview))
// 保持外层容器宽度作为 cqw 标尺，只有可见画布参与伸缩。
const canvasSize = computed(() => {
  const size = fold.value
  if (!size) return
  const remaining = 1 - groupProgress(size.group)
  return { width: units(props.layout.width - size.dx * remaining), height: units(props.layout.height - size.dy * remaining) }
})
const canvasStyle = computed(() => ({
  ...canvasSize.value,
  '--mp-thumb-min': PROGRESS_THUMB.min + 'px',
  '--mp-thumb-ratio': PROGRESS_THUMB.ratio,
  backgroundSize: mask.value ? '100% 100%' : undefined,
  backgroundImage: mask.value ? 'var(--mp-art-background)' : undefined,
  boxShadow: mask.value ? 'none' : undefined,
  backgroundColor: props.layout.split || mask.value ? 'transparent' : props.layout.background ?? 'var(--mp-bg)',
  borderRadius: units(props.layout.split || mask.value ? 0 : props.layout.radius ?? 14),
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
  const { Rotation, Opacity, OffsetX, OffsetY } = resolvePose(item, props.player, ratio, frame, state)
  return {
    opacity: Opacity,
    transform: Rotation || item.motion ? `rotate(${Rotation}deg)` : undefined,
    '--mp-offset-x': OffsetX ? units(OffsetX) : undefined,
    '--mp-offset-y': OffsetY ? units(OffsetY) : undefined,
  }
}

function heldOpen(item: SkinPart) {
  return !!item.openWhen && matchesCondition(item.openWhen, props.player)
}
const placed = computed(() => props.layout.items.map(item => {
  const state = resolveState(item, props.player).values
  const disabled = state.Enabled === false || (!!(item.field || item.submit) &&
    (props.editing || props.preview || formDisabled(item, features.entries())))
  const base = placement(item, state)
  const localAssets: string[] = []
  if (item.localImages) {
    for (const { key } of TRACK_IMAGES) {
      const image = item.localImages[key]
      if (!image || !art.value[image]) continue
      localAssets.push(key)
      base[artVariable(key) as `--${string}`] = `var(${artVariable(image)})`
    }
  }
  const image = state.Source && art.value[state.Source]
  const buttonArt = isButtonArt(item.kind) && !item.inline && item.states?.some(r => r.values.Source)
  // 条件图片覆盖整层，不能把普通状态图当作展开和收起序列去裁切。
  const shown = image && !buttonArt ? { ...item, source: state.Source, closedSource: state.Source, frameMs: undefined } : item
  // 进度更新只重新计算绑定了进度的图层，静态布局和音量表继续沿用原样式。
  const style = computed(() => {
    const amount = item.group && !heldOpen(item) ? groupProgress(item.group) : 1
    const closed = item.closed
    return {
      ...base, ...pose(item, state),
      [DRAWER_PROGRESS]: item.group ? amount : undefined,
      translate: closed ? units((closed.x - item.x) * (1 - amount)) + ' ' +
        units((closed.y - item.y) * (1 - amount)) : undefined,
    }
  })
  const { bindings, control, clickable } = layerActions(item, disabled)
  const handle = !props.editing && isDrawerHandle(item)
  return {
    item: shown, localAssets: localAssets.join(' ') || undefined, control, bindings, clickable, handle, disabled, buttonArt, image, fill: state.FillColor,
    get style() { return style.value }, get text() { return caption(item, { ...textContext, local: local(item.scope) }) },
  }
}))
function switchArt(item: SkinPart) {
  if (!props.editing && item.target && !expanded.value.has(item.target) && item.closedSource) {
    return art.value[item.closedSource] ?? (item.source && art.value[item.source])
  }
  return item.source && art.value[item.source]
}
const visible = computed(() => placed.value.filter(({ item }) =>
  localVisible(item, local(item.scope)) && (props.editing || (!item.hiddenByOpacity && matchesCondition(item.visibleWhen, props.player))) && (item.closed || !isClosed(item))))
const layers = computed(() => groupLayers(visible.value, row => row.item))
const { clipped, fitTargets } = useLayoutTargets(props, canvas, visible)
useLayoutSupply(props, features, visible, clipped)
</script>

<template>
  <div class="layout-player" :class="{ folding: !!fold }" :style="{ '--mp-design-width': layout.width + 'px', '--mp-aspect': layout.width / layout.height }">
    <div ref="canvas" class="layout-canvas" @click.capture="clickCue" :data-group="fold?.group"
      :data-pulling="dragging && dragging.group === fold?.group ? '' : undefined"
      :data-desktop-surface="layout.split ? undefined : ''" :data-desktop-mask="mask" :style="canvasStyle">
      <LayoutLayer :editing="editing" :layers="layers" :gestures="gestures" :drawer-groups="drawerGroups" :pulling="dragging?.group"
        :alpha-clip="layout.alphaClip" :after-leave="fitTargets" v-slot="{ item, text, handle, fill, disabled, bindings }">
        <PlayerTransport v-if="item.kind === 'play' || item.kind === 'previous' || item.kind === 'next'"
          :player="player" :part="item.kind" />
        <MusicVisualizer v-else-if="item.effect" :effect="local(item.scope).effect" />
        <FormControl v-else-if="item.field || item.submit" :item="item" :disabled="disabled" :preview="editing || preview"
          v-model:site="sites[item.scope]" @submitted="submitted(item, visible)" />
        <div v-else-if="item.kind === 'effects'" class="effect-selector">
          <button aria-label="上一个效果" type="button" @click="cycle(-1, local(item.scope))">‹</button>
          <span>{{ VISUALIZERS[local(item.scope).effect] }}</span>
          <button aria-label="下一个效果" type="button" @click="cycle(1, local(item.scope))">›</button>
        </div>
        <button v-else-if="item.kind === 'stop'" class="group-switch" type="button" title="停止" aria-label="停止" @click="stop">
          <ButtonArtwork name="stop"><span class="mp-button-text">■</span></ButtonArtwork>
        </button>
        <button v-else-if="item.kind === 'minimize'" class="group-switch" type="button" title="最小化" aria-label="最小化"
          :disabled="preview" @click="host.minimize()">
          <ButtonArtwork name="minimize"><span class="mp-button-text">−</span></ButtonArtwork>
        </button>
        <button v-else-if="item.kind === 'close'" class="group-switch" type="button" title="关闭播放器" aria-label="关闭播放器"
          :disabled="preview" @click="host.closeWindow()">
          <ButtonArtwork name="close"><span class="mp-button-text">×</span></ButtonArtwork>
        </button>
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
          @pointerdown="handle && grabDrawer($event, item)" v-on="handle ? drawerEvents : {}"
          @click="(!handle || !$event.detail) && toggle(item.target!)">
          <img v-if="switchArt(item)" class="decoration" :src="switchArt(item)" :alt="item.text || item.key" draggable="false" />
          <template v-else-if="!item.hotspot">{{ item.text || (expanded.has(item.target) ? '−' : '+') }}</template>
        </button>
        <GroupAnimation v-else-if="item.frameMs && item.source && art[item.source]"
          :item="item" :src="art[item.source]!" :closed-src="item.closedSource && art[item.closedSource]"
          :open="!isClosed(item) || heldOpen(item)" :paused="preview && !player.playing" :clip="clipImages && item.dynamicClip"
          @cue="open => playCue(open ? item.sounds?.OpenSound : item.sounds?.CloseSound)" class="decoration" />
        <DynamicGif v-else-if="clipImages && item.dynamicClip && item.source && isGif(art[item.source])"
          :key="art[item.source]" :src="art[item.source]!" :playing="player.playing" class="decoration" />
        <img v-else-if="item.source && art[item.source]" class="decoration"
          :data-desktop-mask="clipImages && item.dynamicClip ? art[item.source] : undefined"
          :data-desktop-frame="clipImages && item.dynamicClip ? 0 : undefined"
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
          <VolumeControl :player="player" :in-menu="false" :part="showVolumeButton(layout, item) ? undefined : 'range'" />
        </FeatureSlot>
        <VolumeControl v-else-if="item.kind === 'mute'" :player="player" :in-menu="false" part="mute" />
        <FeatureSlot v-else-if="isLayoutFeature(item.kind)" :name="item.kind"
          :custom-click="!!bindings?.OnClick && !bindings.OnClick.some(step => actionFeature(step) === item.kind)" />
        <span v-else-if="text" class="caption" :title="text"
          :role="item.kind === 'error' ? 'alert' : undefined">{{ text }}</span>
        <PositionMap v-if="!item.input && item.positionMap && art[item.positionMap] && !isGif(art[item.positionMap])" :key="art[item.positionMap]" :fill="fill ?? item.colors?.FillColor"
          :frame-count="item.frameCount" :track="item.localImages?.[item.kind === 'progress' ? 'progress-track' : 'volume-track']"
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
