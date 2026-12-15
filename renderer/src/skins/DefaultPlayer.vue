<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRefs, watch } from 'vue'
import { formatTimecode } from '@/lib/format'
import { clamp01 } from '@/playback/levels'
import CoverImage from '@/components/CoverImage.vue'
import FeatureSlot from '@/components/FeatureSlot.vue'
import PlayerTransport from './PlayerTransport.vue'
import type { SkinPlayer } from './usePlayer'

const props = defineProps<{ player: SkinPlayer }>()
const { playing, duration, hasDuration, buffered, cover, displayTitle, displayArtist,
  loading, errorMessage } = toRefs(props.player)
const { seekTo } = props.player
const progressEl = ref<HTMLElement | null>(null)
const dragging = ref(false)
const dragRatio = ref(0)
// 拖动中换源时终止预览，松手不能把上一首的比例带到下一首。
watch(hasDuration, available => {
  if (!available) dragging.value = false
}, { flush: 'sync' })
const currentTime = computed(() => dragging.value ? dragRatio.value * duration.value : props.player.currentTime)

/** 封面（缓存 + 原始地址）两次都没加载出来：退回音符占位，别留破图 */
const coverFailed = ref(false)
watch(cover, () => { coverFailed.value = false })

/** 拖动中显示手指位置，松手后跟随播放进度 */
const playedRatio = computed(() => {
  if (dragging.value) return dragRatio.value
  if (!hasDuration.value) return 0
  return clamp01(currentTime.value / duration.value)
})

const fillStyle = computed(() => ({ width: `${(playedRatio.value * 100).toFixed(3)}%` }))
// 圆点圆心就是播放比例位置（和填充线末端对齐）
const thumbStyle = computed(() => ({ left: `${(playedRatio.value * 100).toFixed(3)}%` }))

/**
 * 已缓冲区间（只画不参与交互）。控制器没声明 buffered 能力（如 iframe 实现）或
 * 时长未知时返回空数组，UI 自然退化为「只有一条进度线」。
 */
const bufferedSegments = computed(() => {
  if (!hasDuration.value) return []
  return buffered.value
    .filter(([, end]) => end > 0)
    .map(([start, end]) => {
      const from = clamp01(start / duration.value)
      const to = clamp01(end / duration.value)
      return {
        left: `${(from * 100).toFixed(3)}%`,
        width: `${(Math.max(to - from, 0) * 100).toFixed(3)}%`,
      }
    })
})

// 圆点两侧的时间标签做成一组跟着圆点走：红＝已播放（数字），灰＝总时长（数字）。
// 半宽用 ResizeObserver 实测，两端按真实宽度夹紧，贴边时不会多缩也不会溢出。
const timeGroupEl = ref<HTMLElement | null>(null)
const timeGroupHalf = ref(52)

const timeGroupStyle = computed(() => ({
  left: `clamp(${timeGroupHalf.value}px, ${(playedRatio.value * 100).toFixed(3)}%, calc(100% - ${timeGroupHalf.value}px))`,
}))

/** 进度条宽度（实测），用于判断竖标被夹住、跟不上圆点的距离 */
const progressWidth = ref(0)

/**
 * 脱开程度 0~1：0 = 竖标正好压在圆点上；1 = 已经被夹到端点。
 * 被夹住期间竖标会「变灰 + 变短」，说明它此刻不代表圆点位置。
 */
const tickDetach = computed(() => {
  const width = progressWidth.value
  const half = timeGroupHalf.value
  if (!width || !half) return 0

  const desired = playedRatio.value * width
  const actual = Math.min(Math.max(desired, half), width - half)
  return Math.min(1, Math.abs(desired - actual) / half)
})

/**
 * 右侧「总时长」的颜色：随整首歌的播放进度从灰渐变到红。
 * 0% 时是灰（--mp-dim），100% 时是主题红（--mp-accent）。
 */
const totalLabelStyle = computed(() => {
  const percent = Math.round(playedRatio.value * 100)
  return {
    color:
      percent >= 100
        ? 'var(--mp-accent)'
        : `color-mix(in srgb, var(--mp-accent) ${percent}%, var(--mp-dim))`,
  }
})

const tickStyle = computed(() => {
  const detach = tickDetach.value
  const width = progressWidth.value
  const half = timeGroupHalf.value
  const desired = playedRatio.value * width

  // 变灰只在「左端」发生；右端保持主题红，只做变短（结尾完全不变色）
  const atRightEnd = width > 0 && desired > width - half
  const colorDetach = atRightEnd ? 0 : detach

  // 长度：默认保持「短」；只有当点与竖线的距离到达阈值（十分靠近）时才切到全长，
  // 切换瞬间由 CSS transition 播放这一段变化动画；离开阈值同样动画回到短。
  const NEAR = 0 // 脱开程度 < 0.2（约 7px 内）算到达阈值
  const atThreshold = detach <= NEAR
  const keep = atThreshold ? 1 : 0.4 // 到达阈值 → 全长, 否则 → 短

  const accentPercent = Math.round((1 - colorDetach) * 100)

  return {
    height: `calc(var(--mp-tick-h) * ${keep.toFixed(3)})`,
    background:
      accentPercent >= 100
        ? 'var(--mp-accent)'
        : `color-mix(in srgb, var(--mp-accent) ${accentPercent}%, var(--mp-dim))`,
  }
})

function seekByRatio(ratio: number): void {
  seekTo(clamp01(ratio) * duration.value)
}

/* ---------- 进度条交互 ---------- */

function ratioFromPointer(event: PointerEvent): number {
  const el = progressEl.value
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  return clamp01((event.clientX - rect.left) / rect.width)
}

function onProgressPointerDown(event: PointerEvent): void {
  if (!hasDuration.value) return
  dragging.value = true
  dragRatio.value = ratioFromPointer(event)
  safePointerCapture(event.currentTarget, event.pointerId, true)
  seekByRatio(dragRatio.value)
}

function onProgressPointerMove(event: PointerEvent): void {
  if (!dragging.value) return
  dragRatio.value = ratioFromPointer(event)
  seekByRatio(dragRatio.value)
}

function onProgressPointerUp(event: PointerEvent): void {
  if (!dragging.value) return
  dragging.value = false
  seekByRatio(dragRatio.value)
  safePointerCapture(event.currentTarget, event.pointerId, false)
}

/** 合成事件或已释放的指针会抛 NotFoundError，不能让它打断 seek */
function safePointerCapture(target: EventTarget | null, pointerId: number, capture: boolean): void {
  const el = target as HTMLElement | null
  if (!el) return
  try {
    if (capture) el.setPointerCapture(pointerId)
    else el.releasePointerCapture(pointerId)
  } catch {
    // 忽略：不影响拖动逻辑本身
  }
}

function onProgressKeydown(event: KeyboardEvent): void {
  if (!hasDuration.value) return
  const step = event.shiftKey ? 15 : 5
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      event.preventDefault()
      seekTo(currentTime.value - step)
      break
    case 'ArrowRight':
    case 'ArrowUp':
      event.preventDefault()
      seekTo(currentTime.value + step)
      break
    case 'Home':
      event.preventDefault()
      seekTo(0)
      break
    case 'End':
      event.preventDefault()
      seekTo(duration.value)
      break
    default:
      break
  }
}

/** 实测时间标签组宽度，供两端夹紧使用 */
let timeGroupObserver: ResizeObserver | null = null

onMounted(() => {
  const group = timeGroupEl.value
  const bar = progressEl.value
  if ((!group && !bar) || typeof ResizeObserver === 'undefined') return

  timeGroupObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const width = entry.contentRect.width
      if (width <= 0) continue
      if (entry.target === bar) progressWidth.value = width
      else timeGroupHalf.value = width / 2
    }
  })

  if (bar) timeGroupObserver.observe(bar)
  if (group) timeGroupObserver.observe(group)
})

onBeforeUnmount(() => {
  timeGroupObserver?.disconnect()
  timeGroupObserver = null
})
</script>

<template>
  <div class="mp-player" data-desktop-surface :class="{ 'is-dragging': dragging, 'is-playing': playing }">
    <!-- 进度线；接触时圆点两侧浮出时间：左边红色＝已播放，右边灰色＝总时长 -->
    <div
      ref="progressEl"
      class="mp-progress"
      role="slider"
      tabindex="0"
      :aria-label="`播放进度 ${formatTimecode(currentTime)} / ${formatTimecode(duration)}`"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(duration)"
      :aria-valuenow="Math.round(currentTime)"
      :aria-valuetext="`${formatTimecode(currentTime)} / ${formatTimecode(duration)}`"
      :aria-disabled="!hasDuration"
      @pointerdown="onProgressPointerDown"
      @pointermove="onProgressPointerMove"
      @pointerup="onProgressPointerUp"
      @pointercancel="onProgressPointerUp"
      @keydown="onProgressKeydown"
    >
      <span ref="timeGroupEl" class="mp-time-group" :style="timeGroupStyle" aria-hidden="true">
        <span class="mp-time mp-time-played">{{ formatTimecode(currentTime) }}</span>
        <span class="mp-time-gap" :style="tickStyle" />
        <span class="mp-time mp-time-total" :style="totalLabelStyle">{{ formatTimecode(duration) }}</span>
      </span>

      <div class="mp-progress-track">
        <div
          v-for="(segment, index) in bufferedSegments"
          :key="index"
          class="mp-progress-buffered"
          :style="segment"
        />
        <div class="mp-progress-fill" :style="fillStyle" />
        <div v-if="loading" class="mp-progress-loading" />
      </div>
      <span class="mp-progress-thumb" :style="thumbStyle" />
    </div>

    <div class="mp-body">
      <!-- 封面 + 标题/歌手 -->
      <div class="mp-meta">
        <div class="mp-cover">
          <CoverImage v-if="cover && !coverFailed" :src="cover" :alt="displayTitle" @error="coverFailed = true" />
          <span v-else class="mp-cover-fallback" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24">
              <path
                fill="currentColor"
                d="M20 4.2c0-.6-.5-1-1-1-.1 0-.3 0-.4.1l-9 2.7c-.4.1-.6.5-.6.9v8.3a3.4 3.4 0 1 0 1.6 2.9V9.1l7.8-2.3v5.6a3.4 3.4 0 1 0 1.6 2.9V4.2Z"
              />
            </svg>
          </span>
        </div>
        <div class="mp-text">
          <p class="mp-title" :title="displayTitle">{{ displayTitle }}</p>
          <p v-if="displayArtist" class="mp-artist" :title="displayArtist">{{ displayArtist }}</p>
        </div>
      </div>

      <PlayerTransport :player="player" />

      <!-- 播放模式等扩展位：播放条把「播放模式」图标按钮放在这里（组件本身不依赖列表数据） -->
      <slot name="mode"><FeatureSlot name="mode" /></slot>

      <FeatureSlot name="volume" />

      <div v-if="player.transport || $slots.actions" class="player-actions">
        <slot name="actions">
          <FeatureSlot name="search" />
          <FeatureSlot name="queue" />
          <FeatureSlot name="more" />
        </slot>
      </div>
    </div>

    <p v-if="errorMessage" class="mp-error">{{ errorMessage }}</p>
  </div>
</template>

<style scoped>
.mp-player {
  container-type: inline-size;
  /* 配色继承 styles/main.css 中的共享主题，也可在实例上覆盖。 */
  /* 已缓冲但未播放的那一段颜色 */
  --mp-buffered: color-mix(in srgb, var(--mp-accent) 32%, var(--mp-track));

  /* 进度条几何：--mp-track-h 线粗，--mp-thumb-size 圆点直径，
     --mp-progress-hit 点击/拖拽热区高度（只管手感不影响视觉）；
     hover 变粗用 scaleY，不改布局高度，圆点不会跳。 */
  --mp-track-h: 5px;
  --mp-thumb-size: 12px;
  --mp-progress-hit: 20px;
  /* 圆点上方那根红色竖标（垂直于进度条）：粗细 / 长度都在这改 */
  --mp-tick-w: 2px;
  --mp-tick-h: 23px;

  position: relative;
  display: block;
  padding: 10px 22px 12px;
  background: var(--mp-bg);
  border: 0;
  /* 顶部两角直角，底部圆角 */
  border-radius: 0 0 14px 14px;
  box-shadow: var(--mp-shadow);
  color: var(--mp-text);
  user-select: none;
}

/* 圆点两侧的时间：整组贴着圆点，浮在卡片上沿之外，接触时才淡入。
   中间那根红色竖线垂直于进度条、正对圆点，左边红字＝已播放时长，右边灰字＝总时长。 */
.mp-time-group {
  position: absolute;
  bottom: 100%;
  display: flex;
  align-items: flex-end;
  transform: translateX(-50%);
  opacity: 0;
  transition: opacity 0.15s ease;
  pointer-events: none;
  white-space: nowrap;
}

.mp-time {
  /* 文字离进度线留一点空，竖线则一路伸到线上 */
  padding-bottom: 5px;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}

/* 正对圆点的红色竖标：垂直于进度条，尺寸用 CSS 变量调；
   跟不上圆点（被夹住）时会变灰、变短，颜色和长度都带过渡 */
.mp-time-gap {
  flex: 0 0 auto;
  width: var(--mp-tick-w);
  height: var(--mp-tick-h);
  margin: 0 8px;
  border-radius: 1px;
  background: var(--mp-accent);
  transition: height 0.18s ease, background-color 0.18s ease;
}

.mp-time-played {
  color: var(--mp-accent);
  font-weight: 700;
}

.mp-time-total {
  /* 颜色由播放进度决定（totalLabelStyle），这里只给兜底色和顺滑过渡 */
  color: var(--mp-dim);
  font-weight: 700;
  transition: color 0.25s linear;
}

.mp-progress:hover .mp-time-group,
.mp-progress:focus-visible .mp-time-group,
.mp-player.is-dragging .mp-time-group {
  opacity: 1;
}

.mp-progress {
  /* 绝对定位贴着卡片上沿：线本身就在最上边缘，时间标签则浮到卡片外面 */
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--mp-progress-hit);
  cursor: pointer;
  touch-action: none;
  outline: none;
}

.mp-progress[aria-disabled='true'] {
  cursor: default;
}

.mp-progress[aria-disabled='true'] :is(.mp-time-group, .mp-progress-thumb) {
  visibility: hidden;
}

.mp-progress-track {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: var(--mp-track-h);
  border-radius: 999px;
  overflow: hidden;
  /* 未播放部分是灰色轨道 */
  background: var(--mp-track);
  /* 变粗只向下长，不会浮到卡片上沿之外 */
  transform-origin: center top;
  transition: transform 0.15s ease;
}

.mp-progress:hover .mp-progress-track,
.mp-progress:focus-visible .mp-progress-track,
.mp-player.is-dragging .mp-progress-track {
  transform: scaleY(1.35);
}

.mp-progress-fill {
  /* 已播放层要盖住绝对定位的缓冲区间，保持圆点左侧为主题红。 */
  position: relative;
  z-index: 1;
  height: 100%;
  background: var(--mp-accent);
  border-radius: inherit;
}

/* 已缓冲但未播放的区间（流式播放时才出现） */
.mp-progress-buffered {
  position: absolute;
  top: 0;
  height: 100%;
  background: var(--mp-buffered);
}

/* 缓冲中：一条扫过的浅色高光 */
.mp-progress-loading {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 100%;
  background: linear-gradient(
    90deg,
    transparent 0%,
    color-mix(in srgb, var(--mp-bg) 75%, transparent) 50%,
    transparent 100%
  );
  animation: mp-loading 1.1s ease-in-out infinite;
  pointer-events: none;
}

@keyframes mp-loading {
  from {
    transform: translateX(-100%);
  }
  to {
    transform: translateX(100%);
  }
}

.mp-progress-thumb {
  position: absolute;
  top: calc(var(--mp-track-h) / 2);
  left: 0;
  width: var(--mp-thumb-size);
  height: var(--mp-thumb-size);
  border-radius: 50%;
  background: var(--mp-bg);
  border: 2px solid var(--mp-accent);
  box-shadow: var(--mp-shadow-sm);
  transform: translate(-50%, -50%);
  opacity: 0;
  transition: opacity 0.15s ease;
  pointer-events: none;
}

.mp-progress:hover .mp-progress-thumb,
.mp-progress:focus-visible .mp-progress-thumb,
.mp-player.is-dragging .mp-progress-thumb {
  opacity: 1;
}

.player-actions { display: flex; align-items: center; gap: 2px; flex: none; }

.mp-body {
  display: flex;
  align-items: center;
  gap: 18px;
  padding-top: 2px;
}

.mp-meta {
  display: flex;
  align-items: center;
  gap: 14px;
  flex: 1 1 0;
  min-width: 0;
}

.mp-cover {
  flex: 0 0 auto;
  width: 56px;
  height: 56px;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-radius: 50%;
  background: var(--mp-text);
  color: var(--mp-bg);
  box-shadow:
    0 0 0 3px var(--mp-bg),
    0 0 0 4px color-mix(in srgb, var(--mp-text) 14%, transparent);
}

.mp-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.mp-cover-fallback {
  display: grid;
  place-items: center;
  opacity: 0.85;
}

.mp-player.is-playing .mp-cover img {
  animation: mp-spin 14s linear infinite;
}

.mp-text {
  min-width: 0;
}

.mp-title {
  color: var(--mp-skin-title, inherit);
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mp-artist {
  margin: 3px 0 0;
  font-size: 13px;
  line-height: 1.3;
  color: var(--mp-skin-artist, var(--mp-photo-artist, var(--mp-dim)));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.desktop .mp-player { border-radius: 14px; }
.desktop .mp-progress { left: 13px; right: 13px; }
.desktop .mp-time-group { bottom: auto; top: 4px; z-index: 4; background: var(--mp-bg); border-radius: 8px; }
.desktop .mp-time { padding: 4px; }
.mp-error {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--mp-danger);
}

@keyframes mp-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 720px) {
  .mp-player {
    padding: 12px 14px 10px;
  }

  .mp-body {
    gap: 10px;
  }

  .mp-cover {
    width: 46px;
    height: 46px;
  }
}

@container (max-width: 640px) {
  .mp-body { gap: 6px; }
  .mp-meta { gap: 8px; }
  .mp-cover { width: 40px; height: 40px; }
  .mp-body :deep(.mp-volume) { flex: 0 1 110px; }
}
@container (max-width: 540px) {
  .mp-body { flex-wrap: wrap; justify-content: space-between; }
  .mp-meta { order: -2; flex-basis: calc(100% - 125px); }
  .player-actions { order: -1; }
  .mp-body :deep(.mp-volume) { flex: 1; }
}
</style>
