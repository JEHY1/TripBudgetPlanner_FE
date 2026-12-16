import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from '@/app/App.vue'
import { router } from '@/app/router'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { configureSessionExpiredHandler } from '@/shared/api/client'
import '@/app/styles/global.css'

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
