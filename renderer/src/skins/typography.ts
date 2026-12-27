import type { FieldDefinition } from './propertyFields'
import type { IniSection } from './external'

export interface Typography {
  fontSize: number
  align: 'left' | 'center' | 'right'
  fontFamily?: string
  fontWeight?: number
  italic?: boolean
  letterSpacing?: number
  lineHeight?: number
}

const weights = { 100: '100 极细', 200: '200', 300: '300 细', 400: '400 常规', 500: '500 中等',
  600: '600 半粗', 700: '700 粗体', 800: '800', 900: '900 特粗' }
const textFields = [
  { name: 'fontFamily', key: 'FontFamily', label: '字体', type: 'font', example: 'Microsoft YaHei', hint: '单个系统字体名，无需引号。未安装或缺字时沿用播放器默认字体。' },
  { name: 'fontWeight', key: 'FontWeight', label: '字重', type: 'select', options: weights, example: '600', hint: '100–900，步长 100。优先于 Bold，留空恢复原字重。' },
  { name: 'italic', key: 'Italic', label: '斜体', type: 'select', options: { 0: '关闭', 1: '开启' }, example: '1', hint: '1 开启，0 关闭。' },
  { name: 'letterSpacing', key: 'LetterSpacing', label: '字间距 px', type: 'number', min: -10, max: 64, example: '1.5', hint: '设计像素，随皮肤缩放。' },
  { name: 'lineHeight', key: 'LineHeight', label: '行高倍数', type: 'number', min: .8, max: 4, example: '1.4', hint: '相对于字号的倍数，不改变图层高度。' },
  { name: 'fontSize', key: 'FontSize', label: '字号', type: 'number', min: 1, max: 256, example: '16', hint: '标题默认 18，其他图层默认 13。' },
  { name: 'align', key: 'Align', label: '对齐', type: 'select', options: { left: '左对齐', center: '居中', right: '右对齐' }, example: 'center', hint: 'left、center 或 right。' },
] as const
export type TextState = { [F in typeof textFields[number] as F['key']]?: Typography[F['name']] }
export type FontField = FieldDefinition & { key: typeof textFields[number]['key']; name: keyof Typography }
export const FONT_FIELDS: FontField[] = textFields.map(f => ({
  ...f, optional: f.name !== 'fontSize' && f.name !== 'align', state: true,
}))

export function validFont(name: string) {
  return !!name.trim() && name.length <= 128 && !/[\x00-\x1f\x7f"'\\,;{}]/.test(name)
}

// 只允许单个字体名。字体作为引号内的字面量使用，不允许传入 CSS 表达式或回退链。
export function fontStack(name?: string) {
  return name && validFont(name) ? '"' + name + '", var(--mp-default-font)' : undefined
}

interface Reader {
  values: IniSection
  number(key: string, min: number, max: number): number
  flag(key: string, fallback: boolean): boolean
  invalid(key: string, reason: string): never
}

export function readFontField(f: Reader, field: FontField, key: string) {
  const raw = f.values.get(key)!
  switch (field.name) {
    case 'fontFamily':
      return validFont(raw) ? raw : f.invalid(key, '请填写单个字体名称，无需引号')
    case 'fontWeight':
      return Object.hasOwn(weights, raw) ? Number(raw) : f.invalid(key, field.hint!)
    case 'italic':
      return f.flag(key, false)
    case 'align': {
      const value = raw.toLowerCase()
      return Object.hasOwn(field.options!, value) ? value : f.invalid(key, field.hint!)
    }
    case 'fontSize': case 'letterSpacing': case 'lineHeight':
      return f.number(key, field.min!, field.max!)
  }
}

export function readTypography(f: Reader, title: boolean, warn?: (message: string) => void) {
  const result: Typography = { fontSize: title ? 18 : 13, align: 'left' }
  for (const field of FONT_FIELDS) {
    const key = field.key.toLowerCase()
    const raw = f.values.get(key)
    if (raw === undefined || (!raw && field.optional)) continue
    try {
      Object.assign(result, { [field.name]: readFontField(f, field, key) })
    } catch (error) {
      if (!warn || !field.optional) throw error
      warn(String(error) + '，已忽略该文字样式')
    }
  }
  return result
}

export function fontValue(item: Typography, field: FontField) {
  const value = item[field.name]
  return typeof value === 'boolean' ? String(Number(value)) : String(value ?? '')
}

export function resolvedTypography(item: Typography, values: TextState): Typography {
  let result = item
  for (const field of FONT_FIELDS) {
    const value = values[field.key]
    if (value === undefined) continue
    if (result === item) result = { ...item }
    Object.assign(result, { [field.name]: value })
  }
  return result
}
