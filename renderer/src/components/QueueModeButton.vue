<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { usePlaylistStore } from '@/stores/playlist'
import type { PlaybackMode } from '@/playlist/playlist'

/**
 * 播放模式按钮（播放条里、上一首/下一首右边）：图标表示当前模式，点一下切到下一个。
 * 顺序播放 → 列表循环 → 单曲循环 → 随机播放 → 顺序播放，切完浮出一下模式名，
 * 只看图标猜不出来时也知道现在是哪个。样式和音量的图标按钮一致（配色只走 --mp-*）。
 */
const playlist = usePlaylistStore()

const MODES: readonly { mode: PlaybackMode; label: string }[] = [
  { mode: 'sequential', label: '顺序播放' },
  { mode: 'repeat-all', label: '列表循环' },
  { mode: 'repeat-one', label: '单曲循环' },
  { mode: 'shuffle', label: '随机播放' },
]

const current = computed(() => MODES.find((entry) => entry.mode === playlist.state.mode) ?? MODES[0]!)
const title = computed(() => `播放模式：${current.value.label}（点击切换）`)

/** 切换后浮出的模式名；空串表示不显示 */
const hint = ref('')
let hintTimer: number | undefined

function cycle(): void {
  const index = MODES.findIndex((entry) => entry.mode === current.value.mode)
  const next = MODES[(index + 1) % MODES.length]!
  playlist.setMode(next.mode)
  hint.value = next.label
  window.clearTimeout(hintTimer)
  hintTimer = window.setTimeout(() => { hint.value = '' }, 1200)
}

onBeforeUnmount(() => window.clearTimeout(hintTimer))
</script>

<template>
  <button
    class="mode-btn"
    type="button"
    :aria-label="title"
    :title="title"
    @click="cycle"
  >
    <!-- 顺序播放：从上往下依次播 -->
    <svg v-if="current.mode === 'sequential'" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 6.5h9M4 12h9M4 17.5h6" />
        <path d="M17.5 6.5v10.3" />
        <path d="m15 14.4 2.5 2.5 2.5-2.5" />
      </g>
    </svg>

    <!-- 列表循环：首尾相接的循环箭头 -->
    <svg v-else-if="current.mode === 'repeat-all'" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4.5 10.5V9a3 3 0 0 1 3-3h11" />
        <path d="m15.6 2.9 3 3-3 3" />
        <path d="M19.5 13.5V15a3 3 0 0 1-3 3h-11" />
        <path d="m8.4 21.1-3-3 3-3" />
      </g>
    </svg>

    <!-- 单曲循环：循环箭头中间一个 1 -->
    <svg v-else-if="current.mode === 'repeat-one'" viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4.5 10.5V9a3 3 0 0 1 3-3h11" />
        <path d="m15.6 2.9 3 3-3 3" />
        <path d="M19.5 13.5V15a3 3 0 0 1-3 3h-11" />
        <path d="m8.4 21.1-3-3 3-3" />
        <path d="m11.3 10.4 1.7-1.2v5.4" />
      </g>
    </svg>

    <!-- 随机播放：交叉的两支箭头 -->
    <svg v-else viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15.5 4H20v4.5" />
        <path d="M4 20 20 4" />
        <path d="M20 15.5V20h-4.5" />
        <path d="m14.5 14.5 5.5 5.5" />
        <path d="M4 4l5 5" />
      </g>
    </svg>

    <span v-if="hint" class="mode-hint" role="status">{{ hint }}</span>
  </button>
</template>

<style scoped>
.mode-btn {
  position: relative;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--mp-text);
  cursor: pointer;
  transition: background 0.12s ease;
}

.mode-btn:hover { background: var(--mp-hover); }

.mode-btn:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: 2px;
}

.mode-btn svg { display: block; width: 20px; height: 20px; }

/* 切换后浮在按钮下方一秒的模式名（不用 title 提示，触屏 / 不悬停也看得到） */
.mode-hint {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--mp-text);
  color: var(--mp-bg);
  font-size: 11px;
  line-height: 1.5;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: var(--mp-shadow-sm);
}
</style>
