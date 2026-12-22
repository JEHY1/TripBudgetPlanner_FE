import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { leaveTrip, listMembers, removeMember } from '../api'

/** 이미 처리된 것과 같다: 그 사람이나 내가 이미 여행에서 나갔다. */
const isGone = (error) => error instanceof ApiError && error.status === 404

/** 여행 한 개의 멤버 목록. 멤버 화면이 열려 있는 동안 쓴다. */
export const useMemberStore = defineStore('tripMembers', () => {
  const tripId = ref('')
  const members = ref(/** @type {import('../api').TripMember[]} */ ([]))
  const maxMembers = ref(8)
  const loading = ref(false)
  const loaded = ref(false)
  const failed = ref(false)
  let sequence = 0

  /** 멤버 목록을 읽는다. 이미 보여 주던 목록은 답이 올 때까지 그대로 둔다. @param {string} id */
  async function load(id) {
    if (tripId.value !== id) reset()
    tripId.value = id
    const request = ++sequence
    loading.value = true
    failed.value = false
    try {
      const result = await listMembers(id)
      if (request !== sequence) return
      members.value = result.items
      maxMembers.value = result.maxMembers ?? 8
      loaded.value = true
      useTripStore().setMemberCount(id, result.items.length)
    } catch (error) {
      if (request !== sequence) return
      failed.value = true
      await useTripStore().checkTripAfterNotFound(error)
    } finally {
      if (request === sequence) loading.value = false
    }
  }

  /** 멤버를 내보낸다. 이미 나간 사람이면 내보낸 것과 같게 본다. @param {string} userId */
  async function remove(userId) {
    const id = tripId.value
    const trips = useTripStore()
    try {
      await removeMember(id, userId)
    } catch (error) {
      if (!isGone(error)) {
        if (error instanceof ApiError && error.status === 403) await trips.refreshTripList().catch(() => undefined)
        throw error
      }
      // 여행이 없어진 404일 수도 있다.
      await trips.checkTripAfterNotFound(error)
    }
    if (tripId.value === id && trips.trips.some((trip) => trip.id === id)) await load(id)
  }

  /** 여행에서 나간다. 끝나면 그 여행을 목록에서 뺀다. @param {string} id */
  async function leave(id) {
    try {
      await leaveTrip(id)
    } catch (error) {
      if (!isGone(error)) throw error
    }
    reset()
    await useTripStore().dropTrip(id)
  }

  function reset() {
    sequence++
    tripId.value = ''
    members.value = []
    loading.value = false
    loaded.value = false
    failed.value = false
  }

  return { tripId, members, maxMembers, loading, loaded, failed, load, remove, leave, reset }
})
