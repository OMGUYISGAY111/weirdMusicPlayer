import assert from 'node:assert/strict'
import { after, afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { readdirSync, readFileSync } from 'node:fs'
import { createPinia } from 'pinia'
import { createServer } from 'vite'
import { computed, effectScope, h, isProxy, nextTick, reactive, ref } from 'vue'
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
const { ASSET_KEYS, parseSkinFolders } = await vite.ssrLoadModule('/src/skins/external.ts')
const { layoutDocument, editSection, removeLayers, startLayout, dragBox, dragCanvas, placePart, reparent, checkArtwork, imageSlots } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
const { useLayoutDocument } = await vite.ssrLoadModule('/src/skins/editor/useLayoutDocument.ts')
const { canvasBox } = await vite.ssrLoadModule('/src/skins/layoutGeometry.ts')
const { useSettingsStore } = await vite.ssrLoadModule('/src/stores/settings.ts')
const { default: SkinView } = await vite.ssrLoadModule('/src/skins/SkinView.vue')
const { provideFeatures } = await vite.ssrLoadModule('/src/features/context.ts')

const { runActions, activeBindings, matchesCondition, actionSources } = await vite.ssrLoadModule('/src/skins/interactions.ts')
const combo = '[Window]\nWidth=300\nHeight=100\n[Play]\n[Artist]\nGroup=info\n[Cover]\nOnClick='
const { COMPONENT_TEMPLATES, parseTemplate, insertTemplate, captureTemplate, readTemplates } =
  await vite.ssrLoadModule('/src/skins/editor/componentTemplates.ts')
const templateBase = '[Window]\r\nWidth=640\r\nHeight=180\r\n; 保留这里\r\n[Play]\r\n'

test('组件模板插入普通图层，重复插入不覆盖隐藏项，整组只记一步历史', () => {
  for (const { ini } of COMPONENT_TEMPLATES) {
    const template = parseTemplate(ini)
    const { root, items } = template
    const initial = templateBase + '[' + root.key + ']\r\nVisible=0\r\n'
    const draft = useLayoutDocument(initial, {})
    const first = insertTemplate(draft.doc.value, undefined, {}, template)
    assert.notEqual(first.key, root.key)
    assert.ok(first.text.startsWith(initial) && !/(?<!\r)\n/.test(first.text))
    assert.equal(draft.apply(first.text), true)
    const second = insertTemplate(draft.doc.value, undefined, {}, template)
    assert.equal(draft.apply(second.text), true)
    assert.notEqual(first.key, second.key)
    const placed = draft.layout.value.items
    assert.equal(placed.length, 1 + items.length * 2)
    assert.equal(placed.filter(p => p.parent === second.key).length, items.length - 1)
    if (root.rows) assert.deepEqual(placed.find(p => p.key === second.key).rows, root.rows)
    else assert.ok(placed.some(p => p.motion?.bindings || p.textBind))
    draft.history(false)
    assert.equal(draft.doc.value.text, first.text)
    draft.history(false)
    assert.equal(draft.doc.value.text, initial)
    draft.history(true)
    assert.equal(draft.doc.value.text, first.text)
  }
})

test('跨皮肤复用嵌套容器时重写父级，保留局部坐标、裁切、绑定、动作和未显式填写的文字宽度', () => {
  const source = layoutDocument(templateBase + `[Container.box]
Width=300
Height=160
[Container.inner]
Parent=box
X=50
Width=200
Height=100
Clip=1
[Container.dial]
Parent=inner
Width=180
Height=80
[Shape.n]
Parent=dial
X=16
OnClick=ToggleMute
Bind=Progress
RotationFrom=-30
RotationTo=60
[Label.copy]
Parent=inner
X=20
Text=测试=文本
[Shape.hidden]
Parent=inner
Visible=0`)
  const saved = captureTemplate(source, source.layout.items[2])
  const t = parseTemplate(saved)
  assert.equal(t.items.length, 4)
  assert.ok(!saved.includes('Parent=box'))
  const target = layoutDocument(templateBase + '[Container.dial]\nWidth=320\nHeight=140\n[Shape.n]\nVisible=0')
  const { text, key } = insertTemplate(target, target.layout.items[1], {}, t)
  const { items } = layoutDocument(text).layout
  const root = items.find(p => p.key === key)
  assert.deepEqual([root.x, root.y, root.clip, root.parent], [60, 20, true, 'container.dial'])
  const needle = items.find(p => p.kind === 'shape')
  assert.notEqual(needle.key, 'shape.n')
  assert.notEqual(needle.parent, 'container.dial')
  assert.equal(items.find(p => p.key === needle.parent).parent, root.key)
  assert.equal(needle.x, 16)
  assert.deepEqual(needle.bindings.OnClick, ['ToggleMute'])
  assert.equal(needle.motion.bindings.Rotation.to, 60)
  const caption = items.find(p => p.kind === 'label')
  assert.deepEqual([caption.width, caption.text], [180, '测试=文本'])
})

test('模板缺图、容器过小或外部依赖给出诊断，原稿保持不变', () => {
  const doc = layoutDocument(templateBase + '[Volume]\n[Container.small]\nWidth=20\nHeight=20')
  const original = doc.text
  const image = parseTemplate('[Image.logo]\nSource=art-1.png')
  assert.throws(() => insertTemplate(doc, undefined, {}, image), /art-1.png/)
  assert.equal(layoutDocument(insertTemplate(doc, undefined, { 'art-1': 'url' }, image).text).layout.items.at(-1).source, 'art-1')
  assert.equal(insertTemplate(doc, undefined, {}, parseTemplate('[Volume]')).key, 'volume.1')
  assert.throws(() => insertTemplate(doc, doc.layout.items[2], {}, parseTemplate(COMPONENT_TEMPLATES[0].ini)), /请选择更大/)
  for (const ini of ['[Play]\nVisible=0', '[Window]', '[Colors]', '[Skin]', '[Toggle.x]', '[Shape.x]\n[Shape.y]',
    '[Shape.a]\nParent=outside', '[Shape.x]\nOnClick=ToggleGroup:outside', '[Shape.x]\nVisible=0',
    '[Shape.x]\nBind=Script', '[Shape.x]\nGroup=left', '[Surface.left]']) assert.throws(() => parseTemplate(ini), ini)
  assert.equal(doc.text, original)
  assert.throws(() => readTemplates('[{"name":"broken"}]'))
  assert.deepEqual(readTemplates(null), [])
})

test('组件从当前播放器发现可声明的功能，支持同层多个匹配，未注册或不匹配时不占位', async () => {
  const { capabilities } = await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const { providedBy, componentProviders } = await vite.ssrLoadModule('/src/skins/components.ts')
  const doc = layoutDocument(templateBase + '[Label.lines]\nText=示例')
  const part = doc.layout.items.at(-1)
  const entries = {
    lyrics: { label: '歌词', componentProvider: { matches: item => item.kind === 'label' } },
    lyricsTranslation: { label: '当前译文', disabled: true, componentProvider: { label: '翻译', matches: item => item.key === part.key } },
    settings: { label: '设置' },
  }
  const providers = componentProviders(entries)
  const ids = (item, declared) => providedBy(item, providers, declared).map(p => p.id)
  assert.deepEqual(ids(part), ['lyrics', 'lyricsTranslation'])
  assert.deepEqual([...capabilities([part], entries).provides], [['lyrics', '歌词'], ['lyricstranslation', '翻译']])
  const declared = ['settings', 'lyricstranslation']
  assert.deepEqual(ids(part, declared), [])
  entries.lyricsTranslation.disabled = false
  assert.deepEqual(ids(part, declared), ['lyricsTranslation'])
  assert.deepEqual(ids(part, []), [])
  assert.deepEqual(ids(doc.layout.items[0]), [])
  assert.deepEqual(providedBy(part, componentProviders({})), [])
  const { referenceSections, referenceText } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const sections = referenceSections(doc.layout.items, [], {}, part.key, {}, entries)
  for (const format of ['md', 'txt']) {
    const text = referenceText(sections, format)
    assert.ok(text.includes('Provides=lyrics') && text.includes('Provides=lyricstranslation'))
    assert.ok(!text.includes('Provides=settings'))
  }
})

test('表单按注册操作、任务反馈和宿主能力判断可用性，搜索面板与提交操作独立', async () => {
  const { formDisabled } = await vite.ssrLoadModule('/src/skins/forms.ts')
  const { playerFeatures } = await vite.ssrLoadModule('/src/features/registry.ts')
  const basic = playerFeatures()
  const search = { submit: { task: 'search' } }
  const download = { submit: { task: 'download' } }
  assert.equal(formDisabled({ field: 'volume' }, basic), false)
  assert.equal(formDisabled(search, basic), true)
  assert.equal(formDisabled(download, basic), true)
  const entries = { queue: { feedback: {} }, search: { panel: {} }, download: { run() {} } }
  assert.equal(formDisabled(search, entries), true)
  entries.search.submitSearch = async () => {}
  assert.equal(formDisabled(search, entries), false)
  entries.queue.feedback.search = { state: 'running' }
  assert.equal(formDisabled(search, entries), true)
  assert.equal(formDisabled(download, entries), false)
  entries.download.disabled = true
  assert.equal(formDisabled(download, entries), true)
})

test('多选封装保留局部位置，跨皮肤插入时独立分配图片，重置和撤销不影响另一实例', async () => {
  const { groupSelection, defineComponent, properties, instanceFields, overrideFields, capabilities } =
    await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const { packageImages, reservedImage } = await vite.ssrLoadModule('/src/skins/editor/componentTemplates.ts')
  const initial = layoutDocument(templateBase + `[Image.hand]
X=80
Y=24
Width=16
Height=46
Source=art-1.png
Bind=Volume
RotationFrom=-120
RotationTo=120
[Shape.pad]
X=40
Y=16
Width=96
Height=96
Input=Circular
`)
  const g = groupSelection(initial, ['image.hand', 'shape.pad'])
  assert.deepEqual(g.members.map(p => [p.x, p.y]), [[40, 8], [0, 0]])
  const { playerFeatures } = await vite.ssrLoadModule('/src/features/registry.ts')
  assert.equal(capabilities(g.members, playerFeatures()).provides.get('volume'), '音量')
  const props = g.members.flatMap(p => properties(g.doc, p))
  for (const p of props) p.checked = ['source', 'InputStart'].includes(p.field)
  const packed = defineComponent(g, '旋钮', '控制器', ['volume'], props)
  const root = packed.layout.items.find(p => p.key === g.key)
  assert.deepEqual([root.x, root.y, root.width, root.height], [40, 16, 96, 96])
  assert.deepEqual(root.component, { name: '旋钮', category: '控制器', provides: ['volume'] })
  const template = parseTemplate(captureTemplate(packed, root))
  const png = 'data:image/png;base64,AAAA'
  const pictures = await packageImages(template, { 'art-1': png })
  await assert.rejects(packageImages(template, {}), /art-1/)
  const draft = useLayoutDocument(templateBase, { 'art-1': 'occupied' })
  const insert = () => insertTemplate(draft.doc.value, undefined, draft.assets.value, template, pictures)
  const first = insert()
  assert.deepEqual(first.additions, { 'art-2': png })
  draft.apply(first.text, first.additions)
  const second = insert()
  assert.deepEqual(second.additions, { 'art-3': png })
  draft.apply(second.text, { ...first.additions, ...second.additions })
  const fields = key => instanceFields(draft.doc.value, draft.layout.value.items.find(p => p.key === key)).fields
  assert.deepEqual(fields(first.key).map(p => p.value), ['art-2', '-135'])
  assert.deepEqual(fields(second.key).map(p => p.value), ['art-3', '-135'])
  draft.apply(overrideFields(draft.doc.value, fields(second.key).slice(0, 1), 'art-4.png'))
  assert.equal(reservedImage(draft.doc.value, undefined, 'art-3'), true)
  draft.apply(overrideFields(draft.doc.value, fields(second.key).slice(1), '-80'))
  assert.deepEqual(fields(first.key).map(p => p.value), ['art-2', '-135'])
  draft.apply(overrideFields(draft.doc.value, fields(second.key)))
  assert.equal(draft.doc.value.text, second.text)
  draft.history(false)
  assert.deepEqual(fields(second.key).map(p => p.value), ['art-4', '-80'])
  draft.history(true)
  assert.equal(draft.doc.value.text, second.text)
  const full = Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['art-' + (i + 1), png]))
  const ninth = insertTemplate(packed, undefined, full, template, pictures)
  assert.deepEqual(ninth.additions, { 'assets/art-9': png })
  assert.ok(ninth.text.includes('assets/art-9.png'))
  const extra = layoutDocument(ninth.text)
  assert.equal(reservedImage(extra, undefined, 'assets/art-9'), true)
})

test('五图机械旋钮连续插入两份，图片独立，跳过已有文件、隐藏引用与 CSS，并可整体撤销', async () => {
  const { artVariable } = await vite.ssrLoadModule('/src/skins/skinCss.ts')
  const { packageImages } = await vite.ssrLoadModule('/src/skins/editor/componentTemplates.ts')
  const files = ['base', 'scale', 'needle', 'glass', 'light']
  const template = parseTemplate('[Container.knob]\nWidth=90\nHeight=90\n' + files.map(name =>
    '[Image.' + name + ']\nParent=knob\nSource=assets/knob/' + name + '.png\n').join(''))
  const pictures = await packageImages(template, Object.fromEntries(files.map((name, index) =>
    ['assets/knob/' + name, 'data:image/png;base64,' + Buffer.from([index]).toString('base64')])))
  const draft = useLayoutDocument(templateBase + '[Image.hidden]\nVisible=0\nSource=assets/art-10.png', { 'assets/art-9': url })
  const insert = () => {
    const next = insertTemplate(draft.doc.value, undefined, draft.assets.value, template, pictures,
      'var(' + artVariable('assets/art-11') + ')')
    assert.ok(draft.apply(next.text, { ...draft.edits.value, ...next.additions }))
    return Object.keys(next.additions)
  }
  const first = insert()
  const second = insert()
  assert.deepEqual(second, ['art-6', 'art-7', 'art-8', 'assets/art-12', 'assets/art-13'])
  assert.equal(new Set([...first, ...second]).size, 10)
  assert.deepEqual(draft.layout.value.items.filter(p => p.source).map(p => p.source), [...first, ...second])
  draft.history()
  assert.deepEqual(Object.keys(draft.edits.value), first)
  draft.history(true)
  assert.equal(draft.edits.value['assets/art-13'], pictures['assets/knob/light'])
})

test('皮肤共用目录图片尺寸，换图、遮罩、扫描更新和失败重试各自独立', async () => {
  const { artworkSize } = await vite.ssrLoadModule('/src/skins/artwork.ts')
  const original = globalThis.Image
  let calls = 0
  globalThis.Image = class {
    naturalWidth = 64
    naturalHeight = 32
    async decode() {
      calls++
      if (this.src.endsWith('.gif') && calls === 4) throw new Error('加载中断')
    }
  }
  try {
    const a = url
    const b = url + '.gif'
    const assets = { play: a, pause: a }
    const first = artworkSize(assets, 'play', a)
    assert.equal(first, artworkSize(assets, 'pause', a))
    assert.deepEqual(await first, { width: 64, height: 32 })
    await artworkSize(assets, 'play', a)
    assert.equal(calls, 1)
    await artworkSize(assets, 'cover-mask', a)
    await artworkSize({ ...assets }, 'play', a)
    assert.equal(calls, 3)
    await assert.rejects(artworkSize(assets, 'play', b), /加载中断/)
    await artworkSize(assets, 'play', b)
    assert.equal(calls, 5)
  } finally {
    if (original === undefined) delete globalThis.Image
    else globalThis.Image = original
  }
})

test('GIF 保留原图、条件图、按钮状态及组件重映射后缀，灰度采样仍只接受 PNG', async () => {
  const { stateChanges } = await vite.ssrLoadModule('/src/skins/states.ts')
  const { packageImages } = await vite.ssrLoadModule('/src/skins/editor/componentTemplates.ts')
  const gif = url + '.gif'
  const assets = { background: gif, 'play-hover': gif, 'assets/lamp': gif, 'art-1': url }
  const layer = '[Image.x]\nSource=Assets/Lamp.GIF\nState1When=Muted\nState1Source=art-1.png'
  const parse = ini => parseSkinFolders({ folders: [{ name: '灯', ini: templateBase + ini, assets }], warnings: [] })
  const { definitions, issues } = parse(layer)
  assert.deepEqual(issues, [])
  assert.deepEqual(definitions[0].assets, assets)
  const image = definitions[0].layout.items.at(-1)
  assert.equal(image.source, 'assets/lamp')
  assert.equal(stateChanges([{ when: 'Muted', values: { Source: image.source } }], assets).State1Source, 'assets/lamp.gif')
  const template = parseTemplate(layer)
  const pictures = { 'assets/lamp': 'data:image/gif;base64,R0lG', 'art-1': 'data:image/png;base64,iVBO' }
  assert.deepEqual(await packageImages(template, pictures), pictures)
  const { text, additions } = insertTemplate(layoutDocument(templateBase), undefined, assets, template, pictures)
  const item = layoutDocument(text).layout.items.at(-1)
  assert.equal(additions[item.source], pictures['assets/lamp'])
  assert.ok(text.includes(item.source + '.gif'))
  assert.ok(text.includes(item.states[0].values.Source + '.png'))
  assert.match(parse('[Volume]\nPositionMap=assets/lamp.png').issues.join(), /灰度位置图只支持 PNG/)
  assert.throws(() => layoutDocument(templateBase + '[Volume]\nPositionMap=assets/lamp.gif'), /positionmap/i)
})

test('目录素材用于普通图、条件图、灰度图、收起图和速查表，拒绝非法路径及宿主外地址', async () => {
  const { referenceSections } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const { artVariable } = await vite.ssrLoadModule('/src/skins/skinCss.ts')
  const ini = templateBase + `[Image.x]
Source=Assets/旋钮/Needle.PNG
State1When=Muted
State1Source=assets/旋钮/light.png
[Volume]
PositionMap=assets/knob/map.png
[Toggle]
Target=box
Source=art-1.png
ClosedSource=assets/buttons/close.png
[Shape.info]
Group=box`
  const names = ['art-1', 'assets/旋钮/needle', 'assets/旋钮/light', 'assets/knob/map', 'assets/buttons/close']
  const valid = Object.fromEntries(names.map(k => [k, url]))
  const assets = { ...valid, 'assets/knob/untrusted': 'file:///x', 'assets/../bad': url, 'assets/aux': url }
  const { definitions, issues } = parseSkinFolders({ folders: [{ name: '旋钮', ini, assets }], warnings: [] })
  assert.deepEqual(issues, [])
  const skin = definitions[0]
  assert.deepEqual(skin.assets, valid)
  const [, image, volume, toggle] = skin.layout.items
  assert.deepEqual([image.source, image.states[0].values.Source, volume.positionMap, toggle.closedSource], names.slice(1))
  const codes = referenceSections(skin.layout.items, [], skin.assets, '').flatMap(s => s.rows.map(r => r.code))
  assert.ok(codes.includes('var(' + artVariable(image.source) + ')'))
  assert.notEqual(artVariable('assets/x__y'), artVariable('assets/x/y'))
  for (const bad of ['../x', 'assets/../bad', 'assets/a//b', 'assets/con', 'assets/COM1/x', 'assets/a\\b', 'assets/a:b',
    'assets/x.png', 'assets/a/./b', 'file:///a', '/assets/a', 'assets/' + 'a'.repeat(160), 'assets/' + 'd/'.repeat(9) + 'x'])
    assert.throws(() => layoutDocument(templateBase + '[Image.x]\nSource=' + bad + '.png'), /source/i)
})

test('嵌套封装保持父级，透明度为零仍能恢复，拒绝跨父级选择和异常元数据', async () => {
  const { groupSelection, defineComponent, properties, instanceFields, overrideFields } =
    await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const doc = layoutDocument(templateBase + `[Container.outer]
X=120
Width=300
Height=150
[Shape.lamp]
Parent=outer
X=25
Y=18
[Shape.other]
X=450
`)
  assert.throws(() => groupSelection(doc, ['shape.lamp', 'shape.other']), /同一父容器/)
  const g = groupSelection(doc, ['shape.lamp'])
  const opacity = properties(g.doc, g.members[0]).find(f => f.field === 'Opacity')
  opacity.checked = true
  opacity.label = '发光强度'
  const packed = defineComponent(g, '灯光', '指示灯', [], [opacity])
  const root = packed.layout.items.find(p => p.key === g.key)
  assert.equal(root.parent, 'container.outer')
  const dim = layoutDocument(overrideFields(packed, instanceFields(packed, root).fields, '0'))
  const { fields } = instanceFields(dim, root)
  assert.equal(fields[0].label, '发光强度')
  assert.equal(fields[0].item.hiddenByOpacity, true)
  assert.equal(overrideFields(dim, fields), packed.text)
  const invalid = readLayout(packed.text.replace(/Expose=.*/, 'Expose=broken'))
  assert.match(invalid.issues.join(), /Expose/)
  assert.ok(invalid.definitions[0].layout)
})

test('背景允许明确透明，清除后恢复默认，前景和任意 CSS 仍受限', () => {
  const text = templateBase + 'Background=transparent\nState1When=Muted\nState1Background=transparent'
  const doc = layoutDocument(text)
  const play = doc.layout.items[0]
  assert.equal(play.background, 'transparent')
  assert.equal(play.states[0].values.Background, 'transparent')
  assert.equal(layoutDocument(editSection(doc, 'play', { Background: null })).layout.items[0].background, undefined)
  for (const bad of ['Color=transparent', 'Background=url(a)', 'State1When=Muted\nState1Color=transparent'])
    assert.throws(() => layoutDocument(templateBase + bad))
})

test('统一属性按字段叠加文字条件，撤销条件后恢复原始排版，非法设置不影响其他规则', async () => {
  const { FONT_FIELDS, resolvedTypography } = await vite.ssrLoadModule('/src/skins/typography.ts')
  const { resolveState, stateFields, supportsState } = await vite.ssrLoadModule('/src/skins/states.ts')
  const base = templateBase + `[Label.sample]
Text=晴天
Align=center
FontSize=18
Italic=1
State1When=Muted
State1Align=right
State1FontSize=22
State1Italic=0
State2When=Playing
State2Align=left
State2LetterSpacing=2`
  const item = layoutDocument(base).layout.items.at(-1)
  const render = player => resolvedTypography(item, resolveState(item, player).values)
  const both = render({ muted: true, playing: true })
  assert.deepEqual([both.align, both.fontSize, both.italic, both.letterSpacing], ['right', 22, false, 2])
  assert.equal(render({ playing: true }).align, 'left')
  assert.deepEqual(render({}), item)
  assert.deepEqual([item.align, item.fontSize, item.italic], ['center', 18, true])
  for (const f of FONT_FIELDS) {
    assert.ok(stateFields.includes(f.key))
    assert.equal(supportsState('label', f.key), true)
    assert.equal(supportsState('shape', f.key), false)
  }
  for (const bad of ['FontSize=0', 'Align=bottom', 'FontFamily=Foo, Bar', 'FontWeight=450']) {
    const invalid = base.replace('State1FontSize=22', 'State1' + bad)
    assert.throws(() => layoutDocument(invalid))
    const result = readLayout(invalid)
    assert.equal(result.issues.length, 1)
    assert.deepEqual(result.definitions[0].layout.items.at(-1).states.map(r => r.index), [2])
  }
})

test('统一属性的条件和数值绑定共用范围，文字对齐可暴露并恢复默认', async () => {
  const { BIND_TARGETS } = await vite.ssrLoadModule('/src/skins/bindings.ts')
  const { stateNumbers } = await vite.ssrLoadModule('/src/skins/states.ts')
  const { groupSelection, properties, defineComponent, instanceFields, overrideFields } =
    await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  for (const target of BIND_TARGETS) {
    const field = stateNumbers.find(f => f.key === target.name)
    assert.deepEqual([target.min, target.max], [field.min, field.max])
  }
  const doc = layoutDocument(templateBase + '[Label.sample]\nText=晴天\nAlign=center')
  const { referenceSections, referenceText } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const sections = referenceSections(doc.layout.items, [], {}, 'label.sample')
  for (const format of ['md', 'txt']) {
    const text = referenceText(sections, format)
    assert.ok(text.includes('State1Align=') && text.includes('State1FontSize='))
    assert.ok(text.includes('可作为组件参数') && text.includes('可绑定数值'))
  }
  const grouped = groupSelection(doc, ['label.sample'])
  const align = properties(grouped.doc, grouped.members[0]).find(f => f.field === 'Align')
  assert.equal(align.options.center, '居中')
  const packed = defineComponent(grouped, '标题', '文本', [], [{ ...align, checked: true }])
  const root = packed.layout.items.find(p => p.key === grouped.key)
  const changed = layoutDocument(overrideFields(packed, instanceFields(packed, root).fields, 'right'))
  assert.equal(changed.layout.items.find(p => p.key === 'label.sample').align, 'right')
  assert.equal(overrideFields(changed, instanceFields(changed, root).fields), packed.text)
})

test('滑杆封装优先显示实际配色，保留旧组件已经暴露的前景色', async () => {
  const { properties } = await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const base = templateBase + '[Progress]\nColor=#339944'
  const fields = text => {
    const doc = layoutDocument(text)
    return properties(doc, doc.layout.items.at(-1)).map(f => f.field)
  }
  assert.ok(fields(base).includes('FillColor'))
  assert.ok(fields(base).includes('TrackColor'))
  assert.ok(!fields(base).includes('Color'))
  assert.ok(fields(base + '\nExpose=[["Color","旧颜色","#339944"]]').includes('Color'))
})

test('文字样式沿用旧 Bold，按字段检查范围，缺失字体保留，实例恢复原值', async () => {
  const { groupSelection, properties, defineComponent, instanceFields, overrideFields } =
    await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const { fontStack, FONT_FIELDS } = await vite.ssrLoadModule('/src/skins/typography.ts')
  const base = templateBase + '[Label.sample]\nText=晴天\nBold=1\n'
  const old = layoutDocument(base).layout.items.at(-1)
  assert.equal(old.bold, true)
  assert.equal(old.fontWeight, undefined)
  assert.equal(fontStack(old.fontFamily), undefined)
  const doc = layoutDocument(base + 'FontFamily=未安装字体 A\nFontWeight=500\nItalic=true\nLetterSpacing=-1.25\nLineHeight=1.8')
  const item = doc.layout.items.at(-1)
  assert.deepEqual([item.fontWeight, item.bold, item.italic, item.letterSpacing, item.lineHeight], [500, true, true, -1.25, 1.8])
  assert.equal(fontStack(item.fontFamily), '"未安装字体 A", var(--mp-default-font)')
  for (const key of ['FontFamily=Foo, Bar', 'FontFamily=x"; color:red', 'FontWeight=450', 'Italic=yes', 'LetterSpacing=80', 'LineHeight=0']) {
    assert.throws(() => layoutDocument(base + key))
    const result = readLayout(base + key)
    assert.equal(result.issues.length, 1)
    assert.equal(result.definitions[0].layout.items.at(-1).bold, true)
  }
  const grouped = groupSelection(doc, ['label.sample'])
  const props = properties(grouped.doc, grouped.members[0]).filter(f => FONT_FIELDS.some(t => t.key === f.field))
  assert.equal(props.length, FONT_FIELDS.length)
  for (const p of props) p.checked = true
  const packed = defineComponent(grouped, '标题', '文本', [], props)
  const root = packed.layout.items.find(p => p.key === grouped.key)
  const font = instanceFields(packed, root).fields.find(f => f.field === 'FontFamily')
  const changed = layoutDocument(overrideFields(packed, [font], 'Arial'))
  assert.equal(changed.layout.items.find(p => p.key === 'label.sample').fontFamily, 'Arial')
  assert.equal(overrideFields(changed, instanceFields(changed, root).fields), packed.text)
})

test('页面、详情与效果按最近的独立容器隔离，复制组件只重写父级引用', async () => {
  const { createLocalState, localVisible, localConfigs } = await vite.ssrLoadModule('/src/skins/localState.ts')
  const { VISUALIZERS } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const deck = parseTemplate(COMPONENT_TEMPLATES.find(t => t.name === '三页播放器').ini)
  let doc = layoutDocument(templateBase)
  for (let i = 0; i < 2; i++) doc = layoutDocument(insertTemplate(doc, undefined, {}, deck).text)
  const { items } = doc.layout
  const configs = localConfigs(doc.layout)
  const build = scope => createLocalState(items.filter(p => p.scope === scope), configs.get(scope), Object.keys(VISUALIZERS))
  const first = build('container.deck'), second = build('container.deck-1')
  const find = key => items.find(p => p.key === key)
  assert.equal(find('cover.art-1').scope, 'container.deck-1')
  assert.equal(first.page, 'cover')
  await runActions(find('label.infotab').bindings.OnClick, { local: first })
  assert.equal(first.page, 'info')
  assert.equal(localVisible(find('label.clock'), first), false)
  await runActions(find('label.details').bindings.OnClick, { local: first })
  assert.ok(localVisible(find('label.clock'), first))
  assert.equal(second.page, 'cover')
  assert.equal(second.details, false)
  await runActions(['CloseDetails', 'OpenDetails', 'SetPage:lists'], { local: first })
  assert.ok(first.details && !localVisible(find('label.clock'), first))
  assert.equal(parseTemplate(captureTemplate(doc, find('container.deck-1'))).root.local.initialPage, 'cover')
})

test('双舱电台示例默认分屏，切换到双歌单时两个舱各自选曲', async () => {
  const { createLocalState, localConfigs, directoryScope, playlistScope } = await vite.ssrLoadModule('/src/skins/localState.ts')
  const { VISUALIZERS } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const ini = readFileSync(new URL('../../examples/skins/双舱电台/skin.ini', import.meta.url), 'utf8')
  const { definitions, issues } = readLayout(ini)
  assert.deepEqual(issues, [])
  const { layout } = definitions[0]
  const configs = localConfigs(layout)
  const decks = []
  for (const key of ['a', 'b']) {
    const scope = 'container.' + key
    const items = layout.items.filter(p => p.scope === scope)
    const local = createLocalState(items, configs.get(scope), Object.keys(VISUALIZERS))
    const find = name => items.find(p => p.key === name)
    assert.equal(local.page, key === 'a' ? 'disc' : 'library')
    await runActions(find('label.' + key + '-tab-library').bindings.OnClick, { local })
    assert.equal(local.page, 'library')
    const browse = (source, id, scope) => runActions(
      items.find(p => p.rows?.collection.source === source).bindings.OnRowActivate,
      { local, row: { id, scope, valid: () => true, pick: () => assert.fail('选中不应播放') } })
    await browse('playlists', key, directoryScope)
    await browse('local', 'song', playlistScope(key))
    decks.push(local)
  }
  assert.deepEqual(decks.map(d => d.playlist), ['a', 'b'])
  assert.deepEqual(decks.map(d => d.selection), ['a', 'b'].map(key => ({ id: 'song', scope: playlistScope(key) })))
})

test('跨组件页面跳转、非法持久化项、遮挡播放键和错误行来源给出诊断', () => {
  const base = templateBase + '[Container.c]\nWidth=180\nHeight=120\nLocalState=1\n'
  const child = '[Container.inner]\nParent=c\nWidth=120\nHeight=80\n[Label.item]\nParent=inner\nPage=我的歌单\n'
  const doc = layoutDocument(base + 'InitialPage=我的歌单\n' + child)
  assert.equal(doc.layout.items.at(-1).scope, 'container.c')
  for (const bad of ['Remember=page,__proto__', 'InitialPage=missing', 'Page=bad,page', 'DetailWhen=yes',
    child + '[Label.tab]\nOnClick=SetPage:我的歌单', '[Label.x]\nOnClick=SelectItem:@item.id',
    '[List.x]\nOnRowActivate=BrowsePlaylist:@item.id', '[Play]\nPage=p', 'Page=p\n[Play]\nParent=c',
    'DetailWhen=Closed\n[Play]\nParent=c']) {
    assert.throws(() => layoutDocument(base + bad), /第 \d+ 行/, bad)
  }
  const fallback = readLayout(base + child + '[Label.tab]\nOnClick=SetPage:我的歌单\nOnLongPress=ToggleDetails')
  assert.match(fallback.issues.join(), /OnClick/)
  assert.deepEqual(fallback.definitions[0].layout.items.at(-1).bindings, { OnLongPress: ['ToggleDetails'] })
})

test('联动只接收仍有效的行，歌单变化清空选中，速查与两种导出复用实际双栏模板', async () => {
  const { referenceSections, referenceText } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const { directoryScope, playlistScope } = await vite.ssrLoadModule('/src/skins/localState.ts')
  const ini = COMPONENT_TEMPLATES.find(t => t.name === '双栏歌单').ini
  const { items } = parseTemplate(ini)
  const local = {}
  const activate = (source, id, scope, valid = true) => runActions(
    items.find(p => p.rows?.collection.source === source).bindings.OnRowActivate,
    { local, row: { id, scope, valid: () => valid, pick: () => assert.fail('浏览不应播放') } })
  await activate('playlists', 'A', directoryScope)
  await activate('local', 'X', playlistScope('A'))
  await activate('playlists', 'B', directoryScope, false)
  assert.deepEqual(local.selection, { id: 'X', scope: playlistScope('A') })
  assert.equal(local.playlist, 'A')
  await activate('playlists', 'B', directoryScope)
  assert.equal(local.selection, undefined)
  const sections = referenceSections(items, [], {}, '')
  for (const format of ['md', 'txt']) {
    const text = referenceText(sections, format).replaceAll('\r\n', '\n')
    assert.ok(text.includes(ini.trim().replaceAll('\r\n', '\n')))
    assert.ok(text.includes('Remember=page,playlist') && text.includes('DataSource=local'))
  }
})

test('本机偏好按皮肤与容器隔离，仅恢复明确勾选且仍有效的状态，损坏存档或拒绝存储时安全回退', async () => {
  const { componentPreference } = await vite.ssrLoadModule('/src/stores/settings.ts')
  const { createLocalState, LOCAL_FIELDS } = await vite.ssrLoadModule('/src/skins/localState.ts')
  const { VISUALIZERS } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const storage = new Map()
  globalThis.window = { localStorage: { setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) ?? null } }
  const pref = componentPreference('external:a', 'container.x')
  const items = layoutDocument(templateBase + '[Label.a]\nPage=cover\n[Label.b]\nPage=info').layout.items
  const restore = remember => createLocalState(items, { remember }, Object.keys(VISUALIZERS), pref.read())
  const data = { page: 'info', details: true, effect: 'vortex', playlist: 'MyList', selection: { id: '1', scope: 'playlist:MyList' } }
  pref.save(data)
  assert.deepEqual(restore(Object.keys(LOCAL_FIELDS)), data)
  assert.deepEqual(restore(['details']), { page: 'cover', details: true, effect: 'bars' })
  assert.equal(componentPreference('external:b', 'container.x').read(), null)
  assert.equal(componentPreference('external:a', 'container.y').read(), null)
  pref.save({ ...data, page: 'gone', effect: 'bad', selection: {} })
  assert.deepEqual(restore(['page', 'effect', 'selection']), restore([]))
  window.localStorage.getItem = () => '{'
  window.localStorage.setItem = () => { throw Error('quota') }
  assert.equal(restore(['page']).page, 'cover')
  assert.doesNotThrow(() => pref.save(data))
})

test('动态文本沿用播放器状态、旧图层读法和功能上下文，缺少队列时使用备用文本', async () => {
  const { caption, TEXT_SOURCES } = await vite.ssrLoadModule('/src/skins/textBindings.ts')
  const player = { displayTitle: '春天', displayArtist: '乐队', currentTime: 24, duration: 60, playing: true }
  const context = { player, time: { value: '0:24 / 1:00' }, entries: () => ({}) }
  const show = textBind => caption({ kind: 'label', textBind, text: '备用' }, context)
  for (const kind of ['title', 'artist', 'time', 'currenttime', 'duration']) {
    assert.equal(show(kind), caption({ kind }, context))
  }
  assert.equal(show('state'), '播放')
  player.loading = true
  assert.equal(show('state'), '加载')
  player.errorMessage = '读取失败'
  assert.equal(show('state'), '错误')
  assert.equal(show('error'), '读取失败')
  assert.equal(show('queuesource'), '备用')
  context.entries = () => ({ queue: { sourcePlaylist: '午后', hint: '12 首' }, library: { hint: '3 份歌单' }, mode: { hint: '列表循环' } })
  assert.deepEqual(['queuesource', 'queuesize', 'playlistcount', 'mode'].map(show), ['午后', '12 首', '3 份歌单', '列表循环'])
  const base = templateBase + '[Label.one]\nText=备用\nTextBind='
  for (const key of Object.keys(TEXT_SOURCES)) {
    const doc = layoutDocument(base + key.toUpperCase())
    assert.equal(doc.layout.items[1].textBind, key)
    const cleared = layoutDocument(editSection(doc, 'label.one', { TextBind: '' }))
    assert.equal(caption(cleared.layout.items[1], context), '备用')
  }
  assert.throws(() => layoutDocument(base + 'constructor'), /未知文本来源/)
  assert.throws(() => layoutDocument(templateBase + '[Title]\nTextBind=artist'), /仅支持 Label/)
  const scan = readLayout(base + 'bad')
  assert.match(scan.issues[0], /TextBind/)
  assert.equal(scan.definitions[0].layout.items[1].text, '备用')
})

test('内嵌队列默认沿用原始行，自定义字段和配色可以复用和重置', () => {
  const base = layoutDocument(templateBase + '[Queue]\nInline=1')
  assert.equal(base.layout.items[1].rows, undefined)
  const customized = layoutDocument(editSection(base, 'queue', {
    RowLayout: 'Title, Index | Artist,Status', RowCover: 1, RowAction: 'Double', SelectedColor: '#123456',
  }))
  const part = customized.layout.items[1]
  assert.deepEqual(part.rows, { lines: [['title', 'index'], ['artist', 'status']], cover: true, action: 'double', height: 44 })
  const saved = parseTemplate(captureTemplate(customized, part))
  const inserted = layoutDocument(insertTemplate(layoutDocument(templateBase), undefined, {}, saved).text)
  assert.deepEqual(inserted.layout.items[1].rows, part.rows)
  assert.deepEqual(inserted.layout.items[1].colors, { SelectedColor: '#123456' })
  const reset = layoutDocument(editSection(customized, 'queue', { RowLayout: '', SelectedColor: '' }))
  assert.equal(reset.layout.items[1].rows, undefined)
  assert.equal(reset.layout.items[1].colors, undefined)
  const single = layoutDocument(editSection(base, 'queue', { RowLayout: 'Title' }))
  assert.deepEqual(single.layout.items[1].rows, { lines: [['title']], cover: false, action: 'single', height: 28 })
})

test('队列入口的独立手势与内嵌队列行操作切换时互不干扰', () => {
  const doc = layoutDocument(templateBase + '[Queue]\n[Queue.side]\nOnClick=Stop\nRowLayout=Title\nOnRowActivate=Next')
  assert.deepEqual(activeBindings(doc.layout.items.at(-1), {}), { OnClick: ['Stop'] })
  const inline = layoutDocument(editSection(doc, 'queue.side', { Inline: 1 }))
  assert.deepEqual(activeBindings(inline.layout.items.at(-1), {}), { OnRowActivate: ['Next'] })
  const button = layoutDocument(editSection(inline, 'queue.side', { Inline: 0 }))
  assert.deepEqual(activeBindings(button.layout.items.at(-1), {}), { OnClick: ['Stop'] })
  assert.doesNotThrow(() => layoutDocument(templateBase + '[Queue.alt]\nOnClick=OpenGroup:g\n[Shape.x]\nGroup=g'))
  assert.throws(() => layoutDocument(templateBase + '[Queue.alt]\nOnRowActivate=OpenGroup:g\n[Shape.x]\nGroup=g'), /缺少开关/)
})

test('当前列表项随行激活传入，不把歌曲 ID 作为配置或全局变量', async () => {
  const base = templateBase + '[Queue]\nInline=1\nRowLayout=Title\nOnRowActivate='
  const item = layoutDocument(base + 'picktrack:@ITEM.ID,SetMode:repeat-one\nOnRowActivateWhen=Playing').layout.items[1]
  assert.equal(activeBindings(item, { playing: false }), undefined)
  const steps = activeBindings(item, { playing: true }).OnRowActivate
  assert.deepEqual(steps, ['PickTrack:@item.id', 'SetMode:repeat-one'])
  const calls = []
  for (const id of ['song:A', 'song,B']) {
    await runActions(steps, { row: { id, pick: value => calls.push(value) }, nextMode: mode => calls.push(mode) })
  }
  assert.deepEqual(calls, ['song:A', 'repeat-one', 'song,B', 'repeat-one'])
  for (const bad of ['PickTrack', 'PickTrack:wrong', 'PickTrack:@player.volume', 'SetVolume:@item.id']) {
    assert.throws(() => layoutDocument(base + bad), /OnRowActivate/)
  }
  assert.throws(() => bindAction('PickTrack:@item.id'), /OnClick/)
  assert.throws(() => layoutDocument(templateBase + '[Cover]\nOnRowActivate=Play'), /OnRowActivate/)
  const rows = layoutDocument(base + 'PickTrack:@item.id\nOnClick=Play').layout.items[1]
  assert.deepEqual(activeBindings(rows, {}), { OnRowActivate: ['PickTrack:@item.id'] })
  assert.throws(() => layoutDocument(base + 'Play\nOnClick=PickTrack:@item.id'), /OnClick/)
  assert.throws(() => layoutDocument(base + 'OpenGroup:info\n[Artist]\nGroup=info'), /Toggle.info/)
  const scan = readLayout(base + 'PickTrack:@item.unknown')
  assert.match(scan.issues.join(), /OnRowActivate/)
  assert.equal(scan.definitions[0].layout.items[1].bindings, undefined)
})

test('集合列表重复插入，保留区分大小写的歌单 ID、可选字段、排列和当前行动作', async () => {
  const { ROW_FIELDS, playlistRow } = await vite.ssrLoadModule('/src/skins/queueRows.ts')
  const base = templateBase + '[List.left]\nDataSource=Playlists\n[List.right]\nDataSource=Playlist\nPlaylistId=Mix-A\n'
  const doc = layoutDocument(base + 'Direction=Horizontal\nRowLayout=id,playing|selected\nRowButton=0\nRowGap=8\nOnRowActivate=PickTrack:@item.id')
  const [, directory, fixed] = doc.layout.items
  assert.equal(directory.rows.collection.source, 'playlists')
  assert.equal(directory.rows.height, 56)
  assert.deepEqual(fixed.rows.collection, { source: 'playlist', playlistId: 'Mix-A', direction: 'horizontal', width: 128, gap: 8, button: false })
  assert.deepEqual(fixed.bindings.OnRowActivate, ['PickTrack:@item.id'])
  assert.deepEqual(parseTemplate(captureTemplate(doc, fixed)).root.rows, fixed.rows)
  const track = playlistRow({ id: 'MiX', name: '收藏', items: [{ cover: 'img' }] })
  const row = { track, index: 2, selected: true, playing: false }
  assert.equal(ROW_FIELDS.id.read(row), 'MiX')
  assert.equal(ROW_FIELDS.index.read(row), 3)
  assert.equal(ROW_FIELDS.title.read(row), '收藏')
  assert.equal(ROW_FIELDS.count.read(row), '1 首')
  assert.equal(ROW_FIELDS.selected.read(row), '✓')
  assert.equal(ROW_FIELDS.playing.read(row), '')
  assert.equal(track.cover, 'img')
})

test('表单输入、提交与结果模板共用配置，非法任务不会执行或回退成搜索', async () => {
  const { referenceSections, referenceText } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const { TASKS } = await vite.ssrLoadModule('/src/features/tasks.ts')
  const { FORM_FIELDS } = await vite.ssrLoadModule('/src/skins/forms.ts')
  const ini = readFileSync(new URL('../../examples/skins/寻声/skin.ini', import.meta.url), 'utf8')
  const { definitions, issues } = readLayout(ini)
  assert.deepEqual(issues, [])
  const { items } = definitions[0].layout
  assert.equal(items.find(p => p.kind === 'list').rows.collection.source, 'search')
  assert.equal(items.find(p => p.submit?.task === 'search').submit.openGroup, 'results')
  const sections = referenceSections(items, [], {}, '')
  for (const format of ['txt', 'md']) {
    const text = referenceText(sections, format)
    for (const key of Object.keys(TASKS)) assert.ok(text.includes('Task=' + key))
    for (const key of Object.keys(FORM_FIELDS)) assert.ok(text.includes('FieldBind=' + key))
  }
  const doc = layoutDocument(ini)
  for (const task of Object.keys(TASKS)) {
    const next = layoutDocument(editSection(doc, 'submit.save', { Task: task, RunningText: '等待' }))
    const changed = next.layout.items.find(p => p.key === 'submit.save')
    assert.equal(changed.submit.task, task)
    assert.equal(changed.submit.running, '等待')
    assert.ok(next.text.includes('OpenGroup=results'))
  }
  for (const bad of ['[Field.a]\nFieldBind=__proto__', '[Submit.a]\nTask=constructor']) {
    const text = templateBase + bad
    assert.throws(() => layoutDocument(text), /第 \d+ 行/)
    assert.match(readLayout(text).issues.join(), /已停用此表单控件/)
    assert.deepEqual(readLayout(text).definitions[0].layout.items.map(p => p.kind), ['play'])
  }
  assert.throws(() => layoutDocument(templateBase + '[Submit.a]\nOpenGroup=missing'), /找不到分组/)
  assert.throws(() => layoutDocument(templateBase + '[Label.a]\nOnClick=Download'), /OnClick/)
  assert.throws(() => layoutDocument(templateBase.replace('[Play]', 'OnPlay=RunSearch\n[Play]')), /OnPlay/)
  const label = layoutDocument(templateBase + '[Label.a]\nOnClick=RunSearch').layout.items.at(-1)
  let count = 0
  await runActions(label.bindings.OnClick, { search: () => count++ })
  assert.equal(count, 1)
})

test('搜索按次筛选站点，混合结果保留可用项，清空使迟到的响应失效', async () => {
  const { useSearchStore } = await vite.ssrLoadModule('/src/stores/search.ts')
  const { SEARCH_SOURCES } = await vite.ssrLoadModule('/src/search/hostSources.ts')
  const store = useSearchStore(createPinia())
  const original = SEARCH_SOURCES.map(s => s.search)
  const [first, second] = SEARCH_SOURCES
  const item = { id: 'same', title: 'test', source: first.key }
  try {
    store.song = 'test'
    const calls = []
    for (const s of SEARCH_SOURCES) s.search = async () => {
      calls.push(s.key)
      return s === first ? { ok: true, items: [item] } : { ok: false, items: [], error: '离线' }
    }
    assert.equal(store.feedback.state, 'idle')
    await store.search(second.key)
    assert.deepEqual(calls, [second.key])
    assert.equal(store.feedback.state, 'failure')
    await store.search()
    assert.equal(store.activePanels.length, SEARCH_SOURCES.length)
    assert.equal(store.feedback.state, 'success')
    assert.match(store.feedback.detail, /离线/)
    assert.equal(store.results.size, 1)
    const scope = store.resultScope
    let finish
    first.search = () => new Promise(resolve => { finish = resolve })
    const pending = store.search(first.key)
    assert.equal(store.feedback.state, 'running')
    assert.notEqual(store.resultScope, scope)
    assert.equal(store.results.size, 0)
    await store.search(second.key)
    assert.equal(store.feedback.state, 'running')
    store.clear()
    finish({ ok: true, items: [item] })
    await pending
    assert.equal(store.feedback.state, 'idle')
    assert.equal(store.results.size, 0)
  } finally {
    SEARCH_SOURCES.forEach((s, i) => { s.search = original[i] })
    store.$dispose()
  }
})

test('非法集合配置单独拒绝，不退回操作当前队列，旧 Queue 保留默认面板', () => {
  assert.throws(() => layoutDocument(templateBase + '[Artist]\nGroup=info\n[List.a]\nOnRowActivate=OpenGroup:info'), /缺少开关/)
  for (const bad of ['DataSource=Unknown', 'DataSource=Playlist', 'RowGap=-1', 'RowButton=yes',
    'Direction=Grid', 'RowWidth=9999', 'RowLayout=title,title', 'RowLayout=unknown']) {
    const ini = templateBase + '[Queue]\n[List.bad]\n' + bad
    assert.throws(() => layoutDocument(ini), /第 \d+ 行/)
    const { issues, definitions } = readLayout(ini)
    assert.match(issues.join(), /停用此列表/)
    assert.deepEqual(definitions[0].layout.items.map(item => item.kind), ['play', 'queue'])
    assert.equal(definitions[0].layout.items[1].rows, undefined)
  }
})

test('一万首歌曲只计算可见窗口，头部增删保持 ID 和行内偏移', async () => {
  const { rowRange, anchoredOffset } = await vite.ssrLoadModule('/src/features/useRowWindow.ts')
  const items = Array.from({ length: 10000 }, (_, id) => ({ id: String(id) }))
  const { first, end } = rowRange(items.length, 6007, 180, 60)
  assert.ok(first <= 100 && end >= 104 && end - first <= 10)
  assert.equal(anchoredOffset(items, items.slice(5), 6007, 60), 5707)
  assert.equal(anchoredOffset(items, items.slice().reverse(), 6007, 60), 9899 * 60 + 7)
  assert.equal(anchoredOffset(items, [], 6007, 60), 0)
  assert.equal(rowRange(items.length, 599950, 180, 60).end, 10000)
})

test('队列拒绝无效的行配置，扫描时保留原始列表并提示作者', () => {
  const base = templateBase + '[Queue]\nInline=1\nRowLayout='
  for (const value of ['artist', 'title,title', 'title|index|artist', 'Title|', 'title,unknown',
    'title\nRowAction=purge', 'Title\nRowHeight=161', 'Title\nRowCover=2', 'Title\nSelectedColor=blue']) {
    const key = (base + value).split('\n').at(-1).split('=')[0]
    assert.throws(() => layoutDocument(base + value), new RegExp(key, 'i'))
    const scan = readLayout(base + value)
    assert.match(scan.issues.join(), /原始列表行/)
    assert.doesNotMatch(scan.issues.join(), /未知属性/)
    assert.equal(scan.definitions[0].layout.items[1].rows, undefined)
  }
  assert.throws(() => layoutDocument(base + 'title\nCurrentColor=red'), /currentcolor/i)
})

test('滑杆配色可独立覆盖和清空，不改变旧 Color 或其他图层', () => {
  const original = '[Window]\nWidth=400\nHeight=120\n[Play]\n[Progress]\nColor=#aaaaaa\n[Volume]'
  const doc = layoutDocument(original)
  assert.equal(doc.layout.items[1].colors, undefined)
  const next = layoutDocument(editSection(doc, 'progress', { FillColor: '#abcdef', TrackColor: '#123456' }))
  assert.deepEqual(next.layout.items[1].colors, { FillColor: '#abcdef', TrackColor: '#123456' })
  assert.equal(next.layout.items[1].color, '#aaaaaa')
  assert.equal(next.layout.items[2].colors, undefined)
  const reset = layoutDocument(editSection(next, 'progress', { FillColor: '' }))
  assert.deepEqual(reset.layout.items[1].colors, { TrackColor: '#123456' })
  const invalid = original + '\nFillColor=red'
  assert.throws(() => layoutDocument(invalid), /fillcolor/)
  const { issues } = parseSkinFolders({ folders: [{ name: 'invalid', ini: invalid, assets: {} }], warnings: [] })
  assert.match(issues.join(), /Volume.*fillcolor/i)
})

test('开关两张状态图分别参与素材检查，共用时只计一次', () => {
  const ini = '[Window]\nWidth=300\nHeight=100\n[Play]\n[Toggle.test]\nSource=art-1.png\nClosedSource=art-2.png'
  const { layout } = layoutDocument(ini)
  const toggle = layout.items.at(-1)
  assert.deepEqual(imageSlots(layout, toggle), [['source', '展开图'], ['closedSource', '收起图']])
  assert.deepEqual(imageSlots(layout, { ...toggle, hotspot: true }), [])
  const sizes = { 'art-1': { width: 48, height: 48 }, 'art-2': { width: 16, height: 16 } }
  const report = text => checkArtwork(layoutDocument(text).layout, sizes, 1, 1).map(q => [q.key, q.low])
  assert.deepEqual(report(ini), [['art-1', false], ['art-2', true]])
  assert.deepEqual(report(ini.replace('art-2', 'art-1')), [['art-1', false]])
  assert.deepEqual(report(ini.replace('art-2.png', '')), [['art-1', false]])
  assert.throws(() => layoutDocument(ini.replace('art-2', 'unknown')), /closedsource/)
})

test('布局定义驱动滑杆素材、功能占位和图片能力', async () => {
  const { PART_DEFINITIONS, canAnimate, isLayoutFeature } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const { layout } = layoutDocument('[Window]\nWidth=480\nHeight=160\n[Play]\n[Progress]\n[Volume]\n[Mute]\n[Image.a]\nSource=art-1')
  const keys = kind => imageSlots(layout, layout.items.find(p => p.kind === kind)).map(([key]) => key)
  assert.deepEqual(keys('progress'), ['ProgressTrackSource', 'ProgressFillSource', 'ProgressThumbSource', 'positionMap'])
  assert.deepEqual(keys('volume'), ['VolumeTrackSource', 'VolumeThumbSource', 'positionMap'])
  assert.equal(isLayoutFeature('volume'), true)
  assert.equal(isLayoutFeature('progress'), false)
  assert.equal(canAnimate('image'), true)
  assert.deepEqual(PART_DEFINITIONS.progress.size, [144, 8])
  assert.equal(layout.items.find(p => p.kind === 'progress').height, 6)
})

test('速查表覆盖真实清单，并按当前图层、分组、素材和样式变化', async () => {
  const { referenceSections } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const { LAYOUT_PARTS, DRAWER_PROGRESS } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const { PLAYBACK_VARIABLES, CSS_PROPERTIES, CSS_FUNCTIONS, partSelector, musicVariable, artVariable } = await vite.ssrLoadModule('/src/skins/skinCss.ts')
  const { MUSIC_CHANNELS } = await vite.ssrLoadModule('/src/playback/music.ts')
  const { EVENTS, CONDITIONS, actionOptions } = await vite.ssrLoadModule('/src/skins/interactions.ts')
  const { items } = layoutDocument(combo + 'OpenGroup:info\n[Shape.唱臂]').layout
  const sections = referenceSections(items, ['cover'], { play: url }, 'shape.唱臂', { '--mp-extra': '32px', '--mp-progress': '0.5' })
  const entries = sections.flatMap(s => s.rows)
  for (const s of sections) assert.equal(new Set(s.rows.map(r => r.code)).size, s.rows.length, s.title)
  const codes = entries.map(row => row.code)
  assert.ok(codes.includes('OpenWhen=Playing'))
  for (const key of LAYOUT_PARTS) assert.ok(codes.some(code => code.split(/[.\]]/)[0] === '[' + key), key)
  for (const key of [DRAWER_PROGRESS, ...Object.keys(PLAYBACK_VARIABLES), ...MUSIC_CHANNELS.map(musicVariable), ...ASSET_KEYS.map(artVariable), '--mp-extra'])
    assert.equal(codes.filter(code => code.startsWith('var(' + key + ')') || code.startsWith('var(' + key + ',')).length, 1, key)
  for (const key of [...Object.keys(CONDITIONS), ...actionOptions(items).map(a => a.key),
    ...Object.keys(EVENTS).flatMap(k => [k + '=', k + 'When=Playing']),
    ...[...CSS_PROPERTIES].map(p => p + ': '), ...[...CSS_FUNCTIONS].map(fn => fn + '()'), partSelector('shape.唱臂')])
    assert.ok(codes.includes(key), key)
  assert.match(entries.find(row => row.code === 'var(--mp-art-play)').hint, /已提供/)
  const fresh = referenceSections([], [], {}, '').flatMap(s => s.rows.map(r => r.code))
  assert.ok(!fresh.includes('OpenGroup:info') && !fresh.includes(partSelector('shape.唱臂')))
})

test('速查表导出全部分类、提示和多行代码，保留当前图层，Markdown 和纯文本可独立使用', async () => {
  const { referenceSections, referenceText } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const { items } = layoutDocument(combo + 'OpenGroup:info\n[Shape.唱臂]').layout
  const sections = referenceSections(items, [], { play: url }, 'shape.唱臂', { '--mp-extra': '32px' })
  const md = referenceText(sections, 'md')
  const txt = referenceText(sections, 'txt')
  assert.ok(md.startsWith('# 皮肤速查表\r\n'))
  assert.ok(txt.startsWith('皮肤速查表\r\n'))
  assert.ok(md.includes('```ini\r\n[Window]\r\nWidth=640\r\nHeight=120\r\n```'))
  assert.ok(!txt.includes('```'))
  for (const section of sections) {
    const name = section.css ? 'skin.css' : 'skin.ini'
    assert.ok(md.includes('## ' + section.title + ' · ' + name))
    assert.ok(txt.includes('【' + section.title + '】 ' + name))
    for (const text of [md, txt]) {
      assert.ok(text.includes(section.note))
      for (const { code, hint } of section.rows) {
        assert.ok(text.includes(code.replaceAll('\n', '\r\n')), code)
        assert.ok(text.includes(hint), hint)
      }
      assert.ok(text.includes('shape.唱臂') && text.includes('OpenGroup:info') && text.includes('32px'))
      assert.ok(!text.includes(url))
    }
  }
})

const bindAction = value => layoutDocument(templateBase + '[Cover]\nOnClick=' + value).layout.items[1].bindings.OnClick

test('步长沿用播放器默认值，秒数、比例和百分比支持小数，零值保留', async () => {
  const { VOLUME_STEP, SEEK_SECONDS } = await vite.ssrLoadModule('/src/playback/levels.ts')
  const volume = [], seeks = []
  const player = {
    currentTime: 50, effectiveVolume: .5, duration: 120, hasDuration: true,
    setVolume: value => volume.push(value), seekTo: value => seeks.push(value),
  }
  await runActions(bindAction('VolumeUp,VolumeDown,SeekForward,SeekBackward'), { player })
  assert.deepEqual(volume, [.5 + VOLUME_STEP, .5 - VOLUME_STEP])
  assert.deepEqual(seeks, [50 + SEEK_SECONDS, 50 - SEEK_SECONDS])
  await runActions(bindAction('SetVolume:0, VolumeUp:12.5%,VolumeDown:25,seekforward:30,SeekBackward:2.5,SeekTo:0,SeekTo:50%,SeekTo:3.5'), { player })
  assert.deepEqual(volume.slice(2), [0, .625, .25])
  assert.deepEqual(seeks.slice(2), [80, 47.5, 0, 60, 3.5])
  player.hasDuration = false
  await runActions(bindAction('SeekTo:25%,SeekTo:30'), { player })
  assert.equal(seeks.length, 7)
})

test('动作按步骤读取实时秒数或比例，输入、播放器和分组状态按实例隔离', async () => {
  const doc = layoutDocument(combo + 'OpenGroup:info,WaitDrawer,SetVolume:@Local.Drawer.info,SeekTo:@player.volume')
  const calls = []
  const player = {
    hasDuration: true, duration: 200, currentTime: 42, effectiveVolume: .5,
    setVolume(value) { calls.push(value); this.effectiveVolume = value },
    seekTo: value => calls.push(value),
  }
  let position = 0
  const ctx = {
    player, input: { x: .125, y: .375 }, ratio: { value: .25 }, sources: actionSources(doc.layout.items),
    toggle() {}, async waitDrawer() { position = .75; return true }, groupProgress: () => position,
  }
  await runActions(doc.layout.items.at(-1).bindings.OnClick, ctx)
  assert.deepEqual(calls, [.75, 150])
  await runActions(bindAction('SeekTo:@input.x,SetVolume:@input.y,SeekForward:@player.currenttime,SetVolume:@player.progress,SeekTo:@player.duration'), ctx)
  assert.deepEqual(calls.slice(2), [25, .375, 84, .25, 200])
  await runActions(bindAction('SeekTo:@input.x,SetVolume:@input.y,SetVolume:30%'), { ...ctx, input: undefined })
  assert.deepEqual(calls.slice(7), [.3])
  player.hasDuration = false
  await runActions(bindAction('SetVolume:@player.progress,SeekForward:@player.duration,VolumeDown:@input.x,SetVolume:@input.x'), { ...ctx, input: { x: 0 } })
  assert.deepEqual(calls.slice(8), [0])
})

test('参数来源按单位和当前分组校验，不允许表达式、未知字段或动态功能 ID', () => {
  for (const bad of ['SeekForward:@player.volume', 'SetVolume:@player.duration', 'OpenPanel:@player.progress',
    'Play:@input.x', 'SetMode:@input.x', 'SeekTo:@local.drawer.nope', 'SeekTo:@player.duration/2',
    'SetVolume:@input.x%', 'SetVolume:@input.constructor']) {
    assert.throws(() => bindAction(bad), /OnClick/)
  }
  const scan = readLayout(templateBase + '[Cover]\nOnClick=Next,SetVolume:@player.currenttime\nOnWheelUp=VolumeUp')
  assert.match(scan.issues.join(), /来源/)
  assert.deepEqual(scan.definitions[0].layout.items.at(-1).bindings, { OnWheelUp: ['VolumeUp'] })
})

test('播放与暂停只在状态允许时执行，原切换和切歌语义保留', async () => {
  const calls = []
  const player = {
    canPlay: true, canPause: false, canPrevious: true, canNext: true, transport: true,
    play() { this.canPause = true; calls.push('play') }, pause() { this.canPause = false; calls.push('pause') },
    previous: () => calls.push('previous'), next: () => calls.push('next'), onPlayButton: () => calls.push('toggle'),
  }
  await runActions(bindAction('Play,Play,Pause,Pause,PlayPause,Previous,Next'), { player })
  player.canPlay = player.transport = false
  await runActions(bindAction('Play,Pause,PlayPause,Previous,Next'), { player })
  assert.deepEqual(calls, ['play', 'pause', 'toggle', 'previous', 'next'])
})

test('播放模式和面板选项只来自已有注册表，速查表示例均能写回动作', async () => {
  const { PLAYBACK_MODES } = await vite.ssrLoadModule('/src/playlist/modes.ts')
  const { PANEL_LABELS } = await vite.ssrLoadModule('/src/features/registry.ts')
  const { referenceSections } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const examples = referenceSections([], [], {}, '').flatMap(section => section.rows.map(row => row.code))
  const calls = []
  for (const [action, values] of [['SetMode', PLAYBACK_MODES], ['OpenPanel', Object.keys(PANEL_LABELS)]]) {
    for (const value of values) {
      const key = action + ':' + value
      assert.ok(examples.includes(key))
      await runActions(bindAction(key.toUpperCase()), {
        nextMode: mode => calls.push('SetMode:' + mode), openPanel: id => calls.push('OpenPanel:' + id),
      })
      assert.equal(calls.at(-1), key)
    }
  }
  const sequence = bindAction('SeekForward:30,SetMode:repeat-one,OpenPanel:queue')
  assert.deepEqual(sequence, ['SeekForward:30', 'SetMode:repeat-one', 'OpenPanel:queue'])
})

test('无效参数拒绝整条手势，扫描保留同层的其他事件，播放键单击仍受保护', () => {
  for (const bad of ['Play:1', 'Next:', 'SetMode', 'SetMode:other', 'OpenPanel:download', 'OpenPanel:logs',
    'OpenPanel:constructor', 'VolumeUp:0', 'VolumeDown:-1', 'SetVolume:101%', 'SetVolume:', 'SeekForward:20%',
    'SeekForward:NaN', 'SeekBackward:0', 'SeekTo:-1', 'SeekTo:100.01%', 'SeekTo:1e4', 'SeekTo:30:0', 'SeekTo:']) {
    const ini = templateBase + '[Cover]\nOnClick=Next,' + bad + '\nOnWheelUp=VolumeUp:10%'
    assert.throws(() => layoutDocument(ini), /OnClick/)
    const scan = readLayout(ini)
    assert.match(scan.issues.join(), /OnClick/)
    assert.deepEqual(scan.definitions[0].layout.items[1].bindings, { OnWheelUp: ['VolumeUp:10%'] })
  }
  assert.throws(() => layoutDocument(templateBase + 'OnClick=Play'), /OnClick/)
})

test('组合动作按序执行，只有打开或切换才能提供分组入口', () => {
  const doc = layoutDocument(combo + 'OpenGroup:info, NextEffect, closegroup:INFO')
  const calls = []
  runActions(doc.layout.items.at(-1).bindings.OnClick, {
    toggle: (...args) => calls.push(args), nextEffect: () => calls.push('effect'),
  })
  assert.deepEqual(calls, [['info', true], 'effect', ['info', false]])
  assert.throws(() => layoutDocument(combo + 'CloseGroup:info'), /Toggle.info/)
  assert.throws(() => layoutDocument(combo + 'OpenGroup:info,unknown'), /OnClick/)
  assert.throws(() => layoutDocument(combo + 'OpenGroup:info' + ',Next'.repeat(8)), /OnClick/)
})

test('串联等待前一组完成，取消后不执行剩余动作，拒绝孤立等待', async () => {
  const sequence = layoutDocument(combo + 'OpenGroup:info, waitdrawer, NextEffect').layout.items.at(-1).bindings.OnClick
  for (const completed of [true, false]) {
    const calls = []
    let finish
    const task = runActions(sequence, {
      toggle: group => calls.push(group),
      waitDrawer: group => new Promise(resolve => { calls.push('wait:' + group); finish = resolve }),
      nextEffect: () => calls.push('effect'),
    })
    assert.deepEqual(calls, ['info', 'wait:info'])
    finish(completed)
    await task
    assert.equal(calls.includes('effect'), completed)
  }
  for (const value of ['WaitDrawer,OpenGroup:info', 'OpenGroup:info,WaitDrawer', 'Next,WaitDrawer,OpenGroup:info'])
    assert.throws(() => layoutDocument(combo + value), /OnClick/)
})

test('同名组按实例隔离，撤销和卸载时不必等待下一帧', async () => {
  const { useSkinMotion } = await vite.ssrLoadModule('/src/skins/useSkinMotion.ts')
  const frames = new Set()
  globalThis.requestAnimationFrame = callback => { frames.add(callback); return callback }
  globalThis.cancelAnimationFrame = callback => frames.delete(callback)
  const player = effectScope(), preview = effectScope()
  try {
    const first = player.run(() => useSkinMotion({ value: undefined }))
    const second = preview.run(() => useSkinMotion({ value: undefined }))
    const original = first.waitDrawer('info')
    const replacement = first.waitDrawer('info')
    const queue = first.waitDrawer('queue')
    const separate = second.waitDrawer('info')
    assert.equal(await original, false)
    assert.equal(frames.size, 3)
    first.cancel('info')
    assert.equal(await replacement, false)
    assert.equal(frames.size, 2)
    player.stop()
    assert.equal(await queue, false)
    assert.equal(frames.size, 1)
    preview.stop()
    assert.equal(await separate, false)
    assert.equal(frames.size, 0)
  } finally {
    player.stop()
    preview.stop()
    delete globalThis.requestAnimationFrame
    delete globalThis.cancelAnimationFrame
  }
})

test('条件按播放快照筛选手势，保留原绑定，播放键始终可见', () => {
  const ini = combo + 'OpenGroup:info\nOnClickWhen=playing\nVisibleWhen=Muted\nOnWheelUp=VolumeUp'
  const item = layoutDocument(ini).layout.items.at(-1)
  assert.deepEqual(activeBindings(item, { playing: false }), { OnWheelUp: ['VolumeUp'] })
  assert.deepEqual(activeBindings(item, { playing: true }), item.bindings)
  assert.equal(matchesCondition(item.visibleWhen, { muted: true }), true)
  assert.equal(matchesCondition('Error', { errorMessage: '' }), false)
  assert.throws(() => layoutDocument(ini.replace('playing', 'unknown')), /onclickwhen/)
  assert.throws(() => layoutDocument(ini + '\n[Play]\nVisibleWhen=Muted'), /visiblewhen/)
})

const key = 'music-player.skin.v1'
const vinyl = { id: 'external:vinyl', label: '黑胶', desktopWidth: 560, base: 'aqua' }
const url = 'skin://images/' + 'a'.repeat(64)

test('画布按实际倍率拖动，取消不留历史，连续移动只撤销一次，微调沿用同一文档', async t => {
  const { useLayoutCanvas } = await vite.ssrLoadModule('/src/skins/editor/useLayoutCanvas.ts')
  const draft = useLayoutDocument(templateBase + '[Label.a]\nText=A\nX=80\nY=40\nWidth=120')
  const items = computed(() => draft.layout.value.items)
  const item = computed(() => items.value.find(p => p.key === 'label.a'))
  const layer = { dataset: { part: 'label.a' }, matches: () => true, closest: () => layer, getClientRects: () => [{}] }
  globalThis.document = { elementsFromPoint: () => [layer] }
  t.after(() => { delete globalThis.document })
  let captured
  const frame = {
    contains: element => element === layer,
    querySelectorAll: () => [layer],
    getBoundingClientRect: () => ({ width: 320, height: 90, top: 0, left: 0 }),
    focus() {},
    setPointerCapture(id) { captured = id },
    hasPointerCapture(id) { return captured === id },
    releasePointerCapture() { captured = undefined },
  }
  const canvas = useLayoutCanvas(draft, {}, {
    board: ref(), frame: ref(frame), items, item, extra: ref([]), saving: ref(false),
    select: key => assert.equal(key, 'label.a'), change: text => draft.apply(text),
  })
  const pointer = (clientX, pointerId = 1) => ({
    button: 0, pointerId, clientX, clientY: 25,
    target: layer,
  })
  canvas.begin(pointer(45))
  canvas.move(pointer(55))
  assert.equal(item.value.x, 100)
  canvas.finish(true, pointer(55, 2))
  assert.equal(captured, 1)
  canvas.finish(true, pointer(55))
  assert.equal(captured, undefined)
  assert.equal(item.value.x, 80)
  assert.equal(draft.canUndo.value, false)

  canvas.snap.value = true
  canvas.begin(pointer(45))
  canvas.move(pointer(51))
  canvas.move(pointer(56))
  canvas.finish(false, pointer(56))
  assert.equal(item.value.x, 104)
  assert.equal(canvas.interacting.value, false)
  canvas.nudge({ key: 'ArrowLeft', shiftKey: true, preventDefault() {} })
  assert.equal(item.value.x, 94)
  draft.history(false)
  assert.equal(item.value.x, 104)
  draft.history(false)
  assert.equal(item.value.x, 80)
  assert.equal(draft.canUndo.value, false)
})

test('删除图层包含隐藏后代和重复区块，保留 BOM、注释、相邻区块与图片', () => {
  const text = '\uFEFF[Label.secret]\r\nParent=in\r\nVisible=0\r\n' + templateBase +
    '[Container.in]\r\nParent=OUT\r\nVisible=0\r\n[Container.out]\r\nWidth=160\r\nHeight=100\r\n' +
    '[Label.secret]\r\nText=old\r\nText=new\r\n; 备注\r\n[Artist]\r\nX=4'
  const draft = useLayoutDocument(text, { play: 'art' })
  const result = removeLayers(draft.doc.value, ['window', 'container.out', 'container.in'])
  assert.equal(result.count, 3)
  assert.equal(result.text, '\uFEFF' + templateBase + '; 备注\r\n[Artist]\r\nX=4')
  assert.equal(draft.apply(result.text), true)
  assert.equal(draft.assets.value.play, 'art')
  draft.history()
  assert.equal(draft.doc.value.text, text)
})

test('删除图层导致主播放键或分组唯一开关缺失时，拒绝整次修改', () => {
  for (const [text, key] of [
    [templateBase + 'Parent=body\n[Container.body]\nWidth=180\nHeight=120', 'container.body'],
    [templateBase + '[Artist]\nGroup=info\n[Toggle.info]\nTarget=info', 'toggle.info'],
  ]) {
    const draft = useLayoutDocument(text)
    assert.equal(draft.apply(removeLayers(draft.doc.value, [key]).text), false)
    assert.equal(draft.doc.value.text, text)
    assert.equal(draft.canUndo.value, false)
  }
})

test('布局草稿把原文与图片一起撤销，非法修改不会清空重做或写入图片', () => {
  const ini = '[Window]\nWidth=200\nHeight=90\n[Play]\nX=2'
  const draft = useLayoutDocument(ini, { play: url })
  const changed = editSection(draft.doc.value, 'play', { X: 20 })
  assert.equal(draft.apply(changed, { play: 'new' }), true)
  assert.equal(draft.assets.value.play, 'new')
  draft.history()
  assert.equal(draft.doc.value.text, ini)
  assert.equal(draft.assets.value.play, url)
  assert.equal(draft.dirty.value, false)
  assert.equal(draft.apply(ini + '\nVisible=0', { play: 'wrong' }), false)
  assert.equal(draft.imageCount.value, 0)
  draft.history(true)
  assert.equal(draft.doc.value.text, changed)
  assert.equal(draft.assets.value.play, 'new')
  draft.apply(changed, {})
  assert.equal(draft.assets.value.play, url)
  draft.history()
  assert.equal(draft.assets.value.play, 'new')
})

test('连续编辑以按下时的文档为准，越界保留有效帧，取消和回到原位均保留重做', () => {
  const draft = useLayoutDocument('')
  assert.equal(draft.isStarter, true)
  assert.equal(draft.hasChanges.value, true)
  assert.equal(draft.dirty.value, false)
  const original = draft.doc.value
  const move = (doc, dx) => editSection(doc, 'play', { X: doc.layout.items.find(p => p.key === 'play').x + dx })
  draft.apply(move(original, 2))
  draft.history()
  for (const cancel of [true, false]) {
    draft.beginEdit()
    draft.previewEdit(doc => move(doc, 5))
    draft.previewEdit(doc => move(doc, 9))
    draft.previewEdit(doc => move(doc, 9999))
    draft.history(true)
    assert.equal(draft.doc.value.text, move(original, 9))
    assert.equal(draft.canUndo.value, false)
    if (!cancel) draft.previewEdit(doc => doc.text)
    draft.finishEdit(cancel)
    assert.equal(draft.dirty.value, false)
    assert.equal(draft.canRedo.value, true)
  }
  draft.history(true)
  assert.equal(draft.doc.value.text, move(original, 2))
})

test('布局编辑沿用 INI 生效行，保留重复段、注释、BOM、动画与混合换行', () => {
  const ini = '\uFEFF[Skin]\r\nId=original\r\n; 保留\r\n[Window]\nWidth=250\nHeight=110\n[Play]\nX=4\n[PLAY]\r\n x = 12  \r\n[Shape.star]\nSpinRPM=16'
  const doc = layoutDocument(ini)
  assert.equal(editSection(doc, 'play', { X: 34 }), ini.replace('12  ', '34  '))
  const next = layoutDocument(editSection(doc, 'shape.star', { Rotation: 17, Width: 30 }))
  assert.equal(next.layout.items[1].rotation, 17)
  assert.equal(next.layout.items[1].spinRPM, 16)
  assert.equal(startLayout(ini), ini)
  assert.throws(() => layoutDocument(editSection(doc, 'play', { Visible: 0 })), /Play/)
  assert.throws(() => startLayout('[oops'), /区块名/)
})

test('起始布局可解析，平移和八向缩放限制在设计画布内，吸附保留未动的轴', () => {
  const starter = layoutDocument(startLayout('[Skin]\nBase=aqua'))
  const canvas = starter.layout, p = canvas.items.find(p => p.kind === 'cover')
  assert.deepEqual(dragBox(canvas, p, 'move', -100, 900, 1), { x: 0, y: canvas.height - p.height, width: p.width, height: p.height })
  assert.equal(dragBox(canvas, p, 'move', 7, 0, 8).x, 24)
  assert.equal(dragBox(canvas, p, 'move', 7, 0, 8).y, p.y)
  for (const handle of ['n','s','e','w','ne','sw','se','nw']) {
    const box = dragBox(canvas, p, handle, 999, -999, 1)
    const item = layoutDocument(placePart(starter, p, box)).layout.items.find(x => x.key === p.key)
    assert.ok(item.width >= 1 && item.height >= 1)
    assert.equal(item.x + item.width, handle.includes('e') ? canvas.width : p.x + p.width)
    assert.equal(item.y, handle.includes('n') ? 0 : p.y)
  }
})

test('向左移动省略宽度的文本保持原宽，表面越界沿用播放器校验', () => {
  const doc = layoutDocument('[Window]\nWidth=200\nHeight=100\n[Play]\n[Title]\nX=50\n[Surface.a]\nWidth=200\nHeight=60')
  const part = doc.layout.items[1]
  const moved = layoutDocument(placePart(doc, part, dragBox(doc.layout, part, 'move', -20, 0, 1)))
  assert.equal(moved.layout.items[1].width, 150)
  assert.throws(() => layoutDocument(editSection(doc, 'title', { Y: 52 })), /独立表面/)
})

test('画布八向手柄只改宽高，夹紧边界并沿用吸附', () => {
  const doc = layoutDocument('[Window]\nWidth=200\nHeight=100\n[Play]\nX=20\nY=22')
  for (const key of ['n','s','e','w','ne','sw','se','nw']) {
    const { layout } = layoutDocument(dragCanvas(doc, key, 10, 15, 1))
    assert.equal(layout.width, key.includes('e') ? 210 : key.includes('w') ? 190 : 200)
    assert.equal(layout.height, key.includes('s') ? 115 : key.includes('n') ? 85 : 100)
    assert.deepEqual(layout.items, doc.layout.items)
  }
  const minimum = layoutDocument(dragCanvas(doc, 'se', -500, -500, 8))
  assert.equal(minimum.layout.width, 68)
  assert.equal(minimum.layout.height, 70)
  assert.equal(layoutDocument(dragCanvas(doc, 'e', 12, 0, 8)).layout.width, 216)
  assert.equal(layoutDocument(dragCanvas(doc, 'n', 0, -5000, 1)).layout.height, 4096)
})

test('固定封面和装饰图复用素材键，交互按钮保留原控件', () => {
  const { layout } = layoutDocument('[Window]\nWidth=200\nHeight=100\n[Play]\nSource=art-1.png\n[Cover]\nSource=art-2.png\n[Shape.bg]\nSource=art-2')
  assert.deepEqual(layout.items.map(p => p.source), [undefined, 'art-2', 'art-2'])
})

test('连续输入复用数值动作，按百分比或秒数换算，拒绝非数值动作和越界参数', async () => {
  const { INPUT_MODES } = await vite.ssrLoadModule('/src/skins/continuous.ts')
  const base = templateBase + '[Shape.pad]\nInput='
  for (const mode of Object.keys(INPUT_MODES)) {
    const { input } = layoutDocument(base + mode.toLowerCase()).layout.items.at(-1)
    assert.equal(input.mode, mode)
    assert.deepEqual(input.output.sequence(.4, input.maximum), ['SetVolume:40%'])
  }
  for (const [output, expected] of [['SeekTo', '25%'], ['SeekForward', '7.5'], ['VolumeDown', '7.5%']]) {
    const { input } = layoutDocument(base + 'Relative\nOutput=' + output + '\nOutputMax=30').layout.items.at(-1)
    assert.deepEqual(input.output.sequence(.25, input.maximum), [output + ':' + expected])
    assert.deepEqual(input.output.sequence(NaN, input.maximum), [])
  }
  for (const bad of ['Script', 'Circular\nInputEnd=-135', 'Circular\nInputStart=-360', 'Vertical\nInputHit=foo',
    'Wheel\nOutput=OpenPanel', 'Map\nInputStep=0', 'Relative\nInputGain=11', 'Wheel\nOutput=VolumeUp\nOutputMax=101']) {
    assert.throws(() => layoutDocument(base + bad), /第 \d+ 行/)
    const { issues, definitions } = readLayout(base + bad)
    assert.match(issues.join(), /已忽略连续输入/)
    assert.equal(definitions[0].layout.items.at(-1).input, undefined)
  }
  assert.throws(() => layoutDocument(templateBase + 'Input=Horizontal'), /不支持手势/)
  const { layout } = layoutDocument(base + 'Map\nPositionMap=art-2.png')
  assert.equal(layout.items.at(-1).positionMap, 'art-2')
  assert.ok(imageSlots(layout, layout.items.at(-1)).some(([name]) => name === 'positionMap'))
})

test('环形正反方向、跨零、死区和接缝，以及透明处的灰度采样', async () => {
  const { dialRatio } = await vite.ssrLoadModule('/src/skins/continuous.ts')
  const { sampleGray, alphaPath } = await vite.ssrLoadModule('/src/skins/positionMap.ts')
  assert.equal(dialRatio(0, 0, -135, 135), undefined)
  assert.equal(dialRatio(0, -1, -135, 135), .5)
  assert.equal(dialRatio(1, 1, 135, -135), 0)
  assert.equal(dialRatio(-1, 1, 135, -135), 1)
  assert.equal(dialRatio(0, -1, -90, 90), .5)
  assert.equal(dialRatio(1, 10, -135, 135), 1)
  assert.equal(dialRatio(-1, 10, -135, 135), 0)
  assert.equal(dialRatio(.01, -1, 0, 360, .99), 1)
  const pixels = { width: 3, height: 1, data: [0,0,0,255, 255,0,0,255, 127,0,0,0] }
  assert.equal(alphaPath(pixels), 'M0 0H2v1H0Z')
  assert.equal(sampleGray(pixels, 0, 0), 0)
  assert.equal(sampleGray(pixels, .5, .5), 1)
  assert.equal(sampleGray(pixels, .8, .3), undefined)
  assert.equal(sampleGray(pixels, 1, .5), undefined)
})

test('灰度图滑杆校验用途和文件名，缺图保留布局，清空后恢复普通滑杆', () => {
  const ini = '[Window]\nWidth=320\nHeight=100\n[Play]\n[Progress]\nPositionMap=ART-1.PNG'
  const doc = layoutDocument(ini)
  assert.equal(doc.layout.items[1].positionMap, 'art-1')
  assert.equal(layoutDocument(editSection(doc, 'progress', { PositionMap: '' })).layout.items[1].positionMap, undefined)
  assert.throws(() => layoutDocument(ini.replace('[Progress]', '[Title]')), /positionmap/)
  const invalid = readLayout(ini.replace('ART-1.PNG', '../bg.png'))
  assert.match(invalid.issues[0], /第 6 行.*PositionMap/)
  assert.equal(invalid.definitions[0].layout.items[1].positionMap, undefined)
  const missing = readLayout(ini.replace('ART-1.PNG', 'art-2.png'))
  assert.match(missing.issues[0], /第 6 行.*art-2.png/)
  assert.equal(missing.definitions[0].layout.items[1].kind, 'progress')
})

function readLayout(ini) {
  return parseSkinFolders({ folders: [{ name: '布局', ini, assets: { 'art-1': url } }], warnings: [] })
}

test('条件属性逐项取值，允许零、关闭和透明，未命中时恢复且不污染其他实例', async () => {
  const { resolveState, stateChanges } = await vite.ssrLoadModule('/src/skins/states.ts')
  const { poseDetails } = await vite.ssrLoadModule('/src/skins/bindings.ts')
  const doc = layoutDocument(templateBase + '[Shape.test]\nRotation=4\nPlayingRotation=10\nOpacity=0.8\n' +
    'PlayingOpacity=0.5\nBind=Volume\nRotationFrom=0\nRotationTo=20\nOpacityBind=Volume\nOpacityFrom=0\nOpacityTo=1\n' +
    'State1When=error\nState1Opacity=0\nState1Rotation=0\nState1Enabled=false\n' +
    'State3When=Muted\nState3Opacity=0.6\nState3OffsetX=-5\nState3Color=#FF00FF\nState3Enabled=1')
  const part = doc.layout.items[1]
  const player = { playing: true, muted: true, errorMessage: '无法播放', effectiveVolume: 0 }
  const hit = resolveState(part, player)
  assert.deepEqual(hit.values, { Opacity: 0, Rotation: 0, Enabled: false, OffsetX: -5, Color: '#FF00FF' })
  assert.equal(hit.winners.Opacity.index, 1)
  assert.equal(hit.winners.OffsetX.index, 3)
  const order = stateChanges([...part.states].reverse())
  const changed = layoutDocument(editSection(doc, part.key, order))
  const other = resolveState(changed.layout.items[1], player)
  assert.equal(other.values.Opacity, .6)
  assert.equal(other.values.Enabled, true)
  assert.equal(resolveState(part, player).values.Opacity, 0)
  player.errorMessage = ''
  const pose = () => poseDetails(part, player, { value: 0 }, undefined, resolveState(part, player).values).pose
  assert.equal(pose().Opacity, .6)
  Object.assign(player, { muted: false, effectiveVolume: .75 })
  assert.deepEqual(resolveState(part, player).values, {})
  assert.equal(pose().Opacity, .75)
  assert.equal(pose().Rotation, 25)
  player.playing = false
  assert.equal(pose().Rotation, 4)
  assert.equal(part.opacity, .8)
})

test('状态图共用素材引用、高清检查和组件模板的缺图保护', async () => {
  const { slotAsset } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
  const ini = templateBase + '[Label.speaker]\nText=声音\nWidth=70\nState1When=Silent\nState1Source=ART-1.PNG\nState2When=VolumeLow\nState2Source=art-2'
  const doc = layoutDocument(ini)
  const item = doc.layout.items[1]
  assert.equal(slotAsset('State1Source', item), 'art-1')
  const checks = checkArtwork(doc.layout, { 'art-1': { width: 10, height: 10 } }, 1, 1)
  assert.ok(checks.some(c => c.key === 'art-1' && c.low))
  assert.match(readLayout(ini).issues.join(), /找不到可用的 art-2.png/)
  const template = parseTemplate(captureTemplate(doc, item))
  assert.deepEqual([...template.images], ['art-1', 'art-2'])
  assert.throws(() => insertTemplate(doc, undefined, { 'art-1': url }, template), /art-2.png/)
  const inserted = insertTemplate(doc, undefined, { 'art-1': url, 'art-2': url }, template)
  assert.deepEqual(layoutDocument(inserted.text).layout.items.at(-1).states, item.states)
})

test('状态条件共用手势和显示判定，缓冲与解析不同，零音量不等于静音开关', async () => {
  const { resolveState } = await vite.ssrLoadModule('/src/skins/states.ts')
  const item = layoutDocument(templateBase + '[Shape.lamp]\nVisibleWhen=Loading\nOnClick=Next\nOnClickWhen=Buffering\n' +
    'State1When=Resolving\nState1Background=#123456\nState2When=Buffering\nState2Background=#FEDCBA').layout.items[1]
  const player = { phase: { status: 'resolving' }, loading: true, muted: false, volumeIcon: 'mute' }
  assert.equal(matchesCondition(item.visibleWhen, player), true)
  assert.equal(matchesCondition('Muted', player), false)
  assert.equal(matchesCondition('Silent', player), true)
  assert.equal(activeBindings(item, player), undefined)
  assert.equal(resolveState(item, player).values.Background, '#123456')
  player.phase.status = 'buffering'
  assert.deepEqual(activeBindings(item, player), { OnClick: ['Next'] })
  assert.equal(resolveState(item, player).values.Background, '#FEDCBA')
})

test('无效状态只丢弃本条，保护播放键和滑杆语义', async () => {
  const { resolveState } = await vite.ssrLoadModule('/src/skins/states.ts')
  const base = templateBase + '[Progress]\nState1When=Buffering\nState1FillColor=#FFBBAA\nState1TrackColor=#666666\n'
  for (const bad of ['State2Color=red', 'State2Source=art-1', 'State2Opacity=1.2', 'State2Enabled=script',
    'State2Rotation=400', 'State2OffsetX=4097', 'State2When=Script']) {
    const ini = base + 'State2When=Error\nState2OffsetY=5\n' + bad
    assert.throws(() => layoutDocument(ini), /第 \d+ 行.*state2/i)
    const { issues, definitions } = readLayout(ini)
    assert.match(issues.join(), /已忽略本条状态/)
    const [rule] = definitions[0].layout.items[1].states
    assert.equal(rule.index, 1)
    assert.deepEqual(resolveState(definitions[0].layout.items[1], { phase: { status: 'buffering' } }).values,
      { FillColor: '#FFBBAA', TrackColor: '#666666' })
    assert.equal(definitions[0].layout.items[1].states.length, 1)
  }
  for (const key of ['Enabled=0', 'Opacity=0', 'OffsetX=4']) {
    assert.throws(() => layoutDocument(templateBase + 'State1When=Playing\nState1' + key), /state1/i)
  }
  assert.throws(() => layoutDocument(templateBase + 'Opacity=0\nState1When=Playing\nState1Opacity=1'), /可见/)
  assert.throws(() => layoutDocument(templateBase + '[Label.x]\nState1When=Muted\nState1Source=../invalid.png'), /state1source/i)
  const lamp = layoutDocument(templateBase + '[Shape.lamp]\nOpacity=0\nState1When=Playing\nState1Opacity=1')
  assert.equal(lamp.layout.items[1].opacity, 0)
})

test('生命周期按状态边沿触发，缓冲、切歌、重试和重复快照不产生多余事件', async () => {
  const { lifecycleChanges } = await vite.ssrLoadModule('/src/skins/lifecycle.ts')
  const step = (from, to, track = 'a') => lifecycleChanges({ track: 'a', status: from }, { track, status: to })
  for (const s of ['idle', 'resolving', 'loading', 'playing', 'paused', 'buffering', 'ended', 'error'])
    assert.deepEqual(step(s, s), [])
  assert.deepEqual(step('playing', 'resolving', 'b'), ['OnTrackChange'])
  assert.deepEqual(step('resolving', 'loading'), [])
  assert.deepEqual(step('loading', 'playing'), ['OnPlay'])
  assert.deepEqual(step('playing', 'paused'), ['OnPause'])
  assert.deepEqual(step('paused', 'playing'), ['OnPlay'])
  assert.deepEqual(step('playing', 'buffering'), ['OnBufferStart'])
  assert.deepEqual(step('buffering', 'playing'), ['OnBufferEnd'])
  assert.deepEqual(step('buffering', 'paused'), ['OnBufferEnd', 'OnPause'])
  assert.deepEqual(step('buffering', 'resolving', 'b'), ['OnBufferEnd', 'OnTrackChange'])
  assert.deepEqual(step('buffering', 'error'), ['OnBufferEnd', 'OnError'])
  assert.deepEqual(step('error', 'resolving'), [])
  assert.deepEqual(step('playing', 'ended'), ['OnEnded'])
  assert.deepEqual(step('ended', 'resolving'), [])
  assert.deepEqual(step('playing', 'idle', null), [])
})

test('同一布局的实例独立响应播放事件，切换布局或销毁后旧定时器失效，预览不响应', async t => {
  const { useLayoutState } = await vite.ssrLoadModule('/src/skins/useLayoutState.ts')
  const { useLayoutGroups } = await vite.ssrLoadModule('/src/skins/useLayoutGroups.ts')
  const { useLayoutLifecycle } = await vite.ssrLoadModule('/src/skins/lifecycle.ts')
  const ini = templateBase.replace('[Play]', 'OnPlay=ShowGroup:g:1\n[Play]') + '[Toggle.g]\n'
  const layout = layoutDocument(ini).layout
  const player = reactive({ phase: { track: 'a', status: 'paused' } })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  function mount(preview = false) {
    const props = reactive({ player, layout, preview })
    const scope = effectScope()
    t.after(() => scope.stop())
    return scope.run(() => {
      const instance = useLayoutState(props)
      const groups = useLayoutGroups(props, ref())
      useLayoutLifecycle(props, groups, () => instance.cycle(1))
      return { props, scope, ...instance, ...groups }
    })
  }
  const a = mount(), b = mount(), preview = mount(true)
  a.local().details = true
  a.sites.value.window = 'youtube'
  assert.equal(b.local().details, false)
  assert.equal(b.sites.value.window, undefined)
  player.phase = { track: 'a', status: 'playing' }
  assert.deepEqual([a, b, preview].map(p => p.groupProgress('g')), [1, 1, 0])
  a.props.layout = layoutDocument(ini).layout
  await nextTick()
  assert.equal(a.groupProgress('g'), 0)
  assert.equal(a.local().details, false)
  assert.equal(a.sites.value.window, undefined)
  a.toggle('g', true)
  b.scope.stop()
  t.mock.timers.tick(1500)
  assert.deepEqual([a, b].map(p => p.groupProgress('g')), [1, 1])
  b.toggle('g', false)
  player.phase = { track: 'b', status: 'playing' }
  assert.equal(b.groupProgress('g'), 0)
  t.mock.timers.tick(1000)
  assert.equal(a.groupProgress('g'), 0)
})

test('重复提供的功能按实例释放，最后一个可用实例移除后恢复菜单', async t => {
  const { createLayout } = await vite.ssrLoadModule('/src/features/layout.ts')
  const { useLayoutSupply } = await vite.ssrLoadModule('/src/skins/useLayoutSupply.ts')
  const entries = () => ({ volume: { componentProvider: { matches: item => item.field === 'volume' } } })
  const features = { entries, ...createLayout(entries) }
  const owner = { key: 'container.a', component: { provides: ['volume'] } }
  const field = { key: 'field.a', parent: owner.key, field: 'volume' }
  const props = { layout: { items: [owner, field] } }
  const visible = ref([{ item: owner }, { item: field }])
  function mount() {
    const scope = effectScope()
    t.after(() => scope.stop())
    const clipped = ref(new Set())
    scope.run(() => useLayoutSupply(props, features, visible, clipped))
    return { scope, clipped }
  }
  const a = mount(), b = mount()
  a.scope.stop()
  assert.deepEqual(features.overflow.value, [])
  b.clipped.value.add(field.key)
  await nextTick()
  assert.deepEqual(features.overflow.value, ['volume'])
  b.clipped.value.clear()
  await nextTick()
  assert.deepEqual(features.overflow.value, [])
  b.scope.stop()
  assert.deepEqual(features.overflow.value, ['volume'])
})

test('限时展开按组覆盖，重载与销毁皮肤实例后不再执行回调', async t => {
  const { useSkinMotion } = await vite.ssrLoadModule('/src/skins/useSkinMotion.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const scope = effectScope()
  const motion = scope.run(() => useSkinMotion({ value: undefined }))
  const closed = []
  motion.scheduleClose('a', 1, () => closed.push('旧 a'))
  motion.scheduleClose('b', 1, () => closed.push('b'))
  motion.scheduleClose('a', 2, () => closed.push('新 a'))
  t.mock.timers.tick(1000)
  assert.deepEqual(closed, ['b'])
  motion.cancelAll()
  motion.scheduleClose('b', 1, () => closed.push('旧 b'))
  scope.stop()
  t.mock.timers.tick(3000)
  assert.deepEqual(closed, ['b'])
})

test('画布生命周期允许单个视觉动作，拒绝播放、外部操作、链式执行和越界计时', async () => {
  const ini = raw => templateBase.replace('[Play]', 'OnPlay=' + raw + '\nOnPause=CloseGroup:g\n[Play]') +
    '[Toggle.g]\n[Visualizer]\n'
  const parse = raw => layoutDocument(ini(raw)).layout.lifecycle
  assert.equal(parse('NextEffect').OnPlay.kind, 'effect')
  assert.equal(parse('opengroup:G').OnPlay.open, true)
  assert.equal(parse('ToggleGroup:g').OnPlay.open, undefined)
  assert.equal(parse('ShowGroup:g:.1').OnPlay.seconds, .1)
  assert.equal(parse('ShowGroup:g:60').OnPlay.seconds, 60)
  for (const bad of ['Play', 'Pause', 'Next', 'OpenPanel:queue', 'Download', 'OpenFolder', 'CloseWindow',
    'Minimize', 'WaitDrawer', 'OnPlay', 'OpenGroup:g,Play', 'OpenGroup:missing', 'SetVolume:@player.progress',
    'ShowGroup:g:0', 'ShowGroup:g:61', 'ShowGroup:g:Infinity', 'ShowGroup:g:@input.x', 'ShowGroup:g:1,Next']) {
    assert.throws(() => parse(bad), /第 5 行.*OnPlay/)
    const { issues, definitions } = readLayout(ini(bad))
    assert.match(issues.join(), /OnPlay.*已忽略/)
    assert.deepEqual(Object.keys(definitions[0].layout.lifecycle), ['OnPause'])
  }
  const sample = readFileSync(new URL('../../examples/skins/事件/skin.ini', import.meta.url), 'utf8')
  const { definitions, issues } = readLayout(sample)
  assert.deepEqual(issues, [])
  const { lifecycle, items } = definitions[0].layout
  const { referenceSections } = await vite.ssrLoadModule('/src/skins/reference.ts')
  const codes = referenceSections(items, [], {}, '').flatMap(s => s.rows.map(row => row.code))
  assert.equal(Object.keys(lifecycle).length, 7)
  for (const name of Object.keys(lifecycle)) assert.ok(codes.includes(name + '='))
  assert.ok(codes.includes('ShowGroup:info:3'))
  assert.equal(layoutDocument(templateBase).layout.lifecycle, undefined)
})

test('交互绑定沿用 INI 覆盖和撤销语义，封面也能作为分组开关', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n[Play]\n[Cover]\nOnClick=Next\nONCLICK=togglegroup:INFO\nOnWheelUp=volumeup'
  const doc = layoutDocument(base + '\n[Artist]\nGroup=info')
  assert.deepEqual(doc.layout.items[1].bindings, { OnClick: ['ToggleGroup:info'], OnWheelUp: ['VolumeUp'] })
  assert.throws(() => layoutDocument(editSection(doc, 'cover', { OnClick: '' })), /Toggle.info/)
  const standalone = layoutDocument(base + '\n[Toggle.info]')
  assert.equal(layoutDocument(editSection(standalone, 'cover', { OnClick: '', OnWheelUp: '' })).layout.items[1].bindings, undefined)
  assert.throws(() => layoutDocument(base + '\nGroup=info'), /Toggle.info/)
})

test('未知动作、脚本、无效组合和受保护控件逐条忽略，保留其他绑定与旧布局', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n[Play]\n'
  assert.equal(layoutDocument(base).layout.items[0].bindings, undefined)
  for (const entry of ['OnClick=Next', '[Volume]\nOnClick=Stop', '[Progress]\nOnClick=Next',
    '[Cover]\nOnClick=ToggleGroup:missing', '[Cover]\nOnClick=constructor', '[Cover]\nOnClick=host.closeWindow()',
    '[Cover]\nOnClick=Next,,Stop', '[Cover]\nOnClick=__proto__']) {
    const ini = base + entry + '\n[Next]\nOnLongPress=SeekForward'
    const { definitions, issues } = readLayout(ini)
    assert.equal(issues.length, 1)
    assert.match(issues[0], /第 [56] 行 .*不支持/)
    assert.equal(definitions[0].layout.items.at(-2).bindings, undefined)
    assert.deepEqual(definitions[0].layout.items.at(-1).bindings.OnLongPress, ['SeekForward'])
    assert.throws(() => layoutDocument(ini), /不支持/)
  }
})

for (const [name, key] of [['樱音', 'image.sakura'], ['发条星夜', 'image.steampunk']]) {
  test(`${name}只在播放时使用 GIF，切换时保留原始静图和桌面轮廓`, async () => {
    const { resolveState } = await vite.ssrLoadModule('/src/skins/states.ts')
    const folder = new URL(`../../examples/skins/${name}/`, import.meta.url)
    const ini = readFileSync(new URL('skin.ini', folder), 'utf8')
    const assets = { background: url, 'art-1': url, 'art-2': url + '.gif' }
    const { definitions, issues } = parseSkinFolders({ folders: [{ name, ini, assets }], warnings: [] })
    assert.deepEqual(issues, [])
    const layout = definitions[0].layout
    assert.ok(layout.alphaClip)
    const girl = layout.items.find(p => p.key === key)
    assert.equal(girl.dynamicClip, name === '发条星夜')
    const source = playing => resolveState(girl, { playing }).values.Source ?? girl.source
    assert.deepEqual([false, true, false, true].map(source), ['art-1', 'art-2', 'art-1', 'art-2'])
    assert.equal(readFileSync(new URL('art-2.gif', folder)).toString('ascii', 0, 6), 'GIF89a')
  })
}

test('轻触示例五种事件均可解析', () => {
  const ini = readFileSync(new URL('../../examples/skins/轻触/skin.ini', import.meta.url), 'utf8')
  const { definitions, issues } = readLayout(ini)
  assert.deepEqual(issues, [])
  const events = definitions[0].layout.items.flatMap(p => Object.keys(p.bindings ?? {}))
  assert.equal(new Set(events).size, 5)
})

test('透明热区沿用现有控件和边界校验，关闭后恢复按钮图片', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n[Play]\nHotspot=true\n[Volume]\nHotspot=1\nX=60\n[Progress]\nHotspot=1\nY=60'
  const doc = layoutDocument(base)
  assert.deepEqual(readLayout(base).issues, [])
  assert.ok(doc.layout.items.every(p => p.hotspot))
  const sizes = { play: { width: 24, height: 24 } }
  assert.deepEqual(checkArtwork(doc.layout, sizes, 1, 1), [])
  const visible = layoutDocument(editSection(doc, 'play', { Hotspot: 0 }))
  assert.equal(checkArtwork(visible.layout, sizes, 1, 1)[0].w, 48)
  assert.throws(() => layoutDocument(base + '\n[Title]\nHotspot=1'), /hotspot/)
  assert.throws(() => layoutDocument(base + '\n[Next]\nHotspot=yes'), /hotspot/)
  assert.throws(() => layoutDocument(base + '\n[Next]\nHotspot=1\nX=290'), /超出画布/)
})

test('高清检查跟随倍率和像素比，区分背景裁切、按钮等比缩放、滑块下限和共享图', () => {
  const { layout } = layoutDocument('[Window]\nWidth=300\nHeight=100\n[Play]\nWidth=60\nHeight=40\n[Progress]\nHeight=4\n[Shape.a]\nSource=art-1\n[Shape.b]\nWidth=80\nSource=art-1')
  const sizes = { background: { width: 300, height: 300 }, 'pause-hover': { width: 40, height: 40 },
    'progress-thumb': { width: 10, height: 10 }, 'art-1': { width: 40, height: 40 } }
  const report = (factor, dpr) => checkArtwork(layout, sizes, factor, dpr).map(q => [q.layer, q.w, q.h, q.low])
  assert.deepEqual(report(1, 1), [['window',300,300,false], ['play',40,40,false], ['progress',10,10,false],
    ['shape.a',36,36,false], ['shape.b',80,36,true]])
  assert.deepEqual(report(.5, 2)[2], ['progress',20,20,true])
  assert.deepEqual(report(1.5, 2)[1], ['play',120,120,true])
})

test('播放按钮六张独立图逐项回退，条件图片只覆盖常态，其他按钮继续用默认图', async () => {
  const { buttonImages } = await vite.ssrLoadModule('/src/skins/artwork.ts')
  const { layout } = layoutDocument(templateBase + `[Play.right]
PlaySource=art-1.png
PlayHoverSource=art-2.gif
PlayPressedSource=art-3.png
PauseSource=assets/right/pause.png
PauseHoverSource=art-5.png
PausePressedSource=art-6.png`)
  const [first, second] = layout.items
  const art = { play: 'p', 'play-hover': 'ph', 'play-pressed': 'pp', pause: 's', 'pause-hover': 'sh', 'pause-pressed': 'sp',
    'art-1': '1', 'art-2': '2', 'art-3': '3', 'assets/right/pause': '4', 'art-5': '5', 'art-6': '6' }
  const layer = { images: second.localImages }
  assert.deepEqual(buttonImages('play', art, layer), { normal: '1', hover: '2', pressed: '3' })
  assert.deepEqual(buttonImages('pause', art, layer), { normal: '4', hover: '5', pressed: '6' })
  assert.deepEqual(buttonImages('play', art, { images: first.localImages }), { normal: 'p', hover: 'ph', pressed: 'pp' })
  delete art['art-2']
  assert.deepEqual(buttonImages('play', art, { ...layer, url: '条件' }), { normal: '条件', hover: 'ph', pressed: '3' })
  const sizes = Object.fromEntries(Object.keys(art).map(k => [k, { width: 50, height: 50 }]))
  assert.deepEqual(checkArtwork(layout, sizes, 1, 1).filter(r => r.layer === second.key).map(r => r.key),
    ['art-1', 'play-hover', 'art-3', 'assets/right/pause', 'art-5', 'art-6'])
  const invalid = templateBase + 'PlaySource=../bad.png\nPauseSource=assets/missing.png'
  assert.throws(() => layoutDocument(invalid), /playsource/i)
  const loaded = readLayout(invalid)
  assert.equal(loaded.definitions.length, 1)
  assert.equal(loaded.issues.length, 2)
  assert.equal(buttonImages('pause', art, { images: loaded.definitions[0].layout.items[0].localImages }).normal, 's')
})

test('播放键打包携带独立素材，重复插入和共享图片换图互不覆盖', async () => {
  const { reservedImage } = await vite.ssrLoadModule('/src/skins/editor/componentTemplates.ts')
  const doc = layoutDocument(templateBase + 'PlaySource=art-1.png\nPausePressedSource=art-1.png')
  assert.equal(reservedImage(doc, undefined, 'art-1', 'play', 'PlaySource'), true)
  const template = parseTemplate(captureTemplate(doc, doc.layout.items[0]), true)
  assert.deepEqual([...template.images], ['art-1'])
  const data = 'data:image/gif;base64,AAAA'
  const copy = insertTemplate(doc, undefined, { 'art-1': url }, template, { 'art-1': data })
  const next = layoutDocument(copy.text)
  assert.deepEqual(copy.additions, { 'art-2': data })
  assert.deepEqual(next.layout.items[1].localImages, { play: 'art-2', 'pause-pressed': 'art-2' })
  assert.match(copy.text, /PlaySource=art-2.gif/)
  const restored = layoutDocument(editSection(next, copy.key, { PlaySource: null }))
  assert.deepEqual(restored.layout.items[1].localImages, { 'pause-pressed': 'art-2' })
  assert.equal(restored.layout.items[0].localImages.play, 'art-1')
})

test('重复原生图层使用各自的布局、绑定和图片，封装后独立分配', async () => {
  const { newLayerKey } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
  const { buttonImages } = await vite.ssrLoadModule('/src/skins/artwork.ts')
  for (const kind of ['previous','next','stop','mute','mode','search','queue','library','settings','more','close','minimize',
    'volume','progress','title','artist','time','currenttime','duration','loading','error']) {
    assert.equal(newLayerKey(new Set(), kind), kind)
    assert.equal(newLayerKey(new Set([kind, kind + '.1']), kind), kind + '.2')
    const { items } = layoutDocument(templateBase + `[${kind}]\nWidth=80\n[${kind}.right]\nWidth=42`).layout
    assert.deepEqual(items.slice(1).map(p => p.width), [80, 42])
  }
  const doc = layoutDocument(templateBase + `[Next]
NextSource=art-1.png
[Container.box]
Width=160
Height=96
[Next.right]
Parent=box
NextSource=art-2.png
NextPressedSource=art-3.gif
OnClick=Previous
[More.alt]
Parent=box
OnClick=Stop
MoreSource=art-2.png`)
  const art = { 'art-1': '1', 'art-2': '2', 'art-3': '3', 'next-hover': 'h' }
  const [left, root, right] = doc.layout.items.slice(1)
  assert.equal(left.bindings, undefined)
  assert.deepEqual(right.bindings.OnClick, ['Previous'])
  assert.deepEqual(buttonImages('next', art, { images: right.localImages }), { normal: '2', hover: 'h', pressed: '3' })
  const pack = parseTemplate(captureTemplate(doc, root), true)
  assert.deepEqual([...pack.images], ['art-2','art-3'])
  const copy = insertTemplate(doc, undefined, art, pack, { 'art-2': 'data:image/png;base64,AAAA', 'art-3': 'data:image/gif;base64,AAAA' })
  const added = layoutDocument(copy.text).layout.items.filter(p => p.parent === copy.key)
  assert.deepEqual(added[0].localImages, { next: 'art-4', 'next-pressed': 'art-5' })
  assert.equal(added[1].localImages.more, 'art-4')
  assert.deepEqual(added[0].bindings.OnClick, ['Previous'])
  assert.throws(() => parseTemplate('[Title]\nNextSource=art-1', true), /不兼容/)
})

test('有独立静音键时每个音量条仍能单独选择喇叭按钮及其状态图', () => {
  const { layout } = layoutDocument(templateBase + '[Volume]\n[Volume.side]\nShowMute=1\nMuteSource=art-1\n[Mute]')
  const [, automatic, force] = layout.items
  assert.equal(imageSlots(layout, automatic).length, 3)
  assert.equal(imageSlots(layout, force).length, 9)
  assert.equal(force.localImages.mute, 'art-1')
  assert.throws(() => layoutDocument(templateBase + '[Volume]\nShowMute=maybe'), /showmute/)
})

test('独立滑杆图片和滚轮绑定按图层生效，未指定时继承原图', () => {
  const { layout } = layoutDocument(templateBase + `[Progress]
[Progress.alt]
ProgressTrackSource=assets/red.png
ProgressThumbSource=art-2
OnWheelUp=SeekForward:5
[Volume.alt]
VolumeThumbSource=art-3
MuteSource=art-4
OnWheelUp=VolumeUp
[Cover.right]
CoverMaskSource=art-5`)
  const sizes = Object.fromEntries(['progress-track', 'assets/red', 'art-2','art-3','art-4','art-5'].map(k => [k, { width: 32, height: 32 }]))
  const report = checkArtwork(layout, sizes, 1, 1)
  assert.deepEqual(report.map(r => r.key), ['progress-track', 'assets/red', 'art-2','art-3','art-4','art-5'])
  assert.equal(report[2].w, 10)
  assert.deepEqual(layout.items[2].bindings.OnWheelUp, ['SeekForward:5'])
  assert.deepEqual(layout.items[3].bindings.OnWheelUp, ['VolumeUp'])
})

test('按钮状态图可单独提供，仅允许已登记的按钮及宿主图片地址', () => {
  assert.equal(new Set(ASSET_KEYS).size, ASSET_KEYS.length)
  const valid = { 'play-hover': url, 'pause-pressed': url, 'mute-hover': url, 'mode-pressed': url }
  const assets = { ...valid, 'next-hover': 'file:///bad.png', 'cover-hover': url, 'art-1-pressed': url }
  const { definitions, issues } = parseSkinFolders({ folders: [{ name: '按键', ini: '', assets }], warnings: [] })
  assert.deepEqual(issues, [])
  assert.deepEqual(definitions[0].assets, valid)
})

test('转速和静态角度分别解析，装饰可逆转，按钮和裁切面保持固定', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n[Play]\nX=100\n'
  const { definitions, issues } = readLayout(base + '[Image.a]\nSource=art-1.png\nRotation=45\nSpinRPM=-7.5\n[Cover]\nSpinRPM=120\n[Shape]\nSpinRPM=0.1')
  assert.deepEqual(issues, [])
  const items = definitions[0].layout.items
  assert.deepEqual(items.map(item => item.spinRPM), [0, -7.5, 120, 0.1])
  assert.equal(items[1].rotation, 45)
  for (const entry of ['[Play]\nSpinRPM=8', '[Surface]\nSpinRPM=1', '[Cover]\nSpinRPM=121',
    '[Shape]\nSpinRPM=-0.01', '[Cover]\nSpinRPM=4s', '[Cover]\nSpinRPM=NaN']) {
    const result = readLayout(base + entry)
    assert.equal(result.definitions[0].layout, undefined)
    assert.match(result.issues[0], /spinrpm/i)
  }
})

test('音乐通道直接作为独立数值来源，无信号时回到输入零点', async () => {
  const { resolvePose, BIND_SOURCES, isMusicSource, usesMusic } = await vite.ssrLoadModule('/src/skins/bindings.ts')
  const { MUSIC_CHANNELS, MUSIC_CHANNEL_NAMES } = await vite.ssrLoadModule('/src/playback/music.ts')
  assert.deepEqual(Object.keys(BIND_SOURCES).filter(isMusicSource), MUSIC_CHANNELS)
  for (const channel of MUSIC_CHANNELS) {
    assert.equal(BIND_SOURCES[channel].label, MUSIC_CHANNEL_NAMES[channel])
    const { items } = layoutDocument(templateBase + `[Shape.test]
OffsetYBind=${channel.toUpperCase()}
OffsetYFrom=0
OffsetYTo=-32
OpacityBind=Volume
OpacityFrom=0
OpacityTo=1`).layout
    assert.equal(usesMusic(items[0]), false)
    assert.equal(usesMusic(items[1]), true)
    const frame = { value: { [channel]: .25 } }
    const pose = () => resolvePose(items[1], { effectiveVolume: .5 }, { value: 1 }, frame)
    assert.equal(pose().OffsetY, -8)
    assert.equal(pose().Opacity, .5)
    frame.value = undefined
    assert.equal(pose().OffsetY, 0)
    assert.equal(pose().Opacity, .5)
  }
})

test('同层四种映射支持反向、限幅、归位和单独清空，沿用 CSS 的进度和有效音量', async () => {
  const { resolvePose, BIND_SOURCES, bindingKeys, isMusicSource } = await vite.ssrLoadModule('/src/skins/bindings.ts')
  const { PLAYBACK_VARIABLES } = await vite.ssrLoadModule('/src/skins/skinCss.ts')
  for (const [name, source] of Object.entries(BIND_SOURCES)) {
    if (!isMusicSource(name)) assert.equal(source, PLAYBACK_VARIABLES['--mp-' + name])
  }
  const doc = layoutDocument(`[Window]
Width=320
Height=100
[Play]
[Shape.arm]
Rotation=-4
PlayingRotation=13
Opacity=0
PlayingOpacity=0.9
Bind=Progress
RotationFrom=0
RotationTo=20
OffsetXBind=PROGRESS
OffsetXInputFrom=0.25
OffsetXInputTo=0.75
OffsetXFrom=0
OffsetXTo=100
OffsetYBind=Volume
OffsetYInputFrom=1
OffsetYInputTo=0
OffsetYFrom=0
OffsetYTo=-40
OpacityBind=Volume
OpacityFrom=1
OpacityTo=0`)
  const pose = (playing, value, effectiveVolume, layer = doc) =>
    resolvePose(layer.layout.items[1], { playing, effectiveVolume }, { value })
  assert.deepEqual(pose(false, 0, 0), { Rotation: -4, OffsetX: 0, OffsetY: -40, Opacity: 1 })
  assert.deepEqual(pose(true, .5, .75), { Rotation: 23, OffsetX: 50, OffsetY: -10, Opacity: .25 })
  assert.deepEqual(pose(true, 1, 1), { Rotation: 33, OffsetX: 100, OffsetY: 0, Opacity: 0 })
  const reset = layoutDocument(editSection(doc, 'shape.arm', Object.fromEntries(
    Object.values(bindingKeys('Opacity')).map(key => [key, '']))))
  assert.deepEqual(pose(true, .5, .75, reset), { Rotation: 23, OffsetX: 50, OffsetY: -10, Opacity: .9 })
  assert.equal(pose(false, .5, 1, reset).Opacity, 0)
})

test('数值绑定对范围、缺项、图层类型和未知来源给出原行诊断', () => {
  const base = '[Window]\nWidth=320\nHeight=100\n[Play]\n'
  const valid = 'OffsetXBind=Progress\nOffsetXFrom=0\nOffsetXTo=1'
  for (const bad of ['OffsetXBind=Script', 'OffsetXFrom=42', 'OpacityBind=Volume\nOpacityFrom=0\nOpacityTo=2',
    valid + '\nOffsetXInputFrom=1', valid + '\nOffsetXInputTo=-1', valid.replace('To=1', 'To=4097')]) {
    assert.throws(() => layoutDocument(base + '[Cover]\n' + bad), /第 \d+ 行 \[Cover\]/)
  }
  assert.throws(() => layoutDocument(base + valid), /仅支持 Image/)
  assert.equal(layoutDocument(base + '[Cover]\nBind=\nRotationFrom=\nRotationTo=').layout.items[1].motion, undefined)
  assert.equal(layoutDocument(base + '[Cover]\nOpacity=0\nOpacityBind=Volume\nOpacityFrom=0\nOpacityTo=1').layout.items.length, 2)
})

test('运动支点允许在图层外，隐藏的灯可以随播放亮起，绑定与过渡参数受限', () => {
  const base = '[Window]\nWidth=300\nHeight=100\n[Play]\nX=100\n'
  const valid = readLayout(base + `[Shape.Lamp]
Opacity=0
PlayingOpacity=1
OriginY=-12
PlayingRotation=0
Transition=600
Easing=EaseInOut
Bind=Volume
RotationFrom=45
RotationTo=-45`)
  assert.deepEqual(valid.issues, [])
  assert.deepEqual(valid.definitions[0].layout.items[1].motion, {
    originX: 18, originY: -12, playingOpacity: 1, playingRotation: 0,
    transition: 600, easing: 'ease-in-out', bindings: { Rotation: { source: 'volume', from: 45, to: -45, inputFrom: 0, inputTo: 1 } },
  })
  for (const field of ['OriginX=1px', 'OriginY=4097', 'PlayingOpacity=-1', 'PlayingRotation=361',
    'Transition=-1', 'Transition=60001', 'Easing=linear;color:red', 'Bind=Script',
    'Bind=Progress\nRotationFrom=0', 'RotationTo=1', 'Bind=Volume\nRotationFrom=0\nRotationTo=NaN']) {
    const result = readLayout(base + '[Cover]\n' + field)
    assert.equal(result.definitions[0].layout, undefined, field)
    assert.match(result.issues[0], /第 \d+ 行 \[Cover\]/)
  }
  for (const section of ['Play', 'Surface', 'Progress']) {
    assert.match(readLayout(base + '[' + section + ']\nPlayingOpacity=0').issues[0], /仅支持 Image/)
  }
})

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
      silent: false, muteLabel: '静音', playing: true })
    const html = await renderToString(h({
      setup() {
        provideFeatures(player, () => ({}))
        return () => h(SkinView, { skin: catalog.getSkin(definitions[0].id), player })
      },
    }))
    assert.equal(html.match(/data-desktop-surface/g)?.length, count)
    assert.equal(html.includes('mp-skin-spin'), name !== '薄荷横条')
    if (name === '夜航唱片') {
      assert.match(html, /is-playing/)
      assert.match(html, /--mp-spin-duration:7\.5s/)
      assert.match(html, /data-part="shape.arm"[^>]*rotate\(17deg\)/)
      assert.match(html, /--mp-transition-duration:520ms/)
      assert.match(html, /data-part="shape.light"[^>]*opacity:1/)
    }
    if (name === '橘色磁带') {
      assert.match(html, /data-part="shape.needle"[^>]*rotate\(0deg\)/)
      assert.match(html, /--mp-spin-duration:5s/)
    }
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
  assert.deepEqual(definitions, [{ id: 'external:music.vinyl', base: 'aqua', label: '黑胶', assets: { next: url }, source: { folder: 'A', css: '', ini } }])
  assert.deepEqual(issues, ['坏图', 'A：第 5 行 [Other] 未生效，请检查区块名或补充 [Window]',
    'B：第 2 行 [Skin] 皮肤 ID 重复', 'C：第 2 行 [Skin] 未知模板 missing'])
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
  assert.equal(issues.length, 3)
  assert.match(issues[0], /第 2 行 .*未知属性 Title/)
  assert.match(issues[1], /第 4 行 .*未知属性 Name/)
  assert.match(issues[2], /第 11 行 .*Other/)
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
  assert.equal(issues.length, 4)
  for (const [i, key] of ['Title', 'Overlay', 'OverlayOpacity', 'unknown'].entries()) {
    assert.ok(issues[i].includes(`第 ${i === 3 ? 6 : i + 2} 行 [Colors]`) && issues[i].includes(key))
  }
})

test('拼错属性、缺图和语法错误指到原文件行，重复键按最后一行报错', () => {
  const base = '[Window]\r\nWidth=300\r\nHeight=100\r\n; 注释\r\n\r\n[Play]\r\nX=20\r\n'
  const result = readLayout(base + '[Image.Disc]\nSource=art-2.png\nSpinRMP=8\nBadLine')
  assert.ok(result.definitions[0].layout)
  assert.equal(result.issues.length, 3)
  assert.match(result.issues.join('\n'), /第 9 行 \[Image.Disc\].*art-2.png/)
  assert.match(result.issues.join('\n'), /第 10 行 \[Image.Disc\].*SpinRMP/)
  assert.match(result.issues.join('\n'), /第 11 行 .*属性=值/)
  assert.match(readLayout(base + '[PLAY]\nx=280').issues[0], /第 9 行 .*右边界 328/)
  assert.match(readLayout(base + '[Cover]\nSpinRPM=121').issues[0], /第 9 行 .*120/)
})

function trio() {
  const read = (name, path) => ({
    name, assets: {}, ini: readFileSync(new URL('../../examples/skins/三态电台/' + path + 'skin.ini', import.meta.url), 'utf8'),
  })
  return { ...read('三态电台', ''), variants: [read('mini', 'variants/mini/'), read('display', 'variants/display/')] }
}

test('更多菜单只对生效且能到达的回主皮肤动作去重', async () => {
  const { returnsToMain } = await vite.ssrLoadModule('/src/skins/interactions.ts')
  const { definitions: [, mini] } = parseSkinFolders({ folders: [trio()], warnings: [] })
  const item = mini.layout.items.find(p => p.key === 'label.home')
  assert.equal(returnsToMain(item.bindings), true)
  const conditional = { ...item, when: { OnClick: 'Playing' } }
  assert.equal(returnsToMain(activeBindings(conditional, { playing: false })), false)
  assert.equal(returnsToMain(activeBindings(conditional, { playing: true })), true)
  assert.equal(returnsToMain({ OnDoubleClick: ['ToggleMute', 'SwitchSkin:main'] }), true)
  assert.equal(returnsToMain({ OnLongPress: ['SwitchSkin:display', 'SwitchSkin:main'] }), false)
  assert.equal(returnsToMain({ OnClick: ['SwitchSkin:mainland'] }), false)
})

test('首个子皮肤加入后原稿立即可绑定新目标，撤销和重做保留图片及新的目标列表', () => {
  const folder = trio()
  const original = folder.ini.replace(/^OnClick=SwitchSkin:.*$/gm, '')
  const editor = useLayoutDocument(original)
  const images = { 'art-1': 'data:image/png;base64,preview' }
  const patch = editSection(editor.doc.value, 'label.mini', { Text: '打开横条' })
  assert.ok(editor.apply(patch, images))
  const { definitions: [main] } = parseSkinFolders({ folders: [folder], warnings: [] })
  editor.updateFamily(main.family)
  const withTarget = editSection(editor.doc.value, 'label.mini', { OnClick: 'SwitchSkin:mini' })
  assert.ok(editor.apply(withTarget))
  editor.history()
  assert.equal(editor.doc.value.text, patch)
  assert.equal(editor.edits.value, images)
  editor.history()
  assert.equal(editor.doc.value.text, original)
  assert.equal(editor.doc.value.family, main.family)
  editor.history(true)
  editor.history(true)
  assert.equal(editor.edits.value, images)
  assert.deepEqual(editor.doc.value.layout.items.find(p => p.key === 'label.mini').bindings.OnClick, ['SwitchSkin:mini'])
})

test('播放键可重复添加和封装，隐藏或移除图层时主皮肤至少保留一个可见播放键', async () => {
  const { newLayerKey } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
  const { groupSelection } = await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const doc = layoutDocument(templateBase + '[Shape.pad]\nX=80')
  assert.equal(newLayerKey(new Set(), 'play'), 'play')
  const group = groupSelection(doc, ['play', 'shape.pad'])
  const root = group.doc.layout.items.find(p => p.key === group.key)
  const template = parseTemplate(captureTemplate(group.doc, root), true)
  const next = layoutDocument(insertTemplate(doc, undefined, {}, template).text)
  const buttons = next.layout.items.filter(p => p.kind === 'play')
  assert.deepEqual(buttons.map(p => p.key), ['play', 'play.1'])
  assert.equal(buttons[1].parent, group.key)
  assert.equal(imageSlots(next.layout, buttons[0]).length, 6)
  assert.deepEqual(imageSlots(next.layout, buttons[1]), imageSlots(next.layout, buttons[0]))
  const hidden = layoutDocument(editSection(next, 'play', { Visible: 0 }))
  assert.equal(newLayerKey(new Set(hidden.sections.keys()), 'play'), 'play.2')
  assert.throws(() => layoutDocument(removeLayers(hidden, [group.key]).text), /Play/)
  assert.throws(() => layoutDocument(removeLayers(next, ['play', group.key]).text), /Play/)
  const remaining = layoutDocument(removeLayers(next, ['play']).text)
  assert.equal(remaining.layout.items.find(p => p.kind === 'play').key, 'play.1')
  assert.equal(parseTemplate('[Play.right]', true).root.kind, 'play')
})

test('已有更多和队列入口仍可重复插入，保留旧区块名', async () => {
  const { newLayerKey } = await vite.ssrLoadModule('/src/skins/layoutEdit.ts')
  const doc = layoutDocument(templateBase + '[More]\nX=64\n[More.right]\nX=120\n[Queue]')
  assert.equal(newLayerKey(new Set(), 'more'), 'more')
  const template = parseTemplate('[Container.nav]\nWidth=64\nHeight=64\n[More]\nParent=nav', true)
  const next = layoutDocument(insertTemplate(doc, undefined, {}, template).text)
  assert.deepEqual(next.layout.items.filter(p => p.kind === 'more').map(p => p.key), ['more', 'more.right', 'more.1'])
  assert.equal(next.layout.items.find(p => p.key === 'more.1').parent, 'container.nav')
  assert.equal(newLayerKey(new Set(doc.sections.keys()), 'queue'), 'queue.1')
  assert.equal(layoutDocument(doc.text + '\n[Queue.other]').layout.items.at(-1).kind, 'queue')
})

test('组合翻页按钮保留切歌和切换皮肤，插入时检查目标', async () => {
  const { groupSelection, defineComponent } = await vite.ssrLoadModule('/src/skins/editor/componentParts.ts')
  const { inspectPackage } = await vite.ssrLoadModule('/src/skins/editor/componentPackage.ts')
  const family = { root: 'external:ppt', current: 'lesson2', options: ['main', 'lesson2', 'lesson3'].map(value => ({ value, label: value })) }
  const doc = layoutDocument(templateBase + '[Label.prev1]\nOnClick=Previous,SwitchSkin:main\n[Label.next1]\nOnClick=Next,SwitchSkin:lesson3\n[More]', family)
  const group = groupSelection(doc, ['label.prev1', 'label.next1', 'more'])
  const packed = defineComponent(group, 'PPTUI01', '控制器', [], [])
  const ini = captureTemplate(packed, packed.layout.items.find(p => p.key === group.key))
  const { template } = inspectPackage({ ini, manifest: { formatVersion: 1 }, pictures: {} }, {})
  const insert = target => insertTemplate(layoutDocument(templateBase, target), undefined, {}, template)
  const items = layoutDocument(insert(family).text, family).layout.items
  assert.deepEqual(items.filter(p => p.kind === 'label').map(p => p.bindings.OnClick),
    [['Previous', 'SwitchSkin:main'], ['Next', 'SwitchSkin:lesson3']])
  assert.throws(() => insert(undefined), /主皮肤/)
  assert.throws(() => insert({ ...family, options: family.options.slice(0, 2) }), /lesson3/)
  assert.throws(() => parseTemplate(ini.replace('lesson3', '../unsafe'), true), /OnClick/)
  assert.throws(() => parseTemplate(ini.replace('Previous', 'Bogus'), true), /OnClick/)
  assert.throws(() => layoutDocument(doc.text), /OnClick/)
})

test('音乐课七组课件和欣赏页分别循环，跨视图按页配对且不切歌', async () => {
  const root = new URL('../../examples/skins/我们的音乐会/', import.meta.url)
  const { buttonKeys } = await vite.ssrLoadModule('/src/skins/artwork.ts')
  const speakerKeys = ['play', 'pause'].flatMap(name => Object.values(buttonKeys(name)))
  const speaker = readFileSync(new URL('play.png', root))
  function readFolder(name, path) {
    const dir = new URL(path, root)
    const assets = {}
    for (const file of readdirSync(dir)) {
      if (file.endsWith('.png')) assets[file.slice(0, -4)] = 'skin://images/' + 'a'.repeat(64)
    }
    for (const key of speakerKeys) {
      assert.deepEqual(readFileSync(new URL(key + '.png', dir)), speaker, name + '/' + key)
    }
    // CSSOM 及实际图片解码由客户端 MP_CHECK_CLASSROOM 覆盖。
    const ini = readFileSync(new URL('skin.ini', dir), 'utf8')
    assert.ok(Buffer.byteLength(ini) <= 16384)
    return { name, assets, ini }
  }
  const variants = readdirSync(new URL('variants/', root)).map(name => readFolder(name, 'variants/' + name + '/'))
  const { definitions, issues } = parseSkinFolders({
    folders: [{ ...readFolder('我们的音乐会', './'), variants }], warnings: [],
  })
  assert.deepEqual(issues, [])
  assert.equal(definitions[0].family.options.length, 14)
  assert.ok(definitions.every(d => speakerKeys.every(key => d.assets[key])), '所有课件和欣赏页的播放和暂停六态均使用黄色喇叭')
  const layouts = new Map(definitions.map(d => [d.family.current, d.layout.items]))
  const covers = new Set()
  const changes = []
  const panel = []
  const seek = []
  const player = {
    transport: true, canPrevious: true, canNext: true,
    previous: () => changes.push(-1), next: () => changes.push(1),
    currentTime: 24, seekTo: t => seek.push(t),
  }
  let current = 'main'
  const lesson = n => n === 1 ? 'main' : 'lesson' + n
  async function trigger(key, event = 'OnClick') {
    const action = layouts.get(current).find(p => p.key === key)?.bindings?.[event]
    assert.ok(action, current + ' ' + key + ' ' + event)
    await runActions(action, { player, openPanel: id => panel.push(id), switchSkin: id => { current = id } })
  }
  for (let n = 1; n <= 7; n++) {
    assert.equal(current, lesson(n))
    const next = n % 7 + 1
    if (n >= 2 && n <= 6) await trigger('label.demo' + n)
    for (const open of ['cover', 'title', 'label.listen']) {
      await trigger(open)
      assert.equal(current, 'listen' + n)
      await trigger('label.back')
      assert.equal(current, lesson(n))
    }
    assert.deepEqual(changes, [])
    for (const listening of [false, true]) {
      if (listening) await trigger('cover')
      const page = listening ? id => 'listen' + id : lesson
      const sheet = id => !listening ? 'image.slide' + id : id === 1 ? 'shape.sheet1' : 'image.sheet' + id
      const items = layouts.get(current)
      for (const kind of ['play', 'cover', 'title']) assert.equal(items.filter(p => p.kind === kind).length, 1)
      assert.ok(!items.some(p => p.kind === 'progress'))
      const cover = items.find(p => p.kind === 'cover')
      assert.ok(!cover.source)
      if (listening) {
        covers.add([cover.x, cover.y, cover.width, cover.height].join(','))
        assert.ok(items.some(p => p.kind === 'artist'))
      }
      await trigger(sheet(n), 'OnWheelDown')
      assert.equal(current, page(next))
      await trigger(sheet(next), 'OnWheelUp')
      assert.equal(current, page(n))
      await trigger(sheet(n))
      assert.equal(current, page(next))
      await trigger('label.prev' + next)
      assert.equal(current, page(n))
      await trigger('label.next' + n)
      assert.equal(current, page(next))
      await trigger('label.prev' + next)
      assert.equal(current, page(n))
      assert.deepEqual(changes.splice(0), [1, -1, 1, -1, 1, -1])
    }
    await trigger('label.next' + n)
    await trigger('label.back')
    assert.equal(current, lesson(next))
    assert.deepEqual(changes.splice(0), [1])
  }
  assert.equal(covers.size, 7)
  assert.deepEqual(panel, ['search', 'queue', 'library', 'search'])
  assert.deepEqual(seek, [14])
  assert.equal(current, 'main')
  await trigger('label.prev1')
  await trigger('label.restart')
  assert.deepEqual(changes.splice(0), [-1, 1])
  player.canPrevious = player.canNext = false
  await trigger('label.next1')
  assert.equal(current, 'lesson2')
  await trigger('label.prev2')
  assert.deepEqual(changes, [])
  assert.equal(current, 'main')
})

test('三态电台只登记一张卡，主皮肤与子皮肤互切不写偏好，子皮肤可省略播放和返回', async () => {
  const folder = trio()
  const { definitions, issues } = parseSkinFolders({ folders: [folder], warnings: [] })
  assert.deepEqual(issues, [])
  const [main, mini, display] = definitions
  const { catalog, settings, writes } = setup(main.id)
  await catalog.refresh(async () => definitions)
  assert.deepEqual(catalog.skins.filter(s => s.kind === 'external').map(s => s.id), [main.id])
  assert.equal(mini.source.folder, '三态电台/variants/mini')
  assert.equal(isSkinId(mini.id), false)
  const click = async key => {
    const sequence = settings.activeSkin.layout.items.find(p => p.key === key).bindings.OnClick
    await runActions(sequence, { switchSkin: settings.switchSkin })
  }
  await click('label.mini')
  assert.equal(settings.activeSkin.desktopWidth, 348)
  await click('label.home')
  assert.equal(settings.activeSkin.id, main.id)
  await click('label.mini')
  await click('label.board')
  assert.equal(settings.activeSkin.id, display.id)
  assert.ok(display.layout.items.every(p => p.kind !== 'play' && !p.bindings))
  settings.switchSkin('../other')
  assert.equal(settings.activeSkin.id, display.id)
  assert.deepEqual(writes, [])
  settings.selectSkin(mini.id)
  assert.deepEqual(writes, [[key, main.id]])
  assert.equal(settings.activeSkin.id, mini.id)
  await catalog.refresh(async () => [main])
  assert.equal(settings.activeSkin.id, main.id)
  await catalog.refresh(async () => definitions)
  assert.equal(settings.activeSkin.id, main.id)
  const restart = setup(writes[0][1])
  await restart.catalog.refresh(async () => definitions)
  assert.equal(restart.settings.activeSkin.id, main.id)
})

test('子皮肤布局编辑沿用所在包的可选目标和播放键规则，切换后终止原动作链', async () => {
  const { definitions: [, mini] } = parseSkinFolders({ folders: [trio()], warnings: [] })
  const ini = mini.source.ini
  assert.throws(() => layoutDocument(ini), /Play/)
  const editor = useLayoutDocument(ini, {}, mini.family)
  const doc = editor.doc.value
  assert.throws(() => layoutDocument(ini.replace('SwitchSkin:main', 'SwitchSkin:other'), mini.family), /other/)
  const next = editSection(doc, 'label.home', { OnClick: 'SwitchSkin:DISPLAY,ToggleMute' })
  editor.apply(next)
  const sequence = editor.doc.value.layout.items.find(p => p.key === 'label.home').bindings.OnClick
  const calls = []
  await runActions(sequence, { switchSkin: key => calls.push(key) })
  assert.deepEqual(calls, ['display'])
  editor.history()
  assert.equal(editor.doc.value.text, ini)
})

test('子皮肤按主皮肤隔离标识，重复、保留名、越级目标和损坏布局都有诊断', () => {
  const main = trio()
  const child = (id, ini = '[Skin]') => ({ name: id, ini, assets: {} })
  main.variants.push(child('MINI'), child('main'), child('broken', '[Window]\nWidth=0'), child('a/b'))
  const other = { name: 'other', assets: {}, ini: '[Skin]', variants: [child('mini')] }
  const { definitions, issues } = parseSkinFolders({ folders: [main, other], warnings: [] })
  assert.equal(issues.length, 4)
  assert.deepEqual(definitions.map(s => s.id), ['external:trio', 'external:trio/mini', 'external:trio/display',
    'external:other', 'external:other/mini'])
  assert.deepEqual(definitions[0].family.options.map(o => o.value), ['main', 'mini', 'display'])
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

test('缩放按生效皮肤保存，换肤、目录回退和重启都不串用倍率', async () => {
  const data = new Map()
  globalThis.window = { localStorage: {
    getItem: name => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value),
  } }
  const pinia = createPinia()
  const settings = useSettingsStore(pinia)
  const catalog = useSkinCatalog(pinia)
  assert.equal(settings.skinScale, 100)
  settings.setSkinScale(201)
  assert.equal(settings.skinFactor, 2)
  await catalog.refresh(async () => [vinyl])
  settings.selectSkin(vinyl.id)
  assert.equal(settings.skinScale, 100)
  settings.setSkinScale(45)
  assert.equal(settings.skinScale, 50)
  settings.setSkinScale(131.6)
  settings.setSkinScale(NaN)
  await catalog.refresh(async () => [])
  assert.equal(settings.skinScale, 200)
  const restart = createPinia()
  const restored = useSettingsStore(restart)
  assert.equal(restored.skinScale, 200)
  await useSkinCatalog(restart).refresh(async () => [vinyl])
  assert.equal(restored.skinScale, 132)
  data.set('music-player.skin-scale.v1.default', '9999')
  assert.equal(useSettingsStore(createPinia()).skinScale, 100)
  window.localStorage.setItem = () => { throw new Error('quota') }
  restored.setSkinScale(80)
  assert.equal(restored.scaleSaveFailed, true)
  assert.equal(restored.skinScale, 80)
})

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

test('Alpha 背景与独立表面取并集，缺图给出提示，旧布局仍沿用独立表面', () => {
  const ini = '[Window]\nWidth=300\nHeight=100\nAlphaClip=true\n[Play]\n[Surface.panel]\nX=120'
  const { layout } = layoutDocument(ini)
  assert.equal(layout.alphaClip, true)
  assert.equal(layout.split, false)
  assert.match(readLayout(ini).issues[0], /background\.png/)
  assert.throws(() => layoutDocument(ini.replace('true', 'yes')), /alphaclip/)
  assert.throws(() => layoutDocument(ini.replace('true', 'false')), /独立表面/)
})

test('动态裁切只对选中的图片生效，编辑后重载，关闭画布裁切有提示', () => {
  const ini = '[Window]\nWidth=300\nHeight=100\n[Play]\n[Image.pet]\nX=60\nSource=art-1.png'
  const doc = layoutDocument(ini)
  assert.equal(doc.layout.items[1].dynamicClip, false)
  const enabled = editSection(doc, 'image.pet', { DynamicClip: 1 })
  assert.equal(layoutDocument(enabled).layout.items[1].dynamicClip, true)
  assert.match(readLayout(enabled).issues[0], /动态透明裁切.*AlphaClip/)
  assert.equal(layoutDocument(editSection(layoutDocument(enabled), 'image.pet', { DynamicClip: 0 })).layout.items[1].dynamicClip, false)
  assert.throws(() => layoutDocument(ini + '\nDynamicClip=yes'), /dynamicclip/)
  assert.throws(() => layoutDocument(ini.replace('[Play]', '[Play]\nDynamicClip=1')), /dynamicclip.*Image/)
})

test('可视化默认律动条，可改为旋涡，错误效果有行号', () => {
  const ini = '[Window]\nWidth=300\nHeight=100\n[Play]\n[Visualizer]\nX=60'
  assert.equal(layoutDocument(ini).layout.items[1].effect, 'bars')
  assert.equal(layoutDocument(ini + '\nEffect=Vortex').layout.items[1].effect, 'vortex')
  assert.throws(() => layoutDocument(ini + '\nEffect=bad'), /第 7 行 .*bars/)
})

test('图层开关可共用目标，滑动表面收起坐标受画布限制', () => {
  const ini = '[Window]\nWidth=300\nHeight=100\nAlphaClip=1\n[Play]\n[Toggle.Left]\nX=50\n[Surface.panel]\nX=120\nGroup=LEFT\nClosedX=70\n[Toggle.close]\nTarget=Left\nGroup=Left'
  const { items } = layoutDocument(ini).layout
  assert.equal(items[1].target, items[2].group)
  assert.equal(items[3].target, items[1].target)
  assert.deepEqual(items[2].closed, { x: 70, y: 0 })
  assert.throws(() => layoutDocument(ini.replace('LEFT', 'right')), /Toggle.right/)
  assert.throws(() => layoutDocument(ini.replace('ClosedX=70', 'ClosedX=280')), /closedx/)
  assert.throws(() => layoutDocument(ini.replace('[Play]', '[Play]\nGroup=left')), /始终可见/)
})

test('游标开关沿收起坐标拖动，同组静止装饰、普通开关和跨组开关不触发拖动', async () => {
  const { isDrawerHandle } = await vite.ssrLoadModule('/src/skins/layout.ts')
  const ini = readFileSync(new URL('../../examples/skins/游标/skin.ini', import.meta.url), 'utf8')
  const doc = layoutDocument(ini)
  const [handle] = doc.layout.items.filter(isDrawerHandle)
  assert.equal(handle.key, 'toggle.mix')
  assert.equal(handle.group, 'mix')
  assert.deepEqual(handle.closed, { x: 392, y: handle.y })
  assert.equal(doc.layout.items.filter(isDrawerHandle).length, 1)
  assert.throws(() => layoutDocument(editSection(doc, handle.key, { ClosedX: '' })), /closedwidth.*toggle.mix/)
  const cleared = layoutDocument(editSection(doc, handle.key, { ClosedX: '', X: 392 }))
  assert.equal(cleared.layout.items.find(p => p.key === handle.key).group, undefined)
  assert.equal(cleared.layout.items.some(isDrawerHandle), false)
  const other = layoutDocument(ini + '\n[Toggle.side]\nTarget=side\nGroup=mix\nClosedX=20')
  assert.equal(other.layout.items.some(p => p.key === 'toggle.side' && isDrawerHandle(p)), false)
  assert.throws(() => layoutDocument(ini + '\n[Surface.case]\nWidth=700\nHeight=144'), /AlphaClip/)
  assert.throws(() => layoutDocument(ini + '\n[Shape.bad]\nClosedY=10'), /Group/)
})

test('伸缩画布校验收起尺寸、开关和其他分组的两个端点', () => {
  const ini = '[Window]\nWidth=320\nHeight=200\nGroup=A\nClosedWidth=160\nClosedHeight=100\n[Play]\n[Toggle.A]\nX=280\nY=160\nClosedX=120\nClosedY=60'
  const doc = layoutDocument(ini)
  assert.deepEqual(doc.layout.fold, { group: 'a', width: 160, height: 100 })
  assert.equal(layoutDocument(ini + '\n[Volume]\nGroup=a\nX=180').layout.items.length, 3)
  assert.throws(() => layoutDocument(ini.replace('Group=A', 'Group=')), /Group/)
  assert.throws(() => layoutDocument(ini.replace('Group=A', 'Group=missing')), /缺少开关/)
  assert.throws(() => layoutDocument(ini.replace('Width=160', 'Width=321')), /closedwidth/)
  assert.throws(() => layoutDocument(ini.replace('Height=100', 'Height=40')), /closedheight.*play/)
  assert.throws(() => layoutDocument(ini + '\n[Toggle.B]\nClosedX=160'), /closedwidth.*toggle.b/)
  const fixed = layoutDocument(ini.split('[Play]')[0] + '[Play]\n[Toggle.A]\nX=60')
  const { layout } = layoutDocument(dragCanvas(fixed, 'se', -320, -200, 1))
  assert.deepEqual([layout.width, layout.height], [160, 100])
})

test('IRIS 两翼和叶片共用内置条件，拨片与控制台保持独立', () => {
  const ini = readFileSync(new URL('../../examples/skins/IRIS/skin.ini', import.meta.url), 'utf8')
  const { items } = layoutDocument(ini).layout
  const held = items.filter(item => item.openWhen)
  assert.equal(held.filter(p => p.key.startsWith('image.vane')).length, 10)
  for (const key of ['surface.left', 'surface.right', 'title', 'shape.needle']) {
    assert.equal(items.find(item => item.key === key).openWhen, 'Playing')
  }
  assert.ok(held.every(item => item.group === 'console' && item.closed && !item.target))
  assert.equal(items.find(item => item.kind === 'toggle').openWhen, undefined)
  assert.equal(items.find(item => item.kind === 'volume').openWhen, undefined)
})

test('单层展开条件校验两端边界，非法值扫描时降级，编辑时拒绝', () => {
  const ini = '[Window]\nWidth=300\nHeight=120\nGroup=a\nClosedWidth=160\n[Play]\n[Toggle.a]\nX=90\nClosedX=50\n[Next]\nGroup=a\nX=220\nClosedX=120'
  assert.equal(layoutDocument(ini).layout.items.at(-1).openWhen, undefined)
  assert.throws(() => layoutDocument(ini + '\nOpenWhen=Playing'), /closedwidth.*next/)
  assert.throws(() => layoutDocument(ini.replace('[Next]', 'OpenWhen=Playing\n[Next]')), /openwhen/i)
  assert.throws(() => layoutDocument(ini + '\nOpenWhen=Unknown'), /openwhen/i)
  const { definitions, issues } = parseSkinFolders({ folders: [{ name: 'open', assets: {}, ini: ini + '\nOpenWhen=Unknown' }], warnings: [] })
  assert.match(issues.join(), /openwhen.*已忽略/i)
  assert.equal(definitions[0].layout.items.at(-1).openWhen, undefined)
})

test('抽屉支持斜向和逆向行程，缩小画布时保护收起端点', () => {
  const ini = '[Window]\nWidth=300\nHeight=180\n[Play]\n[Toggle.A]\nX=50\nY=20\nClosedX=220\nClosedY=120'
  const doc = layoutDocument(ini)
  const { layout } = layoutDocument(dragCanvas(doc, 'se', -300, -180, 1))
  assert.equal(layout.width, 256)
  assert.equal(layout.height, 156)
  assert.deepEqual(layout.items[1].closed, { x: 220, y: 120 })
  assert.throws(() => layoutDocument(ini.replace('120', '160')), /closedy/)
})

test('WMP 抽屉可放内嵌队列，停止和效果切换沿用布局检查', () => {
  const ini = '[Window]\nWidth=760\nHeight=394\n[Play]\n[Queue]\nInline=1\n[Stop]\nHotspot=1\n[Effects]'
  const { items } = layoutDocument(ini).layout
  assert.equal(items[1].inline, true)
  assert.equal(items[2].hotspot, true)
  assert.throws(() => layoutDocument(ini.replace('Inline=1', 'Inline=bad')), /inline/)
})

const nested = '[Window]\nWidth=300\nHeight=140\n[Play]\nParent=B\nX=6\n[Title]\nParent=b\nX=60\n' +
  '[Container.B]\nParent=A\nX=20\nY=10\nWidth=150\nHeight=70\n[Container.a]\nX=50\nY=12\nWidth=190\nHeight=100'

test('容器允许前向引用，省略宽度时按父容器计算，同层保留配置顺序', () => {
  const { items } = layoutDocument(nested).layout
  assert.deepEqual(items.map(p => p.key), ['play', 'title', 'container.b', 'container.a'])
  assert.deepEqual(canvasBox(items, items[0]), { x: 76, y: 22, width: 48, height: 48 })
  assert.equal(items[1].width, 90)
  assert.throws(() => layoutDocument(nested.replace('Parent=B', 'Parent=gone')), /找不到父容器/)
  assert.throws(() => layoutDocument(nested + '\nParent=b'), /循环嵌套/)
  assert.throws(() => layoutDocument(nested + '\nVisible=0'), /可见的/)
  assert.throws(() => layoutDocument(nested + '\nVisibleWhen=Playing'), /始终可见/)
  assert.throws(() => layoutDocument(nested + '\nRotation=90'), /rotation/)
  assert.throws(() => layoutDocument(nested + '\n[Surface.x]\nParent=b'), /根画布/)
  const chain = n => '[Window]\nWidth=80\nHeight=80\n[Play]\nParent=1' +
    Array.from({ length: n }, (_, i) => '\n[Container.' + (i + 1) + ']\nWidth=80\nHeight=80' +
      (i + 1 < n ? '\nParent=' + (i + 2) : '')).join('')
  assert.doesNotThrow(() => layoutDocument(chain(8)))
  assert.throws(() => layoutDocument(chain(9)), /过深/)
})

test('裁切允许负坐标与越界，不能藏起播放键或把唯一开关放进收起组', () => {
  const overflow = nested.replace('X=20', 'X=-5')
  assert.throws(() => layoutDocument(overflow), /x 应在/)
  assert.doesNotThrow(() => layoutDocument(overflow + '\nClip=1'))
  assert.throws(() => layoutDocument(overflow.replace('X=-5', 'X=-9') + '\nClip=1'), /始终可见/)
  assert.throws(() => layoutDocument(nested + '\nClip=1\n[Container.c]\nGroup=box\nWidth=50\nHeight=50\n[Toggle.box]\nParent=c'), /缺少开关/)
  const ini = readFileSync(new URL('../../examples/skins/机芯/skin.ini', import.meta.url), 'utf8')
  assert.deepEqual(readLayout(ini).issues, [])
  assert.throws(() => layoutDocument(ini.replace('X=480', 'X=465')), /独立表面内/)
  assert.throws(() => layoutDocument(ini.replaceAll('Clip=1', 'Clip=0')), /超出父容器/)
})

test('列表拖放整组换父级，表面和同名容器分开，撤销还原原文', () => {
  const text = `[Window]
Width=560
Height=220
[Play]
X=75
Y=40
[Container.surface]
X=50
Y=20
Width=240
Height=150
[Label.child]
Parent=surface
X=5
Y=70
Text=保留后代
[Surface.surface]
X=20
Y=10
Width=430
Height=190
[More]
X=270
Y=10`
  const draft = useLayoutDocument(text, {})
  const before = draft.doc.value
  const [play, group, child, panel, more] = before.layout.items
  assert.equal(child.parent, group.key)
  const pair = layoutDocument(reparent(before, [play, more], group))
  assert.equal(pair.layout.items[4].x - pair.layout.items[0].x, more.x - play.x)
  assert.equal(pair.layout.items[4].x + more.width, group.width)
  assert.equal(reparent(before, panel, group), text)
  assert.equal(reparent(before, group, group), text)
  assert.equal(reparent(before, play, more), text)
  assert.equal(reparent(before, child, group), text)
  assert.ok(draft.apply(reparent(before, [group, child, play], panel)))
  const moved = draft.doc.value
  const parts = moved.layout.items
  assert.deepEqual(parts.map(p => p.parent), [panel.key, panel.key, group.key, undefined, undefined])
  for (const [i, p] of parts.entries()) assert.deepEqual(canvasBox(parts, p), canvasBox(before.layout.items, before.layout.items[i]))
  const shifted = layoutDocument(placePart(moved, parts[3], dragBox(moved.layout, parts[3], 'move', 15, 0, 0)))
  assert.equal(canvasBox(shifted.layout.items, shifted.layout.items[2]).x, 70)
  assert.equal(dragBox(moved.layout, parts[3], 'e', -400, 0, 0, true).width, 270)
  const root = layoutDocument(reparent(moved, parts[0]))
  assert.equal(root.layout.items[0].parent, undefined)
  assert.equal(root.layout.items[0].x, 75)
  assert.equal(removeLayers(moved, [panel.key]).count, 4)
  draft.history()
  assert.equal(draft.doc.value.text, text)
  assert.equal(draft.canUndo.value, false)
  draft.history(true)
  assert.equal(draft.doc.value.text, moved.text)
})

test('容器不可拖入后代，独立表面只接收放得下的子层', () => {
  const doc = layoutDocument(nested)
  const [, , inner, outer] = doc.layout.items
  assert.equal(reparent(doc, outer, inner), nested)
  const ini = templateBase + '[Surface]\nWidth=640\nHeight=180\n[Surface.small]\nWidth=20\nHeight=20'
  const draft = useLayoutDocument(ini, {})
  const [play, base, small] = draft.doc.value.layout.items
  assert.throws(() => reparent(draft.doc.value, play, small), /超出目标范围/)
  assert.equal(draft.doc.value.text, ini)
  assert.equal(draft.canUndo.value, false)
  assert.equal(layoutDocument(reparent(draft.doc.value, play, base)).layout.items[0].parent, 'surface')
  assert.throws(() => layoutDocument(ini + '\nParent=surface.'), /独立表面必须/)
})

test('拖动、缩小和换父容器复用局部坐标，重新解析仍保持画布位置', () => {
  const doc = layoutDocument(nested)
  const { items } = doc.layout
  const [play, title, inner, outer] = items
  assert.equal(dragBox(doc.layout, play, 'move', 999, 0, 1).x, 102)
  assert.equal(dragBox(doc.layout, outer, 'e', -999, 0, 1).width, 170)
  const moved = layoutDocument(placePart(doc, outer, dragBox(doc.layout, outer, 'move', 10, 0, 1)))
  assert.equal(moved.layout.items[0].x, 6)
  assert.equal(canvasBox(moved.layout.items, moved.layout.items[0]).x, 86)
  const changed = layoutDocument(reparent(doc, title, outer))
  assert.equal(changed.layout.items[1].parent, outer.key)
  assert.deepEqual(canvasBox(changed.layout.items, changed.layout.items[1]), canvasBox(items, title))
  const root = layoutDocument(reparent(doc, inner))
  assert.equal(root.layout.items[2].parent, undefined)
  assert.deepEqual(canvasBox(root.layout.items, root.layout.items[0]), canvasBox(items, play))
})
