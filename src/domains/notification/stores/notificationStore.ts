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

  /** 첫 페이지를 다시 받는다(알림함 진입 시). `unreadCount`도 함께 갱신된다. */
  async function loadFirst() {
    const id = ++sequence
    loading.value = true
    error.value = null
    try {
      const feed = await listNotifications({ limit: PAGE_SIZE })
      if (id !== sequence) return
      items.value = feed.items
      nextCursor.value = feed.nextCursor
      unreadCount.value = feed.unreadCount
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
      const feed = await listNotifications({ cursor: nextCursor.value, limit: PAGE_SIZE })
      if (id !== sequence) return
      const known = new Set(items.value.map((item) => item.id))
      items.value = [...items.value, ...feed.items.filter((item) => !known.has(item.id))]
      nextCursor.value = feed.nextCursor
      unreadCount.value = feed.unreadCount
    } catch (failure) {
      if (id === sequence) error.value = errorCode(failure)
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  /** 상단 배지용 안 읽은 수만 갱신한다(앱 진입·탭 화면 복귀 시). 실패는 배지를 그대로 둔다. */
  async function refreshUnreadCount() {
    try {
      const feed = await listNotifications({ limit: 1, unreadOnly: true })
      unreadCount.value = feed.unreadCount
    } catch {
      // 배지는 보조 정보라 실패해도 화면을 막지 않는다.
    }
  }

  /** 읽음 처리(멱등). 처음 읽은 경우에만 안 읽은 수를 줄인다. */
  async function markRead(notificationId: string) {
    const index = items.value.findIndex((item) => item.id === notificationId)
    if (index >= 0 && items.value[index].readAt !== null) return items.value[index]
    const updated = await markNotificationRead(notificationId)
    const at = items.value.findIndex((item) => item.id === notificationId)
    if (at >= 0) {
      if (items.value[at].readAt === null && updated.readAt !== null) unreadCount.value = Math.max(0, unreadCount.value - 1)
      items.value[at] = updated
    }
    return updated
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
    markRead,
    loadPreferences,
    savePreferences,
    reset,
  }
})
