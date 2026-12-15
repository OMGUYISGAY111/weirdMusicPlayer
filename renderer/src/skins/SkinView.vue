<script setup lang="ts">
import { computed, provide, shallowRef, watch } from 'vue'
import { artworkKey } from './artwork'
import type { SkinAssets } from './external'
import type { Skin } from './types'
import type { SkinPlayer } from './usePlayer'
import LayoutPlayer from './LayoutPlayer.vue'

const props = defineProps<{ skin: Skin; player: SkinPlayer }>()
// 保持单根透传，桌面模式直接测量皮肤表面。
const view = computed(() => {
  const skin = props.skin
  switch (skin.kind) {
    case 'builtin': return skin.component
    case 'external': return skin.layout ? LayoutPlayer : skin.base.component
  }
  const exhaustive: never = skin
  return exhaustive
})

// 只解码当前皮肤。单张损坏时保留对应的原控件，过期请求不能覆盖新皮肤。
const artwork = shallowRef<SkinAssets>({})
provide(artworkKey, artwork)
watch(() => props.skin.kind === 'external' ? props.skin.assets : undefined, async (assets, _, cleanup) => {
  artwork.value = {}
  if (!assets || typeof Image === 'undefined') return
  let cancelled = false
  cleanup(() => { cancelled = true })
  const loaded: Record<string, string> = {}
  await Promise.all(Object.entries(assets).map(async ([key, url]) => {
    const image = new Image()
    if (key === 'cover-mask') image.crossOrigin = 'anonymous'
    image.src = url
    try {
      await image.decode()
      loaded[key] = url
    } catch { /* 损坏的 PNG 沿用模板。 */ }
  }))
  if (!cancelled) artwork.value = loaded
}, { immediate: true })
const colors = computed(() => props.skin.kind === 'external' ? props.skin.colors : undefined)
const skinStyle = computed(() => {
  const palette = colors.value
  return {
    ...Object.fromEntries(Object.entries(artwork.value).map(([key, value]) => [`--mp-art-${key}`, `url("${value}")`])),
    '--mp-skin-title': palette?.Title,
    '--mp-skin-artist': palette?.Artist,
    '--mp-skin-icon': palette?.Icon,
    '--mp-accent': palette?.Accent,
    '--mp-skin-tint': palette?.Overlay,
    '--mp-skin-opacity': palette?.OverlayOpacity,
  }
})
</script>

<template>
  <component :is="view" :key="skin.id" :player="player"
    v-bind="skin.kind === 'external' && skin.layout ? { layout: skin.layout } : {}"
    :style="skinStyle" :data-skin-accent="colors?.Accent" :data-skin-assets="Object.keys(artwork).join(' ') || undefined">
    <template v-if="$slots.mode" #mode><slot name="mode" /></template>
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </component>
</template>

<style>
.mp-player[data-desktop-surface][data-skin-assets~="background"], .aqua[data-skin-assets~="background"] .shell,
.layout-player[data-skin-assets~="background"] .layout-canvas[data-desktop-surface] {
  --mp-overlay-color: var(--mp-skin-tint, var(--mp-bg));
  background-image: var(--mp-art-overlay, linear-gradient(color-mix(in srgb, var(--mp-overlay-color) var(--mp-skin-opacity, 36%), transparent) 0 100%)), var(--mp-art-background);
  background-size: cover;
  background-position: center;
}
.mp-player[data-skin-assets~="background"] {
  --mp-art-overlay: linear-gradient(100deg,
    color-mix(in srgb, var(--mp-overlay-color) var(--mp-skin-opacity, 84%), transparent) 0%,
    color-mix(in srgb, var(--mp-overlay-color) var(--mp-skin-opacity, 72%), transparent) 18%,
    color-mix(in srgb, var(--mp-overlay-color) var(--mp-skin-opacity, 22%), transparent) 40% 68%,
    color-mix(in srgb, var(--mp-overlay-color) var(--mp-skin-opacity, 64%), transparent) 100%);
}
.mp-player[data-skin-assets~="background"] .mp-artist {
  --mp-photo-artist: color-mix(in srgb, var(--mp-text) 86%, var(--mp-bg));
}
[data-skin-assets~="cover-mask"] :is(.mp-cover, .art) {
  mask: var(--mp-art-cover-mask) center / 100% 100% no-repeat;
  border-radius: 0;
}
:is(.mp-player, .layout-player)[data-skin-assets~="progress-track"] .mp-progress-track { background: var(--mp-art-progress-track) center / 100% 100%; }
:is(.mp-player, .layout-player)[data-skin-assets~="progress-fill"] .mp-progress-fill { background: var(--mp-art-progress-fill) center / 100% 100%; }
:is(.mp-player, .layout-player)[data-skin-assets~="progress-thumb"] .mp-progress-thumb {
  background: var(--mp-art-progress-thumb) center / contain no-repeat;
  border: 0;
  border-radius: 0;
}
[data-skin-assets] :is(.mp-icon-btn, .mp-play) > img {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
}
[data-skin-assets] .mp-play:has(> img) { background: transparent; box-shadow: none; }
</style>
