import type { SkinPart } from './layout'

export function parentKey(name?: string) {
  return name ? 'container.' + name.toLowerCase() : undefined
}

export function parentName(parent?: SkinPart) {
  return parent?.key.slice('container.'.length) ?? ''
}

export function allowsOverflow(parent: SkinPart | undefined, kind: SkinPart['kind']) {
  return !!parent?.clip && kind !== 'play'
}

// parent 是规范化的完整区块键，解析阶段排除环与悬空引用。
export function ancestors(items: SkinPart[], item: SkinPart) {
  const path: SkinPart[] = []
  let key = item.parent
  while (key) {
    const owner = items.find(p => p.key === key)!
    path.push(owner)
    key = owner.parent
  }
  return path
}

// 不跟随画布的抽屉可以独立开合，两端都要放得下。
export function partExtent(item: SkinPart, closedGroup?: string) {
  const follows = closedGroup && item.group === closedGroup && !item.openWhen && item.closed
  return {
    width: (follows ? follows.x : Math.max(item.x, item.closed?.x ?? 0)) + item.width,
    height: (follows ? follows.y : Math.max(item.y, item.closed?.y ?? 0)) + item.height,
  }
}

export function canvasBox(items: SkinPart[], item: SkinPart) {
  let { x, y, width, height } = item
  for (const parent of ancestors(items, item)) {
    x += parent.x
    y += parent.y
  }
  return { x, y, width, height }
}

export function groupLayers<T>(rows: T[], part: (row: T) => SkinPart) {
  const groups = new Map<string | undefined, T[]>()
  for (const row of rows) {
    const key = part(row).parent
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  return groups
}
