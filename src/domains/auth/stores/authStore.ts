import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { useWebPushStore } from '@/domains/notification/stores/webPushStore'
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
    useWebPushStore().reset()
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
        // 앱 시작: 권한이 있고 설정이 켜져 있으면 구독을 다시 등록한다(실패는 무시).
        void useWebPushStore().sync()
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
    // 로그인: 같은 브라우저 구독을 이 사용자로 다시 등록한다(실패는 무시).
    void useWebPushStore().sync()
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

  /** 로그아웃. 인증이 살아 있을 때 웹 푸시 구독을 먼저 해제하되, 실패해도 로그아웃은 계속한다. */
  async function logout() {
    try {
      if (isAuthenticated.value) {
        await useWebPushStore().teardownForLogout()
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
