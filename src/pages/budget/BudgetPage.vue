<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import AllocationList from './components/AllocationList.vue'
import AmountEditSheet from '@/domains/budget/components/AmountEditSheet.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useBudgetAllocations, type AllocRow } from '@/domains/budget/composables/useBudgetAllocations'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'

const router = useRouter()
const tripStore = useTripStore()
const { trip } = storeToRefs(tripStore)
const { allocated } = useBudgetSummary()
const { placeRows, commonRows, segments } = useBudgetAllocations()
const toast = useToast()

const budget = computed(() => trip.value.budget ?? 0)
const unalloc = computed(() => budget.value - allocated.value)

/* 편집 시트 상태: 전체 예산 또는 항목 하나 */
type Editing = { kind: 'total' } | { kind: 'row'; row: AllocRow }
const editing = ref<Editing | null>(null)

function openEdit(target: Editing) {
  if (trip.value.completed) {
    toast.show('완료한 여행의 예산은 볼 수만 있어요.')
    return
  }
  editing.value = target
}

const sheet = computed(() => {
  const e = editing.value
  if (!e) return null
  if (e.kind === 'total') {
    return {
      title: '전체 여행 예산',
      subtitle: trip.value.initialBudget ? `최초 예산 ${formatWon(trip.value.initialBudget)} · 여행 시작 후 고정` : '처음 정한 금액이 최초 예산이 돼요',
      initial: budget.value,
    }
  }
  return { title: `${e.row.name} 예상 비용`, subtitle: `지금까지 ${formatWon(e.row.spent)} 썼어요`, initial: e.row.plan }
})

function save(amount: number) {
  const e = editing.value
  if (!e) return
  if (e.kind === 'total') tripStore.setBudget(amount || null)
  else if (e.row.target.kind === 'place') tripStore.setPlaceBudget(e.row.target.id, amount)
  else tripStore.setCommonBudget(e.row.target.id, amount)
  editing.value = null
  toast.show('저장했어요.')
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="예산 관리" @back="goBack" />

    <div class="content no-scrollbar">
      <div v-if="trip.completed" class="notice">
        완료한 여행의 예산은 볼 수만 있어요.
        <button type="button" @click="tripStore.reopenTrip()">다시 시작</button>
      </div>

      <button type="button" class="card total" @click="openEdit({ kind: 'total' })">
        <span class="total-head">
          전체 여행 예산
          <span class="edit">수정<AppIcon name="chevronRight" :size="15" :stroke-width="2" /></span>
        </span>
        <b class="total-amount">{{ trip.budget ? formatWon(trip.budget) : '미정' }}</b>
        <span class="total-sub">
          최초 예산 {{ trip.initialBudget ? formatWon(trip.initialBudget) : '미정' }} · 여행 시작 후 고정
        </span>
        <span class="segments">
          <span v-for="g in segments" :key="g.key" :style="{ flex: g.flex, background: g.color }" />
          <span v-if="unalloc > 0" :style="{ flex: unalloc }" />
        </span>
        <span class="total-foot">
          <span>배정 <b>{{ formatWon(allocated) }}</b></span>
          <span :class="{ warn: unalloc < 0 }">
            {{ unalloc < 0 ? '초과 배정' : '미배정' }} <b>{{ formatWon(Math.abs(unalloc)) }}</b>
          </span>
        </span>
      </button>

      <AllocationList
        title="장소별 예상 비용"
        :rows="placeRows"
        empty-text="탐색에서 장소를 담으면 여기서 예산을 나눌 수 있어요."
        @select="openEdit({ kind: 'row', row: $event })"
      />
      <AllocationList title="여행 공통 비용" :rows="commonRows" @select="openEdit({ kind: 'row', row: $event })" />

      <p class="footnote">
        항목을 누르면 바로 저장돼요. 전체 예산과 배정 합계가 달라도 괜찮아요. 장소별 예상 비용은 실제 이용요금과 별개인
        나의 계획이에요.
      </p>
    </div>

    <AmountEditSheet
      v-if="sheet"
      :key="sheet.title"
      :title="sheet.title"
      :subtitle="sheet.subtitle"
      :initial="sheet.initial"
      @close="editing = null"
      @save="save"
    />
  </FullScreenLayout>
</template>

<style scoped>
.content {
  flex: 1;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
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
  margin-left: auto;
  min-height: 44px;
  padding: 0 10px;
  font-weight: 700;
  color: var(--color-brand);
}

.total {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}
.total-head {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font-size: 14px;
  color: var(--color-text-muted);
}
.edit {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--color-brand);
  font-weight: 600;
}
.total-amount {
  font-size: 30px;
  font-weight: 800;
  letter-spacing: -1.1px;
}
.total-sub {
  font-size: 13px;
  color: var(--color-text-faint);
}
.segments {
  display: flex;
  width: 100%;
  height: 12px;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background: var(--color-track);
  gap: 2px;
  margin-top: 14px;
}
.total-foot {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font-size: 13px;
  margin-top: 6px;
  color: var(--color-text-muted);
}
.total-foot b {
  color: var(--color-text);
}
.total-foot span:last-child b {
  color: var(--color-brand);
}
.total-foot .warn b {
  color: var(--color-warn);
}
.footnote {
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-hint);
  padding: 0 4px;
}
</style>
