<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import PlaceThumb from './PlaceThumb.vue'
import TourApiAttribution from './TourApiAttribution.vue'
import { useSavedPlaces } from '../composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'
import { MAX_AMOUNT } from '@/shared/composables/useAmountInput'
import { getAttraction } from '@/domains/trip/api'
import { toAttraction } from '../mappers'
import { visitReferenceDate, visitStateOf } from '../visit'
import type { Attraction } from '../types'
import { ApiError } from '@/shared/api/client'
import { useAttractionCatalogStore } from '../stores/attractionCatalogStore'
import {
  ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE,
  ATTRACTION_UNAVAILABLE_MESSAGE,
  classifyAddPlaceNotFound,
  isAttractionGoneError,
} from '../unavailable'

const COST_PRESETS: Array<{ label: string; value: number | null }> = [
  { label: '미정', value: null },
  { label: '1만', value: 10_000 },
  { label: '2만', value: 20_000 },
  { label: '3만', value: 30_000 },
  { label: '5만', value: 50_000 },
]

const props = defineProps<{ attractionId: string }>()
const emit = defineEmits<{ close: []; record: [tripPlaceId: string] }>()

const tripStore = useTripStore()
const { places } = useSavedPlaces()
const toast = useToast()
const catalog = useAttractionCatalogStore()

const saved = computed(() => places.value.find((p) => p.attractionId === props.attractionId))
const attraction = ref<Attraction | null>(null)
const loading = ref(false)
const mutating = ref(false)
const error = ref<string | null>(null)
/** 비활성(D14) 관광지: 상세 조회가 404였다. 다시 시도 대신 안내만 보여 준다. */
const unavailable = ref(false)

/** 담을 때 저장할 예상 비용 (null = 미정) */
const plannedCost = ref<number | null>(null)
const customInput = ref('')
const visitedOn = ref('')
/** 같은 장소 담기 재시도에는 같은 Idempotency-Key를 쓴다. */
let addIdempotency: { attractionId: string; plannedCost: number | null; key: string } | null = null

const displayedAttraction = computed(() => saved.value?.attraction ?? attraction.value)

/**
 * 담은 장소는 서버 스냅샷(name/address/imageUrl)을 그대로 보여 주고 관광지 상세를 다시 조회하지 않는다.
 * 원본 관광지가 비활성(404)이어도 담은 장소는 그대로 남는다(D14).
 */
async function loadAttraction() {
  unavailable.value = false
  if (saved.value) {
    attraction.value = saved.value.attraction
    visitedOn.value = saved.value.visitedOn ?? ''
    return
  }
  loading.value = true
  error.value = null
  const attractionId = props.attractionId
  try {
    attraction.value = toAttraction(await getAttraction(attractionId), tripStore.regions, tripStore.attractionTypes)
  } catch (cause) {
    if (isAttractionGoneError(cause)) {
      attraction.value = null
      unavailable.value = true
      error.value = ATTRACTION_UNAVAILABLE_MESSAGE
      catalog.markUnavailable(attractionId)
      return
    }
    error.value =
      cause instanceof ApiError && cause.status === 401
        ? '로그인이 만료됐어요. 다시 로그인해 주세요.'
        : '장소 정보를 불러오지 못했어요.'
  } finally {
    loading.value = false
  }
}

watch(() => props.attractionId, () => void loadAttraction(), { immediate: true })
// 여행 정보가 늦게 도착해 담은 장소로 확인되면 스냅샷 표시로 바꾸고 조회 오류는 지운다.
watch(
  () => !!saved.value,
  (isSaved) => {
    if (isSaved && (unavailable.value || error.value)) {
      unavailable.value = false
      error.value = null
    }
  },
)
watch(
  () => saved.value?.visitedOn,
  (date) => {
    visitedOn.value = date ?? ''
  },
)

function selectPreset(value: number | null) {
  plannedCost.value = value
  customInput.value = ''
}
function onCustomInput(e: Event) {
  const digits = (e.target as HTMLInputElement).value.replace(/[^0-9]/g, '')
  const value = Math.min(MAX_AMOUNT, Number(digits || 0))
  customInput.value = digits ? value.toLocaleString('ko-KR') : ''
  plannedCost.value = digits ? value : null
}
const isPreset = (value: number | null) => !customInput.value && plannedCost.value === value

/** 장소 쓰기 오류 안내. 분기는 Problem `code`로만 한다. */
function placeErrorText(cause: unknown, fallback: string) {
  if (!(cause instanceof ApiError)) return fallback
  if (cause.code === 'TRIP_COMPLETED') return '완료한 여행은 수정할 수 없어요. 리포트에서 여행을 다시 시작해 주세요.'
  // 412: 스토어가 최신 여행·장소를 다시 불러온 뒤이므로 다시 누르면 새 version으로 보낸다.
  if (cause.status === 412 || cause.code === 'VERSION_CONFLICT') return '여행 정보가 다른 곳에서 바뀌어 최신 정보를 다시 불러왔어요. 확인한 뒤 다시 시도해 주세요.'
  // 428/400 INVALID_IF_MATCH: If-Match 누락·형식 오류(구현 오류). 다시 불러온 뒤 재시도하도록 안내한다.
  if (cause.status === 428 || cause.code === 'INVALID_IF_MATCH') return '여행 정보를 확인하지 못했어요. 화면을 새로고침한 뒤 다시 시도해 주세요.'
  if (cause.status === 404) return '여행이나 장소를 찾을 수 없어요. 목록을 새로고침했어요.'
  if (cause.code === 'NETWORK_ERROR') return '서버에 연결할 수 없어요. 다시 시도해 주세요.'
  if (cause.code === 'IDEMPOTENCY_IN_PROGRESS') return '이전 요청을 처리하고 있어요. 잠시 뒤 다시 시도해 주세요.'
  return fallback
}

async function addToTrip() {
  const item = displayedAttraction.value
  if (!item || mutating.value || tripStore.trip.status === 'COMPLETED') return
  mutating.value = true
  error.value = null
  if (
    !addIdempotency ||
    addIdempotency.attractionId !== item.id ||
    addIdempotency.plannedCost !== plannedCost.value
  ) {
    addIdempotency = { attractionId: item.id, plannedCost: plannedCost.value, key: crypto.randomUUID() }
  }
  const tripId = tripStore.trip.id
  try {
    const savedPlace = await tripStore.addPlace(item.id, addIdempotency.key, plannedCost.value)
    addIdempotency = null
    toast.show(`${savedPlace.name}을(를) 내 여행에 담았어요.`)
    emit('close')
  } catch (cause) {
    // 404 뒤 스토어가 여행 목록을 새로 불러온다. 여행이 남아 있으면 비활성 관광지(D14)다.
    const notFound = saved.value
      ? null
      : classifyAddPlaceNotFound(cause, {
          tripListRefreshed: !tripStore.isTripListUnverifiedAfter(cause),
          tripStillListed: tripStore.trips.some((t) => t.id === tripId),
        })
    if (notFound === 'attraction-gone') {
      addIdempotency = null
      catalog.markUnavailable(item.id)
      toast.show(`${ATTRACTION_UNAVAILABLE_MESSAGE} 목록을 새로 불러왔어요.`)
      emit('close')
      return
    }
    if (notFound === 'unknown') {
      // 여행 목록을 다시 불러오지 못해 원인을 알 수 없다: 비활성 표시·목록 새로고침 없이 다시 시도를 안내한다.
      error.value = ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE
      return
    }
    if (saved.value) {
      // 담기는 성공했고 이어진 예상 비용 저장만 실패한 경우
      addIdempotency = null
      error.value = placeErrorText(cause, '장소는 담았지만 예상 비용은 저장하지 못했어요. 예산 관리에서 다시 정해 주세요.')
    } else {
      error.value = placeErrorText(cause, '장소를 저장하지 못했어요. 다시 시도해 주세요.')
    }
  } finally {
    mutating.value = false
  }
}

async function saveVisit() {
  if (!saved.value || mutating.value || tripStore.trip.status === 'COMPLETED') return
  const date = visitedOn.value || null
  if (date && (date < tripStore.trip.startDate || date > tripStore.trip.endDate)) {
    error.value = '방문일은 여행 기간 안에서 선택해 주세요.'
    return
  }
  mutating.value = true
  error.value = null
  try {
    await tripStore.setVisited(saved.value.id, date)
    toast.show(
      !date
        ? '방문일을 지웠어요.'
        : visitStateOf(date, visitReferenceDate(tripStore.trip)) === 'planned'
          ? '방문 예정일을 저장했어요.'
          : '방문일을 저장했어요.',
    )
  } catch (cause) {
    error.value =
      cause instanceof ApiError && cause.code === 'VISIT_DATE_OUTSIDE_TRIP'
        ? '방문일은 여행 기간 안에서 선택해 주세요.'
        : placeErrorText(cause, '방문일을 저장하지 못했어요. 다시 시도해 주세요.')
  } finally {
    mutating.value = false
  }
}

/* ---------- 여행에서 빼기 (확인 뒤 실행) ---------- */

const confirmingRemove = ref(false)
const canRemove = computed(() => !!saved.value && tripStore.trip.status !== 'COMPLETED')

/**
 * 장소 빼기는 소프트 삭제다: 소비는 장소 이름과 함께 남고, 예상 비용·방문일은 같은 장소를
 * 다시 담으면 돌아온다(openapi `DELETE /places/{id}`, `POST /places`의 복원).
 */
const keptExpenseText = computed(() => {
  const keeps = '지워지지 않아요. 내역과 쓴 돈 합계, 리포트에 장소 이름으로 그대로 남아요.'
  if (tripStore.current.expensesError) return `이 장소에 기록한 소비가 있다면 ${keeps}`
  const count = tripStore.current.expenses.filter((item) => item.tripPlaceId === saved.value?.id).length
  return count > 0 ? `이 장소에 기록한 소비 ${count}건(${formatWon(saved.value?.spent ?? 0)})은 ${keeps}` : null
})
const removedPlanText = computed(() => {
  const items = [
    saved.value && saved.value.plannedCost !== null ? '예상 비용' : null,
    saved.value?.visitedOn ? '방문일' : null,
  ].filter(Boolean)
  return items.length
    ? `저장한 ${items.join('과 ')}도 함께 빠져요. 같은 장소를 다시 담으면 돌아와요.`
    : null
})

function askRemove() {
  error.value = null
  confirmingRemove.value = true
}

function cancelRemove() {
  error.value = null
  confirmingRemove.value = false
}

async function removeFromTrip() {
  if (!saved.value || mutating.value || tripStore.trip.status === 'COMPLETED') return
  const placeName = saved.value.name
  const placeId = saved.value.id
  mutating.value = true
  error.value = null
  try {
    await tripStore.removePlace(placeId)
    toast.show(`${placeName}을(를) 내 여행에서 뺐어요.`)
    emit('close')
  } catch (cause) {
    error.value = placeErrorText(cause, '장소를 제거하지 못했어요. 다시 시도해 주세요.')
  } finally {
    mutating.value = false
  }
}
</script>

<template>
  <ConfirmSheet
    v-if="confirmingRemove && saved && canRemove"
    title="내 여행에서 뺄까요?"
    :subtitle="`‘${saved.name}’이(가) 담은 장소와 예산 배정에서 사라져요.`"
    confirm-label="여행에서 빼기"
    :pending="mutating"
    :error="error"
    @confirm="removeFromTrip"
    @close="cancelRemove"
  >
    <p v-if="keptExpenseText">{{ keptExpenseText }}</p>
    <p v-if="removedPlanText">{{ removedPlanText }}</p>
  </ConfirmSheet>
  <BottomSheet
    v-else
    :title="displayedAttraction?.name ?? '장소 정보'"
    :subtitle="displayedAttraction ? `${displayedAttraction.type ?? '관광지'} · ${saved ? '내 여행에 담긴 장소' : '관광지 정보'}` : ''"
    @close="emit('close')"
  >
    <p v-if="loading" class="message">장소 정보를 불러오는 중이에요.</p>
    <div v-else-if="!displayedAttraction && unavailable" class="unavailable" role="alert">
      <AppIcon name="pin" :size="28" :stroke-width="1.7" />
      <b>{{ ATTRACTION_UNAVAILABLE_MESSAGE }}</b>
      <p>관광지 정보가 원본에서 내려가 더 이상 볼 수 없어요. 목록을 새로 불러왔어요.</p>
    </div>
    <p v-else-if="!displayedAttraction" class="message" role="alert">
      {{ error ?? '장소 정보를 표시할 수 없어요.' }}
      <button type="button" @click="loadAttraction">다시 시도</button>
    </p>
    <template v-if="displayedAttraction">
      <div class="photo">
        <PlaceThumb :src="displayedAttraction.image" :alt="displayedAttraction.name" :icon-size="32" />
      </div>
      <p v-if="displayedAttraction.description" class="desc">{{ displayedAttraction.description }}</p>
      <p v-if="displayedAttraction.address" class="addr"><AppIcon name="pin" :size="15" :stroke-width="1.8" />{{ displayedAttraction.address }}</p>
      <TourApiAttribution class="attribution" />

      <div v-if="saved" class="stats">
        <div class="stat">
          <span>예상 비용</span><b>{{ saved.plannedCost !== null ? formatWon(saved.plannedCost) : '미정' }}</b>
        </div>
        <div class="stat">
          <span>쓴 돈</span><b :class="{ over: saved.over }">{{ formatWon(saved.spent) }}</b>
        </div>
      </div>

      <div v-else class="cost-box">
        <div class="cost-head">
          <b>이곳에 쓸 예상 비용</b>
          <span>이용요금 미확인</span>
        </div>
        <div class="presets">
          <ChipButton
            v-for="p in COST_PRESETS"
            :key="p.label"
            tone="brand"
            :selected="isPreset(p.value)"
            @click="selectPreset(p.value)"
          >
            {{ p.label }}
          </ChipButton>
        </div>
        <label class="custom">
          <input
            :value="customInput"
            inputmode="numeric"
            placeholder="직접 입력"
            aria-label="예상 비용 직접 입력"
            @input="onCustomInput"
          />
          <span>원</span>
        </label>
      </div>
    </template>

    <template #footer>
      <template v-if="displayedAttraction && saved && tripStore.trip.status !== 'COMPLETED'">
        <button
          type="button"
          class="btn primary"
          @click="emit('record', saved.id)"
        >
          이곳에서 쓴 돈 기록
        </button>
        <label class="visit-date">
          <span>방문일<em v-if="saved.visit === 'planned'"> · 방문 예정</em></span>
          <input
            v-model="visitedOn"
            type="date"
            :min="tripStore.trip.startDate"
            :max="tripStore.trip.endDate"
            :disabled="mutating"
          />
        </label>
        <button type="button" class="btn secondary" :disabled="mutating" @click="saveVisit">
          방문일 저장
        </button>
        <button
          type="button"
          class="btn text"
          :disabled="mutating"
          @click="askRemove"
        >
          내 여행에서 빼기
        </button>
      </template>
      <button
        v-else-if="displayedAttraction && tripStore.trip.status !== 'COMPLETED'"
        type="button"
        class="btn primary"
        :disabled="mutating"
        @click="addToTrip"
      >
        내 여행에 담기
      </button>
      <button v-if="!loading && !displayedAttraction && unavailable" type="button" class="btn secondary" @click="emit('close')">
        닫기
      </button>
    </template>
    <p v-if="error && displayedAttraction" class="message error" role="alert">{{ error }}</p>
  </BottomSheet>
</template>

<style scoped>
.photo {
  position: relative;
  height: 180px;
  border-radius: 16px;
  overflow: hidden;
}
.attribution {
  margin-top: 8px;
}
.unavailable {
  padding: 24px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  text-align: center;
  color: var(--color-text-faint);
}
.unavailable b {
  font-size: 16px;
  color: var(--color-text);
}
.unavailable p {
  font-size: 14px;
  line-height: 1.5;
}
.desc {
  margin-top: 14px;
  font-size: 15px;
  line-height: 1.6;
  color: var(--color-text-sub);
}
.addr {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.message {
  padding: 16px 4px;
  color: var(--color-text-muted);
  font-size: 14px;
  line-height: 1.5;
}
.message button {
  margin-left: 6px;
  color: var(--color-brand);
  font-weight: 700;
}
.message.error {
  color: var(--color-danger);
}
.visit-date {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 4px 8px;
  color: var(--color-text-muted);
  font-size: 13px;
}
.visit-date em {
  font-style: normal;
  font-weight: 700;
  color: var(--color-brand);
}
.visit-date input {
  height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: var(--color-bg);
  color: var(--color-text);
  font-size: 15px;
}
.stats {
  margin-top: 14px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.stat {
  background: var(--color-surface-sub);
  border-radius: 14px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.stat span {
  font-size: 12px;
  color: var(--color-text-faint);
}
.stat b {
  font-size: 15px;
  font-weight: 700;
}
.stat b.over {
  color: var(--color-warn);
}

.cost-box {
  margin-top: 14px;
  background: var(--color-surface-sub);
  border-radius: 16px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cost-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.cost-head b {
  font-size: 14px;
  font-weight: 700;
}
.cost-head span {
  font-size: 12px;
  color: var(--color-text-faint);
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.custom {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 48px;
  padding: 0 14px;
  border-radius: 12px;
  background: var(--color-surface);
  font-size: 15px;
  color: var(--color-text-muted);
}
.custom input {
  flex: 1;
  border: 0;
  background: none;
  outline: none;
  font-size: 16px;
  font-weight: 600;
  color: var(--color-text);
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
.btn.primary:disabled {
  opacity: 0.4;
}
.btn:disabled {
  opacity: 0.5;
}
.btn.secondary {
  background: var(--color-bg);
  color: var(--color-text);
}
.btn.text {
  height: 40px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-muted);
}
</style>
