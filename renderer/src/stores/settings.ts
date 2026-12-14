import { defineStore } from 'pinia'
import { ref } from 'vue'
import { host, type SettingsSnapshot } from '@/bridge/host'
import { DEFAULT_SKIN, isSkinId, type SkinId } from '@/skins/registry'

const SKIN_KEY = 'music-player.skin.v1'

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

  const skin = ref(savedSkin())
  const skinSaveFailed = ref(false)

  function selectSkin(id: SkinId): void {
    if (!isSkinId(id)) return
    skin.value = id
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

  return { skin, selectSkin, skinSaveFailed, open, snapshot, loading, error, show, hide, refresh }
})
