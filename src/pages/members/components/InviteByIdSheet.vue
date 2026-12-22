<script setup>
import { computed, nextTick, onMounted, ref } from 'vue'
import BottomSheet from '@/shared/components/overlay/BottomSheet.vue'
import { sharingErrorText } from '@/domains/sharing/errors'
import { useSentInvitationStore } from '@/domains/sharing/stores/sentInvitationStore'

/** 아이디를 정확히 입력해 닉네임을 확인한 뒤 초대를 보낸다. */
const props = defineProps({ tripId: { type: String, required: true } })
const emit = defineEmits(['close', 'sent'])

const store = useSentInvitationStore()
const loginId = ref('')
/** 확인한 사람. 있으면 보낼지 묻는 단계다. */
const found = ref(/** @type {{ loginId: string, nickname: string } | null} */ (null))
const pending = ref(false)
const error = ref(/** @type {string | null} */ (null))
const input = ref(/** @type {HTMLInputElement | null} */ (null))
const question = ref(/** @type {HTMLElement | null} */ (null))

const NOT_INVITABLE = {
  ALREADY_MEMBER: '님은 이미 함께하고 있어요.',
  ALREADY_INVITED: '님에게 이미 초대를 보냈어요. 답을 기다려 주세요.',
}
const title = computed(() => (found.value ? '초대할 사람 확인' : '아이디로 초대'))

onMounted(async () => {
  await nextTick()
  input.value?.focus()
})

async function lookup() {
  const value = loginId.value.trim()
  if (pending.value) return
  if (!value) {
    error.value = '초대할 사람의 로그인 아이디를 입력해 주세요.'
    input.value?.focus()
    return
  }
  pending.value = true
  error.value = null
  try {
    const result = await store.lookup(props.tripId, value)
    if (result.status === 'INVITABLE') {
      found.value = { loginId: result.loginId, nickname: result.nickname }
      await nextTick()
      question.value?.focus()
    } else if (result.status === 'SELF') error.value = '나는 초대할 수 없어요. 함께할 사람의 아이디를 입력해 주세요.'
    else error.value = `${result.nickname} ${NOT_INVITABLE[result.status] ?? '님은 지금 초대할 수 없어요.'}`
  } catch (failure) {
    error.value = sharingErrorText(failure, '아이디를 확인하지 못했어요. 다시 시도해 주세요.')
  } finally {
    pending.value = false
  }
}

async function send() {
  if (pending.value || !found.value) return
  const { nickname } = found.value
  pending.value = true
  error.value = null
  try {
    await store.invite(props.tripId, found.value.loginId)
    emit('sent', nickname)
  } catch (failure) {
    error.value = sharingErrorText(failure, '초대를 보냈는지 확인하지 못했어요. 다시 누르면 한 번만 보내요.')
  } finally {
    pending.value = false
  }
}

async function backToInput() {
  found.value = null
  error.value = null
  await nextTick()
  input.value?.focus()
}

function close() {
  if (!pending.value) emit('close')
}
</script>

<template>
  <BottomSheet :title="title" @close="close">
    <form v-if="!found" id="invite-lookup" novalidate @submit.prevent="lookup">
      <label for="invite-login-id">로그인 아이디</label>
      <input
        id="invite-login-id"
        ref="input"
        v-model="loginId"
        type="text"
        maxlength="100"
        autocomplete="off"
        autocapitalize="none"
        spellcheck="false"
        :readonly="pending"
        :aria-invalid="!!error"
        aria-describedby="invite-login-id-hint"
        @input="error = null"
      />
      <p id="invite-login-id-hint" class="hint">아이디를 정확히 입력해야 찾을 수 있어요. 닉네임으로는 찾을 수 없어요.</p>
    </form>
    <div v-else ref="question" class="question" tabindex="-1">
      <p class="who"><b>{{ found.nickname }}</b> 님을 초대할까요?</p>
      <p class="hint">초대 알림을 보내고, 상대가 참여하기를 누르면 함께 쓸 수 있어요.</p>
      <p class="hint">함께하면 이 여행의 지출과 <b>영수증 사진</b>이 모두 보여요.</p>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <template #footer>
      <button v-if="!found" type="submit" form="invite-lookup" class="primary" :disabled="pending">
        {{ pending ? '확인하고 있어요…' : '확인' }}
      </button>
      <template v-else>
        <button type="button" class="primary" :disabled="pending" @click="send">
          {{ pending ? '보내고 있어요…' : '초대 보내기' }}
        </button>
        <button type="button" class="secondary" :disabled="pending" @click="backToInput">다른 아이디 입력</button>
      </template>
    </template>
  </BottomSheet>
</template>

<style scoped>
label {
  font-size: 13px;
  color: var(--color-text-sub);
}
input {
  width: 100%;
  height: 48px;
  margin-top: 6px;
  padding: 0 12px;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-btn);
  background: var(--color-surface);
  /* 16px보다 작으면 iOS가 화면을 확대한다 */
  font-size: 16px;
}
input[aria-invalid='true'] {
  border-color: var(--color-danger);
}
.hint {
  margin-top: 8px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--color-text-muted);
}
.question {
  outline: none;
}
.who {
  font-size: 17px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.error {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
button {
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
  background: var(--color-bg);
}
</style>
