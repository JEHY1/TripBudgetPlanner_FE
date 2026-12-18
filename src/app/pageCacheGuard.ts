import type { Router } from 'vue-router'
import { useAuthStore } from '@/domains/auth/stores/authStore'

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
  const isPublicPage = () => ['login', 'register'].includes(String(router.currentRoute.value.name))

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
    if (result === 'same') root.classList.remove(SESSION_CHECK_CLASS)
    else if (result === 'signed-out') location.replace(router.resolve({ name: 'login' }).href)
    // 다른 사용자이거나 확인하지 못했으면 메모리를 버리고 앱을 처음부터 다시 연다.
    else location.reload()
  })
}
