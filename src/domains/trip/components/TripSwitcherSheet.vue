<script setup lang="ts">
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useTripStore } from '../stores/tripStore'
import type { Trip } from '../types'
import { formatMonthDayWithWeekday, todaySeoulISO } from '@/shared/utils/date'

const emit = defineEmits<{ close: []; create: []; edit: [tripId: string] }>()
const tripStore = useTripStore()
const { trips, trip: currentTrip } = storeToRefs(tripStore)
const pendingId = ref<string | null>(null)
const error = ref<string | null>(null)

function statusOf(t: Trip) {
  if (t.status === 'COMPLETED') return '결산 완료'
  if (t.status === 'PLANNING') return '준비 중'
  return todaySeoulISO() > t.endDate ? '기간 종료 · 결산 대기' : '여행 중'
}

async function select(id: string) {
  if (pendingId.value) return
  if (id === currentTrip.value.id) {
    emit('close')
    return
  }
  pendingId.value = id
  error.value = null
  try {
    await tripStore.selectTrip(id)
    emit('close')
  } catch {
    error.value = '여행 정보를 불러오지 못했어요. 다시 시도해 주세요.'
  } finally {
    pendingId.value = null
  }
}
</script>

<template>
  <BottomSheet title="나의 여행" @close="emit('close')">
    <ul class="trips">
      <li v-for="t in trips" :key="t.id">
        <button
          type="button"
          class="trip"
          :class="{ current: t.id === currentTrip.id }"
          :disabled="!!pendingId"
          @click="select(t.id)"
        >
          <span class="text">
            <b class="ellipsis">{{ t.name }}</b>
            <small>
              {{ formatMonthDayWithWeekday(t.startDate) }} – {{ formatMonthDayWithWeekday(t.endDate) }} · {{ statusOf(t) }}
            </small>
          </span>
          <AppIcon v-if="t.id === currentTrip.id" name="check" :size="20" :stroke-width="2.4" class="check" />
        </button>
        <button
          v-if="!t.completed"
          type="button"
          class="edit"
          :aria-label="`${t.name} 편집`"
          @click="emit('edit', t.id)"
        >
          편집
        </button>
      </li>
    </ul>
    <p v-if="trips.length === 0" class="empty">아직 여행이 없어요. 새 여행을 만들어 보세요.</p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <button type="button" class="create" @click="emit('create')">새 여행 만들기</button>
    </template>
  </BottomSheet>
</template>

<style scoped>
.trips {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.trip {
  width: 100%;
  min-height: 64px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 16px;
  text-align: left;
}
.trips li {
  display: flex;
  align-items: center;
  gap: 4px;
}
.trip {
  flex: 1;
}
.edit {
  flex: none;
  min-width: 48px;
  min-height: 44px;
  border-radius: 12px;
  color: var(--color-brand);
  font-size: 13px;
  font-weight: 700;
}
.trip.current {
  background: var(--color-bg);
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
  color: var(--color-text-faint);
}
.check {
  flex: none;
  color: var(--color-brand);
}
.create {
  width: 100%;
  height: 52px;
  border-radius: 16px;
  background: var(--color-brand);
  color: #fff;
  font-size: 16px;
  font-weight: 700;
}
.empty,
.error {
  padding: 18px 12px;
  font-size: 14px;
  color: var(--color-text-muted);
}
.error {
  color: var(--color-danger);
}
</style>
