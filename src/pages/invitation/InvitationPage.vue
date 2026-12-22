<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FullScreenLayout from '@/app/layouts/FullScreenLayout.vue'
import SubPageHeader from '@/shared/components/layout/SubPageHeader.vue'
import ConfirmSheet from '@/shared/components/overlay/ConfirmSheet.vue'
import InvitationSummary from '@/domains/sharing/components/InvitationSummary.vue'
import { useJoinTrip } from '@/domains/sharing/composables/useJoinTrip'
import { sharingErrorText } from '@/domains/sharing/errors'
import { closedInvitationText } from '@/domains/sharing/labels'
import { isResultUnknown } from '@/domains/sharing/send'
import { useReceivedInvitationStore } from '@/domains/sharing/stores/receivedInvitationStore'
import { useSharingStore } from '@/domains/sharing/stores/sharingStore'
import { ApiError } from '@/shared/api/client'
import { useToast } from '@/shared/composables/useToast'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const store = useReceivedInvitationStore()
const sharing = useSharingStore()
const { openJoinedTrip } = useJoinTrip()

const invitationId = String(route.params.invitationId)
const invitation = ref(/** @type {import('@/domains/sharing/api').ReceivedInvitation | null} */ (null))
/** 불러오지 못한 이유. `missing`이면 다시 시도해도 같다. */
const loadError = ref(/** @type {{ text: string, missing: boolean } | null} */ (null))
const pending = ref(/** @type {'accept' | 'decline' | null} */ (null))
const error = ref(/** @type {string | null} */ (null))
const askingDecline = ref(false)

const closed = computed(() => invitation.value && closedInvitationText(invitation.value.status))
/** 서버가 꺼져 있다고 답했을 때만 막는다. 확인하지 못했으면 누르게 두고 서버의 답을 따른다. */
const turnedOff = computed(() => sharing.status === 'UNAVAILABLE')

async function load() {
  loadError.value = null
  try {
    invitation.value = await store.read(invitationId)
  } catch (failure) {
    const missing = failure instanceof ApiError && failure.status === 404
    loadError.value = {
      missing,
      text: missing
        ? '초대를 찾을 수 없어요. 다른 계정으로 받은 초대일 수 있어요.'
        : sharingErrorText(failure, '초대를 불러오지 못했어요. 다시 시도해 주세요.'),
    }
  }
}
onMounted(() => {
  void sharing.ensure()
  void load()
})

/** 답하는 사이 초대가 끝났으면 지금 상태를 다시 보여 준다. @param {unknown} failure */
async function showCurrentState(failure) {
  if (failure instanceof ApiError && [404, 409, 410].includes(failure.status) && failure.code !== 'TRIP_MEMBER_LIMIT') await load()
}

async function accept() {
  if (pending.value) return
  pending.value = 'accept'
  error.value = null
  try {
    await openJoinedTrip(await store.accept(invitationId))
  } catch (failure) {
    error.value = sharingErrorText(
      failure,
      isResultUnknown(failure)
        ? '참여했는지 확인하지 못했어요. 다시 누르면 한 번만 참여해요.'
        : '참여하지 못했어요. 다시 시도해 주세요.',
    )
    await showCurrentState(failure)
  } finally {
    pending.value = null
  }
}

async function decline() {
  if (pending.value) return
  pending.value = 'decline'
  error.value = null
  try {
    await store.decline(invitationId)
    toast.show('초대를 거절했어요.')
    goBack()
  } catch (failure) {
    error.value = sharingErrorText(failure, '거절하지 못했어요. 다시 시도해 주세요.')
    await showCurrentState(failure)
  } finally {
    askingDecline.value = false
    pending.value = null
  }
}

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace({ name: 'notifications' })
}
</script>

<template>
  <FullScreenLayout tone="bg">
    <SubPageHeader title="여행 초대" @back="goBack" />
    <main class="content no-scrollbar" :aria-busy="!invitation && !loadError">
      <div v-if="loadError" class="card state" role="alert">
        <p>{{ loadError.text }}</p>
        <button v-if="!loadError.missing" type="button" class="secondary" @click="load">다시 시도</button>
      </div>
      <p v-else-if="!invitation" class="card state" role="status">초대를 불러오는 중이에요…</p>
      <div v-else-if="closed" class="card state" role="status">
        <h1>{{ closed.title }}</h1>
        <p>{{ closed.text }}</p>
        <button type="button" class="secondary" @click="router.replace('/')">내 여행 보기</button>
      </div>
      <InvitationSummary v-else :inviter-nickname="invitation.inviter.nickname" :trip="invitation.trip" :expires-at="invitation.expiresAt" />
    </main>
    <footer v-if="invitation && !closed && !loadError" class="actions">
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-else-if="turnedOff" class="off" role="status">지금은 함께하기를 사용할 수 없어요. 잠시 뒤 다시 확인해 주세요.</p>
      <button type="button" class="primary" :disabled="!!pending || turnedOff" @click="accept">
        {{ pending === 'accept' ? '참여하고 있어요…' : '참여하기' }}
      </button>
      <button type="button" class="secondary" :disabled="!!pending" @click="askingDecline = true">거절</button>
    </footer>

    <ConfirmSheet
      v-if="askingDecline"
      title="초대를 거절할까요?"
      :confirm-label="pending ? '처리하고 있어요…' : '거절하기'"
      :pending="!!pending"
      @confirm="decline"
      @close="askingDecline = false"
    >
      <p>거절하면 이 초대로는 참여할 수 없어요. 함께하려면 다시 초대받아야 해요.</p>
    </ConfirmSheet>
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
.error,
.off {
  padding: 10px 12px;
  border-radius: 12px;
  font-size: 13px;
  line-height: 1.5;
}
.error {
  background: var(--color-danger-soft);
  color: var(--color-danger);
}
.off {
  background: var(--color-notice-soft);
  color: var(--color-notice-text);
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
/* 낮은 화면: 버튼이 초대 내용을 가리지 않게 나란히 둔다 */
@media (max-height: 599px) {
  .actions {
    grid-template-columns: 2fr 1fr;
  }
  .error,
  .off {
    grid-column: 1 / -1;
  }
}
</style>
