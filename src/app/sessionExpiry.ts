import type { Router } from 'vue-router'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useWithdrawalStore } from '@/domains/auth/stores/withdrawalStore'
import { useDraftStore } from '@/domains/auth/stores/draftStore'
import { clearInviteToken } from '@/domains/sharing/inviteToken'
import { configureSessionExpiredHandler } from '@/shared/api/client'
import { openLoginAfterWithdrawal } from './withdrawalExit'

/**
 * 세션이 만료되면 작성 중 내용을 보관하고, 화면 상태를 비운 뒤 이유와 함께 로그인 화면으로 보낸다.
 * 사용자가 직접 로그아웃하거나 비밀번호를 바꿔 끝난 세션의 401은 만료로 안내하지 않는다.
 */
export function installSessionExpiredHandler(router: Router) {
  const auth = useAuthStore()
  const withdrawal = useWithdrawalStore()
  configureSessionExpiredHandler((reason) => {
    // 이미 비운 세션이면 늦게 도착한 401이다(직접 끝냈거나 만료 처리가 겹침).
    if (auth.signingOut || !auth.user) return
    // 탈퇴를 처리하는 중의 401은 탈퇴 흐름이 직접 판단한다.
    if (withdrawal.phase !== 'idle') return
    // 결과를 받지 못한 탈퇴가 있었는데 refresh까지 401이면 탈퇴된 것으로 본다(계약 13장 33번).
    if (reason === 'expired' && withdrawal.isUnconfirmed()) {
      void withdrawal.finish().then(() => openLoginAfterWithdrawal(router))
      return
    }
    const { fullPath: redirect, name } = router.currentRoute.value
    // 화면 상태를 비우기 전에 보관한다.
    useDraftStore().capture(auth.user.id, redirect)
    auth.clearSession()
    clearInviteToken()
    if (name !== 'login' && name !== 'register') {
      void router.replace({ name: 'login', query: { redirect, session: reason } })
    }
  })
}
