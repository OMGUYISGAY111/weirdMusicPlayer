<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, watchPostEffect } from 'vue'
import { decodeArtwork, drawStripFrame, isGif, useArtwork } from './artwork'
import type { Decoration } from './layout'
import { alphaPath, readPixels, sampleGray } from './positionMap'

const props = defineProps<{ url: string; fill?: string; ratio: number; disabled: boolean; frameCount: number; track?: Decoration }>()
const emit = defineEmits<{ change: [ratio: number] }>()
const canvas = ref<HTMLCanvasElement>()
const art = useArtwork()
const pixels = shallowRef<ImageData>()
const mask = computed(() => props.frameCount > 1 && pixels.value && alphaPath(pixels.value))
const strip = shallowRef<HTMLImageElement>()
const snapshot = ref<string>()
const loadingMap = ref(true)
const loadingStrip = ref(false)
const level = computed(() => Math.round(props.ratio * 255))
const frameIndex = computed(() => Math.round(props.ratio * (props.frameCount - 1)))
let stop: (() => void) | undefined
onBeforeUnmount(() => stop?.())

watch(() => props.frameCount > 1 && props.track && art.value[props.track], async (url, _, cleanup) => {
  strip.value = undefined
  loadingStrip.value = !!url && !isGif(url)
  if (!url || !loadingStrip.value) return
  let stale = false
  cleanup(() => { stale = true })
  try {
    const image = await decodeArtwork(url, true)
    if (!stale) strip.value = image
  } catch { /* 轨道图不可用时仍按位置图点亮。 */ }
  finally { if (!stale) loadingStrip.value = false }
}, { immediate: true })

// 父组件按图片 URL 重建实例。只在加载时回读一次，播放期间最多重绘 256 档。
onMounted(async () => {
  try {
    const el = canvas.value!
    const result = await readPixels(props.url, el)
    if (!result || !canvas.value) return
    const { ctx, source } = result
    const data = source.data
    const frame = ctx.createImageData(el.width, el.height)
    const capture = el.closest('canvas[layoutsubtree]')
    const paint = () => {
      if (strip.value && drawStripFrame(ctx, strip.value, props.frameCount, frameIndex.value)) return
      const value = level.value
      if (el.width !== frame.width) el.width = frame.width
      if (el.height !== frame.height) el.height = frame.height
      for (let i = 0; i < data.length; i += 4) {
        frame.data[i + 3] = value > 0 && data[i] <= value ? data[i + 3] : data[i + 3] * .25
      }
      ctx.putImageData(frame, 0, 0)
      ctx.globalCompositeOperation = 'source-in'
      // 主题和条件样式通过父层的 CSS 变量生效，换色后即使进度静止也要重绘。
      void props.fill
      ctx.fillStyle = getComputedStyle(el).color
      ctx.fillRect(0, 0, frame.width, frame.height)
    }
    stop = watchPostEffect(() => {
      paint()
      // CEF 截取嵌套画布时可能按原始像素裁切。只在缩略图中用静态图片保留布局尺寸。
      if (capture && !loadingStrip.value) snapshot.value = el.toDataURL()
    })
    pixels.value = source
  } catch { /* 图片损坏或无法回读时沿用原生滑杆。 */ }
  finally { loadingMap.value = false }
})

function sample(event: PointerEvent) {
  const el = event.currentTarget as Element
  if (!pixels.value || props.disabled || !event.isPrimary) return
  return sampleGray(pixels.value, event.offsetX / el.clientWidth, event.offsetY / el.clientHeight)
}
function start(event: PointerEvent) {
  if (event.button !== 0) return
  const el = event.currentTarget as Element
  const value = sample(event)
  if (value === undefined) {
    // 触屏按下自带隐式捕获，在透明处起手不应拖动滑杆。
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId)
    return
  }
  event.preventDefault()
  el.setPointerCapture(event.pointerId)
  el.parentElement?.querySelector('input')?.focus({ preventScroll: true })
  emit('change', value)
}
function move(event: PointerEvent) {
  if (!(event.currentTarget as Element).hasPointerCapture(event.pointerId)) return
  const value = sample(event)
  if (value !== undefined) emit('change', value)
}
</script>

<template>
  <img v-if="snapshot" class="mapped" :src="snapshot" alt="" />
  <canvas ref="canvas" v-show="pixels && !snapshot" :class="{ mapped: pixels, masked: mask }" aria-hidden="true"
    :data-pending-frame="loadingMap || loadingStrip ? '' : undefined"
    :style="{ cursor: disabled ? 'default' : 'pointer' }"
    @pointerdown="start" @pointermove="move" />
  <svg v-if="pixels && mask" :viewBox="`0 0 ${pixels.width} ${pixels.height}`" preserveAspectRatio="none"
    aria-hidden="true" :style="{ cursor: disabled ? 'default' : 'pointer' }" @pointerdown="start" @pointermove="move">
    <path :d="mask" fill="transparent" />
  </svg>
</template>

<style scoped>
img, canvas, svg { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; color: var(--mp-accent); }
canvas { pointer-events: auto; }
canvas.masked, svg { pointer-events: none; }
path { pointer-events: fill; }
</style>
