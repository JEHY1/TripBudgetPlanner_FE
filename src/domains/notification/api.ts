import { apiRequest } from '@/shared/api/client'

export type NotificationType =
  | 'DAILY_REPORT'
  | 'BUDGET_80_PERCENT'
  | 'BUDGET_EXCEEDED'
  | 'DAILY_TARGET_EXCEEDED'
  | 'TRIP_INVITATION'
  | 'TRIP_OWNERSHIP_TRANSFERRED'

/** 계약 `Notification`. 화면 문구는 `type`별로 FE가 정할 수 있고, `payload`는 수치·리소스 ID만 담는다. */
export interface NotificationDto {
  id: string
  type: NotificationType
  tripId: string | null
  /** 일일 리포트 스냅샷 (`GET /trips/{tripId}/reports/daily`) 연결. 없으면 null */
  reportId: string | null
  /** 서버의 중복 방지 키. 사람마다 같은 키가 있을 수 있어 알림을 구분할 때는 `id`를 쓴다. */
  dedupeKey: string
  title: string
  body: string
  payloadVersion: number
  payload: Record<string, unknown>
  createdAt: string
  /** null = 안 읽음 */
  readAt: string | null
}

/** 계약 `NotificationFeed` (`createdAt DESC, id DESC`, opaque cursor) */
export interface NotificationFeedDto {
  items: NotificationDto[]
  /** 다음 페이지 커서. 마지막이면 null */
  nextCursor: string | null
  unreadCount: number
}

/** 계약 `NotificationPreferences`. `timeZone`은 읽기 전용(`Asia/Seoul`) */
export interface NotificationPreferencesDto {
  dailyReportInAppEnabled: boolean
  budget80Enabled: boolean
  budgetExceededEnabled: boolean
  dailyTargetExceededEnabled: boolean
  /** 만들어진 알림을 등록된 브라우저에 웹 푸시로도 보낸다(D20, 기본 false). PUT에서 필수 */
  webPushEnabled: boolean
  timeZone: 'Asia/Seoul'
}

export type NotificationPreferencesInput = Omit<NotificationPreferencesDto, 'timeZone'>

/** 알림함 목록. `cursor`는 서버가 준 값을 그대로 넘긴다(해석하지 않음). `limit`은 1..100 */
export function listNotifications(
  options: { cursor?: string | null; limit?: number; unreadOnly?: boolean } = {},
): Promise<NotificationFeedDto> {
  const params = new URLSearchParams()
  if (options.cursor) params.set('cursor', options.cursor)
  if (options.limit !== undefined) params.set('limit', String(Math.min(100, Math.max(1, Math.trunc(options.limit)))))
  if (options.unreadOnly) params.set('unreadOnly', 'true')
  const query = params.toString()
  return apiRequest<NotificationFeedDto>(`/notifications${query ? `?${query}` : ''}`)
}

export function getNotification(notificationId: string): Promise<NotificationDto> {
  return apiRequest<NotificationDto>(`/notifications/${encodeURIComponent(notificationId)}`)
}

/** 읽음 처리. 반복 호출해도 같은 결과(멱등)라 Idempotency-Key가 필요 없다. */
export function markNotificationRead(notificationId: string): Promise<NotificationDto> {
  return apiRequest<NotificationDto>(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' })
}

export function getNotificationPreferences(): Promise<NotificationPreferencesDto> {
  return apiRequest<NotificationPreferencesDto>('/users/me/notification-preferences')
}

/**
 * 설정 전체 교체. 불리언 5개(`webPushEnabled` 포함)는 모두 필수라 항상 넣는다
 * (빠지면 400 `VALIDATION_ERROR`, field `webPushEnabled`, code `REQUIRED`).
 * `timeZone`은 읽기 전용이라 보내지 않는다(`Asia/Seoul` 외 값은 400 `VALIDATION_ERROR`).
 */
export function updateNotificationPreferences(input: NotificationPreferencesInput): Promise<NotificationPreferencesDto> {
  const body: NotificationPreferencesInput = {
    dailyReportInAppEnabled: input.dailyReportInAppEnabled,
    budget80Enabled: input.budget80Enabled,
    budgetExceededEnabled: input.budgetExceededEnabled,
    dailyTargetExceededEnabled: input.dailyTargetExceededEnabled,
    webPushEnabled: input.webPushEnabled === true,
  }
  return apiRequest<NotificationPreferencesDto>('/users/me/notification-preferences', { method: 'PUT', body })
}

/** 계약 `VapidPublicKey`. 압축하지 않은 P-256 공개키(65바이트) base64url */
export interface VapidPublicKeyDto {
  publicKey: string
}

/** 계약 `PushSubscriptionCreate` = 브라우저 `PushSubscription.toJSON()` */
export interface PushSubscriptionCreateDto {
  endpoint: string
  expirationTime?: number | null
  keys: { p256dh: string; auth: string }
}

/** 계약 `PushSubscription`. endpoint·키는 응답에 없다. */
export interface PushSubscriptionDto {
  id: string
  createdAt: string
  expirationTime: string | null
}

/** 계약 `WebPushMessage`. 서비스 워커가 `event.data.json()`으로 읽는 푸시 본문 */
export interface WebPushMessageDto {
  payloadVersion: 1
  notificationId: string
  type: NotificationType
  tripId: string | null
  reportId: string | null
  title: string
  body: string
}

/**
 * 서버 VAPID 공개키를 받는다. 서버에 키가 없거나 웹 푸시가 꺼져 있으면 503 `WEB_PUSH_UNAVAILABLE`.
 * 키는 FE에 두지 않고 매번 서버에서 받는다.
 */
export function getVapidPublicKey(): Promise<VapidPublicKeyDto> {
  return apiRequest<VapidPublicKeyDto>('/push/vapid-public-key')
}

/**
 * 이 브라우저의 구독을 등록·갱신한다(endpoint 기준 upsert: 새 구독 201, 같은 endpoint 200·같은 `id`).
 * `subscription.toJSON()`을 그대로 보낸다. 멱등이라 Idempotency-Key가 없다.
 */
export function registerPushSubscription(subscription: PushSubscriptionCreateDto): Promise<PushSubscriptionDto> {
  const body: PushSubscriptionCreateDto = {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime ?? null,
    keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
  }
  return apiRequest<PushSubscriptionDto>('/users/me/push-subscriptions', { method: 'PUT', body })
}

/** 구독 해제(204). 없거나 이미 해제됐거나 다른 사용자의 구독이면 404라, 호출하는 쪽에서 해제된 것으로 본다. */
export function deletePushSubscription(subscriptionId: string): Promise<void> {
  return apiRequest<void>(`/users/me/push-subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'DELETE' })
}
