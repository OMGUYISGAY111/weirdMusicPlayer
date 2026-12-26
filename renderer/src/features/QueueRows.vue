<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRowWindow } from './useRowWindow'
import CoverImage from '@/components/CoverImage.vue'
import { ROW_FIELDS, type QueueRows, type RowTrack } from '@/skins/queueRows'
import type { SkinPlayer } from '@/skins/usePlayer'
import { cssState, CSS_STATES } from '@/skins/skinCss'

const props = defineProps<{
  searchList?: boolean
  linkedId?: string; awaitingPlaylist?: boolean
  scope: string; directory: boolean; missing: boolean
  config: QueueRows; tracks: readonly RowTrack[]; currentId: string | null; player: SkinPlayer; preview?: boolean; badge: string
}>()
const emit = defineEmits<{ add: [id: string, event: MouseEvent]; pick: [id: string, event: MouseEvent]; play: [id: string] }>()
const demo: RowTrack[] = [
  { id: 'a', title: '沿海公路', artist: '晚风电台' },
  { id: 'b', title: '雨后的车站', artist: '林间列车' },
  { id: 'c', title: '夜航' },
]
const demoLists: RowTrack[] = [
  { id: 'a', title: '通勤电台', count: 21 },
  { id: 'b', title: '深夜收藏', count: 8 },
  { id: 'c', title: '新建歌单', count: 0 },
]
const tracks = computed(() => props.preview ? (props.directory ? demoLists : demo) : props.tracks)
const collection = computed(() => props.config.collection)
const horizontal = computed(() => collection.value?.direction === 'horizontal')
const current = computed(() => props.preview ? demo[0].id : props.currentId)
const double = computed(() => props.config.action === 'double')
const pending = ref<string>()
const selected = computed(() => (double.value ? (props.preview ? demo[1].id : pending.value) : undefined) ?? props.linkedId)
watch([current, double, () => props.scope], () => { pending.value = undefined })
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

const { range, scroll, navigate, wheel, locate, offscreen } = useRowWindow(
  tracks, current, horizontal, computed(() => props.scope), !!collection.value)
const rows = computed(() => tracks.value.slice(range.value.first, range.value.end).map((track, n) => {
  const active = track.id === current.value
  return {
    track, index: n + range.value.first, active, playing: active && props.player.playing, selected: track.id === selected.value,
    duration: !props.directory && active && props.player.hasDuration ? props.player.duration : undefined,
    status: active ? (props.preview ? CSS_STATES[cssState(props.player)] : props.badge) : '',
  }
}))
</script>

<template>
  <div ref="viewport" class="embedded-tracks custom-rows" :class="{ collection, horizontal }"
    @scroll="scroll" @keydown="navigate" @wheel="wheel">
    <div v-if="collection" ref="spacer" class="extent" aria-hidden="true" :style="{ '--mp-length': tracks.length }" />
    <div v-for="row in rows" :key="scope + ':' + row.track.id" class="entry" :data-row-index="row.index"
      :data-id="row.track.id" :style="{ '--mp-index': row.index }">
      <button class="queue-row" type="button" :aria-label="row.track.title" :class="{ current: row.active, selected: row.selected }"
        :aria-current="row.active ? 'true' : undefined" :aria-pressed="double || linkedId ? row.selected : undefined"
        :title="row.track.title + (double ? ' · 双击或按回车激活' : '')"
        @click="click($event, row.track.id)" @dblclick="double && activate(row.track.id, $event)">
        <span v-if="config.cover" class="art" aria-hidden="true">♫<CoverImage v-if="row.track.cover" :src="row.track.cover" loading="lazy" /></span>
        <span class="lines">
          <span v-if="collection && row.active && player.errorMessage && !config.lines.flat().includes('status')"
            class="error" role="status" :title="player.errorMessage">{{ row.status }}</span>
          <span v-for="(line, n) in config.lines" :key="n" class="line">
            <span v-for="field in line" :key="field" :data-field="field">{{ ROW_FIELDS[field].read(row) }}</span>
          </span>
        </span>
      </button>
      <button v-if="searchList && collection?.button" class="row-tool add-item" type="button" aria-haspopup="menu"
        title="选择歌单" :aria-label="'加入歌单 · ' + row.track.title"
        @click="!preview && emit('add', row.track.id, $event)">＋</button>
      <button v-if="collection?.button" class="row-tool play-item" type="button" :disabled="row.track.count === 0"
        :aria-label="(!directory && row.playing ? '暂停 ' : '播放 ') + row.track.title"
        @click="!preview && emit('play', row.track.id)">{{ !directory && row.playing ? 'Ⅱ' : '▶' }}</button>
    </div>
    <p v-if="awaitingPlaylist" class="empty" role="status">请选择歌单</p>
    <p v-else-if="missing" class="empty" role="status">歌单不存在，请重新选择</p>
    <p v-else-if="!tracks.length && !searchList" class="empty">{{ directory ? '暂无歌单' : '暂无歌曲' }}</p>
  </div>
  <button v-if="offscreen" type="button" class="locate" @click="locate">定位当前项</button>
</template>

<style scoped>
.custom-rows { min-height: 0; overflow: auto; scrollbar-width: thin; overscroll-behavior: contain; }
.custom-rows .queue-row {
  display: flex; align-items: center; gap: .6em; padding: .25em .55em; width: 100%; box-sizing: border-box;
  min-height: var(--mp-row-height); background: transparent; border: 0; color: inherit; font: inherit; text-align: left;
  cursor: pointer; letter-spacing: inherit; line-height: var(--mp-text-leading, 1.2); font-variant-numeric: tabular-nums;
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
[data-field=title] { font-weight: var(--mp-text-weight, 600); }
[data-field=index] { min-width: 1.4em; text-align: center; }
.empty { font: inherit; opacity: .75; text-align: center; margin: .6em; }
.collection {
  flex: 1; position: relative; overflow-anchor: none; overflow-x: hidden;
  scrollbar-color: color-mix(in srgb, currentColor 32%, transparent) transparent;
  --mp-step: calc(var(--mp-row-height) + var(--mp-row-gap));
}
.error { color: var(--mp-danger); }
.collection.horizontal { overflow-x: auto; overflow-y: hidden; --mp-step: calc(var(--mp-row-width) + var(--mp-row-gap)); }
.extent { width: 1px; height: max(0px, calc(var(--mp-length) * var(--mp-step) - var(--mp-row-gap))); column-gap: var(--mp-row-gap); }
.horizontal .extent { height: 1px; width: max(0px, calc(var(--mp-length) * var(--mp-step) - var(--mp-row-gap))); }
.collection .entry { position: absolute; left: 0; top: calc(var(--mp-index) * var(--mp-step)); width: 100%; height: var(--mp-row-height); }
.horizontal .entry { top: 0; left: calc(var(--mp-index) * var(--mp-step)); width: var(--mp-row-width); height: min(100%, var(--mp-row-height)); }
.collection .entry .queue-row { height: 100%; min-height: 0; overflow: hidden; border-radius: inherit; }
.collection .entry:has(.row-tool) .queue-row { padding-right: 2.6em; }
.horizontal .entry .queue-row { flex-direction: column; justify-content: center; align-items: stretch; gap: .2em; }
.horizontal .entry:has(.row-tool) .queue-row { padding-right: .55em; }
.horizontal .entry:has(.row-tool) .lines { padding-right: 1.65em; }
.horizontal .lines { flex: none; }
.horizontal .art { width: 100%; min-height: 0; flex: 1; aspect-ratio: auto; }
.entry .row-tool, .locate {
  position: absolute; color: inherit; background: color-mix(in srgb, currentColor 12%, transparent); border: 0;
  cursor: pointer; font: inherit; right: .3em; padding: 0; z-index: 1;
}
.entry .row-tool { top: 50%; transform: translateY(-50%); width: 1.8em; height: 1.8em; max-height: 100%; border-radius: 50%; }
.horizontal .row-tool { top: auto; bottom: .3em; transform: none; }
.entry .row-tool:hover, .locate:hover { color: var(--mp-accent); }
.embedded-queue .locate { bottom: .5em; width: auto; color: var(--mp-text); background: var(--mp-bg); padding: .25em .5em; }
.entry .row-tool:disabled { opacity: .3; cursor: default; }
.entry:has(.current) .row-tool { color: var(--mp-current-color); }
.entry .row-tool:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
.entry .add-item { right: 2.4em; }
.collection:not(.horizontal) .entry:has(.add-item) .queue-row { padding-right: 4.6em; }
.horizontal .entry:has(.add-item) .lines { padding-right: 3.9em; }
</style>
