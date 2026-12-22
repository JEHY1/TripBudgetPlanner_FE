<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SegmentedTabs from '@/shared/components/form/SegmentedTabs.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import { useSessionDraft } from '@/domains/auth/composables/useSessionDraft'
import { getPriceSources } from '@/domains/transport/api'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import PerformanceSection from './components/PerformanceSection.vue'
import TransportSection from './components/TransportSection.vue'

/** 여행 비용 찾기 화면. 교통비를 비교하고, 서버가 공연을 찾아 주면 공연도 함께 본다. */
const TABS = /** @type {{ key: 'transport' | 'performance', label: string }[]} */ ([
  { key: 'transport', label: '교통' },
  { key: 'performance', label: '공연' },
])

const router = useRouter()
const { trip } = storeToRefs(useTripStore())

/* ---------- 조회할 수 있는 것 ---------- */

const sources = ref(/** @type {import('@/domains/transport/api').PriceSource[]} */ ([]))
const sourceState = ref(/** @type {'loading' | 'ready' | 'off' | 'error'} */ ('loading'))
/** 꺼져 있거나 이 기능이 없는 서버면 교통 화면만 보여 준다. */
const performanceAvailable = ref(false)
const closing = new AbortController()
onBeforeUnmount(() => closing.abort())

async function loadSources() {
  sourceState.value = 'loading'
  try {
    const result = await getPriceSources(closing.signal)
    sources.value = result.transport
    performanceAvailable.value = result.performanceAvailable
    sourceState.value = sources.value.some((source) => source.status === 'AVAILABLE') ? 'ready' : 'off'
  } catch (error) {
    // 이 기능이 없는 서버는 404로 답한다. 꺼진 것과 같게 본다.
    sourceState.value = error instanceof ApiError && error.status === 404 ? 'off' : 'error'
  }
}
onMounted(loadSources)

const title = computed(() =>
  performanceAvailable.value || sourceState.value === 'loading' ? '비용 찾기' : '교통비 비교',
)

/* ---------- 탭 ---------- */

const chosenTab = ref(/** @type {'transport' | 'performance'} */ ('transport'))
const tab = computed(() => (performanceAvailable.value ? chosenTab.value : 'transport'))
/** 공연 탭을 처음 열 때 찾기 시작하고, 그 뒤에는 결과를 남겨 둔다. */
const performanceOpened = ref(false)
watch(
  tab,
  (now) => {
    if (now === 'performance') performanceOpened.value = true
  },
  { immediate: true },
)

/* ---------- 로그인이 만료되면 두 탭에서 고른 것을 함께 보관한다 ---------- */

const transport = ref(/** @type {InstanceType<typeof TransportSection> | null} */ (null))
const performance = ref(/** @type {InstanceType<typeof PerformanceSection> | null} */ (null))
const restored = ref(/** @type {any} */ (null))

const draft = useSessionDraft(() => {
  const plan = transport.value?.snapshot() ?? null
  const conditions = performance.value?.snapshot() ?? null
  return plan || conditions ? { tripId: trip.value.id, tab: tab.value, plan, conditions } : null
})
draft.restore((saved) => {
  if (saved.tripId !== trip.value.id) return
  restored.value = saved
  chosenTab.value = saved.tab ?? 'transport'
})
/** 보관한 여행의 것만 되돌린다. @param {'plan' | 'conditions'} part */
const restoredPart = (part) => (restored.value?.tripId === trip.value.id ? (restored.value[part] ?? null) : null)

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader :title="title" @back="goBack" />
    <div v-if="performanceAvailable" class="tabs">
      <SegmentedTabs v-model="chosenTab" :tabs="TABS" />
    </div>
    <!-- 여행이 바뀌면 그 여행의 날짜와 예산으로 다시 시작한다. 탭을 오가도 고른 값과 결과가 남게 감추기만 한다 -->
    <template v-if="trip.id">
      <div v-show="tab === 'transport'" class="panel">
        <TransportSection
          ref="transport"
          :key="trip.id"
          :trip="trip"
          :sources="sources"
          :source-state="sourceState"
          :restored="restoredPart('plan')"
          @reload-sources="loadSources"
        />
      </div>
      <div v-if="performanceOpened" v-show="tab === 'performance'" class="panel">
        <PerformanceSection
          ref="performance"
          :key="trip.id"
          :trip="trip"
          :restored="restoredPart('conditions')"
          @record="router.push({ path: '/record', query: { place: $event } })"
        />
      </div>
    </template>
  </FullScreenLayout>
</template>

<style scoped>
.tabs {
  flex: none;
  padding: 4px 16px 10px;
}
.panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
