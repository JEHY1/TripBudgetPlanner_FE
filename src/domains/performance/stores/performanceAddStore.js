import { defineStore } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { newIdempotencyKey } from '@/shared/api/idempotency'
import { isResultUnknown } from '@/domains/place/placeCost'

/**
 * 공연 담기의 멱등 키. 답을 받지 못했으면 상세를 닫았다 열어도 같은 키로 다시 보내고,
 * 성공했거나 서버가 거절했으면 다음에는 새 키를 쓴다(거절한 답도 그 키에 저장된다).
 */
export const usePerformanceAddStore = defineStore('performanceAdd', () => {
  /** @type {Map<string, string>} 여행과 공연마다 결과를 모르는 요청의 키 */
  const keys = new Map()

  /** 지금 여행에 담는다. @param {string} performanceId */
  async function add(performanceId) {
    const tripStore = useTripStore()
    const id = `${tripStore.trip.id}:${performanceId}`
    const key = keys.get(id) ?? newIdempotencyKey()
    keys.set(id, key)
    try {
      const place = await tripStore.addPerformance(performanceId, key)
      keys.delete(id)
      return place
    } catch (error) {
      if (!isResultUnknown(error)) keys.delete(id)
      throw error
    }
  }

  return { add }
})
