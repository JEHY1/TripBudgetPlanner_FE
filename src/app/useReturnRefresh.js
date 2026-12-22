import { onBeforeUnmount, onMounted } from 'vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'

/** 화면에 돌아올 때마다 부르지 않게 두는 간격 */
export const RETURN_REFRESH_INTERVAL_MS = 30_000

/**
 * 다른 앱이나 탭에 갔다가 돌아오면 여행, 지출, 예산을 뒤에서 다시 읽는다.
 * 함께하는 사람이 그 사이 바꾼 내용을 보여 주기 위해서다.
 */
export function useReturnRefresh() {
  const auth = useAuthStore()
  const trips = useTripStore()
  let lastAt = Date.now()

  function onVisible() {
    if (document.visibilityState !== 'visible' || !auth.isAuthenticated) return
    if (Date.now() - lastAt < RETURN_REFRESH_INTERVAL_MS) return
    lastAt = Date.now()
    void trips.refreshInBackground()
  }

  onMounted(() => document.addEventListener('visibilitychange', onVisible))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
}
