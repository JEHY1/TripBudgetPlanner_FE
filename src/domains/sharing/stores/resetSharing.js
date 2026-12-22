import { useMemberStore } from './memberStore'
import { useReceivedInvitationStore } from './receivedInvitationStore'
import { useSentInvitationStore } from './sentInvitationStore'
import { useSharingStore } from './sharingStore'

/** 사용자가 바뀌거나 세션이 끝나면 여행 공유 상태를 비운다. */
export function resetSharing() {
  useSharingStore().reset()
  useMemberStore().reset()
  useSentInvitationStore().reset()
  useReceivedInvitationStore().reset()
}
