import { createApp, h, nextTick, type Component } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView, type Router, type RouterHistory } from 'vue-router'

const Blank: Component = { render: () => null }
const PATHS = ['login', 'register', 'record', 'receipt', 'explore', 'done', 'account', 'history']

/** 테스트용 라우터. `pages`에 준 화면만 실제로 그리고 나머지 경로는 빈 화면이다. */
export function createTestRouter(pages: Record<string, Component> = {}, history: RouterHistory = createMemoryHistory()) {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'home', component: Blank },
      ...PATHS.map((name) => ({ path: `/${name}`, name, component: pages[name] ?? Blank })),
    ],
  })
}

/** `App.vue`처럼 주소가 바뀌면 화면을 새로 그린다. */
export async function mountPages(router: Router, path: string) {
  const root = document.createElement('div')
  document.body.append(root)
  await router.push(path)
  const app = createApp({
    render: () =>
      h(RouterView, null, {
        default: (slot: { Component: Component; route: { fullPath: string } }) =>
          slot.Component && h(slot.Component, { key: slot.route.fullPath }),
      }),
  })
  app.use(router)
  app.mount(root)
  await settle()
  return {
    root,
    unmount() {
      app.unmount()
      root.remove()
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
