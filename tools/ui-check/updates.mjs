// 仅替换 CEF 桥，实际挂载设置页与通知入口。
export async function checkUpdates(page, check) {
  const state = await page.evaluate(`(async () => {
    await import('/src/main.ts')
    for (let i = 0; i < 200 && !document.querySelector('.settings-button'); i++)
      await new Promise(resolve => setTimeout(resolve, 100))
    if (!document.querySelector('.settings-button')) throw Error('设置入口未挂载 ' + document.body.innerText.slice(0, 150))
    const { hostBridge } = await import('/src/bridge/host.ts')
    const { useSettingsStore } = await import('/src/stores/settings.ts')
    const settings = useSettingsStore()
    const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const calls = []
    const status = { version: '1.0.0', phase: 'idle', portable: true }
    window.hostApi = {
      getDataDirectory: async () => '{}', getSettings: async () => '',
      playerUpdate: async action => {
        calls.push(action)
        if (action === 'check') Object.assign(status, { phase: 'available', target: '1.0.1', size: 1048576, notes: '<b>更新</b>' })
        if (action === 'download') Object.assign(status, { phase: 'downloading', percent: 60 })
        if (action === 'restart') status.phase = 'restarting'
        return JSON.stringify(status)
      }
    }
    hostBridge.ready = true
    await settings.initUpdates()
    const portable = calls.join(',') === 'status' && !settings.autoCheck
    status.portable = false
    await settings.initUpdates()
    await tick()
    const dot = !!document.querySelector('.update-dot')
    settings.open = true
    await tick()
    const panel = () => document.querySelector('.player-update')
    const press = text => [...panel().querySelectorAll('button')].find(b => b.textContent === text).click()
    const available = panel().textContent.includes('1.0.1') && !panel().querySelector('b') && panel().querySelector('input').checked
    panel().querySelector('input').click()
    press('下载更新')
    await tick()
    const progress = panel().querySelector('progress')?.value
    status.phase = 'ready'
    await new Promise(resolve => setTimeout(resolve, 700))
    press('下次启动更新')
    await tick()
    const later = !settings.open && !calls.includes('restart')
    settings.open = true
    await tick()
    press('立即重启更新')
    await tick()
    return { portable, dot, available, progress, later, restart: calls.includes('restart'), disabled: !settings.autoCheck }
  })()`)
  check('便携版默认不联网，安装版启动检查并显示红点', state.portable && state.dot, state)
  check('显示新版本，更新说明按纯文本显示', state.available, state)
  check('可以关闭自动检查，下载期间能看到进度', state.disabled && state.progress === 60, state)
  check('稍后更新不打断播放，立即更新才请求重启', state.later && state.restart, state)
}
