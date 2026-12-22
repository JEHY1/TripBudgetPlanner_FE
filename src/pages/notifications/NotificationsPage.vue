<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import AppIcon from '@/shared/components/icon/AppIcon.vue'
import type { IconName } from '@/shared/components/icon/icons'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import type { NotificationDto, NotificationType } from '@/domains/notification/api'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useToast } from '@/shared/composables/useToast'
import ReceivedInvitations from '@/domains/sharing/components/ReceivedInvitations.vue'
import { invitationPath, NOTIFICATION_TARGET_PATH } from '@/domains/notification/webPush'

/**
 * 타입별 아이콘·이동 화면. 일일 리포트 스냅샷 화면은 따로 두지 않고 리포트 탭(실시간 집계)으로 보낸다.
 * 이동 화면은 푸시 알림 클릭(`/push-open`)과 같은 규칙(`NOTIFICATION_TARGET_PATH`)을 쓴다.
 */
const TYPE_META: Record<NotificationType, { icon: IconName; label: string; to: string }> = {
  DAILY_REPORT: { icon: 'chart', label: '일일 리포트', to: NOTIFICATION_TARGET_PATH.DAILY_REPORT },
  BUDGET_80_PERCENT: { icon: 'wallet', label: '예산 80% 사용', to: NOTIFICATION_TARGET_PATH.BUDGET_80_PERCENT },
  BUDGET_EXCEEDED: { icon: 'wallet', label: '예산 초과', to: NOTIFICATION_TARGET_PATH.BUDGET_EXCEEDED },
  DAILY_TARGET_EXCEEDED: { icon: 'flag', label: '하루 권장액 초과', to: NOTIFICATION_TARGET_PATH.DAILY_TARGET_EXCEEDED },
  TRIP_INVITATION: { icon: 'people', label: '여행 초대', to: NOTIFICATION_TARGET_PATH.TRIP_INVITATION },
  TRIP_OWNERSHIP_TRANSFERRED: { icon: 'people', label: '여행 넘겨받음', to: NOTIFICATION_TARGET_PATH.TRIP_OWNERSHIP_TRANSFERRED },
}
const FALLBACK_META = { icon: 'more' as IconName, label: '알림', to: '/' }

const router = useRouter()
const store = useNotificationStore()
const { items, nextCursor, unreadCount, loading, loaded, error } = storeToRefs(store)
const tripStore = useTripStore()
const auth = useAuthStore()
const toast = useToast()

onMounted(() => void store.loadFirst())

function metaOf(item: NotificationDto) {
  return TYPE_META[item.type] ?? FALLBACK_META
}

const TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function timeText(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : TIME_FORMAT.format(date)
}

/** 읽음 처리 후 관련 여행으로 바꿔 해당 화면을 연다. 표시 문구는 서버 `title`/`body`를 그대로 쓴다. */
async function open(item: NotificationDto) {
  void store.markRead(item.id).catch(() => undefined)
  if (item.type === 'TRIP_INVITATION') {
    // 초대한 여행은 아직 내 여행이 아니므로 고르지 않고 초대 화면을 연다.
    const path = invitationPath(item)
    if (path) await router.push(path)
    else toast.show('초대 정보를 찾을 수 없어요. 받은 초대에서 확인해 주세요.')
    return
  }
  const target = metaOf(item).to
  const userId = auth.user?.id
  if (item.tripId && userId) {
    try {
      await tripStore.initialize(userId)
      const listed = () => tripStore.trips.some((trip) => trip.id === item.tripId)
      // 앱을 켜 둔 사이 참여했거나 넘겨받은 여행이면 목록과 역할이 낡았다.
      if (item.type === 'TRIP_OWNERSHIP_TRANSFERRED' || !listed()) await tripStore.refreshTripList()
      if (!listed()) {
        toast.show('삭제했거나 찾을 수 없는 여행의 알림이에요.')
        return
      }
      if (tripStore.currentId !== item.tripId) await tripStore.selectTrip(item.tripId)
    } catch {
      toast.show('여행 정보를 불러오지 못했어요. 다시 시도해 주세요.')
      return
    }
  }
  await router.push(target)
  if (item.type === 'TRIP_OWNERSHIP_TRANSFERRED') toast.show('이제 이 여행을 관리해요. 여행 정보 변경과 결산, 멤버 관리를 할 수 있어요.', 4000)
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="알림" @back="goBack" />
    <div class="content no-scrollbar">
      <ReceivedInvitations />
      <p v-if="loaded && unreadCount > 0" class="summary">안 읽은 알림 {{ unreadCount }}개</p>

      <div v-if="error && items.length === 0" class="state" role="alert">
        <span>알림을 불러오지 못했어요.</span>
        <button type="button" :disabled="loading" @click="store.loadFirst()">다시 시도</button>
      </div>
      <p v-else-if="!loaded && loading" class="state">불러오는 중이에요…</p>
      <!-- 빈 알림함을 보는 동안 저장 뒤 다시 읽은 수가 늘어난 경우 -->
      <div v-else-if="loaded && items.length === 0 && unreadCount > 0" class="state" role="status">
        <span>새 알림이 왔어요.</span>
        <button type="button" :disabled="loading" @click="store.loadFirst()">알림 보기</button>
      </div>
      <p v-else-if="loaded && items.length === 0" class="state">
        아직 알림이 없어요. 매일 23시에 정리하는 소비 리포트와, 예산이 얼마 남지 않았거나 넘었을 때 보내는 알림이 여기에 모여요.
      </p>

      <ul v-if="items.length > 0" class="list">
        <li v-for="item in items" :key="item.id">
          <button type="button" class="item" :class="{ unread: item.readAt === null }" @click="open(item)">
            <span class="icon"><AppIcon :name="metaOf(item).icon" :size="18" :stroke-width="1.8" /></span>
            <span class="text">
              <small>{{ metaOf(item).label }} · {{ timeText(item.createdAt) }}</small>
              <b>{{ item.title }}</b>
              <span class="body">{{ item.body }}</span>
            </span>
            <span v-if="item.readAt === null" class="dot" aria-label="안 읽음" />
          </button>
        </li>
      </ul>

      <p v-if="error && items.length > 0" class="error" role="alert">알림을 더 불러오지 못했어요.</p>
      <button v-if="nextCursor" type="button" class="more" :disabled="loading" @click="store.loadMore()">
        {{ loading ? '불러오는 중…' : '더 보기' }}
      </button>

      <button type="button" class="settings" @click="router.push('/account')">알림 설정</button>
    </div>
  </FullScreenLayout>
</template>

<style scoped>
.content {
  flex: 1;
  overflow-y: auto;
  padding: 4px 16px calc(24px + var(--safe-bottom));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.summary {
  font-size: 13px;
  color: var(--color-text-muted);
  padding: 0 4px;
}
.state {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 32px 8px;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-faint);
  text-align: center;
}
.state button,
.more,
.settings {
  min-height: 44px;
  padding: 0 12px;
  font-weight: 700;
  color: var(--color-brand);
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.item {
  width: 100%;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius-item);
  background: var(--color-surface);
  text-align: left;
}
.item.unread {
  background: var(--color-brand-soft);
}
.icon {
  flex: none;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: var(--color-bg);
  color: var(--color-brand);
}
.text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.text small {
  font-size: 12px;
  color: var(--color-text-faint);
}
.text b {
  font-size: 15px;
  font-weight: 700;
}
.body {
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-text-muted);
}
.dot {
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--color-warn);
}
.error {
  font-size: 13px;
  color: var(--color-danger);
  padding: 0 4px;
}
.settings {
  align-self: center;
  color: var(--color-text-muted);
}
</style>
