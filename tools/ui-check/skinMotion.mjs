export async function checkSkinMotion(page, check) {
  // 固定浏览器动态效果偏好，避免系统设置改变过渡是否存在。
  const preference = value => page.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }],
  })
  await preference('no-preference')
  for (const [name, passed] of await page.evaluate('(' + exercise.toString() + ')()')) check(name, passed)
  await preference('reduce')
  check('减少动态效果时没有过渡也会继续串联', await page.evaluate(`(async () => {
    const dock = document.querySelector('.queue-dock')
    dock.querySelector('[data-part="label.a"]').click()
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    return dock.querySelector('[data-part="toggle.donea"] button').ariaExpanded === 'true'
  })()`))
}

// 在真实布局上暂停、完成浏览器生成的过渡，避免用固定延时猜测动画位置。
async function exercise() {
  const { useSkinCatalog } = await import('/src/skins/catalog.ts')
  const { useSettingsStore } = await import('/src/stores/settings.ts')
  const { parseSkinFolders } = await import('/src/skins/external.ts')
  const catalog = useSkinCatalog(), settings = useSettingsStore()
  const results = []
  const dock = document.querySelector('.queue-dock')
  const part = name => dock.querySelector('[data-part="' + name + '"]')
  const expanded = group => part('toggle.' + group).querySelector('button').ariaExpanded === 'true'
  const start = group => part('label.' + group).click()
  const frames = async (count = 3) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame)
  }
  const item = (group, y) => `
[Label.${group}]
Y=${y}
X=60
Width=80
Text=展开${group}
OnClick=OpenGroup:${group},WaitDrawer,ToggleGroup:done${group}
[Toggle.${group}]
Y=${y}
X=260
ClosedX=150
[Toggle.done${group}]
Y=${y}
X=330`
  const ini = `[Window]
Width=460
Height=110
[Play]
[Cover]
X=400
OnClick=OpenGroup:a,WaitDrawer,ToggleMute
${item('a', 4)}
${item('b', 60)}`
  let revision = 0
  async function reset(name = 'motion') {
    // 同 ID 不同布局用于验证原地重载。不同 ID 会卸载旧实例。
    const { definitions, issues } = parseSkinFolders({ folders: [{
      name, ini: ini.replace('Width=460', 'Width=' + (460 + ++revision)), assets: {},
    }], warnings: [] })
    if (issues.length) throw Error(issues.join('\n'))
    await catalog.refresh(async () => definitions)
    settings.selectSkin(definitions[0].id)
    await frames()
  }
  async function hold(group) {
    await Promise.resolve()
    const transitions = part('toggle.' + group).getAnimations().filter(a => a instanceof CSSTransition)
    if (!transitions.length) throw Error(group + ' 未触发滑动过渡')
    for (const animation of transitions) {
      animation.pause()
      animation.currentTime = animation.effect.getTiming().duration / 2
    }
    await frames()
    return () => transitions.forEach(a => a.finish())
  }

  await reset()
  start('a')
  const finish = await hold('a')
  const pending = !expanded('donea')
  finish()
  await frames()
  results.push(['暂停在中途时不提前执行，完成后继续', pending && expanded('donea')])

  await reset()
  start('a')
  part('toggle.a').querySelector('button').click()
  await frames()
  results.push(['收集过渡前反向开合取消旧动作', !expanded('a') && !expanded('donea')])

  await reset()
  start('a')
  await hold('a')
  part('toggle.a').querySelector('button').click()
  await frames()
  results.push(['过渡中反向开合取消旧动作', !expanded('a') && !expanded('donea')])

  const muted = () => dock.querySelector('.layout-player').dataset.muted
  for (const name of ['motion', 'replacement']) {
    const before = muted()
    part('cover').click()
    await hold('a')
    await reset(name)
    results.push([(name === 'motion' ? '重载布局' : '切换皮肤') + '取消尚未执行的静音', !expanded('a') && muted() === before])
  }
  return results
}
