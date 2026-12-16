<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { ExpenseRow } from '../composables/useExpenseRows'

defineProps<{ row: ExpenseRow }>()
const emit = defineEmits<{ select: [id: string] }>()
</script>

<template>
  <button type="button" class="row" @click="emit('select', row.id)">
    <span class="icon"><AppIcon :name="row.icon" :size="18" :stroke-width="1.8" /></span>
    <span class="text">
      <b class="name ellipsis">{{ row.name }}</b>
      <small class="meta ellipsis">{{ row.meta }}</small>
    </span>
    <b class="amount">{{ row.amount }}</b>
  </button>
</template>

<style scoped>
.row {
  width: 100%;
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 20px;
  text-align: left;
}
.row:active {
  background: var(--color-surface-sub);
}
.icon {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: var(--color-bg);
  color: var(--color-brand);
  display: grid;
  place-items: center;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.name {
  font-size: 15px;
  font-weight: 600;
}
.meta {
  font-size: 12px;
  color: var(--color-text-faint);
}
.amount {
  flex: none;
  font-size: 15px;
  font-weight: 700;
}
</style>
