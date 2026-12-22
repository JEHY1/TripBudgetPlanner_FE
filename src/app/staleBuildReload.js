/**
 * 새 배포 뒤에도 열려 있던 화면이 옛 빌드의 화면 파일을 찾지 못하면, 가려던 주소를 새로 연다.
 *
 * 설치한 앱은 탭처럼 자주 새로 열리지 않아 옛 빌드를 메모리에 오래 들고 있다.
 * 운영 서버는 새 이미지에 없는 `/assets/*` 파일에 404를 주므로, 처음 여는 화면의 파일을 읽지 못하면
 * vue-router가 이동을 조용히 취소해 버튼이 아무 반응도 하지 않는 것처럼 보인다.
 */

/** 같은 주소를 이 시간 안에 다시 새로 열었으면 또 열지 않는다(새 빌드에서도 실패하면 무한히 새로 고치지 않게). */
export const RELOAD_GUARD_MS = 10_000
const STORAGE_KEY = 'enjoytrip:stale-build-reload'

/**
 * 화면 파일(동적 import, CSS 미리 읽기)을 받지 못해 난 오류인지. 브라우저마다 문구가 다르다.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isStaleChunkError(error) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(message)
}

/**
 * 화면 파일을 읽지 못해 이동이 실패하면 가려던 주소를 새로 연다.
 * Vite의 CSS 미리 읽기 실패도 화면 import의 오류로 이어져 여기로 온다.
 * @param {import('vue-router').Router} router
 * @param {{ location?: Pick<Location, 'assign'>, storage?: Pick<Storage, 'getItem' | 'setItem'>, now?: () => number }} [deps]
 */
export function installStaleBuildReload(router, { location = window.location, storage, now = Date.now } = {}) {
  /**
   * 가드 안이면 false. 저장소를 쓸 수 없으면 새로 열지 않는다(무한히 새로 고칠 수 있다).
   * @param {string} target
   */
  function claim(target) {
    try {
      const store = storage ?? window.sessionStorage
      const last = JSON.parse(store.getItem(STORAGE_KEY) ?? 'null')
      if (last && last.target === target && now() - last.at < RELOAD_GUARD_MS) return false
      store.setItem(STORAGE_KEY, JSON.stringify({ target, at: now() }))
      return true
    } catch {
      return false
    }
  }

  router.onError((error, to) => {
    if (!isStaleChunkError(error)) return
    const target = router.resolve(to).href
    if (claim(target)) location.assign(target)
  })
}
