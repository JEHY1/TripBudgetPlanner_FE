<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import { ApiError } from '@/shared/api/client'
import { useAuthStore } from '@/domains/auth/stores/authStore'

const router = useRouter()
const auth = useAuthStore()
const nickname = ref(auth.user?.nickname ?? '')
const currentPassword = ref('')
const newPassword = ref('')
const pending = ref(false)
const message = ref('')
const messageIsError = ref(false)

function errorText(error: unknown) {
  if (!(error instanceof ApiError)) return '요청을 완료하지 못했어요. 다시 시도해 주세요.'
  if (error.code === 'INVALID_CURRENT_PASSWORD') return '현재 비밀번호를 확인해 주세요.'
  if (error.code === 'NETWORK_ERROR') return '서버에 연결할 수 없습니다.'
  if (error.code === 'CSRF_VALIDATION_FAILED') return '요청을 검증할 수 없습니다. 다시 로그인해 주세요.'
  return '요청을 완료하지 못했어요. 입력한 정보를 확인해 주세요.'
}

async function saveNickname() {
  const value = nickname.value.trim()
  message.value = ''
  if (!value || value.length > 50) {
    message.value = '닉네임을 1~50자로 입력해 주세요.'
    messageIsError.value = true
    return
  }

  pending.value = true
  try {
    await auth.updateNickname(value)
    message.value = '닉네임을 변경했어요.'
    messageIsError.value = false
  } catch (error) {
    message.value = errorText(error)
    messageIsError.value = true
  } finally {
    pending.value = false
  }
}

async function savePassword() {
  message.value = ''
  if (newPassword.value.length < 8 || new TextEncoder().encode(newPassword.value).length > 72) {
    message.value = '새 비밀번호는 8자 이상, UTF-8 기준 72바이트 이하로 입력해 주세요.'
    messageIsError.value = true
    return
  }

  pending.value = true
  try {
    await auth.changePassword(currentPassword.value, newPassword.value)
    await router.replace({ name: 'login', query: { message: 'password-updated' } })
  } catch (error) {
    message.value = errorText(error)
    messageIsError.value = true
  } finally {
    pending.value = false
  }
}

async function logout() {
  pending.value = true
  try {
    await auth.logout()
    await router.replace({ name: 'login' })
  } catch {
    await router.replace({ name: 'login', query: { message: 'logout-unconfirmed' } })
  } finally {
    pending.value = false
  }
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace('/')
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="내 계정" @back="goBack" />
    <main class="account-content">
      <section class="profile-card">
        <span class="avatar" aria-hidden="true">{{ (auth.user?.nickname ?? '나').slice(0, 1) }}</span>
        <div class="profile-copy">
          <h1>{{ auth.user?.nickname }}</h1>
          <p>{{ auth.user?.loginId }}</p>
        </div>
      </section>

      <form class="form-card" @submit.prevent="saveNickname">
        <h2>닉네임 변경</h2>
        <label for="nickname">닉네임</label>
        <input id="nickname" v-model="nickname" maxlength="50" autocomplete="nickname" :disabled="pending" />
        <button type="submit" :disabled="pending">저장</button>
      </form>

      <form class="form-card" @submit.prevent="savePassword">
        <h2>비밀번호 변경</h2>
        <label for="current-password">현재 비밀번호</label>
        <input
          id="current-password"
          v-model="currentPassword"
          type="password"
          autocomplete="current-password"
          required
          :disabled="pending"
        />
        <label for="new-password">새 비밀번호</label>
        <input
          id="new-password"
          v-model="newPassword"
          type="password"
          autocomplete="new-password"
          minlength="8"
          required
          :disabled="pending"
        />
        <button type="submit" :disabled="pending">변경하고 다시 로그인</button>
      </form>

      <p v-if="message" class="message" :class="{ error: messageIsError }" role="status">{{ message }}</p>
      <button class="logout" type="button" :disabled="pending" @click="logout">로그아웃</button>
    </main>
  </FullScreenLayout>
</template>

<style scoped>
.account-content {
  display: grid;
  gap: 16px;
  overflow-y: auto;
  padding: 16px;
}
.profile-card,
.form-card {
  padding: 20px;
  border-radius: var(--radius-card);
  background: var(--color-surface);
}
.profile-card {
  display: flex;
  align-items: center;
  gap: 14px;
}
.avatar {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
  font-size: 20px;
  font-weight: 700;
}
.profile-copy h1 {
  font-size: 17px;
}
.profile-copy p {
  margin-top: 5px;
  color: var(--color-text-muted);
  font-size: 13px;
}
.form-card {
  display: grid;
  gap: 11px;
}
.form-card h2 {
  margin-bottom: 3px;
  font-size: 15px;
}
label {
  color: var(--color-text-muted);
  font-size: 12px;
}
input {
  height: 46px;
  padding: 0 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-btn);
  background: var(--color-surface);
}
.form-card button,
.logout {
  min-height: 44px;
  border-radius: var(--radius-btn);
  font-size: 14px;
  font-weight: 700;
}
.form-card button {
  margin-top: 4px;
  background: var(--color-brand-soft);
  color: var(--color-brand-strong);
}
.message {
  padding: 12px;
  color: var(--color-brand-strong);
  font-size: 13px;
}
.message.error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
  border-radius: var(--radius-btn);
}
.logout {
  border: 1px solid var(--color-line);
  background: var(--color-surface);
  color: var(--color-danger);
}
button:disabled {
  opacity: 0.58;
}
</style>
