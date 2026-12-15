<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PlaylistDetail from '@/components/PlaylistDetail.vue'
import { usePlaylistStore } from '@/stores/playlist'

const playlist = usePlaylistStore()
const route = useRoute()
const router = useRouter()
const id = computed(() => String(route.params.id ?? ''))
const exists = computed(() => playlist.playlists.some(item => item.id === id.value))

// 浮层可以删除当前页面对应的歌单。仅当该歌单消失时才替换地址。
watch([id, exists], ([current, found], [previous, wasFound]) => {
  if (route.name !== 'playlist') return
  if (found) playlist.activate(current)
  else if (wasFound && previous === current) {
    void router.replace({ name: 'playlist', params: { id: playlist.activeId } })
  } else void router.replace({ name: 'search' })
}, { immediate: true })
</script>

<template>
  <PlaylistDetail :list-id="id" />
</template>
