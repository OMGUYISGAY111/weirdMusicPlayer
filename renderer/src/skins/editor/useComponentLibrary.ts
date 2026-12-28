import { computed, ref, shallowRef } from 'vue'
import { host, type ComponentPackage } from '@/bridge/host'
import type { FeatureMap } from '@/features/registry'
import type { SkinAssets } from '../external'
import { inspectPackage, makePackage } from './componentPackage'
import { COMPONENT_TEMPLATES, TEMPLATE_STORAGE, readTemplates, type SavedTemplate } from './componentTemplates'

export function useComponentLibrary(entries: () => FeatureMap) {
  const stored = shallowRef<ComponentPackage[]>([])
  const legacy = shallowRef<SavedTemplate[]>([])
  const unavailable = ref(false)
  const loading = ref(false)
  const notice = ref('')
  const native = host.componentsAvailable
  // 下拉框沿用名称作键。显示别名只用于消除重名，不改包的 ID 或原始名称。
  const saved = computed<SavedTemplate[]>(() => {
    const names = new Set([...COMPONENT_TEMPLATES, ...legacy.value].map(t => t.name))
    return [...legacy.value, ...stored.value.map(pack => {
      const { name, category } = pack.manifest
      let alias = name
      for (let i = 2; names.has(alias); i++) alias = name + ' (' + i + ')'
      names.add(alias)
      return { name: alias, category, ini: pack.ini, pack }
    })]
  })

  function writeLegacy(next: SavedTemplate[]) {
    localStorage.setItem(TEMPLATE_STORAGE, JSON.stringify(next))
    legacy.value = next
  }

  async function init() {
    loading.value = true
    const problems: string[] = []
    try {
      try { legacy.value = readTemplates(localStorage.getItem(TEMPLATE_STORAGE)) }
      catch { problems.push('本机模板无法读取，原存档已保留。'); unavailable.value = !native }
      if (!native) return
      const index = await host.listComponents()
      stored.value = index.items
      problems.push(...index.warnings)
      if (!legacy.value.length) return
      const remaining: SavedTemplate[] = []
      for (const old of legacy.value) {
        try {
          // 旧的普通模板可能只引用原皮肤图片，不能从正在编辑的另一款皮肤猜测来源。
          const pack = await makePackage(old, {}, entries())
          const previous = stored.value.find(p => p.manifest.name === old.name && p.ini === old.ini)
          const archive = previous && await host.readComponent(previous.manifest.id)
          if (!archive || JSON.stringify(archive.pictures) !== JSON.stringify(pack.pictures))
            stored.value = [...stored.value, await host.saveComponent(pack)]
        } catch (e) {
          remaining.push(old)
          problems.push(old.name + ' 保留在原存档：' + String(e))
        }
      }
      if (remaining.length !== legacy.value.length) writeLegacy(remaining)
    } catch (e) {
      unavailable.value = true
      problems.push(String(e))
    } finally {
      notice.value = problems.join(' · ')
      loading.value = false
    }
  }
  void init()

  async function install(pack: ComponentPackage, previous?: ComponentPackage) {
    if (!native || loading.value || unavailable.value) throw Error('组件库暂不可写')
    inspectPackage(pack, entries())
    const id = pack.manifest.id
    if (previous && (previous.manifest.id !== id || !previous.revision)) throw Error('要更新的组件不匹配')
    const result = await host.saveComponent(pack, previous?.revision)
    stored.value = previous ? stored.value.map(t => t.manifest.id === id ? result : t) : [...stored.value, result]
    return saved.value.find(t => t.pack?.manifest.id === id)!
  }

  async function saveTemplate(t: SavedTemplate, assets: SkinAssets) {
    if (native) return install(await makePackage(t, assets, entries()))
    if (unavailable.value) throw Error('本机组件不可写')
    writeLegacy([...legacy.value, t])
    return t
  }

  async function remove(t: SavedTemplate) {
    const pack = t.pack
    if (!pack) writeLegacy(legacy.value.filter(old => old !== t))
    else {
      await host.deleteComponent(pack.manifest.id, pack.revision!)
      stored.value = stored.value.filter(old => old.manifest.id !== pack.manifest.id)
    }
  }

  async function load(t: SavedTemplate, assets: SkinAssets) {
    if (!t.pack) return makePackage(t, assets, entries())
    const pack = await host.readComponent(t.pack.manifest.id)
    if (pack.revision !== t.pack.revision) throw Error('组件已在磁盘更改，请重新打开布局编辑器。')
    inspectPackage(pack, entries())
    return pack
  }

  return { saved, loading, unavailable, notice, native, install, saveTemplate, remove, load }
}

export type ComponentLibrary = ReturnType<typeof useComponentLibrary>
