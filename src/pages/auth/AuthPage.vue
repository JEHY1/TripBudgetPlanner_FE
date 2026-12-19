<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import { ApiError } from '@/shared/api/client'
import { useAuthStore } from '@/domains/auth/stores/authStore'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const isRegister = computed(() => route.name === 'register')
/** 가입은 됐지만 로그인하지 못해 넘어온 경우(`registered`)에 남긴 값. 비밀번호는 남기지 않는다. */
const justRegistered = route.query.message === 'registered'
const handoff = (justRegistered ? (window.history.state ?? {}) : {}) as { registeredLoginId?: string; retryAt?: number | null }
const loginId = ref(handoff.registeredLoginId ?? '')
const password = ref('')
const nickname = ref('')
const errorMessage = ref('')
const pending = ref(false)
const retryAfterSeconds = ref(0)
let retryTimer: ReturnType<typeof setTimeout> | undefined
/** 탈퇴를 마치고 넘어왔는지. 안내는 한 번만 보이도록 주소와 기록에서 바로 지운다. */
const justWithdrawn = route.query.message === 'withdrawn'
const noticeElement = ref<HTMLElement | null>(null)
onMounted(() => {
  if (!justWithdrawn) return
  const { fullPath, href } = router.resolve({ name: 'login' })
  // `router.replace`는 화면을 새로 그려 안내까지 지우므로 기록만 고친다(`current`는 vue-router가 읽는 주소).
  window.history.replaceState({ ...window.history.state, current: fullPath }, '', href)
  noticeElement.value?.focus()
})
const sessionNotice = computed(() => {
  if (justWithdrawn) return '탈퇴했어요. 계정과 기록을 지웠고 모든 기기에서 로그아웃됐어요.'
  if (justRegistered) return '가입은 완료됐어요. 가입한 로그인 ID로 로그인하면 시작할 수 있어요.'
  if (route.query.session === 'csrf' || auth.initializationError === 'CSRF_VALIDATION_FAILED') {
    return '세션 요청의 출처를 확인할 수 없습니다. FE origin 허용 설정을 확인해 주세요.'
  }
  if (route.query.message === 'logout-unconfirmed') {
    return '로그아웃 요청을 서버에서 확인하지 못했습니다. 연결 상태를 확인해 주세요.'
  }
  if (route.query.message === 'password-updated') return '비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.'
  if (route.query.session === 'expired') return '로그인이 만료됐어요. 다시 로그인하면 이어서 할 수 있어요.'
  if (auth.initializationError === 'NETWORK_ERROR') return '저장된 세션을 확인할 수 없어요. 서버 연결을 확인해 주세요.'
  if (auth.initializationError) return '저장된 세션을 확인하지 못했어요. 로그인 정보를 입력해 주세요.'
  return ''
})

watch(
  () => route.name,
  () => {
    errorMessage.value = ''
    password.value = ''
  },
)

const DEFAULT_RETRY_SECONDS = 60

/** 로그인 제한이 풀릴 때까지 버튼을 막고 안내 문구를 돌려준다. */
function lockLogin(seconds: number): string {
  retryAfterSeconds.value = seconds
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => {
    retryAfterSeconds.value = 0
    errorMessage.value = ''
  }, seconds * 1000)
  return `로그인 시도가 많습니다. ${seconds}초 후 다시 시도해 주세요.`
}

if (handoff.retryAt && handoff.retryAt > Date.now()) {
  errorMessage.value = lockLogin(Math.ceil((handoff.retryAt - Date.now()) / 1000))
}

function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return '요청을 완료하지 못했어요. 다시 시도해 주세요.'
  if (error.code === 'LOGIN_ID_ALREADY_EXISTS') return '이미 사용 중인 로그인 ID입니다.'
  if (error.code === 'INVALID_CREDENTIALS') return '로그인 ID 또는 비밀번호를 확인해 주세요.'
  if (error.code === 'RATE_LIMITED') return lockLogin(error.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS)
  if (error.code === 'NETWORK_ERROR') return '인증 서버에 연결할 수 없습니다.'
  if (error.code === 'CSRF_VALIDATION_FAILED') return '세션을 확인할 수 없습니다. 다시 로그인해 주세요.'
  return '요청을 완료하지 못했어요. 입력한 정보를 확인해 주세요.'
}

function validate(): string | null {
  const id = loginId.value.trim()
  if (!id || id.length > 100) return '로그인 ID를 1~100자로 입력해 주세요.'
  if (!password.value || new TextEncoder().encode(password.value).length > 72) {
    return '비밀번호를 확인해 주세요. UTF-8 기준 72바이트 이하여야 합니다.'
  }
  if (isRegister.value) {
    if (password.value.length < 8) return '비밀번호는 8자 이상 입력해 주세요.'
    const name = nickname.value.trim()
    if (!name || name.length > 50) return '닉네임을 1~50자로 입력해 주세요.'
  }
  return null
}

function redirectPath() {
  const redirect = route.query.redirect
  return typeof redirect === 'string' && redirect.startsWith('/') && !redirect.startsWith('//')
    ? redirect
    : '/'
}

/** 가입은 끝났고 로그인만 실패했다. 가입 화면에 남으면 다시 가입하게 되므로 로그인 화면으로 옮겨 알린다. */
async function showRegisteredLogin(error: unknown) {
  const limited = error instanceof ApiError && error.code === 'RATE_LIMITED'
  await router.replace({
    name: 'login',
    query: { ...(route.query.redirect ? { redirect: route.query.redirect } : {}), message: 'registered' },
    state: {
      registeredLoginId: loginId.value.trim(),
      // 같은 기록에 남아 있던 이전 값과 합쳐지므로 제한이 없을 때도 명시해 지운다.
      retryAt: limited ? Date.now() + (error.retryAfterSeconds ?? DEFAULT_RETRY_SECONDS) * 1000 : null,
    },
  })
}

async function submit() {
  errorMessage.value = ''
  const validationError = validate()
  if (validationError) {
    errorMessage.value = validationError
    return
  }
  if (pending.value || retryAfterSeconds.value > 0) return

  pending.value = true
  let registered = false
  try {
    const normalizedLoginId = loginId.value.trim()
    if (isRegister.value) {
      await auth.register({
        loginId: normalizedLoginId,
        password: password.value,
        nickname: nickname.value.trim(),
      })
      registered = true
    }
    await auth.login(normalizedLoginId, password.value)
    await router.replace(redirectPath())
  } catch (error) {
    if (registered && !auth.isAuthenticated) await showRegisteredLogin(error)
    else errorMessage.value = messageFor(error)
  } finally {
    pending.value = false
  }
}

onBeforeUnmount(() => clearTimeout(retryTimer))
</script>

<template>
  <FullScreenLayout tone="bg">
    <main class="auth-page">
      <div class="brand-mark" aria-hidden="true">E</div>
      <p class="eyebrow">ENJOY YOUR TRIP</p>
      <h1>{{ isRegister ? '여행을 기록해 보세요' : '다시 만나요' }}</h1>
      <p class="description">{{ isRegister ? '계정을 만들고 여행 예산을 관리하세요.' : '로그인하고 나만의 여행을 이어가세요.' }}</p>

      <form class="auth-form" @submit.prevent="submit">
        <label>
          <span>로그인 ID</span>
          <input
            v-model="loginId"
            name="loginId"
            type="text"
            autocomplete="username"
            maxlength="100"
            required
            :disabled="pending"
          />
        </label>

        <label v-if="isRegister">
          <span>닉네임</span>
          <input
            v-model="nickname"
            name="nickname"
            type="text"
            autocomplete="nickname"
            maxlength="50"
            required
            :disabled="pending"
          />
        </label>

        <label>
          <span>비밀번호</span>
          <input
            v-model="password"
            name="password"
            type="password"
            :autocomplete="isRegister ? 'new-password' : 'current-password'"
            :minlength="isRegister ? 8 : undefined"
            required
            :disabled="pending"
          />
        </label>

        <p v-if="sessionNotice" ref="noticeElement" class="notice" role="status" tabindex="-1">{{ sessionNotice }}</p>
        <p v-if="errorMessage" class="error" role="alert">{{ errorMessage }}</p>

        <button class="submit" type="submit" :disabled="pending || retryAfterSeconds > 0">
          {{ pending ? '확인 중...' : isRegister ? '가입하고 시작하기' : '로그인' }}
        </button>
      </form>

      <p class="switch-mode">
        {{ isRegister ? '이미 계정이 있나요?' : '처음 오셨나요?' }}
        <RouterLink :to="{ name: isRegister ? 'login' : 'register', query: route.query.redirect ? { redirect: route.query.redirect } : {} }">
          {{ isRegister ? '로그인' : '회원가입' }}
        </RouterLink>
      </p>
    </main>
  </FullScreenLayout>
</template>

<style scoped>
.auth-page {
  min-height: 100%;
  overflow-y: auto;
  padding: clamp(40px, 10vh, 88px) 28px 32px;
  background:
    radial-gradient(ellipse at 100% 0, rgba(19, 120, 108, 0.1), transparent 38%),
    var(--color-bg);
}
.brand-mark {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 18px;
  background: var(--color-brand);
  color: #fff;
  font-size: 24px;
  font-weight: 800;
}
.eyebrow {
  margin-top: 30px;
  color: var(--color-brand);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 1.8px;
}
h1 {
  margin-top: 8px;
  font-size: 27px;
  letter-spacing: -0.8px;
}
.description {
  margin-top: 9px;
  color: var(--color-text-muted);
  font-size: 14px;
}
.auth-form {
  display: grid;
  gap: 18px;
  margin-top: 34px;
}
label {
  display: grid;
  gap: 8px;
  color: var(--color-text-sub);
  font-size: 13px;
  font-weight: 650;
}
input {
  width: 100%;
  height: 52px;
  padding: 0 15px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  font-size: 15px;
}
.error,
.notice {
  padding: 12px 14px;
  border-radius: var(--radius-btn);
  font-size: 13px;
  line-height: 1.5;
}
.error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}
.notice {
  color: var(--color-notice-text);
  background: var(--color-notice-soft);
}
.submit {
  min-height: 54px;
  margin-top: 4px;
  border-radius: var(--radius-btn);
  background: var(--color-brand);
  color: #fff;
  font-weight: 700;
}
.submit:disabled {
  opacity: 0.58;
}
.switch-mode {
  margin-top: 24px;
  color: var(--color-text-muted);
  text-align: center;
  font-size: 13px;
}
.switch-mode a {
  margin-left: 5px;
  font-weight: 700;
  text-decoration: none;
}
</style>
