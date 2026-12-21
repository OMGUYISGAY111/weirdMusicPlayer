<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import CoverImage from '@/components/CoverImage.vue'
import { ROW_FIELDS, type QueueRows, type RowTrack } from '@/skins/queueRows'
import type { SkinPlayer } from '@/skins/usePlayer'
import { cssState, CSS_STATES } from '@/skins/skinCss'

const props = defineProps<{
  config: QueueRows; tracks: readonly RowTrack[]; currentId: string | null; player: SkinPlayer; preview?: boolean; badge: string
}>()
const emit = defineEmits<{ pick: [id: string, event: MouseEvent] }>()
const demo: RowTrack[] = [
  { id: 'a', title: '沿海公路', artist: '晚风电台' },
  { id: 'b', title: '雨后的车站', artist: '林间列车' },
  { id: 'c', title: '夜航' },
]
const tracks = computed(() => props.preview ? demo : props.tracks)
const current = computed(() => props.preview ? demo[0].id : props.currentId)
const double = computed(() => props.config.action === 'double')
const pending = ref<string>()
const selected = computed(() => double.value ? (props.preview ? demo[1].id : pending.value) : undefined)
watch([current, double], () => { pending.value = undefined })
watch(tracks, items => {
  if (pending.value && !items.some(item => item.id === pending.value)) pending.value = undefined
})

function click(event: MouseEvent, id: string) {
  if (props.preview) return
  // 键盘触发的原生按钮 click 没有点击次数，直接执行选曲。
  if (double.value && event.detail) {
    pending.value = id
    return
  }
  activate(id, event)
}
function activate(id: string, event: MouseEvent) {
  if (props.preview) return
  pending.value = undefined
  emit('pick', id, event)
}

const rows = computed(() => tracks.value.map((track, index) => {
  const active = track.id === current.value
  return {
    track, index,
    duration: active && props.player.hasDuration ? props.player.duration : undefined,
    status: active ? (props.preview ? CSS_STATES[cssState(props.player)] : props.badge) : '',
  }
}))
</script>

<template>
  <div class="embedded-tracks custom-rows">
    <button v-for="row in rows" :key="row.track.id" class="queue-row" type="button"
      :class="{ current: row.track.id === current, selected: row.track.id === selected }"
      :aria-current="row.track.id === current ? 'true' : undefined"
      :aria-pressed="double ? row.track.id === selected : undefined"
      :title="row.track.title + (double ? ' · 双击或按回车激活' : '')"
      @click="click($event, row.track.id)" @dblclick="double && activate(row.track.id, $event)">
      <span v-if="config.cover" class="art" aria-hidden="true">♫<CoverImage v-if="row.track.cover" :src="row.track.cover" loading="lazy" /></span>
      <span class="lines">
        <span v-for="(line, n) in config.lines" :key="n" class="line">
          <span v-for="field in line" :key="field" :data-field="field">{{ ROW_FIELDS[field].read(row) }}</span>
        </span>
      </span>
    </button>
    <p v-if="!tracks.length" class="empty">暂无歌曲</p>
  </div>
</template>

<style scoped>
.custom-rows { min-height: 0; overflow: auto; scrollbar-width: thin; overscroll-behavior: contain; }
.custom-rows .queue-row {
  display: flex; align-items: center; gap: .6em; padding: .25em .55em; width: 100%; box-sizing: border-box;
  min-height: var(--mp-row-height); background: transparent; border: 0; color: inherit; font: inherit; text-align: left;
  cursor: pointer; line-height: 1.2; font-variant-numeric: tabular-nums;
}
.queue-row:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.queue-row.current { background: var(--mp-current-bg); color: var(--mp-current-color); box-shadow: inset 3px 0 var(--mp-current-color); }
.queue-row.selected { background: var(--mp-selected-bg); color: var(--mp-selected-color); }
.queue-row:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.art { display: grid; place-items: center; flex: none; position: relative; width: clamp(1em, calc(var(--mp-row-height) - .6em), 3em);
  aspect-ratio: 1; border-radius: .35em; background: color-mix(in srgb, currentColor 13%, transparent); overflow: hidden; }
.art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.lines { min-width: 0; flex: 1; display: grid; gap: .12em; }
.line { display: flex; gap: .55em; align-items: baseline; min-width: 0; }
.line + .line { font-size: .88em; opacity: .85; }
[data-field] { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-field]:empty { display: none; }
[data-field=title], [data-field=artist] { flex: 1; }
[data-field=title] { font-weight: 600; }
[data-field=index] { min-width: 1.4em; text-align: center; }
.empty { font: inherit; opacity: .75; text-align: center; margin: .6em; }
</style>
