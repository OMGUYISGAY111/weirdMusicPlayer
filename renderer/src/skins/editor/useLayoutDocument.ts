import type { SkinFamily } from '../types'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import type { SkinAssets } from '../external'
import { layoutDocument, startLayout, type LayoutDocument } from '../layoutEdit'

type Snapshot = { text: string; images: SkinAssets }

// 每个编辑窗口一份草稿。历史只保存原文和图片差异，解析结果始终由 layoutDocument 派生。
export function useLayoutDocument(original: string, originals?: SkinAssets, family?: SkinFamily) {
  const doc = shallowRef<LayoutDocument>()
  const edits = shallowRef<SkinAssets>({})
  const message = ref('')
  const past = shallowReactive<Snapshot[]>([])
  const future = shallowReactive<Snapshot[]>([])
  let start: LayoutDocument | undefined

  function parse(build: () => string) {
    try {
      const text = build()
      const next = doc.value?.text === text ? doc.value : layoutDocument(text, family)
      message.value = ''
      return next
    } catch (error) {
      message.value = error instanceof Error ? error.message : String(error)
    }
  }
  doc.value = parse(() => startLayout(original))
  const initial = doc.value?.text ?? original

  const imageCount = computed(() => Object.keys(edits.value).length)
  const assets = computed(() => ({ ...originals, ...edits.value }))
  // 新建模板可以直接保存，只有改动过起始内容才需要确认放弃。
  const dirty = computed(() => !!doc.value && (doc.value.text !== initial || imageCount.value > 0))
  const hasChanges = computed(() => !!doc.value && (doc.value.text !== original || imageCount.value > 0))

  // 新增子皮肤只更新动作目标，当前草稿、图片和撤销栈仍属于原文档。
  function updateFamily(next: SkinFamily) {
    family = next
    if (doc.value) doc.value = { ...doc.value, family }
  }

  function remember(before: LayoutDocument) {
    past.push({ text: before.text, images: edits.value })
    if (past.length > 80) past.shift()
    future.length = 0
  }
  function apply(text: string, images = edits.value) {
    if (!doc.value || start) return false
    if (text === doc.value.text && images === edits.value) return true
    const next = parse(() => text)
    if (!next) return false
    remember(doc.value)
    edits.value = images
    doc.value = next
    return true
  }

  // 每一帧从同一个起点计算。无效帧保留最后一次有效预览，松手才记一次历史。
  function beginEdit() {
    if (!start) start = doc.value
  }
  function previewEdit(build: (before: LayoutDocument) => string) {
    const before = start
    if (!before) return
    const next = parse(() => build(before))
    if (next) doc.value = next
  }
  function finishEdit(cancel: boolean) {
    if (!start) return
    if (cancel) {
      doc.value = start
      message.value = ''
    } else if (doc.value?.text !== start.text) remember(start)
    start = undefined
  }

  function history(redo = false) {
    if (!doc.value || start) return
    const source = redo ? future : past
    const snapshot = source.at(-1)
    if (!snapshot) return
    const next = parse(() => snapshot.text)
    if (!next) return
    source.pop()
    const destination = redo ? past : future
    destination.push({ text: doc.value.text, images: edits.value })
    edits.value = snapshot.images
    doc.value = next
  }

  return {
    doc: computed(() => doc.value), layout: computed(() => doc.value?.layout),
    edits: computed(() => edits.value), assets, imageCount, dirty, hasChanges, message,
    isStarter: initial !== original,
    canUndo: computed(() => past.length > 0), canRedo: computed(() => future.length > 0),
    apply, updateFamily, beginEdit, previewEdit, finishEdit, history,
  }
}
