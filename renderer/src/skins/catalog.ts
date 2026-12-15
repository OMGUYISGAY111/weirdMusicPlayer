import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { host } from '@/bridge/host'
import { ASSET_KEYS, parseSkinFolders } from './external'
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
  return isBuiltinSkinId(value) || isExternalSkinId(value)
}

export const useSkinCatalog = defineStore('skinCatalog', () => {
  // 整批替换，避免深层代理 Vue 组件和暴露半份扫描结果。
  const index = shallowRef<ReadonlyMap<SkinId, Skin>>(builtins)
  const ready = computed(() => index.value !== builtins)
  const scanning = ref(false)
  const messages = ref<string[]>([])
  const skins = computed<readonly Skin[]>(() => [...index.value.values()])
  const getSkin = (id: SkinId) => index.value.get(id)
  const hasSkin = (id: SkinId) => index.value.has(id)
  const resolveSkin = (id: SkinId = DEFAULT_SKIN) => getSkin(id) ?? getSkin(DEFAULT_SKIN)!

  let revision = 0
  async function refresh(load: () => Promise<readonly ExternalSkinDefinition[]>): Promise<void> {
    const request = ++revision
    const definitions = await load()
    if (request !== revision) return
    const next = new Map<SkinId, Skin>(builtins)
    for (const { id, label, desktopWidth: width, base, assets, colors, layout } of definitions) {
      const template = builtins.get(base)
      const desktopWidth = layout?.width ?? width ?? template?.desktopWidth ?? 0
      if (!isExternalSkinId(id) || !template || typeof label !== 'string' || !label.trim()
        || !Number.isFinite(desktopWidth) || desktopWidth <= 0) {
        throw new Error(`无效的皮肤定义：${id}`)
      }
      if (next.has(id)) throw new Error(`重复的皮肤标识：${id}`)
      next.set(id, { kind: 'external', id, label, desktopWidth, base: template, assets, colors, layout })
    }
    index.value = next
  }

  async function scan(): Promise<void> {
    if (!host.skinsAvailable || scanning.value) return
    scanning.value = true
    try {
      await refresh(async () => {
        const { definitions, issues } = parseSkinFolders(await host.listSkins(ASSET_KEYS))
        messages.value = issues
        return definitions
      })
    } catch (error) {
      messages.value = [error instanceof Error ? error.message : String(error)]
    } finally {
      scanning.value = false
    }
  }

  return { skins, ready, getSkin, hasSkin, resolveSkin, refresh, scan, scanning, messages }
})
