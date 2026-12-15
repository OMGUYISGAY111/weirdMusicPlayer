import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { createPinia } from 'pinia'
import { createServer } from 'vite'
import { h, isProxy, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'

// 让 Vite 加载实际注册表及 Vue 组件，测试与客户端共用同一组内置皮肤。
const vite = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => vite.close())
afterEach(() => { delete globalThis.window })
const { useSkinCatalog, isSkinId } = await vite.ssrLoadModule('/src/skins/catalog.ts')
const { parseSkinFolders } = await vite.ssrLoadModule('/src/skins/external.ts')
const { useSettingsStore } = await vite.ssrLoadModule('/src/stores/settings.ts')
const { default: SkinView } = await vite.ssrLoadModule('/src/skins/SkinView.vue')
const { provideFeatures } = await vite.ssrLoadModule('/src/features/context.ts')

const key = 'music-player.skin.v1'
const vinyl = { id: 'external:vinyl', label: '黑胶', desktopWidth: 560, base: 'aqua' }
const url = 'skin://images/' + 'a'.repeat(64)

function readLayout(ini) {
  return parseSkinFolders({ folders: [{ name: '布局', ini, assets: { 'art-1': url } }], warnings: [] })
}

test('自由画布共享配色和素材，隐藏项不占位，刷新可回到原模板宽度', async () => {
  const { catalog } = setup()
  const ini = '[Skin]\nBase=aqua\n[Colors]\nTitle=#abcDEF\n'
  const { definitions, issues } = readLayout(ini + `[WINDOW]
Width=400
Height=200
[Play]
X=12
Y=30
Rotation=-12
Opacity=.8
[Search]
Visible=false
[Image.badge]
Source=art-1.png
ZIndex=7`)
  assert.deepEqual(issues, [])
  await catalog.refresh(async () => definitions)
  const skin = catalog.getSkin(definitions[0].id)
  assert.equal(skin.desktopWidth, 400)
  assert.equal(skin.layout.height, 200)
  assert.deepEqual(skin.layout.items.map(item => item.kind), ['play', 'image'])
  assert.equal(skin.layout.items[0].opacity, 0.8)
  assert.equal(skin.layout.items[0].rotation, -12)
  assert.equal(skin.layout.items[1].source, 'art-1')
  assert.equal(skin.colors.Title, '#abcDEF')
  await catalog.refresh(async () => readLayout(ini).definitions)
  assert.equal(catalog.getSkin(skin.id).desktopWidth, catalog.getSkin('aqua').desktopWidth)
  assert.equal(catalog.getSkin(skin.id).layout, undefined)
})

test('错误画布仅回退当前皮肤，配置不能注入 CSS 或图片路径', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n'
  for (const entry of [
    'Width=0', 'Height=Infinity', 'Radius=-1', 'Background=url(a)',
    '[Play]\nVisible=0', '[Play]\nX=290', '[Play]\nOpacity=1.1', '[Play]\nColor=#abcdef;opacity:0',
    '[Image.photo]\nSource=../bad.png', '[Image]\nSource=https://example.org',
    '[Surface.one]\nX=120\nWidth=120\nHeight=100', '[Script]\nText=foo',
  ]) {
    const result = readLayout(base + entry + '\n[Play]\nY=5')
    assert.equal(result.definitions[0].layout, undefined, entry)
    assert.match(result.issues[0], /已使用基础模板/)
  }
  assert.match(readLayout(base).issues[0], /Play/)
})

test('三款示例共用同一个渲染器，保留真实播放、时间与裁切表面', async () => {
  for (const [name, count] of [['薄荷横条', 2], ['橘色磁带', 1], ['夜航唱片', 1]]) {
    const ini = readFileSync(new URL(`../../examples/skins/${name}/skin.ini`, import.meta.url), 'utf8')
    const { definitions, issues } = readLayout(ini)
    assert.deepEqual(issues, [])
    const { catalog } = setup()
    await catalog.refresh(async () => definitions)
    const player = reactive({ displayTitle: '测试歌曲', displayArtist: '歌手', currentTime: 10, duration: 50,
      hasDuration: true, buffered: [[-1, 5]], transport: true, canPlay: true, effectiveVolume: 0.5,
      silent: false, muteLabel: '静音' })
    const html = await renderToString(h({
      setup() {
        provideFeatures(player, () => ({}))
        return () => h(SkinView, { skin: catalog.getSkin(definitions[0].id), player })
      },
    }))
    assert.equal(html.match(/data-desktop-surface/g)?.length, count)
    for (const value of ['layout-player', '测试歌曲', '歌手', '0:10', 'mp-progress-buffered', 'mp-play', '上一首', '下一首']) {
      assert.ok(html.includes(value), name + ' 缺少 ' + value)
    }
  }
})

test('无配置的中文目录沿用默认宽度，只接受已知素材和宿主内容地址', async () => {
  const folder = { name: '我的 播放器', ini: '', assets: {
    background: url, play: 'file:///invalid.png', next: 'https://example.invalid', unused: url,
  } }
  const { definitions, issues } = parseSkinFolders({ folders: [folder], warnings: [] })
  assert.deepEqual(issues, [])
  assert.equal(definitions.length, 1)
  const { catalog } = setup()
  await catalog.refresh(async () => definitions)
  const skin = catalog.skins.at(-1)
  assert.equal(skin.label, folder.name)
  assert.equal(skin.id, 'external:' + encodeURIComponent(folder.name))
  assert.deepEqual(skin.assets, { background: url })
  assert.equal(skin.desktopWidth, catalog.resolveSkin().desktopWidth)
})

test('INI 显式标识保持稳定，重复和错误模板提示到文件夹，其他条目继续使用', () => {
  const ini = '\uFEFF[Skin]\r\nId = music.vinyl\r\nName = 黑胶\nBase = aqua\n[Other]\nName = ignore'
  const folder = { name: 'A', ini, assets: { next: url } }
  const { definitions, issues } = parseSkinFolders({ folders: [
    folder, { ...folder, name: 'B' }, { ...folder, name: 'C', ini: '[Skin]\nBase=missing' },
  ], warnings: ['坏图'] })
  assert.deepEqual(definitions, [{ id: 'external:music.vinyl', base: 'aqua', label: '黑胶', assets: { next: url } }])
  assert.deepEqual(issues, ['坏图', 'B：皮肤 ID 重复', 'C：未知模板 missing'])
})

test('颜色与元数据分区读取，透明度两端有效，删除配置后同 ID 不保留旧配色', async () => {
  const read = ini => parseSkinFolders({ folders: [{ name: '夜色', ini, assets: {} }], warnings: [] })
  const { definitions, issues } = read(`[sKiN]
    Title=#000000
    [COLORS]
    Name=忽略
    title = #AabbCC
    Artist=#eeeeee
    Icon=#ffffff
    Accent=#ff6688
    Overlay=#000000
    OverlayOpacity=0
    [Other]
    title=#000000`)
  assert.deepEqual(issues, [])
  const { catalog } = setup()
  await catalog.refresh(async () => definitions)
  const skin = catalog.skins.at(-1)
  assert.equal(skin.label, '夜色')
  assert.deepEqual(skin.colors, {
    Title: '#AabbCC', Artist: '#eeeeee', Icon: '#ffffff', Accent: '#ff6688',
    Overlay: '#000000', OverlayOpacity: '0%',
  })
  assert.deepEqual(read('[Colors]\nOverlayOpacity=100').definitions[0].colors, { OverlayOpacity: '100%' })
  await catalog.refresh(async () => read('[Skin]\nTitle=#000000').definitions)
  assert.equal(catalog.getSkin(skin.id).colors, undefined)
})

test('无效颜色逐项提示，拒绝注入样式和越界透明度，其他颜色仍可用', () => {
  const ini = '[Colors]\nTitle=#ffffff; color:red\nOverlay=url(a)\nOverlayOpacity=101\nArtist=#112233\nunknown=red'
  const { definitions, issues } = parseSkinFolders({ folders: [{ name: '夜色', ini, assets: {} }], warnings: [] })
  assert.deepEqual(definitions[0].colors, { Artist: '#112233' })
  assert.deepEqual(issues.map(issue => issue.split(' ')[0]), ['夜色：Title', '夜色：Overlay', '夜色：OverlayOpacity'])
})

function setup(saved) {
  const writes = []
  globalThis.window = { localStorage: {
    getItem: name => name === key ? saved : null,
    setItem: (name, value) => writes.push([name, value]),
  } }
  const pinia = createPinia()
  return { catalog: useSkinCatalog(pinia), settings: useSettingsStore(pinia), writes }
}

test('内置偏好兼容旧存档，错误键和未发现的皮肤不能被主动选中', () => {
  const { catalog, settings, writes } = setup('aqua')
  assert.equal(settings.activeSkin.id, 'aqua')
  assert.equal(isProxy(settings.activeSkin.component), false)
  assert.equal(catalog.getSkin('external:missing'), undefined)
  settings.selectSkin('external:missing')
  assert.equal(settings.selectedSkinId, 'aqua')
  assert.deepEqual(writes, [])
  for (const id of ['aqau', 'toString', 'external:', 'external: ', null]) {
    assert.equal(isSkinId(id), false)
    assert.equal(setup(id).settings.activeSkin.id, 'default')
  }
})

test('目录迟到、移除、恢复和同 ID 尺寸更新均不改写偏好', async () => {
  const { catalog, settings, writes } = setup(vinyl.id)
  const scan = Promise.withResolvers()
  const pending = catalog.refresh(() => scan.promise)
  assert.equal(catalog.ready, false)
  assert.equal(settings.selectedSkinId, vinyl.id)
  assert.equal(settings.activeSkin.id, 'default')
  scan.resolve([vinyl])
  await pending
  assert.equal(catalog.ready, true)
  assert.equal(settings.activeSkin, catalog.getSkin(vinyl.id))
  assert.equal(settings.activeSkin.desktopWidth, 560)
  await catalog.refresh(async () => [{ ...vinyl, desktopWidth: 640 }])
  assert.equal(settings.activeSkin.desktopWidth, 640)
  await catalog.refresh(async () => [])
  assert.equal(settings.activeSkin.id, 'default')
  assert.equal(settings.selectedSkinId, vinyl.id)
  await catalog.refresh(async () => [vinyl])
  assert.equal(settings.activeSkin.id, vinyl.id)
  assert.deepEqual(writes, [])
})

test('以最后一次刷新为准，迟到的结果不会撤销新的选择', async () => {
  const { catalog, settings, writes } = setup(vinyl.id)
  const old = Promise.withResolvers()
  const pending = catalog.refresh(() => old.promise)
  settings.selectSkin('aqua')
  const other = { ...vinyl, id: 'external:default' }
  await catalog.refresh(async () => [vinyl, other])
  assert.equal(settings.activeSkin.id, 'aqua')
  settings.selectSkin(other.id)
  old.resolve([])
  await pending
  assert.equal(settings.activeSkin.id, other.id)
  assert.equal(catalog.getSkin('default').kind, 'builtin')
  assert.deepEqual(writes, [[key, 'aqua'], [key, other.id]])
})

test('重复、无效或读取失败的批次保留上次有效目录', async () => {
  const { catalog } = setup()
  await catalog.refresh(async () => [vinyl])
  const before = catalog.skins
  await assert.rejects(catalog.refresh(async () => [vinyl, vinyl]), /重复/)
  for (const change of [{ id: 'aqua' }, { desktopWidth: 0 }, { base: 'unknown' }, { label: ' ' }]) {
    await assert.rejects(catalog.refresh(async () => [{ ...vinyl, ...change }]), /无效/)
  }
  await assert.rejects(catalog.refresh(async () => { throw new Error('扫描失败') }), /扫描失败/)
  assert.equal(catalog.skins, before)
})

test('运行时定义只能使用内置模板，保持原有插槽与桌面表面', async () => {
  const { catalog, settings } = setup(vinyl.id)
  await catalog.refresh(async () => [{ ...vinyl, component: () => assert.fail('不加载外部组件') }])
  const player = { displayTitle: '测试歌曲', currentTime: 0, duration: 60, effectiveVolume: 0.5 }
  const html = await renderToString(h({
    setup() {
      provideFeatures(player, () => ({}))
      return () => h(SkinView, { skin: settings.activeSkin, player }, {
        mode: () => '模式插槽', actions: () => '操作插槽',
      })
    },
  }))
  assert.match(html, /^<div class="aqua"/)
  for (const text of ['data-desktop-surface', '测试歌曲', '模式插槽', '操作插槽']) {
    assert.ok(html.includes(text), text)
  }
})
