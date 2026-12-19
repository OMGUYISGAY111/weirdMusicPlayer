<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { createMediaElementController } from '@/playback/mediaElementController'
import { createDemoTone } from '@/playback/demoTone'
import { SEEK_SECONDS, clamp01 } from '@/playback/levels'
import { usePlayer } from '@/skins/usePlayer'
import { useProgress } from '@/skins/useProgress'
import { formatTimecode } from '@/lib/format'

const controller = createMediaElementController()
const demo = createDemoTone()
const source = reactive({ file: demo, title: 'Prism Arpeggio' })
const player = usePlayer(controller, source, () => {})
const { ratio, seek, time } = useProgress(player)
const input = ref<HTMLInputElement>()
const bench = ref<HTMLElement>()
const needle = ref<SVGLineElement>()
const width = ref(1000)
const expanded = ref(false)
const irisForm = computed(() => expanded.value ? 'open' : player.playing ? 'play' : 'rest')
const sleeping = computed(() => irisForm.value === 'rest')
const magnification = computed(() => Math.min(1.2, width.value / 1002))
const pull = ref<number>()
const travel = computed(() => pull.value ?? Number(expanded.value))
const aperture = computed(() => player.playing ? 1 : clamp01(travel.value * 2))
let grip: { id: number; y: number; start: number } | undefined
// 机身以中心定位，拨片的屏幕行程要扣除机身向上移动的半个高度增量。
const lift = 142
const stroke = 168
function grab(event: PointerEvent) {
  if (event.button || !event.isPrimary || grip) return
  const button = event.currentTarget as HTMLElement
  button.setPointerCapture(event.pointerId)
  grip = { id: event.pointerId, y: event.clientY, start: travel.value }
}
function slide(event: PointerEvent) {
  if (grip?.id !== event.pointerId) return
  const dy = event.clientY - grip.y
  if (pull.value === undefined && Math.abs(dy) < 4) return
  pull.value = clamp01(grip.start + dy / ((stroke - lift / 2) * magnification.value))
}
function release(event: PointerEvent) {
  if (grip?.id !== event.pointerId) return
  if (event.type === 'pointerup') expanded.value = pull.value === undefined ? !expanded.value : pull.value >= .5
  pull.value = undefined
  grip = undefined
}
const observer = new ResizeObserver(([entry]) => { width.value = entry!.contentRect.width })
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

function load(file: File) {
  source.file = file
  source.title = file === demo ? 'Prism Arpeggio' : ''
  controller.element!.loop = file === demo
  controller.load({ file })
}
function pick(event: Event) {
  const el = event.target as HTMLInputElement
  const file = el.files?.[0]
  if (file) load(file)
  el.value = ''
}
function rest() {
  expanded.value = false
  player.pause()
}
function listen() {
  expanded.value = false
  if (!player.playing) void player.play()
}

let disconnect: (() => void) | undefined
onMounted(() => {
  observer.observe(bench.value!)
  load(demo)
  // 指针独立更新，避免每次采样重绘整个机身。
  disconnect = player.music?.(levels => {
    const power = reduced.matches ? 0 : (levels?.energy ?? 0) * player.effectiveVolume
    if (needle.value) needle.value.style.transform = 'rotate(' + (-46 + 92 * clamp01(power * 1.8)) + 'deg)'
  })
})
onBeforeUnmount(() => {
  observer.disconnect()
  disconnect?.()
  controller.dispose()
})
</script>

<template>
  <main>
    <header>
      <h1><i></i>IRIS <small>01</small></h1>
      <b>鸢尾机械播放器</b>
      <input ref="input" type="file" accept="audio/*" hidden @change="pick">
      <button v-if="source.file !== demo" class="demo" @click="load(demo)">恢复试听</button>
      <button class="file" @click="input?.click()">
        <svg viewBox="0 0 24 24"><path d="M2 18V5h7l3 3h9v3M2 19l3-8h18l-3 8Z"/></svg>打开音频
      </button>
    </header>

    <section ref="bench" class="bench" aria-label="机械播放器">
      <div class="machine" :data-form="irisForm" :data-running="player.playing" :class="{ dragging: pull !== undefined }"
        :style="{ width: (340 + 480 * aperture + 140 * travel) + 'px', height: (340 + lift * travel) + 'px',
          '--mp-travel': travel, '--mp-aperture': aperture, transform: 'translate(-50%, -50%) scale(' + magnification + ')' }">
        <div class="sled" :inert="!expanded || pull !== undefined">
          <div class="post"></div><div class="post"></div>
          <div class="console">
            <i class="bolt"></i>
            <button v-for="dir in [-1, 1]" :key="dir" class="jog" :disabled="!player.hasDuration"
              :aria-label="(dir < 0 ? '后退' : '前进') + SEEK_SECONDS + ' 秒'"
              @click="player.seekTo(player.currentTime + dir * SEEK_SECONDS)">
              <svg viewBox="0 0 32 32" :style="{ scale: dir < 0 ? '-1 1' : '1' }">
                <path d="M24 9a11 11 0 1 0 2 12M24 3v7h-7"/>
              </svg>{{ SEEK_SECONDS }}
            </button>
            <label class="seek">POSITION <output>{{ time }}</output>
              <input type="range" min="0" :max="player.duration" step=".01" :value="player.currentTime"
                aria-label="播放进度" :disabled="!player.hasDuration" @input="seek">
            </label>
            <button class="mute" :aria-label="player.muteLabel" :title="player.muteLabel" @click="player.toggleMute">
              <svg viewBox="0 0 24 24">
                <path d="M3 9h4l6-5v16l-6-5H3Z" fill="currentColor"/>
                <path :d="player.silent ? 'M17 10l5 5m0-5-5 5' : 'M16 8q4 4 0 8m3-11q7 7 0 14'"/>
              </svg>
            </button>
            <label class="volume">VOLUME <output>{{ Math.round(player.effectiveVolume * 100) }}</output>
              <input type="range" min="0" max="1" step=".01" :value="player.effectiveVolume"
                aria-label="音量" @input="player.setVolume(($event.target as HTMLInputElement).valueAsNumber)">
            </label>
            <i class="bolt"></i>
          </div>
        </div>

        <div class="body" :inert="sleeping">
          <div class="screen">
            <div class="label"><i></i> {{ player.playing ? 'ON AIR' : 'PAUSE' }} <span>{{ source.file === demo ? 'DEMO' : 'FILE' }}</span></div>
            <strong :title="player.displayTitle">{{ player.displayTitle }}</strong>
            <div class="clock">{{ formatTimecode(player.currentTime) }} <small>/ {{ formatTimecode(player.duration) }}</small></div>
            <div class="bar"><i :style="{ transform: 'scaleX(' + ratio + ')' }"></i></div>
          </div>
          <div class="meter">
            <svg viewBox="0 0 200 116" aria-label="输出电平">
              <path d="M19 65Q100 -5 181 65" stroke-width="2"/>
              <path d="M148 42Q168 53 181 65" class="hot" stroke-width="4"/>
              <g v-for="n in 41" :key="n" :transform="'rotate(' + (n-21)*2.05 + ' 100 152)'">
                <path :d="n%5===1 ? 'M100 19V29' : 'M100 24V29'" :class="{ hot: n > 32 }"/>
              </g>
              <text x="30" y="78">0</text><text x="63" y="58">2</text><text x="97" y="53">4</text>
              <text x="133" y="58">6</text><text x="165" y="78">8</text>
              <text class="level" x="75" y="90">LEVEL</text>
              <line ref="needle" class="needle" x1="100" y1="152" x2="100" y2="18"/>
              <circle cx="100" cy="121" r="16" fill="currentColor"/>
            </svg>
          </div>
          <div v-for="end in ['left','right']" :key="end" class="vent" :class="end"></div>
        </div>

        <div class="hub">
          <div class="rim"></div>
          <svg class="dial" viewBox="0 0 340 340" aria-hidden="true">
            <defs>
              <path id="legend" d="M28 170 A142 142 0 0 1 312 170"/>
              <linearGradient id="steel" x1=".25" y1="0" x2=".7" y2="1">
                <stop stop-color="#717775"/><stop offset=".38" stop-color="#41474a"/><stop offset="1" stop-color="#101316"/>
              </linearGradient>
            </defs>
            <text><textPath href="#legend" startOffset="50%" text-anchor="middle">I R I S   /   M O D E L   0 1</textPath></text>
            <path class="marker" d="M165 35h10l-5 7Z"/>
            <circle class="elapsed" cx="170" cy="170" r="124" pathLength="1" :stroke-dasharray="ratio + ' 1'" transform="rotate(-90 170 170)"/>
            <path v-for="n in 120" :key="n" :transform="'rotate(' + n*3 + ' 170 170)'"
              :d="n%5===0 ? 'M170 50V59' : 'M170 50V54'" :class="{ lit: n <= ratio*120 }"/>
          </svg>
          <i v-for="n in 4" :key="n" class="bolt" :style="{ transform: 'rotate(' + (n*90+45) + 'deg) translateY(-145px)' }"></i>
          <div class="glass">
            <div class="platter"></div>
            <svg viewBox="-108 -108 216 216" class="aperture" aria-hidden="true">
              <g v-for="n in 10" :key="n" :transform="'rotate(' + n*36 + ')'">
                <path class="blade" d="M-6 0 Q60 -40 150 -12 L151 106 Q79 4 -6 7Z"/>
              </g>
            </svg>
          </div>
          <button class="power" :aria-label="player.playing ? '暂停' : '播放'" @click="player.toggle">
            <svg viewBox="0 0 32 32"><path :d="player.playing ? 'M7 5h6v22H7zm12 0h6v22h-6z' : 'M9 4l19 12L9 28Z'"/></svg>
          </button>
        </div>
        <button class="latch" :style="{ top: 300 + stroke * travel + 'px' }"
          :aria-label="expanded ? '收起控制台' : '展开控制台'" :aria-expanded="expanded"
          @pointerdown="grab" @pointermove="slide" @pointerup="release" @pointercancel="release" @lostpointercapture="release"
          @click="!$event.detail && (expanded = !expanded)">
          <svg viewBox="0 0 24 24"><path d="m5 10 7 6 7-6"/></svg>
        </button>
      </div>
    </section>

    <footer>
      <nav aria-label="选择形态">
        <button :aria-pressed="sleeping" @click="rest"><i>01</i>休眠</button>
        <button :aria-pressed="irisForm === 'play'" @click="listen"><i>02</i>播放</button>
        <button :aria-pressed="expanded" @click="expanded = true"><i>03</i>完全展开</button>
      </nav>
      <p role="status">{{ player.errorMessage || (expanded ? '控制台已解锁 · 可拖动进度和音量' :
        sleeping ? '按下中央播放键唤醒 · ' + player.displayTitle : '下拉圆盘底部的拨片，展开控制台') }}</p>
    </footer>
  </main>
</template>

<style src="./iris.css"></style>
