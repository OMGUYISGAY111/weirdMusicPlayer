import type { IniSection } from './external'

export interface Typography {
  fontFamily?: string
  fontWeight?: number
  italic?: boolean
  letterSpacing?: number
  lineHeight?: number
}

interface FontField {
  name: keyof Typography
  key: string
  label: string
  type: 'font' | 'select' | 'number'
  options?: Record<string, string>
  min?: number
  max?: number
  example: string
  hint: string
}

const weights = { 100: '100 极细', 200: '200', 300: '300 细', 400: '400 常规', 500: '500 中等',
  600: '600 半粗', 700: '700 粗体', 800: '800', 900: '900 特粗' }
export const FONT_FIELDS: FontField[] = [
  { name: 'fontFamily', key: 'FontFamily', label: '字体', type: 'font', example: 'Microsoft YaHei', hint: '单个系统字体名，无需引号。未安装或缺字时沿用播放器默认字体。' },
  { name: 'fontWeight', key: 'FontWeight', label: '字重', type: 'select', options: weights, example: '600', hint: '100–900，步长 100。优先于 Bold，留空恢复原字重。' },
  { name: 'italic', key: 'Italic', label: '斜体', type: 'select', options: { 0: '关闭', 1: '开启' }, example: '1', hint: '1 开启，0 关闭。' },
  { name: 'letterSpacing', key: 'LetterSpacing', label: '字间距 px', type: 'number', min: -10, max: 64, example: '1.5', hint: '设计像素，随皮肤缩放。' },
  { name: 'lineHeight', key: 'LineHeight', label: '行高倍数', type: 'number', min: .8, max: 4, example: '1.4', hint: '相对于字号的倍数，不改变图层高度。' },
]

export function validFont(name: string) {
  return !!name.trim() && name.length <= 128 && !/[\x00-\x1f\x7f"'\\,;{}]/.test(name)
}

// 只允许单个字体名。字体作为引号内的字面量使用，不允许传入 CSS 表达式或回退链。
export function fontStack(name?: string) {
  return name && validFont(name) ? '"' + name + '", var(--mp-default-font)' : undefined
}

export function readTypography(f: {
  values: IniSection
  number(key: string, min: number, max: number): number
  flag(key: string, fallback: boolean): boolean
  invalid(key: string, reason: string): never
}, warn?: (message: string) => void) {
  const result: Typography = {}
  for (const field of FONT_FIELDS) {
    const key = field.key.toLowerCase()
    const value = f.values.get(key)
    if (!value) continue
    try {
      switch (field.name) {
        case 'fontFamily':
          if (!validFont(value)) f.invalid(key, '请填写单个字体名称，无需引号')
          result.fontFamily = value
          break
        case 'fontWeight':
          if (!Object.hasOwn(weights, value)) f.invalid(key, field.hint)
          result.fontWeight = Number(value)
          break
        case 'italic':
          result.italic = f.flag(key, false)
          break
        case 'letterSpacing':
        case 'lineHeight':
          result[field.name] = f.number(key, field.min!, field.max!)
          break
      }
    } catch (error) {
      if (!warn) throw error
      warn(String(error) + '，已忽略该文字样式')
    }
  }
  return result
}

export function fontValue(item: Typography, field: FontField) {
  const value = item[field.name]
  return typeof value === 'boolean' ? String(Number(value)) : String(value ?? '')
}
