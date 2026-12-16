<script setup lang="ts">
/** 하단 탭 없이 화면 전체를 덮는 단계형 화면(예산 관리 · 소비 기록 · 새 여행) 컨테이너 */
withDefaults(defineProps<{ tone?: 'bg' | 'surface' }>(), { tone: 'surface' })
</script>

<template>
  <div class="full-screen" :class="tone">
    <slot />
  </div>
</template>

<style scoped>
.full-screen {
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  flex-direction: column;
  animation: etIn 0.22s ease-out;
}
.full-screen.bg {
  background: var(--color-bg);
}
.full-screen.surface {
  background: var(--color-surface);
}
</style>
