import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { host, type SettingsSnapshot } from '@/bridge/host'
import { isSkinId, useSkinCatalog } from '@/skins/catalog'
import { DEFAULT_SKIN } from '@/skins/registry'
import type { SkinId } from '@/skins/types'

const SKIN_KEY = 'music-player.skin.v1'
const COMPACT_KEY = 'music-player.compact.v1'

function savedCompact(): boolean {
  try { return window.localStorage.getItem(COMPACT_KEY) === '1' }
  catch { return false }
}

function savedSkin(): SkinId {
  try {
    const key = window.localStorage.getItem(SKIN_KEY)
    if (isSkinId(key)) return key
  } catch { /* 站点存储不可用时仍可在本次运行中换肤。 */ }
  return DEFAULT_SKIN
}

/**
 * 设置面板的共享状态。皮肤是独立的本地偏好，不随宿主设置刷新。
 * 表单编辑和保存逻辑留在 SettingsDialog.vue，这里不掺 UI 细节，
 * 以后要加更多设置分区时只需要复用 refresh()。
 */
export const useSettingsStore = defineStore('settings', () => {
  const open = ref(false)
  const snapshot = ref<SettingsSnapshot | null>(null)
  const loading = ref(false)
  const error = ref('')

  const catalog = useSkinCatalog()
  const selectedSkinId = ref(savedSkin())
  // 目录迟到或皮肤暂时移除时只回退视图，不改写用户偏好。
  const activeSkin = computed(() => catalog.resolveSkin(selectedSkinId.value))
  const skinSaveFailed = ref(false)
  const compact = ref(savedCompact())
  // 桌面外壳只在已连接的宿主会话内生效，不覆盖原来的完整 / 紧凑偏好。
  const desktop = ref(false)
  const pinned = ref(false)
  const playerOnly = computed(() => compact.value || desktop.value)
  const canToggleCompact = computed(() => !desktop.value)

  function setDesktop(enabled: boolean): void {
    desktop.value = enabled && host.desktopAvailable
    if (!desktop.value) pinned.value = false
  }

  function toggleCompact(): void {
    if (!canToggleCompact.value) return
    compact.value = !compact.value
    try { window.localStorage.setItem(COMPACT_KEY, compact.value ? '1' : '0') }
    catch { /* 存储不可用时，仍可在当前窗口切换。 */ }
  }

  function selectSkin(id: SkinId): void {
    if (!catalog.hasSkin(id)) return
    selectedSkinId.value = id
    try {
      window.localStorage.setItem(SKIN_KEY, id)
      skinSaveFailed.value = false
    } catch {
      skinSaveFailed.value = true
    }
  }

  async function refresh(): Promise<void> {
    loading.value = true
    try {
      snapshot.value = await host.getSettings()
      error.value = ''
    } catch (issue) {
      error.value = issue instanceof Error ? issue.message : String(issue)
    } finally {
      loading.value = false
    }
  }

  async function show(): Promise<void> {
    open.value = true
    await refresh()
  }

  function hide(): void {
    open.value = false
  }

  return { selectedSkinId, activeSkin, selectSkin, skinSaveFailed, compact, canToggleCompact, toggleCompact, playerOnly,
    desktop, pinned, setDesktop,
    open, snapshot, loading, error, show, hide, refresh }
})
