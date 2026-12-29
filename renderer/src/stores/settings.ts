import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { host, type SettingsSnapshot, type UpdateStatus, type UpdateAction } from '@/bridge/host'
import { isSkinId, useSkinCatalog } from '@/skins/catalog'
import { DEFAULT_SKIN } from '@/skins/registry'
import { variantId } from '@/skins/external'
import type { SkinId } from '@/skins/types'

const SKIN_KEY = 'music-player.skin.v1'
const scaleKey = (id: SkinId) => `music-player.skin-scale.v1.${id}`
export const SKIN_SCALE = { min: 50, max: 200, normal: 100 } as const
const COMPACT_KEY = 'music-player.compact.v1'
const PIN_KEY = 'music-player.desktop-pin.v1'

// 每个布局实例只在初始化时读取偏好，不在不同播放器或预览之间同步运行中的状态。
export function componentPreference(id: SkinId, scope: string) {
  const key = 'music-player.component.v1.' + JSON.stringify([id, scope])
  return {
    read(): unknown {
      try { return JSON.parse(window.localStorage.getItem(key) ?? 'null') }
      catch { return undefined }
    },
    save(value: object) {
      try { window.localStorage.setItem(key, JSON.stringify(value)) }
      catch { /* 无法写入时仍保留本次操作。 */ }
    },
  }
}

const cssKey = 'music-player.skin-css.v1'
function cssEnabled() {
  try { return window.localStorage.getItem(cssKey) !== 'off' }
  catch { return true }
}

function savedScale(id: SkinId): number {
  try {
    const value = Number(window.localStorage.getItem(scaleKey(id)))
    if (Number.isInteger(value) && value >= 1 && value <= SKIN_SCALE.max) return value
  } catch { /* 存储不可用时使用原始大小。 */ }
  return SKIN_SCALE.normal
}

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
  const update = ref<UpdateStatus | null>(null)
  const autoCheck = ref(false)
  const updateNotice = computed(() => !!update.value?.target && update.value.phase !== 'downloading')
  const checkKey = 'music-player.auto-check.v1'
  let timer: number | undefined
  let querying = false
  async function playerUpdate(action: UpdateAction = 'status') {
    if (querying) return
    querying = true
    window.clearTimeout(timer)
    try {
      const next = await host.playerUpdate(action)
      if (!next) return
      update.value = next
      if (next.phase === 'checking' || next.phase === 'downloading')
        timer = window.setTimeout(() => void playerUpdate(), 500)
    } finally { querying = false }
  }
  async function initUpdates() {
    await playerUpdate()
    if (!update.value) return
    autoCheck.value = !update.value.portable
    try {
      const saved = window.localStorage.getItem(checkKey)
      if (saved !== null) autoCheck.value = saved === '1'
    } catch { /* 使用版本默认值 */ }
    if (autoCheck.value && update.value.phase === 'idle') await playerUpdate('check')
  }
  function toggleAutoCheck() {
    autoCheck.value = !autoCheck.value
    try { window.localStorage.setItem(checkKey, autoCheck.value ? '1' : '0') }
    catch { /* 仅当前会话生效 */ }
  }
  const open = ref(false)
  const snapshot = ref<SettingsSnapshot | null>(null)
  const loading = ref(false)
  const error = ref('')

  const catalog = useSkinCatalog()
  const skinCss = ref(cssEnabled())
  function toggleSkinCss() {
    skinCss.value = !skinCss.value
    try { window.localStorage.setItem(cssKey, skinCss.value ? 'on' : 'off') }
    catch { /* 存储不可用时本次切换仍生效。 */ }
  }
  const selectedSkinId = ref(savedSkin())
  // 目录迟到或皮肤暂时移除时只回退视图，不改写用户偏好。
  const mainSkin = computed(() => catalog.resolveSkin(selectedSkinId.value))
  const variant = ref<SkinId>()
  const selectedSkin = computed(() => {
    const child = variant.value && catalog.getSkin(variant.value)
    return child?.kind === 'external' && child.family?.root === mainSkin.value.id ? child : mainSkin.value
  })
  watch(selectedSkin, skin => {
    if (skin.id !== variant.value) variant.value = undefined
  }, { flush: 'sync' })

  // 横拖只覆盖显示，不改变轮播起点、已选子皮肤或本机偏好。
  const desktopPreviewId = ref<SkinId>()
  const activeSkin = computed(() =>
    (desktopPreviewId.value && catalog.getSkin(desktopPreviewId.value)) || selectedSkin.value)

  function switchSkin(key: string) {
    const main = mainSkin.value
    if (main.kind !== 'external' || !main.family?.options.some(o => o.value === key)) return
    const id = variantId(main.id, key)
    variant.value = id === main.id ? undefined : id
  }
  const skinSaveFailed = ref(false)
  const scales = ref(new Map<SkinId, number>())
  const scaleSaveFailed = ref(false)
  // 屏幕限制只影响本次显示，切换显示器或退出桌面不改写皮肤偏好。
  const desktopScaleLimit = ref<number>(SKIN_SCALE.max)
  const scaleMax = computed(() => desktop.value ? desktopScaleLimit.value : SKIN_SCALE.max)
  const scaleMin = computed(() => scaleMax.value <= SKIN_SCALE.min ? Math.max(1, Math.floor(scaleMax.value / 2)) : SKIN_SCALE.min)
  const skinScale = computed(() => {
    const id = activeSkin.value.id
    return Math.min(scaleMax.value, Math.max(scaleMin.value, scales.value.get(id) ?? savedScale(id)))
  })
  const skinFactor = computed(() => skinScale.value / SKIN_SCALE.normal)

  function setSkinScale(percent: number): void {
    if (!Number.isFinite(percent)) return
    const value = Math.max(scaleMin.value, Math.min(scaleMax.value, Math.round(percent)))
    if (value === skinScale.value && !scaleSaveFailed.value) return
    const id = activeSkin.value.id
    scales.value.set(id, value)
    try {
      window.localStorage.setItem(scaleKey(id), String(value))
      scaleSaveFailed.value = false
    } catch { scaleSaveFailed.value = true }
  }

  const compact = ref(savedCompact())
  // 桌面外壳只在已连接的宿主会话内生效，不覆盖原来的完整 / 紧凑偏好。
  const desktop = ref(false)
  const pinned = ref(false)
  // 关闭置顶桌面时下次自动恢复，主动退出桌面时只记住图钉。
  function restoreDesktop(): void {
    if (!host.desktopAvailable) return
    try {
      const pin = window.localStorage.getItem(PIN_KEY)
      pinned.value = pin === 'active' || pin === 'remembered'
      setDesktop(pin === 'active')
    } catch { /* 存储不可用时保持普通窗口。 */ }
  }

  watch([desktop, pinned], ([active, pin]) => {
    try {
      if (pin) window.localStorage.setItem(PIN_KEY, active ? 'active' : 'remembered')
      else window.localStorage.removeItem(PIN_KEY)
    } catch { /* 无法写入时仍允许本次置顶。 */ }
  })

  const playerOnly = computed(() => compact.value || desktop.value)
  const canToggleCompact = computed(() => !desktop.value)

  function setDesktop(enabled: boolean): void {
    desktop.value = enabled && host.desktopAvailable
  }

  function toggleCompact(): void {
    if (!canToggleCompact.value) return
    compact.value = !compact.value
    try { window.localStorage.setItem(COMPACT_KEY, compact.value ? '1' : '0') }
    catch { /* 存储不可用时，仍可在当前窗口切换。 */ }
  }

  function selectSkin(id: SkinId): void {
    const skin = catalog.getSkin(id)
    if (!skin) return
    const root = skin.kind === 'external' ? skin.family?.root ?? id : id
    selectedSkinId.value = root
    variant.value = id !== root ? id : undefined
    try {
      window.localStorage.setItem(SKIN_KEY, root)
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

  return { skinCss, toggleSkinCss, selectedSkinId, mainSkin, selectedSkin, desktopPreviewId, activeSkin, selectSkin, switchSkin, skinSaveFailed, compact, canToggleCompact, toggleCompact, playerOnly,
    desktopScaleLimit, scaleMin, scaleMax, skinScale, skinFactor, setSkinScale, scaleSaveFailed,
    desktop, pinned, setDesktop, restoreDesktop,
    update, updateNotice, autoCheck, toggleAutoCheck, playerUpdate, initUpdates,
    open, snapshot, loading, error, show, hide, refresh }
})
