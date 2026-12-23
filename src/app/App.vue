<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DeviceFrame from '@/app/layouts/DeviceFrame.vue'
import AppToast from '@/shared/components/feedback/AppToast.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useLostTrip } from '@/app/useLostTrip'
import { useReturnRefresh } from '@/app/useReturnRefresh'
import { useAnswerToast } from '@/domains/chat/composables/useAnswerToast'
import { pageKeyOf } from '@/shared/composables/useStepRoute'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const trips = useTripStore()
useAnswerToast()
useReturnRefresh()
const { relocating } = useLostTrip()

const showTripGate = computed(
  () =>
    auth.isAuthenticated &&
    !['login', 'register', 'new-trip', 'account', 'chat', 'invitation', 'invite'].includes(String(route.name)) &&
    (trips.loading || !!trips.loadError),
)

/** 오류 코드 대신 보여 줄, 사용자가 할 일 */
const loadErrorGuide = computed(() =>
  trips.loadError === 'NETWORK_ERROR' ? '인터넷 연결을 확인하고 다시 시도해 주세요.' : '잠시 뒤 다시 시도해 주세요.',
)

async function retryTrips() {
  if (!auth.user) return
  try {
    await trips.initialize(auth.user.id, true)
    if (trips.trips.length === 0) await router.replace({ name: 'home' })
  } catch {
    return
  }
}
</script>

<template>
  <DeviceFrame :blocked="relocating">
    <!-- 탭 화면은 레이아웃을 유지하고, 전체 화면 단계형 화면은 단계(step) 말고 주소가 바뀌면 새로 그린다 -->
    <RouterView v-slot="{ Component, route }">
      <component :is="Component" :key="route.matched[0]?.path === '/' ? 'tabs' : pageKeyOf(route)" />
    </RouterView>
    <div v-if="showTripGate" class="trip-gate" role="alert">
      <template v-if="trips.loadError">
        <b>여행 정보를 불러오지 못했어요.</b>
        <p>{{ loadErrorGuide }}</p>
        <button type="button" @click="retryTrips">다시 시도</button>
      </template>
      <p v-else>여행 정보를 불러오는 중이에요.</p>
    </div>
    <p v-else-if="trips.persistenceError" class="storage-warning" role="alert">
      이 브라우저에 일부 기록을 저장하지 못했어요.
    </p>
    <AppToast />
  </DeviceFrame>
</template>

<style scoped>
.trip-gate {
  position: absolute;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  background: var(--color-surface);
  text-align: center;
}
.trip-gate b {
  font-size: 18px;
}
.trip-gate p {
  color: var(--color-text-muted);
  font-size: 14px;
}
.trip-gate button {
  min-height: 48px;
  padding: 0 24px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-weight: 700;
}
.storage-warning {
  position: absolute;
  right: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 99;
  padding: 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  text-align: center;
}
</style>
