<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { fontStack, validFont } from '@/skins/typography'

const { value, label, load } = defineProps<{
  value: string
  label: string
  inherit?: boolean
  load: () => Promise<[string, string][]>
}>()
const emit = defineEmits<{ choose: [family: string] }>()
const dialog = ref<HTMLDialogElement>()
const query = ref('')
const sample = ref('晴天  音楽  Aa  01:23')
const families = shallowRef<[string, string][]>()
const matches = computed(() => {
  const filter = query.value.trim().toLowerCase()
  return families.value?.filter(row => row.some(name => name.toLowerCase().includes(filter))) ?? []
})
const exact = computed(() => matches.value.find(row => row.some(name => name.toLowerCase() === query.value.trim().toLowerCase())))
const candidate = computed(() => exact.value?.[0] || query.value.trim())
async function open() {
  query.value = ''
  dialog.value?.showModal()
  families.value = await load()
}
function choose(name: string) {
  if (name && !validFont(name)) return
  emit('choose', name)
  dialog.value?.close()
}
</script>

<template>
  <div class="font-picker">
    <button class="pick-font" :aria-label="label" :title="value || '跟随默认字体'" @click="open">
      <span :style="{ fontFamily: fontStack(value) }">{{ value || (inherit ? '继承字体' : '默认字体') }}</span> ▾
    </button>
    <dialog class="fonts" ref="dialog" :aria-label="'选择' + label" @keydown.stop>
      <div class="bar"><strong>选择{{ label }}</strong><button @click="dialog?.close()">取消</button></div>
      <input v-model="query" type="search" autofocus placeholder="搜索或输入字体名称" aria-label="搜索字体"
        @keydown.enter.prevent="!$event.isComposing && candidate && choose(candidate)" />
      <input class="sample" v-model="sample" aria-label="预览文字" :style="{ fontFamily: fontStack(candidate || value) }" />
      <div class="bar">
        <button @click="choose('')">{{ inherit ? '继承字体' : '跟随默认字体' }}</button>
        <button class="apply" :disabled="!validFont(candidate)" @click="choose(candidate)">使用此名称</button>
      </div>
      <small v-if="!families">正在读取系统字体…</small>
      <small v-else-if="query.trim() && !validFont(query.trim())">请填写单个字体名，无需引号。</small>
      <small v-else-if="!families.length">无法列出系统字体，可手动输入名称。缺字时使用默认字体。</small>
      <small v-else-if="!matches.length">未找到匹配字体。仍可保存名称，本机将使用后备字体。</small>
      <small v-else>{{ matches.length }} 种字体 · 点击一行应用，预览文字可修改</small>
      <div class="results" :key="query">
        <button v-for="[name, alias] in matches" :key="name" :title="alias" :aria-pressed="value === name"
          :data-family="name" @click="choose(name)">
          <span>{{ name }}<small v-if="alias && alias !== name"> · {{ alias }}</small></span>
          <span class="example" :style="{ fontFamily: fontStack(name) }">{{ sample || name }}</span>
        </button>
      </div>
    </dialog>
  </div>
</template>

<style scoped src="./controls.css"></style>
<style scoped>
.pick-font, .bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pick-font { width: 100%; }
.pick-font span, .results span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: inherit; font-size: 14px; }
.fonts { padding: 18px; width: min(440px, 92vw); border: 1px solid var(--mp-border); background: var(--mp-panel); color: var(--mp-text); border-radius: 16px; }
.fonts[open] { display: flex; flex-direction: column; gap: 12px; height: min(590px, 88dvh); }
.fonts::backdrop { background: #10192666; }
.bar strong { font-size: 17px; }
.fonts input { flex: none; width: 100%; }
.fonts .sample { height: 54px; font-size: 22px; text-align: center; }
.fonts .apply { background: var(--mp-accent); border-color: transparent; color: white; }
.fonts small { color: var(--mp-dim); }
.results { overflow: auto; min-height: 0; border-top: 1px solid var(--mp-border); }
.results button { display: grid; width: 100%; height: auto; border: none; padding: 10px; gap: 5px; text-align: left; content-visibility: auto; contain-intrinsic-size: auto 66px; }
.results .example { font-size: 19px; }
</style>
