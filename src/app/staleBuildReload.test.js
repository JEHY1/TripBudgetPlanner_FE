// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  CHECK_TIMEOUT_MS,
  fetchLatestEntry,
  installStaleBuildReload,
  isStaleChunkError,
  OPEN_FAILED_MESSAGE,
  RELOAD_GUARD_MS,
} from './staleBuildReload'

const Blank = { render: () => null }
const RUNNING = 'https://app.test/assets/index-old.js'
const NEW_BUILD = 'https://app.test/assets/index-new.js'

const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://app.test/assets/BudgetPage-old.js'))

/**
 * `/budget` 화면 파일을 `load`로 읽는 라우터와, 서버 확인 결과를 `latest`로 돌려주는 처리기를 만든다.
 * @param {{ load?: () => Promise<unknown>, latest?: () => Promise<string | null> }} [options]
 */
function setup({ load = missing, latest = async () => NEW_BUILD } = {}) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Blank },
      { path: '/history', component: Blank },
      { path: '/budget', component: load },
    ],
  })
  const location = { assign: vi.fn() }
  const notify = vi.fn()
  const latestEntry = vi.fn(latest)
  const items = new Map()
  const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) }
  let at = 1_000
  const clock = { now: () => at, pass: (ms) => (at += ms) }
  installStaleBuildReload(router, { location, storage, now: clock.now, latestEntry, runningEntry: () => RUNNING, notify })
  return { router, location, notify, latestEntry, clock }
}

/** 실패한 이동과 그 뒤의 서버 확인이 끝날 때까지 기다린다. */
async function tryOpen(router, path) {
  await router.push(path).catch(() => {})
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('새 배포 뒤 옛 화면 파일', () => {
  it('브라우저마다 다른 화면 파일 오류 문구를 알아본다', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: x'))).toBe(true)
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
    expect(isStaleChunkError(new Error('NETWORK_ERROR'))).toBe(false)
  })

  it('서버에 새 빌드가 있으면(옛 파일 404) 가려던 주소를 새로 연다', async () => {
    const { router, location, notify } = setup()
    await router.push('/')
    await tryOpen(router, '/budget?from=home')
    expect(location.assign).toHaveBeenCalledWith('/budget?from=home')
    expect(notify).not.toHaveBeenCalled()
  })

  it('서버에 닿지 않으면(오프라인) 보던 화면을 두고 안내하며, 다시 누르면 다시 확인한다', async () => {
    const { router, location, notify, latestEntry } = setup({ latest: async () => null })
    await router.push('/')
    await tryOpen(router, '/budget')
    expect(location.assign).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith(OPEN_FAILED_MESSAGE)
    expect(router.currentRoute.value.fullPath).toBe('/')
    await tryOpen(router, '/budget')
    expect(latestEntry).toHaveBeenCalledTimes(2)
    expect(notify).toHaveBeenCalledTimes(2)
  })

  it('서버가 같은 빌드를 주면 새로 열지 않고 안내한다', async () => {
    const { router, location, notify } = setup({ latest: async () => RUNNING })
    await router.push('/')
    await tryOpen(router, '/budget')
    expect(location.assign).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledWith(OPEN_FAILED_MESSAGE)
  })

  it('새로 연 뒤에도 같은 주소가 곧 또 실패하면 다시 새로 고치지 않고 안내한다', async () => {
    const { router, location, notify, clock } = setup()
    await router.push('/')
    await tryOpen(router, '/budget')
    await tryOpen(router, '/budget')
    expect(location.assign).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledWith(OPEN_FAILED_MESSAGE)
    clock.pass(RELOAD_GUARD_MS)
    await tryOpen(router, '/budget')
    expect(location.assign).toHaveBeenCalledTimes(2)
  })

  it('확인하는 동안 다른 화면으로 옮겼으면 늦게 온 결과로 새로 열지 않는다', async () => {
    let answer = () => {}
    const { router, location, notify } = setup({ latest: () => new Promise((resolve) => (answer = resolve)) })
    await router.push('/')
    await tryOpen(router, '/budget')
    await router.push('/history')
    answer(NEW_BUILD)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(location.assign).not.toHaveBeenCalled()
    expect(notify).not.toHaveBeenCalled()
    expect(router.currentRoute.value.fullPath).toBe('/history')
  })

  it('화면 파일과 상관없는 오류에는 서버를 확인하지 않는다', async () => {
    const { router, location, latestEntry } = setup({ load: () => Promise.reject(new Error('boom')) })
    await router.push('/')
    await tryOpen(router, '/budget')
    expect(latestEntry).not.toHaveBeenCalled()
    expect(location.assign).not.toHaveBeenCalled()
  })
})

describe('서버의 최신 빌드 확인', () => {
  const html = (src) => `<!doctype html><html><head><script type="module" crossorigin src="${src}"></script></head><body></body></html>`

  it('index.html을 캐시 없이 받아 시작 파일 주소를 읽는다', async () => {
    const request = vi.fn(async () => new Response(html('/assets/index-new.js'), { status: 200 }))
    await expect(fetchLatestEntry({ fetch: request })).resolves.toBe(new URL('/assets/index-new.js', window.location.href).href)
    expect(request).toHaveBeenCalledWith('/index.html', expect.objectContaining({ cache: 'no-store' }))
  })

  it('오프라인(요청 실패)이나 서버 오류면 null', async () => {
    await expect(fetchLatestEntry({ fetch: async () => Promise.reject(new TypeError('Failed to fetch')) })).resolves.toBeNull()
    await expect(fetchLatestEntry({ fetch: async () => new Response('', { status: 502 }) })).resolves.toBeNull()
  })

  it('응답이 제한 시간을 넘기면 끊고 null', async () => {
    vi.useFakeTimers()
    try {
      /** @type {(url: string, init: RequestInit) => Promise<Response>} */
      const hang = (_url, init) => new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
      const result = fetchLatestEntry({ fetch: hang })
      await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS)
      await expect(result).resolves.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
