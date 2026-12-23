import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import TabLayout from '@/app/layouts/TabLayout.vue'
import HomePage from '@/pages/home/HomePage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripOwner, isTripShared, OWNER_ONLY_MESSAGE } from '@/domains/trip/types'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { useToast } from '@/shared/composables/useToast'
import { resolvePushOpenTarget } from '@/domains/notification/pushOpen'

const routes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/pages/auth/AuthPage.vue') },
  { path: '/register', name: 'register', component: () => import('@/pages/auth/AuthPage.vue') },
  /* 하단 탭이 있는 화면 */
  {
    path: '/',
    component: TabLayout,
    children: [
      { path: '', name: 'home', component: HomePage },
      { path: 'explore', name: 'explore', component: () => import('@/pages/explore/ExplorePage.vue') },
      { path: 'history', name: 'history', component: () => import('@/pages/history/HistoryPage.vue') },
      { path: 'report', name: 'report', component: () => import('@/pages/report/ReportPage.vue') },
    ],
  },
  /* 전체 화면 단계형 화면 */
  { path: '/budget', name: 'budget', component: () => import('@/pages/budget/BudgetPage.vue') },
  { path: '/costs', name: 'costs', component: () => import('@/pages/costs/CostsPage.vue') },
  { path: '/record', name: 'record', component: () => import('@/pages/record/RecordPage.vue') },
  { path: '/receipt', name: 'receipt', component: () => import('@/pages/receipt/ReceiptPage.vue') },
  { path: '/trips/new', name: 'new-trip', component: () => import('@/pages/new-trip/NewTripPage.vue') },
  { path: '/trips/:tripId/edit', name: 'edit-trip', component: () => import('@/pages/new-trip/NewTripPage.vue') },
  { path: '/trips/:tripId/members', name: 'trip-members', component: () => import('@/pages/members/MembersPage.vue') },
  { path: '/invitations/:invitationId', name: 'invitation', component: () => import('@/pages/invitation/InvitationPage.vue') },
  { path: '/invite', name: 'invite', component: () => import('@/pages/invite/InvitePage.vue') },
  { path: '/done', name: 'done', component: () => import('@/pages/done/DonePage.vue') },
  { path: '/account', name: 'account', component: () => import('@/pages/account/AccountPage.vue') },
  { path: '/notifications', name: 'notifications', component: () => import('@/pages/notifications/NotificationsPage.vue') },
  { path: '/chat', name: 'chat', component: () => import('@/pages/chat/ChatPage.vue') },
  // 대화가 여행마다 하나로 바뀌며 없어진 목록 화면. 옛 주소로 들어와도 대화를 연다.
  { path: '/chat/history', redirect: '/chat' },
  // 푸시 알림 클릭 진입점. 화면을 그리지 않고 가드에서 실제 화면으로 보낸다.
  { path: '/push-open', name: 'push-open', component: () => import('@/pages/notifications/NotificationsPage.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

router.beforeEach(async (to, from) => {
  const auth = useAuthStore()
  const authenticated = await auth.initialize()

  if (to.name === 'login' || to.name === 'register') {
    const redirect = to.query.redirect
    const safeRedirect =
      typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')
        ? redirect
        : '/'
    if (authenticated) return safeRedirect
    return true
  }

  if (to.name === 'invite') {
    // 토큰은 `inviteEntry`가 이미 옮겼다. 앱 안의 이동으로 들어온 주소에도 남기지 않는다.
    if (to.hash) return { name: 'invite', replace: true }
    if (auth.user) useTripStore().setOwner(auth.user.id)
    return true
  }

  if (!authenticated) return { name: 'login', query: { redirect: to.fullPath } }

  const trips = useTripStore()
  const userId = auth.user?.id
  if (!userId) return { name: 'login', query: { redirect: to.fullPath } }
  trips.setOwner(userId)

  if (to.name === 'push-open') return resolvePushOpenTarget(to.query, userId)

  if (to.name === 'account' || to.name === 'notifications' || to.name === 'invitation') return true

  try {
    await trips.initialize(userId)
  } catch {
    return true
  }
  if (auth.user?.id !== userId) return false

  // 여행 도우미와 새 여행은 여행이 없어도 쓸 수 있다. 새 여행은 여행이 있는지에 따라 보여 줄 것이 달라 목록을 읽고 연다.
  if (to.name === 'chat' || to.name === 'new-trip') return true

  // 여행이 없으면 홈에서 만들도록 안내한다. 홈에서 누른 것이면 왜 열리지 않는지 알린다.
  if (trips.trips.length === 0) {
    if (to.name === 'home') return true
    if (from.name === 'home') useToast().show('먼저 여행을 만들어 주세요.')
    return { name: 'home' }
  }

  const requestedTripId = typeof to.params.tripId === 'string' ? to.params.tripId : null
  if (requestedTripId) {
    const requestedTrip = trips.trips.find((item) => item.id === requestedTripId)
    if (!requestedTrip) return { name: 'home' }
    if (trips.currentId !== requestedTripId) {
      try {
        await trips.selectTrip(requestedTripId)
      } catch {
        return false
      }
      if (auth.user?.id !== userId) return false
    }
    // 고르면서 다시 읽은 역할과 상태로 판단한다.
    const trip = trips.trip
    if (to.name === 'edit-trip' && !isTripOwner(trip)) {
      useToast().show(OWNER_ONLY_MESSAGE)
      return { name: 'home' }
    }
    if (to.name === 'edit-trip' && trip.status === 'COMPLETED') return { name: 'home' }
    // 혼자 쓰는 여행이면 초대할 수 있을 때만 연다. 여행 공유가 없는 이전 서버에서는 열지 않는다.
    if (to.name === 'trip-members' && !isTripShared(trip)) {
      const sharing = useSharingStore()
      await sharing.ensure()
      if (!sharing.available) return { name: 'home' }
    }
  }

  // 결산은 만든 사람만 한다. 주소로 바로 들어온 멤버에게는 리포트만 보여 준다.
  if (to.name === 'done' && to.query.type === 'complete' && !isTripOwner(trips.trip)) return { name: 'report' }

  return true
})
