import { BIND_SOURCES } from './bindings.ts'
import { shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import { MUSIC_CHANNELS, type MusicLevels, type MusicSource } from '../playback/music.ts'
import type { SkinPlayer } from './usePlayer'

export const PLAYBACK_VARIABLES = {
  '--mp-progress': BIND_SOURCES.progress,
  '--mp-volume': BIND_SOURCES.volume,
  '--mp-current-time': { hint: '当前播放时间 · 秒', read: p => p.currentTime },
  '--mp-duration': { hint: '总时长 · 秒', read: p => p.duration },
  '--mp-scale': { hint: '皮肤缩放倍率 · 默认 1', read: () => 'var(--mp-skin-factor, 1)' },
} satisfies Record<string, { hint: string; read: (player: SkinPlayer, ratio: Readonly<Ref<number>>) => number | string }>

export function cssState(player: SkinPlayer) {
  return player.errorMessage ? 'error' : player.loading ? 'loading' : player.playing ? 'playing' : 'paused'
}
export const CSS_STATES = {
  playing: '播放', paused: '暂停', loading: '加载', error: '错误',
} satisfies Record<ReturnType<typeof cssState>, string>

export const musicVariable = (key: keyof MusicLevels) => '--mp-' + key
// 路径分隔符和下划线分别编码，避免不同目录或文件名映射到同一个 CSS 变量。
export const artVariable = (key: string) => '--mp-art-' + key.replace(/[^a-z0-9-]/g,
  c => c === '/' ? '__' : c === '_' ? '_u' : '_x' + c.charCodeAt(0).toString(16))

// 用浏览器解析语法，只从独立样式表复制允许的规则。原文永不挂到 document。
export const CSS_PROPERTIES: ReadonlySet<string> = new Set((
  'color background-color background-image background-size background-position-x background-position-y ' +
  'opacity transform transform-origin translate rotate scale perspective filter box-shadow text-shadow ' +
  'border-radius border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius ' +
  'animation-name animation-duration animation-delay animation-direction animation-fill-mode animation-iteration-count ' +
  'animation-play-state animation-timing-function transition-property transition-duration transition-delay transition-timing-function'
).split(' '))
export const CSS_FUNCTIONS: ReadonlySet<string> = new Set((
  'var calc min max clamp rgb rgba hsl hsla oklch color-mix linear-gradient radial-gradient conic-gradient ' +
  'repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient cubic-bezier steps linear ' +
  'matrix matrix3d perspective rotate rotatex rotatey rotatez rotate3d skew skewx skewy translate translatex translatey translatez translate3d ' +
  'scale scalex scaley scalez scale3d blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia'
).split(' '))
const placeholder = 'mpCssScopeToken'
// 保留 .skin 的类权重，与模板的 .mp-player[data-v-…] 同级，后加载的皮肤样式才会生效。
const root = '.skin[data-mp-css="' + placeholder + '"]'
export const CSS_FILTERS = {
  state: CSS_STATES,
  muted: { true: '静音或音量为零', false: '音量非零且未静音' },
  desktop: { true: '桌面模式', false: '非桌面模式' },
}
export const CSS_PSEUDO_CLASSES = { ':hover': '悬停', ':active': '按下', ':focus-within': '含键盘焦点' }
export const CSS_PSEUDO_ELEMENTS = { '::before': '前置装饰', '::after': '后置装饰' }
const selector = new RegExp(String.raw`^(?:\.skin)?((?:\[data-(?:${Object.keys(CSS_FILTERS).join('|')})="[\w-]+"\])*)\s*` +
  String.raw`(\[data-part="[\w.\-\u0080-\uffff]+"\])?(${Object.keys(CSS_PSEUDO_CLASSES).join('|')})?(${Object.keys(CSS_PSEUDO_ELEMENTS).join('|')})?$`)

export function partSelector(part: string) {
  if (!part) return '.skin'
  const text = `[data-part="${part}"]`
  return selector.test(text) ? text : ''
}

export function skinParts(root?: HTMLElement) {
  return [...new Set(Array.from(root?.querySelectorAll<HTMLElement>('[data-part]') ?? [],
    el => el.dataset.part!).filter(key => partSelector(key)))]
}

function target(text: string) {
  const match = selector.exec(text.trim())
  if (!match || (!match[1] && !match[2] && !text.trim().startsWith('.skin'))) return
  const [, state, part, action, pseudo] = match
  // 自由布局外层保留 INI 姿态和桌面测量，CSS 只作用于视觉层。
  const layer = part ? ' :is(' + part + ':not(.piece),.piece' + part + ' > .visual)' : ''
  return root + state + layer + (action ?? '') + (pseudo ?? '')
}

function allowedValue(value: string) {
  if (/[^a-z0-9\s#.,%()+*/_-]/i.test(value) || value.includes('/*')) return false
  for (const [, fn] of value.matchAll(/([\w-]+)\(/g)) {
    if (!CSS_FUNCTIONS.has(fn.toLowerCase())) return false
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
      if (!CSS_PROPERTIES.has(key) || !allowedValue(value) || style.getPropertyPriority(key)) {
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
  return MUSIC_CHANNELS.filter(key => new RegExp('var\\(\\s*' + musicVariable(key) + '\\s*[,)]').test(css))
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
export function useSkinCss(source: () => string | undefined, signal: () => Signal, visualizer: () => boolean,
  bound: () => boolean, frame: ShallowRef<MusicLevels | undefined>) {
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
        for (const key of used) style.setProperty(musicVariable(key), levels ? levels[key].toFixed(3) : '0')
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
  // CSS、可视化和绑定共用一次捕获。只有使用音乐绑定时才向图层发布快照。
  watch([() => !!publish.value || bound(), signal, bound], ([needed, audio, needsFrame], _, cleanup) => {
    if (!needed || !audio || typeof document === 'undefined') return
    cleanup(bindMusic(audio, levels => {
      publish.value?.(levels)
      // 分析器每帧复用同一个对象。
      if (needsFrame) frame.value = levels && { ...levels }
    }))
  }, { immediate: true })
  return scope
}
