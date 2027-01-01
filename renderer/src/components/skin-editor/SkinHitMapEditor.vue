<script setup lang="ts">
import { computed } from 'vue'
import { artworkFile, isGif } from '@/skins/artwork'
import type { SkinAssets } from '@/skins/external'
import { canHitMap, type Decoration, type SkinPart } from '@/skins/layout'

const { item, images, assets } = defineProps<{ item: SkinPart; images: Decoration[]; assets: SkinAssets }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
const maps = computed(() => images.filter(key => !isGif(assets[key])))
function select(event: Event) {
  const key = (event.target as HTMLSelectElement).value
  emit('patch', { HitMap: key ? artworkFile(key) : '', HitColor: key ? item.hitColor ?? '#000000' : '' })
}
</script>

<template>
  <details v-if="canHitMap(item.kind, item.inline, item.input)">
    <summary>彩色热区 <span>{{ item.hitColor ?? '添加' }}</span></summary>
    <label>热区图
      <select name="HitMap" :value="item.hitMap ?? ''" @change="select">
        <option value="">关闭</option>
        <option v-if="item.hitMap && !maps.includes(item.hitMap)" :value="item.hitMap" disabled>{{ item.hitMap }}（不可用）</option>
        <option v-for="key in maps" :key="key" :value="key">{{ artworkFile(key) }}</option>
      </select>
    </label>
    <label v-if="item.hitColor">命中颜色
      <input type="color" name="HitColor" :value="item.hitColor" @change="emit('patch', { HitColor: ($event.target as HTMLInputElement).value })" />
    </label>
    <p>{{ maps.length ? '色图拉伸至图层大小。只显示并响应所选颜色，透明处穿透。' : '请先在「导入素材」中添加 PNG。' }}</p>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
details { margin: 10px 0; font-size: 12px; }
summary { cursor: pointer; padding: 8px 0; font-weight: 600; }
summary span { float: right; }
label { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 6px; margin-bottom: 6px; }
p { margin: 0 0 4px; }
</style>
