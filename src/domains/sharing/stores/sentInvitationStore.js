import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { cancelInvitation, createInvitation, listSentInvitations, lookupInvitee } from '../api'
import { createIdempotentSender } from '../send'

/** 만든 사람이 보낸 대기 중 초대. 멤버 화면이 열려 있는 동안 쓴다. */
export const useSentInvitationStore = defineStore('sentInvitations', () => {
  const tripId = ref('')
  const items = ref(/** @type {import('../api').SentInvitation[]} */ ([]))
  const loading = ref(false)
  const loaded = ref(false)
  const failed = ref(false)
  let sequence = 0
  const sender = createIdempotentSender()

  /** @param {string} id */
  async function load(id) {
    if (tripId.value !== id) clear()
    tripId.value = id
    const request = ++sequence
    loading.value = true
    failed.value = false
    try {
      const result = await listSentInvitations(id)
      if (request !== sequence) return
      items.value = result
      loaded.value = true
    } catch {
      if (request === sequence) failed.value = true
    } finally {
      if (request === sequence) loading.value = false
    }
  }

  /** 만든 사람이 바뀌었으면 화면의 역할도 맞춘다. @param {unknown} error */
  async function refreshRole(error) {
    const trips = useTripStore()
    if (error instanceof ApiError && error.code === 'TRIP_PERMISSION_DENIED') await trips.refreshTripList().catch(() => undefined)
    else if (error instanceof ApiError && error.code === 'RESOURCE_NOT_FOUND') await trips.checkTripAfterNotFound(error)
  }

  /** @param {string} id @param {string} loginId */
  async function lookup(id, loginId) {
    try {
      return await lookupInvitee(id, loginId)
    } catch (error) {
      await refreshRole(error)
      throw error
    }
  }

  /** @param {string} id @param {string} loginId */
  async function invite(id, loginId) {
    try {
      const created = await sender.run(`${id}:${loginId}`, (key, signal) => createInvitation(id, loginId, key, signal))
      if (tripId.value === id) items.value = [created, ...items.value.filter((item) => item.id !== created.id)]
    } catch (error) {
      await refreshRole(error)
      throw error
    }
  }

  /** @param {string} invitationId */
  async function cancel(invitationId) {
    const id = tripId.value
    try {
      await cancelInvitation(id, invitationId)
      if (tripId.value === id) items.value = items.value.filter((item) => item.id !== invitationId)
    } catch (error) {
      await refreshRole(error)
      // 그 사이 참여했거나 거절했으면 목록이 낡은 것이다.
      if (error instanceof ApiError && error.code === 'INVITATION_NOT_PENDING' && tripId.value === id) await load(id)
      throw error
    }
  }

  function clear() {
    sequence++
    tripId.value = ''
    items.value = []
    loading.value = false
    loaded.value = false
    failed.value = false
  }

  function reset() {
    clear()
    sender.reset()
  }

  return { tripId, items, loading, loaded, failed, load, lookup, invite, cancel, reset }
})
