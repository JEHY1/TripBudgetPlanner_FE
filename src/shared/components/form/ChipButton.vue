<script setup lang="ts">
/** 선택형 필 칩 — selected 일 때 진한 배경 */
withDefaults(defineProps<{ selected?: boolean; size?: 'md' | 'lg'; tone?: 'dark' | 'brand' }>(), {
  selected: false,
  size: 'md',
  tone: 'dark',
})
</script>

<template>
  <button type="button" class="chip" :class="[size, tone, { selected }]" :aria-pressed="selected">
    <slot />
  </button>
</template>

<style scoped>
.chip {
  flex: none;
  min-height: 40px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  background: var(--color-surface);
  color: var(--color-text-sub);
}
.chip.lg {
  min-height: 44px;
  padding: 0 16px;
  font-size: 15px;
}
.chip.selected.dark {
  background: var(--color-text);
  color: #fff;
}
.chip.selected.brand {
  background: var(--color-brand);
  color: #fff;
}
</style>
