import { createApp, h, nextTick, type Component } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView, type LocationQuery, type Router, type RouterHistory } from 'vue-router'
import { pageKeyOf } from '@/shared/composables/useStepRoute'

const Blank: Component = { render: () => null }
const PATHS = ['login', 'register', 'record', 'receipt', 'explore', 'done', 'account', 'history', 'notifications', 'budget', 'report', 'chat']

/** 테스트용 라우터. `pages`에 준 화면만 실제로 그리고 나머지 경로는 빈 화면이다. */
export function createTestRouter(pages: Record<string, Component> = {}, history: RouterHistory = createMemoryHistory()) {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'home', component: Blank },
      { path: '/trips/new', name: 'new-trip', component: pages['new-trip'] ?? Blank },
      { path: '/trips/:tripId/edit', name: 'edit-trip', component: pages['edit-trip'] ?? Blank },
      { path: '/chat/history', name: 'chat-history', component: pages['chat-history'] ?? Blank },
      ...PATHS.map((name) => ({ path: `/${name}`, name, component: pages[name] ?? Blank })),
    ],
  })
}

/** `App.vue`처럼 단계(step) 말고 주소가 바뀌면 화면을 새로 그린다. */
export async function mountPages(router: Router, path: string) {
  const root = document.createElement('div')
  // 바텀시트가 옮겨 그려지는 자리(`DeviceFrame.vue`)
  const overlay = document.createElement('div')
  overlay.id = 'overlay-root'
  document.body.append(root, overlay)
  await router.push(path)
  const app = createApp({
    render: () =>
      h(RouterView, null, {
        default: (slot: { Component: Component; route: { path: string; query: LocationQuery } }) =>
          slot.Component && h(slot.Component, { key: pageKeyOf(slot.route) }),
      }),
  })
  app.use(router)
  app.mount(root)
  await settle()
  return {
    root,
    overlay,
    unmount() {
      app.unmount()
      root.remove()
      overlay.remove()
    },
  }
}

/** 밀린 Promise와 화면 갱신을 끝낸다. */
export async function settle() {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

export function usePinia() {
  setActivePinia(createPinia())
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

export function button(root: ParentNode, text: string): HTMLButtonElement {
  const found = [...root.querySelectorAll('button')].find((item) => item.textContent?.includes(text))
  if (!found) throw new Error(`버튼을 찾을 수 없음: ${text}`)
  return found
}

export function type(input: HTMLInputElement, value: string) {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
