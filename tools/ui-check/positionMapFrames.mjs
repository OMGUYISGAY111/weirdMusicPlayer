// 合成不同宽度的帧图和位置图，测实际播放器上的选帧、键盘、穿透及换图回退。
export async function checkPositionMapFrames(page, check) {
  await page.evaluate('(' + mount.toString() + ')()')
  const read = kind => page.evaluate(`window.framesTest.read('${kind}')`)
  const box = kind => page.box(`.queue-dock [data-part="${kind}"] canvas.mapped`)
  const seek = await box('progress'), volume = await box('volume')
  const click = (b, ratio) => page.clickAt(b.left + 2 * (b.cx - b.left) * ratio, b.cy)
  await click(volume, .3)
  check('按灰度选取四分之一音量附近帧', (await read('volume'))[1] === 8)
  // 先点一次音量，让浏览器允许播放测试用的本地 WAV。
  await page.evaluate('window.framesTest.play()')
  await click(seek, .7)
  const middle = await read('progress')
  check('按灰度跳转到中点，33 帧进度图显示第 17 帧', middle[0] === 17 && middle[1] === 0, middle)
  for (const [type, ratio] of [['mousePressed', .3], ['mouseMoved', .9], ['mouseReleased', .9]]) {
    await page.send('Input.dispatchMouseEvent', {
      type, x: volume.left + 2 * (volume.cx - volume.left) * ratio, y: volume.cy,
      button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
    })
  }
  const end = await read('volume')
  check('拖动后 27 帧音量图显示末帧，进度图保持原帧', end[1] === 27 && (await read('progress'))[0] === 17, end)
  for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Home', windowsVirtualKeyCode: 36 })
  check('点击后保留键盘焦点，Home 切到首帧', (await read('volume'))[1] === 1)
  check('位置图透明处命中下层按钮', await page.evaluate(`!!document.elementFromPoint(${seek.cx}, ${seek.cy})?.closest('.mp-play')`))
  await page.evaluate('window.framesTest.load(32)')
  const fallback = await read('progress')
  check('轨道宽度不能均分时按灰度图点亮', fallback[0] === 18 && fallback[1] === 52 && fallback[2] === 86, fallback)
  await page.evaluate('window.framesTest.load(33)')
  check('改回合法帧数后恢复当前帧', (await read('progress'))[0] === 17)
  await page.evaluate('window.framesTest.load()')
  check('旧配置省略帧数时沿用位置图填色', String(await read('progress')) === String(fallback))
}

async function mount() {
  const { parseSkinFolders } = await import('/src/skins/external.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { usePlaylistStore } = await import('/src/stores/playlist.ts')
  const { createDemoTone } = await import('/src/playback/demoTone.ts')
  const catalog = useSkinCatalog(), settings = useSettingsStore()
  const png = colors => {
    const el = document.createElement('canvas')
    el.width = colors.length
    el.height = 1
    const ctx = el.getContext('2d')
    colors.forEach((color, i) => { if (color) { ctx.fillStyle = color; ctx.fillRect(i, 0, 1, 1) } })
    return el.toDataURL()
  }
  const images = {
    'art-1': png(['#000', '#444', null, '#808080', '#fff']),
    'art-2': png(Array.from({ length: 33 }, (_, i) => `rgb(${i + 1},0,0)`)),
    'art-3': png(Array.from({ length: 27 }, (_, i) => `rgb(0,${i + 1},0)`)),
  }
  const assets = Object.fromEntries(Object.keys(images).map((key, i) => [key, 'skin://images/' + String(i).repeat(64)]))
  const canvas = kind => document.querySelector(`.queue-dock [data-part="${kind}"] canvas.mapped`)
  const read = kind => Array.from(canvas(kind).getContext('2d').getImageData(0, 0, 1, 1).data)
  async function load(count) {
    const ini = `[Window]
Width=320
Height=120
[Play]
X=80
Y=10
Width=40
Height=40
[Progress]
X=20
Y=10
Width=160
Height=40
PositionMap=art-1.png
ProgressTrackSource=art-2.png
${count ? 'FrameCount=' + count : ''}
FillColor=#123456
[Volume]
X=20
Y=60
Width=160
Height=40
PositionMap=art-1.png
VolumeTrackSource=art-3.png
FrameCount=27`
    const { definitions, issues } = parseSkinFolders({ warnings: [], folders: [{ name: 'frames', ini, assets }] })
    if (issues.length) throw Error(issues.join())
    definitions[0].assets = images
    await catalog.refresh(async () => definitions)
    settings.selectSkin('external:frames')
    for (let i = 0; i < 120; i++) {
      await new Promise(requestAnimationFrame)
      if (canvas('progress')?.width === (count === 33 ? 1 : 5) && canvas('volume')?.width === 1) return
    }
    throw Error('未显示预期的进度或音量帧图')
  }
  window.framesTest = { load, read, play }
  settings.open = false
  await load(33)
  async function play() {
    const store = usePlaylistStore()
    const list = store.create('帧图')
    store.addTo(list, { id: 'frames', title: '帧图', source: { kind: 'audio', file: createDemoTone(10) } })
    await store.playFrom(list, 'frames')
    const input = document.querySelector('.queue-dock .mp-progress input')
    for (let i = 0; i < 120 && input.max !== '10'; i++) await new Promise(requestAnimationFrame)
    if (input.max !== '10') throw Error('测试用 WAV 加载失败')
    store.pause()
  }
}
