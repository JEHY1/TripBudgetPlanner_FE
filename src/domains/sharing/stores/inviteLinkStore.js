import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError } from '@/shared/api/client'
import { acceptInviteLink, previewInviteLink } from '../api'
import { clearInviteToken, readInviteToken } from '../inviteToken'
import { createIdempotentSender } from '../send'

/**
 * 더 쓸 수 없는 링크라는 답과 화면에 보일 상태. 이 답을 받으면 토큰을 지운다.
 * @type {Record<string, LinkStatus>}
 */
const ENDED = {
  INVITATION_NOT_FOUND: 'NOT_FOUND',
  INVITATION_ALREADY_USED: 'ACCEPTED',
  INVITATION_EXPIRED: 'EXPIRED',
  INVITATION_CANCELLED: 'CANCELLED',
}

/**
 * @typedef {import('../api').InvitationStatus | 'JOINED' | 'NOT_FOUND' | 'NO_TOKEN'} LinkStatus
 * @typedef {object} LinkPreview
 * @property {LinkStatus} status
 * @property {string} [expiresAt]
 * @property {import('../api').InvitedTrip | null} [trip]
 * @property {{ nickname: string | null } | null} [inviter]
 * @property {import('../api').JoinResult} [joined] 내가 이미 쓴 링크면 그 여행(상태 JOINED)
 */

/** 링크로 받은 초대. 토큰은 여기에 두지 않고 필요할 때 읽는다. */
export const useInviteLinkStore = defineStore('inviteLink', () => {
  const preview = ref(/** @type {LinkPreview | null} */ (null))
  let sequence = 0
  const sender = createIdempotentSender()

  /** @param {LinkStatus} status */
  function end(status) {
    clearInviteToken()
    preview.value = { status }
  }

  /** 끝난 링크면 화면 상태를 바꾸고 참을 돌려준다. @param {unknown} error */
  function endedBy(error) {
    const status = error instanceof ApiError ? ENDED[error.code] : undefined
    if (status) end(status)
    return !!status
  }

  /**
   * 누구의 어떤 여행인지 읽는다. 다시 시도할 수 있는 실패만 던진다.
   * 이미 쓴 링크는 로그인한 사람이 쓴 것인지 수락 API로 확인한다. 쓴 링크로는 새로 참여할 수 없으므로
   * 저절로 참여시키는 일은 없다. 로그인하지 않았으면 로그인한 뒤 확인할 수 있게 토큰을 남긴다.
   * @param {boolean} signedIn
   */
  async function load(signedIn) {
    const request = ++sequence
    const token = readInviteToken()
    preview.value = token ? null : { status: 'NO_TOKEN' }
    if (!token) return
    try {
      const result = await previewInviteLink(token)
      if (request !== sequence) return
      if (result.status === 'PENDING' || (result.status === 'ACCEPTED' && !signedIn)) {
        preview.value = result
        return
      }
      if (result.status === 'ACCEPTED') {
        const joined = await sendAccept(token)
        if (request !== sequence) return
        clearInviteToken()
        preview.value = { status: 'JOINED', joined }
      }
      else end(result.status)
    } catch (error) {
      if (request === sequence && !endedBy(error)) throw error
    }
  }

  /** @param {string} token */
  const sendAccept = (token) => sender.run(token, (key, signal) => acceptInviteLink(token, key, signal))

  /** 참여한다. 링크가 끝났으면 null을 돌려주고 화면 상태를 바꾼다. */
  async function accept() {
    const token = readInviteToken()
    if (!token) {
      end('NO_TOKEN')
      return null
    }
    try {
      const result = await sendAccept(token)
      clearInviteToken()
      return result
    } catch (error) {
      if (endedBy(error)) return null
      throw error
    }
  }

  function reset() {
    sequence++
    preview.value = null
    sender.reset()
  }

  return { preview, load, accept, reset }
})
