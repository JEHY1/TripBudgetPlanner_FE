<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import PeopleStepper from '@/shared/components/form/PeopleStepper.vue'
import PlaceCostSheet from '@/domains/place/components/PlaceCostSheet.vue'
import SavedPlaceActions from '@/domains/place/components/SavedPlaceActions.vue'
import { useSavedPlaceActions } from '@/domains/place/composables/useSavedPlaceActions'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { costText } from '@/domains/place/placeCost'
import { classifyAddPlaceNotFound } from '@/domains/place/unavailable'
import { waitOutRateLimit } from '@/domains/transport/errors'
import { formatFetchedAt } from '@/domains/transport/labels'
import { MAX_PEOPLE } from '@/domains/transport/composables/useTransportPlan'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { ApiError } from '@/shared/api/client'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'
import { getPerformance } from '../api'
import { addErrorText, performanceError } from '../errors'
import { groupPriceText, priceText, runText, venueText } from '../labels'
import { usePerformanceAddStore } from '../stores/performanceAddStore'
import PerformanceAttribution from './PerformanceAttribution.vue'

/**
 * 공연 상세. 요금 안내 원문을 보고 여행에 담은 뒤 예상 비용을 정한다.
 * 담은 공연은 상세를 받지 못해도 저장한 이름과 비용을 보여 준다.
 */
const props = defineProps({
  performanceId: { type: String, required: true },
  /** 목록에서 열었으면 받아 둔 값. 상세가 오기 전에 먼저 보여 준다. */
  listed: {
    type: /** @type {import('vue').PropType<import('../api').Performance | null>} */ (Object),
    default: null,
  },
})
const people = defineModel('people', { type: Number, default: 1 })
const emit = defineEmits(['close', 'record'])

const tripStore = useTripStore()
const toast = useToast()
const { places } = useSavedPlaces()
const saved = computed(() => places.value.find((place) => place.performanceId === props.performanceId))
const completed = computed(() => isTripCompleted(tripStore.trip))

const actions = useSavedPlaceActions(() => saved.value, { onRemoved: () => emit('close') })
const { mutating, error, visitedOn, confirmingRemove, keptExpenseText, removedPlanText } = actions

/* ---------- 상세 ---------- */

const detail = ref(/** @type {import('../api').PerformanceDetail | null} */ (null))
const loading = ref(true)
const loadError = ref(/** @type {{ text: string, canRetry: boolean } | null} */ (null))
const closing = new AbortController()
onBeforeUnmount(() => closing.abort())

async function load() {
  loading.value = true
  loadError.value = null
  try {
    detail.value = await waitOutRateLimit(
      () => getPerformance(props.performanceId, closing.signal),
      closing.signal,
      () => undefined,
    )
  } catch (cause) {
    loadError.value = performanceError(cause)
  } finally {
    loading.value = false
  }
}
onMounted(load)

const info = computed(() => detail.value ?? props.listed)
const price = computed(() => detail.value?.fee ?? props.listed)
const name = computed(() => info.value?.name ?? saved.value?.name ?? '공연 정보')
const place = computed(() => (info.value ? venueText(info.value, tripStore.regions) : (saved.value?.address ?? '')))
const statusText = computed(() => {
  const kept = saved.value ? ' 담은 내용과 예상 비용은 그대로예요.' : ' 새로 담을 수 없어요.'
  if (detail.value?.status === 'ENDED') return `끝난 공연이에요.${kept}`
  if (detail.value?.status === 'UNCONFIRMED') return `지금은 확인되지 않아요.${kept}`
  return ''
})
const outsideTrip = computed(
  () => !!info.value && (info.value.endDate < tripStore.trip.startDate || info.value.startDate > tripStore.trip.endDate),
)
const canAdd = computed(() => !saved.value && !completed.value && detail.value?.status === 'AVAILABLE')

/* ---------- 담기와 예상 비용 ---------- */

/** 예상 비용을 정하는 중. `added`면 방금 담고 이어서 정한다. */
const costing = ref(/** @type {null | 'added' | 'edit'} */ (null))

async function addToTrip() {
  if (!canAdd.value || mutating.value) return
  const tripId = tripStore.trip.id
  mutating.value = true
  error.value = null
  try {
    await usePerformanceAddStore().add(props.performanceId)
    if (saved.value) costing.value = 'added'
    // 앞서 담은 요청의 답을 다시 받았는데 그사이 여행에서 뺀 경우
    else error.value = '여행에서 빠진 공연이에요. 다시 담아 주세요.'
  } catch (cause) {
    const notFound = classifyAddPlaceNotFound(cause, {
      tripListRefreshed: !tripStore.isTripListUnverifiedAfter(cause),
      tripStillListed: tripStore.trips.some((trip) => trip.id === tripId),
    })
    error.value = addErrorText(cause, notFound)
    if (notFound === 'trip-gone') {
      toast.show(error.value, 3200)
      emit('close')
    } else if (cause instanceof ApiError && cause.code === 'PERFORMANCE_NOT_AVAILABLE') void load()
  } finally {
    mutating.value = false
  }
}

function openCost() {
  error.value = null
  costing.value = 'edit'
}

function finishCost() {
  if (costing.value === 'added') emit('close')
  else costing.value = null
}

watch(saved, (now) => {
  if (now || !costing.value) return
  costing.value = null
  error.value = '그사이 이 공연이 여행에서 빠졌어요.'
})
watch(completed, (now) => {
  if (!now || !costing.value) return
  costing.value = null
  error.value = '여행이 완료돼 예상 비용을 바꿀 수 없어요. 여행을 다시 시작해야 바꿀 수 있어요.'
})
</script>

<template>
  <ConfirmSheet
    v-if="confirmingRemove && saved"
    title="내 여행에서 뺄까요?"
    :subtitle="`담은 장소와 예산 배정에서 ‘${saved.name}’ 항목이 사라져요.`"
    confirm-label="여행에서 빼기"
    :pending="mutating"
    :error="error"
    @confirm="actions.remove"
    @close="actions.cancelRemove"
  >
    <p v-if="keptExpenseText">{{ keptExpenseText }}</p>
    <p v-if="removedPlanText">{{ removedPlanText }}</p>
  </ConfirmSheet>
  <PlaceCostSheet
    v-else-if="costing && saved"
    v-model:people="people"
    :place="saved"
    :fee="detail?.fee ?? null"
    :just-added="costing === 'added'"
    @saved="finishCost"
    @close="finishCost"
  />
  <BottomSheet v-else :title="name" :subtitle="saved ? '공연 · 내 여행에 담긴 장소' : '공연 정보'" @close="emit('close')">
    <div class="detail">
      <p v-if="statusText" class="status">{{ statusText }}</p>
      <dl v-if="info || place" class="facts">
        <div v-if="info">
          <dt>기간</dt>
          <dd>{{ runText(info) }}</dd>
        </div>
        <div v-if="place">
          <dt>장소</dt>
          <dd>{{ place }}</dd>
        </div>
        <div v-if="info?.genreName">
          <dt>분야</dt>
          <dd>{{ info.genreName }}</dd>
        </div>
      </dl>
      <p v-if="info" class="hint">
        기간 안에 매일 공연하지는 않을 수 있어요.<template v-if="outsideTrip"> 여행 기간과 겹치지 않는 공연이에요.</template>
      </p>

      <div v-if="saved" class="plan">
        <p>
          예상 비용 <b>{{ costText(saved.plannedCost) }}</b>
          <small>쓴 돈 {{ formatWon(saved.spent) }}</small>
        </p>
        <button v-if="!completed" type="button" :disabled="mutating" @click="openCost">
          {{ saved.plannedCost === null ? '정하기' : '바꾸기' }}
        </button>
      </div>

      <section v-if="price" class="fee" aria-label="요금">
        <p class="price">
          <small>1명</small> <b>{{ priceText(price) }}</b>
          <span v-if="groupPriceText(price, people)">{{ groupPriceText(price, people) }}</span>
        </p>
        <template v-if="price.priceState === 'PAID'">
          <p class="hint">자리나 조건에 따라 달라요. 시야가 가리는 자리의 금액일 수도 있으니 요금 안내를 확인해 주세요.</p>
          <PeopleStepper v-model="people" :max="MAX_PEOPLE" />
        </template>
        <template v-if="detail">
          <h3>요금 안내</h3>
          <p v-if="detail.fee.text" class="fee-text">{{ detail.fee.text }}</p>
          <p v-else class="hint">
            {{ detail.fee.priceState === 'UNCHECKED' ? '아직 요금 안내를 받지 못했어요.' : '등록된 요금 안내가 없어요.' }} 예매처에서 확인해 주세요.
          </p>
          <p v-if="detail.fee.freshness === 'SAVED' && detail.fee.checkedAt" class="hint">
            {{ formatFetchedAt(detail.fee.checkedAt) }}에 확인한 값이에요. 지금은 다를 수 있어요.
          </p>
        </template>
      </section>
      <a v-if="detail?.linkUrl" class="link" :href="detail.linkUrl" target="_blank" rel="noopener noreferrer">
        예매·안내 보기<span class="sr-only">(새 창)</span>
      </a>

      <p v-if="loading" class="hint" role="status">요금 안내를 불러오고 있어요…</p>
      <div v-else-if="loadError" class="error" role="alert">
        {{ loadError.text }}<template v-if="saved && !info"> 저장한 이름과 비용을 보여 드려요.</template>
        <button v-if="loadError.canRetry" type="button" @click="load">다시 시도</button>
      </div>
      <PerformanceAttribution />
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="completed && !saved" class="hint">완료한 여행에는 담을 수 없어요. 여행을 다시 시작해야 담을 수 있어요.</p>
    </div>

    <template #footer>
      <SavedPlaceActions
        v-if="saved && !completed"
        v-model:visited-on="visitedOn"
        :planned="saved.visit === 'planned'"
        :min-date="tripStore.trip.startDate"
        :max-date="tripStore.trip.endDate"
        :disabled="mutating"
        @record="emit('record', saved.id)"
        @save-visit="actions.saveVisit"
        @remove="actions.askRemove"
      />
      <button v-else-if="canAdd" type="button" class="add" :disabled="mutating" @click="addToTrip">
        {{ mutating ? '담는 중…' : '내 여행에 담기' }}
      </button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.detail {
  /* 숨은 글자(.sr-only)가 시트 밖으로 스크롤을 만들지 않게 기준을 둔다 */
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.status {
  padding: 10px 14px;
  border-radius: 12px;
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
  font-size: 14px;
  line-height: 1.5;
}
.facts {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
  line-height: 1.5;
}
.facts div {
  display: flex;
  gap: 12px;
}
dt {
  flex: none;
  color: var(--color-text-muted);
}
dd {
  margin: 0;
  min-width: 0;
}
.hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.plan {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 8px 8px 14px;
  border-radius: 14px;
  background: var(--color-brand-soft);
  font-size: 14px;
  line-height: 1.5;
}
.plan small {
  display: block;
  font-size: 12px;
  color: var(--color-text-muted);
}
.plan button {
  flex: none;
  min-height: 44px;
  padding: 0 14px;
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  font-weight: 700;
  color: var(--color-brand);
}
.fee {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-radius: 16px;
  background: var(--color-surface-sub);
}
.price {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  font-size: 14px;
}
.price b {
  font-size: 18px;
}
h3 {
  font-size: 14px;
  font-weight: 700;
}
.fee-text {
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-line;
}
.link {
  min-height: 48px;
  display: grid;
  place-items: center;
  border-radius: 14px;
  background: var(--color-bg);
  font-size: 15px;
  font-weight: 700;
  text-decoration: none;
  color: var(--color-text);
}
.error {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
.error button {
  min-height: 44px;
  padding: 0 6px;
  font-weight: 700;
  text-decoration: underline;
}
.add {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
.add:disabled {
  opacity: 0.5;
}
</style>
