<script setup>
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import PeopleStepper from '@/shared/components/form/PeopleStepper.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import PerformanceDetailSheet from '@/domains/performance/components/PerformanceDetailSheet.vue'
import { usePerformanceSearch } from '@/domains/performance/composables/usePerformanceSearch'
import { COVERAGE_TEXT, collectionText, groupPriceText, priceText, runText, venueText } from '@/domains/performance/labels'
import { MAX_PERIOD_DAYS } from '@/domains/performance/period'
import { MAX_PEOPLE } from '@/domains/transport/composables/useTransportPlan'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { diffDays, formatMonthDayWithWeekday } from '@/shared/utils/date'
import { formatNumber } from '@/shared/utils/format'

/** 여행 기간의 공연을 비용이 적은 순서로 찾는다. */
const props = defineProps({
  trip: { type: /** @type {import('vue').PropType<import('@/domains/trip/types').Trip>} */ (Object), required: true },
  /** 로그인이 만료되기 전에 보관한 조건 */
  restored: {
    type: /** @type {import('vue').PropType<import('@/domains/performance/composables/usePerformanceSearch').PerformanceConditions | null>} */ (
      Object
    ),
    default: null,
  },
})
const emit = defineEmits(['record'])

const { regions, current } = storeToRefs(useTripStore())
const search = usePerformanceSearch(props.trip, props.restored)
const { conditions, problem, items, lastPage, state, error, hasMore, moreState, moreError } = search
defineExpose({ snapshot: search.snapshot })

const people = ref(1)
const completed = computed(() => isTripCompleted(props.trip))
const longTrip = computed(() => diffDays(props.trip.startDate, props.trip.endDate) >= MAX_PERIOD_DAYS)
const outsideTrip = computed(
  () => conditions.value.from < props.trip.startDate || conditions.value.to > props.trip.endDate,
)
const uncertainCount = computed(() => (lastPage.value?.unknownCount ?? 0) + (lastPage.value?.uncheckedCount ?? 0))
const collectionNote = computed(() =>
  lastPage.value ? collectionText(lastPage.value.collectedThrough ?? null, conditions.value.to) : '',
)

const savedIds = computed(
  () => new Set(current.value.places.flatMap((place) => (place.performanceId ? [place.performanceId] : []))),
)
const opened = ref(/** @type {import('@/domains/performance/api').Performance | null} */ (null))
</script>

<template>
  <div class="content no-scrollbar">
    <p v-if="completed" class="notice">완료한 여행이라 보기만 할 수 있어요. 여행을 다시 시작해야 공연을 담을 수 있어요.</p>

    <section class="card" aria-label="공연을 찾을 조건">
      <p class="trip">
        <b>{{ trip.name }}</b>
        <span>{{ formatMonthDayWithWeekday(trip.startDate) }} – {{ formatMonthDayWithWeekday(trip.endDate) }}</span>
      </p>
      <div class="fields">
        <label>
          첫날
          <input v-model="conditions.from" type="date" :min="search.today" :max="search.lastDate" />
        </label>
        <label>
          마지막 날
          <input v-model="conditions.to" type="date" :min="conditions.from || search.today" :max="search.lastDate" />
        </label>
      </div>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-else-if="trip.endDate < search.today" class="hint">여행 기간이 지나 오늘부터 찾아요. 여행 날짜는 바뀌지 않아요.</p>
      <p v-else-if="outsideTrip" class="hint">여행 기간 밖의 날짜가 있어요. 여행 날짜는 바뀌지 않아요.</p>
      <p v-else-if="longTrip" class="hint">한 번에 {{ MAX_PERIOD_DAYS }}일까지 찾아요. 날짜를 바꿔 여행의 다른 날도 찾아보세요.</p>
      <div class="fields">
        <label>
          지역
          <select v-model="conditions.regionId">
            <option value="">전체 지역</option>
            <option v-for="region in regions" :key="region.id" :value="region.id">{{ region.name }}</option>
          </select>
        </label>
        <label>
          공연이나 공연장 이름
          <input v-model="conditions.keyword" type="search" maxlength="100" placeholder="이름으로 찾기" />
        </label>
      </div>
      <PeopleStepper v-model="people" :max="MAX_PEOPLE" />
    </section>

    <section class="results" aria-labelledby="performance-title">
      <h2 id="performance-title">공연</h2>
      <p class="hint">{{ COVERAGE_TEXT }}</p>
      <p v-if="collectionNote" class="notice">{{ collectionNote }}</p>

      <p v-if="state === 'loading'" class="notice" role="status">공연을 찾고 있어요…</p>
      <div v-else-if="state === 'error' && error" class="notice" role="alert">
        <span>{{ error.text }}</span>
        <button v-if="error.canRetry" type="button" @click="search.search">다시 시도</button>
      </div>
      <p v-else-if="state === 'done' && !items.length" class="notice" role="status">
        이 조건으로 등록된 공연을 찾지 못했어요. 날짜나 지역을 바꿔 보세요.
      </p>
      <template v-else-if="lastPage">
        <p class="hint" role="status">
          {{ formatNumber(lastPage.totalElements) }}개 중 {{ formatNumber(items.length) }}개를 보고 있어요.
          <template v-if="uncertainCount">요금을 확인해야 하는 {{ formatNumber(uncertainCount) }}개는 뒤쪽에 있어요.</template>
        </p>
        <ul>
          <li v-for="item in items" :key="item.id">
            <button type="button" class="card row" @click="opened = item">
              <span class="name">
                <small v-if="item.genreName">{{ item.genreName }}</small>
                <b>{{ item.name }}</b>
              </span>
              <span class="sub">{{ venueText(item, regions) }}</span>
              <span class="sub">{{ runText(item) }}</span>
              <span class="price">
                <b :class="{ unsure: item.priceState !== 'PAID' && item.priceState !== 'FREE' }">{{ priceText(item) }}</b>
                <small v-if="groupPriceText(item, people)">{{ groupPriceText(item, people) }}</small>
                <span v-if="savedIds.has(item.id)" class="saved"><AppIcon name="check" :size="12" :stroke-width="3" />담음</span>
              </span>
            </button>
          </li>
        </ul>
        <div v-if="moreError" class="notice" role="alert">
          <span>더 불러오지 못했어요. 앞의 목록은 그대로예요.</span>
        </div>
        <button v-if="hasMore" type="button" class="more" :disabled="moreState === 'loading'" @click="search.loadMore">
          {{ moreState === 'loading' ? '불러오는 중…' : moreState === 'error' ? '다시 시도' : '더 보기' }}
        </button>
      </template>
      <PerformanceAttribution />
    </section>
  </div>

  <PerformanceDetailSheet
    v-if="opened"
    v-model:people="people"
    :performance-id="opened.id"
    :listed="opened"
    @close="opened = null"
    @record="emit('record', $event)"
  />
</template>

<style scoped>
/* 숨은 글자(.sr-only)가 이 안에서 잘리게 기준을 둔다. 없으면 바깥 화면까지 스크롤된다 */
.content {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.content > * {
  flex: none;
}
.card {
  padding: 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.notice {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-radius: 16px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 13px;
  line-height: 1.6;
}
.notice button {
  flex: none;
  min-height: 44px;
  font-weight: 700;
  color: var(--color-brand);
}
.trip {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.trip b {
  font-size: 16px;
  color: var(--color-text);
}
.fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(132px, 1fr));
  gap: 8px;
}
.fields label {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.fields input,
.fields select {
  width: 100%;
  height: 48px;
  padding: 0 10px;
  border: 1px solid var(--color-line);
  border-radius: 14px;
  background: var(--color-surface);
  font-size: 15px;
  color: var(--color-text);
}
.hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.problem {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-danger);
}
.results {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
h2 {
  padding-top: 8px;
  font-size: 17px;
  font-weight: 800;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.row {
  width: 100%;
  padding: 14px 16px;
  gap: 4px;
  text-align: left;
  font-size: 14px;
  line-height: 1.5;
}
.name {
  display: flex;
  flex-direction: column;
}
.name small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.name b {
  font-size: 16px;
}
.sub {
  font-size: 13px;
  color: var(--color-text-muted);
}
.price {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  padding-top: 4px;
}
.price b {
  font-size: 16px;
  color: var(--color-brand);
}
.price b.unsure {
  font-size: 14px;
  color: var(--color-notice-text);
}
.price small {
  font-size: 13px;
  color: var(--color-text-body);
}
.saved {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  background: var(--color-brand-soft);
  font-size: 12px;
  font-weight: 700;
  color: var(--color-brand-strong);
}
.more {
  min-height: 48px;
  border-radius: 16px;
  background: var(--color-surface);
  font-size: 15px;
  font-weight: 700;
}
.more:disabled {
  opacity: 0.5;
}
</style>
