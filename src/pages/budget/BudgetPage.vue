<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import AllocationList from './components/AllocationList.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import AmountEditSheet from '@/domains/budget/components/AmountEditSheet.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner, OWNER_ONLY_MESSAGE } from '@/domains/trip/types'
import { ApiError } from '@/shared/api/client'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useBudgetAllocations, type AllocRow } from '@/domains/budget/composables/useBudgetAllocations'
import { budgetErrorMessage, shouldCloseEditor } from '@/domains/budget/errors'
import type { CommonCostKey } from '@/domains/expense/types'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'

const router = useRouter()
const tripStore = useTripStore()
const { trip, current } = storeToRefs(tripStore)
const { allocated, unallocated } = useBudgetSummary()
const { placeRows, commonRows, segments } = useBudgetAllocations()
const toast = useToast()
const reopening = ref(false)
const reopenError = ref<string | null>(null)
const budgetLoading = ref(false)
const saving = ref(false)

const summary = computed(() => current.value.budget)
const completed = computed(() => trip.value.status === 'COMPLETED')
/** 공통 비용 계획을 알아야 `PUT /budget` 본문을 만들 수 있으므로 요약을 불러온 뒤에만 편집한다. */
const editable = computed(() => !completed.value && summary.value !== null)

async function loadBudget() {
  if (budgetLoading.value || !trip.value.id) return
  budgetLoading.value = true
  try {
    await tripStore.refreshBudget()
  } catch {
    // 오류 코드는 store의 budgetError로 화면에 표시한다.
  } finally {
    budgetLoading.value = false
  }
}

onMounted(loadBudget)

/* 편집 시트 상태: 전체 예산 또는 항목 하나 */
type Editing = { kind: 'total' } | { kind: 'row'; row: AllocRow }
const editing = ref<Editing | null>(null)
/** 시트를 연 때의 예산. 그 사이 다른 사람이 바꿨으면 덮어쓰지 않고 412로 알 수 있게 한다. */
let opened: { version: number; budget: number | null; commonCosts: Record<CommonCostKey, number | null> } | null = null
// 여행이 바뀌면 다른 여행에 저장하지 않게 닫는다.
watch(() => trip.value.id, () => (editing.value = null), { flush: 'sync' })

function openEdit(target: Editing) {
  if (completed.value) {
    toast.show('완료한 여행의 예산은 볼 수만 있어요.')
    return
  }
  if (!summary.value) {
    toast.show('예산 정보를 불러온 뒤에 바꿀 수 있어요.')
    return
  }
  opened = { version: trip.value.version, budget: summary.value.budget, commonCosts: commonPlans() }
  editing.value = target
}

const sheet = computed(() => {
  const e = editing.value
  if (!e) return null
  if (e.kind === 'total') {
    return {
      title: '전체 여행 예산',
      subtitle:
        trip.value.initialBudget !== null
          ? `최초 예산 ${formatWon(trip.value.initialBudget)}은 바뀌지 않아요 · 0원은 미정`
          : '처음 정한 금액이 최초 예산이 돼요 · 0원은 미정',
      initial: trip.value.budget ?? 0,
    }
  }
  return {
    title: `${e.row.name} 예상 비용`,
    subtitle: `지금까지 ${formatWon(e.row.spent)} 썼어요 · ${keepsZero(e.row) ? '지금은 0원(무료)이에요' : '0원은 미정'}`,
    initial: e.row.plan ?? 0,
  }
})

/** 무료로 확인해 0원으로 저장한 장소는 그대로 저장해도 미정으로 바꾸지 않는다. */
function keepsZero(row: AllocRow) {
  return row.target.kind === 'place' && row.plan === 0
}

function commonPlans(): Record<CommonCostKey, number | null> {
  const rows = summary.value?.commonCosts ?? []
  const planOf = (key: CommonCostKey) => rows.find((row) => row.costType === key)?.plannedCost ?? null
  return { transport: planOf('transport'), lodging: planOf('lodging'), etc: planOf('etc') }
}

/** 0원은 "미정"(null)으로 저장한다(이미 0원으로 저장한 장소는 빼고). 계약상 null은 0과 다른 '정하지 않음'이다. */
async function save(amount: number) {
  const e = editing.value
  const base = opened
  if (!e || !base || saving.value) return
  const value = amount > 0 ? amount : null
  saving.value = true
  try {
    if (e.kind === 'total') {
      await tripStore.saveBudget({ budget: value, commonCosts: base.commonCosts }, base.version)
    } else if (e.row.target.kind === 'place') {
      await tripStore.setPlaceBudget(e.row.target.id, amount === 0 && keepsZero(e.row) ? 0 : value, base.version)
    } else {
      await tripStore.saveBudget(
        { budget: base.budget, commonCosts: { ...base.commonCosts, [e.row.target.id]: value } },
        base.version,
      )
    }
    editing.value = null
    toast.show('저장했어요.')
  } catch (error) {
    if (shouldCloseEditor(error)) editing.value = null
    toast.show(budgetErrorMessage(error), 3200)
  } finally {
    saving.value = false
  }
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}

async function reopenTrip() {
  if (reopening.value) return
  reopening.value = true
  reopenError.value = null
  try {
    await tripStore.setTripCompleted(false)
  } catch (error) {
    reopenError.value =
      error instanceof ApiError && error.code === 'TRIP_PERMISSION_DENIED'
        ? OWNER_ONLY_MESSAGE
        : '여행을 다시 시작하지 못했어요. 최신 상태를 확인해 주세요.'
  } finally {
    reopening.value = false
  }
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="예산 관리" @back="goBack" />

    <div class="content no-scrollbar">
      <div v-if="completed" class="notice" :class="{ 'read-only': !isTripOwner(trip) }">
        <template v-if="isTripOwner(trip)">완료한 여행의 예산은 볼 수만 있어요.</template>
        <template v-else>완료한 여행의 예산은 볼 수만 있어요. 만든 사람이 여행을 다시 시작하면 바꿀 수 있어요.</template>
        <button v-if="isTripOwner(trip)" type="button" :disabled="reopening" @click="reopenTrip">다시 시작</button>
      </div>
      <p v-if="reopenError" class="error" role="alert">{{ reopenError }}</p>
      <div v-if="!summary && current.budgetError && !budgetLoading" class="notice" role="alert">
        예산 정보를 불러오지 못했어요.
        <button type="button" @click="loadBudget">다시 시도</button>
      </div>
      <p v-else-if="!summary" class="notice read-only">예산 정보를 불러오는 중이에요…</p>

      <button type="button" class="card total" :disabled="!editable" @click="openEdit({ kind: 'total' })">
        <span class="total-head">
          전체 여행 예산
          <span v-if="editable" class="edit">수정<AppIcon name="chevronRight" :size="15" :stroke-width="2" /></span>
        </span>
        <b class="total-amount">{{ trip.budget !== null ? formatWon(trip.budget) : '미정' }}</b>
        <span class="total-sub">
          최초 예산 {{ trip.initialBudget !== null ? formatWon(trip.initialBudget) : '미정' }} · 여행 시작 후 고정
        </span>
        <span class="segments">
          <span v-for="g in segments" :key="g.key" :style="{ flex: g.flex, background: g.color }" />
          <span v-if="unallocated !== null && unallocated > 0" :style="{ flex: unallocated }" />
        </span>
        <span class="total-foot">
          <span>배정 <b>{{ formatWon(allocated) }}</b></span>
          <span v-if="unallocated === null">미배정 <b>예산 미정</b></span>
          <span v-else :class="{ warn: unallocated < 0 }">
            {{ unallocated < 0 ? '초과 배정' : '미배정' }} <b>{{ formatWon(Math.abs(unallocated)) }}</b>
          </span>
        </span>
      </button>

      <AllocationList
        title="장소별 예상 비용"
        :rows="placeRows"
        empty-text="탐색에서 장소를 담으면 여기서 예산을 나눌 수 있어요."
        :readonly="!editable"
        @select="openEdit({ kind: 'row', row: $event })"
      />
      <AllocationList
        title="여행 공통 비용"
        :rows="commonRows"
        :readonly="!editable"
        @select="openEdit({ kind: 'row', row: $event })"
      />

      <PerformanceAttribution v-if="current.places.some((place) => place.performanceId)" class="attribution" />
      <p class="footnote">
        <template v-if="editable">항목을 눌러 금액을 바꾼 뒤 저장을 눌러 주세요. </template>전체 예산과 배정 합계가 달라도 괜찮아요. 장소별 예상 비용은 실제 이용요금과 별개인
        나의 계획이에요.
      </p>
    </div>

    <AmountEditSheet
      v-if="sheet"
      :key="sheet.title"
      :title="sheet.title"
      :subtitle="sheet.subtitle"
      :initial="sheet.initial"
      :pending="saving"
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
.notice.read-only {
  padding: 14px 16px;
}

.total {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}
.total:disabled {
  cursor: default;
}
.edit {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-brand);
}
.error {
  font-size: 13px;
  color: var(--color-danger);
  padding: 0 4px;
}
.total-head {
  display: flex;
  justify-content: space-between;
  width: 100%;
  font-size: 14px;
  color: var(--color-text-muted);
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
.attribution {
  padding: 0 4px;
}
.footnote {
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-hint);
  padding: 0 4px;
}
</style>
