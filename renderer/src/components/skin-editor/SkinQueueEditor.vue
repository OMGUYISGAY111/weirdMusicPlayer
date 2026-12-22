<script setup lang="ts">
import { computed } from 'vue'
import type { SkinPart } from '@/skins/layout'
import { usePlaylistStore } from '@/stores/playlist'
import { COLLECTIONS, ROW_DIRECTIONS, ROW_WIDTH, ROW_GAP, ROW_ACTIONS, ROW_FIELDS, ROW_HEIGHT, ROW_PRESETS, type RowField } from '@/skins/queueRows'

const props = defineProps<{ item: SkinPart }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
const playlist = usePlaylistStore()
const collection = computed(() => props.item.rows?.collection)
const directory = computed(() => collection.value?.source === 'playlists')
const choices = computed(() => playlist.playlists.filter(p => p.id.trim() === p.id && !/[\r\n]/.test(p.id)))
const lines = computed(() => props.item.rows?.lines ?? [])
const unused = computed(() => (Object.keys(ROW_FIELDS) as RowField[]).filter(key =>
  !lines.value.flat().includes(key) && (key !== 'count' || directory.value)))
const encode = (rows: RowField[][]) => rows.filter(row => row.length).map(row => row.join(',')).join('|')
const preset = computed(() => {
  const value = encode(lines.value)
  return !value || Object.values<string>(ROW_PRESETS).includes(value) ? value : 'custom'
})

function set(key: string, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value
  if (key === 'DataSource') {
    const id = choices.value.find(p => p.id === playlist.activeId)?.id ?? choices.value[0]?.id
    emit('patch', { DataSource: value, PlaylistId: value === 'playlist' ? id ?? '' : '' })
    return
  }
  if (key === 'RowHeight') input.value = String(props.item.rows!.height)
  if (key === 'RowWidth') input.value = String(collection.value!.width)
  if (key === 'RowGap') input.value = String(collection.value!.gap)
  emit('patch', { [key]: value })
}

function move(row: number, index: number, to?: number, position?: number) {
  const next = lines.value.map(line => [...line])
  const [field] = next[row].splice(index, 1)
  if (to !== undefined) {
    const target = next[to] ??= []
    target.splice(position ?? target.length, 0, field)
  }
  emit('patch', { RowLayout: encode(next) })
}

function add(row: number, event: Event) {
  const input = event.target as HTMLSelectElement
  const next = lines.value.map(line => [...line])
  const line = next[row] ??= []
  line.push(input.value as RowField)
  input.value = ''
  emit('patch', { RowLayout: encode(next) })
}
</script>

<template>
  <section class="row-editor">
    <template v-if="collection">
      <strong>集合数据</strong>
      <label>数据来源<select name="DataSource" :value="collection.source" @change="set('DataSource', $event)">
        <option v-for="(label, key) in COLLECTIONS" :key="key" :value="key" :disabled="key === 'playlist' && !choices.length">{{ label }}</option>
      </select></label>
      <template v-if="collection.source === 'playlist'">
        <label>指定歌单<select name="PlaylistId" :value="collection.playlistId" @change="set('PlaylistId', $event)">
          <option v-if="!choices.some(p => p.id === collection?.playlistId)" disabled :value="collection.playlistId">歌单不存在</option>
          <option v-for="p in choices" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select></label>
        <p>保存本机歌单 ID，换设备后可能需要重新选择。</p>
      </template>
      <p v-if="collection.source === 'local'">同一组件里放一份「全部歌单」，将激活动作设为「浏览歌单（不播放）」。</p>
      <label>排列方式<select name="Direction" :value="collection.direction" @change="set('Direction', $event)">
        <option v-for="(label, key) in ROW_DIRECTIONS" :key="key" :value="key">{{ label }}</option>
      </select></label>
      <label v-if="collection.direction === 'horizontal'">项目宽度<input type="number" name="RowWidth" :min="ROW_WIDTH.min" :max="ROW_WIDTH.max"
        :value="collection.width" @change="set('RowWidth', $event)" /></label>
      <label>项目间距<input type="number" name="RowGap" :min="ROW_GAP.min" :max="ROW_GAP.max"
        :value="collection.gap" @change="set('RowGap', $event)" /></label>
      <strong>列表项模板</strong>
    </template>
    <label v-else>显示<select name="inline" :value="Number(item.inline)" @change="set('Inline', $event)">
      <option value="0">按钮</option><option value="1">内嵌队列</option>
    </select></label>
    <template v-if="item.inline">
      <label>{{ collection ? '文本排列' : '歌曲行' }}<select name="rowPreset" :value="preset" @change="set('RowLayout', $event)">
        <option v-if="!collection" value="">原始样式</option>
        <option v-for="(value, name) in ROW_PRESETS" :key="name" :value="value">{{ name }}</option>
        <option v-if="preset === 'custom'" value="custom" disabled>自定义</option>
      </select></label>
      <p v-if="!collection && item.height < (item.rows?.height ?? 28) + item.fontSize * 2">拉高队列图层，为歌单选择和歌曲行留出空间。</p>
    </template>
    <template v-if="item.inline && item.rows">
      <select name="RowAction" aria-label="歌曲行激活方式" :value="item.rows.action" @change="set('RowAction', $event)">
        <option v-for="(label, key) in ROW_ACTIONS" :key="key" :value="key">{{ label }}</option>
      </select>
      <p v-if="directory">默认激活后进入歌单。要联动另一列表，在「交互」中选择「浏览歌单（不播放）」。</p>
      <p v-else>默认激活后选曲，当前歌曲可暂停或恢复。</p>
      <p v-if="item.bindings?.OnRowActivate">已绑定「交互」，条件成立时覆盖默认激活操作。独立播放键仍直接播放。</p>
      <label>{{ collection ? '项目高度' : '最小行高' }}<input type="number" name="RowHeight" :min="ROW_HEIGHT.min" :max="ROW_HEIGHT.max"
        :value="item.rows.height" @change="set('RowHeight', $event)" /></label>
      <label v-if="collection">独立播放键<input type="checkbox" name="RowButton" :checked="collection.button"
        @change="emit('patch', { RowButton: collection.button ? '0' : '1' })" /></label>
      <label>显示封面<input type="checkbox" name="RowCover" :checked="item.rows.cover"
        @change="emit('patch', { RowCover: item.rows.cover ? '0' : '1' })" /></label>
      <div v-for="row in [0, 1]" :key="row" class="line">
        <span>第 {{ row + 1 }} 行</span>
        <div v-for="(field, i) in lines[row]" :key="field" :data-field-name="field">
          {{ ROW_FIELDS[field].name }}
          <button :aria-label="'左移' + ROW_FIELDS[field].name" :disabled="!i" @click="move(row, i, row, i-1)">←</button>
          <button :aria-label="'右移' + ROW_FIELDS[field].name" :disabled="i === lines[row].length-1" @click="move(row, i, row, i+1)">→</button>
          <button :aria-label="ROW_FIELDS[field].name + '换行'" title="移到另一行" :disabled="lines.length === 1 && lines[0].length === 1"
            @click="move(row, i, 1-row)">{{ row ? '↑' : '↓' }}</button>
          <button :aria-label="'移除' + ROW_FIELDS[field].name" :disabled="collection ? lines.flat().length === 1 : field === 'title'" @click="move(row, i)">×</button>
        </div>
        <select v-if="unused.length" :aria-label="'第' + (row + 1) + '行添加字段'" @change="add(row, $event)">
          <option value="" disabled selected>＋ 添加字段</option>
          <option v-for="key in unused" :value="key" :key="key">{{ ROW_FIELDS[key].name }}</option>
        </select>
      </div>
      <p>预览使用示例数据。每项自动绑定自己的字段，播放状态跟随当前项。</p>
    </template>
  </section>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.row-editor, .line { display: grid; gap: 6px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.row-editor { margin: 12px 0; font-size: 13px; }
label, [data-field-name] { display: flex; gap: 3px; align-items: center; }
label { justify-content: space-between; }
label select, input[type=number] { width: 55%; }
.line { border-top: 1px solid var(--mp-border); padding-top: 8px; }
button { height: 24px; width: 24px; padding: 0; border-radius: 6px; }
button:first-child { margin-left: auto; }
p { margin: 0; }
</style>
