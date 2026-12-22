import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import TabLayout from '@/app/layouts/TabLayout.vue'
import HomePage from '@/pages/home/HomePage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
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

router.beforeEach(async (to) => {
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

  if (!authenticated) return { name: 'login', query: { redirect: to.fullPath } }

  const trips = useTripStore()
  const userId = auth.user?.id
  if (!userId) return { name: 'login', query: { redirect: to.fullPath } }
  trips.setOwner(userId)

  if (to.name === 'push-open') return resolvePushOpenTarget(to.query, userId)

  if (to.name === 'new-trip' || to.name === 'account' || to.name === 'notifications') return true

  try {
    await trips.initialize(userId)
  } catch {
    return true
  }
  if (auth.user?.id !== userId) return false

  // 여행 도우미는 여행이 없어도 쓸 수 있다.
  if (to.name === 'chat') return true

  if (trips.trips.length === 0) return { name: 'new-trip' }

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
    if (to.name === 'edit-trip' && requestedTrip.status === 'COMPLETED') return { name: 'home' }
  }

  return true
})
