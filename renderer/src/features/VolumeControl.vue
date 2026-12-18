<script setup lang="ts">
import { computed, ref, toRefs } from 'vue'
import type { SkinPlayer } from '@/skins/usePlayer'
import ButtonArtwork from '@/skins/ButtonArtwork.vue'

const props = defineProps<{ player: SkinPlayer; inMenu: boolean; part?: 'mute' | 'range' }>()
const { effectiveVolume, muteLabel, silent } = toRefs(props.player)
const { setVolume, toggleMute } = props.player
const volumeExpanded = ref(false)
const volumeIcon = computed<'mute' | 'low' | 'high'>(() => {
  if (silent.value) return 'mute'
  return effectiveVolume.value < 0.5 ? 'low' : 'high'
})
const volumeTrackStyle = computed(() => {
  const percent = `${(effectiveVolume.value * 100).toFixed(1)}%`
  return {
    background: `linear-gradient(to right, var(--mp-accent) 0 ${percent}, var(--mp-track) ${percent} 100%)`,
  }
})

function onVolumeInput(event: Event): void {
  const input = event.target as HTMLInputElement | null
  if (!input) return
  setVolume(input.valueAsNumber)
}
</script>

<template>
  <div
    class="mp-volume"
    :class="{ expanded: inMenu }"
    @mouseenter="volumeExpanded = true"
    @mouseleave="volumeExpanded = false"
  >
    <button
      v-if="part !== 'range'"
      class="mp-icon-btn"
      type="button"
      :aria-label="muteLabel"
      :title="muteLabel"
      @click="toggleMute"
    >
      <ButtonArtwork :name="silent ? 'mute' : 'volume'">
        <svg v-if="volumeIcon === 'mute'" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path fill="currentColor" d="M4 9.4h3.1L11.6 6v12L7.1 14.6H4a1 1 0 0 1-1-1v-3.2a1 1 0 0 1 1-1Z" />
          <path
            d="m15.6 9.4 4.8 5.2M20.4 9.4l-4.8 5.2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path fill="currentColor" d="M4 9.4h3.1L11.6 6v12L7.1 14.6H4a1 1 0 0 1-1-1v-3.2a1 1 0 0 1 1-1Z" />
          <path
            d="M14.8 9.3a3.9 3.9 0 0 1 0 5.4"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          />
          <path
            v-if="volumeIcon === 'high'"
            d="M17.4 6.9a7.5 7.5 0 0 1 0 10.2"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            stroke-linecap="round"
          />
        </svg>
      </ButtonArtwork>
    </button>
    <input
      v-if="part !== 'mute'"
      class="mp-volume-range"
      :class="{ 'is-open': volumeExpanded || inMenu }"
      type="range"
      min="0"
      max="1"
      step="0.01"
      :value="effectiveVolume"
      :style="volumeTrackStyle"
      :aria-label="`音量 ${Math.round(effectiveVolume * 100)}%`"
      @input="onVolumeInput"
    />
  </div>
</template>

<style scoped>
.mp-volume {
  flex: 1 1 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 0;
}

.mp-volume-range {
  -webkit-appearance: none;
  appearance: none;
  width: 0;
  height: 4px;
  padding: 0;
  border: none;
  border-radius: 2px;
  opacity: 0;
  cursor: pointer;
  transition: width 0.18s ease, opacity 0.18s ease, margin 0.18s ease;
}

.mp-volume-range.is-open {
  width: 92px;
  margin-right: 8px;
  opacity: 1;
}

.mp-volume-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--mp-bg);
  border: 2px solid var(--mp-accent);
  box-shadow: var(--mp-shadow-sm);
  cursor: pointer;
}

.mp-volume-range::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: var(--mp-bg);
  border: 2px solid var(--mp-accent);
  box-shadow: var(--mp-shadow-sm);
  cursor: pointer;
}

.mp-volume-range:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: 4px;
}

.mp-volume.expanded { flex: 1; }
.expanded .mp-volume-range, .mp-volume-range:focus-visible { width: 100%; opacity: 1; }
@media (max-width: 720px) {
  .mp-volume:not(.expanded) .mp-volume-range.is-open { width: 64px; }
}
</style>
