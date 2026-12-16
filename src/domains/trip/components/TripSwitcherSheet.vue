<script setup lang="ts">
import { storeToRefs } from 'pinia'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useTripStore } from '../stores/tripStore'
import type { Trip } from '../types'
import { diffDays, formatMonthDayWithWeekday, todayISO } from '@/shared/utils/date'

const emit = defineEmits<{ close: []; create: [] }>()
const tripStore = useTripStore()
const { trips, trip: currentTrip } = storeToRefs(tripStore)

function statusOf(t: Trip) {
  if (t.completed) return '결산 완료'
  const today = todayISO()
  if (diffDays(t.startDate, today) < 0) return '준비 중'
  if (diffDays(t.endDate, today) > 0) return '여행 종료'
  return '여행 중'
}

function select(id: string) {
  tripStore.selectTrip(id)
  emit('close')
}
</script>

<template>
  <BottomSheet title="나의 여행" @close="emit('close')">
    <ul class="trips">
      <li v-for="t in trips" :key="t.id">
        <button type="button" class="trip" :class="{ current: t.id === currentTrip.id }" @click="select(t.id)">
          <span class="text">
            <b class="ellipsis">{{ t.name }}</b>
            <small>
              {{ formatMonthDayWithWeekday(t.startDate) }} – {{ formatMonthDayWithWeekday(t.endDate) }} · {{ statusOf(t) }}
            </small>
          </span>
          <AppIcon v-if="t.id === currentTrip.id" name="check" :size="20" :stroke-width="2.4" class="check" />
        </button>
      </li>
    </ul>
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
</style>
