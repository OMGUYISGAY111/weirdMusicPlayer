<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useSkinCatalog } from '@/skins/catalog'
import { useSettingsStore } from '@/stores/settings'
import SkinThumbnail from './SkinThumbnail.vue'

const catalog = useSkinCatalog()
const settings = useSettingsStore()
const total = computed(() => catalog.skins.length)
const current = computed(() => catalog.skins.findIndex(skin => skin.id === settings.activeSkin.id))
const wrap = (index: number) => (index + total.value) % total.value
const skinCards = computed(() => {
  const count = Math.min(5, total.value)
  const left = Math.floor((count - 1) / 2)
  return Array.from({ length: count }, (_, i) => {
    const offset = i - left
    return { offset, skin: catalog.skins[wrap(current.value + offset)]! }
  })
})

const track = ref<HTMLElement>()
function select(index: number) {
  const skin = catalog.skins[wrap(index)]
  if (!skin) return
  const focused = track.value?.contains(document.activeElement)
  settings.selectSkin(skin.id)
  if (focused) void nextTick(() => track.value?.querySelector<HTMLElement>('.choose[aria-pressed=true]')?.focus({ preventScroll: true }))
}
function shift(step: number) { select(current.value + step) }

const turnDistance = 32
const delta = ref(0)
let drag: { id: number; start: number } | undefined
let swiped = false

const wheelGap = 160
let wheelDistance = 0
let lastWheelAt = 0
let lastTurnAt = -Infinity
let wheelDirection = 0
function turnByWheel(e: WheelEvent) {
  if (total.value < 2 || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
  const amount = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
  if (!amount) return
  e.preventDefault()
  if (drag) return

  // 触控板会连续发送小位移。停顿或反向后立即开始新一轮，惯性期间限制翻卡频率。
  const direction = Math.sign(amount)
  if (direction !== wheelDirection || e.timeStamp - lastWheelAt > wheelGap) {
    wheelDirection = direction
    wheelDistance = 0
    lastTurnAt = -Infinity
  }
  lastWheelAt = e.timeStamp
  if (e.timeStamp - lastTurnAt < wheelGap) return
  wheelDistance += Math.abs(amount)
  if (e.deltaMode === WheelEvent.DOM_DELTA_PIXEL && wheelDistance < turnDistance) return
  wheelDistance = 0
  lastTurnAt = e.timeStamp
  shift(direction)
}

function start(e: PointerEvent) {
  if (!e.isPrimary || e.button || total.value < 2) return
  swiped = false
  drag = { id: e.pointerId, start: e.clientX }
  // 在原按钮捕获指针，轻点仍由浏览器派发 click。
  const target = e.target as Element
  target.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  const dx = e.clientX - drag.start
  if (Math.abs(dx) > 7) swiped = true
  if (swiped) delta.value = Math.max(-95, Math.min(95, dx))
}
function finish(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  drag = undefined
  const dx = delta.value
  delta.value = 0
  if (e.type === 'pointerup' && Math.abs(dx) >= turnDistance) shift(dx < 0 ? 1 : -1)
}
function choose(e: MouseEvent, offset: number) {
  if (!e.detail || !swiped) shift(offset)
}
</script>

<template>
  <div class="skin-carousel">
    <div class="heading">
      <h3>播放器皮肤</h3>
      <label class="jump" title="按名称选择皮肤">
        <span aria-live="polite">{{ current + 1 }} / {{ total }}</span>
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
        <select aria-label="按名称选择皮肤" :value="settings.activeSkin.id"
          @change="select(($event.target as HTMLSelectElement).selectedIndex)">
          <option v-for="skin in catalog.skins" :key="skin.id" :value="skin.id">{{ skin.label }}</option>
        </select>
      </label>
    </div>
    <div class="carousel" role="group" aria-label="播放器皮肤" @wheel="turnByWheel"
      @keydown.left.prevent="shift(-1)" @keydown.right.prevent="shift(1)"
      @keydown.home.prevent="select(0)" @keydown.end.prevent="select(total - 1)">
      <button type="button" class="arrow previous" aria-label="上一款皮肤" :disabled="total < 2" @click="shift(-1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <div ref="track" class="track" :class="{ dragging: delta, pair: total === 2 }" :style="{ '--drag': delta + 'px' }"
        @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish">
        <div v-for="{ skin, offset } in skinCards" :key="skin.id" class="skin-card" :data-offset="offset">
          <SkinThumbnail :skin="skin" :css="settings.skinCss" />
          <button type="button" class="choose" :aria-pressed="offset === 0" :tabindex="offset ? -1 : 0"
            :title="skin.label" @click="choose($event, offset)">
            <span>{{ skin.label }}</span>
          </button>
        </div>
      </div>
      <button type="button" class="arrow next" aria-label="下一款皮肤" :disabled="total < 2" @click="shift(1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.skin-carousel { container-type: inline-size; min-width: 0; }
.heading, .jump { display: flex; align-items: center; }
.heading { justify-content: space-between; }
h3 { margin: 0; font-size: 13.5px; font-weight: 600; }
svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.jump {
  position: relative; gap: 4px; padding: 4px 6px; color: var(--mp-dim);
  font-size: 12px; font-variant-numeric: tabular-nums; border-radius: 6px;
}
.jump:hover { background: var(--mp-hover); color: var(--mp-text); }
.jump select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
.carousel { position: relative; isolation: isolate; }
.track { position: relative; margin-inline: 22px; container-type: inline-size; height: clamp(142px, 29cqw, 180px); overflow: hidden; touch-action: pan-y; cursor: grab; }
.skin-card {
  --x: 0cqw; --size: 1;
  position: absolute; top: 50%; left: 50%; width: 38cqw; height: calc(100% - 22px);
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 13px 12px 40px;
  border-radius: 14px; overflow: hidden; background: var(--mp-panel);
  box-shadow: var(--mp-shadow-sm); transform: translate(-50%, -50%) translateX(calc(var(--x) + var(--drag))) scale(var(--size));
}
.skin-card[data-offset="0"] {
  z-index: 3; box-shadow: 0 4px 12px var(--mp-accent-ring);
  background: linear-gradient(165deg, var(--mp-panel) 42%, var(--mp-accent-soft)), var(--mp-panel);
}
.skin-card[data-offset="-1"], .skin-card[data-offset="1"] { z-index: 2; --size: .76; }
.skin-card[data-offset="-1"] { --x: -26cqw; }
.skin-card[data-offset="1"] { --x: 26cqw; }
.skin-card[data-offset="-2"], .skin-card[data-offset="2"] { --size: .65; filter: brightness(.94); }
.skin-card[data-offset="-2"] { --x: -37cqw; }
.skin-card[data-offset="2"] { --x: 37cqw; }
.pair .skin-card[data-offset="0"] { --x: -17cqw; }
.pair .skin-card[data-offset="1"] { --x: 19cqw; }
.choose {
  position: absolute; inset: 0; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); align-items: end; padding: 0 12px 10px;
  font-size: 14px; font-weight: 500; color: var(--mp-dim); background: transparent;
  border: 1.5px solid var(--mp-border); border-radius: inherit; transform: none;
}
.choose span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }
/* 缩略图和名称都留在没有被前一张卡片覆盖的部分。 */
.track:not(.pair) [data-offset="-1"] :is(.thumbnail, .choose span) { margin-right: 28%; }
.track:not(.pair) [data-offset="1"] :is(.thumbnail, .choose span) { margin-left: 28%; }
[data-offset="-2"] :is(.thumbnail, .choose span) { margin-right: 67%; }
[data-offset="2"] :is(.thumbnail, .choose span) { margin-left: 67%; }
.choose[aria-pressed=true] { color: var(--mp-text); font-weight: 600; border: 2px solid var(--mp-accent); }
.choose:hover { color: var(--mp-text); }
.choose[aria-pressed=false]:hover { border-color: var(--mp-dim); }
.dragging .choose { cursor: grabbing; }
.arrow {
  position: absolute; top: calc(50% - 17px); width: 34px; height: 34px; display: grid; place-items: center;
  padding: 0; z-index: 4; border-radius: 50%; background: var(--mp-panel); box-shadow: var(--mp-shadow);
  color: var(--mp-accent);
}
.arrow svg { width: 20px; height: 20px; stroke-width: 2.6; }
.previous { left: 2px; }
.next { right: 2px; }
.arrow:hover { color: var(--mp-on-accent); background: var(--mp-accent); }
.jump:focus-within, .carousel button:focus-visible { outline: 2px solid var(--mp-text); outline-offset: -5px; }
@media (prefers-reduced-motion: no-preference) {
  .track:not(.dragging) .skin-card { transition: transform .24s ease, box-shadow .24s; }
}
@container (max-width: 440px) {
  .track { margin-inline: 8px; }
  .skin-card { width: 52cqw; }
  .skin-card[data-offset="-1"] { --x: -34cqw; }
  .skin-card[data-offset="1"] { --x: 34cqw; }
  .skin-card[data-offset="-2"], .skin-card[data-offset="2"] { visibility: hidden; }
  .track:not(.pair) [data-offset="-1"] :is(.thumbnail, .choose span) { margin-left: 10%; }
  .track:not(.pair) [data-offset="1"] :is(.thumbnail, .choose span) { margin-right: 10%; }
  .pair .skin-card[data-offset="0"] { --x: -13cqw; }
  .pair .skin-card[data-offset="1"] { --x: 32cqw; }
}
</style>
