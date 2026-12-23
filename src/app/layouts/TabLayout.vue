<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import AppTopBar from '@/shared/components/layout/AppTopBar.vue'
import BottomNav, { type NavItem } from '@/shared/components/layout/BottomNav.vue'
import TripSwitcherSheet from '@/domains/trip/components/TripSwitcherSheet.vue'
import PerformanceDetailSheet from '@/domains/performance/components/PerformanceDetailSheet.vue'
import PlaceDetailSheet from '@/domains/place/components/PlaceDetailSheet.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { useTutorialStore } from '@/domains/tutorial/stores/tutorialStore'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { formatWon } from '@/shared/utils/format'

const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: '홈', icon: 'home', to: '/' },
  { key: 'explore', label: '탐색', icon: 'compass', to: '/explore' },
  { key: 'history', label: '내역', icon: 'list', to: '/history' },
  { key: 'report', label: '리포트', icon: 'chart', to: '/report' },
]

const route = useRoute()
const router = useRouter()
const { trip, current } = storeToRefs(useTripStore())
const { allocated } = useBudgetSummary()
const tutorial = useTutorialStore()

const notificationStore = useNotificationStore()
const { unreadCount } = storeToRefs(notificationStore)
/* 안 읽은 알림 배지: 탭 화면에 들어올 때 갱신 (알림함에서 돌아올 때 포함) */
onMounted(() => void notificationStore.refreshUnreadCount())

const activeKey = computed(() => String(route.name ?? 'home'))

/* 바텀시트는 쿼리(?sheet=...)로 열어 뒤로가기로 닫히게 한다 */
const sheet = computed(() => route.query.sheet as string | undefined)
/** 관광지 시트는 관광지 ID, 공연 시트는 공연 ID */
const sheetPlaceId = computed(() => route.query.id as string | undefined)
function closeSheet() {
  if (window.history.state?.back) router.back()
  else router.replace({ query: {} })
}

function editTrip(id: string) {
  router.push({ name: 'edit-trip', params: { tripId: id } })
}

/* 아래 여백은 시트를 열어도 그대로 둔다. 바꾸면 긴 목록 전체를 다시 배치하고, 맨 아래에서는 스크롤 위치가 밀린다. */
const hasPlanBar = computed(() => activeKey.value === 'explore' && current.value.places.length > 0)
const showPlanBar = computed(() => hasPlanBar.value && !sheet.value)

/* 탭 전환 시 스크롤 위치 초기화 */
const scrollRef = ref<HTMLElement | null>(null)
watch(
  () => route.name,
  () => scrollRef.value?.scrollTo({ top: 0 }),
)
</script>

<template>
  <!-- 튜토리얼이 덮고 있는 동안 뒤의 화면은 누르거나 초점을 옮길 수 없다 -->
  <div class="tab-layout" :inert="tutorial.running || undefined">
    <div ref="scrollRef" data-tour-scroll class="scroll no-scrollbar" :class="{ 'with-plan-bar': hasPlanBar }">
      <AppTopBar
        :title="trip.name || '나의 여행'"
        @title-click="router.push({ query: { sheet: 'trips' } })"
        :unread-count="unreadCount"
        @notifications="router.push('/notifications')"
        @account="router.push('/account')"
        @add="router.push('/trips/new')"
      />
      <RouterView />
    </div>

    <div v-if="showPlanBar" class="plan-bar">
      <span class="ellipsis">담은 장소 <b>{{ current.places.length }}곳</b> · 배정 {{ formatWon(allocated) }}</span>
      <button type="button" @click="router.push('/budget')">예산 보기</button>
    </div>

    <BottomNav :items="NAV_ITEMS" :active-key="activeKey" center-label="소비 기록하기" @center="router.push('/record')" />

    <TripSwitcherSheet
      v-if="sheet === 'trips'"
      @close="closeSheet"
      @create="router.replace('/trips/new')"
      @edit="editTrip"
      @emptied="router.replace({ name: 'home' })"
    />
    <PlaceDetailSheet
      v-else-if="sheet === 'place' && sheetPlaceId"
      :attraction-id="sheetPlaceId"
      @close="closeSheet"
      @record="router.replace({ path: '/record', query: { place: $event } })"
    />
    <PerformanceDetailSheet
      v-else-if="sheet === 'performance' && sheetPlaceId"
      :key="sheetPlaceId"
      :performance-id="sheetPlaceId"
      @close="closeSheet"
      @record="router.replace({ path: '/record', query: { place: $event } })"
    />
  </div>
</template>

<style scoped>
.tab-layout {
  position: absolute;
  inset: 0;
}
.scroll {
  position: absolute;
  inset: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding-bottom: calc(var(--nav-height) + var(--safe-bottom) + 24px);
}
.scroll.with-plan-bar {
  padding-bottom: calc(var(--nav-height) + var(--safe-bottom) + 92px);
}

.plan-bar {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: calc(var(--nav-height) + var(--safe-bottom) + 8px);
  z-index: 25;
  background: var(--color-text);
  color: #fff;
  border-radius: 18px;
  padding: 8px 8px 8px 18px;
  display: flex;
  align-items: center;
  gap: 10px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2);
  animation: etFade 0.2s;
}
.plan-bar span {
  flex: 1;
  min-width: 0;
  font-size: 14px;
}
.plan-bar button {
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-weight: 700;
  font-size: 14px;
}
</style>
