<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { coverUrl } from '@/covers/coverUrl'

/**
 * 统一封面图：先走宿主封面缓存（`cover://`，见 host/CoverCache.cs），取不到再退回原始地址。
 *
 * 尺寸 / 圆角仍由调用方的 class 决定，属性会落到根节点 `<img>` 上；
 * 两次都失败才 emit('error')，调用方据此显示占位。
 */
const props = withDefaults(defineProps<{
  /** 原始封面地址：http(s) / file: / app: 都行 */
  src?: string
  /** 无障碍文本；装饰性封面留空 */
  alt?: string
}>(), { src: '', alt: '' })

const emit = defineEmits<{ error: [] }>()

/** 宿主缓存地址；非 http(s) 地址原样返回 */
const cachedSrc = computed(() => coverUrl(props.src))
/** 缓存链路失败后改回原始地址再试一次 */
const useOriginal = ref(false)
const failed = ref(false)

const displaySrc = computed(() => (useOriginal.value ? props.src : cachedSrc.value))

// 换歌 / 换封面：两个失败标志都要复位，否则新封面会被上一首的失败状态挡住
watch(() => props.src, () => {
  useOriginal.value = false
  failed.value = false
})

function onError(): void {
  // 缓存文件可能被清掉（换数据目录、手动删了 covers）：退回原始地址再试一次
  if (!useOriginal.value && props.src && cachedSrc.value !== props.src) {
    useOriginal.value = true
    return
  }

  failed.value = true
  emit('error')
}
</script>

<template>
  <img
    v-if="displaySrc && !failed"
    :src="displaySrc"
    :alt="alt"
    draggable="false"
    referrerpolicy="no-referrer"
    @error="onError"
  />
</template>
