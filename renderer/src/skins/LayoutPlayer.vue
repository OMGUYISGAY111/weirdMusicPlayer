<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch, type CSSProperties } from 'vue'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import VolumeControl from '@/features/VolumeControl.vue'
import { formatTimecode } from '@/lib/format'
import { useArtwork } from './artwork'
import { host } from '@/bridge/host'
import { DRAWER_PROGRESS, VISUALIZERS, PROGRESS_THUMB, hasSeparateMute, isDrawerHandle, isLayoutFeature, type SkinLayout, type SkinPart } from './layout'
import { useDrawerDrag } from './useDrawerDrag'
import PlayerTransport from './PlayerTransport.vue'
import type { SkinPlayer } from './usePlayer'
import { useProgress } from './useProgress'
import PositionMap from './PositionMap.vue'
import MusicVisualizer from './MusicVisualizer.vue'
import { useFeatures } from '@/features/context'
import { gestureDirective } from './gestures'
import { activeBindings, matchesCondition, runActions } from './interactions'

const { layout, player, editing, preview } = defineProps<{
  layout: SkinLayout; player: SkinPlayer; editing?: boolean; preview?: boolean
}>()
const effects = Object.keys(VISUALIZERS) as (keyof typeof VISUALIZERS)[]
const selectedEffect = ref<SkinPart['effect']>()
const effect = computed(() => selectedEffect.value ?? layout.items.find(p => p.effect)?.effect ?? effects[0])
function cycle(step: number) {
  selectedEffect.value = effects[(effects.indexOf(effect.value) + step + effects.length) % effects.length]
}
function stop() {
  player.pause()
  player.seekTo(0)
}
const expanded = ref(new Set<string>())
const drawer = useDrawerDrag(toggle)
const { dragging } = drawer
let drawerRevision = 0
function toggle(key: string, open?: boolean) {
  drawer.cancel()
  drawerRevision++
  const groups = expanded.value
  if (open ?? !groups.has(key)) groups.add(key)
  else groups.delete(key)
}
watch(() => layout, () => { drawer.cancel(); drawerRevision++; expanded.value.clear(); selectedEffect.value = undefined })
watch(dragging, (drag, before) => { if (drag && !before) drawerRevision++ }, { flush: 'sync' })
onBeforeUnmount(() => { drawerRevision++ })

async function waitDrawer(group: string) {
  const revision = drawerRevision
  await nextTick()
  // TransitionGroup 在第二帧切换 enter/leave 类，滑动抽屉则直接过渡 translate。
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  if (revision !== drawerRevision || !canvas.value) return false
  const transitions = [canvas.value, ...canvas.value.querySelectorAll<HTMLElement>('.piece[data-group]')]
    .filter(el => el.dataset.group === group)
    .flatMap(el => el.getAnimations())
    .filter(a => a instanceof CSSTransition && ['filter', 'translate', DRAWER_PROGRESS, 'width', 'height'].includes(a.transitionProperty))
  const results = await Promise.allSettled(transitions.map(a => a.finished))
  return revision === drawerRevision && results.every(result => result.status === 'fulfilled')
}
const features = useFeatures()
const vGestures = gestureDirective(action => runActions(action, {
  player, stop, toggle, waitDrawer, nextEffect: () => cycle(1),
  nextMode() {
    const mode = features.entries().mode
    if (mode && 'run' in mode && !mode.disabled) void mode.run(player)
  },
}))
const art = useArtwork()
const { time, ratio, bufferedSegments, seek } = useProgress(player)
const splitVolume = computed(() => hasSeparateMute(layout))
const progress = computed(() => `${ratio.value * 100}%`)
const canvas = ref<HTMLElement>()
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
function placement(item: SkinPart): CSSProperties {
  const motion = item.motion
  return {
    left: units(item.x), top: units(item.y), width: units(item.width), height: units(item.height),
    borderRadius: item.radius === undefined ? undefined : units(item.radius),
    '--mp-piece-bg': item.kind === 'play' ? undefined : item.background, color: item.color,
    fontSize: `max(${Math.min(11, item.fontSize)}px, ${units(item.fontSize)})`,
    fontWeight: item.bold ? 700 : 400, textAlign: item.align,
    zIndex: item.zIndex,
    transformOrigin: motion ? `${units(motion.originX)} ${units(motion.originY)}` : undefined,
    '--mp-transition-duration': motion?.transition ? `${motion.transition}ms` : undefined,
    '--mp-transition-easing': motion?.easing,
    '--mp-skin-icon': item.color, '--mp-control-size': units(Math.min(item.width, item.height)),
    '--mp-control-radius': item.radius === undefined ? undefined : units(item.radius),
    '--mp-play-bg': item.kind === 'play' ? item.background : undefined,
    '--mp-spin-duration': item.spinRPM ? `${60 / Math.abs(item.spinRPM)}s` : undefined,
    '--mp-spin-direction': item.spinRPM < 0 ? 'reverse' : undefined,
  }
}
// 有播放角度的唱针在暂停时归位。独立仪表不受播放开关影响。
function pose(item: SkinPart): CSSProperties {
  const motion = item.motion
  const playing = motion && player.playing
  let angle = playing ? motion.playingRotation ?? item.rotation : item.rotation
  const binding = motion?.binding
  if (binding && (playing || motion.playingRotation === undefined)) {
    const value = binding.source === 'progress' ? ratio.value : player.effectiveVolume
    angle += binding.from + (binding.to - binding.from) * value
  }
  return {
    opacity: playing ? motion.playingOpacity ?? item.opacity : item.opacity,
    transform: angle || motion ? `rotate(${angle}deg)` : undefined,
  }
}
const drawerGroups = computed(() => new Set(layout.items.filter(isDrawerHandle).map(item => item.group)))
const placed = computed(() => layout.items.map(item => {
  const base = placement(item)
  // 进度更新只重新计算绑定了进度的图层，静态布局和音量表继续沿用原样式。
  const style = computed(() => {
    const heldOpen = item.openWhen && matchesCondition(item.openWhen, player)
    const amount = item.group && !heldOpen ? groupProgress(item.group) : 1
    const closed = item.closed
    return {
      ...base, ...pose(item),
      [DRAWER_PROGRESS]: item.group ? amount : undefined,
      translate: closed ? units((closed.x - item.x) * (1 - amount)) + ' ' +
        units((closed.y - item.y) * (1 - amount)) : undefined,
    }
  })
  const bindings = editing || preview ? undefined : activeBindings(item, player)
  const clickable = bindings?.OnClick && !['play', 'next', 'previous', 'stop', 'mode', 'mute'].includes(item.kind)
  const handle = !editing && isDrawerHandle(item)
  return { item, bindings, clickable, handle, get style() { return style.value }, get text() { return caption(item) } }
}))
function isClosed(item: SkinPart) {
  return !editing && !!item.group && !expanded.value.has(item.group)
}
function switchArt(item: SkinPart) {
  const key = isClosed(item) && item.closedSource || item.source
  return key && art.value[key]
}
const visible = computed(() => placed.value.filter(({ item }) =>
  (editing || matchesCondition(item.visibleWhen, player)) && (item.closed || !isClosed(item))))
watch(visible, () => { if (canvas.value) fitButtonTargets(canvas.value) }, { flush: 'post' })
function caption(item: SkinPart) {
  switch (item.kind) {
    case 'title': return player.displayTitle
    case 'artist': return player.displayArtist
    case 'currenttime': return formatTimecode(player.currentTime)
    case 'duration': return formatTimecode(player.duration)
    case 'time': return time.value
    case 'loading': return player.loading ? item.text || '加载中…' : ''
    case 'error': return player.errorMessage
    case 'label': return item.text
  }
}
</script>

<template>
  <div class="layout-player" :class="{ folding: !!fold }" :style="{ '--mp-design-width': layout.width + 'px', '--mp-aspect': layout.width / layout.height }">
    <div ref="canvas" class="layout-canvas" :data-group="fold?.group"
      :data-pulling="dragging && dragging.group === fold?.group ? '' : undefined"
      :data-desktop-surface="layout.split ? undefined : ''" :data-desktop-mask="mask" :style="canvasStyle">
      <TransitionGroup name="drawer" @after-leave="canvas && fitButtonTargets(canvas)" @before-leave="el => el.setAttribute('inert', '')">
        <div v-for="{ item, style, text, bindings, clickable, handle } in visible" :key="item.key" class="piece" :data-part="item.key"
          v-gestures="bindings" :data-interactive="bindings ? '' : undefined"
          :role="clickable ? 'button' : undefined" :tabindex="clickable ? 0 : undefined"
          :aria-label="clickable ? text || item.key : undefined"
          :data-group="item.group" :data-slide="item.closed ? style[DRAWER_PROGRESS] : undefined"
          :data-drawer-content="!item.closed && item.group && drawerGroups.has(item.group) ? '' : undefined"
          :data-pulling="dragging && dragging.group === item.group ? '' : undefined"
          :class="{ 'mp-skin-spin': item.spinRPM, 'has-transition': item.motion?.transition, hotspot: item.hotspot, rotated: item.rotation }"
          v-show="(item.kind !== 'loading' && item.kind !== 'error') || text"
          :data-desktop-surface="item.kind === 'surface' ? '' : undefined"
          :data-desktop-mask="layout.alphaClip && item.kind === 'surface' && item.source ? art[item.source] : undefined" :style="style">
          <div class="visual">
            <PlayerTransport v-if="item.kind === 'play' || item.kind === 'previous' || item.kind === 'next'"
              :player="player" :part="item.kind" />
            <MusicVisualizer v-else-if="item.effect" :effect="effect" />
            <div v-else-if="item.kind === 'effects'" class="effect-selector">
              <button aria-label="上一个效果" type="button" @click="cycle(-1)">‹</button>
              <span>{{ VISUALIZERS[effect] }}</span>
              <button aria-label="下一个效果" type="button" @click="cycle(1)">›</button>
            </div>
            <button v-else-if="item.kind === 'stop'" class="group-switch" type="button" title="停止" aria-label="停止" @click="stop">■</button>
            <button v-else-if="item.kind === 'minimize'" class="group-switch" type="button" title="最小化" aria-label="最小化"
              :disabled="preview" @click="host.minimize()">−</button>
            <button v-else-if="item.kind === 'close'" class="group-switch" type="button" title="关闭播放器" aria-label="关闭播放器"
              :disabled="preview" @click="host.closeWindow()">×</button>
            <FeatureSlot v-else-if="item.inline" v-slot="{ feature }" name="queue">
              <component v-if="'panel' in feature" :is="feature.panel" :embedded="player" :preview="preview" />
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
            <PositionMap v-if="item.positionMap && art[item.positionMap]" :key="art[item.positionMap]"
              :url="art[item.positionMap]!" :ratio="item.kind === 'progress' ? ratio : player.effectiveVolume"
              :disabled="item.kind === 'progress' && !player.hasDuration"
              @change="item.kind === 'progress' ? player.seekTo($event * player.duration) : player.setVolume($event)" />
          </div>
        </div>
      </TransitionGroup>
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
[data-desktop-surface] { box-shadow: var(--mp-shadow); }
[data-desktop-mask] { box-shadow: none; }
.effect-selector { width: 100%; height: 100%; display: grid; grid-template-columns: 15% 1fr 15%; align-items: center; text-align: center; }
.effect-selector button { background: transparent; color: inherit; border: none; padding: 0; cursor: pointer; }
.group-switch { position: relative; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.group-switch .decoration { inset: 0; }
.group-switch.handle { cursor: grab; touch-action: none; user-select: none; }
.group-switch.handle:active { cursor: grabbing; }
.drawer-leave-active { pointer-events: none; }
/* 只有展开坐标的内容不能跟随底板。保留节点，折返时沿用列表滚动位置。 */
.piece[data-drawer-content]:is([data-pulling], .drawer-leave-active, .drawer-enter-from) {
  visibility: hidden;
}
@media (prefers-reduced-motion: no-preference) {
  /* 折返或失焦后，等底板吸附到展开位置再显示内容。 */
  .piece[data-drawer-content]:not([data-pulling], .drawer-leave-active, .has-transition) {
    transition: visibility 0s 120ms;
  }
  .folding > .layout-canvas:not([data-pulling]) { transition: width 120ms linear, height 120ms linear; }
  .piece[data-slide] { transition: translate 120ms linear, --mp-drawer 120ms linear; }
  .piece.drawer-enter-active, .piece.drawer-leave-active { transition: filter 120ms ease; }
  .drawer-enter-from, .drawer-leave-to { filter: opacity(0); }
  :is(.drawer-enter-active, .drawer-leave-active) > .visual { transition: translate 120ms ease; }
  :is(.drawer-enter-from, .drawer-leave-to) > .visual { translate: 0 1.5cqw; }
}
.piece { position: absolute; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; pointer-events: none; }
@media (prefers-reduced-motion: no-preference) {
  .piece.has-transition {
    transition-property: transform, opacity;
    transition-duration: var(--mp-transition-duration);
    transition-timing-function: var(--mp-transition-easing);
  }
  .piece.has-transition[data-slide] {
    transition-property: transform, opacity, translate, --mp-drawer;
    transition-duration: var(--mp-transition-duration), var(--mp-transition-duration), 120ms, 120ms;
    transition-timing-function: var(--mp-transition-easing), var(--mp-transition-easing), linear, linear;
  }
  .piece[data-pulling] { transition: none !important; }
}
.visual {
  position: relative; width: 100%; height: 100%; display: grid;
  grid-template: inherit; place-items: center; border-radius: inherit;
  background-color: var(--mp-piece-bg, transparent);
}
.visual > :is(.decoration, .mp-cover, .mp-controls, .mp-volume, .mp-progress),
.piece :deep(button) { width: 100%; height: 100%; }
.piece :deep(button), .piece :deep(input) { pointer-events: auto; }
.piece[data-interactive] { pointer-events: auto; cursor: pointer; user-select: none; }
.piece[data-interactive] :deep(button:disabled) { pointer-events: none; }
.piece[data-interactive]:focus-visible { outline: 2px solid var(--mp-accent); outline-offset: -2px; }
.piece:has(.embedded-queue) :deep(button) { height: auto; border-radius: 0; }
.piece :deep(button) { border-radius: var(--mp-control-radius, 50%); }
.piece :deep(button[data-expanded-hit]) { position: relative; transform: none !important; }
.piece :deep(button[data-expanded-hit]::after) {
  content: ''; position: absolute; inset: var(--mp-hit-inset);
}
.hotspot > .visual {
  overflow: clip;
  opacity: 0 !important;
  transform: none !important; rotate: none !important; scale: none !important; translate: none !important;
}
.hotspot:has(:focus-visible) { outline: 2px solid var(--mp-accent); outline-offset: -2px; }
.hotspot :deep(button) { border-radius: 0; transform: none !important; }
.hotspot .mp-progress input, .hotspot :deep(.mp-volume .mp-volume-range) { height: 100%; }
.piece :deep(button svg) { width: 58%; height: 58%; }
.piece :deep(.mp-volume) { justify-content: center; }
.piece :deep(.mp-volume button) { width: var(--mp-control-size); flex: none; }
.piece :deep(.mp-volume .mp-volume-range) { flex: 1; width: 0; margin: 0; min-width: 0; opacity: 1; }
.piece :deep(.mode-hint) { display: none; }
.piece:focus-within { z-index: 1000 !important; }
.piece[data-part="title"] { color: var(--mp-skin-title, var(--mp-text)); }
.piece[data-part="artist"] { color: var(--mp-skin-artist, var(--mp-dim)); }
.piece[data-part="error"] { color: var(--mp-danger); }
.caption { position: absolute; width: 100%; line-height: 1.15; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-cover, .decoration { border-radius: inherit; position: absolute; overflow: hidden; }
.mp-cover { display: grid; place-items: center; background: var(--mp-track); color: var(--mp-accent); font-size: calc(var(--mp-control-size) * .44); }
.mp-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
/* 保留原生滑杆的键盘和读屏语义，位置图可用后才接管指针。 */
.visual:has(> .mapped) > :is(.mp-progress, .mp-volume) { opacity: 0; }
.visual:has(> .mapped) :deep(input) { pointer-events: none; }
.visual:has(> .mapped) :deep(.mp-volume button) { display: none; }
.visual:has(> .mapped):has(:focus-visible) { outline: 2px solid var(--mp-accent); }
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
