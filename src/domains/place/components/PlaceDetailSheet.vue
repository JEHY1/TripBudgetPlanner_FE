<script setup lang="ts">
import { computed, ref } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import ChipButton from '@/shared/components/form/ChipButton.vue'
import PlaceThumb from './PlaceThumb.vue'
import { findAttraction, useSavedPlaces } from '../composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'
import { formatMonthDay, todayISO } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'
import { MAX_AMOUNT } from '@/shared/composables/useAmountInput'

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

const attraction = computed(() => findAttraction(props.attractionId))
const saved = computed(() => places.value.find((p) => p.attractionId === props.attractionId))

const plannedCost = ref(0)
const customInput = ref('')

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

function addToTrip() {
  if (!attraction.value) return
  tripStore.addPlace(attraction.value.id, plannedCost.value)
  toast.show(`${attraction.value.name}을(를) 내 여행에 담았어요.`)
  emit('close')
}

function toggleVisit() {
  if (!attraction.value) return
  const wasVisited = !!saved.value?.visitedAt
  tripStore.toggleVisited(attraction.value.id, todayISO())
  toast.show(wasVisited ? '방문 기록을 지웠어요.' : '방문 완료로 표시했어요.')
}

function removeFromTrip() {
  if (!attraction.value) return
  tripStore.removePlace(attraction.value.id)
  toast.show(`${attraction.value.name}을(를) 내 여행에서 뺐어요.`)
  emit('close')
}
</script>

<template>
  <BottomSheet
    v-if="attraction"
    :title="attraction.name"
    :subtitle="`${attraction.type} · ${saved ? '내 여행에 담긴 장소' : 'TourAPI 가상 데이터'}`"
    @close="emit('close')"
  >
    <div class="photo"><PlaceThumb :src="attraction.image" :alt="attraction.name" :icon-size="32" /></div>
    <p class="desc">{{ attraction.description }}</p>
    <p class="addr"><AppIcon name="pin" :size="15" :stroke-width="1.8" />{{ attraction.address }}</p>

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
        <ChipButton v-for="p in COST_PRESETS" :key="p.label" tone="brand" :selected="isPreset(p.value)" @click="selectPreset(p.value)">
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

    <template #footer>
      <template v-if="saved">
        <button type="button" class="btn primary" @click="emit('record', attraction.id)">이곳에서 쓴 돈 기록</button>
        <button type="button" class="btn secondary" @click="toggleVisit">
          {{ saved.visitedAt ? `방문 기록 수정 (${formatMonthDay(saved.visitedAt)})` : '방문 완료로 표시' }}
        </button>
        <button v-if="saved.spent === 0" type="button" class="btn text" @click="removeFromTrip">내 여행에서 빼기</button>
      </template>
      <button v-else type="button" class="btn primary" :disabled="tripStore.trip.completed" @click="addToTrip">
        내 여행에 담기
      </button>
    </template>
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
