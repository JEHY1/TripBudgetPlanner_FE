import { defineStore } from 'pinia'
import { ref } from 'vue'
import { ApiError } from '@/shared/api/client'
import {
  getNotificationPreferences,
  listNotifications,
  markNotificationRead,
  updateNotificationPreferences,
  type NotificationDto,
  type NotificationPreferencesDto,
  type NotificationPreferencesInput,
} from '../api'

const PAGE_SIZE = 20

/**
 * 저장이 끝난 뒤 안 읽은 수를 다시 읽는 시점(ms). 서버는 저장을 커밋한 뒤 따로 예산 알림을 만든다(계약 D37).
 * 보통은 첫 번째로 충분하고, 두 번째는 서버가 늦거나 첫 요청이 실패한 경우를 위한 마지막 확인이다.
 */
export const UNREAD_REFRESH_DELAYS_MS = [1500, 6000]

function errorCode(error: unknown) {
  return error instanceof ApiError ? error.code : error instanceof Error ? error.message : 'UNKNOWN_ERROR'
}

/** 인앱 알림함 상태 (로그인 사용자 단위, 로그아웃 시 reset) */
export const useNotificationStore = defineStore('notification', () => {
  const items = ref<NotificationDto[]>([])
  const nextCursor = ref<string | null>(null)
  const unreadCount = ref(0)
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref<string | null>(null)
  const preferences = ref<NotificationPreferencesDto | null>(null)
  let sequence = 0
  /** 로그인 세션 구분. 이전 사용자의 늦은 응답이 설정을 덮지 않게 한다. */
  let session = 0
  /** 안 읽은 수를 주는 요청의 시작 순서와, 화면에 반영한 마지막 순서 */
  let countOrder = 0
  let appliedCountOrder = 0
  /** 읽음 처리의 시작·끝마다 늘고, 그 사이에 걸친 개수 응답을 가려낸다. */
  let readRevision = 0
  let pendingReads = 0
  let recountAfterReads = false
  let refreshTimers: ReturnType<typeof setTimeout>[] = []

  /**
   * 안 읽은 수를 주는 요청을 보내기 직전에 부르고, 응답의 수는 돌려받은 함수로만 반영한다.
   * 더 나중에 시작한 요청이 이미 반영됐거나 세션이 바뀌었으면 버리고, 읽음 처리와 겹쳤으면 버린 뒤 다시 읽는다.
   */
  function trackUnreadCount() {
    const at = session
    const order = ++countOrder
    const revision = readRevision
    return (count: number) => {
      if (at !== session || order < appliedCountOrder) return
      if (pendingReads > 0) {
        recountAfterReads = true
      } else if (revision !== readRevision) {
        void refreshUnreadCount()
      } else {
        appliedCountOrder = order
        unreadCount.value = count
      }
    }
  }

  /** 첫 페이지를 다시 받는다(알림함 진입 시). `unreadCount`도 함께 갱신된다. */
  async function loadFirst() {
    const id = ++sequence
    loading.value = true
    error.value = null
    try {
      const applyUnreadCount = trackUnreadCount()
      const feed = await listNotifications({ limit: PAGE_SIZE })
      if (id !== sequence) return
      items.value = feed.items
      nextCursor.value = feed.nextCursor
      applyUnreadCount(feed.unreadCount)
      loaded.value = true
    } catch (failure) {
      if (id === sequence) error.value = errorCode(failure)
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  /** 서버가 준 opaque cursor로 다음 페이지를 이어 붙인다. */
  async function loadMore() {
    if (!nextCursor.value || loading.value) return
    const id = ++sequence
    loading.value = true
    error.value = null
    try {
      const applyUnreadCount = trackUnreadCount()
      const feed = await listNotifications({ cursor: nextCursor.value, limit: PAGE_SIZE })
      if (id !== sequence) return
      const known = new Set(items.value.map((item) => item.id))
      items.value = [...items.value, ...feed.items.filter((item) => !known.has(item.id))]
      nextCursor.value = feed.nextCursor
      applyUnreadCount(feed.unreadCount)
    } catch (failure) {
      if (id === sequence) error.value = errorCode(failure)
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  /** 안 읽은 수만 갱신한다(앱 진입·탭 화면 복귀·저장 뒤). 알림함 목록과 커서는 건드리지 않고, 실패하면 수를 그대로 둔다. */
  async function refreshUnreadCount() {
    const applyUnreadCount = trackUnreadCount()
    try {
      const feed = await listNotifications({ limit: 1, unreadOnly: true })
      applyUnreadCount(feed.unreadCount)
    } catch {
      // 배지는 보조 정보라 실패해도 화면을 막지 않는다.
    }
  }

  function cancelScheduledRefresh() {
    refreshTimers.forEach(clearTimeout)
    refreshTimers = []
  }

  /**
   * 지출·예산 저장이 성공한 뒤 부른다. 기다리지 않고 바로 돌아오며, 정해진 시점에 안 읽은 수만 다시 읽는다.
   * 연달아 저장하면 마지막 저장을 기준으로 합치고, 로그아웃·계정 변경(`reset`) 때 취소한다.
   */
  function scheduleUnreadRefresh() {
    cancelScheduledRefresh()
    refreshTimers = UNREAD_REFRESH_DELAYS_MS.map((delay) => setTimeout(() => void refreshUnreadCount(), delay))
  }

  /** 읽음 처리(멱등). 처음 읽은 경우에만 안 읽은 수를 줄인다. */
  async function markRead(notificationId: string) {
    const index = items.value.findIndex((item) => item.id === notificationId)
    if (index >= 0 && items.value[index].readAt !== null) return items.value[index]
    const startedSession = session
    pendingReads++
    readRevision++
    try {
      const updated = await markNotificationRead(notificationId)
      const at = items.value.findIndex((item) => item.id === notificationId)
      if (at >= 0) {
        if (items.value[at].readAt === null && updated.readAt !== null) unreadCount.value = Math.max(0, unreadCount.value - 1)
        items.value[at] = updated
      }
      return updated
    } finally {
      if (startedSession === session) {
        pendingReads--
        readRevision++
        if (pendingReads === 0 && recountAfterReads) {
          recountAfterReads = false
          void refreshUnreadCount()
        }
      }
    }
  }

  async function loadPreferences() {
    const at = session
    const loaded = await getNotificationPreferences()
    if (at === session) preferences.value = loaded
    return loaded
  }

  /** 설정 전체 교체. 실패하면 이전 값으로 되돌리고 오류를 던진다. */
  async function savePreferences(input: NotificationPreferencesInput) {
    const at = session
    const previous = preferences.value
    if (previous) preferences.value = { ...previous, ...input }
    try {
      const saved = await updateNotificationPreferences(input)
      if (at === session) preferences.value = saved
    } catch (failure) {
      if (at === session) preferences.value = previous
      throw failure
    }
  }

  function reset() {
    sequence++
    session++
    cancelScheduledRefresh()
    pendingReads = 0
    recountAfterReads = false
    items.value = []
    nextCursor.value = null
    unreadCount.value = 0
    loading.value = false
    loaded.value = false
    error.value = null
    preferences.value = null
  }

  return {
    items,
    nextCursor,
    unreadCount,
    loading,
    loaded,
    error,
    preferences,
    loadFirst,
    loadMore,
    refreshUnreadCount,
    scheduleUnreadRefresh,
    markRead,
    loadPreferences,
    savePreferences,
    reset,
  }
})
