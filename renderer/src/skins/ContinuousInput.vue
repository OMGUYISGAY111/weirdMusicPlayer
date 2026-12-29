<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { clamp01 } from '@/playback/levels'
import { isGif, useArtwork } from './artwork'
import { dialRatio, type Continuous } from './continuous'
import { DRAG_THRESHOLD, gestureDirective, type GestureInput } from './gestures'
import type { Bindings, Sequence } from './interactions'
import type { SkinPart } from './layout'
import { alphaPath, readPixels, sampleGray } from './positionMap'
import { pointerPosition } from './useProgress'

export interface InputControl {
  config: Continuous
  value: number
  track?: unknown
  snapshot(): () => void
  dispatch(action: Sequence, source: HTMLElement, input?: GestureInput): void
}
const { item, control, bindings } = defineProps<{ item: SkinPart; control: InputControl; bindings?: Bindings }>()
const pad = ref<HTMLElement>()
const config = computed(() => control.config)
const art = useArtwork()
const mapped = computed(() => config.value.mode === 'Map')
const masked = computed(() => mapped.value || config.value.hit === 'Alpha')
const mask = shallowRef<{ pixels: ImageData; path: string }>()
watch(() => {
  const key = mapped.value ? item.positionMap : masked.value && item.source
  if (key && mapped.value && isGif(art.value[key])) return
  return key && art.value[key]
}, async (url, _, cleanup) => {
  mask.value = undefined
  if (!url) return
  let stale = false
  cleanup(() => { stale = true })
  try {
    const result = await readPixels(url, document.createElement('canvas'), mapped.value, 256)
    if (result && !stale) mask.value = { pixels: result.source, path: alphaPath(result.source) }
  } catch { /* 图片不可读时不占用指针区域，保留键盘操作。 */ }
}, { immediate: true })

interface Drag {
  id: number
  x: number
  y: number
  initial: number
  restore: () => void
  last?: number
  moved: boolean
  held: boolean
  waitForDrag: boolean
}
let drag: Drag | undefined
let suppress = false
const vGestures = gestureDirective((sequence, el, input) => {
  if (drag && sequence === bindings?.OnLongPress) drag.held = true
  control.dispatch(sequence, el, input)
})
const preview = ref<number>()
const value = computed(() => preview.value ?? (config.value.output.incremental ? 0 : control.value))
function send(amount: number) {
  const { output, maximum } = config.value
  const steps = output.sequence(clamp01(amount), maximum)
  if (steps.length && pad.value && !pad.value.inert) control.dispatch(steps, pad.value)
}
function sample(event: PointerEvent, d: Drag) {
  const el = pad.value!
  const rect = el.getBoundingClientRect()
  const point = pointerPosition(el, event, rect)
  if (!point) return
  const { mode, start, end, gain } = config.value
  switch (mode) {
    case 'Horizontal': return point.x
    case 'Vertical': return point.y
    case 'Relative': {
      const change = (event.clientX - d.x) / rect.width * gain
      return clamp01(config.value.output.incremental ? Math.abs(change) : d.initial + change)
    }
    case 'Circular': return dialRatio(event.clientX - rect.left - rect.width / 2,
      event.clientY - rect.top - rect.height / 2, start, end, d.last)
    case 'Map': return mask.value && sampleGray(mask.value.pixels,
      (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height)
    case 'Wheel': return
  }
}
function update(event: PointerEvent, d: Drag) {
  const next = sample(event, d)
  if (next === undefined || next === d.last) return
  d.last = next
  if (config.value.output.incremental) preview.value = next
  else send(next)
}
function start(event: PointerEvent) {
  if (!event.isPrimary || event.button || drag) return
  suppress = false
  if (config.value.mode === 'Wheel') return
  event.preventDefault()
  pad.value!.setPointerCapture(event.pointerId)
  pad.value!.focus({ preventScroll: true })
  drag = {
    id: event.pointerId, x: event.clientX, y: event.clientY, initial: value.value,
    restore: control.snapshot(), moved: false, held: false,
    waitForDrag: !!(bindings?.OnClick || bindings?.OnDoubleClick || bindings?.OnLongPress),
  }
  window.addEventListener('blur', cancel)
  if (!drag.waitForDrag && config.value.mode !== 'Relative') update(event, drag)
}
function move(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id || drag.held) return
  if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > DRAG_THRESHOLD) drag.moved = true
  if (drag.waitForDrag && !drag.moved) return
  if (config.value.mode === 'Relative' && drag.last === undefined && event.clientX === drag.x) return
  update(event, drag)
}
function release(event: PointerEvent) {
  if (!drag || event.pointerId !== drag.id) return
  move(event)
  suppress = drag.moved
  if (preview.value !== undefined) send(preview.value)
  finish()
}
function finish() {
  const id = drag?.id
  drag = undefined
  preview.value = undefined
  window.removeEventListener('blur', cancel)
  if (id !== undefined && pad.value?.hasPointerCapture(id)) pad.value.releasePointerCapture(id)
}
function cancel(event?: Event) {
  if (!drag || (event instanceof PointerEvent && event.pointerId !== drag.id)) return
  suppress = true
  if (!pad.value?.inert && drag.last !== undefined && !config.value.output.incremental &&
    (event?.type === 'pointercancel' || event?.type === 'keydown')) drag.restore()
  finish()
}
watch([config, () => control.track], () => cancel())
onBeforeUnmount(finish)
function click(event: MouseEvent) {
  if (suppress && event.detail) { event.stopImmediatePropagation(); event.preventDefault() }
  suppress = false
}
function adjust(delta: number) {
  if (drag) return
  send(value.value + (config.value.output.incremental ? Math.abs(delta) : delta) * config.value.step)
}
function wheel(event: WheelEvent) {
  if (!event.deltaY || event.ctrlKey || (event.deltaY < 0 ? bindings?.OnWheelUp : bindings?.OnWheelDown)) return
  event.preventDefault()
  event.stopPropagation()
  adjust(-Math.sign(event.deltaY))
}
function key(event: KeyboardEvent) {
  if (event.key === 'Escape' && drag) cancel(event)
  else if (drag || event.altKey || event.ctrlKey || event.metaKey) return
  else if (event.key === 'Home') send(0)
  else if (event.key === 'End') send(1)
  else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') adjust(1)
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') adjust(-1)
  else if (event.key === 'PageUp' || event.key === 'PageDown') adjust(event.key === 'PageUp' ? 10 : -10)
  else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div ref="pad" v-gestures="bindings" class="input-pad" :class="{ masked, circle: !masked && config.hit === 'Circle' }"
    :data-input="item.key" role="slider" tabindex="0" :aria-label="item.text || config.output.label"
    :aria-valuenow="Number((value * config.maximum).toFixed(2))" :aria-valuemax="config.maximum" aria-valuemin="0"
    :aria-orientation="config.mode === 'Vertical' ? 'vertical' : 'horizontal'"
    @keydown="key" @wheel="wheel" @pointerdown="start" @pointermove="move" @pointerup="release"
    @lostpointercapture="cancel" @pointercancel="cancel" @click.capture="click">
    <svg v-if="mask" :viewBox="`0 0 ${mask.pixels.width} ${mask.pixels.height}`" preserveAspectRatio="none" aria-hidden="true">
      <path :d="mask.path" fill="transparent" />
    </svg>
  </div>
</template>

<style scoped>
.input-pad { position: absolute; pointer-events: auto; touch-action: none; cursor: pointer; user-select: none; border-radius: 0; }
.input-pad.circle { border-radius: 50%; }
.input-pad:focus-visible { outline: 2px solid var(--mp-accent); outline-offset: -2px; }
.masked { pointer-events: none; }
svg { width: 100%; height: 100%; display: block; }
path { pointer-events: fill; }
</style>
