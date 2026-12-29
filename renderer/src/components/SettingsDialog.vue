<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { edges, useSettingsWindow } from './useSettingsWindow'
import SkinCarousel from './SkinCarousel.vue'
import SkinScale from './SkinScale.vue'
import SkinCssEditor from './SkinCssEditor.vue'
import SkinLayoutEditor from './SkinLayoutEditor.vue'
import type { Skin } from '@/skins/types'
import { host, type CookieFileStatus, type DataDirectoryInfo, type SettingsSnapshot } from '@/bridge/host'
import { useSkinCatalog } from '@/skins/catalog'
import { useSettingsStore } from '@/stores/settings'

/**
 * 设置面板（对话框）：YouTube 登录（Cookie）+ 数据目录。
 *
 * 数据流：SettingsDialog -> host.getSettings() -> settings.json + 环境变量回退。
 * 保存走 host.saveSettings()，宿主校验 Cookie 文件、写 settings.json 并返回新快照，
 * 因此这里不需要自己判断优先级，也不会出现界面显示和实际生效不一致。
 *
 * 数据目录改的是「下次启动用哪个目录」：CEF 的 profile 路径在进程启动时固定，
 * 所以宿主只负责写 userdata.txt，重启播放器后才生效。
 */

type LoginMode = 'none' | 'file' | 'browser'
type MessageKind = 'ok' | 'warn' | 'error'

const MODES = [
  { key: 'none', label: '不配置' },
  { key: 'file', label: 'Cookie 文件' },
  { key: 'browser', label: '浏览器' },
] as const

const BROWSERS = ['edge', 'chrome', 'firefox', 'brave', 'vivaldi', 'opera', 'chromium']

const settings = useSettingsStore()
const update = computed(() => settings.update)
const catalog = useSkinCatalog()
const editing = shallowRef<Skin>()
const editor = ref<{ requestClose(): void }>()
const editButton = ref<HTMLButtonElement>()
const layoutButton = ref<HTMLButtonElement>()
const editingLayout = ref(false)
function openEditor(layout: boolean) {
  editingLayout.value = layout
  editing.value = settings.activeSkin
}
function endEdit() {
  editing.value = undefined
  void nextTick(() => (editingLayout.value ? layoutButton : editButton).value?.focus())
}
const folderError = ref(false)
async function openSkinFolder() {
  folderError.value = !await host.openSkinFolder()
}
const snapshot = computed(() => settings.snapshot)
const inHost = computed(() => snapshot.value?.inHost === true)

const mode = ref<LoginMode>('none')
const filePath = ref('')
const browser = ref('')
const mirrorToEnvironment = ref(false)
const saving = ref(false)
const message = ref('')
const messageKind = ref<MessageKind>('ok')
const preview = ref<CookieFileStatus | null>(null)
const card = ref<HTMLElement | null>(null)
const { windowStyle, begin, move, finish, cancel, reset } = useSettingsWindow(card)
let previousFocus: HTMLElement | null = null

/** 数据目录区块的状态 */
const dataDir = ref<DataDirectoryInfo | null>(null)
const choosingDir = ref(false)
const dirMessage = ref('')
const dirMessageKind = ref<MessageKind>('ok')

/** 下载区块的状态（目录本身存在 settings.json 里，读的是 snapshot.download） */
const pickingDownload = ref(false)
const downloadMessage = ref('')
const downloadMessageKind = ref<MessageKind>('ok')

function setDownloadMessage(kind: MessageKind, text: string): void {
  downloadMessageKind.value = kind
  downloadMessage.value = text
}

/** 在资源管理器里打开下载目录（不存在时宿主会先建出来） */
async function openDownloadFolder(): Promise<void> {
  downloadMessage.value = ''
  await host.openDownloadFolder()
}

/** 选一个文件夹当下载目录：宿主选完即保存，下一次下载就生效 */
async function chooseDownloadFolder(): Promise<void> {
  if (pickingDownload.value || !inHost.value) return
  pickingDownload.value = true
  downloadMessage.value = ''
  try {
    const result = await host.pickDownloadFolder()
    if (!result.ok) {
      setDownloadMessage('error', result.error || '选择下载目录失败')
      return
    }
    if (result.canceled) return
    await settings.refresh()
    setDownloadMessage('ok', `下载目录已改到 ${result.dir}`)
  } finally {
    pickingDownload.value = false
  }
}

/** 回到默认下载目录（数据目录下的 downloads） */
async function useDefaultDownloadFolder(): Promise<void> {
  if (pickingDownload.value || !inHost.value) return
  pickingDownload.value = true
  downloadMessage.value = ''
  try {
    const result = await host.setDownloadFolder('')
    if (!result.ok) {
      setDownloadMessage('error', result.error || '改回默认下载目录失败')
      return
    }
    await settings.refresh()
    setDownloadMessage('ok', `已回到默认下载目录 ${result.dir}`)
  } finally {
    pickingDownload.value = false
  }
}

async function loadDataDirectory(): Promise<void> {
  dataDir.value = await host.getDataDirectory()
}

function setDirMessage(kind: MessageKind, text: string): void {
  dirMessageKind.value = kind
  dirMessage.value = text
}

/** 在资源管理器里打开当前数据目录 */
async function openDataFolder(): Promise<void> {
  dirMessage.value = ''
  await host.openUserDataFolder()
}

/** 让宿主弹文件夹选择框换目录：只写 userdata.txt，重启播放器后才生效 */
async function changeDataDirectory(): Promise<void> {
  if (choosingDir.value || !inHost.value) return
  choosingDir.value = true
  dirMessage.value = ''
  try {
    const result = await host.chooseDataDirectory()
    if (!result.ok) {
      setDirMessage('error', result.error || '更换数据目录失败')
      return
    }
    if (result.canceled) return
    await loadDataDirectory()
    if (result.warning) {
      setDirMessage('warn', result.warning)
      return
    }
    setDirMessage('ok', `已记下 ${result.dir}，重启播放器后生效。`)
  } finally {
    choosingDir.value = false
  }
}

/** 打开 / 保存后把宿主的快照灌进表单 */
function fillFrom(data: SettingsSnapshot | null): void {
  if (!data) return
  const savedFile = data.ui.youtubeCookiesFile.trim()
  const savedBrowser = data.ui.youtubeCookiesBrowser.trim()
  mode.value = savedFile ? 'file' : savedBrowser ? 'browser' : 'none'
  filePath.value = savedFile
  browser.value = savedBrowser
  preview.value = data.cookieFile.path ? data.cookieFile : null
}

watch(snapshot, (value) => fillFrom(value), { immediate: true })

const effectiveLabel = computed(() => {
  const effective = snapshot.value?.effective
  if (!effective) return '读取中…'
  const source = effective.source || '设置'
  if (effective.mode === 'file') return `Cookie 文件 · ${effective.youtubeCookiesFile}（来自${source}）`
  if (effective.mode === 'browser') return `浏览器 · ${effective.youtubeCookiesBrowser}（来自${source}）`
  return '未配置，YouTube 会按未登录状态请求'
})

/** 环境变量里另配了值：设置面板会覆盖它，所以要明说 */
const environmentNote = computed(() => {
  const environment = snapshot.value?.environment
  if (!environment) return ''
  const savedFile = snapshot.value?.ui.youtubeCookiesFile ?? ''
  const savedBrowser = snapshot.value?.ui.youtubeCookiesBrowser ?? ''
  if (environment.youtubeCookiesFile && environment.youtubeCookiesFile === savedFile) {
    return '用户环境变量已指向同一个文件，命令行工具可以直接使用。'
  }
  if (environment.youtubeCookiesFile && environment.youtubeCookiesFile !== savedFile) {
    return `环境变量 MUSICPLAYER_YOUTUBE_COOKIES 也指向 ${environment.youtubeCookiesFile}，选择 Cookie 文件后以设置为准。`
  }
  if (environment.youtubeCookiesBrowser && !environment.youtubeCookiesFile && !savedBrowser) {
    return `环境变量 MUSICPLAYER_YOUTUBE_COOKIES_BROWSER = ${environment.youtubeCookiesBrowser}，在设置里选浏览器会覆盖它。`
  }
  return ''
})

const previewState = computed(() => {
  const info = preview.value
  if (!info || !info.path) return null
  const ok = info.exists && info.netscape
  const title = !info.exists ? '找不到文件' : info.netscape ? '文件可用' : '不是 Netscape 格式'
  const detail = info.exists ? `${formatSize(info.size)}${info.modified ? ` · 修改于 ${info.modified}` : ''}` : ''
  return { ok, exists: info.exists, title, detail, note: info.note }
})

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function setMessage(kind: MessageKind, text: string): void {
  messageKind.value = kind
  message.value = text
}

/** 让宿主体检当前输入框里的路径；不保存 */
async function inspect(): Promise<void> {
  const path = filePath.value.trim()
  if (!path) {
    preview.value = null
    return
  }
  preview.value = await host.checkCookiesFile(path)
}

async function pick(): Promise<void> {
  if (saving.value) return
  const result = await host.pickYouTubeCookiesFile()
  if (!result.ok) {
    setMessage('error', result.error || '打开文件选择框失败')
    return
  }
  if (!result.path) return // 用户取消
  mode.value = 'file'
  filePath.value = result.path
  message.value = ''
  await inspect()
}

function clearFile(): void {
  filePath.value = ''
  preview.value = null
  message.value = ''
}

async function save(): Promise<void> {
  if (saving.value || !inHost.value) return
  saving.value = true
  message.value = ''
  try {
    const result = await host.saveSettings({
      youtubeCookiesFile: mode.value === 'file' ? filePath.value.trim() : '',
      youtubeCookiesBrowser: mode.value === 'browser' ? browser.value.trim() : '',
      persistToUserEnvironment: mirrorToEnvironment.value,
    })
    if (!result.ok) {
      setMessage('error', result.error || '保存失败')
      return
    }
    setMessage(result.warning ? 'warn' : 'ok', result.warning || '已保存，下一次解析 YouTube 立即生效，不用重启。')
    await settings.refresh()
  } finally {
    saving.value = false
  }
}

function close(): void {
  if (editing.value) return editor.value?.requestClose()
  settings.hide()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  if (!cancel()) close()
}

onMounted(() => {
  previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  window.addEventListener('keydown', onKeydown)
  void loadDataDirectory()
  void nextTick(() => card.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  previousFocus?.focus()
})
</script>

<template>
  <Teleport to="body">
    <div class="settings-layer" :class="{ 'desktop-preview': settings.desktop && !editing }" @pointerdown.self="close">
      <component :is="editingLayout ? SkinLayoutEditor : SkinCssEditor" v-if="editing" :key="editing.id" ref="editor"
        :skin="editing" @edit="editing = $event" @close="endEdit" />
      <section
        v-else
        ref="card" :style="windowStyle"
        @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish"
        class="settings-card" data-desktop-dialog :data-skin-preview="settings.desktop ? '' : undefined"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        tabindex="-1"
      >
        <header class="settings-head" title="拖动移动设置窗口，双击恢复默认大小和位置"
          @pointerdown="begin($event, 'move')" @dblclick="reset">
          <div>
            <h2 id="settings-title">设置</h2>
            <p>Cookie 改完立即生效；数据目录要重启播放器才生效。</p>
          </div>
          <button type="button" class="settings-close" aria-label="关闭设置" title="关闭设置" @click="close">✕</button>
        </header>

        <div class="settings-body">
          <section v-if="update" class="settings-section player-update">
            <div class="version-line">
              <h3>软件更新 · v{{ update.version }} {{ update.portable ? '便携版' : '安装版' }}</h3>
              <label><input type="checkbox" :checked="settings.autoCheck" @change="settings.toggleAutoCheck" /> 启动时检查更新</label>
            </div>
            <div class="version-line">
              <p class="settings-hint" role="status">
                <template v-if="update.phase === 'checking'">正在检查新版本…</template>
                <template v-else-if="update.phase === 'current'">已是最新版本</template>
                <template v-else-if="update.phase === 'available'">发现 v{{ update.target }} · 完整包 {{ (update.size / 1048576).toFixed(1) }} MiB，优先增量下载</template>
                <template v-else-if="update.phase === 'downloading'">正在下载并校验 v{{ update.target }} · {{ update.percent }}%</template>
                <template v-else-if="update.phase === 'ready'">v{{ update.target }} 已就绪，下次启动时自动安装。</template>
                <template v-else-if="update.phase === 'restarting'">正在重启…</template>
                <template v-else>检查更新不会打断播放</template>
              </p>
              <button v-if="update.phase === 'available'" @click="settings.playerUpdate('download')">下载更新</button>
              <template v-else-if="update.phase === 'ready'">
                <button @click="close">下次启动更新</button>
                <button @click="settings.playerUpdate('restart')">立即重启更新</button>
              </template>
              <button v-else-if="update.phase === 'idle' || update.phase === 'current'" @click="settings.playerUpdate('check')">检查更新</button>
            </div>
            <progress v-if="update.phase === 'downloading'" :value="update.percent" max="100" aria-label="更新进度"></progress>
            <details v-if="update.notes"><summary>更新内容</summary><p class="settings-hint">{{ update.notes }}</p></details>
            <p v-if="update.error" class="settings-hint" role="status">{{ update.error }}</p>
          </section>
          <section class="settings-section">
            <SkinCarousel />
            <label v-if="settings.activeSkin.kind === 'external' && settings.activeSkin.family && settings.activeSkin.family.options.length > 1"
              class="field-row">子皮肤
              <select aria-label="子皮肤" :value="settings.activeSkin.family.current"
                @change="settings.switchSkin(($event.target as HTMLSelectElement).value)">
                <option v-for="target in settings.activeSkin.family.options" :key="target.value" :value="target.value">{{ target.label }}</option>
              </select>
              <span class="settings-hint">编辑当前选择，重启后使用主皮肤。</span>
            </label>
            <p v-if="settings.skinSaveFailed" class="settings-banner warn" role="status">无法保存皮肤，本次运行仍可使用。</p>
            <SkinScale input-id="skin-scale" />
            <p v-if="!settings.scaleSaveFailed" class="settings-hint">也可拖动播放器左右边缘。每款皮肤单独记忆比例，空间不足时自动适应。</p>
            <div class="field-row">
              <button ref="layoutButton" type="button" class="edit-layout" @click="openEditor(true)">编辑布局</button>
              <button ref="editButton" type="button" class="edit-css" @click="openEditor(false)">编辑皮肤 CSS</button>
              <span class="settings-hint">拖动控件、调整尺寸、添加动效</span>
            </div>
            <template v-if="host.skinsAvailable">
              <div class="field-row">
                <button type="button" @click="openSkinFolder">打开皮肤目录</button>
                <button type="button" class="refresh-skins" :disabled="catalog.scanning" @click="catalog.scan">
                  {{ catalog.scanning ? '扫描中…' : '刷新皮肤' }}
                </button>
              </div>
              <label class="settings-check">
                <input type="checkbox" :checked="settings.skinCss" @change="settings.toggleSkinCss" />
                <span>启用外部皮肤的自定义 CSS</span>
              </label>
              <label class="settings-check">
                <input class="skin-preview" type="checkbox" :checked="catalog.preview" :disabled="catalog.switchingPreview"
                  @change="catalog.togglePreview" />
                <span>制作模式 · 保存 skin.ini、skin.css 或 PNG/GIF 后自动刷新</span>
              </label>
              <p class="settings-hint">{{ catalog.preview
                ? '关闭设置后仍会自动刷新，重启播放器后关闭。配置提示显示在这里。'
                : '每款皮肤建一个子文件夹，放入 PNG/GIF、skin.ini 或 skin.css 后刷新。在 [Window] 里设置画布宽高可自定义布局。' }}</p>
              <p v-if="folderError" class="settings-banner warn" role="alert">无法打开皮肤目录。</p>
              <p v-if="settings.selectedSkinId !== settings.mainSkin.id && !catalog.scanning" class="settings-banner warn">
                已选皮肤暂不可用，正在使用默认皮肤。恢复文件后刷新即可。
              </p>
              <div v-if="catalog.messages.length" class="settings-banner warn skin-issues" role="status">
                <div v-for="(issue, index) in catalog.messages" :key="index">{{ issue }}</div>
              </div>
            </template>
          </section>

          <p v-if="!snapshot" class="settings-state" role="status">{{ settings.loading ? '正在读取设置…' : '读取设置失败' }}</p>
          <template v-else>
            <p v-if="!inHost" class="settings-banner warn">浏览器预览模式仅支持保存播放器皮肤。</p>
            <p v-if="snapshot.loadWarning" class="settings-banner warn">{{ snapshot.loadWarning }}</p>
            <p v-if="settings.error" class="settings-banner error">{{ settings.error }}</p>

            <section class="settings-section">
              <h3>数据目录</h3>
              <p class="settings-hint">
                用于存储播放列表、CEF 缓存、诊断日志和 <code>settings.json</code>。
              </p>

              <p class="settings-effective">
                当前：<code>{{ dataDir?.current || '读取中…' }}</code>
                <span v-if="dataDir?.source">来源：{{ dataDir.source }}</span>
              </p>

              <p v-if="dataDir?.overriddenBy" class="settings-banner warn">
                当前目录由 {{ dataDir.overriddenBy }} 指定，优先级最高；在下面改了也不会生效，请先去掉那个参数/变量。
              </p>

              <div class="field-row">
                <button type="button" :disabled="!inHost" @click="openDataFolder">打开目录</button>
                <button type="button" :disabled="!inHost || choosingDir" @click="changeDataDirectory">
                  {{ choosingDir ? '选择中…' : '更改…' }}
                </button>
              </div>

              <!-- （需要重启播放器是因为CEF 的缓存目录在启动时就定死了） -->
              <p class="settings-hint">
                改完需要<strong>重启播放器</strong>才生效。
                选择结果记在 <code>{{ dataDir?.configPath || 'userdata.txt' }}</code>，删掉这个文件就回到默认位置。
              </p>

              <p v-if="dirMessage" class="dir-note" :class="dirMessageKind" role="status">{{ dirMessage }}</p>
            </section>

            <section class="settings-section">
              <h3>下载</h3>
              <!-- 播放条最右边「更多」里的「下载这首曲子」把音频保存到这里（宿主重新解析音轨、原样保存，不转码）。 -->
              <p class="settings-hint">
                文件名是「歌手 - 标题」；格式由站点决定（B站 m4a、YouTube webm）。
              </p>

              <p class="settings-effective">
                当前：<code>{{ snapshot.download?.directory || '读取中…' }}</code>
                <span>{{ snapshot.download?.isDefault ? '（默认：数据目录下的 downloads）' : '（自定义）' }}</span>
              </p>

              <div class="field-row">
                <button type="button" :disabled="!inHost" @click="openDownloadFolder">打开文件夹</button>
                <button type="button" :disabled="!inHost || pickingDownload" @click="chooseDownloadFolder">
                  {{ pickingDownload ? '选择中…' : '更改…' }}
                </button>
                <button
                  type="button"
                  :disabled="!inHost || pickingDownload || snapshot.download?.isDefault"
                  @click="useDefaultDownloadFolder"
                >
                  用默认
                </button>
              </div>

              <p class="settings-hint">
                路径存在 <code>{{ snapshot.settingsPath || 'settings.json' }}</code> 里，改完不用重启。
              </p>

              <p v-if="downloadMessage" class="dir-note" :class="downloadMessageKind" role="status">{{ downloadMessage }}</p>
            </section>

            <section class="settings-section">
              <h3>YouTube 登录（Cookie）</h3>
              <p class="settings-hint">
                当 YouTube 提示「Sign in to confirm you’re not a bot」时，在这里提供登录凭据。
                Cookie 文件优先于浏览器；播放器和搜索都会把这份配置传给 yt-dlp。
              </p>

              <div class="mode-picker" role="radiogroup" aria-label="YouTube 登录方式">
                <button
                  v-for="option in MODES"
                  :key="option.key"
                  type="button"
                  role="radio"
                  :aria-checked="mode === option.key"
                  :class="{ current: mode === option.key }"
                  @click="mode = option.key"
                >
                  {{ option.label }}
                </button>
              </div>

              <div v-if="mode === 'file'" class="settings-field">
                <label for="settings-cookies-file">Cookie 文件路径（Netscape 格式）</label>
                <div class="field-row">
                  <input
                    id="settings-cookies-file"
                    v-model="filePath"
                    spellcheck="false"
                    autocomplete="off"
                    placeholder="例如 D:\MusicPlayerData\youtube-cookies.txt"
                    @change="inspect"
                    @blur="inspect"
                  />
                  <button type="button" :disabled="saving" @click="pick">选择文件…</button>
                  <button type="button" :disabled="saving || !filePath" @click="clearFile">清除</button>
                </div>
                <p v-if="previewState" class="cookie-status" :class="previewState.ok ? 'ok' : previewState.exists ? 'warn' : 'error'">
                  <strong>{{ previewState.title }}</strong>
                  <span v-if="previewState.detail"> · {{ previewState.detail }}</span>
                  <span v-if="previewState.note"> · {{ previewState.note }}</span>
                </p>
                <p v-else class="settings-hint">
                  支持按官方说明导出的 cookies.txt；Cookie 是登录凭据，不要放进仓库或分享给别人。
                </p>
              </div>

              <div v-else-if="mode === 'browser'" class="settings-field">
                <label for="settings-cookies-browser">已登录的浏览器</label>
                <div class="field-row">
                  <input
                    id="settings-cookies-browser"
                    v-model="browser"
                    list="settings-browser-options"
                    spellcheck="false"
                    autocomplete="off"
                    placeholder="edge / chrome / firefox，需要指定配置时写 edge:Default"
                  />
                  <datalist id="settings-browser-options">
                    <option v-for="name in BROWSERS" :key="name" :value="name" />
                  </datalist>
                </div>
                <p class="settings-hint">
                  直接读取浏览器里的 Cookie；保存前先完全退出该浏览器，否则可能读不到或被「无法解密」拦住。
                </p>
              </div>

              <p v-else class="settings-hint">不配置时 YouTube 按未登录请求，遇到人机验证会解析失败。</p>

              <p class="settings-effective">
                当前生效：{{ effectiveLabel }}
                <span v-if="environmentNote">{{ environmentNote }}</span>
              </p>

              <label class="settings-check">
                <input v-model="mirrorToEnvironment" type="checkbox" :disabled="!inHost" />
                <span>同时写入当前用户的 <code>MUSICPLAYER_YOUTUBE_COOKIES</code> 环境变量</span>
              </label>
              <p class="settings-hint">
                勾选后命令行工具（例如 <code>tools/media-search-check</code>）和新开的终端也能直接用这个文件；
                播放器自己始终以这里的设置为准，清空 Cookie 文件时会一并删除该变量。
              </p>
            </section>

            <p class="settings-meta">
              设置文件：<code>{{ snapshot.settingsPath || '（浏览器预览没有设置文件）' }}</code><br />
              yt-dlp：<code>{{ snapshot.ytDlp.found ? snapshot.ytDlp.command : '未找到，YouTube 搜索和解析不可用' }}</code>
            </p>
          </template>
        </div>

        <p v-if="message" class="settings-message" :class="messageKind" role="status">{{ message }}</p>

        <footer v-if="snapshot" class="settings-foot">
          <button type="button" @click="close">关闭</button>
          <button type="button" class="primary" :disabled="saving || !inHost" @click="save">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </footer>
        <i v-for="edge in edges" :key="edge" :data-resize="edge" aria-hidden="true"
          :style="{ cursor: edge + '-resize' }" @pointerdown="begin($event, edge)" />
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-layer {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 20px;
  background: color-mix(in srgb, var(--mp-text) 42%, transparent);
}

.settings-card {
  position: relative;
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  width: min(680px, calc(100vw - 40px));
  max-height: min(86vh, 760px);
  overflow: hidden;
  border: 1px solid var(--mp-border);
  border-radius: 16px;
  background: var(--mp-panel);
  box-shadow: var(--mp-shadow-lg);
  outline: none;
}

/* 卡片可覆盖皮肤，透明遮罩仍拦住误点播放键的操作。 */
.desktop-preview { align-items: start; padding: 6px 0 0; background: transparent; }
.desktop-preview .settings-card { height: min(760px, calc(100dvh - 16px)); max-height: none; }
.desktop-preview .settings-head { padding: 8px 18px 4px; align-items: center; }
.desktop-preview .settings-head p { display: none; }
.desktop-preview .skin-scale { order: -1; }
.desktop-preview .settings-foot { padding: 6px 18px; }

.settings-head {
  cursor: move;
  user-select: none;
  touch-action: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 22px 8px;
}

.settings-head h2 {
  margin: 0;
  font-size: 18px;
  letter-spacing: 0.2px;
}

.settings-head p {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--mp-dim);
}

.settings-close {
  flex: 0 0 auto;
  width: 30px;
  height: 30px;
  padding: 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  line-height: 1;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-dim);
}

.settings-close:hover {
  border-color: var(--mp-border);
  background: var(--mp-track);
  color: var(--mp-text);
}

/* 中间内容自己滚动，标题和底部按钮始终可见 */
.settings-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin-right: 6px;
  padding: 6px 16px 14px 22px;
}

.settings-state {
  margin: 0;
  font-size: 12.5px;
  color: var(--mp-dim);
}

.settings-banner {
  margin: 0;
  padding: 8px 11px;
  border-radius: 10px;
  font-size: 12.5px;
  line-height: 1.6;
  border: 1px solid var(--mp-border);
  background: var(--mp-track);
}

.settings-banner.warn {
  color: var(--mp-warn);
  border-color: color-mix(in srgb, var(--mp-warn) 45%, transparent);
  background: color-mix(in srgb, var(--mp-warn) 10%, transparent);
}
.skin-issues { overflow-wrap: anywhere; user-select: text; }
.skin-issues > div + div { margin-top: 4px; }

.settings-banner.error {
  color: var(--mp-danger);
  border-color: color-mix(in srgb, var(--mp-danger) 45%, transparent);
  background: color-mix(in srgb, var(--mp-danger) 10%, transparent);
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px 14px;
  border: 1px solid var(--mp-border);
  border-radius: 14px;
  background: color-mix(in srgb, var(--mp-track) 45%, transparent);
}

.version-line { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 12px; }
.version-line p { flex: 1 1 160px; }
.version-line label { display: flex; align-items: center; gap: 5px; color: var(--mp-dim); }
.player-update progress { width: 100%; accent-color: var(--mp-accent); }
.player-update details { font-size: 12px; color: var(--mp-accent); }
.player-update summary { cursor: pointer; }
.player-update details p { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 150px; overflow: auto; }
.settings-section h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: 0.2px;
}

.settings-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.65;
  color: var(--mp-dim);
  user-select: text;
}

.mode-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  border-radius: 10px;
  background: var(--mp-track);
}

.mode-picker button {
  overflow-wrap: anywhere;
  flex: 1;
  padding: 6px 10px;
  font-size: 12.5px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--mp-dim);
}

.mode-picker button:hover {
  color: var(--mp-text);
  border-color: transparent;
  transform: none;
}

.mode-picker button.current {
  background: var(--mp-panel);
  color: var(--mp-text);
  box-shadow: var(--mp-shadow-sm);
}

.mode-picker button:focus-visible {
  outline: 2px solid var(--mp-accent);
  outline-offset: -2px;
}

.settings-field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.settings-field label {
  font-size: 12px;
  color: var(--mp-dim);
}

.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-row input {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  padding: 7px 10px;
}

.field-row button {
  flex: 0 0 auto;
  padding: 7px 11px;
  font-size: 12.5px;
  white-space: nowrap;
}

.cookie-status {
  margin: 0;
  font-size: 12px;
  line-height: 1.65;
  word-break: break-word;
  user-select: text;
}

.cookie-status.ok {
  color: var(--mp-ok);
}

.cookie-status.warn {
  color: var(--mp-warn);
}

.cookie-status.error {
  color: var(--mp-danger);
}

.settings-effective {
  margin: 0;
  padding: 8px 11px;
  border-radius: 10px;
  background: var(--mp-track);
  font-size: 12px;
  line-height: 1.65;
  color: var(--mp-text);
  word-break: break-all;
  user-select: text;
}

.settings-effective span {
  display: block;
  margin-top: 4px;
  color: var(--mp-warn);
}

.settings-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12.5px;
  line-height: 1.6;
  cursor: pointer;
}

.settings-check input {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  margin: 2px 0 0;
  padding: 0;
  accent-color: var(--mp-accent);
}

.settings-meta {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--mp-dim);
  word-break: break-all;
  user-select: text;
}

.settings-meta code {
  color: var(--mp-text);
}

.settings-message {
  margin: 0;
  padding: 0 22px 8px;
  font-size: 12.5px;
  line-height: 1.6;
  word-break: break-word;
}

.settings-message.ok {
  color: var(--mp-ok);
}

.settings-message.warn {
  color: var(--mp-warn);
}

.settings-message.error {
  color: var(--mp-danger);
}

/* 数据目录区块里的结果提示（复用 --mp-* 状态色） */
.dir-note {
  margin: 0;
  padding: 8px 11px;
  border: 1px solid var(--mp-border);
  border-radius: 10px;
  background: var(--mp-track);
  font-size: 12px;
  line-height: 1.65;
  word-break: break-word;
  user-select: text;
}

.dir-note.ok {
  color: var(--mp-ok);
  border-color: color-mix(in srgb, var(--mp-ok) 45%, transparent);
  background: color-mix(in srgb, var(--mp-ok) 10%, transparent);
}

.dir-note.warn {
  color: var(--mp-warn);
  border-color: color-mix(in srgb, var(--mp-warn) 45%, transparent);
  background: color-mix(in srgb, var(--mp-warn) 10%, transparent);
}

.dir-note.error {
  color: var(--mp-danger);
  border-color: color-mix(in srgb, var(--mp-danger) 45%, transparent);
  background: color-mix(in srgb, var(--mp-danger) 10%, transparent);
}

.settings-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 22px 16px;
  border-top: 1px solid var(--mp-border);
  background: var(--mp-panel);
}

.settings-foot button {
  padding: 8px 16px;
  font-size: 13px;
}

[data-resize] { position: absolute; touch-action: none; user-select: none; z-index: 5; }
[data-resize="n"], [data-resize="s"] { inset-inline: 18px; height: 6px; }
[data-resize="w"], [data-resize="e"] { inset-block: 18px; width: 6px; }
[data-resize^="n"] { top: 0; }
[data-resize^="s"] { bottom: 0; }
[data-resize$="w"] { left: 0; }
[data-resize$="e"] { right: 0; }
[data-resize="nw"], [data-resize="ne"], [data-resize="sw"], [data-resize="se"] { width: 18px; height: 18px; }
[data-resize="se"]::after {
  content: ''; position: absolute; inset: 1px 6px 6px 1px; opacity: .65;
  background: linear-gradient(135deg, transparent 40%, var(--mp-dim) 40% 50%, transparent 50% 65%, var(--mp-dim) 65% 75%, transparent 75%);
}

@container (max-width: 560px) {
  .field-row {
    flex-wrap: wrap;
  }

  .field-row input {
    flex: 1 0 100%;
  }
}
</style>
