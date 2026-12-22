import { useInviteLinkStore } from './inviteLinkStore'
import { useMemberStore } from './memberStore'
import { useReceivedInvitationStore } from './receivedInvitationStore'
import { useSentInvitationStore } from './sentInvitationStore'
import { useSharingStore } from './sharingStore'

/** 사용자가 바뀌거나 세션이 끝나면 여행 공유 상태를 비운다.
 * 로그인하지 않은 사람이 앱을 열 때도 불리므로 초대 링크의 토큰은 여기서 지우지 않는다. */
export function resetSharing() {
  useSharingStore().reset()
  useMemberStore().reset()
  useSentInvitationStore().reset()
  useReceivedInvitationStore().reset()
  useInviteLinkStore().reset()
}
