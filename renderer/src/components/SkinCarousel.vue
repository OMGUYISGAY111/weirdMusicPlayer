<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { host } from '@/bridge/host'
import { useSkinCatalog } from '@/skins/catalog'
import { useSettingsStore } from '@/stores/settings'
import SkinThumbnail from './SkinThumbnail.vue'

const props = defineProps<{ desktop?: boolean; previewing?: boolean }>()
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
let drag: { id: number; start: number; last: number; origin: number; step: number } | undefined
let wrapFrame = 0
const swiped = ref(false)

const skinCards = computed(() => {
  // 桌面仅有两款时，两侧都要能从边缘露出另一款。
  const count = props.desktop && total.value === 2 ? 3 : Math.min(5, total.value)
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

// 固定预览节点的顺序，跨目录首尾也只更新它所在的卡位。两款时左右有同一皮肤。
const direction = ref(0)
const snapShift = ref(0)
const lensCards = computed(() => {
  const visible = skinCards.value.filter(card => card.style.opacity)
  return visible.sort((a, b) => wrap(a.index) - wrap(b.index)).map(({ skin, offset, index }) => ({
    skin, offset, key: total.value === 2 ? index : skin.id,
    wrapped: Math.abs(offset + snapShift.value) > Math.floor(visible.length / 2),
  }))
})
function atRim(offset: number) {
  return Math.abs(offset) === 2 || (lensCards.value.length === 5 && offset !== 0 && offset === direction.value)
}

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
  cancelAnimationFrame(wrapFrame)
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
  drag = { id: e.pointerId, start: e.clientX, last: e.clientX, origin: position.value, step: cardStep() }
  const button = e.target as Element
  button.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (drag?.id !== e.pointerId) return
  const canWrap = e.pointerType === 'mouse' && (e.buttons & 1) && host.canWrapEditorPointer
  if (canWrap) {
    const delta = e.clientX - drag.last
    drag.last = e.clientX
    // 换边只改变光标坐标，保留已经拖过的距离。
    if (swiped.value && Math.abs(delta) > screen.width / 2) {
      drag.start += delta
      return
    }
  }
  const dx = e.clientX - drag.start
  if (!swiped.value) {
    if (Math.abs(dx) <= 5) return
    stopMotion()
    drag.origin = position.value
    // 拖过多张时起始卡片可能被卸载，改由轨道持有指针。
    track.value!.setPointerCapture(e.pointerId)
    swiped.value = true
  }
  if (canWrap && !wrapFrame && (e.clientX <= 1 || e.clientX >= innerWidth - 2)) {
    const active = drag
    wrapFrame = requestAnimationFrame(() => {
      wrapFrame = 0
      if (drag === active) void host.wrapEditorPointer()
    })
  }
  slide(drag.origin, dx, drag.step)
}
function slide(origin: number, dx: number, step: number) {
  target = origin - dx / step
  // Windows 异步裁切卡片。桌面外框始终占据整数卡位，设置页保留连续滑动。
  position.value = props.desktop ? Math.round(target) : target
}
// 桌面空白处由宿主捕获指针，仍按同一个轨道的卡距和落点选取皮肤。
const PREVIEW_DWELL_MS = 120
const previewState = ref<'idle' | 'waiting' | 'loading'>('idle')
let desktopStep = 0
let restingDelta = 0

// 预热与横拖使用同一批缩略图，跨卡时按 key 复用仍在画面中的皮肤。
const mountedCards = shallowRef<typeof lensCards.value>([])

if (props.desktop) {
  watch([() => props.previewing, current], ([previewing]) => {
    if (previewing) return
    settings.desktopPreviewId = undefined
    cancelSlide()
    desktopStep = restingDelta = snapShift.value = direction.value = 0
    track.value?.classList.remove('snapping')
    track.value?.style.removeProperty('--card-drag')
    track.value?.style.removeProperty('--direction')
  })

  watch([() => props.previewing, () => Math.round(position.value), () => catalog.skins], ([previewing], _, cleanup) => {
    const cards = lensCards.value
    let timer = 0
    let frame = 0
    if (previewing) {
      // 卡片即时跟随位置。只有后方的实际播放器需要等待，避免快速划过时反复换肤和裁切。
      mountedCards.value = cards
      previewState.value = 'waiting'
      timer = window.setTimeout(() => {
        previewState.value = 'loading'
        settings.desktopPreviewId = cards.find(card => card.offset === 0)?.skin.id
        frame = requestAnimationFrame(() => { previewState.value = 'idle' })
      }, PREVIEW_DWELL_MS)
    } else {
      previewState.value = 'idle'
      // 先让滑杆显示，再按中央、近侧、远侧分帧预热，松手后保留已挂载的预览。
      function warm(depth: number) {
        mountedCards.value = cards.filter(card => Math.abs(card.offset) <= depth ||
          mountedCards.value.some(old => old.key === card.key))
        if (mountedCards.value.length < cards.length) frame = requestAnimationFrame(() => warm(depth + 1))
      }
      frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => warm(0)) })
    }
    cleanup(() => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    })
  }, { immediate: true })
  onBeforeUnmount(() => { settings.desktopPreviewId = undefined })
}
function desktopSlide(dx: number, commit: boolean) {
  if (!track.value || total.value < 2) return
  if (!desktopStep) {
    desktopStep = cardStep()
    // 每次打开只测一次真实边界，后续移动无需查询布局。
    const box = (offset: number) => track.value!.querySelector(`[data-offset="${offset}"]`)!.getBoundingClientRect()
    const center = box(0)
    const edge = (offset: number) => box(offset).right - center.left - center.width / 2 - 1
    track.value.style.setProperty('--near-edge', edge(1) + 'px')
    if (lensCards.value.length === 5) track.value.style.setProperty('--far-edge', edge(2) + 'px')
  }
  const previous = position.value
  slide(current.value, dx, desktopStep)
  if (commit) return select(position.value, true)
  if (reduced.matches) return
  // 过半卡后，余下行程用于吸入中央，不能把刚离开的预览从反方向拉回来。
  const changed = previous !== position.value
  const delta = position.value - target
  if (changed) {
    snapShift.value = position.value - previous
    restingDelta = Math.sign(snapShift.value) * .5
  }
  // 未到整数卡位就反向时，从刚才停下的位置开始把相邻卡拉回。
  if (delta * restingDelta <= 0) restingDelta = 0
  else if (Math.abs(delta) < Math.abs(restingDelta)) restingDelta = delta
  const travel = (delta - restingDelta) / Math.max(.05, .5 - Math.abs(restingDelta))
  track.value.classList.toggle('snapping', changed || travel === 0)
  track.value.style.setProperty('--card-drag', String(travel / 2))
  direction.value = Math.sign(delta)
  track.value.style.setProperty('--direction', String(direction.value))
}
function cancelSlide() {
  stopMotion()
  position.value = target = current.value
}
defineExpose({ desktopSlide, previewState })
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
  <div class="skin-carousel" :class="{ 'desktop-cards': desktop, warming: desktop && !previewing }" :inert="desktop">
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
      <div ref="track" class="track" :class="{ dragging: swiped, pair: !desktop && total === 2 }"
        @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture.self="finish">
        <div v-for="{ skin, offset, index, style, art, label } in skinCards" :key="desktop ? offset : skin.id"
          class="skin-card" :data-offset="offset" :data-desktop-card="previewing && style.opacity ? '' : undefined"
          :style="style" :inert="desktop || !style.opacity">
          <div v-if="!desktop" class="art" :style="art">
            <SkinThumbnail :key="skin.id" :skin="skin" :css="settings.skinCss" />
          </div>
          <button type="button" class="choose" :aria-pressed="skin.id === settings.mainSkin.id" :tabindex="offset ? -1 : 0"
            :title="skin.label" @click="select(index)">
            <span v-if="desktop && offset === 0" class="name-strip" aria-hidden="true">
              <span v-for="card in lensCards" :key="card.key" :class="{ wrapped: card.wrapped }"
                :data-name-slot="card.offset" :style="{ '--slot': card.offset }">{{ card.skin.label }}</span>
            </span>
            <span v-else :style="label">{{ skin.label }}</span>
          </button>
        </div>
        <div v-if="desktop" class="lens" aria-hidden="true">
          <div v-for="layer in ['outside', 'inside']" :key="layer" :class="layer">
            <div v-for="{ skin, offset, key, wrapped } in mountedCards" :key="key"
              class="slice" :class="{ rim: atRim(offset), distant: Math.abs(offset) === 2, wrapped }">
              <SkinThumbnail :skin="skin" :css="settings.skinCss" :data-slot="offset" />
            </div>
          </div>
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
/* 保留预览尺寸供 ResizeObserver 测量，隐藏时不扩大滑杆的滚动范围。 */
.desktop-cards.warming { visibility: hidden; top: 0; left: 0; transform: translate(-100%, -100%); }
.desktop-cards .track { overflow: visible; }
.desktop-cards .choose > span:not(.name-strip) { translate: calc(var(--card-drag, 0) * 18px) 0; }
/* 文字沿用预览的半卡行程。三次曲线让当前名称在前段保持居中，接近切换点时让出位置。 */
.name-strip {
  display: grid; grid-template-columns: minmax(0, 1fr); justify-self: center;
  width: min(100%, 7.5em); line-height: 1.5;
  mask-image: linear-gradient(to right, transparent, black 15% 85%, transparent);
  --shift: calc(var(--travel) * var(--travel) * var(--travel) * .5);
}
.name-strip > span {
  grid-area: 1 / 1; padding-inline: 9%;
  --x: calc(var(--slot) + var(--shift));
  --depth: max(var(--x), -1 * var(--x));
  transform: translateX(calc(var(--x) * 86%)) scale(calc(1 - .34 * var(--depth)));
  opacity: clamp(0, 1.36 - 1.36 * var(--depth), 1);
}
/* 预览、名称与指示线共用到切换点的行程。amount 只取长度，不区分左右。 */
.lens, .name-strip, .desktop-cards [data-offset="0"]::after {
  --travel: calc(2 * var(--card-drag, 0));
  --amount: calc(var(--travel) * var(--direction, 0));
}
.desktop-cards [data-offset="0"]::after {
  content: ""; position: absolute; bottom: 5px; left: 50%; width: 14%; height: 3px;
  border-radius: 2px; background: var(--mp-accent);
  translate: calc(-50% + var(--card-drag, 0) * 500%) 0;
  /* 两段距离按 1:2 加权后取平方，收缩在行程 2/3 处过半，到阈值保留一成。 */
  --passed: calc(var(--amount) * var(--amount));
  --remaining: calc(4 * (1 - var(--amount)) * (1 - var(--amount)));
  transform: scaleX(calc(1 - .9 * var(--passed) / (var(--passed) + var(--remaining))));
}
/* 每张预览最多跨一道边界。近景层裁在两侧卡片内，另一层在中央与远景间复用。 */
.lens {
  inset: 0; margin: auto; pointer-events: none;
  --near-scale: .54;
  --far-scale: .21;
}
.lens > div, .slice {
  grid-area: 1 / 1; min-width: 0; min-height: 0;
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr);
}
.lens .inside, .lens .outside, .inside .slice {
  margin-inline: calc(-1 * var(--pad)); padding-inline: var(--pad);
}
.lens .inside, .inside .slice { --pad: 10px; }
.inside .slice { overflow: hidden; z-index: 101; }
.lens .outside {
  --pad: calc(var(--near-edge) - 50%);
  z-index: 80; overflow: hidden; filter: blur(.7px);
}
.inside .rim {
  --pad: calc(var(--far-edge) - 50%);
  z-index: 50; filter: blur(1.5px);
}
.desktop-cards [data-offset]:not([data-offset="0"]) .choose span { filter: blur(.55px); }
.desktop-cards [data-offset$="2"] .choose span { filter: blur(1.55px); }
/* 先移动到两卡的切点，再按各自倍率绘制同一段素材。 */
.lens [data-slot] {
  --side: 1;
  --radius: calc(50% + 10px);
  --edge: calc(var(--side) * var(--radius));
  --rest: calc((var(--near-edge) + 50% + 10px) / 2);
  --gap: calc((var(--rest) - var(--radius)) / var(--near-scale));
  --enter: max(0, -1 * var(--side) * var(--travel));
  --leave: max(0, var(--side) * var(--travel));
  --distance: calc(var(--side) * (var(--gap) * (1 - var(--enter)) + var(--preview-width) * .2 * var(--enter)));
  --zoom: .82;
  transform: translateX(var(--edge)) scale(var(--zoom)) translateX(var(--distance));
  opacity: clamp(0, 1.6 - 2 * var(--leave), 1);
}
.lens [data-slot^="-"] { --side: -1; }
.lens [data-slot="0"] {
  --side: var(--direction, 0);
  --zoom: calc(1 - .18 * var(--amount));
  --distance: calc(-1 * var(--edge) * (1 - var(--amount)) - var(--preview-width) * .2 * var(--travel));
  opacity: 1;
}
.lens .rim [data-slot] {
  --radius: var(--near-edge);
  --zoom: var(--far-scale);
}
.lens .rim:not(.distant) [data-slot] {
  --distance: calc(var(--side) * (var(--gap) * (1 - var(--leave)) - var(--preview-width) * .2 * var(--leave)));
  opacity: 1;
}
.lens .distant [data-slot] {
  --gap: calc((var(--far-edge) - var(--near-edge)) / 2 / var(--far-scale));
}
.lens .outside [data-slot] { --zoom: var(--near-scale); }
@media (prefers-reduced-motion: no-preference) {
  .snapping [data-offset="0"]::after { transition: transform 155ms cubic-bezier(.2,.8,.2,1); }
  .snapping .lens [data-slot], .snapping .name-strip > span { transition: transform 155ms cubic-bezier(.2,.8,.2,1), opacity 120ms; }
  /* 从队尾绕回另一侧的预览不能横穿整个轮播。 */
  .snapping .lens .wrapped [data-slot], .snapping .name-strip > .wrapped { transition: opacity 120ms; }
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
.skin-card, .lens {
  position: absolute; width: 38cqw; height: calc(100% - 22px);
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); padding: 13px 12px 40px;
}
.skin-card {
  top: 50%; left: 50%;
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
  .skin-card, .lens { width: 52cqw; }
  .track.pair { --step: 42; }
}
</style>
