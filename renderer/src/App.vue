<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import AppHeader from '@/components/AppHeader.vue'
import PlaylistSidebar from '@/components/PlaylistSidebar.vue'
import QueuePlayer from '@/components/QueuePlayer.vue'
import SettingsDialog from '@/components/SettingsDialog.vue'
import { useSearchStore } from '@/stores/search'
import { useSettingsStore } from '@/stores/settings'
import { useSkinCatalog } from '@/skins/catalog'

// 设置按钮在任意页面都能打开同一个对话框，对话框只挂一次
const settings = useSettingsStore()
void settings.initUpdates()
void useSkinCatalog().scan()
const search = useSearchStore()
const route = useRoute()
const router = useRouter()

/**
 * 搜索页 / 歌单详情页共用同一套外壳：左边「我的歌单」侧边栏 + 顶部搜索栏 + 底部播放条，
 * 中间的内容区才是 RouterView（换页面时只有它变）。
 */
const withShell = computed(() => route.meta.sidebar === true)
// 调试页隐藏队列播放条，但保留全局控制器。
const playerOnly = computed(() => withShell.value && settings.playerOnly)
void router.isReady().then(() => { if (withShell.value) settings.restoreDesktop() })
watch(withShell, visible => { if (!visible) settings.setDesktop(false) })

/** 内容区是否已经滚到搜索栏下面（滚了才给搜索栏加阴影，免得空滚时凭空一条边） */
const contentEl = ref<HTMLElement | null>(null)
const contentScrolled = ref(false)

function onContentScroll(): void {
  contentScrolled.value = (contentEl.value?.scrollTop ?? 0) > 2
}

// 换页面：内容区回到顶部，阴影状态跟着重算（外壳不重建，滚动位置得自己清）
watch(() => route.fullPath, async () => {
  await nextTick()
  if (contentEl.value) contentEl.value.scrollTop = 0
  onContentScroll()
})

/** 在外壳的搜索栏里回车：不在搜索页就先回去，结果由 search store 持有，页面挂载后直接显示 */
async function onSubmit(): Promise<void> {
  if (route.name !== 'search') await router.push({ name: 'search' })
  await search.search()
}
</script>

<template>
  <div
    class="app-shell"
    :class="{ 'has-shell': withShell && !playerOnly,
      'is-compact': playerOnly && !settings.desktop, 'is-desktop': settings.desktop }"
  >
    <template v-if="withShell && !playerOnly">
      <PlaylistSidebar />
      <AppHeader :elevated="contentScrolled" @submit="onSubmit" />
    </template>

    <!-- 只有这里跟着路由换 -->
    <main v-show="!playerOnly" ref="contentEl" class="shell-content" @scroll.passive="onContentScroll">
      <RouterView />
    </main>

    <QueuePlayer v-show="withShell" />
    <SettingsDialog v-if="settings.open" />
  </div>
</template>

<style>
/* 应用外壳是网格：外壳部件固定，`.shell-content` 自己滚动 */
.app-shell {
  height: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
}

.shell-content {
  min-width: 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
}

/* 有侧边栏的页面：左列侧边栏，右列内容区；搜索栏脱离文档流浮在最上面 */
.app-shell.has-shell {
  grid-template-columns: var(--mp-sidebar-w) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.app-shell.has-shell > .side {
  grid-column: 1;
  grid-row: 1;
}

/*
 * 搜索栏是 fixed 覆盖层：收起时光是 84px 高的一条，展开时往下长，
 * 但它不占布局，内容区的位置永远不变（内容从 --mp-header-h 处开始，滚动时会滑到它下面）。
 */
.app-shell.has-shell > .app-header {
  position: fixed;
  top: 0;
  left: var(--mp-sidebar-w);
  right: 0;
  z-index: 30;
}

.app-shell.has-shell > .shell-content {
  grid-column: 2;
  grid-row: 1;
  padding-top: var(--mp-header-h);
}

/*
 * 搜索栏浮起：内容滚到它下面（或搜索栏展开盖住内容）时点亮栏底那条向下渐隐的阴影带。
 * 阴影带本身在 AppHeader 的 `::after` 里，这里只开关不透明度 —— 只有下边有阴影。
 */
.app-shell.has-shell .app-header.is-elevated::after,
.app-shell.has-shell .app-header:has(.search-control.show-controls)::after {
  opacity: 1;
}

/* 播放条是全局 fixed，有侧边栏时让开左边一列 */
.app-shell.has-shell .queue-dock {
  left: var(--mp-sidebar-w);
}

/* 播放条会盖住内容区底部一点，给它留点余量 */
.app-shell.has-shell .shell-content {
  padding-bottom: 30px;
}

/* 高度由设计画布决定。给自由布局单独留一行，歌单内容可以完整滚出。 */
.app-shell.has-shell:has(.queue-dock .layout-player) {
  grid-template-rows: minmax(0, 1fr) auto;
}
.app-shell.has-shell:has(.layout-player) > .side { grid-row: 1 / -1; }
.app-shell.has-shell .queue-dock:has(.layout-player) {
  grid-column: 2;
  grid-row: 2;
  position: relative;
  left: auto;
  --mp-layout-limit: max(100px, min(58dvh, calc(100dvh - 218px)));
}

.app-shell.is-compact {
  background: radial-gradient(ellipse at 50% 48%, var(--mp-bg), var(--mp-page) 68%);
}
</style>
