import { readFileSync } from 'node:fs'

// 在 Vite 页面使用真实组件与样式引擎，仅模拟宿主扫描结果。
export async function checkSkinCss(page, check) {
  const sample = readFileSync(new URL('../../examples/skins/潮汐/skin.css', import.meta.url), 'utf8')
  const result = await page.evaluate(`(async () => {
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const { useSettingsStore } = await import('/src/stores/settings.ts')
    const { hostBridge } = await import('/src/bridge/host.ts')
    const catalog = useSkinCatalog(), settings = useSettingsStore()
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const folder = { name: 'demo', assets: {}, ini: '[Window]\\nWidth=360\\nHeight=100\\n[Play]\\n[Shape.light]\\nX=90\\nRotation=20\\nSpinRPM=5',
      css: '@keyframes glow { to { opacity: .4 } } [data-part="shape.light"] { animation: glow 4s infinite; rotate: 33deg; background-image:url(https://invalid.invalid/x) } body { opacity:0 }' }
    window.hostApi = {
      listSkins: async () => JSON.stringify({ folders: [folder], warnings: [] }), setSkinPreview: async () => true,
      recordPlaybackLog: async () => {}, getDataDirectory: async () => '{}', getSettings: async () => '',
    }
    hostBridge.ready = true
    await catalog.scan()
    settings.selectSkin('external:demo')
    await tick()
    const root = document.querySelector('.queue-dock [data-mp-css]')
    const piece = root.querySelector('[data-part="shape.light"]')
    const visual = piece.querySelector('.visual')
    const style = getComputedStyle(visual)
    const first = [style.animationName, style.rotate, style.backgroundImage, getComputedStyle(piece).animationName, piece.style.transform, getComputedStyle(document.body).opacity, catalog.messages.slice()]
    await catalog.togglePreview()
    folder.css = '[data-state="paused"] [data-part="shape.light"] {opacity:.32; scale:calc(1 + var(--mp-progress));}'
    window.dispatchEvent(new Event('skins-changed'))
    await new Promise(resolve => setTimeout(resolve, 650))
    const updated = [style.opacity, style.scale, style.animationName, root.dataset.state]
    settings.toggleSkinCss()
    await tick()
    const disabled = !root.hasAttribute('data-mp-css') && style.opacity === '1'
    settings.toggleSkinCss()
    folder.ini = ''
    folder.css = '[data-part="play"] {rotate:21deg}'
    await catalog.scan()
    await tick()
    const template = getComputedStyle(document.querySelector('.queue-dock [data-part="play"]')).rotate
    await catalog.togglePreview()
    folder.css = ${JSON.stringify(sample)}
    await catalog.scan()
    await tick()
    const cover = document.querySelector('.queue-dock [data-part="cover"]')
    const skin = cover.closest('[data-mp-css]')
    // 选中时队列可能为空，不悬停、不播放也应能看出已换肤。
    const play = skin.querySelector('[data-part="play"]')
    const appearance = () => [getComputedStyle(skin).backgroundImage, getComputedStyle(play).backgroundColor]
    const paused = appearance()
    settings.toggleSkinCss()
    await tick()
    const base = appearance()
    settings.toggleSkinCss()
    await tick()
    const visible = skin.dataset.state === 'paused' && paused.every((value, i) =>
      value !== base[i] && value === appearance()[i])
    // 通过真实的按钮和滑杆验证状态传递，不替皮肤写入 data-muted。
    const mute = skin.querySelector('.mp-volume button')
    const slider = skin.querySelector('.mp-volume-range')
    const volume = slider.value
    const changeVolume = async value => {
      slider.value = value
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      await tick()
    }
    const muteState = () => [skin.dataset.muted, getComputedStyle(cover).filter, mute.title]
    await changeVolume(0)
    const zero = muteState()
    await changeVolume(volume)
    mute.click()
    await tick()
    const muted = muteState()
    mute.click()
    await tick()
    const restored = muteState()
    // 模拟播放状态和进度，检查真实 CSS 在关键帧中间位置的计算结果。
    skin.dataset.state = 'playing'
    const effect = cover.getAnimations().find(a => a.animationName?.endsWith('-tide'))
    effect.pause()
    effect.currentTime = effect.effect.getTiming().duration / 2
    skin.style.setProperty('--mp-progress', '0')
    const start = getComputedStyle(cover).boxShadow
    skin.style.setProperty('--mp-progress', '1')
    const end = getComputedStyle(cover).boxShadow
    return {first, updated, disabled, template, visible, paused, base, start, end, muted, zero, restored, issues: catalog.messages.slice()}
  })()`)
  check('潮汐在暂停时也有独立背景和播放键配色，关闭并重开 CSS 可还原', result.visible, result)
  check('潮汐示例响应播放和进度', !result.issues.length && result.start !== result.end, result)
  check('静音按钮和零音量使用相同的灰度效果，取消后恢复', [result.muted, result.zero].every(
    ([state, filter, title]) => state === 'true' && filter.includes('grayscale(1)') && title === '取消静音'
  ) && result.restored.join() === 'false,none,静音', [result.muted, result.zero, result.restored])
  const {first, updated, disabled, template} = result
  check('CSS 关键帧与 INI 旋转独立', /^mpCss\d+-glow$/.test(first[0]) && first[1] === '33deg' && first[3] === 'mp-spin' && first[4] === 'rotate(20deg)', result)
  check('拒绝外部图片和全局选择器', first[2] === 'none' && first[5] === '1' && first[6].length > 0, result)
  check('制作模式替换效果并绑定状态与进度', updated.join() === '0.32,1,none,paused', result)
  check('关闭还原，重新开启支持纯 CSS 模板', disabled && template === '21deg', result)

  const editor = await page.evaluate(`(async () => {
    const { useSettingsStore } = await import('/src/stores/settings.ts')
    const settings = useSettingsStore()
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folder = { name: 'layout', ini: '[Skin]\\nId=demo\\n[Window]\\nWidth=360\\nHeight=100\\n[Play]\\n[Shape.light]\\nX=90\\nRotation=20', assets: {},
      css: '/* keep me */ [data-part="shape.light"] { rotate: 7deg; }' }
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const find = selector => document.querySelector(selector)
    const click = async selector => { find(selector).click(); await tick() }
    let written, copied
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { copied = text } } })
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    window.hostApi.saveSkinCss = async (name, base, original, css) => {
      written = [name, base, original]
      folder.css = css
      return ''
    }
    await useSkinCatalog().scan()
    settings.open = true
    await tick()
    await click('.edit-css')
    const stage = find('.css-editor .stage')
    const shadow = stage.querySelector('[data-part="shape.light"] .visual')
    const real = find('.queue-dock [data-part="shape.light"] .visual')
    const draft = find('.css-editor textarea')
    const original = draft.value
    await click('.stage [data-part="shape.light"] .visual')
    draft.focus()
    draft.setSelectionRange(3, 7)
    await click('.css-editor .open-reference')
    const search = async value => {
      const input = find('.skin-reference input')
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await tick()
    }
    await search('进度')
    const sheet = find('.skin-reference')
    const found = sheet.open && sheet.textContent.includes('var(--mp-progress)') && sheet.textContent.includes('shape.light')
    await search('--MP-PROGRESS')
    const exports = []
    window.hostApi.exportSkinReference = async (text, format) => {
      exports.push({ text, format })
      return JSON.stringify({ ok: true, canceled: true, path: '', error: '' })
    }
    await click('.skin-reference .save-reference')
    const cancelExport = sheet.open && find('.skin-reference .status').textContent.includes('已取消') &&
      exports[0].format === 'md' && exports[0].text.includes('## 组件 · skin.ini') &&
      exports[0].text.includes('[data-part="shape.light"]') && exports[0].text.includes('## CSS 属性 · skin.css') &&
      find('.skin-reference input').value === '--MP-PROGRESS' && draft.value === original
    await click('.skin-reference .entry button')
    const copiedVar = copied === 'var(--mp-progress)'
    await click('.skin-reference .insert')
    const inserted = !sheet.open && draft.value === original.slice(0, 3) + copied + original.slice(7)
    document.execCommand('undo')
    await tick()
    const reference = found && copiedVar && inserted && draft.value === original
    await click('.copy-selector')
    await click('.presets button')
    const isolated = getComputedStyle(shadow).animationName.endsWith('-pulse0') && getComputedStyle(real).animationName === 'none'
    await click('.presets button:nth-child(5)')
    await click('.presets button:nth-child(6)')
    await new Promise(resolve => setTimeout(resolve, 150))
    const previewStyle = getComputedStyle(shadow)
    const simulated = parseFloat(previewStyle.scale) > 1 && parseFloat(previewStyle.getPropertyValue('--mp-beat')) > 0 &&
      !getComputedStyle(real).getPropertyValue('--mp-bass') && find('.preview-head').textContent.includes('模拟节拍')
    await click('.css-editor .modes button:nth-child(2)')
    const paused = previewStyle.animationName === 'none' && previewStyle.getPropertyValue('--mp-beat') === '0'
    const progress = find('.levels input')
    progress.value = '90'
    progress.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    const preview = stage.querySelector('[data-mp-css]')
    const halfway = preview.style.getPropertyValue('--mp-progress') === '0.5'
    await click('.css-editor .modes button:nth-child(3)')
    const loading = preview.dataset.state === 'loading'
    await click('.css-editor .modes button:nth-child(4)')
    const failed = preview.dataset.state === 'error'
    await click('.preview-head label:first-of-type input')
    const desktop = preview.dataset.desktop === 'true' && !find('.queue-dock.desktop')
    await click('.css-editor .modes button:nth-child(2)')
    await click('.css-editor .mute')
    const silent = stage.querySelector('[data-muted=true]') && !find('.queue-dock [data-muted=true]')
    await click('.preview-css')
    const toggle = getComputedStyle(shadow).rotate === 'none' && getComputedStyle(real).rotate === '7deg'
    await click('.preview-css')
    draft.value += '\\n[data-part="shape.light"] { rotate: 15deg }'
    draft.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    const live = getComputedStyle(shadow).rotate === '15deg' && getComputedStyle(real).rotate === '7deg'
    await click('.css-editor .back')
    const guarded = !!find('.discard')
    await click('.css-editor footer button:first-of-type')
    await click('.save-css')
    const stored = !find('.css-editor') && folder.css.startsWith(original) && folder.css.includes('@keyframes') &&
      written?.[0] === folder.name && written[1] === '' && written[2] === original
    const initialIni = folder.ini
    const savedCss = folder.css
    let iniWrite
    window.hostApi.saveSkinLayout = async (name, create, before, ini) => {
      iniWrite = [name, create, before]
      folder.ini = ini
      return ''
    }
    await click('.edit-layout')
    const change = async (selector, value) => {
      const input = find('.layout-editor ' + selector)
      input.value = value
      input.dispatchEvent(new Event('change', {bubbles:true}))
      await tick()
    }
    await change('.add', 'label')
    await click('.layout-editor .open-reference')
    await search('label.1')
    const addedPart = find('.skin-reference').textContent.includes('[data-part="label.1"]')
    await change('.skin-reference select', 'txt')
    window.hostApi.exportSkinReference = async (text, format) => {
      exports.push({ text, format })
      return JSON.stringify({ ok: false, canceled: false, error: '写入失败' })
    }
    await click('.skin-reference .save-reference')
    const exportError = find('.skin-reference .status').textContent.includes('写入失败')
    window.hostApi.exportSkinReference = async () => JSON.stringify({ ok: true, canceled: false, path: '皮肤速查表.txt' })
    await click('.skin-reference .save-reference')
    const savedReference = exportError && exports[1].format === 'txt' && exports[1].text.includes('【组件】 skin.ini') &&
      exports[1].text.includes('[data-part="label.1"]') && exports[1].text.includes('var(--mp-progress)') &&
      find('.skin-reference .status').textContent.includes('已保存到 皮肤速查表.txt')
    find('.skin-reference input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await tick()
    const escaped = !find('.skin-reference').open && !find('.layout-editor .discard')
    await change('.inspect input[name=text]', '布局测试')
    await change('input[name=x]', 33)
    await change('input[name=y]', 42)
    await change('input[name=zindex]', 4)
    await change('input[name=x]', 360)
    const validated = find('.inspect input[name=x]').value === '33' &&
      find('.layout-editor footer').textContent.includes('超出画布') &&
      !find('.queue-dock [data-part="label.1"]')
    await click('.inspect .hide')
    // TransitionGroup 在退场结束后才移除图层。
    for (let i = 0; find('.design [data-part="label.1"]') && i < 30; i++) await tick()
    const removed = !find('.design [data-part="label.1"]')
    await click('.layout-editor .open-reference')
    await search('label.1')
    const updatedParts = addedPart && escaped && !find('.skin-reference').textContent.includes('[data-part="label.1"]')
    await click('.skin-reference .top button')
    await change('.add', 'label.1')
    const restored = find('.design [data-part="label.1"]').textContent.includes('布局测试')
    await click('.layout-editor .back')
    const protectedLayout = !!find('.layout-editor .discard')
    await click('.layout-editor footer button:first-of-type')
    await click('.save-layout')
    const applied = !find('.layout-editor') && iniWrite?.[0] === folder.name && !iniWrite[1] && iniWrite[2] === initialIni &&
      folder.css === savedCss && folder.ini.startsWith(initialIni) && folder.ini.includes('布局测试') &&
      find('.queue-dock [data-part="label.1"]').style.zIndex === '4'
    settings.hide()
    return { cancelExport, savedReference, reference, copied, isolated, simulated, paused, silent, toggle, guarded, stored, halfway, loading, failed, desktop, live,
      updatedParts, validated, removed, restored, protectedLayout, applied }
  })()`)
  check('CSS 速查搜索后导出完整 Markdown，取消保留查询与草稿', editor.cancelExport, editor)
  check('布局速查另存 TXT 带草稿图层，失败可重试', editor.savedReference, editor)
  check('CSS 速查按中文和变量名搜索，复制与插入保留选区并可撤销', editor.reference, editor)
  check('选取自由布局图层并复制公开选择器', editor.copied === '[data-part="shape.light"]', editor)
  check('低音律动与节拍光圈只在编辑器内模拟，暂停后归零', editor.simulated && editor.paused, editor)
  check('预设、暂停、静音和 CSS 开关仅影响编辑器预览', editor.isolated && editor.paused && editor.silent && editor.toggle, editor)
  check('实时输入与模拟进度、加载、错误、桌面状态独立生效', editor.live && editor.halfway && editor.loading && editor.failed && editor.desktop, editor)
  check('保护未保存草稿，按实际目录保存并保留原始注释', editor.guarded && editor.stored, editor)
  check('布局速查跟随草稿新增与隐藏图层，Esc 只关速查表', editor.updatedParts, editor)
  check('布局添加文本、编辑层级、拒绝越界并隐藏恢复图层', editor.validated && editor.removed && editor.restored, editor)
  check('布局草稿独立，保存时只写原文件夹的 INI', editor.protectedLayout && editor.applied, editor)

  await checkSkinControls(page, check)
}

async function checkSkinControls(page, check) {
  const run = code => page.evaluate(`(async () => {
    const { useSettingsStore } = await import('/src/stores/settings.ts')
    const settings = useSettingsStore()
    const find = selector => document.querySelector(selector)
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    ${code}
  })()`)
  const ini = '[Window]\nWidth=360\nHeight=100\n[Play]\n[Mute]\nX=100\nY=40\nWidth=16\nHeight=16\n[Settings]\nX=124\nY=40\nWidth=16\nHeight=16'
  await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const { parseSkinFolders } = await import('/src/skins/external.ts')
    const folder = { name: 'targets', ini: ${JSON.stringify(ini + '\n[Toggle.extra]\nX=220\nWidth=24\nHeight=48\nSource=art-1\nClosedSource=art-2')}, assets: {} }
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    window.hostApi.saveSkinLayout = async (_name, _create, _before, text) => { folder.ini = text; return '' }
    const { definitions } = parseSkinFolders({ folders: [folder], warnings: [] })
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    canvas.getContext('2d').fillRect(0, 0, 16, 16)
    definitions[0].assets.volume = canvas.toDataURL()
    definitions[0].assets['art-1'] = canvas.toDataURL()
    definitions[0].assets.settings = definitions[0].assets['settings-hover'] =
      definitions[0].assets['settings-pressed'] = canvas.toDataURL()
    canvas.getContext('2d').clearRect(0, 0, 8, 8)
    definitions[0].assets['art-2'] = canvas.toDataURL()
    await useSkinCatalog().refresh(async () => definitions)
    settings.selectSkin(definitions[0].id)
    await tick()
    await tick()
  `)
  async function checkSwitchArt(label, selector, scale) {
    const sizes = await run(`
      settings.setSkinScale(${scale})
      await tick()
      const button = find('${selector}')
      // 改变倍率也会触发收起位置的 translate 过渡，等拨片停稳再测量和点击。
      await Promise.all(button.closest('.piece').getAnimations().filter(a => a.transitionProperty === 'translate')
        .map(a => a.finished))
      const img = button.querySelector('img')
      if (!img) return null
      await img.decode()
      return [button, img].map(el => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height]
      })
    `)
    check(label, sizes && sizes[0][2] > 0 && sizes[0].every((v, i) => Math.abs(v - sizes[1][i]) < .1), sizes)
  }
  await checkSwitchArt('普通分组开关图片按控件尺寸显示', '.queue-dock [data-part="toggle.extra"] button', 100)
  check('常显开关按目标组切换收起图和展开图', await run(`
    const button = find('.queue-dock [data-part="toggle.extra"] button')
    const matches = key => button.querySelector('img')?.src === settings.activeSkin.assets[key]
    const closed = matches('art-2')
    button.click()
    await tick()
    const open = matches('art-1')
    button.click()
    await tick()
    return closed && open && matches('art-2')
  `))
  const mute = '.queue-dock [data-part="mute"] button'
  const { cx, cy } = await page.box(mute)
  const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const filter = () => run(`return getComputedStyle(find('${mute} img')).filter`)
  await mouse('mouseMoved', cx, cy)
  const hover = await filter()
  await mouse('mousePressed', cx, cy)
  const pressed = await filter()
  await mouse('mouseReleased', cx, cy)
  check('普通图自动补悬停与按下效果', hover.includes('brightness(1.16)') && pressed.includes('brightness(0.82)'), { hover, pressed })
  const custom = () => run(`
    const img = [...find('.queue-dock [data-part="settings"]').querySelectorAll('img')].find(el => el.offsetWidth)
    return [img.className, getComputedStyle(img).filter].join()
  `)
  await mouse('mouseMoved', cx + 24, cy)
  const customHover = await custom()
  await mouse('mousePressed', cx + 24, cy)
  const customPressed = await custom()
  await mouse('mouseMoved', cx + 60, cy)
  await mouse('mouseReleased', cx + 60, cy)
  check('作者的状态图优先，不附加滤镜', customHover === 'mp-art-hover,none' && customPressed === 'mp-art-pressed,none',
    { customHover, customPressed })
  await page.clickAt(cx - 14, cy)
  const hits = await run(`
    const button = find('${mute}')
    const hit = dx => document.elementFromPoint(${cx} + dx, ${cy})?.closest('button')
    return [button.title, hit(11) === button, hit(13) === find('.queue-dock [data-part="settings"] button')]
  `)
  check('点击小按钮外缘生效，间隙按中线分给相邻按钮', hits.join() === '静音,true,true', hits)
  const rect = await run(`
    settings.open = true
    await tick()
    find('.edit-layout').click()
    await tick()
    await tick()
    const select = find('[aria-label="框选透明热区"]')
    select.value = 'mute'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    const { left, top, width } = find('.design').getBoundingClientRect()
    const quality = find('.quality')
    const normal = quality.textContent
    quality.querySelector('input').click()
    await tick()
    return { left, top, scale: width/360, normal, high: quality.textContent }
  `)
  check('高清检查可切换模拟双倍屏', rect.normal.includes('足够') && rect.high.includes('偏小') && rect.high.includes('32 × 32'), rect)
  const draw = (type, x, y) => mouse(type, rect.left + x * rect.scale, rect.top + y * rect.scale)
  await draw('mousePressed', 240, 70)
  await draw('mouseMoved', 200, 30)
  await draw('mouseReleased', 200, 30)
  const history = await run(`
    const hotspot = '.design .hotspot[data-part="mute"]'
    const drawn = !!find(hotspot) && !find('.quality').textContent.includes('volume.png')
    find('.layout-editor .undo').click()
    await tick()
    const restored = !find(hotspot) && find('.quality').textContent.includes('volume.png')
    find('.layout-editor .redo').click()
    await tick()
    const select = find('[aria-label="框选透明热区"]')
    select.value = 'volume'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    return drawn && restored && !!find(hotspot)
  `)
  await draw('mousePressed', 60, 68)
  await draw('mouseMoved', 180, 96)
  await draw('mouseReleased', 180, 96)
  const saved = await run(`
    const hotspot = '.design .hotspot[data-part="mute"]'
    find('.save-layout').click()
    await tick()
    find('.edit-layout').click()
    await tick()
    find('[data-layer="mute"]').click()
    await tick()
    const reopened = !!find(hotspot) && find('.hot-toggle input').checked
    find('.layout-editor .back').click()
    settings.hide()
    await tick()
    const btn = find('${mute}')
    btn.focus()
    return [reopened, getComputedStyle(btn.closest('.visual')).opacity, document.activeElement === btn]
  `)
  check('反向框选热区，撤销重做、保存重开后仍透明且能聚焦', history && saved.join() === 'true,0,true', saved)
  const target = await page.box(mute)
  // 40 × 40 的热区，从每个角向内 3 px，逐次检查静音状态是否翻转。
  const corners = []
  for (const [dx, dy] of [[-17, -17], [17, -17], [17, 17], [-17, 17]]) {
    await page.clickAt(target.cx + dx, target.cy + dy)
    corners.push(await run(`return find('${mute}').title`))
  }
  check('透明矩形四角均可操作原静音按钮', corners.join() === '取消静音,静音,取消静音,静音', corners)
  const slider = '.queue-dock .hotspot .mp-volume-range'
  const range = await page.box(slider)
  await page.clickAt(range.cx - 30, range.cy - 9)
  const volume = await run(`return find('${slider}').valueAsNumber`)
  check('音量热区整块支持水平调节', volume > .15 && volume < .35, volume)

  const states = await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folder = { name: 'switches', ini: '[Window]\\nWidth=360\\nHeight=100\\n[Play]\\n[Toggle.test]\\nX=120\\nSource=art-1.png\\n; keep',
      assets: { 'art-1': 'skin://images/' + 'a'.repeat(64), 'art-2': 'skin://images/' + 'b'.repeat(64) } }
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    window.hostApi.saveSkinLayout = async (_, __, ___, ini) => { folder.ini = ini; return '' }
    await useSkinCatalog().scan()
    settings.selectSkin('external:switches')
    settings.open = true
    await tick()
    const click = async selector => { find(selector).click(); await tick() }
    const name = () => find('.picture .hint span').textContent
    for (const add of [true, false]) {
      await click('.edit-layout')
      await click('[data-layer="toggle.test"]')
      if (name() !== 'art-1.png') return '展开图被修改'
      await click('.switch-images button:last-child')
      if (add) {
        await click('.picture .toggle-gallery')
        await click('.picture .gallery [title="art-2.png"]')
        await click('.layout-editor .undo')
        if (find('.picture .restore') || !name().includes('沿用展开图 · art-1.png')) return '撤销失败'
        await click('.layout-editor .redo')
        if (name() !== 'art-2.png') return '重做失败'
      } else {
        if (name() !== 'art-2.png') return '重开收起图丢失'
        await click('.picture .restore')
      }
      await click('.save-layout')
      const toggle = settings.activeSkin.layout.items.find(p => p.target)
      if (toggle.source !== 'art-1' || toggle.closedSource !== (add ? 'art-2' : undefined) ||
          !folder.ini.includes('; keep') || useSkinCatalog().messages.length) return folder.ini
    }
    settings.hide()
    await tick()
    return true
  `)
  check('分组开关单独设置收起图，撤销重做、保存重开和还原不影响展开图', states === true, states)

  if (process.env.WMP_SKINS) {
    const headspace = readFileSync(process.env.WMP_SKINS + '/WMP Headspace/skin.ini', 'utf8')
    const switches = Object.fromEntries([4, 5, 6, 7].map(n => [
      'art-' + n, 'data:image/png;base64,' + readFileSync(process.env.WMP_SKINS + '/WMP Headspace/art-' + n + '.png', 'base64'),
    ]))
    await run(`
      const { useSkinCatalog } = await import('/src/skins/catalog.ts')
      const folder = { name: 'headspace', assets: {}, ini: ${JSON.stringify(headspace)} }
      window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
      const { parseSkinFolders } = await import('/src/skins/external.ts')
      const { definitions } = parseSkinFolders({ folders: [folder], warnings: [] })
      Object.assign(definitions[0].assets, ${JSON.stringify(switches)})
      await useSkinCatalog().refresh(async () => definitions)
      settings.selectSkin(definitions[0].id)
      await tick()
    `)
    const ear = '.queue-dock [data-part="toggle.handletrack"] button'
    await checkSwitchArt('Headspace 缩小后右耳收起图贴合拨片', ear, 60)
    const closed = await page.box(ear)
    await page.clickAt(closed.cx, closed.cy)
    const queueState = (delay = 0) => run(`
      await new Promise(resolve => setTimeout(resolve, ${delay}))
      await tick()
      return ['.embedded-queue', '.embedded-queue select', '[data-part="toggle.closetrack"] button']
        .map(selector => find('.queue-dock ' + selector)?.checkVisibility({ visibilityProperty: true }) ?? null)
    `)
    const shown = await queueState(300)
    check('Headspace 展开右耳显示列表和关闭键', shown.every(Boolean), shown)
    await checkSwitchArt('Headspace 右耳展开图贴合拨片', ear, 60)
    const open = await page.box(ear)
    const x = closed.cx + (open.cx - closed.cx) * .35
    await mouse('mousePressed', open.cx, open.cy)
    await mouse('mouseMoved', x, open.cy)
    const hidden = await queueState()
    check('Headspace 回拉右耳时固定控件全部隐藏', hidden.every(v => v === false), hidden)
    await mouse('mouseReleased', x, open.cy)
    check('Headspace 收起后移除列表和关闭键', (await queueState(300)).every(v => v === null))
    await checkSwitchArt('Headspace 放大后左耳收起图贴合拨片', '.queue-dock [data-part="toggle.handleaudio"] button', 150)
  }

  const vernier = new URL('../../examples/skins/游标/', import.meta.url)
  const drawer = { name: '游标', assets: {}, ini: readFileSync(new URL('skin.ini', vernier), 'utf8'),
    css: readFileSync(new URL('skin.css', vernier), 'utf8') }
  const track = await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folder = ${JSON.stringify(drawer)}
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    window.hostApi.saveSkinLayout = async (_name, _create, _before, text) => { folder.ini = text; return '' }
    await useSkinCatalog().scan()
    settings.selectSkin('external:vernier')
    settings.setSkinScale(80)
    await tick()
    const canvas = find('.queue-dock .layout-canvas')
    const box = canvas.getBoundingClientRect()
    const scale = canvas.parentElement.getBoundingClientRect().width / 700
    return { scale, width: box.width, distance: scale * (578 - 392 - (700 - 514) / 2), messages: useSkinCatalog().messages }
  `)
  check('游标示例配置和 CSS 无诊断', !track.messages.length, track)
  async function captureVernier(name) {
    if (!process.argv.includes('--screenshots')) return
    const { mkdir, writeFile } = await import('node:fs/promises')
    const clip = await run(`find('[data-ui-trace]')?.setAttribute('hidden', '')
      const {x,y,width,height} = find('.queue-dock .layout-canvas').getBoundingClientRect()
      return {x, y, width, height, scale: 1.5}`)
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    await run(`find('[data-ui-trace]')?.removeAttribute('hidden')`)
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/' + name + '.png', Buffer.from(data, 'base64'))
  }
  await captureVernier('vernier-closed')
  const handle = '.queue-dock [data-part="toggle.mix"] button'
  const grip = await page.box(handle)
  const pull = (type, amount) => mouse(type, grip.cx + amount * track.distance, grip.cy)
  const snap = () => run(`await new Promise(resolve => setTimeout(resolve, 260))
    return find('${handle}').getAttribute('aria-expanded') === 'true' && !!find('.queue-dock .mp-volume-range')`)
  await pull('mousePressed', 0)
  await pull('mouseMoved', .65)
  const middle = await run(`
    await tick()
    const grip = find('${handle}').getBoundingClientRect()
    const light = find('.queue-dock [data-part="shape.light"] .visual')
    return { x: grip.left + grip.width / 2, progress: +getComputedStyle(light).getPropertyValue('--mp-drawer'),
      width: find('.queue-dock .layout-canvas').getBoundingClientRect().width, button: grip.width,
      scale: parseFloat(getComputedStyle(light).scale), hidden: !find('.queue-dock .mp-volume-range') }
  `)
  check('缩放后拨片跟手，同组刻度随行程变化，松手前不展开音量', middle.hidden &&
    Math.abs(middle.x - grip.cx - track.distance * .65) < 2 && Math.abs(middle.progress - .65) < .02 &&
    Math.abs(middle.scale - .65) < .02, middle)
  check('居中画布从收起宽度连续展开，拨片本身不缩放', Math.abs(track.width - 514 * track.scale) < 1 &&
    Math.abs(middle.width - (514 + 186 * .65) * track.scale) < 2 && Math.abs(middle.button - 44 * track.scale) < 1, middle)
  await captureVernier('vernier-middle')
  await pull('mouseMoved', .2)
  await pull('mouseReleased', .2)
  check('过半后折返不会触发额外点击', !await snap() && Math.abs((await page.box(handle)).cx - grip.cx) < 1)
  await pull('mousePressed', 0)
  await pull('mouseMoved', .8)
  await run(`window.dispatchEvent(new Event('blur'))`)
  await pull('mouseReleased', .8)
  check('失焦取消拖动并恢复收起位置', !await snap() && Math.abs((await page.box(handle)).cx - grip.cx) < 1)
  await pull('mousePressed', 0)
  await pull('mouseMoved', .76)
  await pull('mouseReleased', .76)
  check('拨片松手过半吸附展开', await snap())
  const dial = await page.box('.queue-dock .mp-volume-range')
  await page.clickAt(dial.cx, dial.cy)
  const level = await run(`return find('.queue-dock .mp-volume-range').valueAsNumber`)
  check('展开后可以操作音量条', Math.abs(level - .5) < .02, level)
  await pull('mousePressed', 1)
  await pull('mouseMoved', .35)
  const fixedVisible = () => run(`await tick()
    return find('.queue-dock .mp-volume-range')?.checkVisibility({ visibilityProperty: true })`)
  check('回拉时无收起坐标的控件不悬在原位', await fixedVisible() === false)
  await pull('mouseMoved', .8)
  await pull('mouseReleased', .8)
  check('回拉后折返展开恢复控件', await snap() && await fixedVisible())
  await captureVernier('vernier')
  await page.clickAt(grip.cx + track.distance, grip.cy)
  check('轻点拨片收起', !await snap())
  await run(`find('${handle}').focus()`)
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', {
    type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : '',
  })
  check('键盘仍能展开拨片', await snap())
  const coordinates = await run(`
    settings.open = true
    await tick()
    find('.edit-layout').click()
    await tick()
    find('[data-layer="toggle.mix"]').click()
    await tick()
    const x = find('[name="ClosedX"]')
    const initial = x.value === '392' && find('[name="ClosedY"]').value === ''
    x.value = '420'
    x.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    const changed = x.value === '420' && !find('.save-layout').disabled
    find('.layout-editor .undo').click()
    await tick()
    const restored = find('[name="ClosedX"]').value === '392'
    find('[data-layer="window"]').click()
    await tick()
    const width = find('[name="ClosedWidth"]')
    const fold = width.value === '514' && find('[name="canvasGroup"]').value === 'mix'
    width.value = '540'
    width.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    const updated = width.value === '540' && !find('.save-layout').disabled
    find('.layout-editor .undo').click()
    await tick()
    const resized = fold && updated && find('[name="ClosedWidth"]').value === '514'
    find('.layout-editor .redo').click()
    await tick()
    find('.save-layout').click()
    await tick()
    find('.edit-layout').click()
    await tick()
    find('[data-layer="window"]').click()
    await tick()
    const saved = find('[name="ClosedWidth"]').value === '540' &&
      settings.activeSkin.source.ini === ${JSON.stringify(drawer.ini.replace('ClosedWidth=514', 'ClosedWidth=540'))}
    find('.layout-editor .back').click()
    settings.hide()
    await tick()
    return initial && changed && restored && resized && saved
  `)
  check('布局编辑器可撤销拨片位置，修改收起宽度后保存重开保留无关区块', coordinates)

  const lift = '[Window]\nWidth=300\nHeight=200\nGroup=lift\nClosedHeight=100\n[Play]\nY=20\n[Toggle.lift]\nX=155\nY=10\nClosedY=50'
  await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folder = { name: 'lift', ini: ${JSON.stringify(lift)}, assets: {} }
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    await useSkinCatalog().scan()
    settings.selectSkin('external:lift')
    await tick()
  `)
  const latch = '.queue-dock [data-part="toggle.lift"] button'
  for (const compact of [false, true]) {
    await run(`settings.compact = ${compact}; await tick()`)
    const start = await page.box(latch)
    const y = start.cy - (compact ? 90 : 140) * .4
    await mouse('mousePressed', start.cx, start.cy)
    await mouse('mouseMoved', start.cx, y)
    const height = await run(`await tick(); return find('.queue-dock .layout-canvas').getBoundingClientRect().height`)
    const mid = await page.box(latch)
    await mouse('mouseReleased', start.cx, y)
    await run(`await new Promise(resolve => setTimeout(resolve, 220))`)
    check((compact ? '紧凑模式' : '底部播放条') + '竖向伸缩时跟手并吸附收起',
      Math.abs(height - 140) < 2 && Math.abs(mid.cy - y) < 2 && Math.abs((await page.box(latch)).cy - start.cy) < 1,
      { height, y, mid, start })
  }
  await run(`settings.compact = false; await tick()`)

  const sequence = `[Window]
Width=360
Height=100
[Play]
[Cover]
X=60
OnClick=OpenGroup:first,WaitDrawer,OpenGroup:second
OnClickWhen=NotPlaying
[Label.first]
Text=第一组
Group=first
X=110
Width=90
[Label.second]
Text=第二组
Group=second
X=210
Width=90
VisibleWhen=NotPlaying
[Toggle.first]
X=310`
  const ordered = await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folder = { name: 'sequence', ini: ${JSON.stringify(sequence)}, assets: {} }
    window.hostApi.listSkins = async () => JSON.stringify({ folders: [folder], warnings: [] })
    window.hostApi.saveSkinLayout = async (_name, _create, _before, text) => { folder.ini = text; return '' }
    await useSkinCatalog().scan()
    settings.selectSkin('external:sequence')
    await tick()
    const canvas = find('.queue-dock .layout-canvas')
    const second = () => canvas.querySelector('[data-group=second]')
    const click = () => canvas.querySelector('[data-part=cover]').click()
    const reverse = () => canvas.querySelector('[data-part="toggle.first"] button').click()
    click()
    await Promise.resolve()
    reverse()
    await new Promise(resolve => setTimeout(resolve, 300))
    if (second()) return '反向操作未取消'
    let firstTransition
    canvas.addEventListener('transitionrun', event => {
      if (event.target.dataset.group === 'first') firstTransition = event.target.getAnimations()[0]
    })
    click()
    for (let i = 0; !second() && i < 40; i++) await tick()
    return !!second() && (firstTransition?.playState === 'finished' || matchMedia('(prefers-reduced-motion: reduce)').matches)
  `)
  check('反向开合取消串联，正常展开时第二组等第一组动画结束', ordered === true, ordered)
  const edited = await run(`
    const click = async selector => { find(selector).click(); await tick() }
    const field = name => find('.interaction [name="' + name + '"]')
    const set = async (name, value) => {
      const el = field(name)
      el.value = value
      el.dispatchEvent(new Event('change', { bubbles: true }))
      await tick()
    }
    settings.open = true
    await tick()
    await click('.edit-layout')
    await click('[data-layer=play]')
    await click('.interaction summary')
    const protectedPlay = field('OnClick').disabled && !field('VisibleWhen')
    await click('[data-layer=cover]')
    await set('OnClick1', '')
    const protectedGroup = field('OnClick1')?.value === 'OpenGroup:second' && find('.save-layout').disabled
    await click('.interaction .step button')
    const moved = field('OnClick').value === 'OpenGroup:second' && !find('.wait input').checked
    await click('.layout-editor .undo')
    const undo = field('OnClick').value === 'OpenGroup:first' && find('.wait input').checked
    await click('.layout-editor .redo')
    const redo = field('OnClick').value === 'OpenGroup:second'
    await click('.layout-editor .undo')
    await click('.interaction .wait input')
    await click('.interaction .wait input')
    await set('OnClick2', 'ToggleMute')
    await set('OnClickWhen', 'Unmuted')
    await set('OnLongPress', 'Next')
    await set('OnLongPressWhen', 'Error')
    await set('OnLongPress', '')
    const cleared = !field('OnLongPressWhen') && !field('OnLongPress').value
    await click('[data-layer="label.second"]')
    await set('VisibleWhen', 'Muted')
    const editable = !!find('.design [data-group=second]') && !find('.design [data-interactive]')
    await click('.save-layout')
    await click('.edit-layout')
    await click('[data-layer="label.second"]')
    const visible = field('VisibleWhen').value === 'Muted'
    await click('[data-layer=cover]')
    const restored = field('OnClickWhen').value === 'Unmuted' && field('OnClick2').value === 'ToggleMute' &&
      find('.interaction .wait input').checked && !field('OnLongPressWhen')
    await click('.layout-editor .back')
    settings.hide()
    await tick()
    return { protectedPlay, protectedGroup, moved, undo, redo, cleared, editable, visible, restored }
  `)
  check('交互编辑保护播放键和唯一入口，重排、撤销、等待、清除条件与保存重开', Object.values(edited).every(Boolean), edited)
  const coverBox = await page.box('.queue-dock [data-part=cover]')
  await page.clickAt(coverBox.cx, coverBox.cy)
  const triggered = await run(`
    const canvas = find('.queue-dock .layout-canvas')
    return !!canvas.querySelector('[data-group=second]') && !!canvas.closest('[data-muted=true]') &&
      !canvas.querySelector('[data-part=cover]').hasAttribute('data-interactive')
  `)
  check('真实单击执行保存的组合动作，静音后显示提示并停用手势', triggered)
  const touch = readFileSync(new URL('../../examples/skins/轻触/skin.ini', import.meta.url), 'utf8')
  const tide = readFileSync(new URL('../../examples/skins/潮汐/skin.css', import.meta.url), 'utf8')
  const carousel = await run(`
    const { useSkinCatalog } = await import('/src/skins/catalog.ts')
    const folders = [
      { name: 'tide', ini: '[Skin]\\nName=潮汐', css: ${JSON.stringify(tide)} },
      { name: 'touch', ini: ${JSON.stringify(touch)} },
      { name: 'tall', ini: '[Skin]\\nName=Headphones · 竖向播放器\\n[Window]\\nWidth=160\\nHeight=390\\nBackground=#304C73\\n[Play]\\nX=56\\nY=171' },
      ...Array.from({ length: 7 }, (_, i) => ({ name: '外部皮肤 ' + i, ini: '[Skin]\\nBase=aqua' }))
    ].map(folder => ({ ...folder, assets: {} }))
    window.hostApi.listSkins = async () => JSON.stringify({ folders, warnings: [] })
    await useSkinCatalog().scan()
    settings.selectSkin('external:tide')
    settings.open = true
    await tick()
    await tick()
    const picker = find('.skin-carousel')
    const cards = [...picker.querySelectorAll('.skin-card')]
    const current = find('.choose[aria-pressed=true]')
    const card = current.getBoundingClientRect()
    const bounds = picker.getBoundingClientRect()
    return {
      count: picker.querySelector('select').options.length,
      centered: Math.abs(card.left + card.width / 2 - bounds.left - bounds.width / 2) < 1 && current.title === '潮汐',
      previews: cards.length === 5 && cards.every(el => {
        const box = el.getBoundingClientRect()
        const model = el.querySelector('[inert] .model').getBoundingClientRect()
        return model.width > 0 && model.height > 0 && model.width <= box.width && model.height <= box.height &&
          (el.contains(current) || box.width < card.width)
      }),
      safe: !picker.querySelector('.thumbnail [data-interactive]') && !picker.querySelector('.thumbnail [data-state=playing]'),
    }
  `)
  check('12 款皮肤只渲染五张独立缩略图，当前卡居中放大，横竖预览不溢出', carousel.count === 12 &&
    carousel.centered && carousel.previews && carousel.safe, carousel)
  if (process.argv.includes('--screenshots')) {
    const { mkdir, writeFile } = await import('node:fs/promises')
    const clip = await run(`
      const { x, y, width, height } = find('.skin-carousel').getBoundingClientRect()
      return { x: x - 14, y: y - 10, width: width + 28, height: height + 20, scale: 1 }
    `)
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/skin-carousel.png', Buffer.from(data, 'base64'))
  }
  const neighbor = await page.box('.skin-card[data-offset="1"] .choose')
  await page.clickAt(neighbor.cx, neighbor.cy)
  const selected = () => run(`return find('.skin-card .choose[aria-pressed=true]').title`)
  check('点相邻卡片立即应用，缩略图内按钮不截获点击', await selected() === '轻触' &&
    await run(`return !!find('.queue-dock .layout-player [data-part=cover]')`))
  const settled = () => run(`await new Promise(resolve => setTimeout(resolve, 360))`)
  await settled()
  const center = await page.box('.skin-card .choose[aria-pressed=true]')
  await mouse('mousePressed', center.cx, center.cy)
  await mouse('mouseMoved', center.cx - 45, center.cy)
  const partial = await page.box('.skin-card .choose[aria-pressed=true]')
  await mouse('mouseReleased', center.cx - 45, center.cy)
  await settled()
  const restored = await page.box('.skin-card .choose[aria-pressed=true]')
  check('短拖跟手，未到中点时回到原卡', partial.cx < center.cx - 30 &&
    Math.abs(restored.cx - center.cx) < 1 && await selected() === '轻触', { partial, restored })
  await mouse('mousePressed', center.cx, center.cy)
  await mouse('mouseMoved', center.cx - 86, center.cy)
  await mouse('mouseReleased', center.cx - 86, center.cy)
  check('横向拖动只选中下一张，长名称保持单行', await selected() === 'Headphones · 竖向播放器' &&
    await run(`return getComputedStyle(find('.choose[aria-pressed=true] span')).whiteSpace === 'nowrap'`))
  await settled()
  const stride = (await page.box('.skin-card[data-offset="1"] .choose')).cx - center.cx
  await mouse('mousePressed', center.cx, center.cy)
  for (const distance of [0.25, 1, 2, 3, 2, 1, -0.7]) {
    await mouse('mouseMoved', center.cx - distance * stride, center.cy)
  }
  const beforeRelease = await selected()
  await mouse('mouseReleased', center.cx + 0.7 * stride, center.cy)
  await settled()
  check('起始卡片移出后仍能反向拖动，松手才切换', beforeRelease === 'Headphones · 竖向播放器' && await selected() === '轻触')
  await run(`find('.skin-carousel .previous').focus()`)
  for (const key of ['Home', 'ArrowLeft']) {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key, code: key })
  }
  check('方向键可由第一款循环到最后一款', await selected() === '外部皮肤 6')
  await run(`
    const jump = find('.skin-carousel select')
    jump.selectedIndex = 3
    jump.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
  `)
  check('通过名称可直达当前窗口之外的皮肤', await selected() === '轻触')
  const wheel = await run(`
    const track = find('.skin-carousel .track')
    const send = (target, options) => target.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ...options,
    }))
    const initial = settings.activeSkin.id
    const free = send(track, { deltaY: 100, ctrlKey: true }) &&
      send(find('.skin-carousel .heading'), { deltaY: 100 }) && settings.activeSkin.id === initial
    const x = el => { const box = el.getBoundingClientRect(); return box.left + box.width / 2 }
    const card = find('.skin-card .choose[aria-pressed=true]')
    const start = x(card)
    const step = x(find('.skin-card[data-offset="1"] .choose')) - start
    const changes = []
    const stop = settings.$onAction(({ name, args }) => { if (name === 'selectSkin') changes.push(args[0]) })
    const settle = () => new Promise(resolve => setTimeout(resolve, 400))
    const small = !send(track, { deltaX: 12, deltaY: -1 })
    await tick()
    const moved = start - x(card)
    await settle()
    const returned = Math.abs(x(card) - start) < 1 && changes.length === 0
    for (let i = 0; i < 12; i++) send(track, { deltaX: step / 8, deltaY: -1 })
    send(track, { deltaX: -step / 2 })
    const pending = changes.length === 0
    await settle()
    const next = settings.activeSkin.label
    const centered = Math.abs(x(find('.skin-card .choose[aria-pressed=true]')) - start) < 1
    for (let i = 0; i < 3; i++) send(track, { deltaY: -100 })
    await settle()
    const back = settings.activeSkin.label
    send(track, { deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_LINE })
    await settle()
    stop()
    return { free, small, moved, returned, pending, centered, next, back, changes, line: settings.activeSkin.label }
  `)
  check('小幅横滑有中间帧，停下吸附回原卡', wheel.small && wheel.moved > 0 && wheel.moved < 18 && wheel.returned, wheel)
  check('连续滑动中途反向只应用落点，快速滚三格不丢输入', wheel.pending && wheel.centered &&
    wheel.next === 'Headphones · 竖向播放器' && wheel.back === '蓝色随身听' && wheel.line === '潮汐' && wheel.changes.length === 3, wheel)
  check('不拦截 Ctrl 滚轮和卡片区外的滚动', wheel.free, wheel)
  await page.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 600, deviceScaleFactor: 1, mobile: false })
  const fits = await run(`
    await tick()
    await new Promise(resolve => setTimeout(resolve, 300))
    const picker = find('.skin-carousel')
    const box = picker.getBoundingClientRect()
    const card = find('.skin-card .choose[aria-pressed=true]').getBoundingClientRect()
    return box.left >= 0 && box.right <= innerWidth && picker.scrollWidth <= picker.clientWidth &&
      card.left > find('.skin-carousel .previous').getBoundingClientRect().right &&
      card.right < find('.skin-carousel .next').getBoundingClientRect().left
  `)
  check('窄窗口卡片和翻页箭头不重叠，轮播没有横向溢出', fits)
  await run(`settings.hide()`)
}
