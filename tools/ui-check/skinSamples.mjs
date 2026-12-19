import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// 每款样本显式列出必需文件，文件被误删时直接报告路径。
export async function checkSkinSamples(page, check) {
  const images = {}
  const folders = ['薄荷横条', '夜航唱片', '橘色磁带', '轻触', '游标', '声浪', '潮汐'].map(name => {
    const read = file => readFileSync(new URL('../../examples/skins/' + name + '/' + file, import.meta.url))
    const assets = {}
    if (name === '夜航唱片' || name === '橘色磁带') {
      const png = read('art-1.png')
      const url = 'skin://images/' + createHash('sha256').update(png).digest('hex')
      images[url] = 'data:image/png;base64,' + png.toString('base64')
      assets['art-1'] = url
    }
    return { name, assets,
      ini: ['声浪', '潮汐'].includes(name) ? '' : read('skin.ini').toString(),
      css: ['声浪', '潮汐', '游标'].includes(name) ? read('skin.css').toString() : '' }
  })
  const results = await page.evaluate('(' + exercise.toString() + ')(' + JSON.stringify({ folders, images }) + ')')
  for (const [name, ok] of results) check(name, ok)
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
  return results
}
