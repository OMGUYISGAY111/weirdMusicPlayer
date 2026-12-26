import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'
import { host } from '@/bridge/host'
import { ASSET_KEYS, externalSkinId, parseSkinFolders, type SkinAssets } from './external'
import { DEFAULT_SKIN, isBuiltinSkinId, PLAYER_SKINS } from './registry'
import type { BuiltinSkin, BuiltinSkinId, ExternalSkinDefinition, ExternalSkinId, Skin, SkinId } from './types'

const builtins = new Map<BuiltinSkinId, BuiltinSkin>()
for (const id of Object.keys(PLAYER_SKINS) as BuiltinSkinId[]) {
  builtins.set(id, { kind: 'builtin', id, ...PLAYER_SKINS[id] })
}

function isExternalSkinId(value: unknown): value is ExternalSkinId {
  return typeof value === 'string' && /^external:[^\s:]+$/.test(value)
}

/** 存档只检查标识格式。目录尚未加载时，合法的外部偏好仍然有效。 */
export function isSkinId(value: unknown): value is SkinId {
  return isBuiltinSkinId(value) || (isExternalSkinId(value) && !value.includes('/'))
}

export const useSkinCatalog = defineStore('skinCatalog', () => {
  // 整批替换，避免深层代理 Vue 组件和暴露半份扫描结果。
  const index = shallowRef<ReadonlyMap<SkinId, Skin>>(builtins)
  const ready = computed(() => index.value !== builtins)
  const scanning = ref(false)
  const preview = ref(false)
  const switchingPreview = ref(false)
  const messages = ref<string[]>([])
  const skins = computed<readonly Skin[]>(() => [...index.value.values()].filter(s =>
    s.kind === 'builtin' || !s.family || s.id === s.family.root))
  const getSkin = (id: SkinId) => index.value.get(id)
  const hasSkin = (id: SkinId) => index.value.has(id)
  const resolveSkin = (id: SkinId = DEFAULT_SKIN) => getSkin(id) ?? getSkin(DEFAULT_SKIN)!

  let revision = 0
  async function refresh(load: () => Promise<readonly ExternalSkinDefinition[]>): Promise<void> {
    const request = ++revision
    const definitions = await load()
    if (request !== revision) return
    const next = new Map<SkinId, Skin>(builtins)
    for (const { id, label, desktopWidth: width, base, assets, colors, layout, css, source, family } of definitions) {
      const template = builtins.get(base)
      const desktopWidth = layout?.width ?? width ?? template?.desktopWidth ?? 0
      if (!isExternalSkinId(id) || !template || typeof label !== 'string' || !label.trim()
        || !Number.isFinite(desktopWidth) || desktopWidth <= 0) {
        throw new Error(`无效的皮肤定义：${id}`)
      }
      if (next.has(id)) throw new Error(`重复的皮肤标识：${id}`)
      const skin: Skin = { kind: 'external', id, label, desktopWidth, base: template, assets, colors, layout, css, source, family }
      // 其他文件夹保存时，不重新解码当前皮肤或关闭正在使用的面板。
      const old = getSkin(id)
      if (old?.kind === 'external' && JSON.stringify(old.assets) === JSON.stringify(assets)) {
        skin.assets = old.assets
        if (JSON.stringify(old.layout) === JSON.stringify(layout)) skin.layout = old.layout
        if (old.source?.folder === source?.folder && old.source?.css === source?.css && old.source?.ini === source?.ini
          && JSON.stringify(old.family) === JSON.stringify(family) && old.css === css && old.base === template && old.label === label && old.desktopWidth === desktopWidth
          && JSON.stringify(old.colors) === JSON.stringify(colors) && skin.layout === old.layout) {
          next.set(id, old)
          continue
        }
      }
      next.set(id, skin)
    }
    index.value = next
  }

  async function scan(): Promise<void> {
    if (!host.skinsAvailable || scanning.value) return
    scanning.value = true
    try {
      await refresh(async () => {
        const { definitions, issues } = parseSkinFolders(await host.listSkins(ASSET_KEYS), preview.value ? getSkin : undefined)
        messages.value = issues
        return definitions
      })
    } catch (error) {
      messages.value = [error instanceof Error ? error.message : String(error)]
    } finally {
      scanning.value = false
    }
  }

  async function saveDraft(skin: Skin, folder: string, key: 'ini' | 'css', text: string, images: SkinAssets = {}) {
    const name = skin.kind === 'builtin' ? folder.trim() : folder
    const id = skin.kind === 'builtin' ? externalSkinId(name) : skin.id
    if (skin.kind === 'builtin' && hasSkin(id)) return { error: '该标识已被使用，请换一个名称。' }
    const original = skin.kind === 'external' ? skin.source?.[key] ?? '' : ''
    const edits = ASSET_KEYS.filter(k => images[k]).map(k => ({
      Key: k, Original: skin.kind === 'external' ? skin.assets?.[k] ?? '' : '', Data: images[k],
    }))
    const error = key === 'ini'
      ? await host.saveSkinLayout(name, skin.kind === 'builtin', original, text, edits.length ? JSON.stringify(edits) : undefined)
      : await host.saveSkinCss(name, skin.kind === 'builtin' ? skin.id : '', original, text)
    if (error) return { error }
    await scan()
    const updated = getSkin(id)
    if (updated?.kind !== 'external' || updated.source?.folder !== name || updated.source[key] !== text ||
        edits.some(edit => !updated.assets?.[edit.Key]))
      return { error: '文件已写入，目录暂未更新，请返回设置刷新皮肤。' }
    return { id }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  function scheduleScan() {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (scanning.value) scheduleScan()
      else void scan()
    }, 350)
  }
  function stopListening() {
    clearTimeout(timer)
    window.removeEventListener('skins-changed', scheduleScan)
  }
  async function togglePreview() {
    if (switchingPreview.value) return
    switchingPreview.value = true
    try {
      const enabled = !preview.value
      if (!await host.setSkinPreview(enabled)) {
        messages.value = ['无法切换制作模式，请检查皮肤目录或手动刷新。']
        return
      }
      preview.value = enabled
      if (enabled) {
        window.addEventListener('skins-changed', scheduleScan)
        scheduleScan()
      } else stopListening()
    } finally { switchingPreview.value = false }
  }
  onScopeDispose(() => {
    if (preview.value) {
      stopListening()
      void host.setSkinPreview(false)
    }
  })
  return { skins, ready, getSkin, hasSkin, resolveSkin, refresh, scan, scanning, messages,
    preview, switchingPreview, togglePreview, saveDraft }
})
