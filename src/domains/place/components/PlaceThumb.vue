<script setup lang="ts">
import { ref, watch } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'

/** 관광지 썸네일 — 이미지가 없거나 로드 실패 시 핀 아이콘으로 대체 */
const props = withDefaults(defineProps<{ src: string | null; alt: string; iconSize?: number }>(), { iconSize: 22 })

const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false),
)
</script>

<template>
  <span class="thumb">
    <img v-if="src && !failed" :src="src" :alt="alt" loading="lazy" @error="failed = true" />
    <AppIcon v-else name="pin" :size="iconSize" :stroke-width="1.7" />
  </span>
</template>

<style scoped>
.thumb {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--color-brand);
  background: linear-gradient(145deg, #e7f3ef, #d5ebe3);
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
