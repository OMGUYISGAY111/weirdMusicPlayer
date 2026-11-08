<script setup lang="ts">
import SearchBar from './SearchBar.vue'
import SettingsButton from './SettingsButton.vue'

/**
 * 应用外壳的顶部栏：居中搜索胶囊 + 右侧设置按钮。
 * 它挂在 App.vue 里（不属于任何页面），所以换页面时搜索栏不会重建、输入和模式都还在；
 * 具体搜什么、结果放哪，都由 `stores/search.ts` 负责。
 *
 * `elevated`：内容区已经滚到栏下面，需要一条阴影把「浮在上面」表达出来（样式在 App.vue 的外壳里）。
 */
withDefaults(defineProps<{ busy?: boolean; canSubmit?: boolean; elevated?: boolean }>(), {
  busy: false,
  canSubmit: true,
  elevated: false,
})

const song = defineModel<string>('song', { default: '' })
const artist = defineModel<string>('artist', { default: '' })
const album = defineModel<string>('album', { default: '' })
const url = defineModel<string>('url', { default: '' })
const mode = defineModel<'song' | 'link'>('mode', { default: 'song' })
const emit = defineEmits<{ submit: [] }>()
</script>

<template>
  <header class="app-header" :class="{ 'is-elevated': elevated }" aria-label="音乐搜索">
    <div class="header-row">
      <!-- 左右两块等宽占位：搜索栏保持居中，设置按钮贴在右边缘 -->
      <span class="header-slot" aria-hidden="true" />
      <SearchBar
        v-model:song="song"
        v-model:artist="artist"
        v-model:album="album"
        v-model:url="url"
        v-model:mode="mode"
        :busy="busy"
        :can-submit="canSubmit"
        @submit="emit('submit')"
      />
      <div class="header-slot header-actions">
        <SettingsButton />
      </div>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  /* 外壳里的普通一块（不是 fixed）：高度变了会推内容区，不用再量高度 */
  position: relative;
  z-index: 20;
  display: flow-root;
  padding: 12px 28px 0;
  background: var(--mp-page);
}

/*
 * 只有下边的阴影：贴在栏底的一条向下渐隐的带子（不用 box-shadow，那样四边都有）。
 * 默认透明，由 App.vue 的外壳规则在「内容滚到栏下面 / 搜索栏展开」时点亮。
 */
.app-header::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 100%;
  height: 14px;
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--mp-text) 10%, transparent),
    transparent
  );
  opacity: 0;
  transition: opacity 0.16s ease;
  pointer-events: none;
}

.header-row {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

/* 搜索栏自己带 auto 外边距居中，这里改成固定宽度，居中交给两侧等宽占位。 */
.header-row :deep(.search-control) {
  flex: 0 1 680px;
  min-width: 0;
  margin: 14px 0 18px;
}

.header-slot {
  flex: 1 1 0;
  min-width: 0;
}

/* 与搜索胶囊（上边距 14、高度 40）垂直居中；窄窗口里按钮不能被压扁，
   收缩先发生在搜索栏和左侧占位身上。 */
.header-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: 18px;
  min-width: max-content;
}

/* 收起时去掉隐藏控件的占位，实色背景只覆盖主搜索栏。 */
.app-header :deep(.search-control:not(.show-controls) .mode-switch),
.app-header :deep(.search-control:not(.show-controls) .mode-caption) {
  height: 0;
  margin: 0;
  overflow: hidden;
}
</style>
