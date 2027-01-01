<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ARTWORK_ACCEPT, PNG_ACCEPT, artworkFile, localImage, isGif, readArtwork } from '@/skins/artwork'
import type { SkinAssets } from '@/skins/external'
import { PART_DEFINITIONS, isDecoration, pngMapSlot, type SkinLayout, type ImageSlot, type SkinPart } from '@/skins/layout'
import { imageSlots, isImageField, slotAsset, type Slot } from '@/skins/layoutEdit'

const props = defineProps<{
  item?: SkinPart
  single?: ImageSlot
  layout: SkinLayout
  assets: SkinAssets
  edits: SkinAssets
}>()
const emit = defineEmits<{
  choose: [slot: Slot, data: string | undefined, existing?: SkinPart['source']]
  error: [message: string]
  reading: [value: boolean]
}>()
const file = ref<HTMLInputElement>()
const gallery = ref(false)
const slots = computed(() => props.single ? [props.single] : imageSlots(props.layout, props.item))
// 切换图层时由父级 key 重建，优先展示已绑定的位置图。
const slot = ref<Slot>(props.item?.positionMap && !props.single ? 'positionMap' : slots.value[0]?.[0])
const index = computed({
  get: () => slots.value.findIndex(([name]) => name === slot.value),
  set: (i: number) => { slot.value = slots.value[i][0] },
})
// 切换喇叭或热区后用途可能改变，按字段保留选择，失效时关闭图库并明确选回第一项。
watch(slots, choices => {
  if (!choices.some(([name]) => name === slot.value)) {
    gallery.value = false
    slot.value = choices[0]?.[0]
  }
}, { immediate: true })
const key = computed(() => slotAsset(slot.value, props.item))
const canRestore = computed(() => {
  if (!key.value || slot.value === 'hitMap') return false
  if (!isImageField(slot.value)) return !!props.edits[key.value]
  return !(slot.value === 'source' && props.item && PART_DEFINITIONS[props.item.kind].requiresImage)
})
const localSlot = computed(() => localImage(slot.value))
const inherited = computed(() => {
  if (key.value) return
  if (slot.value === 'closedSource') return props.item?.source
  const fallback = localSlot.value?.key
  return fallback && props.assets[fallback] ? fallback : undefined
})
const previewKey = computed(() => key.value ?? inherited.value)
const image = computed(() => previewKey.value && props.assets[previewKey.value])
const pngOnly = computed(() => !!pngMapSlot(slot.value))
const choices = computed(() => Object.entries(props.assets).filter((pair): pair is [string, string] =>
  !!pair[1] && (!pngOnly.value || !isGif(pair[1]))))
const query = ref('')
const prompt = computed(() => pngOnly.value ? '选择 PNG' : '选择 PNG/GIF')
const matches = computed(() => choices.value.filter(([name, url]) =>
  artworkFile(name, url).includes(query.value.toLowerCase().trim())))
function useExisting(name: string, url: string) {
  const src = isDecoration(name) ? name : undefined
  query.value = ''
  emit('choose', slot.value, url, src)
  gallery.value = false
}
async function load(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = input.files?.[0]
  input.value = ''
  if (!selected) return
  const target = slot.value
  emit('reading', true)
  try {
    const data = await readArtwork(selected, pngOnly.value)
    emit('choose', target, data)
    gallery.value = false
  } catch (error) {
    emit('error', (error as Error).message)
  } finally { emit('reading', false) }
}
</script>

<template>
  <section v-if="slots.length" class="picture">
    <div v-if="item?.target && !single" class="switch-images" role="group" aria-label="开关图片">
      <button v-for="([field, label], i) in slots" :key="field" type="button"
        :aria-pressed="slot === field" @click="index = i; gallery = false">
        {{ label }}
      </button>
    </div>
    <select v-else-if="slots.length > 1" v-model.number="index" aria-label="图片用途">
      <option v-for="([name, label], i) in slots" :key="name" :value="i">{{ label }}</option>
    </select>
    <strong v-else>{{ slots[0][1] }}</strong>
    <div class="image-row">
      <button class="thumbnail" :title="previewKey ? artworkFile(previewKey, image) : prompt" @click="file?.click()">
        <img v-if="image" :src="image" alt="当前图片" /><span v-else>＋</span>
      </button>
      <div>
        <button class="pick-image" @click="file?.click()">{{ prompt }}</button>
        <button v-if="choices.length" class="toggle-gallery" :aria-expanded="gallery" @click="gallery = !gallery">已有素材 ({{ choices.length }})</button>
      </div>
    </div>
    <input ref="file" type="file" hidden :accept="pngOnly ? PNG_ACCEPT : ARTWORK_ACCEPT" @change="load" />
    <input v-if="gallery" v-model="query" type="search" placeholder="搜索素材名或目录" aria-label="搜索已有素材" />
    <div v-if="gallery" class="gallery">
      <span v-if="!matches.length">没有匹配的素材</span>
      <button v-for="[name, url] in matches" :key="name" :title="artworkFile(name, url)" class="thumbnail"
        :aria-pressed="isImageField(slot) ? previewKey === name : image === url" @click="useExisting(name, url)">
        <img loading="lazy" :src="url" :alt="name" />
      </button>
    </div>
    <div class="hint">
      <span v-if="inherited">{{ localSlot ? '皮肤默认' : '沿用展开图' }} · {{ artworkFile(inherited, image) }}</span>
      <span v-else>{{ key ? artworkFile(key, image) : '原始外观' }}</span>
      <button v-if="canRestore"
        class="restore" @click="emit('choose', slot, undefined)">还原</button>
    </div>
    <small v-if="localSlot && !single">仅修改当前图层，未设置的图片沿用皮肤默认图。</small>
    <small v-if="slot === 'closedSource'">画布展示展开态。收起图留空时沿用展开图。</small>
    <small v-if="item?.kind === 'cover' && item.source && localSlot?.key === 'cover-mask'">还原固定封面后可见遮罩。</small>
  </section>
</template>

<style scoped>
.picture { display: grid; gap: 7px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--mp-border); font-size: 12px; }
input[type=search], select, button { min-width: 0; width: 100%; font: inherit; color: inherit; border-radius: 7px; padding: 5px 4px; background-color: var(--mp-bg); border: 1px solid var(--mp-border); }
.switch-images { display: flex; gap: 4px; }
.switch-images [aria-pressed=true] { color: var(--mp-accent); border-color: currentColor; background: var(--mp-accent-soft); }
.image-row { display: grid; grid-template-columns: 48px 1fr; gap: 8px; align-items: center; }
.thumbnail { aspect-ratio: 1; display: grid; place-items: center; background-image: conic-gradient(#9095a326 25%, transparent 0 50%, #9095a326 0 75%, transparent 0); background-size: 10px 10px; padding: 3px; overflow: hidden; }
.thumbnail span { font-size: 18px; }
.thumbnail img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.toggle-gallery, .restore { color: var(--mp-accent); padding: 3px 0; background: transparent; border: 0; width: auto; }
.toggle-gallery { display: block; margin-inline: auto; }
.gallery { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; max-height: 145px; overflow: auto; }
.gallery > span { grid-column: 1 / -1; }
.gallery [aria-pressed=true] { border-color: var(--mp-accent); }
.hint { display: flex; align-items: center; justify-content: space-between; color: var(--mp-dim); overflow-wrap: anywhere; }
</style>
