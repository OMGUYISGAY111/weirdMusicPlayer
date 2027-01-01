<script setup lang="ts">
import ContinuousInput, { type InputControl } from './ContinuousInput.vue'
import HitMapClip from './HitMapClip.vue'
import { inject, useId, type CSSProperties } from 'vue'
import { canHaveChildren, editLayerKeys } from './layoutGeometry'
import { DRAWER_PROGRESS, type SkinPart } from './layout'
import type { Bindings } from './interactions'
import type { gestureDirective } from './gestures'
import { isButtonArt, isGif, StateButtonArt, useArtwork } from './artwork'

export interface Layer {
  control?: InputControl
  item: SkinPart
  style: CSSProperties
  text: string | undefined
  bindings: Bindings | undefined
  clickable: boolean | undefined
  handle: boolean
  disabled: boolean
  localAssets?: string
  buttonArt?: boolean
  image?: string
  fill?: string
}
const props = defineProps<{
  parent?: string
  editing?: boolean
  layers: Map<string | undefined, Layer[]>
  gestures: ReturnType<typeof gestureDirective>
  drawerGroups: Set<string | undefined>
  pulling?: string
  alphaClip: boolean
  afterLeave: () => void
}>()
defineSlots<{ default(props: Pick<Layer, 'item' | 'text' | 'handle' | 'fill' | 'disabled' | 'bindings'>): unknown }>()
const vGestures = props.gestures
const art = useArtwork()
const shownKeys = props.editing ? inject(editLayerKeys, null) : null

// 同屏的编辑器、预览和播放器各用独立 ID，分组进出期间不按可见顺序重新编号。
const prefix = useId()
const clips = new Map<string, string>()
function clipId(key: string) {
  if (!clips.has(key)) clips.set(key, `${prefix}-hit-${clips.size}`)
  return clips.get(key)!
}
</script>

<template>
  <TransitionGroup name="drawer" :css="!editing" @after-leave="afterLeave()" @before-leave="el => el.setAttribute('inert', '')">
    <template v-for="{ item, style, text, bindings, clickable, handle, disabled, localAssets, buttonArt, image, fill, control } in layers.get(parent)" :key="item.key">
      <div class="piece"
        :data-container="canHaveChildren(item) ? '' : undefined" :data-part="item.key" :data-kind="item.kind" :data-local-assets="localAssets"
        :aria-disabled="disabled || undefined" :data-states="item.states ? '' : undefined"
        v-gestures="control ? undefined : bindings" :data-interactive="!control && bindings ? '' : undefined"
        :role="clickable ? 'button' : undefined" :tabindex="clickable ? 0 : undefined"
        :aria-label="clickable ? text || item.key : undefined"
        :data-group="item.group" :data-slide="item.closed ? style[DRAWER_PROGRESS] : undefined"
        :data-drawer-content="!item.closed && item.group && drawerGroups.has(item.group) ? '' : undefined"
        :data-pulling="pulling && pulling === item.group ? '' : undefined"
        :class="{ 'off-level': shownKeys && !shownKeys.has(item.key), 'mp-skin-spin': item.spinRPM, 'has-transition': item.motion?.transition, hotspot: item.hotspot, rotated: item.rotation, clipped: item.clip }"
        v-show="(item.kind !== 'loading' && item.kind !== 'error') || text"
        :data-desktop-surface="item.kind === 'surface' ? '' : undefined"
        :data-desktop-mask="alphaClip && item.kind === 'surface' && item.source && !isGif(art[item.source]) ? art[item.source] : undefined"
        :data-hit-map="item.hitMap"
        :style="item.hitMap ? { ...style, clipPath: 'url(#' + clipId(item.key) + ')' } : style">
        <HitMapClip v-if="item.hitMap" :clip-id="clipId(item.key)" :url="art[item.hitMap]" :color="item.hitColor!" />
        <div class="visual" :inert="editing || disabled" :class="{ shifted: item.motion?.bindings.OffsetX || item.motion?.bindings.OffsetY }">
          <StateButtonArt v-if="buttonArt || (item.localImages && isButtonArt(item.kind))" :url="image" :images="item.localImages">
            <slot :item="item" :text="text" :handle="handle" :fill="fill" :disabled="disabled" :bindings="bindings" />
          </StateButtonArt>
          <slot v-else :item="item" :text="text" :handle="handle" :fill="fill" :disabled="disabled" :bindings="bindings" />
        </div>
        <!-- 子项相对外层定位，独立于装饰层的 CSS 变换和编辑态 inert。 -->
        <LayoutLayer v-if="canHaveChildren(item)" v-bind="$props" :parent="item.key" v-slot="child">
          <slot v-bind="child" />
        </LayoutLayer>
      </div>
      <!-- 独立命中框跟随布局和抽屉，避免音量旋转反过来改变输入坐标。 -->
      <ContinuousInput v-if="control" :item="item" :control="control" :bindings="bindings"
        :data-slide="item.closed ? style[DRAWER_PROGRESS] : undefined" :data-pulling="pulling && pulling === item.group ? '' : undefined"
        :data-drawer-content="!item.closed && item.group && drawerGroups.has(item.group) ? '' : undefined"
        :style="{ left: style.left, top: style.top, width: style.width, height: style.height, zIndex: style.zIndex, translate: style.translate }" />
    </template>
  </TransitionGroup>
</template>

<style scoped>
.piece.clipped { overflow: clip; }
[data-desktop-surface] { box-shadow: var(--mp-shadow); }
[data-desktop-mask] { box-shadow: none; }
.drawer-leave-active { pointer-events: none; }
/* 只有展开坐标的内容不能跟随底板。保留节点，折返时沿用列表滚动位置。 */
:is(.piece, .input-pad)[data-drawer-content]:is([data-pulling], .drawer-leave-active, .drawer-enter-from) {
  visibility: hidden;
}
@media (prefers-reduced-motion: no-preference) {
  /* 折返或失焦后，等底板吸附到展开位置再显示内容。 */
  :is(.piece, .input-pad)[data-drawer-content]:not([data-pulling], .drawer-leave-active, .has-transition) {
    transition: visibility 0s 120ms;
  }
  :is(.piece, .input-pad)[data-slide] { transition: translate 120ms linear, --mp-drawer 120ms linear; }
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
  .piece.has-transition[data-states] {
    transition-property: transform, opacity, left, top, color;
  }
  .piece.has-transition[data-states][data-slide] {
    transition-property: transform, opacity, translate, --mp-drawer, left, top, color;
    transition-duration: var(--mp-transition-duration), var(--mp-transition-duration), 120ms, 120ms,
      var(--mp-transition-duration), var(--mp-transition-duration), var(--mp-transition-duration);
    transition-timing-function: var(--mp-transition-easing), var(--mp-transition-easing), linear, linear,
      var(--mp-transition-easing), var(--mp-transition-easing), var(--mp-transition-easing);
  }
  .piece.has-transition[data-states] > .visual {
    transition: background-color var(--mp-transition-duration) var(--mp-transition-easing);
  }
  :is(.piece, .input-pad)[data-pulling] { transition: none !important; }
}
.visual {
  position: relative; width: 100%; height: 100%; display: grid;
  grid-template: inherit; place-items: center; border-radius: inherit;
  background-color: var(--mp-piece-bg, transparent);
}
/* 相对定位只移动外观，保留外层命中框、抽屉 translate 和内部皮肤 CSS。 */
.visual.shifted { left: var(--mp-offset-x, 0px); top: var(--mp-offset-y, 0px); }
.visual.shifted, .visual.shifted :deep(*) { pointer-events: none; }
.visual :deep(.decoration),
.visual > :deep(:is(.mp-cover, .mp-controls, .mp-volume, .mp-progress)),
.piece :deep(button) { width: 100%; height: 100%; }
.piece :deep(button), .piece :deep(input) { pointer-events: auto; }
.piece[data-interactive] { pointer-events: auto; cursor: pointer; user-select: none; }
.piece[data-interactive] :deep(button:disabled) { pointer-events: none; }
.piece[data-interactive]:focus-visible { outline: 2px solid var(--mp-accent); outline-offset: -2px; }
.piece:has(> .visual .embedded-queue) :deep(button:not(.collection button)) { height: auto; border-radius: 0; }
.piece :deep(button:not(.form-control button, .hotspot button, [data-hit-map] button)) { border-radius: var(--mp-control-radius, 50%); }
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
.hotspot :deep(button), .piece[data-hit-map] :deep(button) { border-radius: 0; transform: none !important; }
.piece[data-hit-map] :deep(button > :is(.mp-art-normal, .mp-art-hover, .mp-art-pressed)) {
  object-fit: fill;
  scale: none !important;
}
.hotspot :deep(.mp-progress input), .hotspot :deep(.mp-volume .mp-volume-range) { height: 100%; }
.piece :deep(button svg) { width: 58%; height: 58%; }
.piece :deep(.mp-volume) { justify-content: center; }
.piece :deep(.mp-volume button) { width: var(--mp-control-size); flex: none; }
.piece :deep(.mp-volume .mp-volume-range) { flex: 1; width: 0; margin: 0; min-width: 0; opacity: 1; }
.piece :deep(.mode-hint) { display: none; }
.piece:not([data-container]):focus-within { z-index: 1000 !important; }
.piece[data-kind="title"] { color: var(--mp-skin-title, var(--mp-text)); }
.piece[data-kind="artist"] { color: var(--mp-skin-artist, var(--mp-dim)); }
.piece[data-kind="error"] { color: var(--mp-danger); }
/* 保留原生滑杆的键盘和读屏语义，位置图可用后才接管指针。 */
.visual:has(> .mapped) > :deep(:is(.mp-progress, .mp-volume)) { opacity: 0; }
.visual:has(> .mapped) :deep(input) { pointer-events: none; }
.visual:has(> .mapped) :deep(.mp-volume button) { display: none; }
.visual:has(> .mapped):has(:focus-visible) { outline: 2px solid var(--mp-accent); }
</style>
