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
  renewAccessToken,
  restoreSession,
  setAccessToken,
  type AuthUser,
} from '@/shared/api/client'
import { useChatStore } from '@/domains/chat/stores/chatStore'
import { clearPendingAddition } from '@/domains/transport/pendingAddition'
import { clearInviteToken } from '@/domains/sharing/inviteToken'
import { resetSharing } from '@/domains/sharing/stores/resetSharing'
import { useDraftStore } from './draftStore'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null)
  const initialized = ref(false)
  const initializationError = ref<string | null>(null)
  /** 사용자가 직접 로그아웃하는 중. 이때의 401은 세션 만료로 안내하지 않는다. */
  const signingOut = ref(false)
  const isAuthenticated = computed(() => user.value !== null)
  let initialization: Promise<boolean> | null = null

  /** 로그인하지 않은 사람이 앱을 열 때도 부르므로 초대 토큰은 지우지 않는다(끝난 세션을 다루는 곳에서 지운다). */
  function clearSession() {
    setAccessToken(null)
    user.value = null
    useTripStore().resetDemo()
    useNotificationStore().reset()
    useWebPushStore().reset()
    useChatStore().reset()
    resetSharing()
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
        useDraftStore().keepOnlyFor(restoredUser.id)
        useChatStore().keepQuestionOnlyFor(restoredUser.id)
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
      useWebPushStore().reset()
      useChatStore().reset()
      resetSharing()
    }
    useDraftStore().keepOnlyFor(result.user.id)
    useChatStore().keepQuestionOnlyFor(result.user.id)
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
    const updated = await apiRequest<AuthUser>('/users/me', {
      method: 'PATCH',
      body: { nickname },
    })
    // 기다리는 사이 세션이 끝났으면 늦은 응답이 지운 사용자를 되살리지 않게 한다.
    if (user.value?.id === updated.id) user.value = updated
  }

  /** 비밀번호 변경. 성공하면 모든 세션이 폐기되므로(계약 D27) 추가 요청 없이 이 화면의 상태만 비운다. */
  async function changePassword(currentPassword: string, newPassword: string) {
    await apiRequest<void>('/users/me/password', {
      method: 'PATCH',
      body: { currentPassword, newPassword },
    })
    useDraftStore().clear()
    useChatStore().forgetQuestion()
    clearPendingAddition()
    clearInviteToken()
    clearSession()
  }

  /**
   * bfcache에서 되살아난 화면의 세션을 서버에 다시 묻는다. 같은 사용자가 아니면 이 화면의 상태를 비운다.
   * 메모리의 액세스 토큰은 로그아웃 뒤에도 남아 있을 수 있어 refresh 쿠키로 확인한다.
   */
  async function revalidate(): Promise<'same' | 'signed-out' | 'changed' | 'unknown'> {
    const expectedId = user.value?.id
    try {
      const restoredUser = await restoreSession()
      if (restoredUser && restoredUser.id === expectedId) {
        user.value = restoredUser
        return 'same'
      }
      clearSession()
      // 로그인했던 사람의 세션이 끝난 것이다. 처음부터 로그인하지 않은 사람의 초대는 그대로 둔다.
      if (expectedId) clearInviteToken()
      return restoredUser ? 'changed' : 'signed-out'
    } catch {
      clearSession()
      return 'unknown'
    }
  }

  function requestLogout() {
    return apiRequest<void>('/auth/logout', {
      method: 'POST',
      headers: { 'X-Refresh-Request': '1' },
      retryUnauthorized: false,
    })
  }

  /**
   * 로그아웃. 로그아웃하면 액세스 토큰이 바로 거절되므로(계약 D27) 웹 푸시 구독을 먼저 해제하되,
   * 실패해도 로그아웃은 계속한다.
   */
  async function logout() {
    signingOut.value = true
    try {
      if (isAuthenticated.value) {
        await useWebPushStore().teardownForLogout()
        try {
          await requestLogout()
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401) throw error
          // 액세스 토큰만 만료됐으면 새로 받아 서버 세션까지 끝낸다. 세션이 이미 없으면 로그아웃된 것이다.
          if (await renewAccessToken()) await requestLogout()
        }
      }
    } finally {
      useDraftStore().clear()
      useChatStore().forgetQuestion()
      clearPendingAddition()
      clearInviteToken()
      clearSession()
      signingOut.value = false
    }
  }

  return {
    user,
    initialized,
    initializationError,
    isAuthenticated,
    signingOut,
    initialize,
    login,
    register,
    updateNickname,
    changePassword,
    revalidate,
    logout,
    clearSession,
  }
})
