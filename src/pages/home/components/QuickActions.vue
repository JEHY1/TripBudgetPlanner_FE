<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { IconName } from '@/shared/components/icon/icons'

export interface QuickAction {
  key: string
  label: string
  icon: IconName
  primary?: boolean
}

defineProps<{ actions: QuickAction[] }>()
const emit = defineEmits<{ select: [key: string] }>()
</script>

<template>
  <section class="card quick">
    <button v-for="a in actions" :key="a.key" type="button" class="item" :data-tour="['explore', 'costs'].includes(a.key) ? a.key : undefined" @click="emit('select', a.key)">
      <span class="icon" :class="{ primary: a.primary }"><AppIcon :name="a.icon" :size="22" /></span>
      {{ a.label }}
    </button>
  </section>
</template>

<style scoped>
.quick {
  padding: 8px;
  display: grid;
  /* 항목 수만큼 같은 너비로 나눈다 */
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
}
.item {
  min-height: 84px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border-radius: 16px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text-sub);
}
.item:active {
  background: var(--color-surface-sub);
}
.icon {
  width: 44px;
  height: 44px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  background: var(--color-brand-soft);
  color: var(--color-brand);
}
.icon.primary {
  background: var(--color-brand);
  color: #fff;
}
</style>
