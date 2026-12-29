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
Height=30
[Label.secret]
Parent=deck
Visible=0
Text=hidden` }
  window.hostApi = {
    listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }),
    saveSkinLayout: async (_, __, ___, text) => { folder.ini = window.savedLayout = text; return '' },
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
  const mouse = (type, p, dx = 0, dy = 0, modifiers = 0) => page.send('Input.dispatchMouseEvent', {
    modifiers,
    type, x: p.cx + dx * scale, y: p.cy + dy * scale,
    button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  const center = await page.box('.design [data-part=visualizer]')
  if (!center) throw new Error('未加载重叠图层测试皮肤，请重新启动测试用 Vite 服务')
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
  await click('[data-layer=visualizer]')
  const aligned = () => page.evaluate(`(() => {
    const edge = s => document.querySelector('.design ' + s)?.getBoundingClientRect()
    const peer = edge('[data-part="shape.peer"]')
    return Math.abs(edge('.guide.vertical')?.left - peer.left) < 1 &&
      Math.abs(edge('.guide.horizontal')?.top - peer.top) < 1
  })()`)
  await mouse('mousePressed', center)
  await mouse('mouseMoved', center, 19, 9)
  check('嵌套层接近相邻边缘时双轴吸附，参考线经过目标边缘', await aligned() && await field('x') === 40 && await field('y') === 30)
  await mouse('mouseMoved', center, 19, 9, 1)
  check('Alt 临时关闭对齐', await field('x') === 39 && !await page.evaluate('!!document.querySelector(".guide")'))
  await mouse('mouseReleased', center, 19, 9, 1)
  await click('.layout-editor .undo')
  const resize = await page.box('.selection [data-handle=se]')
  await mouse('mousePressed', resize)
  await mouse('mouseMoved', resize, 20, 10)
  check('拉伸时仅移动边显示对齐线', await aligned())
  await mouse('mouseReleased', resize, 20, 10)
  check('松手清除对齐线', !await page.evaluate('!!document.querySelector(".guide")'))
  await click('.layout-editor .undo')
  await click('[data-layer="shape.peer"]')
  const peer = await page.box('.design [data-part="shape.peer"]')
  await mouse('mousePressed', peer)
  await mouse('mouseMoved', peer, -89, -64)
  check('不同尺寸的图层按中心对齐', await field('x') === 50 && await field('y') === 45 &&
    Math.abs((await page.box('.guide.vertical')).left - center.cx) < 1)
  await mouse('mouseReleased', peer, -89, -64)
  await click('.layout-editor .undo')
  const height = '.inspect .geometry [name=height]'
  const tick = () => page.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  await click('[data-layer="container.deck"]')
  await page.evaluate(`document.querySelector('${height}').scrollIntoView({ block: 'center' })`)
  const parent = await page.evaluate(`(() => {
    const r = document.querySelector('${height}').getBoundingClientRect()
    return { cx: r.right - 14, cy: r.top + r.height / 2 }
  })()`)
  await page.clickAt(parent.cx, parent.cy)
  check('单击数值框右侧只聚焦，不触发加减', await field('height') === 160 &&
    await page.evaluate(`document.activeElement === document.querySelector('${height}')`))
  await page.evaluate('document.activeElement.blur()')
  check('右侧双箭头是输入框背景，图标处仍命中输入框', await page.evaluate(`(() => {
    const el = document.querySelector('${height}')
    const style = getComputedStyle(el)
    return style.appearance === 'textfield' && style.backgroundImage !== 'none' &&
      document.elementFromPoint(${parent.cx}, ${parent.cy}) === el
  })()`))
  await mouse('mousePressed', parent)
  await mouse('mouseMoved', parent, 30 / scale)
  await mouse('mouseReleased', parent, 30 / scale)
  await tick()
  check('从右侧图标位置横拖父层高度，同步拉伸音乐可视化', await field('height') === 170 &&
    await page.evaluate(`Math.abs(document.querySelector('.design [data-part=visualizer]').getBoundingClientRect().height - 85 * ${scale}) < 1`))
  await click('.layout-editor .undo')
  await click('[data-layer=visualizer]')
  await page.evaluate(`document.querySelector('${height}').scrollIntoView({ block: 'center' })`)
  const pos = await page.box(height)
  const number = (type, pixels) => mouse(type, pos, pixels / scale)
  await number('mousePressed', 0)
  await number('mouseMoved', 5)
  await number('mouseMoved', 30)
  await tick()
  check('高度横拖实时改变预览', await field('height') === 90 && await page.evaluate('!!document.querySelector(".number-cursor")'))
  check('横拖时光标与框内图标一致，只有锁定指针才显示虚拟光标', await page.evaluate(`(() => {
    const el = document.querySelector('${height}')
    const cursor = document.querySelector('.number-cursor')
    if (!cursor) return false
    const style = getComputedStyle(cursor)
    const input = getComputedStyle(el)
    return input.cursor.startsWith(input.backgroundImage) && style.backgroundImage === input.backgroundImage &&
      style.pointerEvents === 'none' && (style.visibility === 'visible') === (document.pointerLockElement === el)
  })()`))
  await number('mouseReleased', 30)
  await tick()
  check('松手完成调节，恢复光标并释放锁定', await field('height') === 90 &&
    await page.evaluate(`getComputedStyle(document.querySelector('${height}')).cursor === 'ew-resize'`) &&
    await page.evaluate('!document.pointerLockElement && !document.querySelector(".number-cursor")'))
  await click('.layout-editor .undo')
  check('数值横拖只占一步撤销', await field('height') === 80)
  await number('mousePressed', 0)
  await number('mouseMoved', -30)
  await tick()
  check('向左缩小高度', await field('height') === 70)
  for (const type of ['keyDown', 'keyUp'])
    await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', windowsVirtualKeyCode: 27 })
  await number('mouseReleased', -30)
  await tick()
  check('Esc 还原高度并保留重做', await field('height') === 80 && await page.evaluate('!document.querySelector(".layout-editor .redo").disabled'))
  // 模拟宿主把指针从右端送到左端，跨屏跳跃不能变成一次大幅反向输入。
  await page.evaluate('window.wrapCalls = 0; window.hostApi.wrapEditorPointer = async () => { window.wrapCalls++ }')
  await number('mousePressed', 0)
  await number('mouseMoved', 1279 - pos.cx)
  await tick()
  const edge = await field('height')
  await number('mouseMoved', 1 - pos.cx)
  await number('mouseMoved', 31 - pos.cx)
  await number('mouseReleased', 31 - pos.cx)
  await tick()
  check('跨边后继续向右调数，不把光标换边计入位移', await page.evaluate('window.wrapCalls > 0') &&
    edge > 80 && await field('height') === edge + 10)
  await click('.save-layout')
  await tick()
  await click('.edit-layout')
  await tick()
  await click('[data-layer=visualizer]')
  check('保存重开仍有调整后的高度', await field('height') === edge + 10)
  const bg = '.inspect .geometry [name=background]'
  const painted = selector => page.evaluate(`getComputedStyle(document.querySelector('.design ${selector}')).backgroundColor`)
  for (const [layer, target] of [['shape.peer', '[data-part="shape.peer"] .visual'], ['window', '.layout-canvas']]) {
    await click(`[data-layer="${layer}"]`)
    const initial = await painted(target)
    await page.evaluate(`{ const input = document.querySelector('${bg}'); input.value = '#123456'; input.dispatchEvent(new Event('change')) }`)
    await tick()
    check(layer + ' 设置背景色', await painted(target) === 'rgb(18, 52, 86)')
    await click('.geometry .transparent')
    await tick()
    check(layer + ' 透明背景', await painted(target) === 'rgba(0, 0, 0, 0)')
    await click('.geometry .default-bg')
    await tick()
    check(layer + ' 可恢复原来的默认背景', await painted(target) === initial)
    await click('.layout-editor .undo')
  }
  await click('.save-layout')
  await tick()
  await click('.edit-layout')
  await tick()
  check('重开保留透明背景', await painted('.layout-canvas') === 'rgba(0, 0, 0, 0)' &&
    await painted('[data-part="shape.peer"] .visual') === 'rgba(0, 0, 0, 0)')
  check('正式播放器应用透明画布', await page.evaluate(`getComputedStyle(document.querySelector('.queue-dock .layout-canvas')).backgroundColor === 'rgba(0, 0, 0, 0)'`))
  const exists = key => page.evaluate(`!!document.querySelector('[data-layer="${key}"]')`)
  const pressDelete = async () => {
    for (const type of ['keyDown', 'keyUp'])
      await page.send('Input.dispatchKeyEvent', { type, key: 'Delete', windowsVirtualKeyCode: 46 })
    await tick()
  }
  await click('[data-layer=play]')
  await pressDelete()
  check('保留主播放键', await exists('play') && await page.evaluate('document.querySelector(".inspect .delete-layer").disabled'))
  await click('[data-layer=visualizer]')
  await click('.inspect .hide')
  const recoverable = () => page.evaluate('!!document.querySelector(".layers .add optgroup[label=恢复隐藏图层] option[value=visualizer]")')
  check('隐藏后仍可恢复', !await exists('visualizer') && await recoverable())
  await click('.layout-editor .undo')
  await click('[data-layer=visualizer]')
  await page.evaluate(`document.querySelector('${height}').focus()`)
  await pressDelete()
  check('在数值框中按 Delete 不删图层', await exists('visualizer'))
  await page.evaluate('document.querySelector(".layout-editor").focus()')
  await pressDelete()
  check('Delete 移除图层，恢复列表不留副本', !await exists('visualizer') && !await recoverable())
  await click('.layout-editor .undo')
  await click('[data-layer=cover]')
  await page.evaluate('document.querySelector("[data-layer=visualizer]").dispatchEvent(new MouseEvent("click", { ctrlKey: true }))')
  await click('.inspect .delete-layer')
  check('多选删除只影响选中项', !await exists('cover') && !await exists('visualizer') && await exists('shape.peer'))
  await click('.layout-editor .undo')
  await page.evaluate('document.querySelector(\'[data-layer="container.deck"]\').dispatchEvent(new MouseEvent("contextmenu"))')
  await click('.layer-menu .delete-layer')
  check('右键删除整个容器', !await exists('container.deck') && !await exists('cover') && await exists('play'))
  check('草稿删除不影响正式播放器', await page.evaluate(`!!document.querySelector('.queue-dock [data-part="container.deck"]')`))
  await click('.layout-editor .undo')
  check('一次撤销还原整组', await exists('container.deck') && await exists('visualizer') && await exists('cover') && await exists('shape.peer'))
  await click('.layout-editor .redo')
  await click('.save-layout')
  await tick()
  await click('.edit-layout')
  await tick()
  check('保存重开后隐藏子层也从配置移除', !await exists('container.deck') && await exists('play') &&
    await page.evaluate('!/(deck|secret|visualizer|cover|peer)/i.test(window.savedLayout)'))
  const leaving = '.queue-dock [data-part="container.deck"].drawer-leave-active'
  // 正式播放器有退出过渡，等离场结束再检查 DOM。
  for (let i = 0; i < 25 && await page.evaluate(`!!document.querySelector('${leaving}')`); i++) await tick()
  check('正式播放器同步移除容器并保留播放键', await page.evaluate(`!document.querySelector('.queue-dock [data-part="container.deck"]') &&
    !!document.querySelector('.queue-dock [data-part=play]')`))
}
