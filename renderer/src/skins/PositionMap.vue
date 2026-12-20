<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { decodeArtwork } from './artwork'

const props = defineProps<{ url: string; fill?: string; ratio: number; disabled: boolean }>()
const emit = defineEmits<{ change: [ratio: number] }>()
const canvas = ref<HTMLCanvasElement>()
const ready = ref(false)
const level = computed(() => Math.round(props.ratio * 255))
let pixels: ImageData | undefined
let stop: (() => void) | undefined
onBeforeUnmount(() => stop?.())

// 父组件按图片 URL 重建实例。只在加载时回读一次，播放期间最多重绘 256 档。
onMounted(async () => {
  try {
    const image = await decodeArtwork(props.url, true)
    const el = canvas.value
    if (!el) return
    const scale = Math.min(1, 1024 / Math.max(image.naturalWidth, image.naturalHeight))
    el.width = Math.max(1, Math.round(image.naturalWidth * scale))
    el.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.drawImage(image, 0, 0, el.width, el.height)
    const source = ctx.getImageData(0, 0, el.width, el.height)
    const data = source.data
    let min = 255, max = 0
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue
      const gray = Math.round((data[i] + data[i + 1] + data[i + 2]) / 3)
      data[i] = gray
      min = Math.min(min, gray)
      max = Math.max(max, gray)
    }
    if (min >= max) return
    pixels = source
    const frame = ctx.createImageData(el.width, el.height)
    const paint = (value: number) => {
      for (let i = 0; i < data.length; i += 4) {
        frame.data[i + 3] = value > 0 && data[i] <= value ? data[i + 3] : data[i + 3] * .25
      }
      ctx.putImageData(frame, 0, 0)
      ctx.globalCompositeOperation = 'source-in'
      ctx.fillStyle = getComputedStyle(el).color
      ctx.fillRect(0, 0, frame.width, frame.height)
    }
    stop = watch([level, () => props.fill], ([value]) => paint(value), { immediate: true, flush: 'post' })
    ready.value = true
  } catch { /* 图片损坏或无法回读时沿用原生滑杆。 */ }
})


function sample(event: PointerEvent) {
  const el = canvas.value!
  if (!pixels || props.disabled || !event.isPrimary) return
  const x = Math.floor(event.offsetX * pixels.width / el.clientWidth)
  const y = Math.floor(event.offsetY * pixels.height / el.clientHeight)
  if (x < 0 || y < 0 || x >= pixels.width || y >= pixels.height) return
  const i = 4 * (y * pixels.width + x)
  if (pixels.data[i + 3]) return pixels.data[i] / 255
}
function start(event: PointerEvent) {
  if (event.button !== 0) return
  const value = sample(event)
  if (value === undefined) {
    // 触屏按下自带隐式捕获，在透明处起手不应拖动滑杆。
    if (canvas.value!.hasPointerCapture(event.pointerId)) canvas.value!.releasePointerCapture(event.pointerId)
    return
  }
  event.preventDefault()
  canvas.value!.setPointerCapture(event.pointerId)
  canvas.value!.parentElement?.querySelector('input')?.focus({ preventScroll: true })
  emit('change', value)
}
function move(event: PointerEvent) {
  if (!canvas.value?.hasPointerCapture(event.pointerId)) return
  const value = sample(event)
  if (value !== undefined) emit('change', value)
}
</script>

<template>
  <canvas ref="canvas" v-show="ready" :class="{ mapped: ready }" aria-hidden="true"
    :style="{ cursor: disabled ? 'default' : 'pointer' }"
    @pointerdown="start" @pointermove="move" />
</template>

<style scoped>
canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: auto; touch-action: none; color: var(--mp-accent); }
</style>
