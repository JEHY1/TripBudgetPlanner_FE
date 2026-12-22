import type { Router } from 'vue-router'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useDraftStore } from '@/domains/auth/stores/draftStore'

/** 이 클래스가 붙어 있는 동안 앱 화면을 가린다(`global.css`). */
export const SESSION_CHECK_CLASS = 'session-check'

/**
 * 로그아웃한 뒤 브라우저 뒤로 가기로 이전 사용자의 화면이 되살아나지 않게 한다.
 * bfcache는 화면과 메모리를 그대로 되돌리므로, 들어갈 때 화면을 가려 두고
 * 나올 때(`pageshow.persisted`) 서버 세션이 같은 사용자인지 확인한 뒤에만 다시 보여 준다.
 */
export function installPageCacheGuard(
  router: Router,
  location: Pick<Location, 'replace' | 'reload'> = window.location,
) {
  const root = document.documentElement
  const isPublicPage = () => {
    const name = String(router.currentRoute.value.name)
    // 로그인하지 않고 연 초대 화면에는 가릴 것이 없고, 로그인 화면으로 보내면 초대가 끊긴다.
    return ['login', 'register'].includes(name) || (name === 'invite' && !useAuthStore().user)
  }

  window.addEventListener('pagehide', (event) => {
    if (event.persisted && !isPublicPage()) root.classList.add(SESSION_CHECK_CLASS)
  })

  window.addEventListener('pageshow', async (event) => {
    if (!event.persisted || isPublicPage()) {
      root.classList.remove(SESSION_CHECK_CLASS)
      return
    }
    root.classList.add(SESSION_CHECK_CLASS)
    const result = await useAuthStore().revalidate()
    if (result === 'same') {
      // 화면이 입력값까지 그대로 살아 있으므로 떠날 때 보관한 작성 내용은 버린다.
      useDraftStore().clear()
      root.classList.remove(SESSION_CHECK_CLASS)
    } else if (result === 'signed-out') location.replace(router.resolve({ name: 'login' }).href)
    // 다른 사용자이거나 확인하지 못했으면 메모리를 버리고 앱을 처음부터 다시 연다.
    else location.reload()
  })
}
