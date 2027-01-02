<script setup lang="ts">
import { ref, watchPostEffect } from 'vue'
import SkinView from '@/skins/SkinView.vue'
import type { Skin } from '@/skins/types'
import type { Snapshot, ThumbnailContext } from '@/skins/thumbnail'
import { useSkinPreview } from '@/skins/useSkinPreview'

const props = defineProps<{ skin: Skin; css: boolean; capture: boolean }>()
const emit = defineEmits<{ snapshot: [image: Snapshot]; fallback: [] }>()
const { player, state } = useSkinPreview()
state.playing = false
const view = ref<InstanceType<typeof SkinView>>()
const surface = ref<HTMLCanvasElement>()
const content = ref<HTMLElement>()

watchPostEffect(cleanup => {
  const canvas = surface.value
  const child = content.value
  const loading = view.value?.loadingArtwork
  if (!props.capture || !canvas || !child || loading === undefined) return
  const width = child.offsetWidth
  const height = child.offsetHeight
  if (!width || !height) return emit('fallback')
  const scale = Math.min(440 / width, 220 / height)
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.style.height = height + 'px'

  // 只绘制画布内的皮肤。素材或封面尚未就绪时先共享当前帧，等待下一次绘制再定稿。
  let provisional = false
  const paint = () => {
    // 开合图层和位置图在素材就绪后另行绘制首帧，不能提前缓存默认滑杆。
    const ready = !loading && !child.querySelector('[data-pending-frame]') &&
      [...child.querySelectorAll('img')].every(img => img.complete)
    if (!ready && provisional) return
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as ThumbnailContext
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawElementImage(child, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      if (!pixels.some((v, i) => i % 4 === 3 && v > 0)) {
        if (ready) emit('fallback')
        return
      }
      emit('snapshot', { src: canvas.toDataURL('image/png'), height, ready })
      provisional = true
    } catch { emit('fallback') }
  }
  canvas.addEventListener('paint', paint)
  const timeout = window.setTimeout(() => emit('fallback'), 3000)
  cleanup(() => {
    clearTimeout(timeout)
    canvas.removeEventListener('paint', paint)
  })
})
</script>

<template>
  <Teleport to="body" :disabled="!capture">
    <component :is="capture ? 'canvas' : 'div'" ref="surface" :layoutsubtree="capture ? '' : undefined"
      :class="{ capture }" :style="{ width: skin.desktopWidth + 'px' }" inert aria-hidden="true">
      <div ref="content" class="source">
        <SkinView ref="view" :skin="skin" :player="player" :css-enabled="css" :draft-css="skin.kind === 'external' ? skin.css ?? '' : ''" />
      </div>
    </component>
  </Teleport>
</template>

<style scoped>
.capture { position: fixed; top: 0; left: 0; clip-path: inset(100%); pointer-events: none; }
.source { width: 100%; --mp-skin-factor: 1; }
.source :deep(.layout-player) { width: 100%; }
</style>
