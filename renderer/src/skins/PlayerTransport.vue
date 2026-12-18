<script setup lang="ts">
import type { SkinPlayer } from './usePlayer'
import ButtonArtwork from '@/skins/ButtonArtwork.vue'
defineProps<{ player: SkinPlayer; part?: 'previous' | 'play' | 'next' }>()
</script>

<template>
  <div class="mp-controls">
    <button
      v-if="player.transport && (!part || part === 'previous')"
      :data-part="part ? undefined : 'previous'"
      class="mp-icon-btn mp-skip"
      type="button"
      :disabled="!player.canPrevious"
      aria-label="上一首"
      title="上一首"
      @click="player.previous()"
    >
      <ButtonArtwork name="previous">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="4.7" y="5" width="2.8" height="14" rx="1.4" />
          <path d="M19.4 5.8v12.4L9.5 12l9.9-6.2Z" />
        </svg>
      </ButtonArtwork>
    </button>
    <button
      v-if="!part || part === 'play'"
      :data-part="part ? undefined : 'play'"
      class="mp-play"
      type="button"
      :disabled="!player.canPlay"
      :aria-label="player.canPause ? '暂停' : '播放'"
      :title="player.canPause ? '暂停' : '播放'"
      @click="player.onPlayButton"
    >
      <ButtonArtwork :name="player.canPause ? 'pause' : 'play'">
        <svg v-if="player.canPause" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="6.6" y="5" width="4" height="14" rx="1.6" fill="currentColor" />
          <rect x="13.4" y="5" width="4" height="14" rx="1.6" fill="currentColor" />
        </svg>
        <svg v-else viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            fill="currentColor"
            d="M8.6 5.4c0-.9 1-1.4 1.7-.9l9 6.1c.7.4.7 1.4 0 1.8l-9 6.1c-.7.5-1.7 0-1.7-.9V5.4Z"
          />
        </svg>
      </ButtonArtwork>
    </button>
    <button
      v-if="player.transport && (!part || part === 'next')"
      :data-part="part ? undefined : 'next'"
      class="mp-icon-btn mp-skip"
      type="button"
      :disabled="!player.canNext"
      aria-label="下一首"
      title="下一首"
      @click="player.next()"
    >
      <ButtonArtwork name="next">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <rect x="16.5" y="5" width="2.8" height="14" rx="1.4" />
          <path d="M4.6 5.8v12.4L14.5 12 4.6 5.8Z" />
        </svg>
      </ButtonArtwork>
    </button>
  </div>
</template>

<style scoped>
.mp-controls {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 播放按钮和两侧的上一首 / 下一首之间留一点空（视觉上约 10px，见下图） */
  gap: 6px;
}

/* 上一首 / 下一首：形状是「竖条 + 三角」，和设计稿一致；颜色跟随文字色 */
.mp-skip svg {
  fill: currentColor;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linejoin: round;
}

.mp-play {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: var(--mp-play-bg, var(--mp-accent));
  color: var(--mp-skin-icon, var(--mp-on-accent));
  cursor: pointer;
  box-shadow: 0 8px 20px var(--mp-accent-glow);
  transition: transform 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease;
}

.mp-play:hover:not(:disabled) {
  transform: scale(1.05);
  box-shadow: 0 10px 24px color-mix(in srgb, var(--mp-accent) 42%, transparent);
}

.mp-play:active:not(:disabled) {
  transform: scale(0.97);
}

.mp-play:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: 3px;
}

.mp-play:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  box-shadow: none;
}

@media (max-width: 720px) {
  .mp-play {
    width: 46px;
    height: 46px;
  }
}
</style>
