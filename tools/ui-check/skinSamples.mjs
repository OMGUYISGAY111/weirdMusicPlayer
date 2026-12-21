import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// 每款样本显式列出必需文件，文件被误删时直接报告路径。
export async function checkSkinSamples(page, check) {
  const images = {}
  const folders = ['薄荷横条', '夜航唱片', '橘色磁带', '仪表', '轻触', '游标', '声浪', '潮汐', 'IRIS'].map(name => {
    const read = file => readFileSync(new URL('../../examples/skins/' + name + '/' + file, import.meta.url))
    const assets = {}
    const keys = name === 'IRIS' ? ['background', 'art-1', 'art-2', 'art-3', 'art-4']
      : name === '夜航唱片' || name === '橘色磁带' ? ['art-1'] : []
    for (const key of keys) {
      const png = read(key + '.png')
      const url = 'skin://images/' + createHash('sha256').update(png).digest('hex')
      images[url] = 'data:image/png;base64,' + png.toString('base64')
      assets[key] = url
    }
    return { name, assets,
      ini: ['声浪', '潮汐'].includes(name) ? '' : read('skin.ini').toString(),
      css: ['声浪', '潮汐', '游标', 'IRIS'].includes(name) ? read('skin.css').toString() : '' }
  })
  const results = await page.evaluate('(' + exercise.toString() + ')(' + JSON.stringify({ folders, images }) + ')')
  for (const [name, ok] of results) check(name, ok)
  await testIris(page, check)
}

async function testIris(page, check) {
  const run = code => page.evaluate(`(async () => {
    const dock = document.querySelector('.queue-dock')
    const part = name => dock.querySelector('[data-part="' + name + '"]')
    ${code}
  })()`)
  async function shot(name) {
    if (!process.argv.includes('--screenshots')) return
    const clip = await run(`
      const { x, y, width, height } = dock.querySelector('.layout-canvas').getBoundingClientRect()
      return { x, y, width, height, scale: 1.35 }
    `)
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip })
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir('artifacts/ui-check', { recursive: true })
    await writeFile('artifacts/ui-check/iris-skin-' + name + '.png', Buffer.from(data, 'base64'))
  }
  async function click(name) {
    const { cx, cy } = await page.box('.queue-dock [data-part="' + name + '"] button')
    await page.clickAt(cx, cy)
  }
  const state = () => run(`
    await new Promise(resolve => setTimeout(resolve, 320))
    const wing = part('surface.left')
    return {
      open: part('toggle.console').querySelector('button').ariaExpanded === 'true',
      wings: wing.getBoundingClientRect().left < part('surface.dial').getBoundingClientRect().left,
      drawer: Number(getComputedStyle(wing).getPropertyValue('--mp-drawer')),
      playing: !!dock.querySelector('[data-state=playing]'),
      volume: !!part('volume'),
      aperture: getComputedStyle(part('image.vane0').querySelector('.visual')).rotate,
    }
  `)
  await run(`const { useSettingsStore } = await import('/src/stores/settings.ts')
    useSettingsStore().compact = true`)
  const rest = await state()
  check('IRIS 休眠时两翼与控制台收起', !rest.wings && !rest.volume && !rest.open && rest.drawer === 0, rest)
  await shot('rest')

  // 先验证手动开合，同时让 Chrome 收到播放本地 WAV 所需的用户操作。
  await click('toggle.console')
  const manual = await state()
  check('IRIS 休眠时也能手动展开', !manual.playing && manual.open && manual.wings && manual.volume, manual)
  await click('toggle.console')
  await run(`
    const { usePlaylistStore } = await import('/src/stores/playlist.ts')
    const { createDemoTone } = await import('/src/playback/demoTone.ts')
    await usePlaylistStore().playNow({
      id: 'iris-tone', title: 'Prism Arpeggio', source: { kind: 'audio', file: createDemoTone(30) },
    })
  `)
  const playing = await state()
  check('IRIS 播放只展开两翼，光圈打开', playing.playing && playing.wings && !playing.open &&
    !playing.volume && playing.drawer === 1 && rest.aperture !== playing.aperture, playing)
  await shot('play')
  await click('toggle.console')
  const full = await state()
  check('IRIS 展开控制台保留播放', full.open && full.volume && full.playing && full.wings, full)
  await shot('open')
  await click('play')
  const paused = await state()
  check('IRIS 暂停时保持展开', !paused.playing && paused.open && paused.wings && paused.volume, paused)
  await click('toggle.console')
  const reset = await state()
  check('IRIS 暂停后收起恢复休眠', !reset.playing && !reset.open && !reset.wings && !reset.volume && reset.drawer === 0, reset)
}

// 在 Vite 页面运行。只替代宿主目录和图片协议，使用正式目录、播放器和 CSS 编译器。
async function exercise({ folders, images }) {
  const { parseSkinFolders } = await import('/src/skins/external.ts')
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { definitions, issues } = parseSkinFolders({ folders, warnings: [] })
  if (issues.length || definitions.length !== folders.length) throw Error(JSON.stringify(issues))
  for (const skin of definitions) {
    for (const key of Object.keys(skin.assets)) skin.assets[key] = images[skin.assets[key]]
  }
  const catalog = useSkinCatalog(), settings = useSettingsStore()
  await catalog.refresh(async () => definitions)
  if (!settings.skinCss) settings.toggleSkinCss()
  const results = []
  const dock = document.querySelector('.queue-dock')
  const part = name => dock.querySelector('[data-part="' + name + '"]')
  async function expect(label, predicate) {
    const until = performance.now() + 2500
    do {
      await new Promise(requestAnimationFrame)
      if (predicate()) return results.push([label, true])
    } while (performance.now() < until)
    results.push([label, false])
  }
  async function select(name) {
    settings.selectSkin(definitions.find(s => s.source.folder === name).id)
    await expect(name + ' 切换后保留播放入口', () =>
      settings.activeSkin.source?.folder === name && !!part('play')?.getClientRects().length)
  }
  await select('薄荷横条')
  await expect('双表面', () => dock.querySelectorAll('[data-desktop-surface]').length === 2)
  await select('夜航唱片')
  await expect('唱片解码且暂停时唱臂归位', () =>
    dock.querySelector('.decoration')?.naturalWidth && part('shape.arm')?.style.transform === 'rotate(-4deg)')
  await select('橘色磁带')
  const spin = key => part(key)?.style.getPropertyValue('--mp-spin-duration')
  await expect('磁带替换唱片，卷轴转速不同', () =>
    !part('shape.arm') && part('image.cassette')?.querySelector('img')?.naturalWidth &&
    spin('shape.lefta') && spin('shape.righta') && spin('shape.lefta') !== spin('shape.righta'))
  await select('仪表')
  const volume = part('volume').querySelector('input')
  const setVolume = value => {
    volume.value = value
    volume.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const previous = volume.value
  setVolume(volume.min)
  await expect('仪表最低音量时指针和灯光复位', () =>
    part('shape.needle').style.transform === 'rotate(-60deg)' && part('shape.lamp').style.opacity === '0.15')
  setVolume(volume.max)
  await expect('仪表满音量时指针反向、灯光点亮，未知时长的游标在起点', () =>
    part('shape.needle').style.transform === 'rotate(60deg)' && part('shape.lamp').style.opacity === '1' &&
    getComputedStyle(part('shape.cursor').querySelector('.visual')).left === '0px')
  setVolume(previous)
  await select('轻触')
  await expect('轻触初始隐藏歌手', () => !part('artist')?.getClientRects().length)
  part('cover').click()
  await expect('单击封面展开歌手', () => !!part('artist')?.getClientRects().length)
  await select('游标')
  const toggle = () => part('toggle.mix')?.querySelector('[aria-expanded]')
  toggle().click()
  await expect('展开游标', () => toggle()?.ariaExpanded === 'true')
  await select('声浪')
  await expect('声浪标题颜色', () => getComputedStyle(part('title')).color === 'rgb(48, 25, 68)')
  await select('潮汐')
  await expect('潮汐替换声浪配色', () => getComputedStyle(part('title')).color === 'rgb(7, 62, 81)')
  await select('游标')
  await expect('切回游标后恢复收起状态', () => toggle()?.ariaExpanded === 'false')
  await select('IRIS')
  await expect('IRIS 表盘与叶片加载', () => part('image.bezel')?.querySelector('img')?.naturalWidth &&
    part('image.vane9')?.querySelector('img')?.naturalWidth)
  return results
}
