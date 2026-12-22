import { useRouter } from 'vue-router'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'

/** 초대로 참여한 여행을 열어 준다. */
export function useJoinTrip() {
  const router = useRouter()
  const trips = useTripStore()
  const toast = useToast()

  /**
   * 참여가 끝난 뒤 여행 목록을 다시 읽고 그 여행의 홈을 연다. 목록을 읽지 못하면 앱의 다시 시도 화면이 뜬다.
   * @param {import('../api').JoinResult} joined
   */
  async function openJoinedTrip(joined) {
    toast.show(joined.alreadyMember ? '이미 함께하는 여행이에요.' : `‘${joined.trip.name}’ 여행에 참여했어요.`, 3200)
    await trips.enterTrip(joined.tripId).catch(() => undefined)
    await router.replace({ name: 'home' })
  }

  return { openJoinedTrip }
}
