<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { gifBlob } from './artwork'

// 仅真实桌面的动态裁切层使用。父级按快照 URL 重建组件，换图同时取消解码和计时。
const props = defineProps<{ src: string; playing: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const fallback = ref(false)
const abort = new AbortController()
let decoder: ImageDecoder | undefined
let timer = 0
let resume: (() => void) | undefined

// 不使用条件图的 GIF 在暂停时停在当前帧，新挂载时至少显示首帧。
watch(() => props.playing, playing => {
  clearTimeout(timer)
  if (playing) resume?.()
})

onBeforeUnmount(() => {
  abort.abort()
  clearTimeout(timer)
  decoder?.close()
})

onMounted(async () => {
  const el = canvas.value!
  const ctx = el.getContext('2d')
  const { signal } = abort
  function fail() {
    if (signal.aborted) return
    resume = undefined
    decoder?.close()
    fallback.value = true
  }
  try {
    if (!ctx || typeof ImageDecoder === 'undefined') return fail()
    const blob = await gifBlob(props.src, signal)
    const data = await blob.arrayBuffer()
    if (signal.aborted) return
    const gif = decoder = new ImageDecoder({ data, type: blob.type })
    await gif.tracks.ready
    const track = gif.tracks.selectedTrack
    if (!track?.frameCount) return fail()
    const { frameCount, repetitionCount } = track
    const painter = ctx
    let index = 0
    let loops = 0
    let deadline = performance.now()
    async function draw() {
      resume = undefined
      const { image } = await gif.decode({ frameIndex: index })
      try {
        if (signal.aborted) return
        if (el.width !== image.displayWidth || el.height !== image.displayHeight) {
          el.width = image.displayWidth
          el.height = image.displayHeight
        }
        // 完整合成帧覆盖前一帧，包括透明像素。只把帧号交给宿主。
        painter.globalCompositeOperation = 'copy'
        painter.drawImage(image, 0, 0)
        el.dataset.desktopFrame = String(index)
        if (++index === frameCount) {
          if (frameCount === 1 || loops++ >= repetitionCount) return
          index = 0
        }
        const ms = (image.duration ?? 0) / 1000
        const next = () => draw().catch(fail)
        resume = () => { deadline = performance.now(); next() }
        if (props.playing) {
          const now = performance.now()
          deadline = Math.max(now + 16, deadline + (ms < 20 ? 100 : ms))
          timer = window.setTimeout(next, deadline - now)
        }
      } finally { image.close() }
    }
    await draw()
  } catch { fail() }
})
</script>

<template>
  <img v-if="fallback" :src="src" alt="" draggable="false" data-desktop-frame="0" />
  <canvas v-else ref="canvas" :data-desktop-mask="src" aria-hidden="true" />
</template>
