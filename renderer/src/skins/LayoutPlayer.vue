<script setup lang="ts">
import { computed, type CSSProperties } from 'vue'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import VolumeControl from '@/features/VolumeControl.vue'
import { formatTimecode } from '@/lib/format'
import { useArtwork } from './artwork'
import { isLayoutFeature, type SkinLayout, type SkinPart } from './layout'
import PlayerTransport from './PlayerTransport.vue'
import type { SkinPlayer } from './usePlayer'
import { useProgress } from './useProgress'

const { layout, player } = defineProps<{ layout: SkinLayout; player: SkinPlayer }>()
const art = useArtwork()
const { time, ratio, bufferedSegments, seek } = useProgress(player)
const splitVolume = computed(() => layout.items.some(item => item.kind === 'mute'))
const progress = computed(() => `${ratio.value * 100}%`)
// 容器宽度是唯一缩放基准。命中区、圆角和文字都使用同一套设计坐标。
const units = (value: number) => `${value / layout.width * 100}cqw`
const canvasStyle = computed(() => ({
  backgroundColor: layout.split ? 'transparent' : layout.background ?? 'var(--mp-bg)',
  borderRadius: units(layout.split ? 0 : layout.radius ?? 14),
}))
function placement(item: SkinPart): CSSProperties {
  return {
    left: units(item.x), top: units(item.y), width: units(item.width), height: units(item.height),
    borderRadius: item.radius === undefined ? undefined : units(item.radius),
    backgroundColor: item.kind === 'play' ? undefined : item.background, color: item.color,
    fontSize: `max(${Math.min(11, item.fontSize)}px, ${units(item.fontSize)})`,
    fontWeight: item.bold ? 700 : 400, textAlign: item.align,
    opacity: item.opacity, zIndex: item.zIndex, transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
    '--mp-skin-icon': item.color, '--mp-control-size': units(Math.min(item.width, item.height)),
    '--mp-control-radius': item.radius === undefined ? undefined : units(item.radius),
    '--mp-play-bg': item.kind === 'play' ? item.background : undefined,
  }
}
const placed = computed(() => layout.items.map(item => ({
  item, style: placement(item), get text() { return caption(item) },
})))
function caption(item: SkinPart) {
  switch (item.kind) {
    case 'title': return player.displayTitle
    case 'artist': return player.displayArtist
    case 'currenttime': return formatTimecode(player.currentTime)
    case 'duration': return formatTimecode(player.duration)
    case 'time': return time.value
    case 'loading': return player.loading ? item.text || '加载中…' : ''
    case 'error': return player.errorMessage
    case 'label': return item.text
  }
}
</script>

<template>
  <div class="layout-player" :style="{ '--mp-design-width': layout.width + 'px', '--mp-aspect': layout.width / layout.height }">
    <div class="layout-canvas" :data-desktop-surface="layout.split ? undefined : ''" :style="canvasStyle">
      <div v-for="{ item, style, text } in placed" :key="item.key" class="piece" :data-part="item.key"
        v-show="(item.kind !== 'loading' && item.kind !== 'error') || text"
        :data-desktop-surface="item.kind === 'surface' ? '' : undefined" :style="style">
        <PlayerTransport v-if="item.kind === 'play' || item.kind === 'previous' || item.kind === 'next'"
          :player="player" :part="item.kind" />
        <div v-else-if="item.kind === 'cover'" class="mp-cover" aria-hidden="true">
          <span>♫</span>
          <CoverImage v-if="player.cover" :src="player.cover" />
        </div>
        <img v-else-if="item.kind === 'image' && item.source && art[item.source]" class="decoration"
          :src="art[item.source]" alt="" draggable="false" />
        <div v-else-if="item.kind === 'progress'" class="mp-progress">
          <div class="mp-progress-track">
            <div v-for="(segment, i) in bufferedSegments" :key="i" class="mp-progress-buffered" :style="segment" />
            <div class="mp-progress-fill" :style="{ width: progress }" />
          </div>
          <span v-if="player.hasDuration" class="mp-progress-thumb" :style="{ left: progress }" />
          <input type="range" aria-label="播放进度" :aria-valuetext="time"
            min="0" :max="player.hasDuration ? player.duration : 0" step="0.1"
            :value="player.currentTime" :disabled="!player.hasDuration" @input="seek" />
        </div>
        <FeatureSlot v-else-if="item.kind === 'volume'" name="volume">
          <VolumeControl :player="player" :in-menu="false" :part="splitVolume ? 'range' : undefined" />
        </FeatureSlot>
        <VolumeControl v-else-if="item.kind === 'mute'" :player="player" :in-menu="false" part="mute" />
        <FeatureSlot v-else-if="isLayoutFeature(item.kind)" :name="item.kind" />
        <span v-else-if="text" class="caption" :title="text"
          :role="item.kind === 'error' ? 'alert' : undefined">{{ text }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.layout-player {
  container-type: inline-size;
  width: min(100%, var(--mp-design-width), calc(var(--mp-layout-limit, 60dvh) * var(--mp-aspect)));
  aspect-ratio: var(--mp-aspect);
  position: relative;
  margin-inline: auto;
  isolation: isolate;
}
.layout-canvas { position: absolute; inset: 0; overflow: hidden; color: var(--mp-text); }
[data-desktop-surface] { box-shadow: var(--mp-shadow); }
.piece { position: absolute; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; pointer-events: none; }
.piece > :is(.decoration, .mp-cover, .mp-controls, .mp-volume, .mp-progress),
.piece :deep(button) { width: 100%; height: 100%; }
.piece :deep(button), .piece :deep(input) { pointer-events: auto; }
.piece :deep(button) { border-radius: var(--mp-control-radius, 50%); }
.piece :deep(.mp-play:not(:has(> img))) { background-color: var(--mp-play-bg, var(--mp-accent)); }
.piece :deep(button svg) { width: 58%; height: 58%; }
.piece :deep(.mp-volume) { justify-content: center; }
.piece :deep(.mp-volume button) { width: var(--mp-control-size); flex: none; }
.piece :deep(.mp-volume .mp-volume-range) { flex: 1; width: 0; margin: 0; min-width: 0; opacity: 1; }
.piece :deep(.mode-hint) { display: none; }
.piece:focus-within { z-index: 1000 !important; }
.piece[data-part="title"] { color: var(--mp-skin-title, var(--mp-text)); }
.piece[data-part="artist"] { color: var(--mp-skin-artist, var(--mp-dim)); }
.piece[data-part="error"] { color: var(--mp-danger); }
.caption { position: absolute; width: 100%; line-height: 1.15; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mp-cover, .decoration { border-radius: inherit; position: absolute; overflow: hidden; }
.mp-cover { display: grid; place-items: center; background: var(--mp-track); color: var(--mp-accent); font-size: calc(var(--mp-control-size) * .44); }
.mp-cover img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.mp-progress { position: absolute; display: flex; align-items: center; }
.mp-progress-track { position: absolute; inset: 0; background: var(--mp-track); border-radius: 999px; overflow: hidden; }
.mp-progress-fill, .mp-progress-buffered { position: absolute; height: 100%; background: var(--mp-accent); }
.mp-progress-buffered { opacity: .28; }
.mp-progress-thumb {
  position: absolute; width: max(10px, calc(var(--mp-control-size) * 1.6));
  aspect-ratio: 1; border-radius: 50%; background: var(--mp-accent); transform: translateX(-50%);
}
.mp-progress input { position: absolute; width: 100%; height: max(100%, 22px); padding: 0; border: 0; margin: 0; opacity: 0; cursor: pointer; }
.mp-progress input:disabled { cursor: default; }
.mp-progress:has(:focus-visible) { outline: 2px solid var(--mp-accent); outline-offset: 4px; }
</style>
