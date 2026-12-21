<script setup lang="ts">
import { computed, ref } from 'vue'
import { decodeArtwork } from '@/skins/artwork'
import type { SkinAssets } from '@/skins/external'
import { PART_DEFINITIONS, DECORATIONS, type SkinLayout, type ImageSlot, type SkinPart } from '@/skins/layout'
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
const index = ref(props.item?.positionMap ? slots.value.findIndex(([name]) => name === 'positionMap') : 0)
const slot = computed(() => slots.value[index.value]?.[0] ?? slots.value[0]?.[0])
const key = computed(() => slotAsset(slot.value, props.item))
const canRestore = computed(() => {
  if (!key.value) return false
  if (!isImageField(slot.value)) return !!props.edits[key.value]
  return !(slot.value === 'source' && props.item && PART_DEFINITIONS[props.item.kind].requiresImage)
})
const inherited = computed(() => slot.value === 'closedSource' && !key.value ? props.item?.source : undefined)
const previewKey = computed(() => key.value ?? inherited.value)
const image = computed(() => previewKey.value && props.assets[previewKey.value])
const choices = computed(() => Object.entries(props.assets))
function useExisting(name: string, url: string) {
  const src = DECORATIONS.find(k => k === name)
  emit('choose', slot.value, url, src)
  gallery.value = false
}
async function load(event: Event) {
  const input = event.target as HTMLInputElement
  const png = input.files?.[0]
  input.value = ''
  if (!png) return
  const target = slot.value
  emit('reading', true)
  try {
    if (png.size > 8 * 1024 * 1024) throw new Error()
    const bytes = new DataView(await png.slice(0, 24).arrayBuffer())
    if (bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a ||
        bytes.getUint32(16) > 4096 || bytes.getUint32(20) > 4096) throw new Error()
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsDataURL(png.slice(0, png.size, 'image/png'))
    })
    await decodeArtwork(data)
    emit('choose', target, data)
    gallery.value = false
  } catch {
    emit('error', '请选择有效的 PNG，最大 8 MiB、4096 × 4096。')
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
      <button class="thumbnail" :title="previewKey ? previewKey + '.png' : '选择 PNG'" @click="file?.click()">
        <img v-if="image" :src="image" alt="当前图片" /><span v-else>＋</span>
      </button>
      <div>
        <button class="pick-image" @click="file?.click()">选择 PNG</button>
        <button v-if="choices.length" class="toggle-gallery" :aria-expanded="gallery" @click="gallery = !gallery">已有素材 ({{ choices.length }})</button>
      </div>
    </div>
    <input ref="file" type="file" hidden accept=".png,image/png" @change="load" />
    <div v-if="gallery" class="gallery">
      <button v-for="[name, url] in choices" :key="name" :title="name + '.png'" class="thumbnail"
        :aria-pressed="image === url" @click="useExisting(name, url)">
        <img :src="url" :alt="name" />
      </button>
    </div>
    <div class="hint">
      <span v-if="inherited">沿用展开图 · {{ inherited }}.png</span>
      <span v-else>{{ key ? key + '.png' : '原始外观' }}</span>
      <button v-if="canRestore"
        class="restore" @click="emit('choose', slot, undefined)">还原</button>
    </div>
    <small v-if="slot === 'closedSource'">画布展示展开态。收起图留空时沿用展开图。</small>
    <small v-if="item?.kind === 'cover' && item.source && slot === 'cover-mask'">还原固定封面后可见遮罩。</small>
  </section>
</template>

<style scoped>
.picture { display: grid; gap: 7px; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--mp-border); font-size: 12px; }
select, button { min-width: 0; width: 100%; font: inherit; color: inherit; border-radius: 7px; padding: 5px 4px; background-color: var(--mp-bg); border: 1px solid var(--mp-border); }
.switch-images { display: flex; gap: 4px; }
.switch-images [aria-pressed=true] { color: var(--mp-accent); border-color: currentColor; background: var(--mp-accent-soft); }
.image-row { display: grid; grid-template-columns: 48px 1fr; gap: 8px; align-items: center; }
.thumbnail { aspect-ratio: 1; display: grid; place-items: center; background-image: conic-gradient(#9095a326 25%, transparent 0 50%, #9095a326 0 75%, transparent 0); background-size: 10px 10px; padding: 3px; overflow: hidden; }
.thumbnail span { font-size: 18px; }
.thumbnail img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
.toggle-gallery, .restore { color: var(--mp-accent); padding: 3px 0; background: transparent; border: 0; width: auto; }
.toggle-gallery { display: block; margin-inline: auto; }
.gallery { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; max-height: 145px; overflow: auto; }
.gallery [aria-pressed=true] { border-color: var(--mp-accent); }
.hint { display: flex; align-items: center; justify-content: space-between; color: var(--mp-dim); overflow-wrap: anywhere; }
</style>
