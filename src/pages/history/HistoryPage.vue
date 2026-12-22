<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { listAllReceipts, UNSETTLED_RECEIPT_STATUSES, type ReceiptDto } from '@/domains/receipt/api'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import ExpenseRowItem from '@/domains/expense/components/ExpenseRowItem.vue'
import { matchesExpenseKeyword, useExpenseRows, toExpenseRow } from '@/domains/expense/composables/useExpenseRows'
import { useRecorder } from '@/domains/expense/composables/useRecorder'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { CATEGORY_ORDER, EXPENSE_CATEGORIES } from '@/domains/expense/constants'
import type { ExpenseCategory } from '@/domains/expense/types'
import { formatLongDay } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

const router = useRouter()
const tripStore = useTripStore()
const { current } = storeToRefs(tripStore)
/** 확정·취소·만료 전 영수증 (`GET /trips/{tripId}/receipts`, 끝 페이지까지). 실패하면 안내만 숨긴다. */
const pendingReceipts = ref<ReceiptDto[]>([])
watch(
  [() => current.value.trip.id, () => current.value.trip.status] as const,
  async ([tripId, status]) => {
    pendingReceipts.value = []
    if (!tripId || status === 'COMPLETED') return
    try {
      const items = await listAllReceipts(tripId, { status: UNSETTLED_RECEIPT_STATUSES })
      if (current.value.trip.id === tripId) pendingReceipts.value = items
    } catch {
      // 목록을 못 받아도 내역 화면은 그대로 쓴다.
    }
  },
  { immediate: true },
)
const reloading = ref(false)
const migrating = ref(false)

/** 이 기기에만 남은(서버로 아직 못 옮긴) 소비 */
const pendingCount = computed(() => current.value.pendingLocalExpenses.length)
const pendingFailed = computed(() => current.value.pendingLocalExpenses.some((item) => item.lastError !== null))

async function reloadExpenses() {
  if (reloading.value) return
  reloading.value = true
  try {
    await tripStore.refreshExpenses()
  } catch {
    // 오류는 expensesError로 표시한다.
  } finally {
    reloading.value = false
  }
}

async function retryMigration() {
  if (migrating.value) return
  migrating.value = true
  try {
    await tripStore.retryLocalExpenseMigration()
  } finally {
    migrating.value = false
  }
}
const { sorted } = useExpenseRows()
const { recorderOf } = useRecorder()
const { spent } = useBudgetSummary()
const { tripDates } = useTripSchedule()

const keyword = ref('')
const category = ref<ExpenseCategory | 'all'>('all')

/** 실제 기록이 있는 유형만 필터 칩으로 노출 */
const chips = computed(() => {
  const used = new Set(sorted.value.map((e) => e.category))
  return [
    { key: 'all' as const, label: '전체' },
    ...CATEGORY_ORDER.filter((c) => used.has(c)).map((c) => ({ key: c, label: EXPENSE_CATEGORIES[c].label })),
  ]
})

const filtered = computed(() => {
  const q = keyword.value.trim()
  return sorted.value.filter((e) => {
    if (category.value !== 'all' && e.category !== category.value) return false
    return !q || matchesExpenseKeyword(e, q)
  })
})

const groups = computed(() => {
  const map = new Map<string, typeof filtered.value>()
  for (const e of filtered.value) {
    const list = map.get(e.spentOn) ?? []
    list.push(e)
    map.set(e.spentOn, list)
  }
  return [...map.entries()].map(([date, list]) => {
    const dayIndex = tripDates.value.indexOf(date)
    return {
      date,
      label: `${dayIndex >= 0 ? `${dayIndex + 1}일차 · ` : '여행 기간 외 · '}${formatLongDay(date)}`,
      total: formatWon(list.reduce((s, e) => s + e.amount, 0)),
      rows: list.map((e) => toExpenseRow(e, false, recorderOf(e)?.text)),
    }
  })
})

const summary = computed(() => {
  const days = new Set(sorted.value.map((e) => e.spentOn)).size
  return sorted.value.length === 0 ? '아직 기록이 없어요' : `${days}일 동안 ${sorted.value.length}건 기록`
})
</script>

<template>
  <div class="history">
    <div class="total">
      <span class="label">이번 여행에서 쓴 돈</span>
      <b class="amount">{{ formatWon(spent) }}</b>
      <span class="summary">{{ summary }}</span>
    </div>

    <div v-if="current.expensesError" class="notice" role="alert">
      <span>소비 내역을 불러오지 못했어요.</span>
      <button type="button" :disabled="reloading" @click="reloadExpenses">다시 시도</button>
    </div>
    <div v-if="pendingCount > 0" class="notice">
      <span>
        이 기기에만 저장된 기록 {{ pendingCount }}건을 서버로 옮기는 중이에요.
        <template v-if="pendingFailed">일부는 날짜·장소를 확인해야 해서 아직 옮기지 못했어요.</template>
      </span>
      <button type="button" :disabled="migrating || !!current.expensesError" @click="retryMigration">다시 시도</button>
    </div>

    <div v-if="pendingReceipts.length > 0" class="notice">
      <span>확인을 기다리는 영수증이 {{ pendingReceipts.length }}건 있어요.</span>
      <button type="button" @click="router.push(pendingReceipts.length === 1 ? { path: '/receipt', query: { id: pendingReceipts[0].id } } : '/receipt')">확인하기</button>
    </div>

    <div class="search-wrap">
      <label class="search">
        <AppIcon name="search" :size="18" class="search-icon" />
        <input v-model="keyword" type="search" placeholder="장소·상호·메모 검색" aria-label="소비 내역 검색" />
      </label>
    </div>

    <div class="chips no-scrollbar">
      <ChipButton v-for="c in chips" :key="c.key" :selected="category === c.key" @click="category = c.key">
        {{ c.label }}
      </ChipButton>
    </div>

    <div class="groups">
      <section v-for="g in groups" :key="g.date" class="group">
        <div class="group-head">
          <b>{{ g.label }}</b>
          <span>{{ g.total }}</span>
        </div>
        <ExpenseRowItem
          v-for="row in g.rows"
          :key="row.id"
          :row="row"
          @select="router.push({ path: '/record', query: { id: $event } })"
        />
      </section>
      <p v-if="groups.length === 0" class="empty">조건에 맞는 소비 기록이 없어요.</p>
    </div>
  </div>
</template>

<style scoped>
.history {
  display: flex;
  flex-direction: column;
}
.total {
  padding: 4px 20px 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.label {
  font-size: 14px;
  color: var(--color-text-muted);
}
.amount {
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -1.1px;
}
.summary {
  font-size: 13px;
  color: var(--color-text-faint);
}
.notice {
  margin: 0 16px 10px;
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
.search-wrap {
  padding: 0 16px 8px;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  border-radius: 14px;
  background: var(--color-surface);
  padding: 0 14px;
  color: var(--color-text-faint);
}
.search-icon {
  flex: none;
}
.search input {
  flex: 1;
  height: 100%;
  border: 0;
  background: none;
  outline: none;
  font-size: 15px;
  color: var(--color-text);
}
.chips {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 16px 12px;
}
.groups {
  padding: 0 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.group {
  background: var(--color-surface);
  border-radius: var(--radius-item);
  padding: 6px 0;
}
.group-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 20px 6px;
  font-size: 13px;
}
.group-head b {
  font-weight: 700;
  color: var(--color-text-sub);
}
.group-head span {
  color: var(--color-text-faint);
}
.empty {
  padding: 40px 0;
  text-align: center;
  font-size: 14px;
  color: var(--color-text-faint);
}
</style>
