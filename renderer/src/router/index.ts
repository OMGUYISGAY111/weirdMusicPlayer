import { createRouter, createWebHashHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/',
    redirect: { name: 'search' },
  },
  {
    path: '/search',
    name: 'search',
    component: () => import('@/views/SearchView.vue'),
    // sidebar: 左侧「我的歌单」侧边栏（App.vue 按它决定要不要让开左侧一列）
    meta: { title: '搜索音乐', sidebar: true },
  },
  {
    path: '/playlist/:id',
    name: 'playlist',
    component: () => import('@/views/PlaylistView.vue'),
    meta: { title: '播放列表', sidebar: true },
  },
  {
    path: '/test',
    name: 'testMain',
    component: () => import('@/views/MainView.vue'),
    meta: { title: 'test'}
  },
  {
    path: '/player',
    name: 'player',
    component: () => import('@/views/PlayerView.vue'),
    meta: { title: '音频播放器' },
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/',
  },
]

// 开发服务器和桌面端 app:// 入口共用 hash 路由。
const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

export default router
