<script setup lang="ts">
import { computed } from 'vue'
import type { SkinLayout, SkinPart } from '@/skins/layout'
import { canHide } from '@/skins/interactions'
import { LOCAL_FIELDS, DETAIL_WHEN, pagesFor, type LocalField } from '@/skins/localState'

const { item, layout } = defineProps<{ item?: SkinPart; layout: SkinLayout }>()
const emit = defineEmits<{ patch: [changes: Record<string, string>] }>()
const config = computed(() => item ? item.local : layout.local)
const pages = computed(() => pagesFor(layout.items, item?.key ?? 'window'))
const siblings = computed(() => pagesFor(layout.items, item?.scope))
function remember(key: LocalField) {
  const next = new Set(config.value?.remember)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  emit('patch', { Remember: [...next].join(',') })
}
function update(event: Event, previous = '') {
  const el = event.target as HTMLInputElement
  const value = el.value.trim()
  el.value = previous
  emit('patch', { [el.name]: value })
}
</script>

<template>
  <details v-if="!item || canHide(item.kind)" class="local-editor">
    <summary>局部状态 <span>{{ item?.page || (item?.local ? '独立组件' : '') }}</span></summary>
    <label v-if="item?.kind === 'container'" class="check">
      <input type="checkbox" name="LocalState" :checked="!!config"
        @change="emit('patch', config ? { LocalState: '0', Remember: '', InitialPage: '' } : { LocalState: '1' })" />
      子图层共用独立状态
    </label>
    <template v-if="config">
      <label v-if="pages.length">初始页面
        <select name="InitialPage" :value="config.initialPage ?? ''" @change="update($event, config.initialPage)">
          <option value="">默认 · {{ pages[0] }}</option>
          <option v-for="page in pages" :key="page">{{ page }}</option>
        </select>
      </label>
      <p>在本机记住勾选项，其他状态换肤后重置。</p>
      <label v-for="(label, key) in LOCAL_FIELDS" :key="key" class="check">
        <input type="checkbox" :name="'Remember-' + key" :checked="config.remember.includes(key)" @change="remember(key)" />
        {{ label }}
      </label>
    </template>
    <template v-if="item">
      <p>本层跟随 {{ item.scope === 'window' ? '画布' : '[' + item.scope + ']' }}。给内容填页面名，再给按钮添加「切换组件页面」动作。</p>
      <label>所属页面
        <input name="Page" :value="item.page ?? ''" placeholder="留空则跨页显示" maxlength="40" list="local-pages"
          @change="update($event, item.page)" />
        <datalist id="local-pages"><option v-for="page in siblings" :key="page" :value="page" /></datalist>
      </label>
      <label>详情显示
        <select name="DetailWhen" :value="item.detailWhen ?? ''" @change="update($event, item.detailWhen)">
          <option value="">不限</option>
          <option v-for="(label, key) in DETAIL_WHEN" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
    </template>
  </details>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.local-editor { margin-bottom: 12px; padding: 9px 0; border-block: 1px solid var(--mp-border); }
summary { cursor: pointer; font-weight: 600; }
summary span, p { font-size: 12px; font-weight: 400; color: var(--mp-dim); overflow-wrap: anywhere; }
label { display: grid; gap: 4px; font-size: 12px; margin-top: 7px; }
.check { display: flex; gap: 6px; align-items: center; }
p { margin: 8px 0 0; }
</style>
