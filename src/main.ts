// 라우터보다 먼저 초대 토큰을 주소에서 지운다. 순서를 바꾸지 않는다.
import '@/app/inviteEntry'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from '@/app/App.vue'
import { router } from '@/app/router'
import { installPageCacheGuard } from '@/app/pageCacheGuard'
import { installStaleBuildReload } from '@/app/staleBuildReload'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { installWithdrawalTabSync } from '@/app/withdrawalExit'
import { useAuthStore } from '@/domains/auth/stores/authStore'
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
installSessionExpiredHandler(router)
installWithdrawalTabSync(router)
installStaleBuildReload(router)

app.use(router).mount('#app')
installPageCacheGuard(router)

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
