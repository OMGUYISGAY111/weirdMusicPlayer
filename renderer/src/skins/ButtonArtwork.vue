<script setup lang="ts">
import { computed, inject } from 'vue'
import { buttonKeys, stateArtKey, useArtwork, type ButtonArt } from './artwork'

const { name } = defineProps<{ name?: ButtonArt }>()
const art = useArtwork()
const override = inject(stateArtKey, undefined)
const images = computed(() => {
  if (!name) return
  const keys = buttonKeys(name)
  return { normal: override?.value ?? art.value[keys.normal], hover: art.value[keys.hover], pressed: art.value[keys.pressed] }
})
</script>

<template>
  <img v-if="images?.normal" class="mp-art-normal" :src="images.normal" alt="" draggable="false" />
  <slot v-else />
  <img v-if="images?.hover" class="mp-art-hover" :src="images.hover" alt="" draggable="false" />
  <img v-if="images?.pressed" class="mp-art-pressed" :src="images.pressed" alt="" draggable="false" />
</template>

<style>
/* 只切换已解码的图层，命中、焦点和禁用语义仍属于原按钮。 */
:is(.mp-icon-btn, .mp-play) > :is(.mp-art-normal, .mp-art-hover, .mp-art-pressed) {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  object-fit: contain;
  pointer-events: none;
}
.mp-art-hover, .mp-art-pressed { display: none; }
button:enabled:hover > .mp-art-hover,
button:enabled:active > .mp-art-pressed { display: block; }
button:enabled:hover:has(> .mp-art-hover) > :is(svg, .mp-art-normal),
button:enabled:active:has(> .mp-art-pressed) > :is(svg, .mp-art-normal, .mp-art-hover) { display: none; }
/* 只给缺失的状态补反馈，保留作者画好的对应状态图。 */
button:enabled:hover:not(:active):not(:has(> .mp-art-hover)) > .mp-art-normal {
  filter: brightness(1.16) drop-shadow(0 0 2px rgb(255 255 255 / 35%));
}
button:enabled:active:not(:has(> .mp-art-pressed)) > :is(.mp-art-normal, .mp-art-hover) {
  filter: brightness(.82);
}
@media (prefers-reduced-motion: no-preference) {
  button:enabled:active:not(:has(> .mp-art-pressed)) > :is(.mp-art-normal, .mp-art-hover) {
    scale: .95;
  }
}
button:disabled > .mp-art-normal { filter: grayscale(1); }
button:enabled[aria-expanded=true]:not(:hover, :active) > .mp-art-normal {
  filter: drop-shadow(0 0 3px var(--mp-accent));
}
.mp-play:is(:has(> .mp-art-normal), :enabled:hover:has(> .mp-art-hover), :enabled:active:has(> .mp-art-pressed)) {
  background: transparent;
  box-shadow: none;
}
</style>
