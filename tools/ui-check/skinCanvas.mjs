// 只替换本机皮肤目录，鼠标事件走 Chrome，预览和历史使用正式编辑器。
async function prepare() {
  const { hostBridge } = await import('/src/bridge/host.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const folder = { name: 'stack', assets: {}, ini: `[Skin]
Id=stack
[Window]
Width=600
Height=300
[Play]
X=480
Y=40
[Container.deck]
X=40
Y=40
Width=200
Height=160
[Visualizer]
Parent=deck
X=20
Y=20
Width=100
Height=80
ZIndex=3
[Cover]
Parent=deck
X=20
Y=20
Width=100
Height=80
ZIndex=4
[Shape.peer]
Parent=deck
X=140
Y=110
Width=40
Height=30` }
  window.hostApi = {
    listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }),
    saveSkinLayout: async (_, __, ___, text) => { folder.ini = text; return '' },
    getDataDirectory: async () => '{}', getSettings: async () => '',
  }
  hostBridge.ready = true
  await useSkinCatalog().scan()
  const settings = useSettingsStore()
  settings.selectSkin('external:stack')
  settings.open = true
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  await tick()
  document.querySelector('.edit-layout').click()
  await tick()
  return document.querySelector('.design').getBoundingClientRect().width / 600
}

export async function checkCanvas(page, check) {
  const scale = await page.evaluate('(' + prepare.toString() + ')()')
  const click = selector => page.evaluate(`document.querySelector('${selector}').click()`)
  const selected = () => page.evaluate('document.querySelector("[data-layer][aria-pressed=true]").dataset.layer')
  const field = key => page.evaluate(`document.querySelector('.inspect [name="${key}"]').valueAsNumber`)
  const mouse = (type, p, dx = 0, dy = 0) => page.send('Input.dispatchMouseEvent', {
    type, x: p.cx + dx * scale, y: p.cy + dy * scale,
    button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  const center = await page.box('.design [data-part=visualizer]')
  await page.clickAt(center.cx, center.cy)
  check('首次点击选中顶层封面', await selected() === 'cover')
  await page.clickAt(center.cx, center.cy)
  check('原地再点选中被遮挡的音乐可视化', await selected() === 'visualizer')
  await click('[data-layer=visualizer]')
  await mouse('mousePressed', center)
  await mouse('mouseMoved', center, 14)
  await mouse('mouseReleased', center, 14)
  check('拖动穿过遮挡层，保留当前选择', await selected() === 'visualizer' && await field('x') === 34)
  await click('.layout-editor .undo')
  await click('[data-layer="container.deck"]')
  const corner = await page.box('.selection [data-handle=se]')
  await mouse('mousePressed', corner)
  await mouse('mouseMoved', corner, -100, -80)
  await mouse('mouseReleased', corner, -100, -80)
  check('拖动父层手柄同时缩小重叠的子层', await field('width') === 100 &&
    await page.evaluate(`[...document.querySelectorAll('.design [data-part=cover], .design [data-part=visualizer]')]
      .every(el => Math.abs(el.getBoundingClientRect().width - 50 * ${scale}) < 1)`))
  await click('.layout-editor .undo')
  check('一次撤销恢复容器尺寸', await field('width') === 200)
}
