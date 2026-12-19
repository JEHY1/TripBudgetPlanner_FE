// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWebHistory } from 'vue-router'
import AuthPage from './AuthPage.vue'
import { createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

let page: Awaited<ReturnType<typeof mountPages>>
let loginReply: () => Response
const registerCalls = vi.fn()

beforeEach(() => {
  usePinia()
  registerCalls.mockClear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) return loginReply()
      registerCalls()
      return json({ id: '1', loginId: 'newbie', nickname: '새사람' }, 201)
    }),
  )
})

afterEach(() => {
  page.unmount()
  vi.unstubAllGlobals()
})

const text = (selector: string) => page.root.querySelector(selector)?.textContent ?? null
const input = (name: string) => page.root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
const submitButton = () => page.root.querySelector<HTMLButtonElement>('button.submit')!

async function register() {
  // 화면 사이 값은 history.state로 넘어가므로 실제 브라우저 history를 쓴다.
  const router = createTestRouter({ login: AuthPage, register: AuthPage }, createWebHistory())
  page = await mountPages(router, '/register?redirect=/explore')
  type(input('loginId'), 'newbie')
  type(input('nickname'), '새사람')
  type(input('password'), 'secret-password')
  page.root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await settle()
  return router
}

describe('가입 뒤 로그인 실패', () => {
  it('로그인만 제한되면 가입 완료를 알리고 로그인 화면으로 옮긴다', async () => {
    loginReply = () => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '899' })
    const router = await register()
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query).toEqual({ message: 'registered', redirect: '/explore' })
    expect(text('.notice')).toContain('가입은 완료됐어요')
    expect(text('.error')).toContain('899초')
    expect(input('loginId').value).toBe('newbie')
    expect(submitButton().disabled).toBe(true)
    expect(registerCalls).toHaveBeenCalledTimes(1)
  })

  it('비밀번호는 다음 화면이나 저장소로 넘기지 않는다', async () => {
    loginReply = () => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '899' })
    await register()
    expect(input('password').value).toBe('')
    const kept = JSON.stringify([history.state, location.href, { ...sessionStorage }, { ...localStorage }])
    expect(kept).toContain('newbie')
    expect(kept).not.toContain('secret-password')
  })

  it('다른 이유로 로그인하지 못해도 가입 완료를 알리고 바로 로그인할 수 있다', async () => {
    loginReply = () => json({ code: 'INTERNAL' }, 500)
    await register()
    expect(text('.notice')).toContain('가입은 완료됐어요')
    expect(submitButton().disabled).toBe(false)
  })
})

describe('세션 만료 안내', () => {
  it('session=expired면 이유를 보여 준다', async () => {
    page = await mountPages(createTestRouter({ login: AuthPage }), '/login?redirect=/record&session=expired')
    expect(text('.notice')).toBe('로그인이 만료됐어요. 다시 로그인하면 이어서 할 수 있어요.')
  })
})

describe('탈퇴 완료 안내', () => {
  it('한 번만 보이고 새로고침하거나 다른 화면에 다녀오면 남지 않는다', async () => {
    const router = createTestRouter({ login: AuthPage, register: AuthPage }, createWebHistory())
    page = await mountPages(router, '/login?message=withdrawn')
    expect(text('.notice')).toContain('탈퇴했어요')
    expect(document.activeElement?.className).toContain('notice')
    expect(location.pathname + location.search).toBe('/login')
    await router.push('/register')
    await settle()
    router.back()
    await new Promise((resolve) => setTimeout(resolve, 30))
    await settle()
    expect(location.pathname + location.search).toBe('/login')
    expect(text('.notice')).toBeNull()
  })
})
