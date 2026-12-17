import { apiRequest } from '@/shared/api/client'

export type NotificationType = 'DAILY_REPORT' | 'BUDGET_80_PERCENT' | 'BUDGET_EXCEEDED' | 'DAILY_TARGET_EXCEEDED'

/** 계약 `Notification`. 화면 문구는 `type`별로 FE가 정할 수 있고, `payload`는 수치·리소스 ID만 담는다. */
export interface NotificationDto {
  id: string
  type: NotificationType
  tripId: string | null
  /** 일일 리포트 스냅샷 (`GET /trips/{tripId}/reports/daily`) 연결. 없으면 null */
  reportId: string | null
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
 * 설정 전체 교체. 불리언 4개는 모두 필수, `timeZone`은 읽기 전용이라 보내지 않는다
 * (`Asia/Seoul` 외 값은 400 `VALIDATION_ERROR`).
 */
export function updateNotificationPreferences(input: NotificationPreferencesInput): Promise<NotificationPreferencesDto> {
  const body: NotificationPreferencesInput = {
    dailyReportInAppEnabled: input.dailyReportInAppEnabled,
    budget80Enabled: input.budget80Enabled,
    budgetExceededEnabled: input.budgetExceededEnabled,
    dailyTargetExceededEnabled: input.dailyTargetExceededEnabled,
  }
  return apiRequest<NotificationPreferencesDto>('/users/me/notification-preferences', { method: 'PUT', body })
}
