import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiError } from '@/shared/api/client'
import { deletePushSubscription, getVapidPublicKey, registerPushSubscription } from '../api'
import {
  base64UrlToUint8Array,
  currentPermission,
  detectWebPushSupport,
  getCurrentSubscription,
  getServiceWorkerRegistration,
  subscriptionToDto,
  type WebPushSupport,
} from '../webPush'
import { useNotificationStore } from './notificationStore'

/** 서버 구독 `id`를 남겨 두는 키. 로그아웃·토글 해제 때 DELETE에 쓴다(endpoint·키는 저장하지 않음). */
export const PUSH_SUBSCRIPTION_ID_KEY = 'enjoytrip.webPush.subscriptionId'

/**
 * 웹 푸시 켜기 결과.
 * - `enabled`: 구독 등록과 `webPushEnabled: true` 저장까지 끝남
 * - `denied`: 알림 권한을 받지 못함
 * - `unsupported` / `ios-install-required`: 이 브라우저에서 쓸 수 없음
 * - `unavailable`: 서버 503 `WEB_PUSH_UNAVAILABLE`
 * - `error`: 그 밖의 실패(네트워크, 구독 거부, 설정 저장 실패)
 */
export type WebPushEnableResult = 'enabled' | 'denied' | 'unsupported' | 'ios-install-required' | 'unavailable' | 'error'

function readStoredId(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(PUSH_SUBSCRIPTION_ID_KEY)
  } catch {
    return null
  }
}

function writeStoredId(id: string | null) {
  try {
    if (typeof localStorage === 'undefined') return
    if (id) localStorage.setItem(PUSH_SUBSCRIPTION_ID_KEY, id)
    else localStorage.removeItem(PUSH_SUBSCRIPTION_ID_KEY)
  } catch {
    // 저장소를 못 쓰는 환경이면 다음 등록 때 PUT 응답으로 다시 얻는다.
  }
}

function isUnavailable(error: unknown) {
  return error instanceof ApiError && (error.status === 503 || error.code === 'WEB_PUSH_UNAVAILABLE')
}

function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array) {
  if (!current) return false
  const bytes = new Uint8Array(current)
  return bytes.length === expected.length && bytes.every((value, index) => value === expected[index])
}

/** 이 브라우저의 웹 푸시 구독 상태(기기 단위). 사용자 설정 `webPushEnabled`는 notificationStore가 갖는다. */
export const useWebPushStore = defineStore('webPush', () => {
  const support = ref<WebPushSupport>(detectWebPushSupport())
  const permission = ref<NotificationPermission>(currentPermission())
  /** 서버가 503 `WEB_PUSH_UNAVAILABLE`을 돌려줬는지(토글을 끄고 안내) */
  const unavailable = ref(false)
  const busy = ref(false)
  const subscriptionId = ref<string | null>(readStoredId())

  function setSubscriptionId(id: string | null) {
    subscriptionId.value = id
    writeStoredId(id)
  }

  /** 브라우저 지원·권한 상태를 다시 읽는다(설정 화면 진입 때). */
  function refreshEnvironment() {
    support.value = detectWebPushSupport()
    permission.value = currentPermission()
  }

  /**
   * VAPID 키로 이 브라우저를 구독하고 서버에 PUT해 `id`를 보관한다.
   * 이미 같은 키로 구독돼 있으면 그 구독을 다시 보내고, 키가 바뀌었으면 해제 후 새로 구독한다.
   */
  async function subscribeAndRegister() {
    const { publicKey } = await getVapidPublicKey()
    unavailable.value = false
    const applicationServerKey = base64UrlToUint8Array(publicKey)
    const registration = await getServiceWorkerRegistration()
    let subscription = await registration.pushManager.getSubscription()
    if (subscription && !sameKey(subscription.options?.applicationServerKey, applicationServerKey)) {
      await subscription.unsubscribe().catch(() => false)
      subscription = null
    }
    subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    const saved = await registerPushSubscription(subscriptionToDto(subscription))
    setSubscriptionId(saved.id)
    return saved
  }

  /**
   * 설정 토글을 켤 때 부른다. **사용자 클릭 안에서** 첫 비동기 작업으로 권한을 요청해야 한다.
   * 권한 → VAPID 키 → subscribe → PUT 구독 → `webPushEnabled: true` 저장 순서다.
   */
  async function enable(): Promise<WebPushEnableResult> {
    refreshEnvironment()
    if (support.value !== 'supported') return support.value
    if (busy.value) return 'error'
    busy.value = true
    try {
      permission.value = await Notification.requestPermission()
      if (permission.value !== 'granted') return 'denied'

      try {
        await subscribeAndRegister()
      } catch (error) {
        if (isUnavailable(error)) {
          unavailable.value = true
          return 'unavailable'
        }
        return 'error'
      }

      const notifications = useNotificationStore()
      try {
        const current = notifications.preferences ?? (await notifications.loadPreferences())
        await notifications.savePreferences({
          dailyReportInAppEnabled: current.dailyReportInAppEnabled,
          budget80Enabled: current.budget80Enabled,
          budgetExceededEnabled: current.budgetExceededEnabled,
          dailyTargetExceededEnabled: current.dailyTargetExceededEnabled,
          webPushEnabled: true,
        })
      } catch {
        return 'error'
      }
      return 'enabled'
    } finally {
      busy.value = false
    }
  }

  /**
   * 이 브라우저 구독을 해제한다: `unsubscribe()` 후 `DELETE /users/me/push-subscriptions/{id}`.
   * `id`를 모르면 같은 endpoint를 PUT해(같은 `id`가 돌아옴) 얻는다. 404는 이미 해제된 것으로 본다.
   * 실패는 삼키고 false를 돌려준다.
   */
  async function unsubscribeAndDelete(): Promise<boolean> {
    let ok = true
    let subscription: PushSubscription | null = null
    try {
      subscription = await getCurrentSubscription()
    } catch {
      ok = false
    }
    let id = subscriptionId.value
    if (!id && subscription) {
      try {
        id = (await registerPushSubscription(subscriptionToDto(subscription))).id
      } catch {
        ok = false
      }
    }
    if (subscription) {
      try {
        await subscription.unsubscribe()
      } catch {
        ok = false
      }
    }
    if (id) {
      try {
        await deletePushSubscription(id)
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) ok = false
      }
    }
    setSubscriptionId(null)
    return ok
  }

  /**
   * 설정 토글을 끌 때 부른다(계약 D22 순서).
   * 1) `unsubscribe()` 2) `DELETE /users/me/push-subscriptions/{id}`(404는 해제된 것으로 보고 계속)
   * 3) `webPushEnabled: false` 저장. 1)~2)의 실패는 삼키고 3)으로 진행하며, 3)이 실패하면 던진다.
   */
  async function disable() {
    const notifications = useNotificationStore()
    busy.value = true
    try {
      await unsubscribeAndDelete()
      const current = notifications.preferences ?? (await notifications.loadPreferences())
      await notifications.savePreferences({
        dailyReportInAppEnabled: current.dailyReportInAppEnabled,
        budget80Enabled: current.budget80Enabled,
        budgetExceededEnabled: current.budgetExceededEnabled,
        dailyTargetExceededEnabled: current.dailyTargetExceededEnabled,
        webPushEnabled: false,
      })
    } finally {
      busy.value = false
    }
  }

  /**
   * 로그아웃 직전에 부른다(인증이 살아 있을 때 DELETE). 계약 D22대로 `unsubscribe()`와 DELETE만 하고
   * `webPushEnabled`는 바꾸지 않는다(계정 설정이라 다른 기기는 계속 받는다).
   * 어떤 실패도 던지지 않아 로그아웃을 막지 않는다.
   */
  async function teardownForLogout() {
    try {
      await unsubscribeAndDelete()
    } catch {
      // 로그아웃은 계속한다.
    }
  }

  /**
   * 앱 시작·로그인·`pushsubscriptionchange` 때 현재 구독을 다시 PUT한다
   * (서버가 404/410 구독을 지웠을 수 있음). 권한이 granted이고 설정이 켜진 경우에만 하며 실패는 삼킨다.
   */
  async function sync() {
    refreshEnvironment()
    if (support.value !== 'supported' || permission.value !== 'granted') return
    try {
      const notifications = useNotificationStore()
      const preferences = notifications.preferences ?? (await notifications.loadPreferences())
      if (!preferences.webPushEnabled) return
      await subscribeAndRegister()
    } catch (error) {
      if (isUnavailable(error)) unavailable.value = true
    }
  }

  /** 로그아웃·세션 종료 때 화면 상태만 비운다(브라우저 구독 id는 다음 사용자의 재등록·해제에 쓰려고 남김). */
  function reset() {
    unavailable.value = false
    busy.value = false
  }

  return {
    support,
    permission,
    unavailable,
    busy,
    subscriptionId,
    refreshEnvironment,
    enable,
    disable,
    unsubscribeAndDelete,
    teardownForLogout,
    sync,
    reset,
  }
})
