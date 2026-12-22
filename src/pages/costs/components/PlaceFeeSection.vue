<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import PeopleStepper from '@/shared/components/form/PeopleStepper.vue'
import PerformanceAttribution from '@/domains/performance/components/PerformanceAttribution.vue'
import { groupPriceText, priceText, runText } from '@/domains/performance/labels'
import { MAX_PERIOD_DAYS } from '@/domains/performance/period'
import PlaceCostSheet from '@/domains/place/components/PlaceCostSheet.vue'
import TourApiAttribution from '@/domains/place/components/TourApiAttribution.vue'
import { usePlaceFees } from '@/domains/place/composables/usePlaceFees'
import { availabilityText, checkedText, feeNote } from '@/domains/place/feeLabels'
import { costText } from '@/domains/place/placeCost'
import { MAX_PEOPLE } from '@/domains/transport/composables/useTransportPlan'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { diffDays, formatMonthDayWithWeekday } from '@/shared/utils/date'

/**
 * 담은 장소의 요금을 고른 기간 안에서 비용이 적은 순서로 보여 준다.
 * 읽은 금액은 제안만 하고, 사용자가 확인해야 예상 비용으로 저장한다.
 */
const props = defineProps({
  trip: { type: /** @type {import('vue').PropType<import('@/domains/trip/types').Trip>} */ (Object), required: true },
  /** 이 탭을 보고 있는지. 떠나면 이어 받기를 멈춘다. */
  active: { type: Boolean, required: true },
  /** 로그인이 만료되기 전에 보관한 기간 */
  restored: {
    type: /** @type {import('vue').PropType<import('@/domains/place/composables/usePlaceFees').Period | null>} */ (Object),
    default: null,
  },
})
const emit = defineEmits(['explore'])

const tripStore = useTripStore()
const { current } = storeToRefs(tripStore)
const people = ref(1)
const completed = computed(() => isTripCompleted(props.trip))

/** 비용을 정하는 장소와 그때의 요금. 이어 받아 목록이 바뀌어도 시트의 내용은 바꾸지 않는다. */
const costing = shallowRef(/** @type {{ id: string, fee: import('@/domains/place/placeCost').PlaceFee | null } | null} */ (null))

const fees = usePlaceFees(props.trip, {
  active: () => props.active,
  holdOrder: () => !!costing.value,
  restored: props.restored,
})
const { period, problem, result, items, error, checking } = fees
defineExpose({ snapshot: fees.snapshot })

const longTrip = computed(() => diffDays(props.trip.startDate, props.trip.endDate) >= MAX_PERIOD_DAYS)
const outsideTrip = computed(() => period.value.from < props.trip.startDate || period.value.to > props.trip.endDate)

/* ---------- 목록 ---------- */

const savedPlaces = computed(() => new Map(current.value.places.map((place) => [place.id, place])))
const feePlaces = computed(() => current.value.places.filter((place) => place.attractionId || place.performanceId))

/** 요금을 받지 못해도 담은 장소의 비용은 직접 넣을 수 있게 저장한 목록으로 대신한다. */
const rows = computed(() => {
  if (result.value) {
    return items.value.map((item) => {
      const { tripPlaceId: id, name, performanceId } = item
      return { id, name, performanceId, item, saved: savedPlaces.value.get(id) ?? null }
    })
  }
  if (!error.value) return []
  return feePlaces.value.map((place) => {
    const { id, name, performanceId } = place
    return { id, name, performanceId, item: null, saved: place }
  })
})
/** @param {import('@/domains/place/api').PlaceFeeItem['feeState']} state */
const countOf = (state) => items.value.filter((item) => item.feeState === state).length
const pendingCount = computed(() => countOf('PENDING'))
const failedCount = computed(() => countOf('FAILED'))
const checkedCount = computed(() => items.value.length - pendingCount.value - failedCount.value)
const knownCount = computed(() => items.value.filter((item) => item.fee.sortAmount !== null).length)
const unknownCount = computed(() => items.value.length - knownCount.value)

/** 불러오지 못한 곳을 사용자가 다시 시도한 횟수. 실패한 곳이 없어지거나 기간을 바꾸면 처음부터 센다. */
const failedRetries = ref(0)
watch(failedCount, (count) => {
  if (!count) failedRetries.value = 0
})
/**
 * 서버는 실패한 곳을 10분 동안 다시 부르지 않고 바로 실패로 답한다.
 * 그 안에 누르면 결과가 같으므로, 눌렸다는 것을 횟수로 알린다.
 */
const failedText = computed(() => {
  if (!failedCount.value) return ''
  const times = failedRetries.value > 1 ? `${failedRetries.value}번 ` : ''
  const failed = failedRetries.value
    ? `${times}다시 시도했지만 아직 ${failedCount.value}곳의 요금을 불러오지 못했어요.`
    : `${failedCount.value}곳의 요금을 불러오지 못했어요.`
  return `${failed} 10분쯤 뒤에 다시 시도해 주세요.`
})

/** 낭독기에는 단계가 바뀔 때만 알린다. 확인한 수는 화면에서만 바뀐다. */
const announcement = computed(() => {
  if (checking.value) return result.value ? '나머지 장소의 요금을 이어서 확인하고 있어요.' : '담은 장소의 요금을 확인하고 있어요.'
  if (!items.value.length) return ''
  return `${items.value.length}곳 중 ${knownCount.value}곳의 금액을 확인했어요. ${failedText.value}`.trim()
})

const heading = ref(/** @type {HTMLElement | null} */ (null))
/** 누른 버튼이 사라지므로 초점을 목록의 제목으로 옮긴다. */
function checkAgain() {
  heading.value?.focus({ preventScroll: true })
  fees.check()
}
function retryFailed() {
  failedRetries.value += 1
  checkAgain()
}

/* ---------- 예상 비용 ---------- */

const notice = ref('')
const costingPlace = computed(() => (costing.value && !completed.value ? savedPlaces.value.get(costing.value.id) : null))

/** @param {(typeof rows.value)[number]} row */
async function openCost(row) {
  notice.value = ''
  if (!row.saved) {
    // 다른 기기에서 담은 장소는 여행을 다시 읽어야 비용을 저장할 수 있다.
    await tripStore.refreshCurrent().catch(() => undefined)
    if (!savedPlaces.value.has(row.id)) {
      notice.value = '여행에서 이 장소를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요.'
      return
    }
  }
  costing.value = { id: row.id, fee: row.item?.fee ?? null }
}

watch(costingPlace, (now) => {
  if (now || !costing.value) return
  costing.value = null
  notice.value = completed.value
    ? '여행이 완료돼 예상 비용을 바꿀 수 없어요. 여행을 다시 시작해야 바꿀 수 있어요.'
    : '그사이 이 장소가 여행에서 빠졌어요.'
})
</script>

<template>
  <div class="content no-scrollbar">
    <p v-if="completed" class="notice">완료한 여행이라 보기만 할 수 있어요. 여행을 다시 시작해야 예상 비용을 바꿀 수 있어요.</p>

    <section class="card" aria-label="요금을 볼 기간">
      <p class="trip">
        <b>{{ trip.name }}</b>
        <span>{{ formatMonthDayWithWeekday(trip.startDate) }} – {{ formatMonthDayWithWeekday(trip.endDate) }}</span>
      </p>
      <div class="fields">
        <label>
          첫날
          <input v-model="period.from" type="date" :min="fees.today" :max="fees.lastDate" />
        </label>
        <label>
          마지막 날
          <input v-model="period.to" type="date" :min="period.from || fees.today" :max="fees.lastDate" />
        </label>
      </div>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <p v-else-if="trip.endDate < fees.today" class="hint">여행 기간이 지나 오늘부터 확인해요. 여행 날짜는 바뀌지 않아요.</p>
      <p v-else-if="outsideTrip" class="hint">여행 기간 밖의 날짜가 있어요. 여행 날짜는 바뀌지 않아요.</p>
      <p v-else-if="longTrip" class="hint">한 번에 {{ MAX_PERIOD_DAYS }}일까지 확인해요. 날짜를 바꿔 여행의 다른 날도 확인해 보세요.</p>
      <PeopleStepper v-model="people" :max="MAX_PEOPLE" />
    </section>

    <section class="results" aria-labelledby="fees-title">
      <h2 id="fees-title" ref="heading" tabindex="-1">담은 장소의 입장료</h2>
      <p class="hint">
        <template v-if="items.length && !checking">비용이 적은 순서예요. </template>쉬는 날은 확인하지 않으니 가기 전에 운영하는지 확인해 주세요.
      </p>
      <p class="sr-only" role="status">{{ announcement }}</p>

      <p v-if="checking && !result" class="notice" aria-hidden="true">담은 장소의 요금을 확인하고 있어요…</p>
      <p v-else-if="checking" class="notice" aria-hidden="true">
        {{ items.length }}곳 중 {{ checkedCount }}곳을 확인했어요. 끝나면 비용이 적은 순서로 다시 놓을게요.
      </p>
      <div v-else-if="error" class="notice" role="alert">
        <span>{{ error.text }}</span>
        <button v-if="error.canRetry" type="button" @click="checkAgain">다시 시도</button>
      </div>
      <div v-else-if="pendingCount" class="notice">
        <span>아직 확인하지 못한 곳이 {{ pendingCount }}곳 있어요.</span>
        <button type="button" @click="checkAgain">이어서 확인</button>
      </div>
      <div v-else-if="failedCount" class="notice">
        <span>{{ failedText }}</span>
        <button type="button" @click="retryFailed">다시 시도</button>
      </div>
      <p v-if="notice" class="notice" role="alert">{{ notice }}</p>

      <div v-if="result && !items.length" class="card empty">
        <p>{{ current.places.length ? '요금을 확인할 수 있는 장소가 없어요.' : '아직 담은 장소가 없어요.' }} 관광지를 담으면 요금을 모아 볼 수 있어요.</p>
        <button type="button" @click="emit('explore')">장소 탐색하기</button>
      </div>
      <p v-else-if="result && !knownCount && !checking" class="hint">
        금액을 확인한 곳이 아직 없어요. 장소마다 금액을 직접 넣을 수 있어요.
      </p>
      <p v-else-if="result && unknownCount && !checking" class="hint">
        금액을 확인하지 못한 곳이 {{ unknownCount }}곳 있어 전체 순서는 달라질 수 있어요.
      </p>

      <ul v-if="rows.length">
        <li v-for="row in rows" :key="row.id" class="card row">
          <h3>
            <small v-if="row.performanceId">공연</small>
            {{ row.name }}
          </h3>
          <template v-if="row.item">
            <p v-if="row.item.startDate && row.item.endDate" class="sub">
              {{ runText({ startDate: row.item.startDate, endDate: row.item.endDate }) }}
            </p>
            <p v-if="availabilityText(row.item)" class="availability">{{ availabilityText(row.item) }}</p>
            <p class="price">
              <small>1명</small>
              <b :class="{ unsure: row.item.fee.sortAmount === null }">{{ priceText(row.item.fee) }}</b>
              <span v-if="groupPriceText(row.item.fee, people)">{{ groupPriceText(row.item.fee, people) }}</span>
            </p>
            <p v-if="feeNote(row.item, checking)" class="hint">{{ feeNote(row.item, checking) }}</p>
            <details v-if="row.item.fee.text">
              <summary>요금 안내 원문 보기<span class="sr-only">, {{ row.name }}</span></summary>
              <p class="fee-text">{{ row.item.fee.text }}</p>
            </details>
            <p v-if="checkedText(row.item)" class="hint">{{ checkedText(row.item) }}</p>
          </template>
          <div v-if="row.saved || !completed" class="plan">
            <span v-if="row.saved">예상 비용 <b>{{ costText(row.saved.plannedCost) }}</b></span>
            <button v-if="!completed" type="button" @click="openCost(row)">
              <span class="sr-only">{{ row.name }}</span>
              {{ row.item && row.item.fee.sortAmount !== null ? '확인하고 정하기' : '직접 입력' }}
            </button>
          </div>
        </li>
      </ul>
      <TourApiAttribution v-if="rows.some((row) => !row.performanceId)" />
      <PerformanceAttribution v-if="rows.some((row) => row.performanceId)" />
    </section>
  </div>

  <PlaceCostSheet
    v-if="costing && costingPlace"
    v-model:people="people"
    :place="costingPlace"
    :fee="costing.fee"
    @saved="costing = null"
    @close="costing = null"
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
  justify-content: space-between;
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
.fields input {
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
  outline: none;
}
.empty {
  font-size: 14px;
  line-height: 1.6;
}
.empty button {
  min-height: 48px;
  border-radius: 14px;
  background: var(--color-brand);
  font-size: 15px;
  font-weight: 700;
  color: #fff;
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
  padding: 14px 16px;
  gap: 4px;
  font-size: 14px;
  line-height: 1.5;
}
h3 {
  font-size: 16px;
  font-weight: 700;
  overflow-wrap: anywhere;
}
h3 small {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--color-text-muted);
}
.sub {
  font-size: 13px;
  color: var(--color-text-muted);
}
.availability {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-notice-text);
}
.price {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  font-size: 13px;
  color: var(--color-text-body);
}
.price b {
  font-size: 16px;
  color: var(--color-brand);
}
.price b.unsure {
  font-size: 14px;
  color: var(--color-notice-text);
}
summary {
  position: relative;
  min-height: 44px;
  display: flex;
  align-items: center;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-brand);
  cursor: pointer;
}
.fee-text {
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--color-surface-sub);
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.plan {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 4px 10px;
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--color-line);
  font-size: 13px;
  color: var(--color-text-muted);
}
.plan b {
  color: var(--color-text);
}
.plan button {
  min-height: 44px;
  margin-left: auto;
  padding: 0 14px;
  border-radius: 14px;
  background: var(--color-brand-soft);
  font-size: 14px;
  font-weight: 700;
  color: var(--color-brand-strong);
}
</style>
