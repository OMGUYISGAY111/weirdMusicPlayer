import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { createDemoTone } from '../../renderer/src/playback/demoTone.ts'

export async function checkIris({ evaluate, send, box, clickAt }, check) {
  const click = async selector => {
    const point = await box(selector)
    await clickAt(point.cx, point.cy)
  }
  const state = async form => {
    await sleep(600)
    if (form !== 'rest') {
      for (let i = 0; i < 30; i++) {
        if (await evaluate("document.querySelector('.seek input').valueAsNumber > 0 && parseFloat(document.querySelector('.needle').style.transform.slice(7)) > -30")) break
        await sleep(100)
      }
    }
    const result = await evaluate(`(() => {
      const m = document.querySelector('.machine')
      const play = m.querySelector('.power')
      const r = play.getBoundingClientRect()
      return { form: m.dataset.form, running: m.dataset.running, width: m.offsetWidth, height: m.offsetHeight,
        inert: m.querySelector('.sled').inert, hit: play.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
        time: m.querySelector('.seek input').valueAsNumber, angle: parseFloat(m.querySelector('.needle').style.transform.slice(7)) }
    })()`)
    check(form + ' 形态的中央按键可用，控制台按需解锁', result.form === form && result.hit && result.inert === (form !== 'open'), result)
    if (process.argv.includes('--screenshots')) {
      const dir = 'artifacts/ui-check'
      await mkdir(dir, { recursive: true })
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(dir + '/iris-' + form + '.png', Buffer.from(data, 'base64'))
    }
    return result
  }
  const rest = await state('rest')
  await click('.power')
  const play = await state('play')
  check('试听音频驱动表针', play.angle > -46, play)
  await click('.latch')
  const open = await state('open')
  check('两翼伸长、控制台下移，音频不中断', rest.width < play.width && play.width < open.width &&
    play.height < open.height && play.time > 0 && open.time > play.time && open.running === 'true', {rest, play, open})
  await click('.power')
  await click('.seek input')
  await click('.volume input')
  check('暂停时展开状态保留，进度和音量可调', await evaluate(`
    document.querySelector('.machine').dataset.form === 'open' &&
    Math.abs(document.querySelector('.seek input').valueAsNumber - 4) < .2 &&
    document.querySelector('.volume output').textContent === '50'`))
  await click('.latch')
  await sleep(500)
  check('暂停后收起回到休眠，隐藏的滑杆不接收焦点', await evaluate(`(() => {
    const range = document.querySelector('.volume input')
    range.focus()
    return document.querySelector('.machine').dataset.form === 'rest' && document.activeElement !== range
  })()`))
  const { cx: x, cy } = await box('.latch')
  const drag = (type, dy) => send('Input.dispatchMouseEvent', {
    type, x, y: cy + dy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  })
  await drag('mousePressed', 0)
  await drag('mouseMoved', 67)
  const mid = await box('.latch')
  await drag('mouseMoved', 22)
  await drag('mouseReleased', 22)
  await sleep(750)
  check('拨片跟手，过半后反向拉回仍锁在休眠位置', Math.abs(mid.cy - cy - 67) < 2 &&
    Math.abs((await box('.latch')).cy - cy) < 2, {cy, mid})
  await drag('mousePressed', 0)
  await drag('mouseMoved', 74)
  await drag('mouseReleased', 74)
  await sleep(750)
  check('下拉过半锁定展开，保持暂停', await evaluate("!!document.querySelector('[data-form=open][data-running=false]')"))

  const wav = Buffer.from(await createDemoTone(2).arrayBuffer()).toString('base64')
  await evaluate(`(() => {
    const input = document.querySelector('input[type=file]')
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob('${wav}'), c => c.charCodeAt(0))], '一首测试音.wav', { type: 'audio/wav' }))
    input.files = data.files
    input.dispatchEvent(new Event('change'))
  })()`)
  await click('.power')
  await sleep(480)
  check('本地文件读取新标题和时长，继续使用原控制器播放', await evaluate(`
    document.querySelector('.screen strong').textContent === '一首测试音' &&
    document.querySelector('.seek input').max === '2' && !!document.querySelector('[data-running=true]')`))
  await click('nav button')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 750, deviceScaleFactor: 1, mobile: false })
  await sleep(800)
  check('窄窗不横向溢出', await evaluate('document.documentElement.scrollWidth <= innerWidth'))
}
