import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
const { layoutDocument, editSection, imageSlots, slotAsset } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
const { parseSkinFolders } = await vite.ssrLoadModule('/src/skins/external.ts')
const { alphaPath, hitPath } = await vite.ssrLoadModule('/src/skins/positionMap.ts')
const base = '[Window]\nWidth=320\nHeight=180\n[Play]\n'
const map = 'HitMap=ASSETS/trans_map.PNG\nHitColor=#0099ff\n'

test('按钮和装饰图复用热区图，编辑、重载和关闭保留原图层设置', () => {
  const ini = base + 'PlayHoverSource=art-2.png\n; 保留\n[Next]\nHotspot=1\n' + map +
    '[Image.1]\nSource=art-1.png\n' + map + '[Shape.1]\nOnClick=Next\n' + map
  const initial = layoutDocument(ini)
  const slots = doc => imageSlots(doc.layout, doc.layout.items[0]).map(([key]) => key)
  assert.ok(!slots(initial).includes('hitMap'))
  const updated = layoutDocument(editSection(initial, 'play', { HitMap: 'assets/trans_map.png', HitColor: '#000000' }))
  assert.deepEqual(slots(updated), [...slots(initial), 'hitMap'])
  assert.equal(updated.layout.items[0].hitColor, '#000000')
  for (const item of updated.layout.items) {
    assert.equal(slotAsset('hitMap', item), 'assets/trans_map')
    assert.equal(imageSlots(updated.layout, item).at(-1)[0], 'hitMap')
  }
  const cleared = layoutDocument(editSection(updated, 'play', { HitMap: '', HitColor: '' }))
  assert.deepEqual(cleared.layout, initial.layout)
  assert.ok(cleared.text.includes('; 保留'))
})

test('彩色热区成对配置，拒绝其他图层、连续输入和无效图片', () => {
  for (const bad of ['HitColor=#ff0000', 'HitMap=art-1.png', map.replace('#0099ff', 'blue'),
    map.replace('PNG', 'gif'), map.replace('ASSETS/', '../'), '[Volume]\n' + map, '[Queue]\nInline=1\n' + map,
    '[Shape.wheel]\nInput=Wheel\n' + map]) {
    assert.throws(() => layoutDocument(base + bad), /第 \d+ 行.*hit(map|color)/)
  }
  const url = 'skin://images/' + 'a'.repeat(64)
  const read = assets => parseSkinFolders({ folders: [{ name: '测试', ini: base + map, assets }], warnings: [] })
  assert.deepEqual(read({ 'assets/trans_map': url }).issues, [])
  assert.match(read({ 'assets/trans_map': url + '.gif' }).issues.join(), /彩色热区图只支持 PNG/)
  const missing = read({})
  assert.match(missing.issues.join(), /找不到可用的 assets\/trans_map/)
  assert.equal(missing.definitions[0].layout.items[0].hitMap, 'assets/trans_map')
})

test('两个播放器使用同一色图时裁切 ID 相互独立，普通图层不裁切', async () => {
  const { default: LayoutLayer } = await vite.ssrLoadModule('/src/skins/LayoutLayer.vue')
  const { items } = layoutDocument(base + map + '[Next]\n' + map + '[Previous]\n').layout
  const layers = new Map([[undefined, items.map(item => ({ item, style: {} }))]])
  const player = () => h(LayoutLayer, { layers, gestures: {}, drawerGroups: new Set(), alphaClip: false, afterLeave() {} })
  const html = await renderToString(h('div', [player(), player()]))
  const references = [...html.matchAll(/url\(#([^)]+)\)/g)].map(match => match[1])
  assert.equal(references.length, 4)
  assert.equal(new Set(references).size, 4)
  for (const id of references) assert.ok(html.includes(`<clipPath id="${id}" clipPathUnits="objectBoundingBox"`))
})

test('同一 PNG 同时读取一次，保留原始 RGB、黑色、透明孔和横纵缩放比例', async () => {
  const pixels = { width: 4, height: 2, data: [
    0,153,255,255, 0,153,255,0, 0,153,255,255, 0,153,255,255,
    0,153,254,255, 0,0,0,255, 0,153,255,255, 0,0,0,255,
  ] }
  assert.equal(alphaPath(pixels, 0xffffff), '')
  assert.equal(alphaPath(pixels), 'M0 0H1v1H0ZM2 0H4v1H2ZM0 1H4v1H0Z')
  let reads = 0
  globalThis.Image = class {
    naturalWidth = pixels.width
    naturalHeight = pixels.height
    async decode() { reads++ }
  }
  globalThis.document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData: () => pixels,
  }) }) }
  try {
    const [blue, black] = await Promise.all([hitPath('test', '#0099FF'), hitPath('test', '#000000')])
    assert.equal(reads, 1)
    assert.equal(blue.transform, 'scale(0.25 0.5)')
    assert.equal(blue.path, 'M0 0H1v1H0ZM2 0H4v1H2ZM2 1H3v1H2Z')
    assert.equal(black.path, 'M1 1H2v1H1ZM3 1H4v1H3Z')
  } finally {
    delete globalThis.Image
    delete globalThis.document
  }
})
