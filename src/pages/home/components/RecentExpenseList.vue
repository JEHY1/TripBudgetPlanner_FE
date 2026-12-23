<script setup lang="ts">
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ExpenseLoadNotice from '@/domains/expense/components/ExpenseLoadNotice.vue'
import ExpenseRowItem from '@/domains/expense/components/ExpenseRowItem.vue'
import type { ExpenseRow } from '@/domains/expense/composables/useExpenseRows'

defineProps<{
  rows: ExpenseRow[]
  total: number
  /** 소비 내역을 불러오지 못했는지. `rows`는 전에 받아 둔 것이거나 비어 있다. */
  loadFailed: boolean
}>()
const emit = defineEmits<{ all: []; select: [id: string] }>()
</script>

<template>
  <section class="card recent">
    <div class="head">
      <h2>최근 소비</h2>
      <button type="button" class="link" @click="emit('all')">
        {{ loadFailed ? '전체 보기' : `전체 ${total}건` }}<AppIcon name="chevronRight" :size="16" :stroke-width="2" />
      </button>
    </div>
    <ExpenseLoadNotice class="load-notice" />
    <p v-if="rows.length === 0 && !loadFailed" class="empty">아직 기록한 소비가 없어요.</p>
    <ExpenseRowItem v-for="row in rows" :key="row.id" :row="row" @select="emit('select', $event)" />
  </section>
</template>

<style scoped>
.recent {
  padding: 18px 0 8px;
  display: flex;
  flex-direction: column;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 12px 0 20px;
  margin-top: -8px;
}
h2 {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.4px;
}
.link {
  min-height: 44px;
  padding: 0 8px;
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.load-notice {
  margin: 4px 16px 10px;
}
.empty {
  padding: 20px;
  text-align: center;
  font-size: 14px;
  color: var(--color-text-faint);
}
</style>
