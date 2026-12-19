import type { Router } from 'vue-router'
import { useWithdrawalStore, WITHDRAWN_SIGNAL_KEY } from '@/domains/auth/stores/withdrawalStore'
import { replaceDocument } from '@/shared/utils/navigation'

/** 탈퇴 정리가 끝난 뒤 로그인 화면을 새로 연다. 이전 화면과 메모리가 남지 않게 앱 안에서 이동하지 않는다. */
export function openLoginAfterWithdrawal(router: Router) {
  replaceDocument(router.resolve({ name: 'login', query: { message: 'withdrawn' } }).href)
}

/**
 * 다른 탭에서 탈퇴가 끝나면 이 탭도 바로 비운다. 다음 요청의 401까지 기다리면
 * 그 사이 이 탭이 지운 여행 데이터나 작성 중 내용을 저장소에 다시 쓸 수 있다.
 */
export function installWithdrawalTabSync(router: Router) {
  window.addEventListener('storage', (event) => {
    if (event.key !== WITHDRAWN_SIGNAL_KEY || !event.newValue) return
    if (useWithdrawalStore().forget(event.newValue)) openLoginAfterWithdrawal(router)
  })
}
