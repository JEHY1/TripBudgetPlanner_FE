import { captureInviteToken } from '@/domains/sharing/inviteToken'

/**
 * `main.ts`가 가장 먼저 읽는 파일. 라우터는 읽히는 순간의 주소를 방문 기록에 다시 쓰므로
 * 그 전에 초대 토큰을 주소에서 지운다. 열려 있는 탭의 주소만 새 링크로 바꾼 경우(popstate)에도
 * 라우터보다 먼저 등록해 두어야 라우터가 토큰이 든 주소를 보지 않는다.
 */
captureInviteToken()
window.addEventListener('popstate', captureInviteToken)
