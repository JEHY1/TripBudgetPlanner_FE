<script setup lang="ts" generic="T extends string">
defineProps<{ tabs: Array<{ key: T; label: string }>; modelValue: T }>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()
</script>

<template>
  <div class="segmented" role="tablist" :style="{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }">
    <button
      v-for="t in tabs"
      :key="t.key"
      type="button"
      role="tab"
      class="seg"
      :class="{ active: t.key === modelValue }"
      :aria-selected="t.key === modelValue"
      @click="emit('update:modelValue', t.key)"
    >
      {{ t.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: grid;
  background: #e5e9e7;
  border-radius: 14px;
  padding: 4px;
}
.seg {
  min-height: 40px;
  border-radius: 11px;
  font-size: 14px;
  font-weight: 500;
  color: var(--color-text-muted);
}
.seg.active {
  font-weight: 700;
  background: var(--color-surface);
  color: var(--color-text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}
</style>
