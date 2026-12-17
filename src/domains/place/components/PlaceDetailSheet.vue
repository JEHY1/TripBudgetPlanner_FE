<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import PlaceThumb from './PlaceThumb.vue'
import { useSavedPlaces } from '../composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'
import { MAX_AMOUNT } from '@/shared/composables/useAmountInput'
import { getAttraction, type AttractionDto } from '@/domains/trip/api'
import type { Attraction } from '../types'
import { ApiError } from '@/shared/api/client'

const COST_PRESETS = [
  { label: '미정', value: 0 },
  { label: '1만', value: 10_000 },
  { label: '2만', value: 20_000 },
  { label: '3만', value: 30_000 },
  { label: '5만', value: 50_000 },
]

const props = defineProps<{ attractionId: string }>()
const emit = defineEmits<{ close: []; record: [attractionId: string] }>()

const tripStore = useTripStore()
const { places } = useSavedPlaces()
const toast = useToast()

const saved = computed(() => places.value.find((p) => p.attractionId === props.attractionId))
const attraction = ref<Attraction | null>(null)
const loading = ref(false)
const mutating = ref(false)
const error = ref<string | null>(null)

const plannedCost = ref(0)
const customInput = ref('')
const visitedOn = ref('')

function mapAttraction(dto: AttractionDto): Attraction {
  const region = tripStore.regions.find((item) => item.id === dto.regionId)?.name ?? ''
  return {
    id: dto.id,
    region,
    type: dto.type ?? dto.typeId ?? '관광지',
    name: dto.name,
    description: dto.description ?? '',
    image: dto.imageUrl,
    address: dto.address ?? '',
  }
}

const displayedAttraction = computed(() => saved.value?.attraction ?? attraction.value)

async function loadAttraction() {
  if (saved.value) {
    attraction.value = saved.value.attraction
    visitedOn.value = saved.value.visitedOn ?? ''
    return
  }
  loading.value = true
  error.value = null
  try {
    attraction.value = mapAttraction(await getAttraction(props.attractionId))
  } catch {
    error.value = '장소 정보를 불러오지 못했어요.'
  } finally {
    loading.value = false
  }
}

watch(() => props.attractionId, () => void loadAttraction(), { immediate: true })
watch(
  () => saved.value?.visitedOn,
  (date) => {
    visitedOn.value = date ?? ''
  },
)

function selectPreset(value: number) {
  plannedCost.value = value
  customInput.value = ''
}
function onCustomInput(e: Event) {
  const digits = (e.target as HTMLInputElement).value.replace(/[^0-9]/g, '')
  const value = Math.min(MAX_AMOUNT, Number(digits || 0))
  customInput.value = digits ? value.toLocaleString('ko-KR') : ''
  plannedCost.value = value
}
const isPreset = (value: number) => !customInput.value && plannedCost.value === value

async function addToTrip() {
  const item = displayedAttraction.value
  if (!item || mutating.value || tripStore.trip.completed) return
  mutating.value = true
  error.value = null
  try {
    const savedPlace = await tripStore.addPlace(item.id, plannedCost.value)
    toast.show(`${savedPlace.name}을(를) 내 여행에 담았어요.`)
    emit('close')
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 409) {
      try {
        await tripStore.refreshCurrent()
        if (saved.value) {
          toast.show('이미 여행에 담긴 장소예요.')
          return
        }
      } catch {
        error.value = '저장 결과를 확인하지 못했어요. 다시 불러와 주세요.'
        return
      }
    }
    error.value = '장소를 저장하지 못했어요. 다시 시도해 주세요.'
  } finally {
    mutating.value = false
  }
}

async function saveVisit() {
  if (!saved.value || mutating.value || tripStore.trip.completed) return
  const date = visitedOn.value || null
  if (date && (date < tripStore.trip.startDate || date > tripStore.trip.endDate)) {
    error.value = '방문일은 여행 기간 안에서 선택해 주세요.'
    return
  }
  mutating.value = true
  error.value = null
  try {
    await tripStore.setVisited(saved.value.id, date)
    toast.show(date ? '방문일을 저장했어요.' : '방문 기록을 지웠어요.')
  } catch (cause) {
    error.value =
      cause instanceof ApiError && cause.code === 'VISIT_DATE_OUTSIDE_TRIP'
        ? '방문일은 여행 기간 안에서 선택해 주세요.'
        : '방문일을 저장하지 못했어요. 다시 시도해 주세요.'
  } finally {
    mutating.value = false
  }
}

async function removeFromTrip() {
  if (!saved.value || mutating.value || tripStore.trip.completed) return
  const placeName = saved.value.name
  const placeId = saved.value.id
  mutating.value = true
  error.value = null
  try {
    await tripStore.removePlace(placeId)
    toast.show(`${placeName}을(를) 내 여행에서 뺐어요.`)
    emit('close')
  } catch {
    error.value = '장소를 제거하지 못했어요. 다시 시도해 주세요.'
  } finally {
    mutating.value = false
  }
}
</script>

<template>
  <BottomSheet
    :title="displayedAttraction?.name ?? '장소 정보'"
    :subtitle="displayedAttraction ? `${displayedAttraction.type} · ${saved ? '내 여행에 담긴 장소' : '관광지 정보'}` : ''"
    @close="emit('close')"
  >
    <p v-if="loading" class="message">장소 정보를 불러오는 중이에요.</p>
    <p v-else-if="!displayedAttraction" class="message" role="alert">
      {{ error ?? '장소 정보를 표시할 수 없어요.' }}
      <button type="button" @click="loadAttraction">다시 시도</button>
    </p>
    <template v-if="displayedAttraction">
      <div class="photo">
        <PlaceThumb :src="displayedAttraction.image" :alt="displayedAttraction.name" :icon-size="32" />
      </div>
      <p v-if="displayedAttraction.description" class="desc">{{ displayedAttraction.description }}</p>
      <p class="addr"><AppIcon name="pin" :size="15" :stroke-width="1.8" />{{ displayedAttraction.address }}</p>

      <div v-if="saved" class="stats">
        <div class="stat">
          <span>예상 비용</span><b>{{ saved.plannedCost > 0 ? formatWon(saved.plannedCost) : '미정' }}</b>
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
      <template v-if="displayedAttraction && saved && !tripStore.trip.completed">
        <button
          v-if="saved.attractionId"
          type="button"
          class="btn primary"
          :disabled="tripStore.trip.completed"
          @click="emit('record', saved.attractionId)"
        >
          이곳에서 쓴 돈 기록
        </button>
        <label class="visit-date">
          방문일
          <input
            v-model="visitedOn"
            type="date"
            :min="tripStore.trip.startDate"
            :max="tripStore.trip.endDate"
            :disabled="tripStore.trip.completed || mutating"
          />
        </label>
        <button type="button" class="btn secondary" :disabled="tripStore.trip.completed || mutating" @click="saveVisit">
          방문일 저장
        </button>
        <button
          type="button"
          class="btn text"
          :disabled="tripStore.trip.completed || mutating"
          @click="removeFromTrip"
        >
          내 여행에서 빼기
        </button>
      </template>
      <button
        v-else-if="displayedAttraction && !tripStore.trip.completed"
        type="button"
        class="btn primary"
        :disabled="mutating"
        @click="addToTrip"
      >
        내 여행에 담기
      </button>
    </template>
    <p v-if="error && displayedAttraction" class="message error" role="alert">{{ error }}</p>
  </BottomSheet>
</template>

<style scoped>
.photo {
  position: relative;
  height: 140px;
  border-radius: 16px;
  overflow: hidden;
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
