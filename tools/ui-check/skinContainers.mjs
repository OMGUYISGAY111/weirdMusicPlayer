import { readFileSync } from 'node:fs'

export async function checkSkinContainers(page, check) {
  const ini = readFileSync(new URL('../../examples/skins/机芯/skin.ini', import.meta.url), 'utf8')
  const initial = await page.evaluate('(' + setup.toString() + ')(' + JSON.stringify(ini) + ')')
  check('缩放后播放键按两级容器定位，收起的音量滑杆不能命中', initial)
  const toggle = await page.box('.queue-dock [data-part="toggle.mix"] button')
  await page.clickAt(toggle.cx, toggle.cy)
  const volume = await page.box('.queue-dock .mp-volume-range')
  await page.clickAt(volume.cx, volume.cy)
  check('滑出后能用鼠标将嵌套音量调到中点', await page.evaluate(
    'Math.abs(document.querySelector(".queue-dock .mp-volume-range").valueAsNumber - 0.5) < 0.04'))
  await page.clickAt(toggle.cx, toggle.cy)
  check('收回后滑杆退出命中范围', await page.evaluate('!movement.hitVolume()'))

  check('完全被裁掉的滑杆不能接收键盘焦点', await page.evaluate(`(() => {
    const input = document.querySelector('.queue-dock .mp-volume-range')
    input.focus()
    return document.activeElement !== input
  })()`))
  const scale = await page.evaluate('movement.edit()')
  for (const [name, passed] of await page.evaluate('movement.foldLayers()')) check(name, passed)
  const { cx, cy } = await page.box('.design [data-part="play"]')
  const drag = (type, dx) => page.send('Input.dispatchMouseEvent', {
    type, x: cx + dx * scale, y: cy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  const escapeDrag = async () => {
    for (const type of ['keyDown', 'keyUp'])
      await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', windowsVirtualKeyCode: 27 })
  }
  await drag('mousePressed', 0)
  // 外层容器与独立表面两边各留 12 个设计像素。
  await drag('mouseMoved', 10)
  check('从两层嵌套的播放键起拖，移动选中的外层容器', await page.evaluate('movement.position(22, true, true)'))
  await escapeDrag()
  await drag('mouseReleased', 10)
  check('取消后保留外层选择和原始位置', await page.evaluate('movement.position(12, true, true)'))
  await page.clickAt(cx, cy)
  await drag('mousePressed', 0)
  await drag('mouseMoved', 6)
  await drag('mouseMoved', 12)
  check('拖动中实时预览，暂不入历史且不能保存', await page.evaluate('movement.position(50, true, true)'))
  await escapeDrag()
  await drag('mouseReleased', 12)
  check('Esc 恢复拖动前的文档，松手不会再提交', await page.evaluate('movement.position(38, true, true)'))
  await drag('mousePressed', 0)
  await drag('mouseMoved', 6)
  await drag('mouseMoved', 12)
  await drag('mouseReleased', 12)
  for (const [name, passed] of await page.evaluate('movement.verify()')) check(name, passed)
  await page.evaluate('movement.drawer()')
  const handle = '.queue-dock [data-part="toggle.gear"] button'
  const start = await page.box(handle)
  const mouse = (type, dx) => page.send('Input.dispatchMouseEvent', {
    type, x: start.cx + dx, y: start.cy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  await mouse('mousePressed', 0)
  await mouse('mouseMoved', 45)
  const halfway = await page.box(handle)
  await mouse('mouseMoved', 20)
  await mouse('mouseReleased', 20)
  check('父容器和拨片同组滑动，合计行程跟手，折返后收起', Math.abs(halfway.cx - start.cx - 45) < 1 &&
    await page.evaluate('document.querySelector(\'.queue-dock [data-part="toggle.gear"] button\').ariaExpanded === "false"'))
}

// 仅模拟宿主的皮肤目录读写。图层、输入、撤销和保存都经过正式组件。
async function setup(ini) {
  const { hostBridge } = await import('/src/bridge/host.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const catalog = useSkinCatalog(), settings = useSettingsStore()
  const folder = { name: '机芯', ini, assets: {} }
  window.hostApi = {
    listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }),
    saveSkinLayout: async (_, __, ___, text) => { folder.ini = text; return '' },
    getDataDirectory: async () => '{}', getSettings: async () => '',
  }
  hostBridge.ready = true
  await catalog.scan()
  settings.selectSkin('external:movement')
  settings.setSkinScale(75)
  const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const el = selector => document.querySelector(selector)
  const box = selector => el(selector).getBoundingClientRect()
  const click = async selector => {
    el(selector).click()
    await tick()
  }
  const select = async (selector, value) => {
    const input = el(selector)
    input.value = value
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  }
  await tick()
  const hitVolume = () => {
    const input = el('.queue-dock .mp-volume-range')
    const r = input.getBoundingClientRect()
    return input === document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
  }
  window.movement = {
    hitVolume,
    async edit() {
      settings.open = true
      await tick()
      await click('.edit-layout')
      return box('.design').width / 600
    },
    async foldLayers() {
      const result = []
      const layer = key => el('[data-layer="' + key + '"]')
      const arrow = key => layer(key).previousElementSibling
      const fold = async key => { arrow(key).click(); await tick() }
      await click('[data-layer="container.bank"]')
      result.push(['点名称只选中容器，叶子图层没有折叠箭头',
        layer('container.bank').ariaPressed === 'true' && arrow('container.bank').ariaExpanded === 'true' && !arrow('volume')])
      await fold('container.slot')
      await fold('container.bank')
      result.push(['折叠只收起列表后代，保留画布、其他分支和草稿历史',
        arrow('container.bank').ariaExpanded === 'false' && !layer('more') && !layer('volume') &&
        !!layer('play') && !!el('.design [data-part=volume]') && el('.layout-editor .undo').disabled && el('.save-layout').disabled])
      await fold('container.bank')
      result.push(['重新展开保留内层折叠状态', !!layer('more') && !layer('volume') &&
        arrow('container.slot').ariaExpanded === 'false'])
      await click('[data-layer=play]')
      await fold('container.body')
      result.push(['折叠选中项所在分支时选中父容器', !layer('play') && layer('container.body').ariaPressed === 'true'])
      return result
    },
    async drawer() {
      await click('.layout-editor .back')
      settings.open = false
      // 父级行程 80，拨片局部行程 40。按 75% 显示时总行程 90。
      folder.ini = '[Skin]\nId=movement\n[Window]\nWidth=400\nHeight=100\n[Play]\n' +
        '[Container.track]\nWidth=120\nHeight=70\nX=160\nClosedX=80\nGroup=gear\n' +
        '[Toggle.gear]\nParent=track\nX=40\nClosedX=0'
      await catalog.scan()
      await tick()
    },
    position(x, undoDisabled, saveDisabled) {
      return el('.layout-editor [name=x]').valueAsNumber === x &&
        el('.layout-editor .undo').disabled === undoDisabled && el('.save-layout').disabled === saveDisabled
    },
    async verify() {
      const result = []
      const x = () => el('.layout-editor [name=x]').valueAsNumber
      const selected = () => el('[data-layer][aria-pressed=true]').dataset.layer
      await tick()
      result.push(['画布点选自动展开对应路径，其他分支保持折叠', selected() === 'play' &&
        !!el('[data-layer="container.reel"]') && !el('[data-layer=volume]')])
      result.push(['拖动子图层只改本地坐标，选框与控件重合', selected() === 'play' && x() === 50 &&
        Math.abs(box('.design .selection').left - box('.design [data-part=play]').left) < 1])
      await click('.layout-editor .undo')
      result.push(['连续拖动只记一步，撤销后恢复干净草稿', this.position(38, true, true) && !el('.layout-editor .redo').disabled])
      await select('.layout-editor [name=x]', '999')
      result.push(['越界输入被拒绝，控件值和重做记录保留', this.position(38, true, true) && !el('.layout-editor .redo').disabled])
      await click('.layout-editor .redo')
      result.push(['重做恢复拖动终点，可保存', this.position(50, false, false)])
      await click('.layout-editor .undo')
      await select('.layout-editor [name=x]', '49')
      result.push(['撤销后改属性会清掉旧的重做分支', this.position(49, false, false) && el('.layout-editor .redo').disabled])
      await select('.layout-editor [name=x]', '50')
      await click('.layout-editor .undo')
      await click('.layout-editor .redo')
      await select('[name=parent]', 'container.body')
      result.push(['更换父容器后仍在原位', x() === 50 && !!el('.design [data-part="container.body"] > [data-part=play]')])
      await click('[data-layer="container.body"]')
      result.push(['父级选择排除自身及后代', !el('[name=parent] option[value="container.reel"]')])
      await select('.layers .add', 'container')
      await select('[name=clip]', '1')
      await select('.layers .add', 'shape')
      result.push(['新建容器再添加子图层', selected() === 'shape.1' && el('[name=parent]').value === 'container.1'])
      await click('.save-layout')
      await click('.edit-layout')
      await click('[data-layer="container.1"]')
      result.push(['保存重扫再打开，层级、裁切和移动结果保留', el('[name=clip]').value === '1' &&
        el('[name=parent]').value === 'container.body' && !!el('.design [data-part="container.1"] > [data-part="shape.1"]') &&
        settings.activeSkin.layout.items.find(p => p.key === 'play').x === 50 && !catalog.messages.length])
      return result
    },
  }
  const canvas = box('.queue-dock .layout-canvas'), play = box('.queue-dock .mp-play')
  return Math.abs(canvas.width - 450) < 1 && Math.abs(play.left - canvas.left - 50 * .75) < 1 && !hitVolume()
}
