<script setup lang="ts">
import SearchBar from '@/components/SearchBar.vue'
import SearchResults from '@/components/SearchResults.vue'
import { useSearchStore } from '@/stores/search'

defineEmits<{ close: [] }>()
const search = useSearchStore()
</script>

<template>
  <section class="player-search">
    <div class="input-row">
      <SearchBar embedded @submit="search.search()" />
      <button type="button" class="mp-icon-btn" aria-label="关闭搜索" @click="$emit('close')">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
    </div>
    <SearchResults compact />
  </section>
</template>

<style scoped>
.player-search { display: flex; flex-direction: column; min-height: 190px; }
.input-row { display: flex; align-items: flex-start; gap: 12px; }
.input-row > button { margin-top: 2px; }
</style>
