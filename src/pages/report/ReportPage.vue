<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import ReportSummaryCard from './components/ReportSummaryCard.vue'
import SegmentedTabs from './components/SegmentedTabs.vue'
import CategoryChart from './components/CategoryChart.vue'
import PlaceBarChart from './components/PlaceBarChart.vue'
import DayBarChart from './components/DayBarChart.vue'
import { useReportCharts } from './composables/useReportCharts'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { formatWon } from '@/shared/utils/format'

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
const { spent } = useBudgetSummary()
const charts = useReportCharts()

const tab = ref<ReportTab>('type')

const initial = computed(() => trip.value.initialBudget ?? 0)
const diff = computed(() => {
  if (!initial.value) return { text: '예산 없이 다녀온 여행이에요', color: 'var(--color-text)' }
  const d = spent.value - initial.value
  if (d > 0) return { text: `${formatWon(d)} 더 썼어요`, color: 'var(--color-warn)' }
  if (d < 0) return { text: `${formatWon(-d)} 아꼈어요`, color: 'var(--color-brand)' }
  return { text: '딱 맞게 썼어요', color: 'var(--color-brand)' }
})

/* 결산 확인 시트 — 홈의 "결산하기"에서 ?complete=1 로 진입해도 열린다 */
const confirmOpen = ref(route.query.complete === '1')
function closeConfirm() {
  confirmOpen.value = false
  if (route.query.complete) router.replace({ query: {} })
}
function complete() {
  tripStore.completeTrip()
  confirmOpen.value = false
  router.replace({ path: '/done', query: { type: 'complete' } })
}
</script>

<template>
  <div class="report">
    <ReportSummaryCard
      :completed="trip.completed"
      :initial-text="initial ? formatWon(initial) : '미정'"
      :budget-text="trip.budget ? formatWon(trip.budget) : '미정'"
      :spent-text="formatWon(spent)"
      :diff-text="diff.text"
      :diff-color="diff.color"
    />

    <section v-if="!trip.completed" class="checkpoint">
      <p>지금은 중간 점검이에요.<br />여행을 마치면 결산이 확정돼요.</p>
      <button type="button" @click="confirmOpen = true">결산하기</button>
    </section>

    <SegmentedTabs v-model="tab" :tabs="TABS" />

    <section class="card chart">
      <CategoryChart
        v-if="tab === 'type'"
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
          @click="router.push({ query: { sheet: 'place', id: v.id } })"
        >
          <AppIcon name="check" :size="14" :stroke-width="2.6" color="#13786c" />{{ v.name }}<small>{{ v.date }}</small>
        </button>
      </div>
      <p v-if="charts.visited.value.length === 0" class="empty">방문 완료로 표시한 장소가 여기에 모여요.</p>
    </section>

    <button v-if="trip.completed" type="button" class="reopen" @click="tripStore.reopenTrip()">여행 다시 시작하기</button>

    <BottomSheet v-if="confirmOpen" title="여행을 결산할까요?" subtitle="결산 후에는 예산을 볼 수만 있어요." @close="closeConfirm">
      <ul class="confirm-lines">
        <li><span>기록한 소비</span><b>{{ formatWon(spent) }}</b></li>
        <li><span>최초 계획과 비교</span><b :style="{ color: diff.color }">{{ diff.text }}</b></li>
      </ul>
      <template #footer>
        <button type="button" class="btn primary" @click="complete">결산 확정하기</button>
        <button type="button" class="btn secondary" @click="closeConfirm">아직 여행 중이에요</button>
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
.btn.primary {
  background: var(--color-brand);
  color: #fff;
}
.btn.secondary {
  background: var(--color-bg);
}
</style>
