import { useToast } from '@/shared/composables/useToast'

/**
 * 새 배포 뒤에도 열려 있던 화면이 옛 빌드의 화면 파일을 찾지 못하면, 가려던 주소를 새로 연다.
 *
 * 설치한 앱은 탭처럼 자주 새로 열리지 않아 옛 빌드를 메모리에 오래 들고 있다.
 * 운영 서버는 새 이미지에 없는 `/assets/*` 파일에 404를 주므로, 처음 여는 화면의 파일을 읽지 못하면
 * vue-router가 이동을 조용히 취소해 버튼이 아무 반응도 하지 않는 것처럼 보인다.
 *
 * 같은 오류는 인터넷이 끊기거나 약할 때도 난다. 서비스 워커가 파일을 캐시하지 않으므로 그때 새로 열면
 * 앱이 사라지고 브라우저의 오프라인 화면이 뜬다. 그래서 서버에서 새 빌드를 실제로 확인했을 때만 새로 열고,
 * 아니면 보던 화면을 두고 안내만 한다.
 */

/** 같은 주소를 이 시간 안에 다시 새로 열었으면 또 열지 않는다(새 빌드에서도 실패하면 무한히 새로 고치지 않게). */
export const RELOAD_GUARD_MS = 10_000
/** 서버의 index.html을 기다리는 시간. 넘으면 닿지 않은 것으로 본다. */
export const CHECK_TIMEOUT_MS = 4_000
/** 새로 열지 않을 때 보여 주는 안내. 다시 누르면 다시 시도한다. */
export const OPEN_FAILED_MESSAGE = '화면을 열지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'
const STORAGE_KEY = 'enjoytrip:stale-build-reload'
const ENTRY_SCRIPT = 'script[type="module"][src]'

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
 * 지금 화면을 띄운 빌드의 시작 파일 주소. 빌드마다 이름의 해시가 바뀐다.
 * @returns {string}
 */
export function currentEntry() {
  return document.querySelector(ENTRY_SCRIPT)?.src ?? ''
}

/**
 * 서버의 index.html을 캐시 없이 받아 최신 빌드의 시작 파일 주소를 읽는다.
 * 서버에 닿지 않거나, 늦거나, 오류를 주면 null.
 * @param {{ fetch?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<string | null>}
 */
export async function fetchLatestEntry({ fetch: request = window.fetch.bind(window), timeoutMs = CHECK_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await request('/index.html', { cache: 'no-store', credentials: 'same-origin', signal: controller.signal })
    if (!response.ok) return null
    const html = await response.text()
    const src = new DOMParser().parseFromString(html, 'text/html').querySelector(ENTRY_SCRIPT)?.getAttribute('src')
    return src ? new URL(src, window.location.href).href : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 화면 파일을 읽지 못해 이동이 실패하면, 서버에 새 빌드가 있을 때만 가려던 주소를 새로 연다.
 * 서버에 닿지 않거나 같은 빌드이거나 방금 새로 열었던 주소면 보던 화면을 두고 안내한다.
 * 확인하는 동안 다른 화면으로 옮겼거나 다시 눌렀으면 늦게 온 결과는 버린다.
 * Vite의 CSS 미리 읽기 실패도 화면 import의 오류로 이어져 여기로 온다.
 *
 * @param {import('vue-router').Router} router
 * @param {{
 *   location?: Pick<Location, 'assign'>,
 *   storage?: Pick<Storage, 'getItem' | 'setItem'>,
 *   now?: () => number,
 *   latestEntry?: () => Promise<string | null>,
 *   runningEntry?: () => string,
 *   notify?: (message: string) => void,
 * }} [deps]
 */
export function installStaleBuildReload(
  router,
  { location = window.location, storage, now = Date.now, latestEntry = fetchLatestEntry, runningEntry = currentEntry, notify } = {},
) {
  const tell = notify ?? ((message) => useToast().show(message, 3500))
  let attempt = 0

  /** 저장소를 쓸 수 없으면 새로 열지 않는다(무한히 새로 고칠 수 있다). */
  function store() {
    try {
      return storage ?? window.sessionStorage
    } catch {
      return null
    }
  }

  /**
   * 이 주소를 방금 새로 열었으면 true.
   * @param {string} target
   */
  function reloadedRecently(target) {
    try {
      const last = JSON.parse(store()?.getItem(STORAGE_KEY) ?? 'null')
      return !store() || (last?.target === target && now() - last.at < RELOAD_GUARD_MS)
    } catch {
      return true
    }
  }

  /** @param {string} target */
  function remember(target) {
    try {
      store()?.setItem(STORAGE_KEY, JSON.stringify({ target, at: now() }))
      return true
    } catch {
      return false
    }
  }

  router.onError(async (error, to) => {
    if (!isStaleChunkError(error)) return
    const id = ++attempt
    const from = router.currentRoute.value.fullPath
    const target = router.resolve(to).href
    if (reloadedRecently(target)) return tell(OPEN_FAILED_MESSAGE)

    const latest = await latestEntry()
    // 확인하는 동안 다시 눌렀거나 다른 화면으로 옮겼으면 이 결과로 화면을 바꾸지 않는다.
    if (id !== attempt || router.currentRoute.value.fullPath !== from) return
    if (latest && latest !== runningEntry() && remember(target)) location.assign(target)
    else tell(OPEN_FAILED_MESSAGE)
  })
}
