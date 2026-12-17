import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import {
  ApiError,
  apiRequest,
  loginRequest,
  registerRequest,
  restoreSession,
  setAccessToken,
  type AuthUser,
} from '@/shared/api/client'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const initialized = ref(false)
  const initializationError = ref<string | null>(null)
  const isAuthenticated = computed(() => user.value !== null)
  let initialization: Promise<boolean> | null = null

  function clearSession() {
    setAccessToken(null)
    user.value = null
    useTripStore().resetDemo()
    useNotificationStore().reset()
  }

  async function initialize(): Promise<boolean> {
    if (initialized.value) return isAuthenticated.value
    if (initialization) return initialization

    initialization = (async () => {
      try {
        const restoredUser = await restoreSession()
        if (!restoredUser) {
          clearSession()
          return false
        }
        user.value = restoredUser
        initializationError.value = null
        return true
      } catch (error) {
        clearSession()
        initializationError.value = error instanceof ApiError ? error.code : 'UNKNOWN_ERROR'
        return false
      } finally {
        initialized.value = true
        initialization = null
      }
    })()

    return initialization
  }

  async function login(loginId: string, password: string) {
    const result = await loginRequest(loginId, password)
    if (user.value?.id !== result.user.id) {
      useTripStore().resetDemo()
      useNotificationStore().reset()
    }
    setAccessToken(result.accessToken)
    user.value = result.user
    initialized.value = true
    initializationError.value = null
  }

  async function register(input: { loginId: string; password: string; nickname: string }) {
    await registerRequest(input)
  }

  async function updateNickname(nickname: string) {
    user.value = await apiRequest<AuthUser>('/users/me', {
      method: 'PATCH',
      body: { nickname },
    })
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await apiRequest<void>('/users/me/password', {
      method: 'PATCH',
      body: { currentPassword, newPassword },
    })
    clearSession()
  }

  async function logout() {
    try {
      if (isAuthenticated.value) {
        await apiRequest<void>('/auth/logout', {
          method: 'POST',
          headers: { 'X-Refresh-Request': '1' },
          retryUnauthorized: false,
        })
      }
    } finally {
      clearSession()
    }
  }

  return {
    user,
    initialized,
    initializationError,
    isAuthenticated,
    initialize,
    login,
    register,
    updateNickname,
    changePassword,
    logout,
    clearSession,
  }
})
