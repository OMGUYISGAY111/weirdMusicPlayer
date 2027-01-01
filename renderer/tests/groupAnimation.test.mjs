import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { h, nextTick, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'

const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
afterEach(() => {
  delete globalThis.window
  delete globalThis.Image
  delete globalThis.ImageDecoder
})
const { layoutDocument, editSection, imageSlots } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
const { runGroupAnimation } = await vite.ssrLoadModule('/src/skins/groupAnimation.ts')
const { default: Panel } = await vite.ssrLoadModule('/src/components/skin-editor/SkinFrameEditor.vue')
const { default: Animation } = await vite.ssrLoadModule('/src/skins/GroupAnimation.vue')
const ini = '[Window]\nWidth=320\nHeight=100\n; 保留\n[Play]\n[Toggle.lid]\n[Image.cap]\nSource=art-1\nGroup=lid\nClosedX=0\n'

test('未配置帧动画的旧图层保持普通图片，序列帧和延时经编辑器回写、重读与范围校验', async () => {
  const doc = layoutDocument(ini)
  const original = doc.layout.items.at(-1)
  assert.equal(original.frameCount, 1)
  assert.equal(original.frameMs, undefined)
  assert.ok(imageSlots(doc.layout, original).some(([key]) => key === 'closedSource'))
  const saved = editSection(doc, original.key, {
    FrameCount: 9, FrameMs: 75, OpenDelay: 130, CloseDelay: 20, ClosedSource: 'art-2.gif',
  })
  assert.ok(saved.startsWith(ini.slice(0, ini.indexOf('Source='))))
  assert.ok(saved.endsWith(ini.slice(ini.indexOf('Source='))))
  const item = layoutDocument(saved).layout.items.at(-1)
  assert.deepEqual([item.frameCount, item.frameMs, item.openDelay, item.closeDelay, item.closedSource], [9, 75, 130, 20, 'art-2'])
  const html = await renderToString(h(Panel, { item }))
  assert.match(html, /name="OpenDelay" value="130"/)
  assert.match(await renderToString(h(Animation, { item, open: false, src: 'a.png' })), /data-pending-frame/)
  for (const bad of ['FrameCount=0', 'FrameCount=257', 'FrameCount=2.5', 'FrameMs=15', 'OpenDelay=-1', 'CloseDelay=60001', 'ClosedSource=../x.gif']) {
    assert.throws(() => layoutDocument(ini + bad), new RegExp(bad.split('=')[0], 'i'))
  }
  for (const kind of ['Progress', 'Volume']) {
    const track = layoutDocument(ini + '[' + kind + ']\nFrameCount=256').layout.items.at(-1)
    assert.equal(track.frameCount, 256)
    assert.equal(track.frameMs, undefined)
    assert.doesNotMatch(await renderToString(h(Panel, { item: track })), /name="OpenDelay"/)
  }
})

const flush = () => new Promise(resolve => setImmediate(resolve))
function timeline(t, options = {}) {
  if (!globalThis.window) {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    globalThis.window = { setTimeout }
  }
  globalThis.Image = class {
    naturalWidth = 120
    naturalHeight = 8
    async decode() {}
  }
  const props = reactive({
    item: layoutDocument(ini + 'FrameCount=3\nOpenDelay=130\nCloseDelay=20').layout.items.at(-1),
    open: false, paused: false, src: 'a.png', ...options,
  })
  const painted = [], cues = [], draws = []
  const ctx = { canvas: {}, save() {}, restore() {}, drawImage(...args) { draws.push(args.slice(1)) } }
  const stop = runGroupAnimation(props, ctx, (src, index) => painted.push([src, index]),
    open => cues.push(open), () => assert.fail('动画素材加载失败'))
  t.after(stop)
  async function tick(ms) { await nextTick(); t.mock.timers.tick(ms); await flush() }
  return { props, painted, cues, tick, stop, draws }
}

test('同组两层按独立延时错峰展开，中途收起只打断已开始的图层', async t => {
  const a = timeline(t)
  const b = timeline(t, { item: { ...a.props.item, openDelay: 500 } })
  a.props.open = b.props.open = true
  await a.tick(130)
  await a.tick(100)
  assert.deepEqual(a.cues, [true])
  assert.deepEqual(b.cues, [])
  a.props.open = b.props.open = false
  await a.tick(20)
  await a.tick(500)
  assert.deepEqual(a.cues, [true, false])
  assert.deepEqual(b.cues, [])
  assert.equal(a.painted.at(-1)[1], 0)
  assert.deepEqual(b.painted, [['a.png', 0]])
})

test('分组图片初始静止，延时取消、反向、暂停恢复和卸载不重复发出音效', async t => {
  const { props, painted, cues, tick, stop, draws } = timeline(t)
  await flush()
  assert.deepEqual(painted, [['a.png', 0]])
  props.open = true
  await tick(129)
  props.open = false
  await tick(200)
  assert.deepEqual(cues, [])
  props.open = true
  await tick(130)
  await tick(100)
  assert.deepEqual(draws.at(-1), [40, 0, 40, 8, 0, 0, 40, 8])
  props.paused = true
  await tick(200)
  assert.equal(painted.at(-1)[1], 1)
  props.paused = false
  await tick(100)
  assert.equal(painted.at(-1)[1], 2)
  props.open = false
  await tick(19)
  assert.deepEqual(cues, [true])
  await tick(1)
  await tick(100)
  assert.equal(painted.at(-1)[1], 1)
  props.open = true
  await tick(130)
  assert.equal(painted.at(-1)[1], 1)
  await tick(100)
  assert.equal(painted.at(-1)[1], 2)
  assert.deepEqual(cues, [true, false, true])
  props.open = false
  await tick(5)
  stop()
  await tick(1000)
  assert.deepEqual(cues, [true, false, true])
})

test('正反 GIF 各播放一次，收起图从当前进度接续，裁切与画面使用同一素材和帧号', async t => {
  const src = 'data:image/gif;base64,R0lGODlh'
  const closedSrc = 'data:image/gif;base64,R0lGODlhAA=='
  let released = 0
  globalThis.ImageDecoder = class {
    tracks = { ready: Promise.resolve(), selectedTrack: { frameCount: 3, repetitionCount: Infinity } }
    async decode() { return { image: { displayWidth: 16, displayHeight: 10, duration: 40000, close() {} } } }
    close() { released++ }
  }
  const { props, painted, cues, tick, stop } = timeline(t, { src, closedSrc })
  props.open = true
  await tick(130)
  await tick(40)
  props.open = false
  await tick(20)
  await tick(40)
  await tick(5000)
  assert.deepEqual(painted, [[src, 0], [src, 0], [src, 1], [closedSrc, 1], [closedSrc, 2]])
  assert.deepEqual(cues, [true, false])
  stop()
  assert.equal(released, 2)
})
