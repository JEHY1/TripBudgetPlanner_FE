<script setup lang="ts">
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import { useTripStore } from '../stores/tripStore'
import { isTripOwner, isTripShared, OWNER_ONLY_MESSAGE, type Trip } from '../types'
import { formatMonthDayWithWeekday, todaySeoulISO } from '@/shared/utils/date'
import { ApiError } from '@/shared/api/client'

const emit = defineEmits<{
  close: []
  create: []
  edit: [tripId: string]
  /** 마지막 여행을 지워 남은 여행이 없다 */
  emptied: []
}>()
const tripStore = useTripStore()
const { trips, trip: currentTrip } = storeToRefs(tripStore)
const pendingId = ref<string | null>(null)
const confirmDeleteId = ref<string | null>(null)
const error = ref<string | null>(null)

function statusOf(t: Trip) {
  if (t.status === 'COMPLETED') return '결산 완료'
  if (t.status === 'PLANNING') return '준비 중'
  return todaySeoulISO() > t.endDate ? '기간 종료 · 결산 대기' : '여행 중'
}

function deleteErrorText(cause: unknown) {
  if (!(cause instanceof ApiError)) return '여행을 삭제하지 못했어요. 다시 시도해 주세요.'
  if (cause.code === 'VERSION_CONFLICT') return '여행 정보가 다른 곳에서 바뀌었어요. 최신 정보를 확인하고 다시 삭제해 주세요.'
  if (cause.code === 'TRIP_PERMISSION_DENIED') return OWNER_ONLY_MESSAGE
  if (cause.code === 'NETWORK_ERROR') return '서버에 연결할 수 없어요. 다시 시도해 주세요.'
  return '여행을 삭제하지 못했어요. 다시 시도해 주세요.'
}

/** 함께 쓰는 여행이면 누구의 여행인지 */
function sharedText(t: Trip) {
  if (!isTripOwner(t)) return t.owner ? `${t.owner.nickname} 님의 여행` : '함께하는 여행'
  return isTripShared(t) ? `${t.memberCount}명이 함께해요` : null
}

async function remove(id: string) {
  if (pendingId.value) return
  pendingId.value = id
  error.value = null
  try {
    await tripStore.deleteTrip(id)
    confirmDeleteId.value = null
    if (trips.value.length === 0) emit('emptied')
  } catch (cause) {
    error.value = deleteErrorText(cause)
  } finally {
    pendingId.value = null
  }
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
  } catch (cause) {
    error.value =
      cause instanceof ApiError && cause.status === 404
        ? '더는 볼 수 없는 여행이에요. 삭제됐거나 함께하기가 끝났어요.'
        : '여행 정보를 불러오지 못했어요. 다시 시도해 주세요.'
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
            <small v-if="sharedText(t)" class="shared ellipsis">{{ sharedText(t) }}</small>
          </span>
          <AppIcon v-if="t.id === currentTrip.id" name="check" :size="20" :stroke-width="2.4" class="check" />
        </button>
        <button
          v-if="isTripOwner(t) && t.status !== 'COMPLETED'"
          type="button"
          class="edit"
          :aria-label="`${t.name} 편집`"
          @click="emit('edit', t.id)"
        >
          편집
        </button>
        <button
          v-if="isTripOwner(t)"
          type="button"
          class="delete"
          :aria-label="`${t.name} 삭제`"
          :disabled="!!pendingId"
          @click="confirmDeleteId = confirmDeleteId === t.id ? null : t.id"
        >
          삭제
        </button>
        <div v-if="confirmDeleteId === t.id && isTripOwner(t)" class="confirm" role="alertdialog" :aria-label="`${t.name} 삭제 확인`">
          <p>‘{{ t.name }}’ 여행을 삭제할까요? 삭제한 여행은 목록에서 사라지고 다시 열 수 없어요. 이 여행의 챗봇 대화도 함께 삭제되고 되돌릴 수 없어요.<template v-if="isTripShared(t)"> 함께하는 사람도 더는 볼 수 없어요.</template></p>
          <div class="confirm-actions">
            <button type="button" class="cancel" :disabled="!!pendingId" @click="confirmDeleteId = null">취소</button>
            <button type="button" class="danger" :disabled="!!pendingId" @click="remove(t.id)">
              {{ pendingId === t.id ? '삭제 중…' : '삭제' }}
            </button>
          </div>
        </div>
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
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.delete {
  flex: none;
  min-width: 48px;
  min-height: 44px;
  border-radius: 12px;
  color: var(--color-danger);
  font-size: 13px;
  font-weight: 700;
}
.confirm {
  flex-basis: 100%;
  margin: 0 0 8px;
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--color-danger-soft);
  font-size: 13px;
  line-height: 1.5;
}
.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
.confirm-actions button {
  min-height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  font-weight: 700;
}
.confirm-actions .danger {
  background: var(--color-danger);
  color: #fff;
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
.text .shared {
  color: var(--color-brand-strong);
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
