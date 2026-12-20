<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { expenseTargetName } from '@/domains/expense/composables/useExpenseRows'
import { formatWon } from '@/shared/utils/format'
import { formatMonthDayWithWeekday } from '@/shared/utils/date'

interface DoneLine {
  label: string
  value: string
  color?: string
}
interface DoneAction {
  label: string
  to: string
  primary?: boolean
}

const route = useRoute()
const router = useRouter()
const { current, trip } = storeToRefs(useTripStore())
const { spent, remaining, hasBudget, isOver } = useBudgetSummary()
const { places } = useSavedPlaces()

const type = computed(() => String(route.query.type ?? 'record'))

const content = computed<{ title: string; sub: string; lines: DoneLine[]; actions: DoneAction[] }>(() => {
  if (type.value === 'complete') {
    const initial = trip.value.initialBudget
    const diff = initial !== null ? spent.value - initial : null
    return {
      title: `${trip.value.name} 결산을 마쳤어요`,
      sub: '수고했어요! 리포트에서 여행을 돌아보세요.',
      lines: [
        { label: '기록한 소비', value: formatWon(spent.value) },
        diff !== null
          ? {
              label: '최초 계획과 비교',
              value: diff > 0 ? `${formatWon(diff)} 더 씀` : diff < 0 ? `${formatWon(-diff)} 아낌` : '계획대로',
              color: diff > 0 ? 'var(--color-warn)' : 'var(--color-brand)',
            }
          : { label: '최초 예산', value: '미정' },
      ],
      actions: [
        { label: '리포트 보기', to: '/report', primary: true },
        { label: '홈으로', to: '/' },
      ],
    }
  }

  if (type.value === 'trip') {
    return {
      title: '새 여행을 만들었어요',
      sub: '가고 싶은 장소부터 담아 볼까요?',
      lines: [
        { label: '여행', value: trip.value.name },
        { label: '기간', value: `${formatMonthDayWithWeekday(trip.value.startDate)} – ${formatMonthDayWithWeekday(trip.value.endDate)}` },
        { label: '전체 예산', value: trip.value.budget !== null ? formatWon(trip.value.budget) : '나중에 정하기' },
      ],
      actions: [
        { label: '장소 담으러 가기', to: '/explore', primary: true },
        { label: '홈으로', to: '/' },
      ],
    }
  }

  // 소비 기록 완료
  const expense = current.value.expenses.find((e) => e.id === route.query.id)
  const place = expense?.tripPlaceId
    ? [...places.value, ...current.value.removedPlaces].find((p) => p.id === expense.tripPlaceId)
    : undefined
  const lines: DoneLine[] = []
  if (place && place.plannedCost !== null && place.plannedCost > 0) {
    const spentAtPlace = current.value.expenses
      .filter((item) => item.tripPlaceId === place.id)
      .reduce((sum, item) => sum + item.amount, 0)
    const left = place.plannedCost - spentAtPlace
    lines.push({
      label: `${place.name} 예상 비용`,
      value: left >= 0 ? `${formatWon(left)} 남음` : `${formatWon(-left)} 초과`,
      color: left >= 0 ? 'var(--color-brand)' : 'var(--color-warn)',
    })
  }
  lines.push(
    hasBudget.value
      ? {
          label: '전체 남은 예산',
          value: isOver.value ? `${formatWon(-remaining.value)} 초과` : formatWon(remaining.value),
          color: isOver.value ? 'var(--color-warn)' : 'var(--color-brand)',
        }
      : { label: '지금까지 쓴 돈', value: formatWon(spent.value) },
  )
  return {
    title: expense ? `${expenseTargetName(expense, [...places.value, ...current.value.removedPlaces])}에서 ${formatWon(expense.amount)} 기록했어요` : '기록했어요',
    sub: '여행 기록에 차곡차곡 쌓였어요.',
    lines,
    actions: [
      { label: '확인', to: '/', primary: true },
      { label: '하나 더 기록하기', to: '/record' },
    ],
  }
})
</script>

<template>
  <div class="done">
    <div class="center no-scrollbar">
      <span class="check"><AppIcon name="check" :size="34" :stroke-width="2.6" /></span>
      <h2>{{ content.title }}</h2>
      <p class="sub">{{ content.sub }}</p>
      <div class="lines">
        <div v-for="(l, i) in content.lines" :key="l.label" class="line" :class="{ bordered: i > 0 }">
          <span>{{ l.label }}</span>
          <b :style="{ color: l.color }">{{ l.value }}</b>
        </div>
      </div>
    </div>
    <div class="actions">
      <button
        v-for="a in content.actions"
        :key="a.label"
        type="button"
        :class="a.primary ? 'primary' : 'secondary'"
        @click="router.replace(a.to)"
      >
        {{ a.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.done {
  position: absolute;
  inset: 0;
  z-index: 56;
  background: var(--color-surface);
  display: flex;
  flex-direction: column;
  animation: etFade 0.2s;
}
.center {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px;
  gap: 10px;
  text-align: center;
}
.center > * {
  flex-shrink: 0;
}
/* 남는 자리가 있을 때만 가운데에 둔다. justify-content: center는 내용이 넘치면 위쪽이 잘려 스크롤로도 볼 수 없다 */
.center > :first-child {
  margin-top: auto;
}
.center > :last-child {
  margin-bottom: auto;
}
.check {
  width: 72px;
  height: 72px;
  border-radius: 50%;
  background: var(--color-brand);
  color: #fff;
  display: grid;
  place-items: center;
  animation: etPop 0.45s ease-out;
}
h2 {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.7px;
  margin-top: 10px;
  text-wrap: pretty;
}
.sub {
  font-size: 15px;
  color: var(--color-text-muted);
}
.lines {
  align-self: stretch;
  margin-top: 20px;
  background: var(--color-surface-sub);
  border-radius: var(--radius-item);
  padding: 6px 18px;
}
.line {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 0;
  font-size: 14px;
}
.line.bordered {
  border-top: 1px solid var(--color-line);
}
.line span {
  color: var(--color-text-muted);
  text-align: left;
}
.line b {
  text-align: right;
}
/* 200% 확대: 이름과 값이 한 줄에 안 들어가면 값을 아래로 내려 금액이 숫자 중간에서 끊기지 않게 한다 */
@media (max-width: 279px) {
  .line {
    flex-wrap: wrap;
  }
  .line b {
    margin-left: auto;
  }
}
.actions {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.actions button {
  width: 100%;
  height: 56px;
  border-radius: 16px;
  font-size: 17px;
  font-weight: 700;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.secondary {
  background: var(--color-bg);
  color: var(--color-text);
}
</style>
