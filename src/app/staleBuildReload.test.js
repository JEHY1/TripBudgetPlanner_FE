// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { installStaleBuildReload, isStaleChunkError, RELOAD_GUARD_MS } from './staleBuildReload'

const Blank = { render: () => null }

/**
 * `/budget` 화면 파일을 `load`로 읽는 라우터를 만든다.
 * @param {() => Promise<unknown>} load
 */
function setup(load) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Blank },
      { path: '/budget', component: load },
    ],
  })
  const location = { assign: vi.fn() }
  const items = new Map()
  const storage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) }
  let at = 1_000
  const clock = { now: () => at, pass: (ms) => (at += ms) }
  installStaleBuildReload(router, { location, storage, now: clock.now })
  return { router, location, clock }
}

const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: https://app/assets/BudgetPage-old.js'))

describe('새 배포 뒤 옛 화면 파일', () => {
  it('브라우저마다 다른 화면 파일 오류 문구를 알아본다', () => {
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: x'))).toBe(true)
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(true)
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true)
    expect(isStaleChunkError(new Error('NETWORK_ERROR'))).toBe(false)
  })

  it('화면 파일을 읽지 못하면 가려던 주소를 새로 연다', async () => {
    const { router, location } = setup(missing)
    await router.push('/')
    await router.push('/budget?from=home').catch(() => {})
    expect(location.assign).toHaveBeenCalledWith('/budget?from=home')
  })

  it('새로 연 뒤에도 같은 주소가 곧 또 실패하면 다시 새로 고치지 않는다', async () => {
    const { router, location, clock } = setup(missing)
    await router.push('/')
    await router.push('/budget').catch(() => {})
    await router.push('/budget').catch(() => {})
    expect(location.assign).toHaveBeenCalledTimes(1)
    clock.pass(RELOAD_GUARD_MS)
    await router.push('/budget').catch(() => {})
    expect(location.assign).toHaveBeenCalledTimes(2)
  })

  it('화면 파일과 상관없는 오류에는 새로 고치지 않는다', async () => {
    const { router, location } = setup(() => Promise.reject(new Error('boom')))
    await router.push('/')
    await router.push('/budget').catch(() => {})
    expect(location.assign).not.toHaveBeenCalled()
  })
})
