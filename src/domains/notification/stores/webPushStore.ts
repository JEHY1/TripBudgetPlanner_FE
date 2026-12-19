import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiError } from '@/shared/api/client'
import { deletePushSubscription, getVapidPublicKey, registerPushSubscription } from '../api'
import {
  base64UrlToUint8Array,
  currentPermission,
  detectWebPushSupport,
  getCurrentSubscription,
  getActiveServiceWorkerRegistration,
  requestNotificationPermission,
  subscriptionToDto,
  type WebPushSupport,
} from '../webPush'
import { useNotificationStore } from './notificationStore'

/** 서버 구독 `id`를 남겨 두는 키. 로그아웃·토글 해제 때 DELETE에 쓴다(endpoint·키는 저장하지 않음). */
export const PUSH_SUBSCRIPTION_ID_KEY = 'enjoytrip.webPush.subscriptionId'

/**
 * 웹 푸시 켜기 결과.
 * - `enabled`: 구독 등록과 `webPushEnabled: true` 저장까지 끝남
 * - `denied` / `dismissed`: 알림이 차단됨 / 허용하지 않고 창이 닫힘(다시 물을 수 있음)
 * - `permission-pending`: 아직 답이 없음. 실패가 아니며 허용하면 이어서 켠다
 * - `worker-timeout` / `subscribe-timeout` / `server-timeout`: 그 단계가 오래 걸림. 늦게 끝나면 이어서 켠다
 * - `cancelled`: 기다리는 동안 끄기·취소·로그아웃으로 그만둠
 * - `unsupported` / `ios-install-required`: 이 브라우저에서 쓸 수 없음
 * - `unavailable`: 서버 503 `WEB_PUSH_UNAVAILABLE`
 * - `error`: 그 밖의 실패(네트워크, 구독 거부, 설정 저장 실패)
 */
export type WebPushEnableResult =
  | 'enabled'
  | 'denied'
  | 'dismissed'
  | 'permission-pending'
  | 'worker-timeout'
  | 'subscribe-timeout'
  | 'server-timeout'
  | 'cancelled'
  | 'unsupported'
  | 'ios-install-required'
  | 'unavailable'
  | 'error'

/** 화면에 안내할 마지막 결과. 켜기 결과에 끄기 결과와 '설정에서 허용하고 돌아옴'을 더한다. */
export type WebPushResult = WebPushEnableResult | 'permission-granted' | 'disabled' | 'disable-failed'

/** 켜기에서 끝나지 않을 수 있는 단계 */
export type WebPushStep = 'permission' | 'server' | 'worker' | 'subscribe'

/** 단계마다 스위치를 잠가 두는 시간. 넘으면 안내로 바꾸고 작업은 뒤에서 계속 기다린다. */
export const WEB_PUSH_STEP_LIMIT_MS: Record<WebPushStep, number> = {
  permission: 8_000,
  server: 15_000,
  worker: 10_000,
  subscribe: 20_000,
}
/** 끄기·로그아웃에서 브라우저 작업 하나를 기다리는 시간. 넘으면 실패로 보고 다음 단계로 간다. */
export const WEB_PUSH_OFF_LIMIT_MS = 5_000

const STALLED_RESULT: Record<WebPushStep, WebPushEnableResult> = {
  permission: 'permission-pending',
  server: 'server-timeout',
  worker: 'worker-timeout',
  subscribe: 'subscribe-timeout',
}

/** 진행 중인 등록·켜기를 그만두게 한 이유 */
type EndReason = 'off' | 'cancel' | 'logout' | 'session'

/** 스위치를 한 번 켠 시도 */
interface Attempt {
  /** 등록(PUT)까지 끝났는지 */
  registered: boolean
  /** `enable()`이 돌려준 첫 결과 */
  first: Promise<WebPushEnableResult>
  timer: ReturnType<typeof setTimeout> | undefined
  /** `enable()`을 부른 쪽에 첫 결과를 돌려준다(두 번째부터는 무시됨). */
  report: (result: WebPushEnableResult) => void
}

/** 기다리는 동안 사용자가 다른 선택을 해 이 작업의 결과를 쓰지 않음 */
class SupersededError extends Error {}

/** `work`를 `ms`까지만 기다린다. 작업 자체는 멈추지 않는다. */
function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('TIMEOUT')), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** 끝날 때까지 하나만 실행한다. 진행 중이면 새로 시작하지 않고 그 작업을 함께 기다린다. */
function singleFlight<A extends unknown[], T>(start: (...args: A) => Promise<T>) {
  let running: Promise<T> | null = null
  const run = (...args: A): Promise<T> => {
    if (running) return running
    const current = start(...args)
    running = current
    const clear = () => {
      if (running === current) running = null
    }
    current.then(clear, clear)
    return current
  }
  /** 진행 중인 작업이 끝날 때까지만 기다린다(결과는 보지 않음). */
  const settled = async () => {
    await running?.catch(() => undefined)
  }
  return { run, settled }
}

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
  /** 스위치를 잠가 둘 만큼 짧은 작업 중인지(시간 제한을 넘기면 풀린다) */
  const busy = ref(false)
  /** 켜기가 아직 끝나지 않았는지. 시간 제한을 넘겨 뒤에서 기다리는 동안에도 true */
  const enabling = ref(false)
  /** 켜기에서 지금 기다리는 단계 */
  const step = ref<WebPushStep | null>(null)
  /** 화면에 안내할 마지막 결과. 늦게 끝난 결과도 여기에 반영된다. */
  const result = ref<WebPushResult | null>(null)
  const subscriptionId = ref<string | null>(readStoredId())
  /** 이 기기가 구독돼 서버에 등록돼 있는지 */
  const subscribed = ref(subscriptionId.value !== null)

  /** 끄기·취소·로그아웃·세션 종료마다 늘어난다. 이전 값으로 시작한 작업의 늦은 결과는 버린다. */
  let epoch = 0
  let endReason: EndReason = 'session'
  /** 로그인 세션이 끝날 때마다 늘어난다. 이전 세션의 정리 요청을 새 세션으로 보내지 않게 한다. */
  let session = 0
  let attempt: Attempt | null = null
  let registering: { epoch: number; step: WebPushStep; promise: Promise<void> } | null = null
  let turningOff = false
  /** 끄거나 켜기를 취소했으면 다시 켤 때까지 자동 재등록을 하지 않는다. */
  let declined = false
  let screenOpen = true

  // 브라우저 작업은 취소할 수 없으므로, 시간이 지나 다시 눌러도 진행 중인 것을 이어서 기다린다.
  const permissionRequest = singleFlight(requestNotificationPermission)
  const unsubscription = singleFlight((subscription: PushSubscription) => subscription.unsubscribe())
  const subscribing = singleFlight(subscribeBrowser)
  /** 설정 저장은 앞 저장이 끝난 뒤에 보낸다. 늦게 끝난 이전 값이 새 값을 덮지 않는다. */
  let lastSave: Promise<unknown> = Promise.resolve()

  function setSubscriptionId(id: string | null) {
    subscriptionId.value = id
    writeStoredId(id)
  }

  /** 브라우저 지원·권한 상태를 다시 읽는다(설정 화면 진입 때). */
  function refreshEnvironment() {
    support.value = detectWebPushSupport()
    permission.value = currentPermission()
  }

  /** 다른 알림 설정은 그대로 두고 `webPushEnabled`만 바꿔 저장한다. 저장하기 전 값을 돌려준다. */
  async function savePushPreference(webPushEnabled: boolean): Promise<boolean> {
    const notifications = useNotificationStore()
    const at = session
    const current = notifications.preferences ?? (await notifications.loadPreferences())
    if (at !== session) throw new SupersededError()
    await notifications.savePreferences({
      dailyReportInAppEnabled: current.dailyReportInAppEnabled,
      budget80Enabled: current.budget80Enabled,
      budgetExceededEnabled: current.budgetExceededEnabled,
      dailyTargetExceededEnabled: current.dailyTargetExceededEnabled,
      webPushEnabled,
    })
    return current.webPushEnabled
  }

  /** 앞선 저장이 끝나면 저장한다. 차례가 왔을 때 `stillWanted`가 거짓이면 보내지 않는다. */
  function queuePreferenceSave(webPushEnabled: boolean, stillWanted: () => boolean): Promise<boolean> {
    const save = lastSave.then(() => {
      if (!stillWanted()) throw new SupersededError()
      return savePushPreference(webPushEnabled)
    })
    lastSave = save.catch(() => undefined)
    return save
  }

  /**
   * 활성화된 서비스 워커로 이 브라우저를 구독한다. 이미 같은 키로 구독돼 있으면 그 구독을 쓰고,
   * 키가 바뀌었으면 해제 후 새로 구독한다.
   */
  async function subscribeBrowser(registration: ServiceWorkerRegistration, applicationServerKey: Uint8Array) {
    // 시간이 지나 넘어간 이전 해제가 새 구독을 지우지 않게 먼저 끝낸다.
    await unsubscription.settled()
    const existing = await registration.pushManager.getSubscription()
    if (existing && sameKey(existing.options?.applicationServerKey, applicationServerKey)) {
      return { subscription: existing, created: false }
    }
    if (existing) await unsubscription.run(existing).catch(() => false)
    const created = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    return { subscription: created, created: true }
  }

  /** 켜기가 이 단계를 기다리기 시작했다. 제한 시간을 새로 잰다. */
  function watchStep(next: WebPushStep) {
    const current = attempt
    if (!current) return
    clearTimeout(current.timer)
    step.value = next
    busy.value = true
    result.value = null
    current.timer = setTimeout(() => stall(current, next), WEB_PUSH_STEP_LIMIT_MS[next])
  }

  /** 제한 시간을 넘겼다. 스위치를 풀고 안내하되, 화면이 열려 있으면 작업은 계속 기다린다. */
  function stall(current: Attempt, at: WebPushStep) {
    if (attempt !== current) return
    if (!screenOpen) {
      cancelEnable()
      return
    }
    busy.value = false
    const blocked = at === 'permission' && currentPermission() === 'denied'
    const stalled = blocked ? 'denied' : STALLED_RESULT[at]
    result.value = stalled
    current.report(stalled)
  }

  /** 진행 중인 켜기와 등록을 그만둔다. 이미 시작한 브라우저·서버 작업의 늦은 결과는 각자 정리한다. */
  function end(reason: EndReason) {
    epoch++
    endReason = reason
    if (reason === 'logout' || reason === 'session') session++
    const current = attempt
    if (reason !== 'cancel' || current?.registered) subscribed.value = false
    if (!current) return
    attempt = null
    clearTimeout(current.timer)
    enabling.value = false
    busy.value = false
    step.value = null
    result.value = null
    current.report('cancelled')
    // 취소하기 전에 등록까지 끝났으면 되돌린다(끄기와 로그아웃은 스스로 해제한다).
    if (reason === 'cancel' && current.registered) void unsubscribeAndDelete()
  }

  /** 지금도 이 기기를 등록해 두려는 작업이나 상태가 있는지 */
  const isWanted = () => subscribed.value || registering?.epoch === epoch

  /** 그만둔 뒤에 끝난 구독을 되돌린다. 그 사이 다시 켰으면 건드리지 않는다. */
  async function discardLate(late: { subscription: PushSubscription; created: boolean }, savedId: string | null, at: number) {
    if (isWanted()) return
    const drop = late.created || endReason === 'off' || endReason === 'logout'
    if (!drop) return
    await unsubscription.settled()
    await unsubscription.run(late.subscription).catch(() => false)
    // 세션이 바뀌었으면 서버에 보내지 않는다. 해제된 구독은 다음 발송 때 서버가 지운다.
    if (savedId && at === session && !isWanted()) await deletePushSubscription(savedId).catch(() => undefined)
  }

  /**
   * VAPID 키로 이 브라우저를 구독하고 서버에 PUT해 `id`를 보관한다.
   * 단계마다 그 사이 사용자가 다른 선택을 했는지 확인하고, 그랬으면 되돌린 뒤 `SupersededError`를 던진다.
   */
  async function subscribeAndRegister(mine: { epoch: number; step: WebPushStep }) {
    const at = session
    const enter = (next: WebPushStep) => {
      if (mine.epoch !== epoch) throw new SupersededError()
      mine.step = next
      watchStep(next)
    }
    const { publicKey } = await getVapidPublicKey()
    enter('worker')
    unavailable.value = false
    const registration = await getActiveServiceWorkerRegistration()
    enter('subscribe')
    const current = await subscribing.run(registration, base64UrlToUint8Array(publicKey))
    if (mine.epoch !== epoch) {
      await discardLate(current, null, at)
      throw new SupersededError()
    }
    enter('server')
    const saved = await registerPushSubscription(subscriptionToDto(current.subscription))
    if (mine.epoch !== epoch) {
      await discardLate(current, saved.id, at)
      throw new SupersededError()
    }
    setSubscriptionId(saved.id)
    subscribed.value = true
  }

  /** 이 기기를 등록한다. 켜기와 자동 재등록이 겹치면 진행 중인 등록을 함께 기다린다. */
  function register(): Promise<void> {
    if (registering?.epoch === epoch) {
      watchStep(registering.step)
      return registering.promise
    }
    const mine = { epoch, step: 'server' as WebPushStep, promise: Promise.resolve() }
    registering = mine
    watchStep('server')
    mine.promise = subscribeAndRegister(mine).finally(() => {
      if (registering === mine) registering = null
    })
    return mine.promise
  }

  /** 켜기 한 번의 전체 순서. 첫 `await` 전에 권한을 요청한다. */
  async function runEnable(mine: Attempt): Promise<WebPushEnableResult> {
    if (permission.value !== 'granted') {
      watchStep('permission')
      const answer = await permissionRequest.run()
      if (attempt !== mine) return 'cancelled'
      permission.value = answer
      if (answer !== 'granted') return answer === 'denied' ? 'denied' : 'dismissed'
    }

    try {
      await register()
    } catch (error) {
      if (attempt !== mine) return 'cancelled'
      if (!isUnavailable(error)) return 'error'
      unavailable.value = true
      return 'unavailable'
    }
    if (attempt !== mine) return 'cancelled'
    mine.registered = true

    watchStep('server')
    const at = session
    let before: boolean
    try {
      before = await queuePreferenceSave(true, () => attempt === mine)
    } catch {
      return attempt === mine ? 'error' : 'cancelled'
    }
    if (attempt === mine) return 'enabled'
    // 저장하는 사이 끄거나 취소했다. 다시 켠 시도가 없으면 사용자가 고른 값으로 되돌린다.
    if (endReason === 'off' || !before) {
      await queuePreferenceSave(false, () => at === session && !attempt && !subscribed.value).catch(() => undefined)
    }
    return 'cancelled'
  }

  /**
   * 설정 토글을 켤 때 부른다. **사용자 클릭 안에서** 첫 비동기 작업으로 권한을 요청해야 한다.
   * 권한 → VAPID 키 → 서비스 워커 활성화 → subscribe → PUT 구독 → `webPushEnabled: true` 저장 순서다.
   * 한 단계가 제한 시간을 넘기면 그 사정을 바로 돌려주고, 늦게 끝나면 이어서 켠 뒤 `result`에 반영한다.
   * 기다리는 중에 다시 부르면 새로 요청하지 않고 지금 상태를 돌려준다.
   */
  function enable(): Promise<WebPushEnableResult> {
    if (attempt) {
      const stalled = result.value as WebPushEnableResult | null
      return stalled ? Promise.resolve(stalled) : attempt.first
    }
    refreshEnvironment()
    if (support.value !== 'supported') return Promise.resolve(support.value)
    if (busy.value) return Promise.resolve('error')
    declined = false
    let report: Attempt['report'] = () => undefined
    const first = new Promise<WebPushEnableResult>((resolve) => (report = resolve))
    const mine: Attempt = { registered: false, first, timer: undefined, report }
    attempt = mine
    enabling.value = true
    void runEnable(mine).then((final) => {
      if (attempt !== mine) return
      attempt = null
      clearTimeout(mine.timer)
      enabling.value = false
      busy.value = false
      step.value = null
      result.value = final
      report(final)
    })
    return first
  }

  /** 기다리는 중인 켜기를 그만둔다. 나중에 허용하거나 등록이 끝나도 켜지 않는다. */
  function cancelEnable() {
    if (!attempt) return
    declined = true
    end('cancel')
  }

  /**
   * 이 브라우저 구독을 해제한다: `unsubscribe()` 후 `DELETE /users/me/push-subscriptions/{id}`.
   * `id`를 모르면 같은 endpoint를 PUT해(같은 `id`가 돌아옴) 얻는다. 404는 이미 해제된 것으로 본다.
   * 실패하거나 제한 시간을 넘긴 단계는 건너뛰고 false를 돌려준다.
   */
  async function unsubscribeAndDelete(): Promise<boolean> {
    let ok = true
    const storedId = subscriptionId.value
    let id = storedId
    let current: PushSubscription | null = null
    try {
      current = await limit(getCurrentSubscription(), WEB_PUSH_OFF_LIMIT_MS)
    } catch {
      ok = false
    }
    if (!id && current) {
      try {
        id = (await limit(registerPushSubscription(subscriptionToDto(current)), WEB_PUSH_OFF_LIMIT_MS)).id
      } catch {
        ok = false
      }
    }
    if (current) {
      try {
        await limit(unsubscription.run(current), WEB_PUSH_OFF_LIMIT_MS)
      } catch {
        ok = false
      }
    }
    if (id) {
      try {
        await limit(deletePushSubscription(id), WEB_PUSH_OFF_LIMIT_MS)
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) ok = false
      }
    }
    // 정리하는 사이 다시 켜서 새로 등록했으면 그 id를 남긴다.
    if (subscriptionId.value === storedId) {
      setSubscriptionId(null)
      subscribed.value = false
    }
    return ok
  }

  /**
   * 설정 토글을 끌 때 부른다(계약 D22 순서).
   * 1) `unsubscribe()` 2) `DELETE /users/me/push-subscriptions/{id}`(404는 해제된 것으로 보고 계속)
   * 3) `webPushEnabled: false` 저장. 1)~2)의 실패는 삼키고 3)으로 진행하며, 3)이 실패하거나 늦으면 던진다.
   */
  async function disable() {
    end('off')
    const at = session
    busy.value = true
    turningOff = true
    declined = true
    result.value = null
    try {
      await unsubscribeAndDelete()
      if (at !== session) return
      const save = queuePreferenceSave(false, () => at === session && !attempt)
      await limit(save, WEB_PUSH_STEP_LIMIT_MS.server)
      if (at === session) result.value = 'disabled'
    } catch (error) {
      if (at === session) result.value = 'disable-failed'
      throw error
    } finally {
      if (at === session) {
        turningOff = false
        busy.value = false
      }
    }
  }

  /**
   * 로그아웃 직전에 부른다(인증이 살아 있을 때 DELETE). 계약 D22대로 `unsubscribe()`와 DELETE만 하고
   * `webPushEnabled`는 바꾸지 않는다(계정 설정이라 다른 기기는 계속 받는다).
   * 어떤 실패도 던지지 않고 단계마다 시간 제한이 있어 로그아웃을 막지 않는다.
   */
  async function teardownForLogout() {
    end('logout')
    try {
      await unsubscribeAndDelete()
    } catch {
      // 로그아웃은 계속한다.
    }
  }

  /**
   * 탈퇴가 끝난 뒤에 부른다. 서버 구독은 이미 지워졌으므로 API는 부르지 않고 브라우저 구독만 해제한다.
   * 진행 중이던 등록과 저장된 id는 바로 버리고, 해제가 실패하거나 끝나지 않아도 제한 시간 뒤에 돌아온다.
   */
  async function releaseForWithdrawal() {
    end('logout')
    setSubscriptionId(null)
    const release = async () => {
      const current = await getCurrentSubscription()
      if (current) await unsubscription.run(current)
    }
    await limit(release(), WEB_PUSH_OFF_LIMIT_MS).catch(() => undefined)
  }

  /**
   * 앱 시작·로그인·`pushsubscriptionchange` 때 현재 구독을 다시 PUT한다
   * (서버가 404/410 구독을 지웠을 수 있음). 권한이 granted이고 설정이 켜진 경우에만 하며 실패는 삼킨다.
   */
  async function sync() {
    refreshEnvironment()
    if (support.value !== 'supported' || permission.value !== 'granted' || declined || turningOff) return
    const at = epoch
    try {
      const notifications = useNotificationStore()
      const preferences = notifications.preferences ?? (await notifications.loadPreferences())
      if (at !== epoch || !preferences.webPushEnabled) return
      await register()
    } catch (error) {
      if (at === epoch && isUnavailable(error)) unavailable.value = true
    }
  }

  /**
   * 설정 화면을 열거나 돌아왔을 때 권한과 이 기기의 구독을 다시 읽는다. 권한 창은 띄우지 않는다.
   * 이미 허용됐고 계정 설정도 켜져 있으면 앱 시작 때와 같은 규칙으로 다시 등록한다.
   */
  async function refreshDevice() {
    const before = permission.value
    refreshEnvironment()
    // 켜기가 기다리는 중이면 권한 변화는 그 요청이 직접 알아챈다.
    if (attempt || busy.value) return
    if (before !== 'granted' && permission.value === 'granted' && (result.value === 'denied' || result.value === 'dismissed')) {
      result.value = 'permission-granted'
    }
    const at = epoch
    try {
      const current = await limit(getCurrentSubscription(), WEB_PUSH_OFF_LIMIT_MS)
      if (at === epoch && !current && !registering && !attempt) subscribed.value = false
    } catch {
      // 읽지 못하면 알고 있던 상태를 그대로 둔다.
    }
    if (at !== epoch || attempt || subscribed.value || !useNotificationStore().preferences?.webPushEnabled) return
    await sync()
    if (subscribed.value && result.value === 'permission-granted') result.value = null
  }

  /** 설정 화면을 열었다. 지난 안내는 지운다. */
  function openScreen() {
    screenOpen = true
    if (!attempt) result.value = null
  }

  /**
   * 설정 화면을 떠났다. 이미 제한 시간을 넘겨 기다리던 켜기는 그만두고,
   * 아직 진행 중이면 제한 시간 안에 끝나는 것까지만 받아들인다.
   */
  function closeScreen() {
    screenOpen = false
    if (attempt && !busy.value) cancelEnable()
  }

  /** 로그아웃·세션 종료 때 화면 상태만 비운다(브라우저 구독 id는 다음 사용자의 재등록·해제에 쓰려고 남김). */
  function reset() {
    end('session')
    unavailable.value = false
    busy.value = false
    result.value = null
    subscribed.value = false
    turningOff = false
    declined = false
  }

  return {
    support,
    permission,
    unavailable,
    busy,
    enabling,
    step,
    result,
    subscriptionId,
    subscribed,
    refreshEnvironment,
    refreshDevice,
    openScreen,
    closeScreen,
    enable,
    cancelEnable,
    disable,
    unsubscribeAndDelete,
    teardownForLogout,
    releaseForWithdrawal,
    sync,
    reset,
  }
})
