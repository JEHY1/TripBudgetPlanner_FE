<script setup>
import { ref } from 'vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { PARTIAL_TOTAL_TEXT, useExpenseLoad } from '../composables/useExpenseLoad'

/** 소비 내역을 불러오지 못했다는 안내와 다시 시도. 불러왔으면 아무것도 그리지 않는다. */
const tripStore = useTripStore()
const { failed, missing } = useExpenseLoad()
const reloading = ref(false)

async function reload() {
  if (reloading.value) return
  reloading.value = true
  try {
    await tripStore.refreshExpenses()
  } catch {
    // 실패하면 이 안내가 그대로 남는다.
  } finally {
    reloading.value = false
  }
}
</script>

<template>
  <div v-if="failed" class="notice" role="alert">
    <span v-if="missing">소비 내역을 불러오지 못했어요.</span>
    <span v-else>최신 소비 내역을 불러오지 못했어요. {{ PARTIAL_TOTAL_TEXT }}</span>
    <button type="button" :disabled="reloading" @click="reload">다시 시도</button>
  </div>
</template>

<style scoped>
.notice {
  background: var(--color-notice-soft);
  border-radius: 16px;
  padding: 8px 8px 8px 16px;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--color-notice-text);
}
.notice button {
  flex: none;
  margin-left: auto;
  min-height: 44px;
  padding: 0 10px;
  font-weight: 700;
  color: var(--color-brand);
}
</style>
