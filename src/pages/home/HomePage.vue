<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import TripHeroCard from './components/TripHeroCard.vue'
import BudgetSummaryCard from './components/BudgetSummaryCard.vue'
import QuickActions, { type QuickAction } from './components/QuickActions.vue'
import SavedPlaceList from './components/SavedPlaceList.vue'
import RecentExpenseList from './components/RecentExpenseList.vue'
import TripStageCard from './components/TripStageCard.vue'
import TripMembersCard from './components/TripMembersCard.vue'
import EmptyHome from './components/EmptyHome.vue'
import { useHomeTutorial } from './composables/useHomeTutorial'
import ChatEntryCard from '@/domains/chat/components/ChatEntryCard.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner, isTripShared } from '@/domains/trip/types'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useExpenseLoad } from '@/domains/expense/composables/useExpenseLoad'
import { useExpenseRows } from '@/domains/expense/composables/useExpenseRows'
import { formatWon, toPercentWidth } from '@/shared/utils/format'
import { useToast } from '@/shared/composables/useToast'

const RECENT_LIMIT = 3

const QUICK_ACTIONS: QuickAction[] = [
  { key: 'record', label: '소비 기록', icon: 'plus', primary: true },
  { key: 'explore', label: '장소 담기', icon: 'compass' },
  { key: 'budget', label: '예산 관리', icon: 'wallet' },
  { key: 'costs', label: '비용 찾기', icon: 'ticket' },
  { key: 'report', label: '중간 점검', icon: 'flag' },
]

const router = useRouter()
const tripStore = useTripStore()
const { trip, heroImageUrl } = storeToRefs(tripStore)
const schedule = useTripSchedule()
const budget = useBudgetSummary()
const { places } = useSavedPlaces()
const { rows } = useExpenseRows()
const expenseLoad = useExpenseLoad()
const toast = useToast()

const visibleQuickActions = computed(() =>
  trip.value.status === 'COMPLETED' ? QUICK_ACTIONS.filter((action) => action.key !== 'record') : QUICK_ACTIONS,
)
/** 여행 목록을 읽었는데 하나도 없는지. 읽는 중이나 실패는 앱의 안내 화면이 가린다. */
const hasNoTrip = computed(() => tripStore.initialized && tripStore.trips.length === 0)
const { view: tutorial, finish: finishTutorial } = useHomeTutorial()

const recentRows = computed(() => rows.value.slice(0, RECENT_LIMIT))
const canMarkVisited = computed(
  () => schedule.today >= trip.value.startDate && schedule.today <= trip.value.endDate,
)

const stage = computed(() => {
  switch (schedule.status.value) {
    case 'planning':
      return { title: '여행을 준비하고 있어요', sub: '가고 싶은 장소를 담아 보세요.', action: '장소 담기', to: '/explore', tone: 'neutral' as const }
    case 'completed':
      return { title: '결산을 마쳤어요', sub: '리포트에서 이번 여행을 돌아보세요.', action: '리포트', to: '/report', tone: 'neutral' as const }
    default:
      if (!isTripOwner(trip.value)) {
        return { title: '여행을 마쳤나요?', sub: '결산은 여행을 만든 사람이 할 수 있어요.', action: '리포트', to: '/report', tone: 'neutral' as const }
      }
      return { title: '여행을 마쳤나요?', sub: '기록을 모아 결산 리포트를 만들어요.', action: '결산하기', to: '/report?complete=1', tone: 'brand' as const }
  }
})

const sharing = useSharingStore()
// 화면을 늦추지 않게 그린 뒤에 확인한다. 쓸 수 없으면 카드가 나오지 않을 뿐이다.
onMounted(() => void sharing.ensure())

/** 멤버 화면으로 가는 카드. 혼자 쓰는 여행이면 초대할 수 있을 때만 보여 준다. */
const membersCard = computed(() => {
  const owner = isTripOwner(trip.value)
  if (!isTripShared(trip.value)) {
    return owner && sharing.available ? { title: '함께하기', sub: '함께 여행할 사람을 초대해 보세요' } : null
  }
  return {
    title: `함께하는 사람 ${trip.value.memberCount}명`,
    sub: owner ? '내가 만든 여행이에요' : trip.value.owner ? `${trip.value.owner.nickname} 님이 만든 여행이에요` : '초대받아 함께하는 여행이에요',
  }
})

function onQuickAction(key: string) {
  const routes: Record<string, string> = {
    record: '/record',
    explore: '/explore',
    budget: '/budget',
    costs: '/costs',
    report: '/report',
  }
  router.push(routes[key])
}

async function toggleVisited(placeId: string) {
  try {
    await tripStore.toggleVisited(placeId, schedule.today)
  } catch {
    toast.show('방문 기록을 저장하지 못했어요. 다시 시도해 주세요.')
  }
}
</script>

<template>
  <div class="home" data-tour-content>
    <EmptyHome v-if="hasNoTrip" @create="router.push('/trips/new')">
      <component :is="tutorial.Example" v-if="tutorial" :actions="QUICK_ACTIONS" :sharing="tutorial.sharing" />
    </EmptyHome>
    <template v-else>
      <TripHeroCard
        :image="heroImageUrl"
        :day-chip="schedule.dayChip.value"
        :region="trip.region"
        :dates="schedule.datesLabel.value"
        :nights="schedule.nightsLabel.value"
      />

      <BudgetSummaryCard
        data-tour="budget"
        :label="budget.hero.value.label"
        :amount="budget.hero.value.amount"
        :line="budget.hero.value.line"
        :color="budget.hero.value.color"
        :rate-width="toPercentWidth(budget.rate.value)"
        :spent-text="budget.spentText.value"
        :budget-text="budget.hasBudget.value ? formatWon(budget.budget.value ?? 0) : '미정'"
        @manage="router.push('/budget')"
      />

      <QuickActions :actions="visibleQuickActions" @select="onQuickAction" />

      <TripMembersCard
        v-if="membersCard"
        data-tour="members"
        :title="membersCard.title"
        :sub="membersCard.sub"
        @open="router.push({ name: 'trip-members', params: { tripId: trip.id } })"
      />

      <ChatEntryCard data-tour="chat" />

      <SavedPlaceList
        :places="places"
        :completed="trip.status === 'COMPLETED'"
        :can-mark-visited="canMarkVisited"
        :spent-unknown="expenseLoad.missing.value"
        @more="router.push('/explore')"
        @detail="router.push({ query: $event })"
        @toggle-visit="toggleVisited"
      />

      <RecentExpenseList
        :rows="recentRows"
        :total="rows.length"
        :load-failed="expenseLoad.failed.value"
        @all="router.push('/history')"
        @select="router.push({ path: '/record', query: { id: $event } })"
      />

      <TripStageCard
        :title="stage.title"
        :sub="stage.sub"
        :action="stage.action"
        :tone="stage.tone"
        @action="router.push(stage.to)"
      />

      <p class="footnote">
        EnjoyTrip · 여행은 자유롭게, 소비는 한눈에.<br />시연 금액은 실제 관광지 이용요금이 아니에요.
      </p>
    </template>
    <component
      :is="tutorial.Overlay"
      v-if="tutorial"
      :steps="tutorial.steps"
      :has-trip="tutorial.hasTrip"
      @finish="finishTutorial"
    />
  </div>
</template>

<style scoped>
.home {
  padding: 4px 16px 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.footnote {
  text-align: center;
  font-size: 11px;
  color: var(--color-text-hint);
  padding: 8px 0 0;
  line-height: 1.6;
}
</style>
