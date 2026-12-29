<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useSkinCatalog } from '@/skins/catalog'
import { useSettingsStore } from '@/stores/settings'
import SkinThumbnail from './SkinThumbnail.vue'

const props = defineProps<{ desktop?: boolean }>()
const catalog = useSkinCatalog()
const settings = useSettingsStore()
const total = computed(() => catalog.skins.length)
const current = computed(() => catalog.skins.findIndex(skin => skin.id === settings.mainSkin.id))
// 位置以卡片为单位，跨过首尾时仍连续。只有查目录时才取模。
const wrap = (index: number) => ((index % total.value) + total.value) % total.value
const track = ref<HTMLElement>()
const position = ref(current.value)
let target = position.value
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
let frame = 0
let wheelTimer = 0
let wheelStep = 0
let drag: { id: number; start: number; origin: number; step: number } | undefined
const swiped = ref(false)

const skinCards = computed(() => {
  const count = Math.min(5, total.value)
  const center = Math.round(position.value)
  return Array.from({ length: count }, (_, i) => {
    const offset = i - Math.floor((count - 1) / 2)
    const index = center + offset
    const skin = catalog.skins[wrap(index)]!
    // 只有两三款时，从背面绕回来的卡片不能横穿中间。
    let distance = index - position.value
    if (distance > total.value / 2) distance -= total.value
    const depth = Math.abs(distance)
    const side = Math.sign(distance)
    const near = Math.min(1, depth)
    const far = Math.max(0, depth - 1)
    const pair = count === 2 && !props.desktop
    // 两张卡片交换前后层级时稍微分开，避免叠放的边缘突然跳到另一侧。
    const space = 4 * Math.sin(Math.PI * near) ** 2
    const x = pair
      ? `${wrap(index) ? 1 : -1} * (var(--step) / 2 - 1 + 2 * ${near})`
      : `${side} * (var(--step) * ${near} + ${space + far * 11})`
    const size = 1 - near * .24 - far * .11
    const style = {
      transform: `translate(-50%, -50%) translateX(calc((${x}) * 1cqw)) scale(${size})`,
      zIndex: Math.round(100 - depth * 30),
      opacity: count <= 2 ? 1 : Math.min(1, count - 2 * depth),
    }
    // 只变换预览外框，不触发缩略图重新测量。
    const inset = pair ? 0 : near * .28 + far * .39
    const art = { transform: `translateX(${side * inset * 50}%) scale(${1 - inset})` }
    const label = { marginLeft: side > 0 ? inset * 100 + '%' : '', marginRight: side < 0 ? inset * 100 + '%' : '' }
    return { offset, skin, index, style, art, label }
  })
})

function stopMotion() {
  cancelAnimationFrame(frame)
  clearTimeout(wheelTimer)
  frame = wheelTimer = 0
}

// 一条可随时改向的动画，按帧间隔追赶目标，不为每个滚轮事件排队。
function animate() {
  if (reduced.matches) {
    position.value = target
    return
  }
  if (frame) return
  let lastFrame = performance.now()
  function tick(now: number) {
    const dt = Math.max(1, now - lastFrame)
    lastFrame = now
    const gap = target - position.value
    if (Math.abs(gap) < .004) {
      position.value = target
      frame = 0
      return
    }
    position.value += gap * (1 - Math.exp(-dt / 44))
    frame = requestAnimationFrame(tick)
  }
  frame = requestAnimationFrame(tick)
}

function select(index: number, jump = false) {
  clearTimeout(wheelTimer)
  wheelTimer = 0
  target = index
  if (jump) position.value = index
  else animate()
  const skin = catalog.skins[wrap(index)]
  if (!skin || skin.id === settings.selectedSkin.id) return
  const focused = track.value?.contains(document.activeElement)
  settings.selectSkin(skin.id)
  if (focused) void nextTick(() => track.value?.querySelector<HTMLElement>('.choose[aria-pressed=true]')?.focus({ preventScroll: true }))
}
function shift(step: number) { select(Math.round(target) + step) }

watch(() => catalog.skins, () => {
  cancelSlide()
  drag = undefined
  swiped.value = false
})
onBeforeUnmount(() => {
  if (wheelTimer) select(Math.round(target), true)
  stopMotion()
})

function cardStep() {
  const el = track.value!
  return Math.max(1, el.clientWidth * Number(getComputedStyle(el).getPropertyValue('--step')) / 100)
}
function turnByWheel(e: WheelEvent) {
  if (total.value < 2 || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
  const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY)
  const amount = horizontal ? e.deltaX : e.deltaY
  if (!amount) return
  e.preventDefault()
  if (drag) return
  if (!wheelTimer) wheelStep = cardStep()
  const delta = e.deltaMode === WheelEvent.DOM_DELTA_PIXEL
    ? amount / (horizontal ? wheelStep : 100) : Math.sign(amount)
  target += delta
  animate()
  clearTimeout(wheelTimer)
  wheelTimer = window.setTimeout(() => select(Math.round(target)), 110)
}

function start(e: PointerEvent) {
  if (!e.isPrimary || e.button || total.value < 2) return
  swiped.value = false
  drag = { id: e.pointerId, start: e.clientX, origin: position.value, step: cardStep() }
  const button = e.target as Element
  button.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  const dx = e.clientX - drag.start
  if (!swiped.value) {
    if (Math.abs(dx) <= 5) return
    stopMotion()
    drag.origin = position.value
    // 拖过多张时起始卡片可能被卸载，改由轨道持有指针。
    track.value!.setPointerCapture(e.pointerId)
    swiped.value = true
  }
  slide(drag.origin, dx, drag.step)
}
function slide(origin: number, dx: number, step: number) {
  target = origin - dx / step
  // Windows 异步裁切卡片。桌面外框始终占据整数卡位，设置页保留连续滑动。
  position.value = props.desktop ? Math.round(target) : target
}
// 桌面空白处由宿主捕获指针，仍按同一个轨道的卡距和落点选取皮肤。
if (props.desktop) {
  watch(() => skinCards.value.find(card => card.offset === 0)?.skin.id, id => {
    settings.desktopPreviewId = id
  }, { immediate: true })
  onBeforeUnmount(() => { settings.desktopPreviewId = undefined })
}
let desktopStep = 0
function desktopSlide(dx: number, commit: boolean) {
  if (!track.value || total.value < 2) return
  desktopStep ||= cardStep()
  slide(current.value, dx, desktopStep)
  if (commit) return select(position.value, true)
  if (!reduced.matches) track.value.style.setProperty('--card-drag', String(position.value - target))
}
function cancelSlide() {
  stopMotion()
  position.value = target = current.value
}
defineExpose({ desktopSlide })
function finish(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  drag = undefined
  if (!swiped.value) return
  swiped.value = false
  if (e.type === 'pointerup') select(Math.round(position.value))
  else cancelSlide()
}
</script>

<template>
  <div class="skin-carousel" :class="{ 'desktop-cards': desktop }">
    <div v-if="!desktop" v-memo="[catalog.skins, current]" class="heading">
      <h3>播放器皮肤</h3>
      <label class="jump" title="按名称选择皮肤">
        <span aria-live="polite">{{ current + 1 }} / {{ total }}</span>
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" /></svg>
        <select aria-label="按名称选择皮肤" :value="settings.mainSkin.id"
          @change="select(($event.target as HTMLSelectElement).selectedIndex, true)">
          <option v-for="skin in catalog.skins" :key="skin.id" :value="skin.id">{{ skin.label }}</option>
        </select>
      </label>
    </div>
    <div class="carousel" role="group" aria-label="播放器皮肤" @wheel="turnByWheel"
      @keydown.left.prevent="shift(-1)" @keydown.right.prevent="shift(1)"
      @keydown.home.prevent="select(0, true)" @keydown.end.prevent="select(total - 1, true)">
      <button v-if="!desktop" type="button" class="arrow previous" aria-label="上一款皮肤" :disabled="total < 2" @click="shift(-1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <div ref="track" class="track" :class="{ dragging: swiped, pair: total === 2 }"
        @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture.self="finish">
        <div v-for="{ skin, offset, index, style, art, label } in skinCards" :key="skin.id"
          class="skin-card" :data-offset="offset" :data-desktop-card="desktop && style.opacity ? '' : undefined"
          :style="style" :inert="desktop || !style.opacity">
          <div class="art" :style="art"><SkinThumbnail :skin="skin" :css="settings.skinCss" /></div>
          <button type="button" class="choose" :aria-pressed="skin.id === settings.mainSkin.id" :tabindex="offset ? -1 : 0"
            :title="skin.label" @click="select(index)">
            <span :style="label">{{ skin.label }}</span>
          </button>
        </div>
      </div>
      <button v-if="!desktop" type="button" class="arrow next" aria-label="下一款皮肤" :disabled="total < 2" @click="shift(1)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.skin-carousel { container-type: inline-size; min-width: 0; }
.desktop-cards {
  position: fixed; left: var(--picker-x, 50vw); top: var(--picker-y, 50vh);
  transform: translate(-50%, -50%); width: min(640px, 92vw);
  visibility: visible; pointer-events: none;
}
.desktop-cards .track { overflow: visible; }
.desktop-cards .art, .desktop-cards .choose span { translate: calc(var(--card-drag, 0) * 18px) 0; }
.desktop-cards [data-offset="0"]::after {
  content: ""; position: absolute; bottom: 5px; left: 50%; width: 14%; height: 3px;
  border-radius: 2px; background: var(--mp-accent);
  transform: translateX(calc(-50% + var(--card-drag, 0) * 500%));
}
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
.track { --step: 26; isolation: isolate; position: relative; margin-inline: 22px; container-type: inline-size; height: clamp(142px, 29cqw, 180px); overflow: hidden; touch-action: pan-y; cursor: grab; }
.skin-card {
  position: absolute; top: 50%; left: 50%; width: 38cqw; height: calc(100% - 22px);
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 13px 12px 40px;
  border-radius: 14px; overflow: hidden; background: var(--mp-panel);
  box-shadow: var(--mp-shadow-sm); will-change: transform;
}
.skin-card[data-offset="0"] {
  box-shadow: 0 4px 12px var(--mp-accent-ring);
  background: linear-gradient(165deg, var(--mp-panel) 42%, var(--mp-accent-soft)), var(--mp-panel);
}
.pair { --step: 36; }
.art { display: grid; min-width: 0; min-height: 0; pointer-events: none; }
.choose {
  position: absolute; inset: 0; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr); align-items: end; padding: 0 12px 10px;
  font-size: 14px; font-weight: 500; color: var(--mp-dim); background: transparent;
  border: 1.5px solid var(--mp-border); border-radius: inherit; transform: none;
}
.choose span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }
[data-offset="0"] .choose { color: var(--mp-text); font-weight: 600; border: 2px solid var(--mp-accent); }
.choose:hover { color: var(--mp-text); }
.skin-card:not([data-offset="0"]) .choose:hover { border-color: var(--mp-dim); }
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
@container (max-width: 440px) {
  .track { --step: 34; margin-inline: 8px; }
  .skin-card { width: 52cqw; }
  .track.pair { --step: 42; }
}
</style>
