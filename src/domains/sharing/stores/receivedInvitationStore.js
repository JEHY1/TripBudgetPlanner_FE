import { ref } from 'vue'
import { defineStore } from 'pinia'
import { acceptInvitation, declineInvitation, getInvitation, listReceivedInvitations } from '../api'
import { createIdempotentSender } from '../send'
import { useSharingStore } from './sharingStore'

/** 내가 받은 대기 중 초대 */
export const useReceivedInvitationStore = defineStore('receivedInvitations', () => {
  const items = ref(/** @type {import('../api').ReceivedInvitation[]} */ ([]))
  const loading = ref(false)
  const failed = ref(false)
  let sequence = 0
  const sender = createIdempotentSender()

  /** 여행 공유가 없는 이전 서버면 부르지 않는다. */
  async function load() {
    const request = ++sequence
    loading.value = true
    failed.value = false
    try {
      const sharing = useSharingStore()
      await sharing.ensure()
      if (request !== sequence || !sharing.supported) return
      const result = await listReceivedInvitations()
      if (request === sequence) items.value = result
    } catch {
      if (request === sequence) failed.value = true
    } finally {
      if (request === sequence) loading.value = false
    }
  }

  /** @param {string} id */
  const drop = (id) => {
    items.value = items.value.filter((item) => item.id !== id)
  }

  /** 초대 하나를 지금 상태로 읽는다. 끝난 초대는 받은 목록에서 뺀다. @param {string} id */
  async function read(id) {
    const invitation = await getInvitation(id)
    if (invitation.status !== 'PENDING') drop(id)
    return invitation
  }

  /** @param {string} id */
  async function accept(id) {
    const result = await sender.run(id, (key, signal) => acceptInvitation(id, key, signal))
    drop(id)
    return result
  }

  /** @param {string} id */
  async function decline(id) {
    await declineInvitation(id)
    drop(id)
  }

  function reset() {
    sequence++
    items.value = []
    loading.value = false
    failed.value = false
    sender.reset()
  }

  return { items, loading, failed, load, read, accept, decline, reset }
})
