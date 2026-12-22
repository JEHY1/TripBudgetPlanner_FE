<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import InvitationSummary from '@/domains/sharing/components/InvitationSummary.vue'
import { useJoinTrip } from '@/domains/sharing/composables/useJoinTrip'
import { sharingErrorText } from '@/domains/sharing/errors'
import { inviteTokenVersion, keepInviteToken, readInviteToken } from '@/domains/sharing/inviteToken'
import { closedLinkText } from '@/domains/sharing/labels'
import { isResultUnknown } from '@/domains/sharing/send'
import { useInviteLinkStore } from '@/domains/sharing/stores/inviteLinkStore'
import { replaceDocument } from '@/shared/utils/navigation'

/** 초대 링크로 여는 화면. 로그인하지 않아도 볼 수 있고, 참여는 계정을 확인하고 직접 누른다. */
const router = useRouter()
const auth = useAuthStore()
const store = useInviteLinkStore()
const { openJoinedTrip } = useJoinTrip()

const loadError = ref(/** @type {string | null} */ (null))
const error = ref(/** @type {string | null} */ (null))
const pending = ref(/** @type {'accept' | 'switch' | null} */ (null))
const closed = computed(() => store.preview && closedLinkText(store.preview.status, auth.isAuthenticated))
/** 로그인·가입 뒤 돌아올 곳. 토큰은 넣지 않는다. */
const redirect = { redirect: '/invite' }

async function load() {
  loadError.value = null
  error.value = null
  try {
    await store.load(auth.isAuthenticated)
  } catch (failure) {
    loadError.value = sharingErrorText(failure, '초대를 불러오지 못했어요. 다시 시도해 주세요.')
  }
}
// 이 화면이 열린 채로 다른 초대 링크를 열어도 새 초대를 읽는다.
watch(inviteTokenVersion, load, { immediate: true })

async function accept() {
  if (pending.value) return
  pending.value = 'accept'
  error.value = null
  try {
    const joined = await store.accept()
    if (joined) await openJoinedTrip(joined)
  } catch (failure) {
    error.value = sharingErrorText(
      failure,
      isResultUnknown(failure)
        ? '참여했는지 확인하지 못했어요. 다시 누르면 한 번만 참여해요.'
        : '참여하지 못했어요. 다시 시도해 주세요.',
    )
  } finally {
    pending.value = null
  }
}

/** 로그아웃하면 토큰도 지워지므로, 이 초대를 이어 가려고 누른 이때만 다시 넣는다. */
async function switchAccount() {
  if (pending.value) return
  pending.value = 'switch'
  const token = readInviteToken()
  try {
    await auth.logout()
    keepInviteToken(token)
    // 이전 사용자의 화면과 메모리가 남지 않게 앱을 새로 연다.
    replaceDocument(router.resolve({ name: 'login', query: redirect }).href)
  } catch {
    keepInviteToken(token)
    await router.replace({ name: 'login', query: { ...redirect, message: 'logout-unconfirmed' } })
  } finally {
    pending.value = null
  }
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="여행 초대" back-icon="close" back-label="닫기" @back="router.replace('/')" />
    <main class="content no-scrollbar" :aria-busy="!store.preview && !loadError">
      <div v-if="loadError" class="card state" role="alert">
        <p>{{ loadError }}</p>
        <button type="button" class="secondary" @click="load">다시 시도</button>
      </div>
      <p v-else-if="!store.preview" class="card state" role="status">초대를 불러오는 중이에요…</p>
      <div v-else-if="closed" class="card state" role="status">
        <h1>{{ closed.title }}</h1>
        <p>{{ closed.text }}</p>
        <button v-if="store.preview.joined" type="button" class="secondary" @click="openJoinedTrip(store.preview.joined)">여행 열기</button>
        <button v-else-if="auth.isAuthenticated" type="button" class="secondary" @click="router.replace('/')">내 여행 보기</button>
        <button
          v-else-if="store.preview.status === 'ACCEPTED'"
          type="button"
          class="secondary"
          @click="router.push({ name: 'login', query: redirect })"
        >
          로그인하고 확인
        </button>
        <button v-else type="button" class="secondary" @click="router.replace('/')">로그인 화면으로</button>
      </div>
      <InvitationSummary
        v-else
        :inviter-nickname="store.preview.inviter?.nickname"
        :trip="store.preview.trip"
        :expires-at="store.preview.expiresAt"
      />
    </main>

    <footer v-if="store.preview && !closed && !loadError" class="actions">
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <template v-if="auth.user">
        <p class="account"><b>{{ auth.user.nickname }}</b> ({{ auth.user.loginId }}) 계정으로 참여합니다</p>
        <button type="button" class="primary" :disabled="!!pending" @click="accept">
          {{ pending === 'accept' ? '참여하고 있어요…' : '참여하기' }}
        </button>
        <button type="button" class="text" :disabled="!!pending" @click="switchAccount">
          {{ pending === 'switch' ? '로그아웃하고 있어요…' : '로그아웃하고 다른 계정으로 참여' }}
        </button>
      </template>
      <template v-else>
        <button type="button" class="primary" @click="router.push({ name: 'register', query: redirect })">가입하고 참여</button>
        <button type="button" class="secondary" @click="router.push({ name: 'login', query: redirect })">로그인하고 참여</button>
      </template>
    </footer>
  </FullScreenLayout>
</template>

<style scoped>
.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.content > :deep(*) {
  flex-shrink: 0;
}
.state {
  padding: 28px 20px;
  display: grid;
  gap: 10px;
  text-align: center;
  font-size: 14px;
  line-height: 1.6;
  color: var(--color-text-sub);
}
.state h1 {
  font-size: 18px;
  color: var(--color-text);
}
.actions {
  flex: none;
  padding: 8px 16px calc(12px + var(--safe-bottom));
  display: grid;
  gap: 8px;
}
.account {
  max-height: 4.5em;
  overflow-y: auto;
  text-align: center;
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-text-sub);
  overflow-wrap: anywhere;
}
.error {
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
}
.primary,
.secondary {
  width: 100%;
  min-height: 52px;
  border-radius: 16px;
  font-size: 16px;
  font-weight: 700;
}
button:disabled {
  opacity: 0.5;
}
.primary {
  background: var(--color-brand);
  color: #fff;
}
.secondary {
  background: var(--color-surface);
}
.state .secondary {
  background: var(--color-bg);
}
.text {
  min-height: 44px;
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text-sub);
}
</style>
