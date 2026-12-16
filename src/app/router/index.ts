import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import TabLayout from '@/app/layouts/TabLayout.vue'
import HomePage from '@/pages/home/HomePage.vue'

const routes: RouteRecordRaw[] = [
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
  { path: '/record', name: 'record', component: () => import('@/pages/record/RecordPage.vue') },
  { path: '/trips/new', name: 'new-trip', component: () => import('@/pages/new-trip/NewTripPage.vue') },
  { path: '/done', name: 'done', component: () => import('@/pages/done/DonePage.vue') },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})
