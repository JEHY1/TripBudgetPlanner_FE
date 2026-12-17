<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AllocationList from './components/AllocationList.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { useBudgetAllocations } from '@/domains/budget/composables/useBudgetAllocations'
import { formatWon } from '@/shared/utils/format'

const router = useRouter()
const tripStore = useTripStore()
const { trip } = storeToRefs(tripStore)
const { allocated } = useBudgetSummary()
const { placeRows, commonRows, segments } = useBudgetAllocations()
const reopening = ref(false)
const reopenError = ref<string | null>(null)

const budget = computed(() => trip.value.budget ?? 0)
const unalloc = computed(() => budget.value - allocated.value)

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
  } catch {
    reopenError.value = '여행을 다시 시작하지 못했어요. 최신 상태를 확인해 주세요.'
  } finally {
    reopening.value = false
  }
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="예산 관리" @back="goBack" />

    <div class="content no-scrollbar">
      <div v-if="trip.status === 'COMPLETED'" class="notice">
        완료한 여행의 예산은 볼 수만 있어요.
        <button type="button" :disabled="reopening" @click="reopenTrip">다시 시작</button>
      </div>
      <p v-else class="notice read-only">예산 배분 변경은 아직 지원하지 않아요.</p>
      <p v-if="reopenError" class="error" role="alert">{{ reopenError }}</p>

      <div class="card total">
        <span class="total-head">
          전체 여행 예산
        </span>
        <b class="total-amount">{{ trip.budget !== null ? formatWon(trip.budget) : '미정' }}</b>
        <span class="total-sub">
          최초 예산 {{ trip.initialBudget !== null ? formatWon(trip.initialBudget) : '미정' }} · 여행 시작 후 고정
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
      </div>

      <AllocationList
        title="장소별 예상 비용"
        :rows="placeRows"
        empty-text="탐색에서 장소를 담으면 여기서 예산을 나눌 수 있어요."
        readonly
      />
      <AllocationList
        title="여행 공통 비용"
        :rows="commonRows"
        readonly
      />

      <p class="footnote">
        전체 예산과 배정 합계가 달라도 괜찮아요. 장소별 예상 비용은 실제 이용요금과 별개인 나의 계획이에요.
      </p>
    </div>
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
.footnote {
  font-size: 12px;
  line-height: 1.7;
  color: var(--color-text-hint);
  padding: 0 4px;
}
</style>
