<script setup lang="ts">
import { computed } from 'vue'
import { formatTimecode } from '@/lib/format'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import PlayerTransport from './PlayerTransport.vue'
import type { SkinPlayer } from './usePlayer'

const { player } = defineProps<{ player: SkinPlayer }>()
const level = computed(() => Math.round(player.effectiveVolume * 100))
const time = computed(() => formatTimecode(player.currentTime) + ' / ' + formatTimecode(player.duration))

function seek(event: Event): void {
  player.seekTo((event.target as HTMLInputElement).valueAsNumber)
}
</script>

<template>
  <div class="aqua">
    <div class="shell" data-desktop-surface>
      <div class="left">
        <span class="mark" aria-hidden="true"><i :class="{ lit: player.playing }" /> AQUA</span>
        <PlayerTransport :player="player" />
      </div>

      <div class="rim">
        <div class="lcd" :aria-busy="player.loading">
          <div class="art" aria-hidden="true">
            <span>♫</span>
            <CoverImage v-if="player.cover" :src="player.cover" />
          </div>
          <div class="readout">
            <strong :title="player.displayTitle">{{ player.displayTitle }}</strong>
            <div class="details">
              <span :title="player.displayArtist">{{ player.displayArtist }}</span>
              <time>{{ time }}</time>
            </div>
            <input
              type="range" aria-label="播放进度" :aria-valuetext="time"
              min="0" :max="player.hasDuration ? player.duration : 0" step="0.1"
              :value="player.currentTime" :disabled="!player.hasDuration" @input="seek"
            />
          </div>
        </div>
      </div>

      <div class="right">
        <FeatureSlot name="volume">
          <div class="volume">
            <button type="button" aria-label="降低音量" @click="player.setVolume(player.effectiveVolume - 0.05)">−</button>
            <button type="button" class="level" :aria-label="player.muteLabel" :title="player.muteLabel" @click="player.toggleMute">
              <span>{{ player.silent ? 'MUTE' : 'VOL ' + level }}</span>
              <span class="meter" aria-hidden="true"><i :style="{ width: level + '%' }" /></span>
            </button>
            <button type="button" aria-label="提高音量" @click="player.setVolume(player.effectiveVolume + 0.05)">+</button>
          </div>
        </FeatureSlot>
        <div class="extras">
          <slot name="mode"><FeatureSlot name="mode" /></slot>
          <slot name="actions">
            <FeatureSlot name="search" />
            <FeatureSlot name="queue" />
            <FeatureSlot name="more" />
          </slot>
        </div>
      </div>
    </div>
    <p v-if="player.errorMessage" role="alert" data-desktop-surface>{{ player.errorMessage }}</p>
  </div>
</template>

<style scoped>
.aqua {
  --mp-aqua-edge: color-mix(in srgb, var(--mp-aqua-deep) 60%, transparent);
  --mp-aqua-shine: color-mix(in srgb, var(--mp-aqua-glass) 75%, transparent);
  container-type: inline-size;
  position: relative;
}

.shell {
  display: grid;
  grid-template-columns: 152px minmax(0, 1fr) 152px;
  align-items: center;
  height: 108px;
  padding: 7px 18px 10px;
  border-radius: 14% 14% 17% 17% / 48% 48% 64% 64%;
  border: 1px solid var(--mp-aqua-blue);
  background:
    radial-gradient(ellipse 85% 62% at 50% 0%, var(--mp-aqua-glass) 18%, var(--mp-aqua-ice) 60%, transparent 63%),
    linear-gradient(176deg, transparent 40%, var(--mp-aqua-cyan) 75%, transparent),
    linear-gradient(var(--mp-aqua-cyan), var(--mp-aqua-blue) 44%, var(--mp-aqua-deep));
  box-shadow:
    inset 0 2px 2px var(--mp-aqua-glass),
    inset 0 -4px 2px var(--mp-aqua-deep),
    inset 0 -7px 2px var(--mp-aqua-cyan),
    inset 0 -9px 16px var(--mp-aqua-blue),
    0 8px 13px -7px var(--mp-aqua-edge);
}

.desktop .shell { border-radius: 14% / 50%; }
.left, .right { display: grid; justify-items: center; align-content: center; gap: 6px; }
.mark {
  display: flex;
  align-items: center;
  gap: 7px;
  font: italic 800 11px/16px 'Segoe UI', sans-serif;
  letter-spacing: 3px;
  color: var(--mp-aqua-deep);
  text-shadow: 0 1px var(--mp-aqua-glass);
}
.mark i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--mp-aqua-metal);
  box-shadow: inset 0 1px 2px var(--mp-aqua-edge), 0 1px var(--mp-aqua-glass);
}
.mark .lit {
  background: var(--mp-aqua-led);
  box-shadow: inset 0 1px 2px var(--mp-aqua-edge), 0 0 5px var(--mp-aqua-led);
}

.left :deep(.mp-controls button), .volume button:not(.level) {
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--mp-aqua-glass);
  border-radius: 50%;
  color: var(--mp-skin-icon, var(--mp-aqua-deep));
  background: radial-gradient(ellipse at 50% 18%, var(--mp-aqua-glass) 20%, var(--mp-aqua-ice) 62%, var(--mp-aqua-metal));
  box-shadow: 0 0 0 2px var(--mp-aqua-edge), 0 2px 1px 2px var(--mp-aqua-shine), inset 0 -2px 3px var(--mp-aqua-metal);
}
.left :deep(.mp-controls .mp-play) { width: 46px; height: 46px; }
.left :deep(.mp-controls button:active:not(:disabled)), .volume button:active {
  transform: translateY(1px);
  box-shadow: inset 0 2px 4px var(--mp-aqua-edge);
}
.left :deep(.mp-controls button:disabled) { opacity: .65; }

.rim {
  min-width: 0;
  padding: 5px 7px 7px;
  border-radius: 40px 40px 50px 50px;
  background: linear-gradient(var(--mp-aqua-metal), var(--mp-aqua-glass) 19%, var(--mp-aqua-ice) 74%, var(--mp-aqua-glass));
  box-shadow: 0 -1px 2px var(--mp-aqua-edge), 0 2px 6px var(--mp-aqua-deep);
}
.lcd {
  display: flex;
  align-items: center;
  height: 75px;
  gap: 12px;
  padding: 0 25px 0 15px;
  border-radius: inherit;
  color: var(--mp-aqua-light);
  background:
    linear-gradient(174deg, var(--mp-aqua-shine) -55%, transparent 42%),
    repeating-linear-gradient(0deg, var(--mp-aqua-edge) 0 1px, transparent 1px 3px),
    linear-gradient(var(--mp-aqua-blue), var(--mp-aqua-lcd));
  box-shadow: inset 0 3px 7px var(--mp-aqua-deep), 0 1px 3px var(--mp-aqua-metal);
  text-shadow: 0 1px 1px var(--mp-aqua-deep);
}
.art {
  width: 46px;
  height: 46px;
  flex: none;
  display: grid;
  place-items: center;
  position: relative;
  border-radius: 50%;
  background: radial-gradient(var(--mp-aqua-blue), var(--mp-aqua-deep));
  box-shadow: 0 0 0 1px var(--mp-aqua-cyan);
  font-size: 21px;
}
.art img { position: absolute; width: 100%; height: 100%; border-radius: inherit; object-fit: cover; }
.readout { flex: 1; min-width: 0; }
.readout strong, .details span { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.readout strong { font-size: 15px; line-height: 21px; color: var(--mp-skin-title, var(--mp-aqua-glass)); }
.details span { color: var(--mp-skin-artist, inherit); }
.details { display: flex; justify-content: space-between; gap: 6px; align-items: center; font-size: 12px; }
time { font: 600 12px/18px Consolas, monospace; white-space: nowrap; }
input {
  display: block;
  appearance: none;
  width: 100%;
  height: 16px;
  margin: 0;
  padding: 0;
  background: transparent;
  border: 0;
  cursor: pointer;
}
input::-webkit-slider-runnable-track {
  background: var(--mp-aqua-cyan);
  height: 3px;
  border-radius: 3px;
}
.aqua[data-skin-accent] input::-webkit-slider-runnable-track,
.aqua[data-skin-accent] .meter i { background: var(--mp-accent); }
input::-webkit-slider-thumb {
  appearance: none;
  width: 10px;
  height: 10px;
  margin-top: -3.5px;
  border-radius: 50%;
  background: var(--mp-aqua-glass);
  box-shadow: 0 0 5px var(--mp-aqua-light);
}
input:disabled { opacity: .5; cursor: default; }
input:focus-visible, .volume button:focus-visible { outline: 2px solid var(--mp-aqua-cyan); }
.volume, .extras { display: flex; align-items: center; }
.volume { gap: 5px; }
.volume button:not(.level) { width: 29px; height: 29px; font: bold 19px/1 Arial; }
.level {
  display: grid;
  gap: 3px;
  padding: 4px;
  width: 54px;
  font: bold 11px/1 Consolas, monospace;
  color: var(--mp-aqua-deep);
  background: var(--mp-aqua-ice);
  border: 1px solid var(--mp-aqua-metal);
  border-radius: 7px;
}
.meter {
  height: 5px;
  background: var(--mp-aqua-metal);
  mask: repeating-linear-gradient(90deg, var(--mp-aqua-deep) 0 3px, transparent 3px 4px);
}
.meter i { display: block; height: 100%; background: var(--mp-aqua-blue); }
.extras {
  background: var(--mp-aqua-shine);
  border-radius: 20px;
  box-shadow: inset 0 1px 3px var(--mp-aqua-edge), 0 1px var(--mp-aqua-ice);
}
.extras:empty { display: none; }
.aqua p { margin: 4px 0 0; font-size: 12px; color: var(--mp-danger); }

@container (max-width: 580px) {
  .shell { grid-template-columns: 100px minmax(0, 1fr) 108px; padding-inline: 10px; }
  .left :deep(.mp-controls) { gap: 3px; }
  .left :deep(.mp-controls button), .volume button:not(.level) { width: 25px; height: 25px; }
  .left :deep(.mp-controls .mp-play) { width: 34px; height: 34px; }
  .left :deep(svg) { width: 17px; }
  .art { display: none; }
  .lcd { padding-inline: 16px; }
  .volume { gap: 3px; }
  .level { width: 44px; font-size: 10px; padding: 4px 1px; }
  .extras :deep(.feature-btn) { width: 27px; height: 32px; }
}
@container (max-width: 390px) {
  .shell { grid-template-columns: 1fr 1fr; height: auto; border-radius: 40px; row-gap: 6px; }
  .rim { grid-row: 1; grid-column: span 2; }
  .mark { display: none; }
  .volume { gap: 6px; }
}
</style>
