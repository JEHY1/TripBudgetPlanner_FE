<script setup>
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { formatMonthDayWithWeekday } from '@/shared/utils/date'
import { useChatStore } from '../stores/chatStore'

/** 대화를 볼 여행을 고른다. `saving`이면 "여행 없음" 대화의 추천 장소를 담을 여행을 고르는 중이다. */
const props = defineProps({
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'chosen', 'create'])

const chat = useChatStore()
const { selectedTrip } = storeToRefs(chat)
const { trips } = storeToRefs(useTripStore())
const SUBTITLE = {
  saving: '앱의 현재 여행도 함께 바뀌고, 이 대화는 그대로 이어져요.',
  browsing: '대화는 여행마다 따로 이어져요. 앱의 현재 여행도 함께 바뀌어요.',
}
const pendingId = ref(/** @type {string | null} */ (null))
const error = ref('')

/**
 * 결산이 끝난 여행에는 담을 수 없다.
 * @param {{ status: string }} trip
 */
const isBlocked = (trip) => props.saving && isTripCompleted(/** @type {any} */ (trip))

/** @param {string | null} tripId */
async function choose(tripId) {
  if (pendingId.value) return
  pendingId.value = tripId
  error.value = ''
  try {
    if (props.saving && tripId) await chat.chooseSaveTrip(tripId)
    else await chat.chooseTrip(tripId)
    emit('chosen', tripId)
  } catch {
    error.value = '여행 정보를 불러오지 못했어요. 다시 시도해 주세요.'
  } finally {
    pendingId.value = null
  }
}
</script>

<template>
  <BottomSheet
    :title="saving ? '어느 여행에 담을까요?' : '어떤 여행의 대화를 볼까요?'"
    :subtitle="trips.length ? SUBTITLE[saving ? 'saving' : 'browsing'] : undefined"
    @close="emit('close')"
  >
    <p v-if="!trips.length" class="empty">
      아직 만든 여행이 없어요. {{ saving ? '여행을 만들면 추천 장소를 담을 수 있어요.' : '여행을 만들면 일정과 예산에 맞춰 답해 드려요.' }}
    </p>
    <ul class="options">
      <li v-for="trip in trips" :key="trip.id">
        <button
          type="button"
          class="option"
          :class="{ current: trip.id === selectedTrip?.id }"
          :aria-current="trip.id === selectedTrip?.id ? 'true' : undefined"
          :disabled="!!pendingId || isBlocked(trip)"
          @click="choose(trip.id)"
        >
          <span class="text">
            <b class="ellipsis">{{ trip.name }}</b>
            <small>
              {{ formatMonthDayWithWeekday(trip.startDate) }} – {{ formatMonthDayWithWeekday(trip.endDate) }}
              <template v-if="isTripCompleted(trip)"> · 결산 완료{{ saving ? '(담을 수 없어요)' : '' }}</template>
              <template v-if="pendingId === trip.id"> · 불러오는 중이에요…</template>
            </small>
          </span>
          <AppIcon v-if="trip.id === selectedTrip?.id" name="check" :size="20" :stroke-width="2.4" class="check" />
        </button>
      </li>
      <li v-if="!saving && trips.length">
        <button
          type="button"
          class="option"
          :class="{ current: !selectedTrip }"
          :aria-current="!selectedTrip ? 'true' : undefined"
          :disabled="!!pendingId"
          @click="choose(null)"
        >
          <span class="text">
            <b>여행 없이 물어보기</b>
            <small>여행 정보를 보내지 않고 질문에만 답해요.</small>
          </span>
          <AppIcon v-if="!selectedTrip" name="check" :size="20" :stroke-width="2.4" class="check" />
        </button>
      </li>
    </ul>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <button type="button" class="create" :class="{ primary: !trips.length }" @click="emit('create')">새 여행 만들기</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.options {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.option {
  width: 100%;
  min-height: 60px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 16px;
  text-align: left;
}
.option.current {
  background: var(--color-bg);
}
.option:disabled {
  opacity: 0.55;
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.text b {
  font-size: 15px;
  font-weight: 600;
}
.text small {
  font-size: 12px;
  color: var(--color-text-muted);
}
.check {
  flex: none;
  color: var(--color-brand);
}
.empty,
.error {
  padding: 8px 4px 12px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.error {
  color: var(--color-danger);
}
.create {
  width: 100%;
  min-height: 52px;
  border-radius: 16px;
  background: var(--color-bg);
  font-size: 16px;
  font-weight: 700;
}
.create.primary {
  background: var(--color-brand);
  color: #fff;
}
</style>
