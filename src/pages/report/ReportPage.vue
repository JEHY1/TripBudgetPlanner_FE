<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import ReportSummaryCard from './components/ReportSummaryCard.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import SegmentedTabs from '@/shared/components/form/SegmentedTabs.vue'
import CategoryChart from './components/CategoryChart.vue'
import PlaceBarChart from './components/PlaceBarChart.vue'
import DayBarChart from './components/DayBarChart.vue'
import { useReportCharts } from './composables/useReportCharts'
import { useReportSummary } from '@/domains/report/composables/useReportSummary'
import { useFinalReport } from '@/domains/report/composables/useFinalReport'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner, OWNER_ONLY_MESSAGE } from '@/domains/trip/types'
import { ApiError } from '@/shared/api/client'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { formatWon } from '@/shared/utils/format'
import { formatLongDay } from '@/shared/utils/date'

type ReportTab = 'type' | 'place' | 'day'
const TABS: Array<{ key: ReportTab; label: string }> = [
  { key: 'type', label: '유형별' },
  { key: 'place', label: '장소별' },
  { key: 'day', label: '일자별' },
]

const route = useRoute()
const router = useRouter()
const tripStore = useTripStore()
const { trip } = storeToRefs(tripStore)
const { spent: ledgerSpent } = useBudgetSummary()
const report = useReportSummary()
const finalReport = useFinalReport()
/**
 * 완료한 여행은 완료 시점 최종 리포트(`kind=final`) 스냅샷을 보여주고,
 * 최종 리포트가 없거나 아직 못 받았으면 실시간 집계로 보여준다.
 */
const shownSummary = computed(() => finalReport.report.value?.numericSnapshot ?? report.summary.value)
const charts = useReportCharts(shownSummary)
const finalNote = computed(() => {
  if (trip.value.status !== 'COMPLETED') return null
  const saved = finalReport.report.value
  if (saved) return `${formatLongDay(saved.reportDate)} 결산 기준 최종 리포트예요.`
  if (finalReport.error.value) return '최종 리포트를 불러오지 못해 지금 집계로 보여 드려요.'
  if (finalReport.loaded.value) return '저장된 최종 리포트가 없어 지금 집계로 보여 드려요.'
  return null
})

/* 요약 수치는 서버 집계를 우선하고, 불러오기 전에는 여행·소비 원장 값으로 보여준다. */
const spent = computed(() => shownSummary.value?.spentTotal ?? ledgerSpent.value)
const initialBudget = computed(() =>
  shownSummary.value ? shownSummary.value.initialBudget : trip.value.initialBudget,
)
const currentBudget = computed(() => (shownSummary.value ? shownSummary.value.currentBudget : trip.value.budget))

const tab = ref<ReportTab>('type')
const pending = ref(false)
const actionError = ref<string | null>(null)

/** 최초 예산 대비 차이 (`initialBudgetDiff`). 최초 예산이 null이면 비교하지 않는다. */
const initialBudgetDiff = computed(() => {
  if (shownSummary.value) return shownSummary.value.initialBudgetDiff
  return initialBudget.value !== null ? spent.value - initialBudget.value : null
})
const diff = computed(() => {
  const d = initialBudgetDiff.value
  if (d === null) return { text: '최초 예산이 미정이라 비교할 수 없어요', color: 'var(--color-text)' }
  if (d > 0) return { text: `${formatWon(d)} 더 썼어요`, color: 'var(--color-warn)' }
  if (d < 0) return { text: `${formatWon(-d)} 아꼈어요`, color: 'var(--color-brand)' }
  return { text: '딱 맞게 썼어요', color: 'var(--color-brand)' }
})

/* 결산 확인 시트 — 홈의 "결산하기"에서 ?complete=1 로 진입해도 열린다 */
const confirmOpen = ref(route.query.complete === '1')
/** 결산과 재개는 만든 사람만 한다. 주소로 바로 들어왔거나 보던 중 역할이 바뀌어도 막는다. */
const owner = computed(() => isTripOwner(trip.value))
watch(
  () => confirmOpen.value && !owner.value,
  (blocked) => blocked && closeConfirm(),
  { immediate: true },
)
function closeConfirm() {
  confirmOpen.value = false
  if (route.query.complete) router.replace({ query: {} })
}
async function setCompleted(completed: boolean) {
  if (pending.value) return
  pending.value = true
  actionError.value = null
  try {
    await tripStore.setTripCompleted(completed)
    if (completed) {
      confirmOpen.value = false
      await router.replace({ path: '/done', query: { type: 'complete' } })
    }
  } catch (error) {
    if (error instanceof ApiError && error.code === 'TRIP_PERMISSION_DENIED') actionError.value = OWNER_ONLY_MESSAGE
    else actionError.value = completed
      ? '여행을 완료하지 못했어요. 최신 상태를 확인하고 다시 시도해 주세요.'
      : '여행을 다시 시작하지 못했어요. 최신 상태를 확인하고 다시 시도해 주세요.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="report">
    <ReportSummaryCard
      :completed="trip.status === 'COMPLETED'"
      :initial-text="initialBudget !== null ? formatWon(initialBudget) : '미정'"
      :comparable="initialBudgetDiff !== null"
      :budget-text="currentBudget !== null ? formatWon(currentBudget) : '미정'"
      :spent-text="formatWon(spent)"
      :diff-text="diff.text"
      :diff-color="diff.color"
    />

    <section v-if="trip.status === 'ONGOING'" class="checkpoint">
      <p>지금은 중간 점검이에요.<br /><template v-if="owner">여행을 마치면 결산이 확정돼요.</template><template v-else>결산은 여행을 만든 사람이 할 수 있어요.</template></p>
      <button v-if="owner" type="button" @click="confirmOpen = true">결산하기</button>
    </section>
    <p v-else-if="trip.status === 'PLANNING'" class="planning-note">여행이 시작되면 결산할 수 있어요.</p>
    <p v-else-if="finalNote" class="planning-note" :role="finalReport.error.value ? 'alert' : undefined">
      {{ finalNote }}
      <button
        v-if="finalReport.error.value"
        type="button"
        class="final-retry"
        :disabled="finalReport.loading.value"
        @click="finalReport.load()"
      >
        다시 시도
      </button>
    </p>

    <SegmentedTabs v-model="tab" :tabs="TABS" />

    <section class="card chart">
      <div v-if="!shownSummary" class="chart-state" :role="report.error.value ? 'alert' : undefined">
        <template v-if="report.error.value">
          <span>리포트 집계를 불러오지 못했어요.</span>
          <button type="button" :disabled="report.loading.value" @click="report.load()">다시 시도</button>
        </template>
        <span v-else>리포트를 집계하는 중이에요…</span>
      </div>
      <CategoryChart
        v-else-if="tab === 'type'"
        :donut-background="charts.donutBackground.value"
        :top-category="charts.topCategory.value"
        :rows="charts.categoryRows.value"
      />
      <PlaceBarChart v-else-if="tab === 'place'" :rows="charts.placeRows.value" />
      <DayBarChart v-else :cols="charts.dayCols.value" />
    </section>

    <section class="card visited">
      <h2>발걸음이 닿은 곳 <span>{{ charts.visited.value.length }}</span></h2>
      <div class="chips">
        <button
          v-for="v in charts.visited.value"
          :key="v.id"
          type="button"
          class="visit-chip"
          :disabled="!v.sheet"
          @click="v.sheet && router.push({ query: v.sheet })"
        >
          <AppIcon name="check" :size="14" :stroke-width="2.6" color="#13786c" />{{ v.name }}<small>{{ v.date }}</small>
        </button>
      </div>
      <p v-if="charts.visited.value.length === 0" class="empty">방문 완료로 표시한 장소가 여기에 모여요.</p>
      <PerformanceAttribution v-if="charts.hasPerformance.value" />
    </section>

    <p v-if="actionError" class="action-error" role="alert">{{ actionError }}</p>
    <button
      v-if="trip.status === 'COMPLETED' && owner"
      type="button"
      class="reopen"
      :disabled="pending"
      @click="setCompleted(false)"
    >
      여행 다시 시작하기
    </button>
    <p v-else-if="trip.status === 'COMPLETED'" class="planning-note">여행을 다시 시작하는 것은 만든 사람만 할 수 있어요.</p>

    <BottomSheet v-if="confirmOpen" title="여행을 결산할까요?" subtitle="결산 후에는 예산을 볼 수만 있어요." @close="closeConfirm">
      <ul class="confirm-lines">
        <li><span>기록한 소비</span><b>{{ formatWon(spent) }}</b></li>
        <li><span>최초 계획과 비교</span><b :style="{ color: diff.color }">{{ diff.text }}</b></li>
      </ul>
      <template #footer>
        <button type="button" class="btn primary" :disabled="pending" @click="setCompleted(true)">결산 확정하기</button>
        <button type="button" class="btn secondary" :disabled="pending" @click="closeConfirm">아직 여행 중이에요</button>
      </template>
    </BottomSheet>
  </div>
</template>

<style scoped>
.report {
  padding: 4px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.checkpoint {
  background: var(--color-brand-soft);
  border-radius: var(--radius-item);
  padding: 14px 14px 14px 18px;
  display: flex;
  align-items: center;
  gap: 12px;
}
.checkpoint p {
  flex: 1;
  font-size: 13px;
  line-height: 1.5;
  color: #2c4a42;
}
.checkpoint button {
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
}
.chart-state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 14px;
  color: var(--color-text-faint);
}
.chart-state button {
  flex: none;
  min-height: 44px;
  padding: 0 10px;
  font-weight: 700;
  color: var(--color-brand);
}
.chart {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.visited {
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.visited h2 {
  font-size: 17px;
  font-weight: 700;
  letter-spacing: -0.4px;
}
.visited h2 span {
  color: var(--color-brand);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.visit-chip {
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--color-bg);
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
}
.visit-chip small {
  font-size: 12px;
  color: var(--color-text-faint);
  font-weight: 400;
}
.empty {
  font-size: 13px;
  color: var(--color-text-faint);
}
.reopen {
  min-height: 48px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-muted);
}

.confirm-lines {
  list-style: none;
  margin: 0;
  padding: 6px 16px;
  background: var(--color-surface-sub);
  border-radius: 16px;
}
.confirm-lines li {
  display: flex;
  justify-content: space-between;
  padding: 12px 0;
  font-size: 14px;
}
.confirm-lines li + li {
  border-top: 1px solid var(--color-line);
}
.confirm-lines span {
  color: var(--color-text-muted);
}
.btn {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
.final-retry {
  margin-left: 6px;
  font-weight: 700;
  color: var(--color-brand);
  text-decoration: underline;
}
.planning-note,
.action-error {
  padding: 12px 16px;
  border-radius: var(--radius-item);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-size: 13px;
}
.action-error {
  color: var(--color-danger);
}
.btn.primary {
  background: var(--color-brand);
  color: #fff;
}
.btn.secondary {
  background: var(--color-bg);
}
</style>
