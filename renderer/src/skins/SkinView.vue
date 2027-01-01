<script setup lang="ts">
import { computed, inject, provide, shallowRef, watch } from 'vue'
import { musicFrameKey, usesMusic } from './bindings'
import type { MusicLevels } from '@/playback/music'
import { useProgress } from './useProgress'
import { PLAYBACK_VARIABLES, artVariable, cssState, useSkinCss } from './skinCss'
import { artworkFile, artworkKey, artworkSize, type ArtworkSizes } from './artwork'
import { COLOR_VARIABLES, type SkinAssets } from './external'
import type { Skin } from './types'
import type { SkinPlayer } from './usePlayer'
import { imageFields, layerImage, isAssetPath } from './layout'
import LayoutPlayer from './LayoutPlayer.vue'

const props = defineProps<{ skin: Skin; player: SkinPlayer; cssEnabled?: boolean; desktop?: boolean; draftCss?: string; editing?: boolean; editKey?: string }>()
const emit = defineEmits<{ artworkSizes: [sizes: ArtworkSizes] }>()
const { ratio } = useProgress(props.player)
const state = computed(() => cssState(props.player))
const frame = (props.editing && inject(musicFrameKey, null)) || shallowRef<MusicLevels>()
provide(musicFrameKey, frame)
const styles = computed(() => {
  const skin = props.skin
  if (skin.kind !== 'external') return props.draftCss
  // 同权重时允许目标皮肤覆盖组件自带的外观。
  return [skin.layout?.componentCss, props.draftCss ?? skin.css].filter(Boolean).join('\n')
})
const scope = useSkinCss(
  () => props.cssEnabled ? styles.value : undefined,
  () => state.value !== 'playing' || props.player.silent ? null : props.draftCss !== undefined ? 'preview' : props.player.music,
  () => props.skin.kind === 'external' && !!props.skin.layout?.items.some(p => p.kind === 'visualizer'),
  () => props.skin.kind === 'external' && !!props.skin.layout?.items.some(usesMusic),
  frame,
)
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
const loadingArtwork = shallowRef(false)
defineExpose({ loadingArtwork })
provide(artworkKey, artwork)
// 素材目录也可放备用图。只解码布局或 CSS 引用的目录图片，图库缩略图由浏览器按需加载。
const skinAssets = computed(() => props.skin.kind === 'external' ? props.skin.assets : undefined)
const usedPaths = computed(() => {
  const skin = props.skin
  if (skin.kind !== 'external') return ''
  const used = new Set<string>()
  for (const item of skin.layout?.items ?? []) {
    for (const field of imageFields()) {
      const key = layerImage(item, field)
      if (key && isAssetPath(key)) used.add(key)
    }
  }
  const css = styles.value
  if (css) for (const key of Object.keys(skin.assets ?? {})) {
    if (isAssetPath(key) && css.includes(artVariable(key))) used.add(key)
  }
  return [...used].sort().join(' ')
})
watch([skinAssets, usedPaths], async ([assets, paths], _, cleanup) => {
  artwork.value = {}
  emit('artworkSizes', {})
  loadingArtwork.value = !!assets && typeof Image !== 'undefined'
  if (!assets || !loadingArtwork.value) return
  let cancelled = false
  cleanup(() => { cancelled = true })
  const loaded: Record<string, string> = {}
  const sizes: ArtworkSizes = {}
  const used = new Set(paths.split(' '))
  await Promise.all(Object.entries(assets).map(async ([key, url]) => {
    if (!url || (isAssetPath(key) && !used.has(key))) return
    try {
      const size = await artworkSize(assets, key, url)
      sizes[key as keyof SkinAssets] = { ...size, file: artworkFile(key, url) }
      loaded[key] = url
    } catch { /* 损坏的图片沿用模板。 */ }
  }))
  if (!cancelled) {
    loadingArtwork.value = false
    artwork.value = loaded
    emit('artworkSizes', sizes)
  }
}, { immediate: true })
const colors = computed(() => props.skin.kind === 'external' ? props.skin.colors : undefined)
const skinStyle = computed(() => {
  const palette = colors.value
  return {
    ...(scope.value && Object.fromEntries(Object.entries(PLAYBACK_VARIABLES)
      .map(([key, variable]) => [key, variable.read(props.player, ratio)]))),
    ...Object.fromEntries(Object.entries(artwork.value).map(([key, value]) => [artVariable(key), `url("${value}")`])),
    ...Object.fromEntries((Object.keys(COLOR_VARIABLES) as (keyof typeof COLOR_VARIABLES)[])
      .map(key => [COLOR_VARIABLES[key], palette?.[key]])),
  }
})
</script>

<template>
  <component :is="view" :key="skin.id" :player="player"
    :data-mp-css="scope" :data-state="state" :data-muted="String(player.silent)" :data-desktop="String(!!desktop)"
    :class="{ skin: !!scope, 'is-playing': player.playing }"
    v-bind="skin.kind === 'external' && skin.layout ? { layout: skin.layout, sounds: skin.source?.sounds, skinId: skin.id, desktop, editing: props.editing, editKey: props.editKey, preview: props.draftCss !== undefined } : {}"
    :style="skinStyle" :data-skin-accent="colors?.Accent" :data-skin-assets="Object.keys(artwork).join(' ') || undefined">
    <template v-if="$slots.mode" #mode><slot name="mode" /></template>
    <template v-if="$slots.actions" #actions><slot name="actions" /></template>
  </component>
</template>

<style>
/* 单独动画 rotate，保留设计稿的 transform。暂停只冻结时间轴。 */
@media (prefers-reduced-motion: no-preference) {
  .mp-skin-spin {
    animation: mp-spin var(--mp-spin-duration, 14s) linear infinite var(--mp-spin-direction, normal) paused;
  }
  .is-playing .mp-skin-spin { animation-play-state: running; }
}
@keyframes mp-spin { to { rotate: 1turn; } }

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
:is([data-skin-assets~="cover-mask"], [data-local-assets~="cover-mask"]) :is(.mp-cover, .art) {
  mask: var(--mp-art-cover-mask) center / 100% 100% no-repeat;
  border-radius: 0;
}
:is(.mp-player, .layout-player, .piece):is([data-skin-assets~="progress-track"], [data-local-assets~="progress-track"]) .mp-progress-track { background: var(--mp-art-progress-track) center / 100% 100%; }
:is(.mp-player, .layout-player, .piece):is([data-skin-assets~="progress-fill"], [data-local-assets~="progress-fill"]) .mp-progress-fill { background: var(--mp-art-progress-fill) center / 100% 100%; }
:is(.mp-player, .layout-player, .piece):is([data-skin-assets~="progress-thumb"], [data-local-assets~="progress-thumb"]) .mp-progress-thumb {
  background: var(--mp-art-progress-thumb) center / contain no-repeat;
  border: 0;
  border-radius: 0;
}
:is(.layout-player[data-skin-assets~="volume-track"] [data-kind="volume"], .layout-player [data-local-assets~="volume-track"]) .mp-volume-range {
  background: var(--mp-art-volume-track) center / 100% 100% no-repeat !important;
  height: var(--mp-control-size);
}
:is(.layout-player[data-skin-assets~="volume-thumb"] [data-kind="volume"], .layout-player [data-local-assets~="volume-thumb"]) .mp-volume-range::-webkit-slider-thumb {
  width: var(--mp-control-size); height: var(--mp-control-size);
  border: 0; border-radius: 0; box-shadow: none;
  background: var(--mp-art-volume-thumb) center / contain no-repeat;
}
</style>
