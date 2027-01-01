import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { computed, ref } from 'vue'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { useLayoutCanvas } = await vite.ssrLoadModule('/src/skins/editor/useLayoutCanvas.ts')
const { useLayoutDocument } = await vite.ssrLoadModule('/src/skins/editor/useLayoutDocument.ts')
const { canvasBox } = await vite.ssrLoadModule('/src/skins/layoutGeometry.ts')

const ini = `[Window]
Width=400
Height=200
[Play]
X=18
Y=40
; 保留原文
[Container.panel]
X=200
Y=30
Width=150
Height=90
[Label.child]
Parent=panel
Text=标题
X=25
Y=8
Width=110
Height=24
`.replaceAll('\n', '\r\n')

function editor(t, initial, ...other) {
  const draft = useLayoutDocument(ini)
  const items = computed(() => draft.layout.value.items)
  const part = key => items.value.find(p => p.key === key)
  const selected = ref(initial)
  const item = computed(() => part(selected.value))
  const extra = ref(other)
  const layers = items.value.map(({ key }) => ({
    dataset: { part: key }, matches: () => true, closest() { return this }, getClientRects: () => [{}],
  }))
  const frame = {
    contains: el => layers.includes(el), querySelectorAll: () => layers,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }),
    focus() {}, setPointerCapture() {}, hasPointerCapture: () => false,
  }
  let hit
  globalThis.document = { elementsFromPoint: () => [hit] }
  t.after(() => { delete globalThis.document })
  function select(key) {
    selected.value = key
    extra.value = []
  }
  const canvas = useLayoutCanvas(draft, {}, {
    board: ref(), frame: ref(frame), items, item, extra, saving: ref(false), select,
    change(text, key = selected.value) {
      if (!draft.apply(text)) return false
      if (key !== null) select(key)
      return true
    },
  })
  function pointer(clientX, clientY = 25, altKey = true) {
    return { button: 0, pointerId: 1, clientX, clientY, target: hit, altKey }
  }
  function begin(key) {
    hit = layers.find(el => el.dataset.part === key)
    canvas.begin(pointer(20))
  }
  const coordinates = () => items.value.map(p => [p.x, p.y])
  return { draft, items, part, extra, canvas, pointer, begin, coordinates }
}

test('从次选层拖动，按各自父级的可移动范围整体贴边，取消和单步撤销还原原文', t => {
  const { draft, extra, canvas, pointer, begin, coordinates, part } = editor(t, 'label.child', 'play')
  begin('play')
  canvas.move(pointer(30, 27))
  assert.deepEqual(coordinates(), [[28, 42], [200, 30], [35, 10]])
  canvas.finish(true)
  assert.equal(draft.doc.value.text, ini)
  assert.equal(draft.canUndo.value, false)
  begin('play')
  canvas.move(pointer(30))
  canvas.move(pointer(110, -20))
  canvas.finish(false)
  assert.deepEqual(extra.value, ['play'])
  assert.deepEqual(coordinates(), [[33, 32], [200, 30], [40, 0]])
  assert.equal(part('play').width, 48)
  assert.ok(draft.doc.value.text.includes('; 保留原文\r\n'))
  draft.history()
  assert.equal(draft.doc.value.text, ini)
  assert.equal(draft.canUndo.value, false)
  draft.history(true)
  assert.deepEqual(coordinates(), [[33, 32], [200, 30], [40, 0]])
})

test('拖动已选容器内的子层只移动根，方向键和 Shift 方向键连续微调不丢失多选', t => {
  const { draft, items, part, canvas, extra, begin, pointer, coordinates } = editor(t, 'label.child', 'container.panel', 'play')
  begin('label.child')
  canvas.move(pointer(36, 35))
  canvas.finish(false)
  assert.deepEqual(coordinates(), [[34, 50], [216, 40], [25, 8]])
  assert.equal(canvasBox(items.value, part('label.child')).x, 241)
  for (const shiftKey of [true, false]) canvas.nudge({ key: 'ArrowLeft', shiftKey, preventDefault() {} })
  assert.deepEqual(coordinates(), [[23, 50], [205, 40], [25, 8]])
  assert.deepEqual(extra.value, ['container.panel', 'play'])
  draft.history()
  assert.deepEqual(coordinates(), [[24, 50], [206, 40], [25, 8]])
})

test('网格只吸附拖动锚点，单击次选层仍可切回单选', t => {
  const { draft, canvas, extra, begin, pointer, coordinates } = editor(t, 'label.child', 'play')
  canvas.snap.value = true
  begin('play')
  canvas.move(pointer(30, 25, false))
  canvas.finish(false)
  assert.deepEqual(coordinates(), [[32, 40], [200, 30], [39, 8]])
  begin('play')
  canvas.finish(false, pointer(20))
  assert.deepEqual(extra.value, [])
  draft.history()
  assert.equal(draft.doc.value.text, ini)
  assert.equal(draft.canUndo.value, false)
})

test('对齐线吸附整组选区，另一图层触边时不显示无法达到的对齐线', t => {
  const { canvas, begin, pointer, coordinates } = editor(t, 'play', 'label.child')
  begin('play')
  canvas.move(pointer(20, 35, false))
  assert.equal(canvas.guides.value.y, 75)
  assert.deepEqual(coordinates(), [[18, 51], [200, 30], [25, 19]])
  canvas.move(pointer(20, 15, false))
  assert.equal(canvas.guides.value.y, undefined)
  assert.deepEqual(coordinates(), [[18, 32], [200, 30], [25, 0]])
  canvas.finish(false)
})
