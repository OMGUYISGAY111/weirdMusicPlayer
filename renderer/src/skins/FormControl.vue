<script setup lang="ts">
import { computed } from 'vue'
import { hostBridge, type MediaSearchSource } from '@/bridge/host'
import { useFeatures } from '@/features/context'
import { TASKS, TASK_STATES, taskText } from '@/features/tasks'
import { sourcesForMode } from '@/search/hostSources'
import { SEARCH_MODES } from '@/search/modes'
import { DEFAULT_LIMIT, MAX_LIMIT } from '@/search/songVideoSearch'
import { usePlaylistStore } from '@/stores/playlist'
import { useSearchStore } from '@/stores/search'
import { FORM_FIELDS } from './forms'
import type { SkinPart } from './layout'

const { item, preview } = defineProps<{ item: SkinPart; preview?: boolean }>()
const site = defineModel<MediaSearchSource>('site')
const emit = defineEmits<{ submitted: [] }>()
const { player, entries } = useFeatures()
const playlist = usePlaylistStore()
const search = useSearchStore()
const field = computed(() => item.field)
const submit = computed(() => item.submit)
const label = computed(() => item.text || (field.value ? FORM_FIELDS[field.value] : TASKS[submit.value!.task]))
const mode = computed(() => preview ? SEARCH_MODES[0].key : search.mode)
const sites = computed(() => sourcesForMode(mode.value))
const selected = computed(() => sites.value.find(s => s.key === site.value)?.key)
const song = computed(() => mode.value === 'song')
const textKey = computed(() => {
  if (item.field === 'artist' || item.field === 'album') return item.field
  return song.value ? 'song' : 'videoUrl'
})
const value = computed({
  get: () => preview ? '' : search[textKey.value],
  set: text => { if (!preview) search[textKey.value] = text },
})
const volume = computed(() => item.field === 'volume')
const amount = computed(() => volume.value ? Math.round(player.effectiveVolume * 100) : preview ? DEFAULT_LIMIT : search.limit)
const feedback = computed(() => !preview && item.submit ? entries().queue?.feedback?.[item.submit.task] : undefined)
const state = computed(() => feedback.value?.state ?? 'idle')
const download = computed(() => entries().download)
const disabled = computed(() => {
  if (preview) return true
  if (!entries().queue && !volume.value && item.field !== 'mute') return true
  if (!submit.value) return !song.value && ['artist', 'album', 'limit'].includes(item.field!)
  if (state.value === 'running') return true
  switch (submit.value.task) {
    case 'search': return !entries().search?.submitSearch || !search.canSearch
    case 'download': return !download.value || download.value.disabled
    case 'import': case 'export': return !hostBridge.ready || playlist.transferring
  }
})
const hint = computed(() => {
  if (feedback.value && state.value !== 'idle') return taskText(feedback.value)
  if (item.submit?.task === 'download') return download.value?.hint
  if (item.submit && item.submit.task !== 'search' && !hostBridge.ready) return '需要桌面客户端'
  return label.value
})
function changeAmount(event: Event) {
  const input = event.target as HTMLInputElement
  if (!disabled.value && input.validity.valid && Number.isInteger(input.valueAsNumber)) {
    if (volume.value) player.setVolume(input.valueAsNumber / 100)
    else search.limit = input.valueAsNumber
  }
  input.value = String(amount.value)
}
function runSearch(event?: KeyboardEvent) {
  if (preview || event?.isComposing || event?.repeat || !search.canSearch || disabled.value) return
  emit('submitted')
  void entries().search?.submitSearch?.(selected.value)
}
function submitTask() {
  if (disabled.value || !item.submit) return
  if (item.submit.task === 'search') return runSearch()
  emit('submitted')
  switch (item.submit.task) {
    case 'download': {
      const feature = download.value
      if (feature && 'run' in feature) void feature.run(player)
      break
    }
    case 'import': void playlist.importFromFile(); break
    case 'export': void playlist.exportToFile(); break
  }
}
</script>

<template>
  <div class="form-control" @keydown.stop @pointerdown.stop @click.stop>
    <button v-if="submit" type="button" :title="hint" :disabled="disabled" :data-task-state="state"
      :aria-busy="state === 'running'" aria-live="polite" @click="submitTask">
      {{ state === 'idle' ? label : submit[state] || label + ' · ' + TASK_STATES[state] }}
    </button>
    <select v-else-if="field === 'mode'" :aria-label="label" :disabled="disabled" :value="mode"
      @change="search.mode = SEARCH_MODES[($event.target as HTMLSelectElement).selectedIndex].key">
      <option v-for="m in SEARCH_MODES" :key="m.key" :value="m.key">{{ m.label }}</option>
    </select>
    <select v-else-if="field === 'site'" :aria-label="label" :disabled="disabled" :value="selected ?? ''"
      @change="site = sites[($event.target as HTMLSelectElement).selectedIndex - 1]?.key">
      <option value="">全部站点</option>
      <option v-for="s in sites" :key="s.key" :value="s.key">{{ s.label }}</option>
    </select>
    <label v-else-if="field === 'mute'">
      <input type="checkbox" :disabled="disabled" :checked="player.silent" @change="player.toggleMute()" />
      {{ item.text || '静音' }}
    </label>
    <input v-else-if="volume || field === 'limit'" type="number" :aria-label="label" :title="label" :disabled="disabled"
      :min="volume ? 0 : 1" :max="volume ? 100 : MAX_LIMIT" :value="amount" @change="changeAmount"
      @keydown.enter="($event.target as HTMLInputElement).blur()" />
    <input v-else :key="textKey" v-model="value" type="text" :aria-label="label" :disabled="disabled"
      :placeholder="item.text || (field === 'keyword' ? (song ? '输入歌名' : '粘贴视频链接') : label)"
      autocomplete="off" @keydown.enter="runSearch" />
  </div>
</template>

<style scoped>
.form-control, .form-control > * {
  pointer-events: auto; box-sizing: border-box; width: 100%; height: 100%; min-width: 0;
  font: inherit; letter-spacing: inherit; color: inherit; border-radius: inherit; overflow: hidden; white-space: nowrap;
}
.form-control > * {
  padding: 0 .55em; border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
  background: color-mix(in srgb, currentColor 6%, transparent); text-overflow: ellipsis;
}
input { user-select: text; }
input::placeholder { color: currentColor; opacity: .65; }
option { background: Canvas; color: CanvasText; }
label { display: flex; align-items: center; gap: .4em; }
label, select, button { cursor: pointer; }
button:hover:enabled { background: color-mix(in srgb, currentColor 16%, transparent); }
:disabled { cursor: default; opacity: .6; }
:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }
</style>
