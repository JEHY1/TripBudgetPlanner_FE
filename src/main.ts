import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from '@/app/App.vue'
import { router } from '@/app/router'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { configureSessionExpiredHandler } from '@/shared/api/client'
import { clearLegacyPendingReceipts } from '@/domains/receipt/legacyPendingReceipts'
import { useWebPushStore } from '@/domains/notification/stores/webPushStore'
import {
  registerServiceWorker,
  SW_MESSAGE_NAVIGATE,
  SW_MESSAGE_SUBSCRIPTION_CHANGE,
} from '@/domains/notification/webPush'
import '@/app/styles/global.css'

// 확정 전 영수증은 서버 목록으로 이어 가므로, 예전에 이 기기에 남긴 영수증 ID는 지운다.
clearLegacyPendingReceipts()

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

const auth = useAuthStore(pinia)
configureSessionExpiredHandler((reason) => {
  const redirect = router.currentRoute.value.fullPath
  auth.clearSession()
  if (router.currentRoute.value.name !== 'login' && router.currentRoute.value.name !== 'register') {
    void router.replace({ name: 'login', query: { redirect, session: reason } })
  }
})

app.use(router).mount('#app')

// 웹 푸시: 서비스 워커를 등록하고, 알림 클릭 이동·구독 변경 메시지를 받는다.
void registerServiceWorker()
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as { type?: string; url?: string } | null
    if (data?.type === SW_MESSAGE_NAVIGATE && typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//')) {
      void router.push(data.url)
    } else if (data?.type === SW_MESSAGE_SUBSCRIPTION_CHANGE && auth.isAuthenticated) {
      void useWebPushStore(pinia).sync()
    }
  })
}
