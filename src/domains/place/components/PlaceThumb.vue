<script setup lang="ts">
import { ref, watch } from 'vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { IconName } from '@/shared/components/icon/icons'

/**
 * 장소 썸네일 — 이미지가 없거나 로드 실패 시 아이콘으로 대체.
 * 관광 이미지(D15)는 잘라내거나 덧씌우지 않고 원본 비율 그대로(contain) 보여 준다.
 */
const props = withDefaults(defineProps<{ src: string | null; alt: string; iconSize?: number; icon?: IconName }>(), {
  iconSize: 22,
  icon: 'pin',
})

const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false),
)
</script>

<template>
  <span class="thumb">
    <img v-if="src && !failed" :src="src" :alt="alt" loading="lazy" @error="failed = true" />
    <AppIcon v-else :name="icon" :size="iconSize" :stroke-width="1.7" />
  </span>
</template>

<style scoped>
.thumb {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--color-brand);
  background: var(--color-brand-soft);
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
