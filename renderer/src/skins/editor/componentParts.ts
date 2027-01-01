import { colorField, type FieldControl } from '../propertyFields'
import { artworkStem, localImage } from '../artwork'
import { FONT_FIELDS, fontValue } from '../typography'
import { BIND_SOURCES, BIND_TARGETS, bindingKeys } from '../bindings'
import { INPUT_MODES } from '../continuous'
import { actionFeature, EVENTS, numericOutputs, type Gesture } from '../interactions'
import type { FeatureMap } from '@/features/registry'
import { isLayoutFeature, PART_DEFINITIONS, hasTypography, appearanceFields, partColorFields, imageFields, layerImage, type ImageField, type SkinPart } from '../layout'
import { editSection, layoutDocument, newLayerKey, type LayoutDocument } from '../layoutEdit'
import { ancestors, parentName } from '../layoutGeometry'
import { exposures, componentProviders, providedBy, type Entry } from '../components'
import { TASKS } from '../../features/tasks'
import { COLLECTIONS } from '../queueRows'
import { FORM_FIELDS } from '../forms'

export function groupSelection(doc: LayoutDocument, keys: string[]) {
  const { items } = doc.layout
  const selected = new Set(keys)
  const roots = items.filter(p => selected.has(p.key) && !ancestors(items, p).some(a => selected.has(a.key)))
  if (!roots.length) throw Error('请先选择图层')
  if (roots.some(p => p.parent !== roots[0].parent)) throw Error('请选择同一父容器内的图层')
  const members = items.filter(p => roots.includes(p) || ancestors(items, p).some(a => roots.includes(a)))
  if (members.some(p => p.kind === 'surface' || p.target || p.group))
    throw Error('请将独立表面和抽屉控制保留在组件外')
  if (members.some(p => p.component)) throw Error('请从普通图层创建组件，已封装的组件可直接重复插入')
  const x = Math.min(...roots.map(p => p.x)), y = Math.min(...roots.map(p => p.y))
  const key = newLayerKey(new Set(doc.sections.keys()), 'container', 'container.component')
  let text = editSection(doc, key, {
    Parent: parentName(roots[0].parent), LocalState: 1, X: x, Y: y,
    Width: Math.max(...roots.map(p => p.x + p.width)) - x,
    Height: Math.max(...roots.map(p => p.y + p.height)) - y,
    ZIndex: Math.max(...roots.map(p => p.zIndex)),
  })
  // 从文件末尾往前插入，避免后面的区块行号失效。
  for (const p of roots.reverse()) {
    text = editSection({ ...doc, text }, p.key, { Parent: parentName(key), X: p.x - x, Y: p.y - y, Width: p.width, Height: p.height })
  }
  const grouped = layoutDocument(text, doc.family)
  return { doc: grouped, key, members: grouped.layout.items.filter(p => ancestors(grouped.layout.items, p).some(a => a.key === key)) }
}

export function capabilities(items: SkinPart[], entries: FeatureMap) {
  const providers = componentProviders(entries)
  const provides = new Map<string, string>()
  const dependencies = new Set<string>()
  const requires = new Set<string>()
  for (const p of items) {
    for (const { key, label } of providedBy(p, providers)) provides.set(key, label)
    if (isLayoutFeature(p.kind) && p.kind !== 'more') requires.add(p.kind)
    if (p.kind === 'list' || p.submit || (p.field && p.field !== 'volume' && p.field !== 'mute')) requires.add('queue')
    if (p.rows?.collection?.source === 'search' || (p.field && !['volume', 'mute'].includes(p.field))) requires.add('search')
    if (p.submit) requires.add(['import', 'export'].includes(p.submit.task) ? 'library' : p.submit.task)
    if (p.field === 'mute' || p.field === 'volume' || p.kind === 'mute' || p.input?.output.feedback === 'volume')
      requires.add('volume')
    if (p.input) dependencies.add(INPUT_MODES[p.input.mode] + ' → ' + p.input.output.label)
    if (p.rows?.collection) dependencies.add(COLLECTIONS[p.rows.collection.source])
    if (p.submit) dependencies.add(TASKS[p.submit.task])
    if (p.field) dependencies.add(FORM_FIELDS[p.field])
    if (imageFields().some(field => layerImage(p, field))) dependencies.add('装饰图')
    for (const target of BIND_TARGETS) {
      const binding = p.motion?.bindings[target.name]
      if (binding?.source === 'volume') requires.add('volume')
      if (binding) dependencies.add(BIND_SOURCES[binding.source].label + ' → ' + target.label)
    }
    for (const [event, steps] of Object.entries(p.bindings ?? {})) {
      dependencies.add(EVENTS[event as Gesture] + ' → ' + steps.join(' → '))
      for (const step of steps) {
        const feature = actionFeature(step)
        if (feature) requires.add(feature)
      }
    }
  }
  return { provides, dependencies: [...dependencies], requires: [...new Set([...requires, ...provides.keys()])] }
}

export interface Property extends FieldControl {
  item: SkinPart
  field: string
  value: string
  initial: string
  checked: boolean
}

// 只开放已知字段。默认值保留原始写法，未显式指定的值恢复为继承。
export function properties(doc: LayoutDocument, item: SkinPart) {
  const fields: Property[] = []
  const section = doc.sections.get(item.key)!
  function register(field: string, control: FieldControl, value?: string | number) {
    const initial = section.entries.get(field.toLowerCase())?.value ?? ''
    fields.push({ ...control, item, field, value: String(value ?? initial), initial, checked: false })
  }
  function add(field: string, label: string, type: FieldControl['type'], value?: string | number, options?: Record<string, string>) {
    register(field, { label, type, options }, value)
  }
  const defaults = exposures(section)
  for (const field of imageFields()) {
    const image = layerImage(item, field)
    if (image || imageDefault(defaults, field)) add(field, field === 'source' ? '图片' : localImage(field)?.label ?? field, 'image', image)
  }
  const appearance = appearanceFields(item, doc.layout)
  for (const f of appearance) register(f.key, f, item[f.name])
  // 旧组件可能已暴露后来被热区、独立静音键等隐藏的颜色，保留这些实例参数。
  const exposed = (key: string) => defaults.some(([field]) => field === key)
  if (exposed('Color') && !appearance.some(f => f.key === 'Color')) register('Color', colorField, item.color)
  const colors = partColorFields(item)
  for (const f of PART_DEFINITIONS[item.kind].colors ?? []) {
    if (colors.includes(f) || exposed(f.key)) add(f.key, f.label, 'color', item.colors?.[f.key])
  }
  if (item.kind === 'label' || item.field || item.submit) add('Text', '文字', 'text')
  if (hasTypography(item)) {
    for (const field of FONT_FIELDS) register(field.key, field, fontValue(item, field))
  }
  for (const target of BIND_TARGETS) {
    const binding = item.motion?.bindings[target.name]
    if (!binding) continue
    const keys = bindingKeys(target.name)
    add(keys.from, target.label + '起点', 'number', binding.from)
    add(keys.to, target.label + '终点', 'number', binding.to)
  }
  if (item.input) {
    add('Input', '输入方式', 'select', item.input.mode, INPUT_MODES)
    add('Output', '输出动作', 'select', item.input.output.name, Object.fromEntries(numericOutputs.map(o => [o.name, o.label])))
    add('InputStart', '起始角度', 'number', item.input.start)
    add('InputEnd', '结束角度', 'number', item.input.end)
    add('InputStep', '步长 %', 'number', +(item.input.step * 100).toFixed(4))
  }
  return fields
}

export function defineComponent(group: ReturnType<typeof groupSelection>, name: string, category: string,
  provides: string[], fields: Property[]) {
  if (!name.trim() || /[\r\n]/.test(name + category)) throw Error('请填写单行组件名称和分类')
  const changes = new Map<string, Entry[]>()
  for (const p of fields.filter(p => p.checked)) {
    if (!p.label.trim() || /[\r\n]/.test(p.label)) throw Error('请填写属性名称')
    const entries = changes.get(p.item.key) ?? []
    entries.push([p.field, p.label.trim(), p.initial])
    changes.set(p.item.key, entries)
  }
  let text = editSection(group.doc, group.key, { ComponentName: name.trim(), Category: category.trim() || '未分类', Provides: provides.join(',') })
  for (const p of [...group.members].reverse()) {
    const entries = changes.get(p.key)
    if (entries) text = editSection({ ...group.doc, text }, p.key, { Expose: JSON.stringify(entries) })
  }
  return layoutDocument(text, group.doc.family)
}

export function instanceFields(doc: LayoutDocument, root: SkinPart) {
  const members = doc.layout.items.filter(p => ancestors(doc.layout.items, p).find(a => a.component)?.key === root.key)
  const fields: Property[] = []
  for (const item of members) {
    const entries = exposures(doc.sections.get(item.key)!)
    if (!entries.length) continue
    const available = properties(doc, item)
    for (const [field, label, initial] of entries) {
      const match = available.find(f => f.field === field)
      if (match) fields.push({ ...match, label, initial })
    }
  }
  return { members, fields }
}

export function overrideFields(doc: LayoutDocument, fields: Property[], value?: string) {
  if (value && /[\r\n]/.test(value)) throw Error('属性值只能使用一行')
  const edits = new Map<string, Record<string, string | null>>()
  for (const p of fields) {
    const patch = edits.get(p.item.key) ?? {}
    patch[p.field] = value === '' && p.optional ? null : value ?? (p.initial || null)
    edits.set(p.item.key, patch)
  }
  let text = doc.text
  for (const p of [...doc.layout.items].reverse()) {
    const patch = edits.get(p.key)
    if (patch) text = editSection({ ...doc, text }, p.key, patch)
  }
  return text
}

export function imageDefault(entries: Entry[], field: ImageField) {
  return artworkStem(entries.find(e => e[0].toLowerCase() === field.toLowerCase())?.[2] ?? '') || undefined
}
