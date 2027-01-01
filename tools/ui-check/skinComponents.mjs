import { readFileSync } from 'node:fs'
import { setupEditor } from './skinBindings.mjs'
import { checkComponentCss } from './componentCss.mjs'

export async function checkSkinComponents(page, check) {
  const ini = readFileSync(new URL('./component-knob.ini', import.meta.url), 'utf8')
  const run = (fn, ...args) => page.evaluate('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')')
  const images = await run(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4
    canvas.height = 45
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#61FCBF'
    ctx.fillRect(0, 0, 4, 45)
    const green = canvas.toDataURL()
    ctx.fillStyle = '#DE5090'
    ctx.fillRect(0, 0, 4, 45)
    return { 'art-1': green, 'art-2': canvas.toDataURL() }
  })
  const url = 'skin://images/'
  const assets = { 'art-1': url + 'a'.repeat(64), 'art-2': url + 'b'.repeat(64) }
  check('组件包选择器、关键帧、图片重映射与导入隔离', await run(checkComponentCss, images))
  const css = '[data-part="shape.base"] { rotate: 11deg }'
  await run(setupEditor, ini, '封装', 'external:pack', { images, assets, css })
  await run(() => {
    const { folder, get, tick } = window.meter
    window.meter.change = async (selector, value, type = 'change') => {
      const el = get(selector)
      el.value = value
      el.dispatchEvent(new Event(type, { bubbles: true }))
      await tick()
    }
    window.hostApi.saveSkinLayoutWithImages = async (name, create, previous, text, edits) => {
      const changes = JSON.parse(edits)
      if (changes.length !== 1 || changes[0].Key !== 'art-3' || changes[0].Data !== folder.images['art-1'])
        throw Error('新增图片与来源不符')
      folder.assets['art-3'] = 'skin://images/' + 'c'.repeat(64)
      return window.hostApi.saveSkinLayout(name, create, previous, text)
    }
  })
  check('旧宿主手动指定字体、回退、清空和撤销', await run(async () => {
    const { click, get, tick } = window.meter
    await click('[data-layer="label.sample"]')
    const style = () => getComputedStyle(get('.design [data-part="label.sample"] .caption')).fontFamily
    const inherited = style()
    await click('.typography .pick-font')
    const search = get('.fonts[open] [aria-label=搜索字体]')
    search.value = 'Missing Test Font'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    await click('.fonts[open] .apply')
    if (!style().includes('Missing Test Font') || !style().includes(inherited)) return false
    await click('.typography .pick-font')
    await click('.fonts[open] .bar:nth-of-type(2) button')
    if (style() !== inherited) return false
    await click('.layout-editor .undo')
    return style().includes('Missing Test Font')
  }))
  check('多选、右键封装、声明音量能力、暴露输入和外观', await run(async () => {
    const { get, click, tick } = window.meter
    await click('[data-layer="shape.base"]')
    for (const part of ['hand', 'pad']) {
      get('[data-layer="shape.' + part + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
      await tick()
    }
    get('[data-layer="shape.pad"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 160 }))
    await tick()
    await click('.pack-menu')
    if (document.querySelector('.package [role="alert"]')) throw Error(get('.package').innerText)
    await window.meter.change('.package [name=componentName]', '机械音量旋钮', 'input')
    await click('.package [value=volume]')
    for (const key of ['base:Background', 'hand:source', 'hand:RotationFrom', 'pad:InputStart', 'pad:Output'])
      await click('[data-expose="shape.' + key + '"]')
    await window.meter.change('.package [aria-label="source 对外名称"]', '指针图片', 'input')
    await window.meter.change('.package [aria-label="Background 对外名称"]', '底座颜色', 'input')
    return get('.package').open
  }))
  if (process.argv.includes('--screenshots')) {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/skin-components.png', Buffer.from(data, 'base64'))
  }
  check('保存并展示已选参数', await run(async () => {
    const { click, get } = window.meter
    await click('.package .pack')
    if (get('.package').open) throw Error(get('.package').innerText)
    return get('.instance').innerText.includes('指针图片') && document.querySelectorAll('.instance .parameter').length === 5
  }))
  check('从我的组件插入独立实例，修改、保存、重开、恢复、撤销', await run(async () => {
    const { change, get, click, settings, tick } = window.meter
    const field = '.instance [aria-label="起始角度"]'
    await change('select.add', 'custom:机械音量旋钮')
    await click('[data-layer="container.component-1"]')
    const image = () => get('.instance .hint').innerText
    if (!image().includes('art-3.png')) throw Error('未分配独立图片')
    await click('.instance .toggle-gallery')
    await click('.instance .gallery [title="art-2.png"]')
    if (!image().includes('art-2.png')) throw Error('未换图')
    await change(field, '-100')
    await click('[data-layer="container.component"]')
    if (!image().includes('art-1.png') || get(field).value !== '-135') throw Error('第一份实例被改写')
    await click('.save-layout')
    await click('.edit-layout')
    if (getComputedStyle(get('.design [data-part="shape.base-1"] > .visual')).rotate !== '11deg')
      throw Error('保存重开后组件 CSS 未跟随新实例')
    await click('[data-layer="container.component-1"]')
    if (get(field).value !== '-100') throw Error('未保存')
    await click('.reset-component')
    if (!image().includes('art-3.png') || get(field).value !== '-135') throw Error('未恢复')
    await click('.layout-editor .undo')
    const ok = get(field).value === '-100' && get('.save-layout').disabled
    await click('.layout-editor .back')
    settings.hide()
    await tick()
    return ok
  }))
  check('更多菜单保留其他入口，收起重复的音量入口', await run(async () => {
    const { click, get } = window.meter
    await click('.queue-dock .more-btn')
    const ok = !get('.more-panel').querySelector('.mp-volume')
    await click('.queue-dock .more-btn')
    return ok
  }))
  const pad = await page.box('.queue-dock [data-part="shape.pad-1"]')
  await page.clickAt(pad.cx, pad.cy - 20)
  check('实际点击第二个旋钮，两个指针都跟随播放器音量', await run(async () => {
    const { get, tick } = window.meter
    await tick()
    const hand = suffix => get('.queue-dock [data-part="shape.hand' + suffix + '"]').style.transform
    return hand('') === hand('-1') && hand('').startsWith('rotate(-20')
  }))
  check('两份实例都改为进度输出后，更多菜单重新提供音量', await run(async () => {
    const { get, click, tick, settings, change } = window.meter
    settings.open = true
    await tick()
    await click('.edit-layout')
    for (const suffix of ['', '-1']) {
      await click('[data-layer="container.component' + suffix + '"]')
      await change('.instance select[aria-label="输出动作"]', 'SeekTo')
      if (!get('.instance').innerText.includes('当前输出不匹配')) return false
    }
    await click('.save-layout')
    settings.hide()
    await tick()
    await click('.queue-dock .more-btn')
    return !!get('.more-panel .mp-volume')
  }))
  check('文字对齐和字号按条件覆盖，退出后恢复，封装后可单独重设对齐', await run(async () => {
    const { get, click, tick, settings, change } = window.meter
    await click('.queue-dock .more-btn')
    settings.open = true
    await tick()
    await click('.edit-layout')
    await click('[data-layer="label.sample"]')
    const style = () => getComputedStyle(get('.design [data-part="label.sample"] .caption'))
    await change('.typography [name=align]', 'center')
    // 展开面板后自适应画布倍率会变化，按图层设计宽度换算字号。
    const size = () => Math.round(parseFloat(style().fontSize) * 170 /
      parseFloat(getComputedStyle(get('.design [data-part="label.sample"]')).width))
    await click('.states summary')
    await change('.states [name=addState]', 'Muted')
    await change('.states [name=stateAlign]', 'right')
    await change('.states [name=stateFontSize]', '24')
    await click('.states [aria-label=模拟静音]')
    if (style().textAlign !== 'right' || size() !== 24) throw Error('条件文字没有生效')
    await click('.states [aria-label=模拟静音]')
    if (style().textAlign !== 'center' || size() !== 13) throw Error('文字没有恢复')
    get('[data-layer="label.sample"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 100, clientY: 160 }))
    await tick()
    await click('.pack-menu')
    await change('.package [name=componentName]', '标题样式', 'input')
    await click('[data-expose="label.sample:Align"]')
    await click('.package .pack')
    const align = '.instance select[aria-label="对齐"]'
    await change(align, 'left')
    if (style().textAlign !== 'left') throw Error('实例未覆盖对齐')
    await click('.reset-component')
    return get(align).value === 'center' && style().textAlign === 'center'
  }))
  check('批量导入目录 PNG，同名自动编号，一步撤销重做，图库搜索后换图并保存', await run(async () => {
    const { get, click, tick, change, folder } = window.meter
    await click('.asset-import summary')
    const count = () => get('.asset-import summary').innerText
    const before = count()
    const upload = async (path, names) => {
      await change('.asset-import [aria-label=素材子目录]', path, 'input')
      const transfer = new DataTransfer()
      const data = Uint8Array.from(atob(folder.images['art-1'].split(',')[1]), c => c.charCodeAt(0))
      for (const name of names) transfer.items.add(new File([data], name, { type: 'image/png' }))
      const input = get('.asset-import input[type=file]')
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await tick()
      for (let i = 0; i < 100 && get('.layout-editor .body').inert; ++i) await tick()
    }
    await upload('../bad', ['needle.png'])
    if (count() !== before || !get('.layout-editor footer').innerText.includes('路径无效')) throw Error('接受了不安全的目录')
    await upload('knob', ['Needle.png', 'needle.png', '刻度.png'])
    const after = count()
    if (after === before) throw Error(get('.layout-editor footer').innerText)
    await click('.layout-editor .undo')
    if (count() !== before) throw Error('未整组撤销')
    await click('.layout-editor .redo')
    if (count() !== after) throw Error('未整组恢复')
    await change('select.add', 'image')
    await click('.inspect > .picture .toggle-gallery')
    await change('.inspect > .picture [aria-label=搜索已有素材]', 'knob/', 'input')
    if (document.querySelectorAll('.inspect > .picture .gallery button').length !== 3) throw Error('目录筛选失败')
    await click('.inspect > .picture [title="assets/knob/needle-2.png"]')
    await tick()
    if (!get('.inspect > .picture .hint').innerText.includes('assets/knob/needle-2.png')) throw Error('选图失败')
    let saved
    window.hostApi.saveSkinLayoutWithImages = async (name, create, previous, text, edits) => {
      saved = JSON.parse(edits)
      for (const [i, edit] of saved.entries()) folder.assets[edit.Key] = 'skin://images/' + String(i + 1).repeat(64)
      return window.hostApi.saveSkinLayout(name, create, previous, text)
    }
    await click('.save-layout')
    return saved?.length === 3 && saved.every(p => p.Key.startsWith('assets/knob/') && p.Original === '') &&
      folder.ini.includes('assets/knob/needle-2.png') && !document.querySelector('.layout-editor')
  }))
}
