import { computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { leaveWithoutAsking } from '@/shared/composables/useLeaveConfirm'
import { useToast } from '@/shared/composables/useToast'

/** 여행이 없어도 쓸 수 있어 옮기지 않는 화면 */
const STAY_ROUTES = ['login', 'register', 'new-trip', 'account', 'notifications', 'chat', 'invitation', 'invite']

/**
 * 보던 여행이 지워졌거나 내보내져 더는 볼 수 없을 때, 알리고 다음 여행의 홈으로 옮긴다.
 * 작성 중이던 내용이 다음 여행에 저장되지 않도록 옮길 때까지 화면을 쓸 수 없게 막는다.
 * @returns {{ relocating: import('vue').ComputedRef<boolean> }}
 */
export function useLostTrip() {
  const router = useRouter()
  const trips = useTripStore()
  const toast = useToast()
  const relocating = computed(() => trips.lostTrip !== null)

  watch(
    () => trips.lostTrip,
    async (lost) => {
      if (!lost) return
      try {
        if (!STAY_ROUTES.includes(String(router.currentRoute.value.name))) {
          await leaveWithoutAsking(() => router.replace({ name: trips.trips.length ? 'home' : 'new-trip' }))
        }
        await nextTripReady(trips)
      } finally {
        // 옮기는 사이 로그아웃했거나 다른 여행까지 사라졌으면 이 안내는 하지 않는다.
        if (trips.lostTrip === lost) {
          trips.clearLostTrip()
          toast.show(`‘${lost.name}’ 여행을 더는 볼 수 없어요. 여행이 삭제됐거나 함께하기가 끝났어요.`, 5000)
        }
      }
    },
    { flush: 'sync' },
  )

  return { relocating }
}

/** 다음 여행을 고르거나, 고를 여행이 없거나, 고르지 못할 때까지 기다린다. */
function nextTripReady(trips) {
  const ready = () => !!trips.currentId || trips.trips.length === 0 || !!trips.loadError
  if (ready()) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = watch(ready, (now) => {
      if (!now) return
      stop()
      resolve(undefined)
    })
  })
}
