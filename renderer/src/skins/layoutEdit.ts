import { readSections, type IniSections } from './external'
import { MAX_LAYOUT_SIZE, parseLayout, type SkinLayout, type SkinPart } from './layout'

// 起始布局也经过播放器校验，保存的是普通 INI。
const starter = `[Window]
Width=640
Height=144
Radius=18

[Cover]
X=20
Y=20
Width=104
Height=104
Radius=14

[Title]
X=144
Y=26
Width=228
Height=28

[Artist]
X=144
Y=58
Width=220
Height=22

[Previous]
X=380
Y=36

[Play]
X=432
Y=24
Width=60
Height=60

[Next]
X=508
Y=36

[More]
X=580
Y=36

[Progress]
X=144
Y=108
Width=470
Height=8
`
const newline = (text: string) => text.includes('\r\n') ? '\r\n' : '\n'

function sectionsFor(text: string) {
  return readSections(text, message => { throw new Error(message) })
}

export function startLayout(text: string) {
  if (sectionsFor(text).has('window')) return text
  const eol = newline(text)
  return text + (text ? eol + eol : '') + starter.replaceAll('\n', eol)
}

export function layoutDocument(text: string) {
  const sections = sectionsFor(text)
  const layout = parseLayout(sections)
  if (!layout) throw new Error('缺少 [Window] 画布。')
  return { text, sections, layout }
}
export type LayoutDocument = ReturnType<typeof layoutDocument>
type Changes = Record<string, string | number>

// 只覆盖实际生效的那一行。未编辑的区块、注释、缩进、大小写、BOM 和换行保持原样。
export function editSection(doc: { text: string; sections: IniSections }, name: string, changes: Changes) {
  const section = doc.sections.get(name)
  const lines = doc.text.split(/(?<=\n)/)
  const eol = newline(doc.text)
  const added = []
  for (const [key, value] of Object.entries(changes)) {
    const entry = section?.entries.get(key.toLowerCase())
    if (entry) {
      const index = entry.line - 1
      const line = lines[index]
      const prefix = line.match(/^[^=]*=[ \t]*/)![0]
      lines[index] = prefix + value + (line.slice(prefix.length).match(/\s*$/)?.[0] ?? '')
    } else added.push(key + '=' + value)
  }
  if (!added.length) return lines.join('')
  if (!section) return lines.join('') + eol + '[' + name + ']' + eol + added.join(eol) + eol
  const index = section.line - 1
  if (!lines[index].endsWith('\n')) lines[index] += eol
  lines.splice(index + 1, 0, added.join(eol) + eol)
  return lines.join('')
}

export type Handle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
function snapEdge(value: number, delta: number, step: number, min: number, max: number) {
  return delta ? Math.min(max, Math.max(min, Math.round((value + delta) / step) * step)) : value
}

// 画布没有父容器。保持各图层的设计坐标，缩小到最外侧控件就停下。
export function dragCanvas(doc: LayoutDocument, handle: Handle, dx: number, dy: number, step: number) {
  const { width, height, items } = doc.layout
  const minWidth = Math.max(...items.map(p => p.x + p.width))
  const minHeight = Math.max(...items.map(p => p.y + p.height))
  const w = snapEdge(width, handle.includes('w') ? -dx : handle.includes('e') ? dx : 0, step, minWidth, MAX_LAYOUT_SIZE)
  const h = snapEdge(height, handle.includes('n') ? -dy : handle.includes('s') ? dy : 0, step, minHeight, MAX_LAYOUT_SIZE)
  const changes: Changes = {}
  if (width !== w) changes.Width = w
  if (height !== h) changes.Height = h
  return editSection(doc, 'window', changes)
}

export function dragBox(canvas: SkinLayout, item: SkinPart, handle: Handle, dx: number, dy: number, step: number) {
  const snap = (value: number, delta: number, min: number, max: number) =>
    snapEdge(value, delta, step, min, max)
  const { x, y, width, height } = item
  if (handle === 'move') {
    return { x: snap(x, dx, 0, canvas.width - width), y: snap(y, dy, 0, canvas.height - height), width, height }
  }
  const left = handle.includes('w') ? snap(x, dx, 0, x + width - 1) : x
  const top = handle.includes('n') ? snap(y, dy, 0, y + height - 1) : y
  const right = handle.includes('e') ? snap(x + width, dx, x + 1, canvas.width) : x + width
  const bottom = handle.includes('s') ? snap(y + height, dy, y + 1, canvas.height) : y + height
  return { x: left, y: top, width: right - left, height: bottom - top }
}

export function placePart(doc: LayoutDocument, item: SkinPart, box: ReturnType<typeof dragBox>) {
  const changes: Changes = {}
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    if (Math.abs(box[key] - item[key]) > 1e-7) changes[key] = +box[key].toFixed(4)
  }
  // 省略宽度的文字和进度默认占满剩余空间。平移时固定原宽度。
  if (changes.x !== undefined && changes.width === undefined && !doc.sections.get(item.key)?.entries.has('width'))
    changes.width = item.width
  return editSection(doc, item.key, changes)
}
