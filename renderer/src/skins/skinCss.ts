import { shallowRef, watch } from 'vue'
import { MUSIC_CHANNELS, type MusicLevels, type MusicSource } from '../playback/music.ts'

// 用浏览器解析语法，只从独立样式表复制允许的规则。原文永不挂到 document。
const properties = new Set((
  'color background-color background-image background-size background-position-x background-position-y ' +
  'opacity transform transform-origin translate rotate scale perspective filter box-shadow text-shadow ' +
  'border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius ' +
  'animation-name animation-duration animation-delay animation-direction animation-fill-mode animation-iteration-count ' +
  'animation-play-state animation-timing-function transition-property transition-duration transition-delay transition-timing-function'
).split(' '))
const functions = new Set((
  'var calc min max clamp rgb rgba hsl hsla oklch color-mix linear-gradient radial-gradient conic-gradient ' +
  'repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient cubic-bezier steps linear ' +
  'matrix matrix3d perspective rotate rotatex rotatey rotatez rotate3d skew skewx skewy translate translatex translatey translatez translate3d ' +
  'scale scalex scaley scalez scale3d blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia'
).split(' '))
const placeholder = 'mpCssScopeToken'
// 保留 .skin 的类权重，与模板的 .mp-player[data-v-…] 同级，后加载的皮肤样式才会生效。
const root = '.skin[data-mp-css="' + placeholder + '"]'
const selector = /^(?:\.skin)?((?:\[data-(?:state|muted|desktop)="[\w-]+"\])*)\s*(\[data-part="[\w.\-\u0080-\uffff]+"\])?((?::hover|:active|:focus-within)?)(::before|::after)?$/

export function partSelector(part: string) {
  if (!part) return '.skin'
  const text = `[data-part="${part}"]`
  return selector.test(text) ? text : ''
}

function target(text: string) {
  const match = selector.exec(text.trim())
  if (!match || (!match[1] && !match[2] && !text.trim().startsWith('.skin'))) return
  const [, state, part, action, pseudo] = match
  // 自由布局外层保留 INI 姿态和桌面测量，CSS 只作用于视觉层。
  const layer = part ? ' :is(' + part + ':not(.piece),.piece' + part + ' > .visual)' : ''
  return root + state + layer + action + (pseudo ?? '')
}

function allowedValue(value: string) {
  if (/[^a-z0-9\s#.,%()+*/_-]/i.test(value) || value.includes('/*')) return false
  for (const [, fn] of value.matchAll(/([\w-]+)\(/g)) {
    if (!functions.has(fn.toLowerCase())) return false
  }
  return !/var\((?!\s*--mp-)/i.test(value)
}

export function compileSkinCss(source: string, warn: (message: string) => void) {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(source)
  const skipped = new Set<string>()
  const rules: string[] = []
  function declarations(style: CSSStyleDeclaration, pseudo = false, motion?: string[]) {
    const result: string[] = []
    for (let i = 0; i < style.length; i++) {
      const key = style.item(i)
      let value = style.getPropertyValue(key)
      // Chromium 展开 animation 简写时附加的默认项。
      if (key === 'animation-timeline' || key.startsWith('animation-range-') || key === 'transition-behavior') continue
      if (pseudo && key === 'content' && value === '""') {
        result.push('content:"";position:absolute;inset:0;pointer-events:none')
        continue
      }
      if (!properties.has(key) || !allowedValue(value) || style.getPropertyPriority(key)) {
        skipped.add(key)
        continue
      }
      if (key === 'animation-name') {
        const names = value.split(',').map(name => name.trim())
        if (names.some(name => !/^[a-z_][\w-]*$/i.test(name))) {
          skipped.add(key)
          continue
        }
        value = names.map(name => name === 'none' ? name : placeholder + '-' + name).join(',')
      }
      const animated = key.startsWith('animation-') || key.startsWith('transition-')
      const output = animated && motion ? motion : result
      output.push(key + ':' + value)
    }
    return result.join(';')
  }
  for (const rule of Array.from(sheet.cssRules)) {
    if (rule instanceof CSSStyleRule) {
      const targets = rule.selectorText.split(',').map(target)
      if (targets.includes(undefined)) {
        skipped.add('选择器 ' + rule.selectorText.slice(0, 60))
        continue
      }
      // 减少动态效果时仍保留静态配色，避免纯 CSS 皮肤整体消失。
      const motion: string[] = []
      const body = declarations(rule.style, targets.every(t => t?.includes('::')), motion)
      const names = targets.join(',')
      if (body) rules.push(names + '{' + body + '}')
      if (motion.length) rules.push('@media (prefers-reduced-motion: no-preference){' + names + '{' + motion.join(';') + '}}')
    } else if (rule instanceof CSSKeyframesRule && /^[a-z_][\w-]*$/i.test(rule.name)) {
      const frames = Array.from(rule.cssRules).filter(frame => frame instanceof CSSKeyframeRule).map(frame => frame.keyText + '{' + declarations(frame.style) + '}')
      rules.push('@keyframes ' + placeholder + '-' + rule.name + '{' + frames.join('') + '}')
    } else skipped.add('不支持的规则')
  }
  if (/@import/i.test(source)) skipped.add('@import')
  if (!rules.length && source.trim()) skipped.add('没有可用规则')
  if (skipped.size) warn('skin.css 已忽略 ' + [...skipped].slice(0, 6).join('、'))
  return rules.join('\n')
}

export function musicChannels(css: string) {
  return MUSIC_CHANNELS.filter(key => new RegExp('var\\(\\s*--mp-' + key + '\\s*[,)]').test(css))
}

type Signal = MusicSource | 'preview' | null
function bindMusic(signal: NonNullable<Signal>, publish: (levels?: MusicLevels) => void) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let stop: (() => void) | undefined
  function reset() {
    stop?.()
    stop = undefined
    publish()
  }
  function start() {
    if (stop || document.hidden || motion.matches) return
    if (signal === 'preview') {
      const timer = window.setInterval(() => {
        const t = performance.now() % 1000
        const beat = Math.exp(-(t % 500) / 115)
        publish({ beat, energy: .25 + .6 * beat, bass: .9 * beat, mid: .45 + .35 * Math.sin(t / 80), treble: .7 * Math.exp(-(t % 250) / 90) })
      }, 40)
      stop = () => clearInterval(timer)
    } else stop = signal(publish)
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  const refresh = () => { reset(); start() }
  motion.addEventListener('change', refresh, options)
  document.addEventListener('visibilitychange', refresh, options)
  start()
  return () => { listeners.abort(); reset() }
}

let sequence = 0
export function useSkinCss(source: () => string | undefined, signal: () => Signal, visualizer: () => boolean) {
  const scope = shallowRef<string>()
  const publish = shallowRef<(levels?: MusicLevels) => void>()
  const id = 'mpCss' + ++sequence
  watch([source, visualizer], ([css, show], _, cleanup) => {
    scope.value = undefined
    publish.value = undefined
    if ((!css && !show) || typeof document === 'undefined') return
    const sheet = new CSSStyleSheet()
    if (css) sheet.replaceSync(css.replaceAll(placeholder, id))
    const used = show ? MUSIC_CHANNELS : musicChannels(css ?? '')
    if (used.length) {
      // 独立作用域规则直接更新变量，避免每帧重绘 Vue 组件树。
      const index = sheet.insertRule(root.replace(placeholder, id) + '{}', sheet.cssRules.length)
      const style = (sheet.cssRules[index] as CSSStyleRule).style
      publish.value = levels => {
        for (const key of used) style.setProperty('--mp-' + key, levels ? levels[key].toFixed(3) : '0')
      }
      publish.value()
    }
    document.adoptedStyleSheets.push(sheet)
    scope.value = id
    cleanup(() => {
      const sheets = document.adoptedStyleSheets
      const index = sheets.indexOf(sheet)
      if (index >= 0) sheets.splice(index, 1)
    })
  }, { immediate: true })
  watch([publish, signal], ([write, audio], _, cleanup) => {
    if (write && audio) cleanup(bindMusic(audio, write))
  }, { immediate: true })
  return scope
}
