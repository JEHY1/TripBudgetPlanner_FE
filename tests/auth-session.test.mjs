import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createServer } from 'vite'

class MemoryStorage {
  values = new Map()

  getItem(key) {
    return this.values.get(key) ?? null
  }

  setItem(key, value) {
    this.values.set(key, String(value))
  }

  removeItem(key) {
    this.values.delete(key)
  }
}

let server
let apiClient
let useAuthStore
let useTripStore
let useNotificationStore

before(async () => {
  globalThis.localStorage = new MemoryStorage()
  server = await createServer({
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true },
  })
  apiClient = await server.ssrLoadModule('/src/shared/api/client.ts')
  const authModule = await server.ssrLoadModule('/src/domains/auth/stores/authStore.ts')
  const tripModule = await server.ssrLoadModule('/src/domains/trip/stores/tripStore.ts')
  useAuthStore = authModule.useAuthStore
  useTripStore = tripModule.useTripStore
  useNotificationStore = (await server.ssrLoadModule('/src/domains/notification/stores/notificationStore.ts'))
    .useNotificationStore
})

after(async () => {
  await server?.close()
})

test('ends the session when a request still returns 401 after refresh', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const expirationReasons = []
  apiClient.setAccessToken('expired-access-token')
  apiClient.configureSessionExpiredHandler((reason) => expirationReasons.push(reason))
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    if (String(url).endsWith('/auth/refresh')) {
      return new Response(
        JSON.stringify({ accessToken: 'refreshed-access-token', tokenType: 'Bearer', expiresIn: 900 }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    return new Response(null, { status: 401 })
  }

  try {
    await assert.rejects(apiClient.apiRequest('/trips'), (error) => error.status === 401)
    assert.equal(requests.filter((url) => url.endsWith('/trips')).length, 2)
    assert.equal(expirationReasons.length, 1)
    assert.equal(expirationReasons[0], 'expired')
  } finally {
    apiClient.setAccessToken(null)
    apiClient.configureSessionExpiredHandler(() => undefined)
    globalThis.fetch = originalFetch
  }
})

test('does not trigger session expiration for a request with retries disabled', async () => {
  const originalFetch = globalThis.fetch
  const expirationReasons = []
  apiClient.setAccessToken('access-token')
  apiClient.configureSessionExpiredHandler((reason) => expirationReasons.push(reason))
  globalThis.fetch = async () => new Response(null, { status: 401 })

  try {
    await assert.rejects(
      apiClient.apiRequest('/auth/logout', { method: 'POST', retryUnauthorized: false }),
      (error) => error.status === 401,
    )
    assert.deepEqual(expirationReasons, [])
  } finally {
    apiClient.setAccessToken(null)
    apiClient.configureSessionExpiredHandler(() => undefined)
    globalThis.fetch = originalFetch
  }
})

test('keeps a session that another request already refreshed', async () => {
  const originalFetch = globalThis.fetch
  const expirationReasons = []
  let tripRequests = 0
  apiClient.setAccessToken('expired-access-token')
  apiClient.configureSessionExpiredHandler((reason) => expirationReasons.push(reason))
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/auth/refresh')) {
      return new Response(
        JSON.stringify({ accessToken: 'refreshed-access-token', tokenType: 'Bearer', expiresIn: 900 }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    // refresh 후 재요청이 진행되는 사이 다른 요청이 더 새로운 토큰을 받은 상황
    tripRequests += 1
    if (tripRequests === 2) apiClient.setAccessToken('newer-access-token')
    return new Response(null, { status: 401 })
  }

  try {
    await assert.rejects(apiClient.apiRequest('/trips'), (error) => error.status === 401)
    assert.equal(tripRequests, 2)
    assert.deepEqual(expirationReasons, [])
  } finally {
    apiClient.setAccessToken(null)
    apiClient.configureSessionExpiredHandler(() => undefined)
    globalThis.fetch = originalFetch
  }
})

test('clears user-scoped trip and notification state when the session ends or the owner changes', () => {
  setActivePinia(createPinia())
  const auth = useAuthStore()
  const trips = useTripStore()
  const notifications = useNotificationStore()

  trips.setOwner('user-a')
  trips.workspaces.push({ trip: { id: 'trip-a', name: 'Private trip A' } })
  notifications.unreadCount = 3
  auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  auth.clearSession()

  assert.equal(auth.user, null)
  assert.equal(trips.workspaces.length, 0)
  assert.equal(notifications.unreadCount, 0)

  trips.setOwner('user-a')
  trips.workspaces.push({ trip: { id: 'trip-a', name: 'Private trip A' } })
  trips.setOwner('user-b')
  assert.equal(trips.workspaces.length, 0)
})
